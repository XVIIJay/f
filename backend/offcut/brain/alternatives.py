"""Other ways to make one edit. Worked out from the footage, so they are instant and free."""

from collections.abc import Sequence
from typing import Any

from ..analysis.silence import MIN_REMOVED
from ..compiler import CompileError, compile_edl, max_zoom, with_defaults
from ..edits import SMALL_CUTS, EdlPatch, OpChange, apply_patch
from ..edl import EDL, Asset, EditOp, Model, OpType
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


def alternatives(
    edl: EDL, op: EditOp, f: Footage, library: Sequence[dict[str, Any]] = ()
) -> list[Alternative]:
    if op.type is OpType.CUT:
        return _cuts(edl, op, f)
    return _others(edl, with_defaults(op), library)


def _others(edl: EDL, op: EditOp, library: Sequence[dict[str, Any]]) -> list[Alternative]:
    """The same place in the video with another move, sound, effect or position."""
    p = op.params
    options: list[tuple[str, str, dict[str, Any]]] = []
    tick = edl.sources[0]
    if op.type is OpType.ZOOM:
        scale = p["scale"]
        moves = {
            "punch": "Quick, with the event",
            "push": "Slow, builds up",
            "hold": "Stays closer for the whole time",
            "pull": "Starts close and gives room",
        }
        options += [
            (m.capitalize(), why, {**p, "move": m, "ease": "smooth", "path": []})
            for m, why in moves.items()
            if m != p["move"]
        ]
        most = max_zoom(tick.height)
        if scale * 1.12 <= most:
            options.append(("Closer", "Zooms in further.", {**p, "scale": round(scale * 1.12, 3)}))
        if scale > 1.1:
            wider = round(1 + (scale - 1) / 2, 3)
            options.append(("Subtler", "Half as strong.", {**p, "scale": wider}))
    elif op.type in (OpType.SFX, OpType.MUSIC):
        kind = "sound" if op.type is OpType.SFX else "music"
        now = next((r for r in library if r["id"] == p["assetId"]), None)
        close = sorted(
            (r for r in library if r["kind"] == kind and r["id"] != p["assetId"]
             and r["mark"] != "banned" and (now is None or r["category"] == now["category"])),
            key=lambda r: (
                r["mark"] != "favourite",
                -len(set(r["moods"]) & set(now["moods"] if now else [])),
                abs(r["intensity"] - (now["intensity"] if now else 0.5)),
                r["id"],
            ),
        )[:5]  # fmt: skip
        extra = {"firstBar": 0} if kind == "music" else {}
        options += [
            (r["name"], ", ".join(r["moods"]) or r["category"], {**p, "assetId": r["id"], **extra})
            for r in close
        ]
        options.append(("Quieter", "4 dB down.", {**p, "gainDb": max(-40, p["gainDb"] - 4)}))
    elif op.type is OpType.CAPTION:
        names = {"bottom": "At the bottom", "middle": "In the middle", "top": "At the top"}
        now_at = p["place"]
        options += [(n, "", {**p, "place": k}) for k, n in names.items() if k != now_at]
    elif op.type is OpType.TRANSITION:
        names = {"dipBlack": "Through black", "dipWhite": "Through white", "whip": "Whip"}
        options += [(n, "", {"kind": k}) for k, n in names.items() if k != p["kind"]]
    elif op.type is OpType.EFFECT and "strength" in p:
        names = {
            "shake": "Shake", "glow": "Glow", "colourPop": "Strong colours",
            "vignette": "Dark edges", "speedLines": "Speed lines", "flash": "Flash",
        }  # fmt: skip
        options += [(n, "", {**p, "kind": k}) for k, n in names.items() if k != p["kind"]]
        options.append(("Subtler", "Half as strong.", {**p, "strength": p["strength"] / 2}))
    elif op.type is OpType.SPEED:
        for percent, name in ((50, "Slow motion"), (200, "Double speed"), (400, "Four times")):
            if percent != p["startPercent"] or percent != p["endPercent"]:
                options.append((name, "", {"startPercent": percent, "endPercent": percent}))
        ramp = {"startPercent": 100, "endPercent": max(200, p["endPercent"])}
        options.append(("Speed ramp", "Gets faster and faster.", ramp))

    known = [Asset.model_validate(r["document"]) for r in library]
    found = []
    now_frames = compile_edl(edl).total_frames
    fps = tick.frame_rate.fraction
    for name, detail, params in options:
        change = OpChange(action="put", id=op.id, op=op.model_copy(update={"params": params}))
        try:
            after = apply_patch(edl, EdlPatch(label=name, ops=[change]), edl.version + 1, known)
        except CompileError:
            continue
        seconds = round(float((compile_edl(after).total_frames - now_frames) / fps), 2)
        found.append(Alternative(name=name, detail=detail, seconds=seconds, ops=[change]))
    return found


def _cuts(edl: EDL, op: EditOp, f: Footage) -> list[Alternative]:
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
