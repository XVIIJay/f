"""Turns a direction into an edit: first the cut, then everything on top of it."""

from collections.abc import Callable, Collection, Sequence
from typing import Any

import numpy as np

from .. import db
from ..analysis.places import PlacesAnalysis
from ..analysis.subjects import SubjectsAnalysis
from ..analysis.vision import PictureAnalysis
from ..compiler import compile_edl, is_kept, output_frame
from ..edl import EDL, TRACK_OF, Asset, CaptionStyle, EditOp, OpType
from .arrange import cuts_on_beats
from .cutter import Choice, Footage, Range, covered, cut, frames_of, moment_range, subtract
from .events import Scene
from .forms import AMOUNT_KINDS, KIND_TYPES, Direction, PolishKind, choice_of
from .framing import plan_framing
from .polish import make_work, polish
from .scope import Target, TickRange, decided, propose

EARLY_SOUND = 0.13  # seconds the next sentence is heard before it is seen
SMALL = {"silence", "filler", "dead"}
FAST, SLOW = 400, 50  # percent


def aimed(d: Direction, target: Target, footage: Footage) -> Target:
    """What a direction may change: the user's selection, or the part the request names."""
    if target.kind != "all" or d.part is None:
        return target
    tpf, fps = footage.ticks_per_frame, footage.fps
    a, b = round(d.part.start * fps), min(footage.total, round(d.part.end * fps))
    return Target(kind="ranges", ranges=[TickRange(start_tick=a * tpf, end_tick=b * tpf)])


def _cuts(base: EDL, footage: Footage, d: Direction) -> list[EditOp]:
    keep, remove = decided(base, footage.moments)
    choice = choice_of(d)
    # What the user did by hand wins, but only where the plan does not say otherwise.
    ops = cut(
        footage,
        Choice(
            pace=choice.pace,
            target_seconds=choice.target_seconds,
            must_keep=choice.must_keep | (keep - choice.must_remove),
            must_remove=choice.must_remove | (remove - choice.must_keep),
            weights=choice.weights,
            open_on=choice.open_on,
        ),
    )
    for numbers, percent, reason in (
        (d.speed_up, FAST, "Shown four times as fast"),
        (d.slow_down, SLOW, "Shown in slow motion"),
    ):
        ops = _speeds(footage, ops, sorted(set(numbers) - set(d.remove)), percent, reason)
    return _early_sound(footage, sorted(ops, key=lambda o: o.start_tick))


def _speeds(
    f: Footage, ops: list[EditOp], numbers: Sequence[int], percent: int, reason: str
) -> list[EditOp]:
    spans: list[Range] = []
    for i in numbers:
        a, b = moment_range(f, i, i)
        if spans and a - spans[-1][1] < f.fps:
            spans[-1] = (spans[-1][0], b)
        elif b - a >= f.fps / 2:
            spans.append((a, b))
    tpf = f.ticks_per_frame
    for a, b in spans:
        # Pauses inside go by quickly anyway. A cut that reaches over an edge stays.
        for op in ops:
            x, y = frames_of(op, tpf)
            if x <= a < y < b:
                a = y
            elif a < x < b <= y:
                b = x
        if b - a < f.fps / 2:
            continue
        ops = [
            o
            for o in ops
            if o.params.get("category") not in SMALL
            or o.end_tick <= a * tpf
            or o.start_tick >= b * tpf
        ]
        params = {"startPercent": percent, "endPercent": percent}
        ops.append(
            EditOp(
                id=f"speed-{a}", type=OpType.SPEED, start_tick=a * tpf, end_tick=b * tpf,
                track=TRACK_OF[OpType.SPEED], params=params, reason=reason, confidence=0.8,
                created_by="ai",
            )
        )  # fmt: skip
    return ops


