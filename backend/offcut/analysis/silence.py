"""Finds passages that are silent by every signal available.

A passage is cut only if the speech detector, the transcript and the loudness of the full output
mix all agree. Wordless but loud moments (laughter, game action) therefore stay. Quiet but
meaningful pauses are protected by the cutter in offcut.brain, which knows the moments.
"""

from dataclasses import dataclass

import numpy as np

from ..edl import EditOp, OpType
from ..timebase import ceil_to_frame, floor_to_frame, seconds_to_ticks
from .audio import HOP_SECONDS, AudioAnalysis, merge_regions
from .transcribe import Word


@dataclass(frozen=True)
class Pacing:
    min_silence: float  # shortest pause that gets cut, seconds
    tail: float  # quiet kept after speech
    lead: float  # quiet kept before speech


PACING = {
    "relaxed": Pacing(min_silence=1.2, tail=0.12, lead=0.12),
    "natural": Pacing(min_silence=0.7, tail=0.12, lead=0.10),
    "fast": Pacing(min_silence=0.4, tail=0.08, lead=0.06),
    "frantic": Pacing(min_silence=0.25, tail=0.05, lead=0.04),
}
MIN_REMOVED = 0.15  # a shorter cut is a visible jump for no gain
LOUD_RUN = 0.05  # sound shorter than this is a click, not content
MIN_ISLAND = 0.25  # a faint wordless scrap this short, between two cuts, is removed with them
FAINT_DB = 6.0  # how far above the quiet threshold still counts as faint; hits and shots stay
NO_SPEECH_THRESHOLD_DB = -50.0


def spoken_regions(
    words: list[Word], speech: list[tuple[float, float]]
) -> list[tuple[float, float]]:
    """Speech regions plus any word the speech detector missed.

    Recognisers stretch words across pauses, so a word overlapping detected speech counts only
    where the two overlap.
    """
    missed = [
        (w.start, w.end) for w in words if not any(s < w.end and e > w.start for s, e in speech)
    ]
    return merge_regions([*speech, *missed])


def refine_words(words: list[Word], speech: list[tuple[float, float]]) -> list[Word]:
    """Shorten stretched words to the detected speech they overlap most."""
    refined = []
    for w in words:
        overlaps = [
            (min(e, w.end) - max(s, w.start), max(s, w.start), min(e, w.end))
            for s, e in speech
            if s < w.end and e > w.start
        ]
        length, start, end = max(overlaps, default=(0.0, w.start, w.end))
        if length >= 0.04:
            w = w.model_copy(update={"start": round(start, 3), "end": round(end, 3)})
        refined.append(w)
    return refined


def quiet_threshold(envelope: np.ndarray, spoken: np.ndarray) -> tuple[float, float | None]:
    """(threshold, median speech level). Halfway from room tone to speech, 12 dB under speech."""
    if not spoken.any():
        return NO_SPEECH_THRESHOLD_DB, None
    level = float(np.median(envelope[spoken]))
    floor = float(np.percentile(envelope, 10))
    return min((level + floor) / 2, level - 12), level


def find_silences(
    analysis: AudioAnalysis,
    words: list[Word],
    ticks_per_frame: int,
    duration_frames: int,
    pacing_name: str,
    track: str = "v1",
) -> list[EditOp]:
    pacing = PACING[pacing_name]
    envelope = np.array(analysis.envelope_db)
    n = len(envelope)
    if n == 0:
        return []
    end_of_audio = n * HOP_SECONDS

    spoken = np.zeros(n, dtype=bool)
    for s, e in spoken_regions(words, analysis.speech):
        spoken[int(s / HOP_SECONDS) : int(np.ceil(e / HOP_SECONDS))] = True
    threshold, level = quiet_threshold(envelope, spoken)

    loud = np.zeros(n, dtype=bool)
    for a, b in _runs(envelope > threshold):
        if (b - a) * HOP_SECONDS >= LOUD_RUN:
            loud[a:b] = True

    quiet = [
        (a * HOP_SECONDS, b * HOP_SECONDS)
        for a, b in _runs(~(spoken | loud))
        if (b - a) * HOP_SECONDS >= pacing.min_silence
    ]

    # Handles protect neighbouring sound; the very start and end of the file have no neighbour.
    ranges = [
        [0.0 if s == 0 else s + pacing.tail, e if e >= end_of_audio else e - pacing.lead, s, e]
        for s, e in quiet
    ]
    merged: list[list[float]] = []
    for r in ranges:
        if merged and r[0] - merged[-1][1] < MIN_ISLAND + pacing.tail + pacing.lead:
            a, b = int(merged[-1][3] / HOP_SECONDS), int(r[2] / HOP_SECONDS)
            faint = envelope[a:b].max(initial=threshold) <= threshold + FAINT_DB
            if (b - a) * HOP_SECONDS < MIN_ISLAND and faint and not spoken[a : b + 1].any():
                merged[-1][1], merged[-1][3] = r[1], r[3]
                continue
        merged.append(r)

    ops = []
    for start, end, quiet_start, quiet_end in merged:
        # Round inwards, so frame alignment never eats into a handle.
        start_tick = ceil_to_frame(seconds_to_ticks(start), ticks_per_frame)
        end_tick = floor_to_frame(seconds_to_ticks(end), ticks_per_frame)
        if end >= end_of_audio - 1e-6:
            end_tick = duration_frames * ticks_per_frame
        end_tick = min(end_tick, duration_frames * ticks_per_frame)
        if end_tick - start_tick < seconds_to_ticks(MIN_REMOVED):
            continue
        inside = envelope[int(quiet_start / HOP_SECONDS) : int(quiet_end / HOP_SECONDS)]
        typical = float(np.median(inside))
        reason = f"{quiet_end - quiet_start:.1f} s pause"
        if level is None:
            reason += f", background at {typical:.0f} dB"
        else:
            reason += f", {level - typical:.0f} dB below speech"
        ops.append(
            EditOp(
                id=f"cut-{start_tick // ticks_per_frame}",
                type=OpType.CUT,
                start_tick=start_tick,
                end_tick=end_tick,
                track=track,
                params={"category": "silence"},
                reason=reason,
                confidence=round(float(np.clip(0.6 + (threshold - typical) / 40, 0.5, 0.99)), 2),
                created_by="ai",
            )
        )
    return ops


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    edges = np.flatnonzero(np.diff(np.concatenate(([0], mask.astype(np.int8), [0]))))
    return list(zip(edges[::2].tolist(), edges[1::2].tolist(), strict=True))
