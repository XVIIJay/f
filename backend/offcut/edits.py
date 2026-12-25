"""Pure operations on EDLs: applying user changes, merging new AI cuts, and comparing versions."""

from collections.abc import Sequence
from typing import Any, Literal

from pydantic import Field

from .analysis.silence import MIN_REMOVED
from .compiler import CompileError, CompileIssue, compile_edl
from .edl import EDL, Aspect, Asset, CaptionStyle, EditOp, Levels, Marker, Model, Opening
from .timebase import TICKS_PER_SECOND, seconds_to_ticks, ticks_to_seconds

SMALL_CUTS = {"silence", "filler", "dead"}


class OpChange(Model):
    """Put replaces or adds the op with that id. Delete removes it."""

    action: Literal["put", "delete"]
    id: str = Field(min_length=1, max_length=100)
    op: EditOp | None = None


class EdlPatch(Model):
    label: str = Field(min_length=1, max_length=200)
    ops: list[OpChange] = Field(default=[], max_length=5000)
    markers: list[Marker] | None = Field(default=None, max_length=5000)
    splits: list[int] | None = Field(default=None, max_length=5000)
    muted_audio_tracks: list[int] | None = Field(default=None, max_length=100)
    caption_style: CaptionStyle | None = None
    levels: Levels | None = None
    aspect: Aspect | None = None
    opening: Opening | Literal["none"] | None = None


def apply_patch(edl: EDL, patch: EdlPatch, version: int, library: Sequence[Asset] = ()) -> EDL:
    """A user's change as a new EDL. Whatever the user touches is locked against the AI.

    `library` describes the files that the changed ops use, if they are new to this edit.
    """
    ops = {o.id: o for o in edl.ops}
    issues = []
    for change in patch.ops:
        old = ops.get(change.id)
        if change.action == "delete":
            if ops.pop(change.id, None) is None:
                issues.append(CompileIssue("UNKNOWN_OP", "there is no such op", change.id))
            continue
        if change.op is None or change.op.id != change.id:
            issues.append(CompileIssue("SCHEMA", "put needs an op with the same id", change.id))
            continue
        # Who made an op, and why, cannot be rewritten by a client.
        fixed: dict[str, Any] = {"locked": True, "created_by": "user", "confidence": 1.0}
        if old:
            fixed |= {
                "created_by": old.created_by,
                "reason": old.reason,
                "confidence": old.confidence,
            }
        ops[change.id] = change.op.model_copy(update=fixed)
    if issues:
        raise CompileError(issues)
    updates: dict[str, Any] = {
        "version": version,
        "parent_version": edl.version,
        "ops": sorted(ops.values(), key=lambda o: (o.start_tick, o.id)),
    }
    if patch.markers is not None:
        updates["markers"] = sorted(patch.markers, key=lambda m: m.tick)
    if patch.splits is not None:
        updates["splits"] = sorted(set(patch.splits))
    if patch.muted_audio_tracks is not None:
        updates["muted_audio_tracks"] = sorted(set(patch.muted_audio_tracks))
    if patch.caption_style is not None:
        updates["caption_style"] = patch.caption_style
    if patch.levels is not None:
        updates["levels"] = patch.levels
    if patch.aspect is not None:
        updates["aspect"] = patch.aspect
    if patch.opening is not None:
        updates["opening"] = None if patch.opening == "none" else patch.opening
    used = {o.params.get("assetId") for o in ops.values()}
    known = {a.id: a for a in [*edl.assets, *library] if a.id in used}
    updates["assets"] = sorted(known.values(), key=lambda a: a.id)
    result = edl.model_copy(update=updates)
    compile_edl(result)
    return result


def merge_ai_cuts(
    base: list[EditOp],
    fresh: list[EditOp],
    ticks_per_frame: int,
    keep: Sequence[EditOp] = (),
) -> list[EditOp]:
    """Keep every locked op, and those in `keep`, and fit the new AI cuts around them.

    Footage the user chose to keep stays: a new cut of a pause that touches a switched-off op is
    dropped, and a longer cut goes around it. A pause the user kept does not save the whole
    passage around it, though.
    """
    locked = [*(o for o in base if o.locked), *keep]
    used = {o.id for o in locked}
    result = list(locked)
    for op in fresh:
        hits = [o for o in locked if o.start_tick < op.end_tick and o.end_tick > op.start_tick]
        off = [o for o in hits if not o.enabled]
        if op.params.get("category") in SMALL_CUTS and off:
            continue
        ignored = {
            o.id
            for o in off
            if o.params.get("category") in SMALL_CUTS
            and o.start_tick >= op.start_tick
            and o.end_tick <= op.end_tick
        }
        hits = [o for o in hits if o.id not in ignored]
        pieces, cursor = [], op.start_tick
        for hit in sorted(hits, key=lambda o: o.start_tick):
            pieces.append((cursor, hit.start_tick))
            cursor = max(cursor, hit.end_tick)
        pieces.append((cursor, op.end_tick))
        for start, end in pieces:
            if end - start < (seconds_to_ticks(MIN_REMOVED) if hits else 1):
                continue
            id_ = f"cut-{start // ticks_per_frame}"  # stable, so equal edits have equal ops
            while id_ in used:
                id_ += "a"
            used.add(id_)
            result.append(op.model_copy(update={"id": id_, "start_tick": start, "end_tick": end}))
    return sorted(result, key=lambda o: (o.start_tick, o.id))


def diff(a: EDL, b: EDL) -> dict[str, Any]:
    """What changed from a to b, by op."""
    before, after = {o.id: o for o in a.ops}, {o.id: o for o in b.ops}

    def view(ids: list[str], ops: dict[str, EditOp]) -> list[dict[str, Any]]:
        return [ops[i].model_dump(mode="json", by_alias=True) for i in ids]

    changed = [i for i in after if i in before and after[i] != before[i]]
    seconds = [
        ticks_to_seconds(
            compile_edl(e).total_frames * TICKS_PER_SECOND * e.sources[0].frame_rate.den
        )
        / e.sources[0].frame_rate.num
        for e in (a, b)
    ]
    return {
        "added": view([i for i in after if i not in before], after),
        "removed": view([i for i in before if i not in after], before),
        "changed": [
            {"before": v, "after": w}
            for v, w in zip(view(changed, before), view(changed, after), strict=True)
        ],
        "secondsBefore": seconds[0],
        "secondsAfter": seconds[1],
    }
