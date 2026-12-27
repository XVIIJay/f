"""One timeline, described without the words of any particular editor.

Everything another editor can hold stays a clip with its own settings. What it cannot hold is
rendered into a clip that lies above the footage it replaces.
"""

import bisect
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from fractions import Fraction
from typing import Any, Literal

from ..compiler import Layer, RenderPlan, Segment
from ..edl import Asset, Model
from ..media.look import WHOLE, look_at
from ..media.mix import GAIN_FADE, SOUND_DUCK_DB, Points
from ..timebase import ticks_per_frame, ticks_to_samples

Kind = Literal["video", "audio", "image"]
Range = tuple[int, int]
CLOSE = 0.5  # pixels a position between two keyframes may be off
QUIET = -60.0
# What a sound or a piece of music is multiplied with depends on speech, so it is worked out here.
TRACKS = {
    "footage": "Recording", "baked": "Baked effects", "captions": "Captions", "titles": "Titles",
    "voice": "Voice", "sounds": "Sounds", "music": "Music",
}  # fmt: skip


@dataclass(frozen=True)
class Media:
    id: str
    name: str
    file: str  # inside the package
    kind: Kind
    frames: int
    width: int = 0
    height: int = 0
    first: int = 0  # timecode of the first frame


@dataclass(frozen=True)
class Motion:
    """Size against the pixels of the file, and how far its centre is from that of the picture."""

    at: int  # frames into the clip
    scale: float
    x: float
    y: float  # down


@dataclass(frozen=True)
class Clip:
    name: str
    media: str
    start: int  # frames of the timeline
    end: int
    source: int = 0  # first frame shown, counted from the start of the file
    motion: tuple[Motion, ...] = ()
    levels: tuple[tuple[int, float], ...] = ()  # frames into the clip, dB
    link: int | None = None  # clips with the same number belong together


@dataclass(frozen=True)
class Track:
    name: str
    role: str
    kind: Literal["video", "audio"]
    clips: tuple[Clip, ...]


@dataclass(frozen=True)
class Timeline:
    name: str
    rate: Fraction
    width: int
    height: int
    frames: int
    media: tuple[Media, ...]
    video: tuple[Track, ...]  # the lowest first
    audio: tuple[Track, ...]

    def file(self, id_: str) -> Media:
        return next(m for m in self.media if m.id == id_)


# --- what each editor can hold ----------------------------------------------------------------

Status = Literal["editable", "approximated", "baked", "left out"]


class Fidelity(Model):
    """What becomes of one kind of operation in each editor."""

    kind: str
    name: str
    count: int
    premiere: Status
    resolve: Status
    otio: Status
    detail: str


EFFECT_NAMES = {
    "flash": "Flashes", "shake": "Shakes", "glow": "Glow", "rgbSplit": "Colour split",
    "blur": "Blur", "vignette": "Dark edges", "speedLines": "Speed lines",
    "colourPop": "Strong colours", "grain": "Film grain", "reveal": "Reveals",
    "arrow": "Arrows", "circle": "Circles", "pip": "Insets", "overlay": "Pictures",
    "spotlight": "Spotlights", "bigText": "Big words",
}  # fmt: skip


def is_baked(layer: Layer) -> bool:
    if layer.type == "reframe":
        return bool(layer.params["layout"] != "crop")
    kind = layer.params.get("kind")
    return layer.type == "transition" or (layer.type == "effect" and kind != "title")


