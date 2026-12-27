"""Mixes the finished soundtrack: the recording, sounds and music.

web/src/player/mix.ts does the same for the preview, block by block. Music gets quieter where the
speech analysis says somebody talks, not by listening to the mix, so both sides agree exactly.
"""

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from ..compiler import MusicCue, RenderPlan, Segment, SoundCue
from ..edl import Asset
from ..timebase import AUDIO_RATE, ticks_per_frame, ticks_to_samples

FADE = round(0.008 * AUDIO_RATE)  # at every join
GAIN_FADE = round(0.01 * AUDIO_RATE)
JOIN_SPEECH = round(0.8 * AUDIO_RATE)  # music does not come back in shorter pauses
DUCK_IN = round(0.25 * AUDIO_RATE)
DUCK_OUT = round(0.5 * AUDIO_RATE)
SOUND_DUCK_DB = 4.0
DROP = round(0.6 * AUDIO_RATE)  # silence before the music comes back
DROP_FADE = round(0.15 * AUDIO_RATE)
PIECE_FADE = round(0.02 * AUDIO_RATE)
END_FADE = round(1.5 * AUDIO_RATE)
WINDOW = 2048  # time stretching
HOP = WINDOW // 2
SEARCH = 480
STEP = 4  # samples skipped while searching

Points = list[tuple[int, float]]


@dataclass(frozen=True)
class Voice:
    """What is known about speech in the source."""

    speech: Sequence[tuple[float, float]] = field(default=())  # seconds
    level_db: float = -20.0


@dataclass(frozen=True)
class SoundFile:
    asset: Asset
    pcm: np.ndarray  # stereo float32 at 48 kHz


def speech_level(
    envelope_db: Sequence[float], speech: Sequence[tuple[float, float]], hop: float
) -> float:
    """How loud people usually talk, in dB."""
    env = np.asarray(envelope_db)
    parts = [env[int(a / hop) : int(b / hop) + 1] for a, b in speech]
    spoken = np.concatenate(parts) if parts else env[:0]
    return round(float(np.percentile(spoken, 70)), 1) if len(spoken) else -20.0


def ducking(plan: RenderPlan, speech: Sequence[tuple[float, float]]) -> Points:
    """How far music is held down over output samples, from 0 to 1, as corner points."""
    tpf = ticks_per_frame(plan.rate)
    fps = float(plan.rate)
    spans: list[list[int]] = []
    for s in plan.segments:
        for a, b in speech:
            first, last = max(s.src_start, math.floor(a * fps)), min(s.src_end, math.ceil(b * fps))
            if last <= first or s.hold:
                continue
            x = ticks_to_samples(s.output(first) * tpf)
            y = ticks_to_samples((s.output(last) if last < s.src_end else s.out_end) * tpf)
            if spans and x - spans[-1][1] < JOIN_SPEECH:
                spans[-1][1] = max(spans[-1][1], y)
            else:
                spans.append([x, y])
    # Pauses that are kept open are longer than both slopes together, so corners never cross.
    return [
        p for a, b in spans for p in ((a - DUCK_IN, 0.0), (a, 1.0), (b, 1.0), (b + DUCK_OUT, 0.0))
    ]


def _interp(points: Points, start: int, count: int) -> np.ndarray:
    if not points:
        return np.zeros(count, np.float32)
    at = np.arange(start, start + count)
    values = np.interp(at, [x for x, _ in points], [y for _, y in points])
    return np.asarray(values, dtype=np.float32)


def stretch(pcm: np.ndarray, segment: Segment, start: int, count: int, frame: float) -> np.ndarray:
    """Sound at another speed and the same pitch.

    Short windows are laid over each other. Each is taken from near the place it belongs, where it
    fits best to the one before. `start` is the segment's first source sample, `frame` samples long.
    """
    n = segment.frames
    p0, p1 = segment.speed_in / 100, segment.speed_out / 100
    last = segment.src_end - segment.src_start

    def place(out: float) -> int:
        k = out / frame
        return round(min(p0 * k + (p1 - p0) * k * k / (2 * n), last) * frame)

    reach = WINDOW + SEARCH
    padded = np.zeros((round(last * frame) + 2 * reach, 2), np.float32)
    piece = pcm[start : start + round(last * frame)]
    padded[reach : reach + len(piece)] = piece
    mono = padded.mean(axis=1)
    window = np.hanning(WINDOW + 1)[:-1].astype(np.float32)[:, None]
    out = np.zeros((count + 2 * WINDOW, 2), np.float32)
    previous = None
    for at in range(0, count + HOP, HOP):
        centre = min(place(at), len(padded) - 2 * reach) + reach - HOP
        best = centre
        if previous is not None:
            goal = mono[previous + HOP : previous + HOP + HOP : STEP]
            low = max(0, centre - SEARCH)
            high = min(len(mono) - HOP, centre + SEARCH)
            places = np.arange(low, high, STEP)
            views = np.lib.stride_tricks.sliding_window_view(
                mono[low : high + HOP : STEP], len(goal)
            )
            views = views[: len(places)]
            power = np.sqrt((views**2).sum(axis=1)) + 1e-6
            best = int(places[int(np.argmax(views @ goal / power))])
        part = padded[best : best + WINDOW]
        out[at : at + len(part)] += part * window[: len(part)]
        previous = min(best, len(padded) - WINDOW - HOP)
    return out[HOP : HOP + count]


