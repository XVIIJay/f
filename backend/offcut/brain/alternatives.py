"""Other ways to make one cut. Worked out from the footage, so they are instant and free."""

from ..analysis.silence import MIN_REMOVED
from ..compiler import CompileError, compile_edl
from ..edits import SMALL_CUTS, EdlPatch, OpChange, apply_patch
from ..edl import EDL, EditOp, Model
from .cutter import Footage, Weights, frames_of, keep_score, moment_range
from .moments import repeated_takes

BREATH = 0.45  # seconds of pause left by the gentle version
CLOSE = 0.04  # quiet left on each side by the tight version


class Alternative(Model):
    name: str
    detail: str
    seconds: float  # change of the finished length
    ops: list[OpChange]


def _short(text: str | None) -> str:
    text = text or ""
    return text if len(text) <= 60 else text[:57].rsplit(" ", 1)[0] + "..."


def alternatives(edl: EDL, op: EditOp, f: Footage) -> list[Alternative]:
    tpf, fps = f.ticks_per_frame, f.fps
    a, b = frames_of(op, tpf)
    found: list[Alternative] = []
    now = compile_edl(edl).total_frames

    def move(s: int, e: int) -> EditOp:
        return op.model_copy(update={"start_tick": s * tpf, "end_tick": e * tpf, "enabled": True})

    def add(name: str, detail: str, *new: EditOp) -> None:
        """The first of `new` replaces the op. AI pauses cut inside the new places give way."""
        changed = [n if i == 0 else n.model_copy(update={"id": f"{op.id}-alt{i}"})
                   for i, n in enumerate(new)]  # fmt: skip
        changes = [OpChange(action="put", id=n.id, op=n) for n in changed]
        for other in edl.ops:
            small = other.params.get("category") in SMALL_CUTS and not other.locked
            if (
                small
                and other.id != op.id
                and any(
                    n.enabled and other.start_tick < n.end_tick and other.end_tick > n.start_tick
                    for n in changed
                )
            ):
                changes.append(OpChange(action="delete", id=other.id))
        try:
            after = apply_patch(edl, EdlPatch(label=name, ops=changes), edl.version + 1)
        except CompileError:
            return  # it would collide with something the user decided
        seconds = round((compile_edl(after).total_frames - now) / fps, 2)
        found.append(Alternative(name=name, detail=detail, seconds=seconds, ops=changes))

    if op.enabled:
        add("Keep it", "Nothing is removed here.", op.model_copy(update={"enabled": False}))
    before = max((w.end for w in f.words if w.end <= a / fps + 0.02), default=0.0)
    after = min((w.start for w in f.words if w.start >= b / fps - 0.02), default=f.total / fps)

    if op.params["category"] in ("silence", "filler", "dead"):
        if (b - a) / fps - BREATH > MIN_REMOVED:
            half = round(BREATH * fps / 2)
            add("Leave a breath", f"Keeps {BREATH:.2f} s of the pause.", move(a + half, b - half))
        s, e = round((before + CLOSE) * fps), round((after - CLOSE) * fps)
        if b - a < e - s < (b - a) + 2 * fps:
            add("Tighter", "Cuts right up to the words on both sides.", move(s, e))
        return found

    inside = [
        i for i, m in enumerate(f.moments)
        if m.start * fps >= a - 3 and m.end * fps <= b + 3 and m.transcript
    ]  # fmt: skip
    if op.params["category"] == "repeat" and inside:
        later = repeated_takes(f.moments, f.vectors).get(inside[0])
        if later is not None:
            s, e = moment_range(f, later, later)
            quote = _short(f.moments[later].transcript)
            text = f"Keeps the first take and removes the later one: {quote}"
            add("Use the other take", text, move(s, e))
    if len(inside) > 1:
        ranked = sorted(inside, key=lambda i: -keep_score(f.moments[i], Weights()))
        for i in ranked[:2]:
            s, e = moment_range(f, i, i)
            pieces = [move(x, y) for x, y in ((a, max(a, s)), (min(b, e), b)) if y - x >= 2]
            if pieces:
                add("Keep one sentence", _short(f.moments[i].transcript), *pieces)
    return found