def fidelity(plan: RenderPlan) -> list[Fidelity]:
    """The report shown before an export. It needs the plan only, so it costs nothing."""
    rows: list[Fidelity] = []

    def add(
        kind: str, name: str, count: int, all_: Status, detail: str, otio: Status | None = None
    ) -> None:
        if count:
            rows.append(
                Fidelity(
                    kind=kind, name=name, count=count, premiere=all_, resolve=all_,
                    otio=otio or all_, detail=detail,
                )
            )  # fmt: skip

    segments = plan.segments
    add("cut", "Cuts", len(segments) - 1, "editable", "Every piece is a clip on the original file.")
    if plan.segments[0].opening:
        add("opening", "Moved opening", 1, "editable", "The first clip.")
    ramps = [s for s in segments if not s.plain]
    held = sum(bool(s.hold) for s in ramps)
    add(
        "speed", "Speed changes", len(ramps) - held, "baked",
        "The picture and its sound are finished clips at the new speed.",
    )  # fmt: skip
    add("freeze", "Freezes", held, "baked", "A finished clip of the held picture.")
    zooms = [x for x in plan.layers if x.type == "zoom"]
    whips = sum(x.params["move"] == "whip" for x in zooms)
    add(
        "zoom", "Zooms", len(zooms) - whips, "editable", "Scale and position keyframes.", "left out"
    )
    add(
        "zoom", "Whip zooms", whips, "approximated",
        "Scale and position keyframes. The motion blur is missing.", "left out",
    )  # fmt: skip
    framing = Counter(x.params["layout"] == "crop" for x in plan.layers if x.type == "reframe")
    add(
        "reframe", "Framing", framing[True], "editable",
        "Scale and position keyframes that follow the subject.", "left out",
    )  # fmt: skip
    add(
        "reframe", "Split and filled layouts", framing[False], "baked",
        "Finished clips above the recording.",
    )  # fmt: skip
    kinds = Counter(x.params["kind"] for x in plan.layers if x.type == "effect")
    for kind, name in EFFECT_NAMES.items():
        add("effect", name, kinds[kind], "baked", "Finished clips above the recording.")
    add(
        "transition", "Transitions", sum(x.type == "transition" for x in plan.layers), "baked",
        "Finished clips above the recording.",
    )  # fmt: skip
    add(
        "effect", "Titles", kinds["title"], "approximated",
        "Pictures with transparency. The text itself cannot be edited.",
    )  # fmt: skip
    add(
        "caption", "Captions", sum(x.type == "caption" for x in plan.layers), "approximated",
        "One picture each, without the word-by-word colours. captions.srt has the text to edit.",
    )  # fmt: skip
    add(
        "sfx", "Sounds", len(plan.sounds), "editable", "Each is a clip with its own volume.",
        "approximated",
    )  # fmt: skip
    add(
        "music", "Music", len(plan.music), "editable",
        "One clip each. Volume keyframes hold it down under speech. Joins inside a track, and a "
        "fade at its end, are part of the file.", "approximated",
    )  # fmt: skip
    add("audioMix", "Volume changes", len(plan.gains), "editable", "Volume keyframes.", "left out")
    shifts = sum(bool(s) for s in plan.sound_shifts)
    add("cut", "Sound that leads or trails a cut", shifts, "editable", "Sound clips overlap cuts.")
    return rows


# --- building ---------------------------------------------------------------------------------


def samples_at(plan: RenderPlan, frame: int) -> int:
    return ticks_to_samples(frame * ticks_per_frame(plan.rate))


def baked_ranges(plan: RenderPlan) -> list[Range]:
    """Output frames that need a finished clip. They begin and end where a speed change does."""
    ranges = [(x.start, x.end) for x in plan.layers if is_baked(x)]
    uneven = [(s.out_start, s.out_end) for s in plan.segments if not s.plain]
    ranges = sorted([*ranges, *uneven])
    merged: list[Range] = []
    for a, b in ranges:
        for c, d in uneven:  # a clip cannot begin in the middle of a changing speed
            if c < a < d:
                a = c
            if c < b < d:
                b = d
        if merged and a <= merged[-1][1]:
            merged[-1] = merged[-1][0], max(b, merged[-1][1])
        else:
            merged.append((a, b))
    return merged


def pieces_of(plan: RenderPlan, a: int, b: int) -> tuple[Segment, ...]:
    """The part of the edit shown in output frames [a, b)."""
    found = []
    for s in plan.segments:
        start, end = max(a, s.out_start), min(b, s.out_end)
        if end <= start:
            continue
        if s.plain:
            first = s.src_start + start - s.out_start
            s = Segment(first, first + end - start, start, opening=s.opening)
        found.append(s)
    return tuple(found)


def _simple(points: Sequence[tuple[float, ...]], close: float) -> list[int]:
    """Which points to keep so that straight lines between them stay close to all the others."""
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        worst, at = close, 0
        for i in range(a + 1, b):
            t = (i - a) / (b - a)
            off = max(
                abs(p - (x + (y - x) * t))
                for p, x, y in zip(points[i], points[a], points[b], strict=True)
            )
            if off > worst:
                worst, at = off, i
        if at:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return sorted(keep)


