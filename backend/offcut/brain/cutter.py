"""Chooses what stays, as an optimisation over moments, and turns it into cut operations.

The planner says what matters. This module decides the frames, so the same plan always gives the
same edit.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

import numpy as np
from pydantic import Field

from ..analysis.audio import HOP_SECONDS, AudioAnalysis
from ..analysis.silence import MIN_REMOVED, find_silences
from ..analysis.transcribe import Word
from ..edl import EditOp, Model, OpType
from ..timebase import TICKS_PER_SECOND
from .moments import FILLER_WORDS, LEAD, TAIL, Moment, plain, repeated_takes

Pace = Literal["relaxed", "natural", "fast", "frantic"]
Range = tuple[int, int]  # frames

KIND_BONUS = {"hook": 0.2, "payoff": 0.2, "joke": 0.1, "setup": 0.05, "filler": -0.3, "dead": -0.5}
NEEDS_ITS_PAUSE = {"payoff", "joke", "reaction"}
LONGEST_KEPT_PAUSE = 2.5
DOUBLES = {"that", "had", "very", "really", "no", "yes", "bye", "ha", "so", "many", "much", "is"}


class Weights(Model):
    """How much each score counts, 0 to 2."""

    action: float = Field(default=1, ge=0, le=2)
    emotion: float = Field(default=1, ge=0, le=2)
    humor: float = Field(default=1, ge=0, le=2)
    story: float = Field(default=1, ge=0, le=2)
    clarity: float = Field(default=1, ge=0, le=2)
    novelty: float = Field(default=1, ge=0, le=2)


SHARE = {
    "story": 0.35, "clarity": 0.15, "action": 0.15, "humor": 0.12, "emotion": 0.12, "novelty": 0.11,
}  # fmt: skip


@dataclass(frozen=True)
class Footage:
    """Everything known about one source."""

    words: list[Word]
    audio: AudioAnalysis
    moments: list[Moment]
    vectors: np.ndarray
    ticks_per_frame: int
    total: int  # frames

    @property
    def fps(self) -> float:
        return TICKS_PER_SECOND / self.ticks_per_frame


@dataclass(frozen=True)
class Choice:
    pace: Pace = "natural"
    target_seconds: float | None = None
    must_keep: frozenset[int] = frozenset()
    must_remove: frozenset[int] = frozenset()
    weights: Weights = field(default_factory=Weights)
    open_on: int | None = None  # nothing before this moment is kept


def keep_score(m: Moment, weights: Weights) -> float:
    total = sum(SHARE[k] * getattr(weights, k) for k in SHARE)
    value = sum(SHARE[k] * getattr(weights, k) * getattr(m.scores, k) for k in SHARE)
    return float(np.clip((value / total if total else 0) + KIND_BONUS.get(m.kind, 0), 0.01, 1))


def needs(moments: list[Moment]) -> list[frozenset[int]]:
    """For each moment, itself and everything it depends on, directly or not."""
    index = {m.id: i for i, m in enumerate(moments)}
    result: list[frozenset[int]] = []
    for i, m in enumerate(moments):
        found, queue = {i}, [index[d] for d in m.depends_on if d in index]
        while queue:
            d = queue.pop()
            if d not in found:
                found.add(d)
                queue += [index[x] for x in moments[d].depends_on if x in index]
        result.append(frozenset(found))
    return result


def select(
    scores: list[float],
    seconds: list[float],
    closures: list[frozenset[int]],
    target: float,
    must: frozenset[int],
    banned: frozenset[int],
) -> set[int]:
    """Moments worth most within the target length. Never a moment without what it needs."""
    kept: set[int] = set()
    for i in must:
        kept |= closures[i]
    used = sum(seconds[i] for i in kept)
    open_ = {i for i in range(len(scores)) if i not in kept and not (closures[i] & banned)}

    def fill() -> None:
        nonlocal used
        while True:
            best, best_rate = None, 0.0
            for i in open_ - kept:
                new = closures[i] - kept
                cost = sum(seconds[j] for j in new)
                if used + cost > target:
                    continue
                gain = sum(scores[j] * seconds[j] for j in new)
                beside = (i - 1 in kept) + (i + 1 in kept)  # fewer, longer pieces read better
                rate = gain / max(cost, 0.05) * (1 + 0.3 * beside)
                if rate > best_rate:
                    best, best_rate = i, rate
            if best is None:
                return
            used += sum(seconds[j] for j in closures[best] - kept)
            kept.update(closures[best])

    fill()
    # One pass of swaps repairs the greedy choice: a weak moment out, a better one in.
    pinned = frozenset().union(*(closures[i] for i in must)) if must else frozenset()
    for i in sorted(open_ - kept, key=lambda i: -scores[i] * seconds[i]):
        new = closures[i] - kept
        if not new:
            continue
        gain, cost = sum(scores[j] * seconds[j] for j in new), sum(seconds[j] for j in new)
        loose = [
            k
            for k in kept - pinned - closures[i]
            if not any(k in closures[j] for j in kept if j != k)
        ]
        for k in sorted(loose, key=lambda k: scores[k] * seconds[k]):
            if scores[k] * seconds[k] >= gain:
                break
            if used - seconds[k] + cost <= target:
                kept.remove(k)
                kept |= new
                used += cost - seconds[k]
                break
    fill()
    return kept


# --- ranges ---------------------------------------------------------------------------------


def subtract(ranges: list[Range], holes: list[Range]) -> list[Range]:
    result = []
    for a, b in ranges:
        cursor = a
        for s, e in sorted(holes):
            if e <= cursor or s >= b:
                continue
            if s > cursor:
                result.append((cursor, s))
            cursor = max(cursor, e)
        if cursor < b:
            result.append((cursor, b))
    return result


def frames_of(op: EditOp, tpf: int) -> Range:
    return op.start_tick // tpf, op.end_tick // tpf


def _quietest(audio: AudioAnalysis, a: float, b: float) -> float:
    """The quietest instant between two words that touch."""
    lo, hi = int((a - 0.06) / HOP_SECONDS), int((b + 0.06) / HOP_SECONDS) + 1
    piece = audio.envelope_db[max(lo, 0) : hi]
    if len(piece) < 3:
        return (a + b) / 2
    smooth = np.convolve(piece, [1, 2, 1], mode="same")[1:-1]
    return (max(lo, 0) + 1.5 + int(np.argmin(smooth))) * HOP_SECONDS


def _gap(audio: AudioAnalysis, a: float, b: float) -> tuple[float, float]:
    """Where a cut may start after sound that ends at a, and end before sound that starts at b."""
    if b - a > 0.25:
        return a + min(TAIL, 0.6 * (b - a)), b - min(LEAD, 0.4 * (b - a))
    point = _quietest(audio, a, b)
    return point, point


def moment_range(f: Footage, first: int, last: int) -> Range:
    """Frames to remove so that moments first..last go and their neighbours stay whole."""
    m, end = f.moments, f.total / f.fps
    # A wordless stretch already starts and ends clear of the words around it.
    start, stop = m[first].start, m[last].end
    if first == 0:
        start = 0.0
    elif m[first].transcript:
        start = _gap(f.audio, m[first - 1].end, m[first].start)[0]
    if last == len(m) - 1:
        stop = end
    elif m[last].transcript:
        stop = _gap(f.audio, m[last].end, m[last + 1].start)[1]
    a = max(0, round(start * f.fps))
    return a, min(f.total, max(a, round(stop * f.fps)))


# --- cuts -----------------------------------------------------------------------------------


def _op(f: Footage, span: Range, category: str, reason: str, confidence: float) -> EditOp:
    return EditOp(
        id=f"{category}-{span[0]}",
        type=OpType.CUT,
        start_tick=span[0] * f.ticks_per_frame,
        end_tick=span[1] * f.ticks_per_frame,
        track="v1",
        params={"category": category},
        reason=reason,
        confidence=round(confidence, 2),
        created_by="ai",
    )


def silences(f: Footage, pace: Pace) -> list[EditOp]:
    """Pauses to remove. The pause before a payoff, and silence that builds tension, stay."""
    found = find_silences(f.audio, f.words, f.ticks_per_frame, f.total, pace)
    result = []
    for op in found:
        a, b = op.start_tick / TICKS_PER_SECOND, op.end_tick / TICKS_PER_SECOND
        after = next((m for m in f.moments if m.start >= b - 0.05), None)
        if after and after.kind in NEEDS_ITS_PAUSE and b - a <= LONGEST_KEPT_PAUSE:
            continue
        inside = [m for m in f.moments if m.start < b and m.end > a and not m.transcript]
        # Quiet between loud moments may be tension. Only a fast pace takes that risk.
        tense = pace in ("relaxed", "natural")
        if any((tense and m.kind != "dead") or m.scores.action > 0.6 for m in inside):
            continue
        result.append(op)
    return result


def stumbles(f: Footage) -> list[EditOp]:
    """Filler words and immediate repeats such as 'the the'."""
    ops = []
    for i, w in enumerate(f.words):
        said = plain(w.text)
        after = f.words[i + 1] if i + 1 < len(f.words) else None
        filler = bool(said) and set(said) <= FILLER_WORDS
        twice = (
            after is not None
            and bool(said)
            and said == plain(after.text)
            and said[0] not in DOUBLES
            and not w.text[-1:].isdigit()
            and not w.text.endswith((".", "?", "!"))
            and after.start - w.end < 0.6
        )
        if not (filler or twice) or w.confidence < 0.4:
            continue
        before = f.words[i - 1].end if i else 0.0
        start = _gap(f.audio, before, w.start)[0] if i else 0.0
        end = _gap(f.audio, w.end, after.start)[1] if after else w.end
        span = round(start * f.fps), min(round(end * f.fps), f.total)
        if span[1] - span[0] >= 3:
            word = " ".join(said)
            reason = f'Filler word "{word}"' if filler else f'"{word}" said twice'
            ops.append(_op(f, span, "filler", reason, w.confidence))
    return ops


def length(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


def _quote(f: Footage, first: int, last: int) -> str:
    text = next((t for i in range(first, last + 1) if (t := f.moments[i].transcript)), None)
    if text is None:
        return ""
    short = text if len(text) <= 48 else text[:45].rsplit(" ", 1)[0] + "..."
    more = sum(1 for i in range(first, last + 1) if f.moments[i].transcript) - 1
    return f'"{short}"' + (f" and {more} more" if more > 0 else "") + ": "


def _pieces(f: Footage, small: list[EditOp], removed: list[Range]) -> list[EditOp]:
    """Pauses and stumbles outside the removed moments, without overlaps."""
    taken, result = list(removed), []
    for op in small:
        whole = frames_of(op, f.ticks_per_frame)
        for a, b in subtract([whole], taken):
            shortest = 0.09
            if op.params["category"] == "silence":
                # The rest of a pause beside a removed moment is the room left on purpose.
                shortest = MIN_REMOVED if (a, b) == whole else TAIL + LEAD
            if (b - a) / f.fps < shortest:
                continue
            tpf = f.ticks_per_frame
            changes = {"start_tick": a * tpf, "end_tick": b * tpf}
            changes["id"] = f"{op.params['category']}-{a}"  # type: ignore[assignment]
            result.append(op.model_copy(update=changes))
            taken.append((a, b))
    return result


def cut(f: Footage, choice: Choice) -> list[EditOp]:
    """The complete set of AI cuts for a plan."""
    small = silences(f, choice.pace)
    if choice.pace != "relaxed":
        small = [*stumbles(f), *small]
    n = len(f.moments)
    repeats = {
        i: j
        for i, j in repeated_takes(f.moments, f.vectors).items()
        if i not in choice.must_keep and j not in choice.must_remove
    }
    closures = needs(f.moments)
    dropped = {i: "you asked to leave this out" for i in choice.must_remove}
    if choice.open_on is not None:
        needed = closures[choice.open_on].union(*(closures[i] for i in choice.must_keep))
        for i in range(choice.open_on):
            if i not in needed:
                dropped.setdefault(i, "so the video opens on its strongest moment")
    banned = frozenset(dropped)
    for i in repeats:
        at = length(f.moments[repeats[i]].start)
        dropped.setdefault(i, f"said again at {at}; the later take stays")
    for i, m in enumerate(f.moments):
        if m.kind in ("dead", "filler") and i not in choice.must_keep:
            dropped.setdefault(i, "nothing happens" if m.kind == "dead" else "small talk")
    if len(dropped) == n:  # nothing but dead air by our measure, so the measure is wrong
        dropped = {i: r for i, r in dropped.items() if i in banned}
        small = []
    must = frozenset(choice.must_keep - banned)
    # What a kept moment needs stays too, unless the user asked to remove it or it is said again.
    hard = banned | frozenset(repeats)
    for i in range(n):
        if i in must:
            for d in closures[i] - hard:
                dropped.pop(d, None)
        elif i not in dropped and (gone := closures[i] & banned):
            line = length(f.moments[min(gone)].start)
            dropped[i] = f"makes no sense without the part at {line}, which is removed"
        elif i not in dropped:
            for d in closures[i] - hard:
                dropped.pop(d, None)

    kept = set(range(n)) - set(dropped)
    reasons = dict(dropped)
    if choice.target_seconds is not None:
        mask = np.zeros(f.total + 1)
        for op in small:
            a, b = frames_of(op, f.ticks_per_frame)
            mask[a:b] = 1
        gone_before = np.concatenate(([0], np.cumsum(mask)))
        spans = [moment_range(f, i, i) for i in range(n)]
        seconds = [max(0.05, (b - a - (gone_before[b] - gone_before[a])) / f.fps) for a, b in spans]
        scores = [keep_score(m, choice.weights) for m in f.moments]
        # A setup may point at a dropped earlier take; the later one stands in for it.
        links = [frozenset(repeats.get(d, d) for d in c) - (frozenset(dropped) - {i})
                 for i, c in enumerate(closures)]  # fmt: skip
        # The real length depends on which neighbours stay, so aim again from the measured result.
        aim, best = choice.target_seconds, float("inf")
        for _ in range(6):
            trial = select(scores, seconds, links, aim, must, frozenset(dropped) - must)
            left = f.total - sum(b - a for a, b in _all(f, _runs(f, trial), small))
            over = left / f.fps - choice.target_seconds
            slack = max(1.0, 0.02 * choice.target_seconds)
            miss = -over if over <= slack else 1000 + over  # too long is worse than too short
            if miss < best:
                kept, best = trial, miss
            if -0.03 * choice.target_seconds <= over <= slack:
                break
            aim = max(1.0, aim - over)
        limit = length(choice.target_seconds)
        for i in set(range(n)) - kept - set(dropped):
            reasons[i] = f"{f.moments[i].kind}, less important for a {limit} video"

    ops: list[EditOp] = []
    removed: list[Range] = []
    for first, last in _groups(kept, reasons, n):
        span = moment_range(f, first, last)
        if removed:
            # Moments removed side by side share an edge, or stray frames would flash between them.
            joined = first - 1 not in kept
            span = removed[-1][1] if joined else max(span[0], removed[-1][1]), span[1]
        if span[1] <= span[0]:
            continue
        removed.append(span)
        category = "repeat" if first in repeats and first in dropped else "story"
        if f.moments[first].kind == "dead" and first in dropped:
            category = "dead"
        text = f"{_quote(f, first, last)}{reasons[first]}"
        weak = np.mean([keep_score(f.moments[i], choice.weights) for i in range(first, last + 1)])
        sure = 0.9 if first in dropped else float(np.clip(1 - weak, 0.3, 0.95))
        ops.append(_op(f, span, category, text[0].upper() + text[1:], sure))
    ops += _pieces(f, small, removed)
    return sorted(ops, key=lambda o: o.start_tick)


def _groups(kept: set[int], reasons: dict[int, str], n: int) -> list[Range]:
    """Neighbouring removed moments with the same reason become one operation."""
    groups: list[Range] = []
    for i in range(n):
        if i in kept:
            continue
        if groups and groups[-1][1] == i - 1 and reasons.get(i - 1) == reasons.get(i):
            groups[-1] = (groups[-1][0], i)
        else:
            groups.append((i, i))
    return groups


def _runs(f: Footage, kept: set[int]) -> list[Range]:
    groups = _groups(kept, {}, len(f.moments))
    return [moment_range(f, a, b) for a, b in groups]


def _all(f: Footage, removed: list[Range], small: list[EditOp]) -> list[Range]:
    pieces = [frames_of(o, f.ticks_per_frame) for o in _pieces(f, small, removed)]
    return [*removed, *pieces]


def covered(f: Footage, i: int, ops: Sequence[EditOp]) -> bool:
    """Whether most of a moment is removed."""
    m, tpf, fps = f.moments[i], f.ticks_per_frame, f.fps
    gone = sum(
        max(0.0, min(m.end, o.end_tick / tpf / fps) - max(m.start, o.start_tick / tpf / fps))
        for o in ops
    )
    return bool(gone > 0.5 * (m.end - m.start))