def _voice(
    tracks: list[np.ndarray], plan: RenderPlan, out: np.ndarray, tick: Callable[[], None]
) -> None:
    tpf = ticks_per_frame(plan.rate)
    ramp = np.linspace(0, 1, FADE, endpoint=False, dtype=np.float32)[:, None]
    shifts = [0, *(plan.sound_shifts or [0] * (len(plan.segments) - 1)), 0]
    last = len(plan.segments) - 1

    def read(src: int, size: int) -> np.ndarray:
        block = np.zeros((size, 2), dtype=np.float32)
        for pcm in tracks:
            piece = pcm[src : src + size]
            block[: len(piece)] += piece.astype(np.float32) / 32768
        return block

    for i, seg in enumerate(plan.segments):
        tick()
        # Lengths come from absolute output positions, so rounding never accumulates.
        begin = ticks_to_samples((seg.out_start + shifts[i]) * tpf)
        end = ticks_to_samples((seg.out_end + shifts[i + 1]) * tpf)
        count = end - begin
        if seg.hold or count <= 0:
            continue
        fade = max(1, min(FADE, count // 2))
        edge = ramp[:fade] * (FADE / fade)
        if not seg.plain:
            first = ticks_to_samples(seg.src_start * tpf)
            size = ticks_to_samples(seg.src_end * tpf) - first
            sound = stretch(read(first, size), seg, 0, count, tpf * AUDIO_RATE / 705_600_000)
            out[begin:end] = sound
        else:
            src = ticks_to_samples((seg.src_start + shifts[i]) * tpf)
            for offset in range(0, count, AUDIO_RATE * 30):
                size = min(AUDIO_RATE * 30, count - offset)
                out[begin + offset : begin + offset + size] = read(src + offset, size)
        if i > 0:
            out[begin : begin + fade] *= edge
        if i < last:
            out[end - fade : end] *= edge[::-1]
    for a, b, gain_db in plan.gains:
        fade = max(1, min(GAIN_FADE, (b - a) // 2))
        shape = np.interp(np.arange(b - a), [0, fade, b - a - fade, b - a], [0, 1, 1, 0])
        gain = 1 + (10 ** (gain_db / 20) - 1) * shape
        out[a:b] *= gain.astype(np.float32)[:, None]


def _sound(cue: SoundCue, file: SoundFile, level: float, duck: Points, out: np.ndarray) -> None:
    ratio = 1 + cue.pitch_percent / 100
    pcm = file.pcm
    if ratio != 1:
        at = np.arange(int(len(pcm) / ratio)) * ratio
        pcm = np.stack([np.interp(at, np.arange(len(pcm)), c) for c in pcm.T], axis=1)
    start = cue.at - math.floor(file.asset.transient / ratio + 0.5)
    a, b = max(0, start), min(len(out), start + len(pcm))
    if b <= a:
        return
    held = float(_interp(duck, cue.at, 1)[0])
    gain = 10 ** ((level + cue.gain_db - SOUND_DUCK_DB * held - file.asset.level_db) / 20)
    out[a:b] += (pcm[a - start : b - start] * gain).astype(np.float32)


def _music(cue: MusicCue, file: SoundFile, level: float, duck: Points, out: np.ndarray) -> None:
    base = 10 ** ((level + cue.gain_db - file.asset.level_db) / 20)
    length = cue.end - cue.start
    pcm = file.pcm
    track = np.zeros((length, 2), np.float32)
    at = 0
    for i, (a, b) in enumerate(cue.pieces):
        # Each piece plays a little longer while the next one comes in.
        extra = PIECE_FADE if i < len(cue.pieces) - 1 else 0
        size = min(b - a + extra, length - at, len(pcm) - a)
        piece = pcm[a : a + size].copy()
        if i > 0:
            n = min(PIECE_FADE, size)
            piece[:n] *= np.sqrt(np.arange(n, dtype=np.float32) / PIECE_FADE)[:, None]
        if extra and size > b - a:
            n = size - (b - a)
            piece[-n:] *= np.sqrt(1 - np.arange(n, dtype=np.float32) / PIECE_FADE)[:, None]
        track[at : at + size] += piece
        at += b - a
    if cue.pieces and cue.pieces[-1][1] < file.asset.samples:
        n = min(END_FADE, length)
        track[-n:] *= np.linspace(1, 0, n, dtype=np.float32)[:, None]
    for d in cue.drops:
        a, b = d - DROP - DROP_FADE - cue.start, d - cue.start
        n = max(0, a)
        if b <= 0 or a >= length:
            continue
        shape = np.interp(np.arange(n, min(b, length)), [a, a + DROP_FADE], [1, 0])
        track[n : min(b, length)] *= shape.astype(np.float32)[:, None]
    for offset in range(0, length, AUDIO_RATE * 30):
        block = track[offset : offset + AUDIO_RATE * 30]
        first = cue.start + offset
        gain = base * np.power(10, -cue.duck_db / 20 * _interp(duck, first, len(block)))
        out[first : first + len(block)] += block * gain[:, None].astype(np.float32)


def render_audio(
    tracks: list[np.ndarray],
    plan: RenderPlan,
    path: Path,
    voice: Voice | None = None,
    files: Mapping[str, SoundFile] | None = None,
    on_segment: Callable[[], None] | None = None,
) -> int:
    """Write the mix as raw stereo float32. Returns the number of samples."""
    voice, files = voice or Voice(), files or {}
    total = ticks_to_samples(plan.total_frames * ticks_per_frame(plan.rate))
    out = np.memmap(path, dtype=np.float32, mode="w+", shape=(total, 2))
    _voice(tracks, plan, out, on_segment or (lambda: None))
    duck = ducking(plan, voice.speech)
    for sound in plan.sounds:
        _sound(sound, files[sound.asset], voice.level_db, duck, out)
    for cue in plan.music:
        _music(cue, files[cue.asset], voice.level_db, duck, out)
    out.flush()
    return total
