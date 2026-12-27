"""Turns picks into ops with exact frames, and keeps the limits whoever made the picks."""

import hashlib
import itertools
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
from pydantic import Field

from ..analysis.embed import Embedder
from ..compiler import CompileError, MusicCue, compile_edl, is_kept
from ..edl import EDL, TRACK_OF, Design, EditOp, Move, OpType
from ..media.look import MOVE_IN
from ..timebase import AUDIO_RATE, seconds_to_ticks, ticks_to_samples
from .cutter import Pace
from .events import Event, Scene
from .forms import (
    Amount,
    Form,
    PolishKind,
)
from .llm import Budget, LanguageModel
from .moments import plain
from .places import big_places

ACTIVE: tuple[Amount, ...] = ("light", "medium", "strong")
GAP = {
    "relaxed": 18.0,
    "natural": 9.0,
    "fast": 5.0,
    "frantic": 3.0,
}
AMOUNT = {"light": 1.7, "medium": 1.0, "strong": 0.6}
KIND_GAP = {"zooms": 1.0, "sounds": 1.3, "effects": 2.0}
BIG_GAP = {"relaxed": 60.0, "natural": 30.0, "fast": 11.0, "frantic": 7.0}  # between big words
REUSE_AFTER = 90.0  # seconds before the same sound may come again

PlainEffect = Literal[
    "flash", "shake", "glow", "rgbSplit", "blur", "vignette", "speedLines", "colourPop", "grain",
    "freeze", "dipBlack", "dipWhite", "whip", "spotlight", "arrow",
]  # fmt: skip
SECONDS = {
    "flash": 0.25, "shake": 0.5, "glow": 1.2, "rgbSplit": 0.4, "blur": 0.6, "vignette": 3.0,
    "speedLines": 0.8, "colourPop": 1.5, "grain": 2.0,
    "spotlight": 1.8, "arrow": 1.8,
}  # fmt: skip
TRANSITIONS = {"dipBlack": 0.3, "dipWhite": 0.25, "whip": 0.17}  # seconds on each side
GAIN = {
    "impact": -5, "whoosh": -8, "riser": -9, "comedic": -4, "interface": -7, "ambience": -20,
    "sting": -6,
}  # fmt: skip
MUSIC_GAIN = {"light": -13.0, "medium": -9.0, "strong": -5.0}


# --- the forms --------------------------------------------------------------------------------


class Zoom(Form):
    event: int
    move: Move = Field(
        description="punch: quick, for a stressed word. snap: hard, for a reaction or joke. "
        "hold: closer framing after a cut. push: slow, builds tension. pull: slow, gives room. "
        "follow: stays on something that moves. whip: fast, into a new section. drift: closer and "
        "back again, so slowly that it is hardly noticed."
    )
    scale: float = Field(ge=1.05, le=1.6, description="1.1 is subtle, 1.35 is strong")
    why: str = Field(max_length=160)


class Camera(Form):
    zooms: list[Zoom] = Field(max_length=200)


class Sound(Form):
    event: int
    sound: str = Field(description="id from the list")
    why: str = Field(max_length=160)


class Silent(Form):
    event: int
    why: str = Field(max_length=160)


class Sounds(Form):
    sounds: list[Sound] = Field(max_length=200)
    silent: list[Silent] = Field(
        max_length=50, description="Jokes that are funnier without a sound"
    )


class Music(Form):
    track: str = Field(description="id from the list")
    why: str = Field(max_length=200)
    silences: list[int] = Field(
        max_length=12, description="Events before which the music stops for a moment"
    )


class Effect(Form):
    event: int
    effect: PlainEffect = Field(
        description="dipBlack, dipWhite and whip only for start and join. spotlight and arrow only "
        "where 'sees' is given: they single out what is seen"
    )
    strength: float = Field(ge=0.1, le=1)
    why: str = Field(max_length=160)


class BigWords(Form):
    event: int
    text: str = Field(
        min_length=2, max_length=32,
        description="1 to 4 words that carry the point, exactly as they are said in the event",
    )  # fmt: skip
    design: Design = Field(
        description="gold: money, numbers, success. alert: danger, mistakes. candy: fun. frost: "
        "secrets, news. neon: surprise, technology. sticker: everything else. Vary them."
    )
    why: str = Field(max_length=160)