def _early_sound(f: Footage, ops: list[EditOp]) -> list[EditOp]:
    """After a jump the next sentence is heard a moment before it is seen, which hides the jump."""
    tpf, fps = f.ticks_per_frame, f.fps
    n = round(EARLY_SOUND * fps)
    starts = np.array([w.start for w in f.words])
    ends = np.array([w.end for w in f.words])
    result = []
    for i, op in enumerate(ops):
        a, b = frames_of(op, tpf)
        following = frames_of(ops[i + 1], tpf)[0] if i + 1 < len(ops) else f.total
        k = int(np.searchsorted(starts, b / fps))
        before = ends[: int(np.searchsorted(starts, a / fps))]
        if (
            op.type is OpType.CUT
            and op.params["category"] not in ("silence", "filler")
            and a > 0
            and k < len(starts)
            and n / fps * 0.6 <= starts[k] - b / fps <= 0.4
            and len(before)
            and before.max() <= (a - n) / fps
            and following > b + 3 * n
        ):
            op = op.model_copy(
                update={"end_tick": (b + n) * tpf, "params": op.params | {"soundShift": -n}}
            )
        result.append(op)
    return result


def locked_cut(
    base: EDL, footage: Footage, d: Direction, target: Target
) -> tuple[EDL, list[EditOp]]:
    """The edit with only its cuts changed, and the cuts that were proposed."""
    if not d.cut:
        return base, []
    fresh = _cuts(base, footage, d)
    return propose(base, fresh, aimed(d, target, footage), KIND_TYPES["cut"]), fresh


def finished_seconds(base: EDL, footage: Footage, d: Direction, target: Target) -> float:
    return compile_edl(locked_cut(base, footage, d, target)[0]).total_frames / footage.fps


def finished_time(edl: EDL, footage: Footage) -> Callable[[float], float | None] | None:
    """Where a second of the recording is seen in the finished video. None if nothing is cut."""
    plan = compile_edl(edl)
    if plan.total_frames == footage.total:
        return None

    def when(seconds: float) -> float | None:
        frame = min(footage.total - 1, round(seconds * footage.fps))
        if not is_kept(plan.segments, frame):
            return None
        return output_frame(plan.segments, frame) / footage.fps

    return when


def count(edl: EDL) -> dict[str, int]:
    """Edits of each kind that are switched on."""
    on = [o.type for o in edl.ops if o.enabled]
    return {k: sum(t in types for t in on) for k, types in KIND_TYPES.items()}


def apply(base: EDL, result: dict[str, Any], kinds: Collection[str] | None = None) -> EDL:
    """The edit a planned result leads to. `kinds` leaves parts of it out."""
    chosen = [k for k in result["kinds"] if kinds is None or k in kinds]
    types = {t for k in chosen for t in KIND_TYPES[k]}
    if result.get("aspect") == "source":
        types -= KIND_TYPES["reframe"]  # the framing waits until another shape is wanted again
    ops = [EditOp.model_validate(o) for o in result["ops"]]
    style = result.get("captionStyle") if "captions" in chosen else None
    return propose(
        base,
        [o for o in ops if o.type in types],
        Target.model_validate(result["target"]),
        types,
        [Asset.model_validate(a) for a in result["assets"]],
        CaptionStyle.model_validate(style) if style else None,
        result.get("aspect") if "reframe" in chosen else None,
    )


