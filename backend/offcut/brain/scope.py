"""Keeps a scoped request scoped. The check compares two edits and trusts nobody, model or code."""

from collections.abc import Collection
from typing import Annotated, Literal

import numpy as np
from pydantic import Field

from ..compiler import CompileError, CompileIssue, compile_edl
from ..edits import merge_ai_cuts
from ..edl import EDL, EditOp, Model, OpType
from ..timebase import ticks_per_frame
from .cutter import Range, frames_of, subtract
from .moments import Moment

Tick = Annotated[int, Field(strict=True, ge=0)]
KEEPS_CONTENT = {"manual", "story", "repeat"}  # switching these off means: I want this footage


class TickRange(Model):
    start_tick: Tick
    end_tick: Tick


class Target(Model):
    """What a request may change."""

    kind: Literal["all", "ranges", "track"] = "all"
    ranges: list[TickRange] = Field(default=[], max_length=500)
    track: str | None = None

    def frames(self, tpf: int) -> list[Range] | None:
        """Whole frames inside the target, merged. None means everything."""
        if self.kind != "ranges":
            return None
        spans = sorted(
            (-(-r.start_tick // tpf), r.end_tick // tpf)
            for r in self.ranges
            if r.end_tick > r.start_tick
        )
        merged: list[Range] = []
        for a, b in spans:
            if merged and a <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
            else:
                merged.append((a, b))
        return merged


def _tpf(edl: EDL) -> int:
    return ticks_per_frame(edl.sources[0].frame_rate.fraction)


def _place(op: EditOp, a: int, b: int, tpf: int) -> EditOp:
    place = {"start_tick": a * tpf, "end_tick": b * tpf}
    return op if frames_of(op, tpf) == (a, b) else op.model_copy(update=place)


def fit(base: EDL, fresh: list[EditOp], target: Target) -> list[EditOp]:
    """New AI cuts inside the target; everything else exactly as it was."""
    tpf, total = _tpf(base), base.sources[0].duration_frames
    scope = target.frames(tpf)
    if target.kind == "track" and target.track not in {o.track for o in fresh} | {"v1"}:
        return list(base.ops)
    if scope is None:
        return merge_ai_cuts(base.ops, fresh, tpf)
    outside = subtract([(0, total)], scope)
    kept: list[EditOp] = []
    for op in base.ops:
        if op.locked:
            continue
        for n, (a, b) in enumerate(subtract([frames_of(op, tpf)], scope)):
            piece = _place(op, a, b, tpf)
            kept.append(piece if n == 0 else piece.model_copy(update={"id": f"{op.id}-{a}"}))
    inside = []
    for op in fresh:
        for a, b in subtract([frames_of(op, tpf)], outside):
            if b - a >= 2:
                inside.append(_place(op, a, b, tpf))
    return merge_ai_cuts([o for o in base.ops if o.locked], inside, tpf, keep=kept)


def _removed(edl: EDL, tpf: int) -> np.ndarray:
    mask = np.zeros(edl.sources[0].duration_frames, dtype=bool)
    for op in edl.ops:
        if op.type is OpType.CUT and op.enabled:
            a, b = frames_of(op, tpf)
            mask[a:b] = True
    return mask


def violations(
    before: EDL, after: EDL, target: Target, types: Collection[OpType]
) -> list[CompileIssue]:
    """Every change from before to after that the request did not allow."""
    tpf = _tpf(before)
    issues = []
    old, new = {o.id: o for o in before.ops}, {o.id: o for o in after.ops}
    scope = target.frames(tpf)
    for i in sorted(old.keys() | new.keys()):
        a, b = old.get(i), new.get(i)
        if a == b:
            continue
        if a and a.locked:
            issues.append(CompileIssue("LOCKED", "a locked op would change", i))
        for op in (a, b):
            if op is None:
                continue
            if op.type not in types:
                issues.append(CompileIssue("OUT_OF_SCOPE", f"{op.type} was not asked for", i))
            if target.kind == "track" and op.track != target.track:
                issues.append(CompileIssue("OUT_OF_SCOPE", f"track {op.track} would change", i))
            if scope is not None:
                s, e = frames_of(op, tpf)
                touches = any(s <= y and e >= x for x, y in scope)
                whole = any(s >= x and e <= y for x, y in scope)
                if not touches or (op.type is not OpType.CUT and not whole):
                    issues.append(CompileIssue("OUT_OF_SCOPE", "it is outside the selection", i))
    if scope is not None:
        changed = _removed(before, tpf) ^ _removed(after, tpf)
        for x, y in scope:
            changed[x:y] = False
        if changed.any():
            at = int(np.flatnonzero(changed)[0])
            issues.append(
                CompileIssue("OUT_OF_SCOPE", f"footage outside the selection changes at frame {at}")
            )
    for name in ("sources", "tracks", "markers", "splits", "muted_audio_tracks"):
        if getattr(before, name) != getattr(after, name):
            issues.append(CompileIssue("OUT_OF_SCOPE", f"{name} would change"))
    return issues


def propose(
    base: EDL, fresh: list[EditOp], target: Target, types: Collection[OpType] = (OpType.CUT,)
) -> EDL:
    """The edit a plan leads to. Raises CompileError if it is invalid or leaves the target."""
    after = base.model_copy(update={"ops": fit(base, fresh, target)})
    if issues := violations(base, after, target, types):
        raise CompileError(issues)
    compile_edl(after)
    return after


def decided(base: EDL, moments: list[Moment]) -> tuple[frozenset[int], frozenset[int]]:
    """Moments the user already chose to keep and to remove, by editing them."""
    tpf = _tpf(base)
    fps = float(base.sources[0].frame_rate.fraction)
    keep: set[int] = set()
    remove: set[int] = set()
    for op in base.ops:
        if not op.locked or (op.enabled is False and op.params["category"] not in KEEPS_CONTENT):
            continue
        a, b = (f / fps for f in frames_of(op, tpf))
        for i, m in enumerate(moments):
            if min(b, m.end) - max(a, m.start) > 0.5 * (m.end - m.start):
                (remove if op.enabled else keep).add(i)
    return frozenset(keep - remove), frozenset(remove)