class Effects(Form):
    effects: list[Effect] = Field(max_length=100)
    words: list[BigWords] = Field(
        default=[], max_length=100, description="Words shown huge in the middle of the picture"
    )


class Line(Form):
    n: int
    strong: list[int] = Field(max_length=2, description="Positions of the words that matter most")
    translation: str | None = Field(max_length=300)


class Titles(Form):
    lines: list[Line]


# --- ops --------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Work:
    """What every agent gets."""

    scene: Scene
    events: list[Event]
    pace: Pace
    request: str
    mood: str
    language: str | None  # captions are translated into this
    library: list[dict[str, Any]]  # rows of library.rows
    dictionary: dict[str, str]
    embedder: Embedder
    model: LanguageModel | None
    budget: Budget

    def op(
        self, type_: OpType, a: int, b: int, params: dict[str, Any], reason: str, sure: float
    ) -> EditOp:
        tpf = self.scene.footage.ticks_per_frame
        kind = params.get("kind", type_.value)
        return EditOp(
            id=f"{kind}-{a}", type=type_, start_tick=a * tpf, end_tick=b * tpf,
            track=TRACK_OF[type_], params=params, reason=reason.strip() or "Chosen for this moment",
            confidence=round(min(1.0, max(0.05, sure)), 2), created_by="ai",
        )  # fmt: skip

    def assets(self, kind: str) -> list[dict[str, Any]]:
        return [r for r in self.library if r["kind"] == kind and r["mark"] != "banned"]


def gap(kind: PolishKind, pace: Pace, amount: Amount) -> float:
    return GAP[pace] * AMOUNT[amount] * KIND_GAP[kind]


def spaced[P: (Zoom, Sound, Effect)](
    picks: Sequence[P], events: list[Event], seconds: float
) -> list[tuple[Event, P]]:
    """The strongest picks that keep the distance, in order of time."""
    chosen: list[tuple[Event, P]] = []
    known = [(events[p.event], p) for p in picks if 0 <= p.event < len(events)]
    for e, p in sorted(known, key=lambda x: (-x[0].strength, x[0].n)):
        if all(abs(e.at - c.at) >= seconds for c, _ in chosen):
            chosen.append((e, p))
    return sorted(chosen, key=lambda x: x[0].frame)


