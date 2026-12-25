"""Keeps a scoped request scoped. The check compares two edits and trusts nobody, model or code."""

from collections.abc import Collection, Sequence
from typing import Annotated, Any, Literal

import numpy as np
from pydantic import Field

from ..compiler import CompileError, CompileIssue, compile_edl
from ..edits import merge_ai_cuts
from ..edl import EDL, TRACK_OF, Aspect, Asset, CaptionStyle, EditOp, Model, OpType
from ..timebase import seconds_to_ticks, ticks_per_frame
from .cutter import Range, frames_of, subtract
from .moments import Moment

Tick = Annotated[int, Field(strict=True, ge=0)]
CUTS = (OpType.CUT,)
SOUND_ROOM = seconds_to_ticks(0.7)  # two sounds closer than this disturb each other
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
    if frames_of(op, tpf) == (a, b):
        return op
    # The sound may change earlier than the picture only at the end that was planned.
    params = {k: v for k, v in op.params.items() if k != "soundShift"}
    return op.model_copy(update={"start_tick": a * tpf, "end_tick": b * tpf, "params": params})


def fit(
    base: EDL, fresh: list[EditOp], target: Target, types: Collection[OpType] = CUTS
) -> list[EditOp]:
    """New AI ops of the given types inside the target; everything else exactly as it was."""
    if target.kind == "track":
        types = [t for t in types if TRACK_OF.get(t) == target.track]
    result = [o for o in base.ops if o.type not in types]
    if OpType.CUT in types:
        cuts = base.model_copy(update={"ops": [o for o in base.ops if o.type is OpType.CUT]})
        result += _fit_cuts(cuts, [o for o in fresh if o.type is OpType.CUT], target)
    for type_ in types:
        if type_ is not OpType.CUT:
            old = [o for o in base.ops if o.type is type_]
            result += _fit_others(old, [o for o in fresh if o.type is type_], target, _tpf(base))
    return _unique(sorted(result, key=lambda o: (o.start_tick, o.id)))


def _unique(ops: list[EditOp]) -> list[EditOp]:
    """Locked ops keep their ids; others step aside."""
    used = {o.id for o in ops if o.locked}
    result = []
    for op in ops:
        id_ = op.id
        while not op.locked and id_ in used:
            id_ += "a"
        used.add(id_)
        result.append(op if id_ == op.id else op.model_copy(update={"id": id_}))
    return result


def _fit_others(old: list[EditOp], fresh: list[EditOp], target: Target, tpf: int) -> list[EditOp]:
    """What the user made, changed or switched off stays, and nothing new is put on top of it."""
    scope = target.frames(tpf)

    def inside(op: EditOp) -> bool:
        a, b = frames_of(op, tpf)
        return scope is None or any(a >= x and b <= y for x, y in scope)

    keep = [o for o in old if o.locked or not inside(o)]
    room = SOUND_ROOM if fresh and fresh[0].type is OpType.SFX else 0
    return keep + [
        o
        for o in fresh
        if inside(o)
        and not any(k.start_tick < o.end_tick + room and k.end_tick > o.start_tick - room
                    for k in keep)
    ]  # fmt: skip


def _fit_cuts(base: EDL, fresh: list[EditOp], target: Target) -> list[EditOp]:
    tpf, total = _tpf(base), base.sources[0].duration_frames
    scope = target.frames(tpf)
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
    before: EDL,
    after: EDL,
    target: Target,
    types: Collection[OpType],
    aspect: Aspect | None = None,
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
    if before.caption_style != after.caption_style and (
        OpType.CAPTION not in types or target.kind != "all"
    ):
        issues.append(CompileIssue("OUT_OF_SCOPE", "the caption style would change"))
    if after.aspect != before.aspect and (after.aspect != aspect or target.kind != "all"):
        issues.append(CompileIssue("OUT_OF_SCOPE", "the shape of the picture would change"))
    same = ("sources", "tracks", "markers", "splits", "muted_audio_tracks", "levels", "opening")
    for name in same:
        if getattr(before, name) != getattr(after, name):
            issues.append(CompileIssue("OUT_OF_SCOPE", f"{name} would change"))
    return issues


def propose(
    base: EDL,
    fresh: list[EditOp],
    target: Target,
    types: Collection[OpType] = CUTS,
    assets: Sequence[Asset] = (),
    style: CaptionStyle | None = None,
    aspect: Aspect | None = None,
) -> EDL:
    """The edit a plan leads to. Raises CompileError if it is invalid or leaves the target."""
    ops = fit(base, fresh, target, types)
    changes: dict[str, Any] = {"ops": ops, "assets": used_assets(ops, [*base.assets, *assets])}
    if style and target.kind == "all":
        changes["caption_style"] = style
    if aspect and target.kind == "all":
        changes["aspect"] = aspect
    after = base.model_copy(update=changes)
    if issues := violations(base, after, target, types, aspect):
        raise CompileError(issues)
    compile_edl(after)
    return after


def used_assets(ops: Sequence[EditOp], known: Sequence[Asset]) -> list[Asset]:
    """The assets the ops refer to, each once. A newer description replaces an older one."""
    ids = {o.params.get("assetId") for o in ops}
    return sorted({a.id: a for a in known if a.id in ids}.values(), key=lambda a: a.id)


def decided(base: EDL, moments: list[Moment]) -> tuple[frozenset[int], frozenset[int]]:
    """Moments the user already chose to keep and to remove, by editing them."""
    tpf = _tpf(base)
    fps = float(base.sources[0].frame_rate.fraction)
    keep: set[int] = set()
    remove: set[int] = set()
    for op in base.ops:
        if (
            op.type is not OpType.CUT
            or not op.locked
            or (op.enabled is False and op.params["category"] not in KEEPS_CONTENT)
        ):
            continue
        a, b = (f / fps for f in frames_of(op, tpf))
        for i, m in enumerate(moments):
            if min(b, m.end) - max(a, m.start) > 0.5 * (m.end - m.start):
                (remove if op.enabled else keep).add(i)
    return frozenset(keep - remove), frozenset(remove)
