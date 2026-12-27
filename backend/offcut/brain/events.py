"""The places in a finished cut where a zoom, a sound or an effect could mean something.

Everything here is measured or comes from the moments. The polish agents only choose among these
events, so a zoom or a sound always sits on something that really happens in the footage.
"""

import itertools
import re
from dataclasses import dataclass
from typing import Literal

import numpy as np

from ..analysis.audio import HOP_SECONDS
from ..analysis.places import COLUMNS, ROWS, PlacesAnalysis
from ..analysis.vision import PictureAnalysis
from ..compiler import RenderPlan, is_kept, max_zoom
from ..edl import EDL
from .cutter import Footage, Range
from .moments import Moment, plain

EventKind = Literal[
    "start", "join", "hook", "payoff", "joke", "reaction", "fail", "stress", "motion", "loud",
    "calm", "word",
]  # fmt: skip
BIG_JOIN = 1.5  # seconds removed; a shorter gap is a tightened pause, not a new shot
DRY = 3.0  # seconds in which nothing happens, before a word that carries meaning may count
CLOSE = 0.4  # events nearer than this are the same event
MOST = 240
COMMON = set(
    "the a an and or but so of to in on at for with from by as is are was were be been it its "
    "this that these those there here i you he she we they me him her us them my your his our "
    "their not no do does did have has had can could will would should just very really then "
    "than when where what which who how why all any some one two if up down out about into "
    "over like know think going gonna get got go okay well now right yeah".split()
)


@dataclass(frozen=True)
class Event:
    n: int
    kind: EventKind
    frame: int  # in the source; where it peaks
    until: int  # where it is over
    strength: float
    text: str
    at: float  # seconds in the finished video
    target: Literal["face", "subject", "centre"] = "centre"
    x: float = 0.5
    y: float = 0.5