def zoom_ops(w: Work, picks: Sequence[Zoom], amount: Amount) -> list[EditOp]:
    s, fps = w.scene, w.scene.fps
    shots = s.shots()
    ops: list[EditOp] = []
    moves: list[str] = []
    for e, p in spaced(picks, w.events, gap("zooms", w.pace, amount)):
        shot = next(((a, b) for a, b in shots if a <= e.frame < b), None)
        if shot is None:
            continue
        move = p.move
        if moves[-2:] == [move, move]:  # a third time in a row looks like a machine
            move = "push" if move != "push" else "hold"
        long = {"push": 7.0, "pull": 7.0, "hold": 6.0, "follow": 4.0, "drift": 7.0}.get(move, 1.8)
        quick = move in ("punch", "snap", "follow", "whip")
        lead = round(MOVE_IN[move] * fps) if quick else 0
        a = max(e.frame - lead, shot[0], ops[-1].end_tick // _tpf(w) if ops else 0)
        b = min(max(e.until, a + round(1.2 * fps)), a + round(long * fps), shot[1])
        scale = s.closest(e.x, e.y, p.scale)
        if b - a < 0.5 * fps or scale < 1.05:
            continue
        params: dict[str, Any] = {
            "move": move, "scale": scale, "x": e.x, "y": e.y, "target": e.target,
            "ease": "spring" if move == "snap" else "snappy" if move in ("punch", "whip")
            else "smooth",
        }  # fmt: skip
        if move == "follow":
            path = _path(s, a, b)
            if not path:
                continue
            params["path"] = path
        ops.append(w.op(OpType.ZOOM, a, b, params, p.why, e.strength))
        moves.append(move)
    if w.pace in ("fast", "frantic") and amount != "light":
        ops += drifts(w, ops)
    return sorted(ops, key=lambda o: o.start_tick)


def drifts(w: Work, ops: Sequence[EditOp]) -> list[EditOp]:
    """A slow camera where a lively video would stand still. It never jumps: it ends or begins
    on a cut, or else eases in and out."""
    s, tpf = w.scene, _tpf(w)
    result: list[EditOp] = []
    for first, last in s.shots():
        at = first
        taken = [(o.start_tick // tpf, o.end_tick // tpf) for o in ops]
        for a, b in [*sorted(x for x in taken if first <= x[0] < last), (last, last)]:
            if a - at >= 2 * s.fps:
                move: Move = "push" if a == last else "pull" if at == first else "drift"
                if move == "push" and at == first and len(result) % 2:
                    move = "pull"
                target, x, y = s.spot((at + a) // 2)
                scale = s.closest(x, y, 1.1)
                if scale >= 1.04:
                    params = {"move": move, "scale": scale, "x": x, "y": y, "target": target,
                              "ease": "smooth"}  # fmt: skip
                    why = "Keeps the picture moving slowly between two stronger moments"
                    result.append(w.op(OpType.ZOOM, at, a, params, why, 0.3))
            at = max(at, b)
    return result


def _tpf(w: Work) -> int:
    return w.scene.footage.ticks_per_frame


def _path(s: Scene, a: int, b: int) -> list[list[float]]:
    """Where the subject goes, smoothed so that the camera glides."""
    step = max(1, round(0.5 * s.fps))
    points = [(f - a, *s.spot(f)) for f in range(a, b + step, step)]
    if sum(p[1] == "centre" for p in points) > len(points) / 2:
        return []
    known = [p for p in points if p[1] != "centre"]
    at = [p[0] for p in known]
    result = []
    for k, *_ in points:
        near = np.exp(-(((np.array(at) - k) / step) ** 2) / 2)
        x, y = (float((near * [p[i] for p in known]).sum() / near.sum()) for i in (2, 3))
        result.append([k, round(x, 3), round(y, 3)])
    return result


def closest_sound(
    rows: list[dict[str, Any]], category: str, intensity: float, moods: Sequence[str] = ()
) -> dict[str, Any] | None:
    def score(r: dict[str, Any]) -> float:
        same = len(set(moods) & set(r["moods"])) * 0.2
        return float(same + 0.4 * (r["mark"] == "favourite") - abs(r["intensity"] - intensity))

    # Nothing is better than something far too loud, such as an explosion under a stressed word.
    fits = [
        r for r in rows if r["category"] == category and abs(r["intensity"] - intensity) <= 0.25
    ]
    return max(fits, key=lambda r: (score(r), r["id"]), default=None)


def sound_ops(w: Work, picks: Sequence[Sound], amount: Amount) -> list[EditOp]:
    rows = {r["id"]: r for r in w.assets("sound")}
    last: dict[str, float] = {}
    ops = []
    for e, p in spaced(picks, w.events, gap("sounds", w.pace, amount)):
        row = rows.get(p.sound)
        if row is None:
            continue
        if e.at - last.get(p.sound, -1e9) < REUSE_AFTER:
            fresh = [r for i, r in rows.items() if e.at - last.get(i, -1e9) >= REUSE_AFTER]
            row = closest_sound(fresh, row["category"], row["intensity"], row["moods"])
            if row is None:
                continue
        last[row["id"]] = e.at
        # A little different every time, but the same whenever the plan is made again.
        turn = hashlib.sha256(f"{row['id']}{e.frame}".encode()).digest()[0]
        params = {
            "assetId": row["id"], "gainDb": GAIN.get(row["category"], -7),
            "pitchPercent": round(turn / 255 * 6 - 3, 1),
        }  # fmt: skip
        ops.append(w.op(OpType.SFX, e.frame, e.frame + 1, params, p.why, e.strength))
    return ops


def effect_ops(w: Work, picks: Sequence[Effect], amount: Amount) -> list[EditOp]:
    fps, ops = w.scene.fps, []
    shots = w.scene.shots()
    starts = {a for a, _ in shots[1:]}
    for e, p in spaced(picks, w.events, gap("effects", w.pace, amount)):
        params: dict[str, Any] = {"kind": p.effect}
        if p.effect in TRANSITIONS:
            join = next((a for a in starts if abs(a - e.frame) <= 0.3 * fps), None)
            if join is None:
                continue
            before = next(b for (_, b), (a, _) in itertools.pairwise(shots) if a == join)
            side = round(TRANSITIONS[p.effect] * fps)
            ops.append(
                w.op(OpType.TRANSITION, before - side, join + side, params, p.why, e.strength)
            )
            continue
        if p.effect == "freeze":
            params["seconds"] = 1.0
            ops.append(w.op(OpType.EFFECT, e.frame, e.frame + 1, params, p.why, e.strength))
            continue
        if p.effect in ("spotlight", "arrow"):
            shot = next(((a, b) for a, b in shots if a <= e.frame < b), None)
            if e.target == "centre" or shot is None:
                continue  # there is nothing to single out
            b = min(e.frame + round(SECONDS[p.effect] * fps), shot[1])
            if b - e.frame < 0.6 * fps:
                continue
            params |= {"x": e.x, "y": e.y, "path": _path(w.scene, e.frame, b)}
            if p.effect == "arrow":
                # From the side with more room, and from above, where no captions are.
                params |= {"size": 0.22, "colour": "#ff3b30", "angle": 325 if e.x < 0.5 else 215}
            else:
                params |= {"size": 0.62, "strength": round(p.strength, 2)}
            ops.append(w.op(OpType.EFFECT, e.frame, b, params, p.why, e.strength))
            continue
        params["strength"] = round(p.strength, 2)
        b = min(e.frame + round(SECONDS[p.effect] * fps), w.scene.footage.total)
        if b - e.frame >= 2:
            ops.append(w.op(OpType.EFFECT, e.frame, b, params, p.why, e.strength))
    return ops


ENTERS = {
    "sticker": "drop", "frost": "letters", "candy": "rise", "gold": "slam", "alert": "slam",
    "neon": "letters",
}  # fmt: skip


def said_at(s: Scene, frame: int, text: str) -> tuple[int, int] | None:
    """First and last index of the words of `text` near an event, if they are said there."""
    wanted, words = plain(text), s.footage.words
    at = frame / s.fps
    best: tuple[float, tuple[int, int]] | None = None
    for i, first in enumerate(words):
        if not -4 <= first.start - at <= 8:
            continue
        said: list[str] = []
        for j in range(i, min(len(words), i + len(wanted))):
            said += plain(words[j].text)
            if said == wanted and all(s.seen(round(words[k].start * s.fps)) for k in (i, j)):
                if best is None or abs(first.start - at) < best[0]:
                    best = abs(first.start - at), (i, j)
                break
    return best[1] if best else None


def big_word_ops(w: Work, picks: Sequence[BigWords], amount: Amount) -> list[EditOp]:
    """Each one appears as its first word is said, and stays as long as it takes to read."""
    s, fps = w.scene, w.scene.fps
    shots = s.shots()
    found: list[tuple[Event, BigWords, int, int, str]] = []
    for p in picks:
        if not 0 <= p.event < len(w.events):
            continue
        e = w.events[p.event]
        said = said_at(s, e.frame, p.text)
        if said is None:
            continue
        first, final = (s.footage.words[i] for i in said)
        a = max(0, round(first.start * fps) - 1)
        shot = next(((x, y) for x, y in shots if x <= a + 1 < y), None)
        if shot is None:
            continue
        a = max(a, shot[0])
        need = max(1.2, 0.5 + 0.055 * len(p.text), final.end - first.start + 0.5)
        b = min(a + round(min(need, 3.0) * fps), shot[1])
        free = big_places(s, a, b)
        place = min(free, key=lambda k: free[k])  # the first of equals
        # It must stay long enough to read, and may cover a face only for something important.
        if b - a >= 0.8 * fps and (free[place] <= 0.6 or e.strength >= 0.7):
            found.append((e, p, a, b, place))
    apart = BIG_GAP[w.pace] * AMOUNT[amount]
    chosen: list[tuple[Event, BigWords, int, int, str]] = []
    for x in sorted(found, key=lambda x: (-x[0].strength, x[2])):
        if all(
            abs(s.at(x[2]) - s.at(c[2])) >= apart
            and (x[3] <= c[2] or x[2] >= c[3])
            and not set(plain(x[1].text)) & set(plain(c[1].text))
            for c in chosen
        ):
            chosen.append(x)
    ops, last = [], ""
    for e, p, a, b, place in sorted(chosen, key=lambda x: x[2]):
        design = p.design
        if design == last:  # the same look twice in a row is dull
            order = list(ENTERS)
            design = order[(order.index(design) + 1) % len(order)]  # type: ignore[assignment]
        last = design
        params = {
            "kind": "bigText", "text": p.text, "design": design, "enter": ENTERS[design],
            "place": place, "size": 1.0, "backdrop": 0.7,
        }  # fmt: skip
        ops.append(w.op(OpType.EFFECT, a, b, params, p.why, e.strength))
    return ops


# --- a sound for everything that moves ----------------------------------------------------------

CALM_FOR = 0.35  # seconds around a sound in which another one would only be noise
AGAIN = 12.0  # seconds before a quiet accent may come again
ACCENTS: dict[str, tuple[str, float, float]] = {  # category, intensity, dB below its usual level
    "slam": ("impact", 0.6, 1), "drop": ("impact", 0.45, 2), "rise": ("whoosh", 0.35, 1),
    "letters": ("whoosh", 0.45, 2), "arrow": ("interface", 0.3, 0),
    "spotlight": ("interface", 0.3, 0), "whip": ("whoosh", 0.4, 1), "snap": ("whoosh", 0.3, 4),
    "punch": ("whoosh", 0.3, 6), "freeze": ("interface", 0.25, 0),
}  # fmt: skip


def accents(w: Work, ops: Sequence[EditOp], amount: Amount) -> list[EditOp]:
    """Sounds for the words, pointers and camera moves in `ops` that have none yet."""
    s, tpf = w.scene, _tpf(w)
    busy = [s.at(o.start_tick // tpf) for o in ops if o.type is OpType.SFX]
    rows = w.assets("sound")
    last: dict[str, float] = {}
    result: list[EditOp] = []
    lively = w.pace in ("fast", "frantic") or amount == "strong"

    def rank(o: EditOp) -> int:
        return 0 if o.type is OpType.EFFECT else 1 if o.type is OpType.TRANSITION else 2

    for o in sorted(ops, key=lambda o: (rank(o), o.start_tick)):
        p = o.params
        name = str(p.get("enter") or p.get("move") or p.get("kind"))
        frame = o.start_tick // tpf
        if name not in ACCENTS or not o.enabled or not s.seen(frame):
            continue
        if o.type is OpType.ZOOM and not lively:
            continue
        at = s.at(frame)
        if any(abs(at - x) < CALM_FOR for x in busy):
            continue
        category, intensity, quieter = ACCENTS[name]
        fits = [
            r for r in rows
            if r["category"] == category and abs(r["intensity"] - intensity) <= 0.25
            and abs(at - last.get(r["id"], -1e9)) >= AGAIN
        ]  # fmt: skip
        # The one that was not heard for longest, then the one that fits best.
        row = min(
            fits, key=lambda r: (last.get(r["id"], -1e9), abs(r["intensity"] - intensity), r["id"]),
            default=None,
        )  # fmt: skip
        if row is None:
            continue
        last[row["id"]] = at
        busy.append(at)
        params = {"assetId": row["id"], "gainDb": GAIN.get(category, -7) - quieter}
        what = {OpType.EFFECT: "what appears", OpType.TRANSITION: "the change"}
        why = f"Gives {what.get(o.type, 'the camera move')} a sound"
        result.append(w.op(OpType.SFX, frame, frame + 1, params, why, 0.6))
    return result


def music_ops(w: Work, pick: Music, amount: Amount) -> list[EditOp]:
    s, tpf = w.scene, _tpf(w)
    drops: list[Event] = []
    for n in pick.silences:
        if 0 <= n < len(w.events):
            e = w.events[n]
            if 8 < e.at < s.seconds - 3 and all(abs(e.at - d.at) >= 45 for d in drops):
                drops.append(e)
    ranges = s.scope or [(0, s.footage.total)]
    return [
        w.op(
            OpType.MUSIC, a, b,
            {
                "assetId": pick.track, "gainDb": MUSIC_GAIN[amount], "duckDb": 11,
                "drops": sorted(d.frame * tpf for d in drops if a < d.frame < b),
            },
            pick.why, 0.7,
        )
        for a, b in ranges
        if any(x.src_start < b and x.src_end > a for x in s.plan.segments)
    ]  # fmt: skip


# --- cuts on the beat --------------------------------------------------------------------------

ON_BEAT = 0.08  # seconds; closer than this feels like the beat
FURTHEST = 0.35
BEATS_PER_BAR = 4


def beats_near(cue: MusicCue, bars: Sequence[int], sample: int) -> list[float]:
    """Seconds from an output sample to the beat before it (not positive) and the one after."""
    at = sample - cue.start
    marks = np.asarray(bars)
    for a, b in cue.pieces:
        if at < b - a:
            place = a + at
            i = int(np.searchsorted(marks, place, side="right")) - 1
            if i < 0 or i + 1 >= len(marks):
                return []
            beats = np.linspace(marks[i], marks[i + 1], BEATS_PER_BAR + 1)
            k = int(np.searchsorted(beats, place, side="right")) - 1
            return [float(beats[j] - place) / AUDIO_RATE for j in (k, min(k + 1, BEATS_PER_BAR))]
        at -= b - a
    return []


def cuts_on_beats(edl: EDL, scene: Scene, frames: Sequence[int]) -> EDL:
    """Move the ends of shots, inside silence, so that these joins fall on beats.

    The end of the music is tied to the end of the video, so near the end a join is moved by the
    length of the shot after it, and those joins are done from the last to the first. Only new,
    unlocked cuts move, by at most FURTHEST seconds, and never over a word.
    """
    tpf, bars = scene.footage.ticks_per_frame, {a.id: a.bars for a in edl.assets}
    timing = {OpType.CUT, OpType.SPEED, OpType.MUSIC, OpType.EFFECT}
    others = [o for o in edl.ops if o.type not in timing]
    edl = edl.model_copy(update={"ops": [o for o in edl.ops if o.type in timing]})

    def beats(e: EDL, frame: int) -> tuple[list[float], bool]:
        plan = compile_edl(e)
        if not is_kept(plan.segments, frame):
            return [], False
        at = ticks_to_samples(plan.output(frame) * tpf)
        cue = next((c for c in plan.music if c.start <= at < c.end), None)
        if cue is None:
            return [], False
        last = cue.pieces[-1]
        return beats_near(cue, bars[cue.asset], at), cue.end - at <= last[1] - last[0]

    def away(e: EDL, frame: int) -> float:
        return min((abs(b) for b in beats(e, frame)[0]), default=0.0)

    near_end = {f: beats(edl, f)[1] for f in frames}
    order = sorted(f for f in frames if not near_end[f])
    order += sorted((f for f in frames if near_end[f]), reverse=True)
    done: list[int] = []
    for frame in order:
        found, _ = beats(edl, frame)
        if found and min(abs(b) for b in found) > ON_BEAT * 0.9:
            # The smallest move that is close enough. The beat after costs a little extra pause.
            moves = [b + ON_BEAT * 0.6 * (1 if b < 0 else -1) for b in found]
            for op, seconds in itertools.product(
                _nearby(edl, frame * tpf, near_end[frame]),
                sorted((m for m in moves if abs(m) <= FURTHEST), key=abs),
            ):
                n = round(seconds * scene.fps)
                trial = _longer(edl, scene, op, -n if near_end[frame] else n)
                if trial and all(away(trial, f) <= ON_BEAT for f in [frame, *done]):
                    edl = trial
                    break
        if away(edl, frame) <= ON_BEAT:
            done.append(frame)
    return edl.model_copy(update={"ops": [*edl.ops, *others]})


def _nearby(edl: EDL, tick: int, following: bool) -> list[EditOp]:
    """Cuts that may move: the one at the join first, then pauses in the shot beside it."""
    cuts = [
        o for o in edl.ops
        if o.type is OpType.CUT and o.enabled and not o.locked and o.created_by == "ai"
    ]  # fmt: skip
    if following:
        return [o for o in cuts if tick < o.start_tick < tick + seconds_to_ticks(20)][:8]
    before = [o for o in cuts if tick - seconds_to_ticks(60) < o.end_tick <= tick + 1]
    return before[-8:][::-1]


def _longer(edl: EDL, scene: Scene, op: EditOp, n: int) -> EDL | None:
    """The edit with n frames more before this cut, taken from silence. None if that harms."""
    fps, tpf = scene.fps, scene.footage.ticks_per_frame
    old = op.start_tick // tpf
    start = old + n
    lo, hi = sorted((old / fps, start / fps))
    if any(w.start < hi + 0.02 and w.end > lo + 0.02 * (n < 0) for w in scene.footage.words):
        return None
    last = min(start, old) - 1  # must still be part of the shot before
    if n == 0 or start < 0 or start * tpf >= op.end_tick - tpf:
        return None
    ops = [
        o.model_copy(update={"start_tick": start * tpf}) if o.id == op.id else o for o in edl.ops
    ]
    after = edl.model_copy(update={"ops": ops})
    try:
        return after if is_kept(compile_edl(after).segments, last) else None
    except CompileError:
        return None  # it would run into another cut