def motion(plan: RenderPlan, start: int, end: int) -> tuple[Motion, ...]:
    """Where the recording is, as few keyframes as describe it to half a pixel."""
    w, h = plan.width, plan.height
    layers = [
        x for x in plan.layers
        if x.start < end and x.end > start and (x.type == "zoom" or x.type == "reframe")
    ]  # fmt: skip
    fit = min(w / plan.source_width, h / plan.source_height)
    if not layers:
        return (Motion(0, fit, 0.0, 0.0),)
    found: list[tuple[float, float, float]] = []
    fps = float(plan.rate)
    for frame in range(start, end):
        look = look_at(layers, frame, fps)
        to, of = (look.panes[0].to, look.panes[0].of) if look.panes else (WHOLE, WHOLE)
        if to != WHOLE:
            found.append((fit, 0.0, 0.0))  # a finished clip lies above this
            continue
        x = (((0.5 - of[0]) / of[2] - look.x) * look.zoom) * w
        y = (((0.5 - of[1]) / of[3] - look.y) * look.zoom) * h
        found.append((look.zoom * w / (of[2] * plan.source_width), x, y))
    reach = max(plan.source_width, plan.source_height) / 2
    keep = _simple([(s * reach, x, y) for s, x, y in found], CLOSE)
    if (
        len(keep) == 2
        and max(abs(a - b) for a, b in zip(*(found[i] for i in keep), strict=True)) < 1e-6
    ):
        keep = keep[:1]
    return tuple(Motion(i, *found[i]) for i in dict.fromkeys(keep))


def _curve(points: Sequence[tuple[float, float]], start: int, end: int) -> list[tuple[int, float]]:
    """Corner points in output frames, as the volume of a clip from `start` to `end`."""

    def value(at: float) -> float:
        i = bisect.bisect_right([x for x, _ in points], at)
        if i == 0 or i == len(points):
            return points[min(i, len(points) - 1)][1]
        (a, p), (b, q) = points[i - 1], points[i]
        return p + (q - p) * (at - a) / (b - a) if b > a else q

    if not points:
        return []
    inside = [round(x) for x, _ in points if start < x < end - 1]
    at = sorted({start, *inside, end - 1})
    return [(x - start, round(value(x), 2)) for x in at]


def _flat(keys: list[tuple[int, float]]) -> tuple[tuple[int, float], ...]:
    """Without keyframes that say nothing new."""
    kept = [
        k for i, k in enumerate(keys)
        if not 0 < i < len(keys) - 1 or not keys[i - 1][1] == k[1] == keys[i + 1][1]
    ]  # fmt: skip
    if len({db for _, db in kept}) == 1:
        kept = kept[:1]
    return () if kept in ([], [(0, 0.0)]) else tuple(kept)


def _add(a: list[tuple[int, float]], more: float) -> list[tuple[int, float]]:
    return [(k, round(v + more, 2)) for k, v in a]


@dataclass(frozen=True)
class SoundUse:
    """A sound or a piece of music as a file of its own, cut to begin on a frame."""

    clip: Clip
    media: Media


@dataclass
class Parts:
    """What was made for this timeline."""

    recording: Media
    voices: list[Media] = field(default_factory=list)
    uneven: dict[int, Media] = field(default_factory=dict)  # sound at another speed, by segment
    baked: list[tuple[Range, Media]] = field(default_factory=list)
    captions: list[tuple[Layer, Media]] = field(default_factory=list)
    titles: list[tuple[Layer, Media]] = field(default_factory=list)
    sounds: list[SoundUse] = field(default_factory=list)
    music: list[SoundUse] = field(default_factory=list)


def duck_levels(
    plan: RenderPlan, duck: Points, db: float, base: float, drops: Iterable[tuple[int, int, int]]
) -> list[tuple[float, float]]:
    """Volume of music over output frames: held down under speech, silent before a drop."""
    per = samples_at(plan, 1000) / 1000
    points = [(x / per, base - db * y) for x, y in duck] or [(0.0, base)]
    for fall, silent, back in drops:
        a, b, c = fall / per, silent / per, back / per
        before = [p for p in points if p[0] < a]
        after = [p for p in points if p[0] > c]
        at = (before or points)[-1 if before else 0][1]
        then = (after or points)[0 if after else -1][1]
        points = [*before, (a, at), (b, QUIET), (c - 1, QUIET), (c, then), *after]
    return points


def gain_levels(plan: RenderPlan) -> list[tuple[float, float]]:
    per = samples_at(plan, 1000) / 1000
    soft = max(1.0, GAIN_FADE / per)
    points: list[tuple[float, float]] = []
    for a, b, db in sorted(plan.gains):
        x, y = a / per, b / per
        points += [(x, 0.0), (x + soft, db), (max(x + soft, y - soft), db), (y, 0.0)]
    return points