def outcome(
    base: EDL,
    footage: Footage,
    d: Direction,
    target: Target,
    seen: tuple[PictureAnalysis, PlacesAnalysis] | None = None,
    subjects: Callable[[], SubjectsAnalysis] | None = None,
    **tools: Any,
) -> dict[str, Any]:
    """Everything a direction leads to, and what the person sees about it.

    `seen` and `tools` (see polish.Work) are needed for anything beyond cutting.
    """
    goal = aimed(d, target, footage)
    after, fresh = locked_cut(base, footage, d, target)
    result: dict[str, Any] = {
        "ops": fresh, "kinds": ["cut"] if d.cut else [], "assets": [], "captionStyle": None,
        "target": goal.model_dump(by_alias=True), "notes": [], "planners": {}, "aspect": None,
    }  # fmt: skip
    framed: list[EditOp] = []
    if d.aspect and subjects and goal.kind == "all":
        result["kinds"].append("reframe")
        result["aspect"] = d.aspect
        if d.aspect != "source":
            size = base.sources[0]
            framed, notes, who = plan_framing(
                subjects(), footage, size.width / size.height, d.layout,
                tools.get("request", ""), tools.get("model"), tools.get("budget"),
            )  # fmt: skip
            result["planners"]["reframe"] = who
            after = propose(after, framed, goal, KIND_TYPES["reframe"], aspect=d.aspect)
        else:
            notes = []
            after = after.model_copy(update={"aspect": "source"})
        result["notes"] += notes
        result["ops"] = [*fresh, *framed]
    amounts: dict[PolishKind, Any] = {k: getattr(d, k) for k in AMOUNT_KINDS}
    if seen and any(a != "keep" for a in amounts.values()):
        shown = KIND_TYPES["cut"] | KIND_TYPES["reframe"]
        timing = [o for o in after.ops if o.type in shown or o.params.get("kind") == "freeze"]
        plan = compile_edl(after.model_copy(update={"ops": timing}))
        starts = []
        for b in d.beats:
            own = [footage.moments[i] for i in range(b.first, b.last + 1)]
            frames = [round(m.start * footage.fps) for m in own]
            starts += [f for f in frames if is_kept(plan.segments, f + 2)][:1]
        scene = Scene(after, plan, footage, *seen, starts, goal.frames(footage.ticks_per_frame))
        work = make_work(scene, pace=d.pace, mood=d.mood, language=d.caption_language, **tools)
        added = polish(work, amounts, d.caption_style)
        result["ops"] = [*fresh, *framed, *added.ops]
        result["kinds"] += [k for k in AMOUNT_KINDS if k in added.kinds]
        result["notes"] += added.notes
        result["planners"] |= added.planner
        if added.style:
            result["captionStyle"] = added.style.model_dump(by_alias=True)
        used = {o.params.get("assetId") for o in added.ops}
        result["assets"] = [r["document"] for r in work.library if r["id"] in used]
    result["ops"] = [o.model_dump(mode="json", by_alias=True) for o in result["ops"]]
    final = apply(base, result)
    if d.cut and any(o.type is OpType.MUSIC and o.enabled for o in final.ops):
        plan = compile_edl(final)
        scene = Scene(final, plan, footage, *(seen or _NOTHING_SEEN), [])
        moved = cuts_on_beats(final, scene, [a for a, _ in scene.shots()[1:]])
        begins = {o.end_tick: o.start_tick for o in moved.ops if o.type is OpType.CUT}
        for o in result["ops"]:
            if o["type"] == "cut" and o["endTick"] in begins:
                o["startTick"] = begins[o["endTick"]]
        final = apply(base, result)
    return result | _shown(final, base, footage, d)


_NOTHING_SEEN = (
    PictureAnalysis(interval=1, motion=[], shots=[], black=[]),
    PlacesAnalysis(interval=1, faces=[], moving=[], fixed=[]),
)


def _shown(final: EDL, base: EDL, footage: Footage, d: Direction) -> dict[str, Any]:
    cuts = [o for o in final.ops if o.enabled and o.type is OpType.CUT]
    whole = [(0, footage.total)]
    stays = subtract(whole, [frames_of(o, footage.ticks_per_frame) for o in cuts])
    kept = {i for i in range(len(footage.moments)) if not covered(footage, i, cuts)}
    locked = [o.type for o in base.ops if o.locked]
    stay = {
        k: sum(t in KIND_TYPES[k] for t in locked) for k in AMOUNT_KINDS if getattr(d, k) == "none"
    }
    return {
        "seconds": round(compile_edl(final).total_frames / footage.fps, 2),
        # Neighbouring removed pieces are one cut to the viewer.
        "cuts": sum(1 for a, _ in subtract(whole, stays) if a > 0),
        "counts": count(final),
        "yours": {k: n for k, n in stay.items() if n},
        "beats": [
            {
                "title": b.title,
                "startMs": footage.moments[b.first].start_ms,
                "endMs": footage.moments[b.last].end_ms,
                "kept": any(i in kept for i in range(b.first, b.last + 1)),
            }
            for b in d.beats
        ],
        "kept": len(kept),
        "moments": len(footage.moments),
    }


def tools_for(conn: db.Conn, **more: Any) -> dict[str, Any]:
    """The library and the spelling list of the workspace."""
    from ..library import rows

    words = conn.execute("SELECT heard, written FROM dictionary ORDER BY heard").fetchall()
    return {
        "library": rows(conn), "dictionary": {r["heard"]: r["written"] for r in words}, **more
    }  # fmt: skip