@dataclass(frozen=True)
class Scene:
    """A locked cut together with what is known about its footage."""

    edl: EDL
    plan: RenderPlan
    footage: Footage
    picture: PictureAnalysis
    places: PlacesAnalysis
    starts: list[int]  # source frames where sections begin
    scope: list[Range] | None = None  # frames; None means everything

    @property
    def fps(self) -> float:
        return self.footage.fps

    @property
    def seconds(self) -> float:
        return self.plan.total_frames / self.fps

    def seen(self, frame: int) -> bool:
        inside = self.scope is None or any(a <= frame < b for a, b in self.scope)
        return inside and is_kept(self.plan.segments, frame)

    def at(self, frame: int) -> float:
        return self.plan.output(frame) / self.fps

    def shots(self) -> list[Range]:
        """Source ranges that look continuous: only pauses are missing inside them."""
        result: list[Range] = []
        for s in self.plan.segments:
            if s.hold:
                continue
            if result and s.src_start - result[-1][1] < BIG_JOIN * self.fps:
                result[-1] = result[-1][0], s.src_end
            else:
                result.append((s.src_start, s.src_end))
        return result

    def spot(self, frame: int) -> tuple[Literal["face", "subject", "centre"], float, float]:
        """What to look at: a face first, then what moves, then the middle."""
        p, i = self.places, round(frame / self.fps / self.places.interval)
        near = [f[0] for f in p.faces[max(0, i - 1) : i + 2] if f]
        if near:
            x, y, w, h = near[len(near) // 2]
            return "face", round(x + w / 2, 3), round(y + 0.45 * h, 3)
        moving = max(p.moving[max(0, i - 1) : i + 2], key=lambda m: m[2], default=(0.5, 0.5, 0.0))
        if moving[2] > 0.4:
            return "subject", moving[0], moving[1]
        return "centre", 0.5, 0.5

    def closest(self, x: float, y: float, scale: float) -> float:
        """The strongest zoom up to `scale` on a point that keeps all fixed displays in sight."""
        scale = min(scale, max_zoom(self.edl.sources[0].height))
        while scale > 1.04:
            half = 0.5 / scale
            cx, cy = min(max(x, half), 1 - half), min(max(y, half), 1 - half)
            left, right = (cx - half) * COLUMNS, (cx + half) * COLUMNS
            top, bottom = (cy - half) * ROWS, (cy + half) * ROWS
            if all(
                c + 0.75 >= left and c + 0.25 <= right and r + 0.75 >= top and r + 0.25 <= bottom
                for c, r in self.places.fixed
            ):
                return round(scale, 3)
            scale -= 0.02
        return 1.0


def is_common(text: str) -> bool:
    """Words that say nothing on their own: "the", "I'll", "that's"."""
    own = {re.split(r"['’]", p)[0] for p in plain(text)}
    return own <= COMMON or bool(re.fullmatch(r"\W*\w{1,2}['’]\w+\W*", text))


def _word_levels(f: Footage) -> np.ndarray:
    """How much louder each word is than the words around it, in dB."""
    envelope = np.asarray(f.audio.envelope_db)
    level = np.array(
        [
            np.percentile(envelope[int(w.start / HOP_SECONDS) : int(w.end / HOP_SECONDS) + 1], 90)
            if int(w.start / HOP_SECONDS) < len(envelope)
            else -60.0
            for w in f.words
        ]
    )
    usual = [np.median(level[max(0, i - 15) : i + 16]) for i in range(len(level))]
    return np.asarray(level - usual)


def stressed_words(f: Footage) -> dict[int, float]:
    """Index of every word said with force, with 0..1 for how much."""
    louder = _word_levels(f)
    return {
        i: float(np.clip(0.35 + louder[i] / 14, 0, 1))
        for i, w in enumerate(f.words)
        if louder[i] >= 2.5
        and w.confidence >= 0.5
        and sum(len(p) for p in plain(w.text)) >= 4
        and not is_common(w.text)
    }


def _loudest(f: Footage, m: Moment, louder: np.ndarray) -> int:
    """First word index of the loudest word in a moment, or -1."""
    own = [i for i, w in enumerate(f.words) if m.start - 0.01 <= w.start < m.end]
    return max(own, key=lambda i: louder[i], default=-1)


def find_events(s: Scene) -> list[Event]:
    f, fps = s.footage, s.fps
    found: list[tuple[EventKind, int, int, float, str]] = []

    def add(kind: EventKind, start: float, end: float, strength: float, text: str = "") -> None:
        frame = round(start * fps)
        if s.seen(frame):
            found.append((kind, frame, max(frame + 1, round(end * fps)), strength, text[:120]))

    louder = _word_levels(f)
    kept = [m for m in f.moments if s.seen(round((m.start + m.end) / 2 * fps))]
    for m in kept:
        worth = max(m.scores.emotion, m.scores.humor, m.scores.story)
        text = m.transcript or ""
        if m.kind in ("payoff", "joke", "fail"):
            i = _loudest(f, m, louder)
            start = f.words[i].start if i >= 0 else m.start
            add(m.kind, start, m.end + 0.4, 0.6 + 0.4 * worth, text)
        elif m.kind in ("reaction", "hook"):
            add(m.kind, m.start, m.end + 0.3, 0.55 + 0.35 * worth, text)
        elif m.kind in ("explain", "setup") and m.end - m.start >= 5:
            add("calm", m.start, m.end, 0.2 + 0.2 * m.scores.story, text)

    shots = s.shots()
    begin = shots[0][0] if shots else 0
    for frame in s.starts:
        shot = next((a for a, b in shots if a <= frame + 1 < b), frame)
        frame = max(frame, shot)
        text = next((m.transcript or "" for m in kept if m.end * fps > frame), "")
        add("start", frame / fps, frame / fps + 4, 0.75 if frame > begin else 0.6, text)
    for (_, before), (a, b) in itertools.pairwise(shots):
        text = next((m.transcript or "" for m in kept if m.end * fps > a), "")
        strength = 0.35 + min(0.25, (a - before) / fps / 120)
        add("join", a / fps, min(b / fps, a / fps + 4), strength, text)

    for i, strength in stressed_words(f).items():
        w = f.words[i]
        add("stress", w.start, w.end + 1.2, 0.8 * strength, w.text)

    motion = np.asarray([0.0, *s.picture.motion, 0.0])
    step = s.picture.interval
    for i in range(1, len(motion) - 1):
        quiet = motion[max(0, i - 4) : i].min()
        if motion[i] >= 0.7 and motion[i] - quiet >= 0.35 and motion[i] >= motion[i + 1]:
            at = (i - 1) * step
            if not any(abs(at - x) < 1 for x in s.picture.shots):  # a cut in the footage itself
                add("motion", at, at + 1.5, 0.4 + 0.4 * float(motion[i]), "")

    for w in f.words:
        own = plain(w.text)
        size = len("".join(own))
        if w.confidence >= 0.6 and own and (any(c.isdigit() for c in w.text) or (
            size >= 5 and not is_common(w.text)
        )):  # fmt: skip
            add("word", w.start, w.end + 1.2, 0.2 + min(0.1, size / 100), w.text)

    envelope = np.asarray(f.audio.envelope_db)
    if len(envelope) > 100:
        frames = envelope[: len(envelope) // 5 * 5].reshape(-1, 5).max(axis=1)  # 50 ms
        talk = np.zeros(len(frames), bool)
        for x, y in f.audio.speech:
            talk[max(0, int(x * 20) - 3) : int(y * 20) + 4] = True
        usual = float(np.percentile(envelope, 80))
        for i in (int(k) + 10 for k in np.flatnonzero(~talk[10:])):
            if frames[i] > usual - 3 and frames[i] - np.median(frames[i - 10 : i]) >= 18:
                add("loud", i / 20, i / 20 + 1, 0.65, "a sudden loud sound")

    found.sort(key=lambda e: (-e[3], e[1]))
    taken: list[tuple[EventKind, int, int, float, str]] = []
    for e in found:
        room = DRY if e[0] == "word" else CLOSE
        if all(abs(e[1] - t[1]) >= room * fps for t in taken if t[0] != "calm" or room == CLOSE):
            taken.append(e)
    return [
        Event(
            n, kind, frame, until, round(strength, 2), text, round(s.at(frame), 2), *s.spot(frame)
        )
        for n, (kind, frame, until, strength, text) in enumerate(
            sorted(taken[:MOST], key=lambda e: e[1])
        )
    ]