def _lanes(clips: Iterable[Clip]) -> list[list[Clip]]:
    """Clips that sound at the same time go on different tracks."""
    lanes: list[list[Clip]] = []
    for c in sorted(clips, key=lambda c: c.start):
        for lane in lanes:
            if lane[-1].end <= c.start:
                lane.append(c)
                break
        else:
            lanes.append([c])
    return lanes


def build(name: str, plan: RenderPlan, parts: Parts) -> Timeline:
    shifts = [0, *(plan.sound_shifts or [0] * (len(plan.segments) - 1)), 0]
    gains = gain_levels(plan)
    footage: list[Clip] = []
    voices: list[list[Clip]] = [[] for _ in parts.voices]
    uneven: list[Clip] = []
    for i, s in enumerate(plan.segments):
        label = f"{parts.recording.name} {i + 1}"
        a, b = s.out_start + shifts[i], s.out_end + shifts[i + 1]
        levels = _flat(_curve(gains, a, b)) if b > a else ()
        if s.plain:
            moves = motion(plan, s.out_start, s.out_end)
            footage.append(
                Clip(label, parts.recording.id, s.out_start, s.out_end, s.src_start, moves, (), i)
            )
            for track, file in zip(voices, parts.voices, strict=True):
                if b > a:
                    at = s.src_start + shifts[i]
                    track.append(Clip(label, file.id, a, b, at, (), levels, i))
        elif i in parts.uneven and b > a:
            uneven.append(
                Clip(f"{label} at another speed", parts.uneven[i].id, a, b, 0, (), levels)
            )
    if voices and uneven:
        voices[0] = sorted([*voices[0], *uneven], key=lambda c: c.start)

    def shown(what: str, found: Iterable[tuple[int, int, Media]]) -> list[Clip]:
        return [
            Clip(f"{what} {i + 1}", m.id, a, b, 0, (Motion(0, 1.0, 0.0, 0.0),))
            for i, (a, b, m) in enumerate(found)
        ]

    rows: list[tuple[str, Literal["video", "audio"], list[Clip]]] = [
        ("footage", "video", footage),
        ("baked", "video", shown("Effect", ((a, b, m) for (a, b), m in parts.baked))),
        *(
            ("captions", "video", lane)
            for lane in _lanes(shown("Caption", ((x.start, x.end, m) for x, m in parts.captions)))
        ),
        *(
            ("titles", "video", lane)
            for lane in _lanes(shown("Title", ((x.start, x.end, m) for x, m in parts.titles)))
        ),
        *(("voice", "audio", track) for track in voices),
        *(("sounds", "audio", lane) for lane in _lanes(u.clip for u in parts.sounds)),
        *(("music", "audio", lane) for lane in _lanes(u.clip for u in parts.music)),
    ]  # fmt: skip
    many = Counter(role for role, _, clips in rows if clips)
    seen: Counter[str] = Counter()
    tracks: list[Track] = []
    for role, kind, clips in rows:
        if not clips:
            continue
        seen[role] += 1
        title = TRACKS[role] + (f" {seen[role]}" if many[role] > 1 else "")
        tracks.append(Track(title, role, kind, tuple(clips)))
    media = [
        parts.recording, *parts.voices, *parts.uneven.values(), *(m for _, m in parts.baked),
        *(m for _, m in parts.captions), *(m for _, m in parts.titles),
        *(u.media for u in parts.sounds), *(u.media for u in parts.music),
    ]  # fmt: skip
    return Timeline(
        name, plan.rate, plan.width, plan.height, plan.total_frames,
        tuple({m.id: m for m in media}.values()),
        tuple(t for t in tracks if t.kind == "video"),
        tuple(t for t in tracks if t.kind == "audio"),
    )  # fmt: skip


def sound_level(level: float, gain: float, held: float, asset: Asset) -> float:
    return level + gain - SOUND_DUCK_DB * held - asset.level_db


def without_text(plan: RenderPlan) -> RenderPlan:
    """The edit as finished clips show it: captions and titles have tracks of their own."""
    kept: list[Any] = [
        x for x in plan.layers
        if x.type != "caption" and not (x.type == "effect" and x.params["kind"] == "title")
    ]  # fmt: skip
    return replace(plan, layers=tuple(kept))
