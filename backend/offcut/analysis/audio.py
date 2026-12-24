"""Speech regions, loudness envelope, and the choice of which audio tracks to use."""

import re

import numpy as np
from pydantic import BaseModel

from ..timebase import AUDIO_RATE

ANALYSER_VERSION = "silero-envelope:1"
ANALYSIS_RATE = 16_000
HOP_SECONDS = 0.01
FLOOR_DB = -96.0


class AudioAnalysis(BaseModel):
    """What the cutter needs. The envelope covers the output mix, not only the microphone."""

    speech: list[tuple[float, float]]
    envelope_db: list[float]  # RMS per 10 ms
    speech_track: int
    output_tracks: list[int]


def to_mono_16k(pcm: np.ndarray) -> np.ndarray:
    """48 kHz stereo int16 -> 16 kHz mono float32, with a low-pass before decimating by 3."""
    taps = np.sinc((np.arange(63) - 31) / 3.0) * np.hamming(63)
    taps = (taps / taps.sum()).astype(np.float32)
    out = np.empty(len(pcm) // 3, dtype=np.float32)
    block = AUDIO_RATE * 60
    for start in range(0, len(out) * 3, block):
        lo, hi = max(0, start - 31), min(len(pcm), start + block + 31)
        mono = pcm[lo:hi].astype(np.float32).mean(axis=1) / 32768
        mono = np.pad(mono, (31 - (start - lo), max(0, start + block + 31 - hi)))
        filtered = np.convolve(mono, taps, mode="valid")[::3]
        part = out[start // 3 : (start + block) // 3]
        part[:] = filtered[: len(part)]
    return out


def envelope_db(mono: np.ndarray, rate: int = ANALYSIS_RATE) -> np.ndarray:
    hop = round(rate * HOP_SECONDS)
    n = len(mono) // hop
    power = (mono[: n * hop].reshape(n, hop) ** 2).mean(axis=1)
    return np.asarray(np.maximum(10 * np.log10(power + 1e-12), FLOOR_DB))


def detect_speech(mono_16k: np.ndarray) -> list[tuple[float, float]]:
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    options = VadOptions(
        threshold=0.4, min_silence_duration_ms=150, min_speech_duration_ms=50, speech_pad_ms=0
    )
    return [
        (s["start"] / ANALYSIS_RATE, s["end"] / ANALYSIS_RATE)
        for s in get_speech_timestamps(mono_16k, options)
    ]


def merge_regions(regions: list[tuple[float, float]]) -> list[tuple[float, float]]:
    merged: list[tuple[float, float]] = []
    for start, end in sorted(regions):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def contained_in(mix: np.ndarray, stem: np.ndarray) -> bool:
    """True if `stem` is already part of `mix` (OBS often records a full mix as track 1)."""
    n = min(len(mix), len(stem))
    energy = float(np.dot(stem[:n], stem[:n]))
    if energy < 1e-6 * max(n, 1):  # silent track: adding it changes nothing
        return True
    return float(np.dot(mix[:n], stem[:n])) / energy > 0.3


def choose_output_tracks(tracks: list[np.ndarray]) -> list[int]:
    """Track 1, plus every other track whose sound is not already in track 1."""
    if not tracks:
        return []
    return [0, *(i for i in range(1, len(tracks)) if not contained_in(tracks[0], tracks[i]))]


def choose_speech_track(
    titles: list[str], speech: list[list[tuple[float, float]]], envelopes: list[np.ndarray]
) -> int:
    """A track named as a microphone; otherwise the cleanest of the tracks with most speech."""
    spoken = [sum(e - s for s, e in regions) for regions in speech]
    named = [
        i
        for i, title in enumerate(titles)
        if re.search(r"\b(mic|microphone|voice|vocals?)\b", title, re.I)
        and not re.search(r"\b(chat|discord)\b", title, re.I)
        and spoken[i] > 0
    ]
    if named:
        return max(named, key=lambda i: spoken[i])
    enough = [i for i, s in enumerate(spoken) if s >= 0.8 * max(spoken)]
    return min(enough, key=lambda i: (float(np.percentile(envelopes[i], 20)), i))


def analyse(tracks: list[np.ndarray], titles: list[str]) -> AudioAnalysis:
    """`tracks` are 16 kHz mono. Requires at least one."""
    output = choose_output_tracks(tracks)
    speech = [detect_speech(t) for t in tracks]
    envelopes = [envelope_db(t) for t in tracks]
    main = choose_speech_track(titles, speech, envelopes)
    if output == [0]:
        mix_envelope, mix_speech = envelopes[0], speech[0]
    else:
        mix = np.zeros(max(len(tracks[i]) for i in output), dtype=np.float32)
        for i in output:
            mix[: len(tracks[i])] += tracks[i]
        mix_envelope, mix_speech = envelope_db(mix), detect_speech(mix)
    return AudioAnalysis(
        speech=merge_regions([*mix_speech, *speech[main]]),
        envelope_db=[round(float(x), 1) for x in mix_envelope],
        speech_track=main,
        output_tracks=output,
    )
