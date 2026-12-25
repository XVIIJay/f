"""Tempo, beats and bar lines of a music track. Assumes four beats to a bar and a steady tempo."""

from dataclasses import dataclass

import numpy as np

RATE = 22_050
HOP = 256
WINDOW = 1024


@dataclass(frozen=True)
class Beats:
    bpm: float
    beats: list[float]  # seconds
    bars: list[float]


def _flux(sound: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """How much new sound starts in each hop: over all frequencies, and below 150 Hz."""
    count = 1 + (len(sound) - WINDOW) // HOP
    window = np.hanning(WINDOW).astype(np.float32)
    previous = np.zeros(WINDOW // 2 + 1, np.float32)
    full, low = np.zeros(count), np.zeros(count)
    bass = int(150 * WINDOW / RATE) + 1
    for start in range(0, count, 4096):
        at = np.arange(start, min(count, start + 4096)) * HOP
        frames = np.stack([sound[a : a + WINDOW] for a in at]) * window
        level = np.log1p(100 * np.abs(np.fft.rfft(frames, axis=1))).astype(np.float32)
        rise = np.maximum(np.diff(level, axis=0, prepend=previous[None]), 0)
        previous = level[-1]
        full[start : start + len(at)] = rise.mean(axis=1)
        low[start : start + len(at)] = rise[:, 1 : bass + 1].mean(axis=1)
    return full, low


def find_beats(sound: np.ndarray, bpm: float | None = None) -> Beats:
    """`sound` is mono at RATE. A known tempo only fixes the octave; the exact value is measured."""
    if len(sound) < RATE * 4 or float(np.abs(sound).max()) < 1e-3:
        return Beats(0, [], [])
    full, low = _flux(sound)
    fps = RATE / HOP
    onset = full - np.convolve(full, np.ones(87) / 87, "same")
    onset = np.maximum(onset, 0) / (onset.std() + 1e-9)

    size = 2 ** int(np.ceil(np.log2(2 * len(onset))))
    auto = np.fft.irfft(np.abs(np.fft.rfft(onset, size)) ** 2)[: len(onset)]
    lags = np.arange(1, len(onset))
    tempo = 60 * fps / lags
    if bpm:
        near = np.abs(tempo / bpm - 1) < 0.04
        weight = np.where(near, 1.0, 0.0)
    else:
        weight = np.exp(-0.5 * (np.log2(tempo / 118) / 0.7) ** 2) * ((tempo > 55) & (tempo < 200))
    lag = int(lags[np.argmax(auto[1:] * weight)])
    # Many beats apart, the same period shows with much finer resolution.
    period = float(lag)
    for many in (4, 16, 64):
        centre = period * many
        reach = max(2, round(centre * 0.02 / many**0.5))
        a, b = round(centre) - reach, round(centre) + reach + 1
        if b < len(auto) * 0.8:
            period = (a + int(np.argmax(auto[a:b]))) / many

    # Dynamic programming: strong onsets, one period apart.
    score, back = onset.copy(), np.full(len(onset), -1)
    first, last = round(period * 0.6), round(period * 1.5)
    gaps = np.arange(first, last + 1)
    cost = 60 * np.log(gaps / period) ** 2
    for t in range(last, len(onset)):
        options = score[t - gaps] - cost
        k = int(np.argmax(options))
        if options[k] > 0:
            score[t] += options[k]
            back[t] = t - gaps[k]
    t = int(np.argmax(score[-last:])) + len(score) - last
    found = []
    while t >= 0:
        found.append(t)
        t = int(back[t])
    frames = np.array(found[::-1])
    # An onset shows up when it enters the window, half a window before its centre.
    beats = ((frames * HOP + WINDOW * 0.75) / RATE).tolist()
    # The bar starts on the beat with the most bass and new sound.
    strength = low[frames] + 0.5 * full[frames]
    phase = int(np.argmax([strength[k::4].mean() for k in range(min(4, len(frames)))]))
    return Beats(round(60 * fps / period, 2), beats, beats[phase::4])
