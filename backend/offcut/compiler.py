"""Deterministic EDL compiler: validates an EDL and turns it into a frame-exact render plan.

Same EDL in, same plan out. No I/O, no clock, no randomness. `web/src/edit/plan.ts` follows the same
rules for the preview; fixtures/compiler-cases.json and fixtures/polish-cases.json test both.
"""

import hashlib
import itertools
import json
import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass
from fractions import Fraction
from typing import Any

from pydantic import ValidationError

from .edl import EDL, PARAMS_BY_TYPE, TRACK_OF, EditOp, OpType, ReframeParams, Source, Track
from .timebase import AUDIO_RATE, ticks_per_frame, ticks_to_samples

COMPILER_VERSION = 4
MAX_FLASHES = 3  # in any one second; more can cause seizures
FLASHING = {"flash", "dipWhite"}
SHARP_LINES = 675  # a zoom must leave at least this many real lines, or stay at 1.6x
SOFT_ZOOM = 1.6
ONE_AT_A_TIME = {
    OpType.CUT, OpType.SPEED, OpType.ZOOM, OpType.CAPTION, OpType.MUSIC, OpType.REFRAME,
}  # fmt: skip
BRIDGE = 0.25  # seconds on each side in which one camera path passes into the next


@dataclass(frozen=True)
class CompileIssue:
    code: str
    message: str
    op_id: str | None = None
    path: str | None = None


class CompileError(Exception):
    """Carries every problem found, so a caller (or a model) can fix them all at once."""

    def __init__(self, issues: list[CompileIssue]):
        self.issues = issues
        super().__init__("; ".join(f"{i.code}: {i.message}" for i in issues))

    def as_dicts(self) -> list[dict[str, Any]]:
        return [asdict(i) for i in self.issues]


@dataclass(frozen=True)
class Segment:
    """Source frames [src_start, src_end) placed at out_start on the output timeline.

    Speeds are whole percents, so every position is exact integer arithmetic. A segment with `hold`
    shows src_start for that many frames.
    """

    src_start: int
    src_end: int
    out_start: int
    speed_in: int = 100
    speed_out: int = 100
    hold: int = 0
    opening: bool = False  # moved to the front

    @property
    def frames(self) -> int:
        if self.hold:
            return self.hold
        return -(-200 * (self.src_end - self.src_start) // (self.speed_in + self.speed_out))

    @property
    def out_end(self) -> int:
        return self.out_start + self.frames

    @property
    def plain(self) -> bool:
        return self.hold == 0 and self.speed_in == self.speed_out == 100

    def source(self, k: int) -> int:
        """Source frame shown k frames into the segment."""
        if self.hold:
            return self.src_start
        n = self.frames
        moved = 2 * n * self.speed_in * k + (self.speed_out - self.speed_in) * k * k
        return min(self.src_start + moved // (200 * n), self.src_end - 1)

    def output(self, frame: int) -> int:
        """Output frame at which a source frame inside this segment is reached."""
        lo, hi = 0, self.frames
        while lo < hi:
            mid = (lo + hi) // 2
            if self.source(mid) >= frame:
                hi = mid
            else:
                lo = mid + 1
        return self.out_start + lo


@dataclass(frozen=True)
class Layer:
    """Something drawn over output frames [start, end)."""

    op_id: str
    type: str
    start: int
    end: int
    params: dict[str, Any]


@dataclass(frozen=True)
class SoundCue:
    op_id: str
    asset: str
    at: int  # output sample where the sound hits
    gain_db: float
    pitch_percent: float


@dataclass(frozen=True)
class MusicCue:
    op_id: str
    asset: str
    start: int  # output samples
    end: int
    gain_db: float
    duck_db: float
    pieces: tuple[tuple[int, int], ...]  # samples of the track, played one after the other
    drops: tuple[int, ...]  # output samples where the music comes back after a short silence


@dataclass(frozen=True)
class RenderPlan:
    source_id: str
    source_sha256: str
    rate_num: int
    rate_den: int
    width: int  # of the finished picture
    height: int
    source_width: int
    source_height: int
    audio_tracks: tuple[int, ...]
    segments: tuple[Segment, ...]
    total_frames: int
    layers: tuple[Layer, ...] = ()
    sounds: tuple[SoundCue, ...] = ()
    music: tuple[MusicCue, ...] = ()
    gains: tuple[tuple[int, int, float], ...] = ()  # output samples and dB, for the recording
    sound_shifts: tuple[int, ...] = ()  # frames, one for each join
    caption_style: dict[str, Any] | None = None

    @property
    def rate(self) -> Fraction:
        return Fraction(self.rate_num, self.rate_den)

    @property
    def content_hash(self) -> str:
        blob = json.dumps([COMPILER_VERSION, asdict(self)], sort_keys=True)
        return hashlib.sha256(blob.encode()).hexdigest()

    def output(self, frame: int) -> int:
        """Where a source frame lands. Removed footage maps to the join after it."""
        return output_frame(self.segments, frame)


def _side(segments: Sequence[Segment], frame: int) -> Sequence[Segment]:
    """Footage moved to the front, or the rest, depending on where a source frame belongs."""
    if not segments[0].opening:
        return segments
    front = [s for s in segments if s.opening]
    rest = segments[len(front) :]
    begin = front[0].src_start
    # What begins in a pause that was cut out belongs to the footage that follows.
    if frame < begin:
        return rest if any(s.src_start < begin and s.src_end > frame for s in rest) else front
    return front if frame < front[-1].src_end else rest


def output_frame(segments: Sequence[Segment], frame: int) -> int:
    return _reach(_side(segments, frame), frame)


def _reach(segments: Sequence[Segment], frame: int) -> int:
    for s in segments:
        if frame < s.src_start or (s.hold and frame == s.src_start):
            return s.out_start
        if frame < s.src_end:
            return s.output(frame)
    return segments[-1].out_end


def is_kept(segments: Sequence[Segment], frame: int) -> bool:
    return any(s.src_start <= frame < s.src_end for s in segments)


def parse_edl(document: Mapping[str, Any]) -> EDL:
    try:
        return EDL.model_validate(document)
    except ValidationError as exc:
        raise CompileError(
            [
                CompileIssue("SCHEMA", e["msg"], path=".".join(str(p) for p in e["loc"]))
                for e in exc.errors()
            ]
        ) from exc


def with_defaults(op: EditOp) -> EditOp:
    """The op with every setting present. An editor may leave out those at their default."""
    full = PARAMS_BY_TYPE[op.type].model_validate(op.params).model_dump(by_alias=True)
    return op.model_copy(update={"params": full})


def compile_edl(edl: EDL, available_sources: set[str] | None = None) -> RenderPlan:
    """Raise CompileError listing every issue, or return the plan.

    `available_sources` are the source ids whose media exists; None skips the asset check.
    """
    issues: list[CompileIssue] = []

    for label, ids in (
        ("source", [s.id for s in edl.sources]),
        ("track", [t.id for t in edl.tracks]),
        ("op", [o.id for o in edl.ops]),
        ("asset", [a.id for a in edl.assets]),
    ):
        for dup in sorted({i for i in ids if ids.count(i) > 1} if len(set(ids)) < len(ids) else ()):
            issues.append(CompileIssue("DUPLICATE_ID", f"{label} id {dup!r} is used twice"))

    if len(edl.sources) > 1:
        issues.append(
            CompileIssue("UNSUPPORTED", "this compiler version renders exactly one source")
        )
    source = edl.sources[0]
    tpf = ticks_per_frame(source.frame_rate.fraction)
    end_tick = source.duration_frames * tpf

    if available_sources is not None:
        for s in edl.sources:
            if s.id not in available_sources:
                issues.append(CompileIssue("MISSING_ASSET", f"source {s.id!r} has no media"))

    tracks: dict[str, Track] = {t.id: t for t in edl.tracks}
    for t in edl.tracks:
        if t.source_id is not None and t.source_id not in {s.id for s in edl.sources}:
            issues.append(
                CompileIssue("MISSING_ASSET", f"track {t.id!r} uses unknown source {t.source_id!r}")
            )

    active: dict[OpType, list[EditOp]] = {t: [] for t in OpType}
    for op in edl.ops:
        op_issues = _check_op(op, edl, tracks, tpf, end_tick)
        issues.extend(op_issues)
        if not op_issues and op.enabled:
            # From here on every setting is present, with its default if it was left out.
            active[op.type].append(with_defaults(op))

    for name, ticks in (("markers", [m.tick for m in edl.markers]), ("splits", edl.splits)):
        for tick in ticks:
            if tick % tpf or tick > end_tick:
                issues.append(
                    CompileIssue("FRAME_ALIGNMENT", f"{tick} is not a source frame", path=name)
                )
    if edl.opening:
        a, b = edl.opening.start_tick, edl.opening.end_tick
        if a % tpf or b % tpf or not a < b <= end_tick:
            issues.append(
                CompileIssue("BOUNDS", "the opening is not a range of frames", path="opening")
            )

    for type_, ops in active.items():
        ops.sort(key=lambda o: (o.start_tick, o.end_tick, o.id))
        if type_ in ONE_AT_A_TIME:
            issues += _overlaps(type_, ops)

    if issues:
        raise CompileError(issues)

    fps = float(source.frame_rate.fraction)
    segments = _segments(active, source.duration_frames, tpf, fps, edl)
    if not segments:
        raise CompileError([CompileIssue("EMPTY_OUTPUT", "the cuts remove the entire video")])

    width, height = output_size(source.width, source.height, edl.aspect)
    plan = RenderPlan(
        source_id=source.id,
        source_sha256=source.sha256,
        rate_num=source.frame_rate.num,
        rate_den=source.frame_rate.den,
        width=width,
        height=height,
        source_width=source.width,
        source_height=source.height,
        audio_tracks=tuple(
            t for t in source.output_audio_tracks if t not in edl.muted_audio_tracks
        ),
        segments=tuple(segments),
        total_frames=segments[-1].out_end,
        layers=(
            *_framing(active[OpType.REFRAME], segments, tpf, fps, source, (width, height)),
            *_layers(edl, active, segments, tpf),
        ),
        sounds=tuple(_sounds(edl, active, segments, tpf)),
        music=tuple(_music(edl, active, segments, tpf)),
        gains=tuple(
            (ticks_to_samples(a * tpf), ticks_to_samples(b * tpf), float(o.params["gainDb"]))
            for o, a, b in _placed(active[OpType.AUDIO_MIX], segments, tpf)
        ),
        sound_shifts=tuple(_shifts(active[OpType.CUT], segments, tpf)),
        caption_style=edl.caption_style.model_dump(by_alias=True),
    )
    if flashes := _too_many_flashes(plan):
        raise CompileError(flashes)
    return plan


def _overlaps(type_: OpType, ops: list[EditOp]) -> list[CompileIssue]:
    issues = []
    # Compare with the furthest-reaching op so far, so nested overlaps are all reported.
    furthest: EditOp | None = None
    for op in ops:
        if furthest is not None and op.start_tick < furthest.end_tick:
            issues.append(
                CompileIssue(
                    "OVERLAP",
                    f"{type_.value} {op.id!r} starts at {op.start_tick}, before {type_.value} "
                    f"{furthest.id!r} ends at {furthest.end_tick}",
                    op_id=op.id,
                )
            )
        if furthest is None or op.end_tick > furthest.end_tick:
            furthest = op
    return issues


def _segments(
    active: dict[OpType, list[EditOp]], total: int, tpf: int, fps: float, edl: EDL
) -> list[Segment]:
    """Kept footage in order, split where the speed changes and where the picture is held."""
    kept, cursor = [], 0
    for op in active[OpType.CUT]:
        if op.start_tick // tpf > cursor:
            kept.append((cursor, op.start_tick // tpf))
        cursor = op.end_tick // tpf
    if cursor < total:
        kept.append((cursor, total))

    front: list[tuple[int, int]] = []
    if edl.opening:
        x, y = edl.opening.start_tick // tpf, edl.opening.end_tick // tpf
        front = [(max(a, x), min(b, y)) for a, b in kept if a < y and b > x]
        rest = [p for a, b in kept for p in ((a, min(b, x)), (max(a, y), b)) if p[1] > p[0]]
        kept = [*front, *rest]

    speeds = [
        (o.start_tick // tpf, o.end_tick // tpf, o.params["startPercent"], o.params["endPercent"])
        for o in active[OpType.SPEED]
    ]
    holds = {
        o.start_tick // tpf: max(1, math.floor(o.params["seconds"] * fps + 0.5))
        for o in active[OpType.EFFECT]
        if o.params["kind"] == "freeze"
    }
    segments: list[Segment] = []
    out = 0
    for n, (start, end) in enumerate(kept):
        first_part = n < len(front)
        edges = {start, end, *(h for h in holds if start < h < end)}
        for a, b, _, _ in speeds:
            edges |= {e for e in (a, b) if start < e < end}
        for a, b in zip(sorted(edges), sorted(edges)[1:], strict=False):
            if a in holds:
                segments.append(Segment(a, a, out, hold=holds[a], opening=first_part))
                out = segments[-1].out_end
            first = last = 100
            for x, y, p, q in speeds:
                if x <= a and b <= y:  # part of a ramp keeps its part of the slope
                    first = p + (q - p) * (a - x) // (y - x)
                    last = p + (q - p) * (b - x) // (y - x)
            segments.append(Segment(a, b, out, first, last, opening=first_part))
            out = segments[-1].out_end
    return segments


def _placed(ops: list[EditOp], segments: list[Segment], tpf: int) -> list[tuple[EditOp, int, int]]:
    """Ops with the output frames they cover. An op whose footage is cut out is left out."""
    placed = []
    moved = sum(s.frames for s in segments if s.opening)
    for op in ops:
        long = op.type in (OpType.MUSIC, OpType.AUDIO_MIX)
        sides = [_side(segments, op.start_tick // tpf)]
        if long and moved:  # what runs on past the line that moved belongs to the rest
            sides.insert(0, [s for s in segments if not s.opening])
        for side in filter(None, sides):
            a, b = (_reach(side, tick // tpf) for tick in (op.start_tick, op.end_tick))
            if b > a:
                break
        if moved and a == moved and long:
            a = 0  # what plays from the beginning also plays under the moved opening
        if b > a:
            placed.append((op, a, b))
    return placed


def _layers(
    edl: EDL, active: dict[OpType, list[EditOp]], segments: list[Segment], tpf: int
) -> list[Layer]:
    levels = edl.levels
    layers: list[Layer] = []
    for type_, level in (
        (OpType.ZOOM, levels.zoom),
        (OpType.EFFECT, levels.effects),
        (OpType.TRANSITION, levels.effects),
        (OpType.CAPTION, levels.captions if edl.caption_style.burn_in else 0),
    ):
        if level == 0:
            continue
        for op, a, b in _placed(active[type_], segments, tpf):
            params = dict(op.params)
            if params.get("kind") == "freeze":
                continue
            first = op.start_tick // tpf
            side = _side(segments, first)
            if type_ is OpType.ZOOM:
                scale = 1 + (params["scale"] - 1) * level
                params["scale"] = min(scale, max_zoom(edl.sources[0].height))
            elif "strength" in params:
                params["strength"] = min(1.0, params["strength"] * level)
            if params.get("path"):
                params["path"] = [[_reach(side, first + f) - a, x, y] for f, x, y in params["path"]]
            if type_ is OpType.TRANSITION:
                middle = (a + b) / 2
                joins = [s.out_start for s in segments[1:]] or [a]
                params["join"] = min(joins, key=lambda j: (abs(j - middle), j)) - a
            if type_ is OpType.CAPTION:
                # A word whose sound was cut out disappears from the caption too.
                params["words"] = [
                    dict(w, start=_reach(side, _frame(first, w["startMs"], tpf)) - a)
                    for w in params["words"]
                    if is_kept(side, _frame(first, (w["startMs"] + w["endMs"]) // 2, tpf))
                ]
                if not params["words"]:
                    continue
                for w in params["words"]:
                    w["big"] = _shown_big(w["text"], a + w["start"], layers)
            layers.append(Layer(op.id, type_.value, a, b, params))
    return layers


EARLY = 3  # frames by which big text may come before its first word


def letters_of(text: str) -> str:
    return re.sub(r"[\W_]", "", text.lower())


def _shown_big(word: str, at: int, layers: list[Layer]) -> bool:
    """Whether an effect shows this word large as it is said, so its caption would repeat it."""
    return any(
        x.params.get("kind") == "bigText"
        and x.start - EARLY <= at < x.end
        and letters_of(word) in map(letters_of, x.params["text"].split())
        for x in layers
    )


def output_size(width: int, height: int, aspect: str) -> tuple[int, int]:
    """Size of the finished picture. Its shorter side is as long as the recording's."""
    if aspect == "source":
        return width, height
    a, b = map(int, aspect.split(":"))
    if abs(width * b / (height * a) - 1) < 0.01:
        return width, height
    short = min(width, height)
    w, h = (short * a / b, short) if a > b else (short, short * b / a)
    return math.floor(w / 2 + 0.5) * 2, math.floor(h / 2 + 0.5) * 2


@dataclass
class _Run:
    """Footage that plays on without a jump. The layout can only change between two of these."""

    segments: list[Segment]
    a: int  # source frames
    b: int
    start: int  # output frames
    end: int


def _runs(segments: Sequence[Segment], shots: set[int]) -> list[_Run]:
    runs: list[_Run] = []
    for s in segments:
        joined = runs and runs[-1].b == s.src_start and runs[-1].segments[-1].opening == s.opening
        if joined and s.src_start not in shots:
            runs[-1].segments.append(s)
            runs[-1].b, runs[-1].end = s.src_end, s.out_end
        else:
            runs.append(_Run([s], s.src_start, s.src_end, s.out_start, s.out_end))
        for f in sorted(f for f in shots if s.src_start < f < s.src_end):
            last, at = runs[-1], s.output(f)
            if last.start < at < s.out_end:
                runs.append(_Run([s], f, s.src_end, at, s.out_end))
                last.b, last.end = f, at
    return runs


def _framing(
    ops: list[EditOp],
    segments: list[Segment],
    tpf: int,
    fps: float,
    source: Source,
    size: tuple[int, int],
) -> list[Layer]:
    """The layout of every moment, if the finished picture has another shape than the recording.

    Each run of footage gets the layout that covers most of it, so a layout changes only at a cut,
    whatever is cut or restored later. Camera paths that meet inside a run pass into each other.
    """
    if size == (source.width, source.height):
        return []
    layers = []
    bridge = math.floor(BRIDGE * fps + 0.5)
    spans = [(o, o.start_tick // tpf, o.end_tick // tpf) for o in ops]
    shots = {a for o, a, _ in spans if o.params["atShot"]}
    shape = {"shape": size[0] / size[1], "source": source.width / source.height}
    for run in _runs(segments, shots):
        end = max(run.b, run.a + 1)
        own = [(o, max(a, run.a), min(b, end)) for o, a, b in spans if a < end and b > run.a]
        if not own:
            params = ReframeParams(layout="fill").model_dump(by_alias=True)
            layers.append(Layer("", "reframe", run.start, run.end, params | shape))
            continue
        chosen = max(own, key=lambda x: x[2] - x[1])[0]  # the first of equals
        points: list[tuple[int, float, float]] = []
        for n, (o, a, b) in enumerate(own):
            first, p = o.start_tick // tpf, o.params
            lo = a + (bridge if n else 0)
            hi = b - 1 - (bridge if n + 1 < len(own) else 0)
            if hi < lo:
                lo = hi = (a + b) // 2
            inner = [first + k for k, *_ in p["path"] if lo < first + k < hi]
            for f in dict.fromkeys([lo, *inner, hi]):
                points.append((f, *along(p["path"], f - first, p["x"], p["y"])))
        path = [[_within(run, f) - run.start, x, y] for f, x, y in points]
        layers.append(
            Layer(chosen.id, "reframe", run.start, run.end, chosen.params | shape | {"path": path})
        )
    return layers


def _within(run: _Run, frame: int) -> int:
    for s in run.segments:
        if not s.hold and frame < s.src_end:
            return s.output(max(frame, s.src_start))
    return run.start


def along(path: Sequence[Sequence[float]], k: int, x: float, y: float) -> tuple[float, float]:
    """The point at frame k of a path, or the fixed point if there is no path."""
    if not path:
        return x, y
    if k <= path[0][0]:
        return path[0][1], path[0][2]
    for a, b in itertools.pairwise(path):
        if k < b[0]:
            t = (k - a[0]) / (b[0] - a[0])
            return a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t
    return path[-1][1], path[-1][2]


def _frame(first: int, ms: int, tpf: int) -> int:
    return first + (ms * 705_600 + tpf // 2) // tpf


def max_zoom(height: int) -> float:
    return max(SOFT_ZOOM, min(3.0, height / SHARP_LINES))


def _decibels(level: float) -> float:
    return 20 * math.log10(level)


def _sounds(
    edl: EDL, active: dict[OpType, list[EditOp]], segments: list[Segment], tpf: int
) -> list[SoundCue]:
    if edl.levels.sounds == 0:
        return []
    return [
        SoundCue(
            op.id,
            op.params["assetId"],
            ticks_to_samples(a * tpf),
            op.params["gainDb"] + _decibels(edl.levels.sounds),
            op.params["pitchPercent"],
        )
        for op, a, _ in _placed(active[OpType.SFX], segments, tpf)
        if is_kept(segments, op.start_tick // tpf)
    ]


def _music(
    edl: EDL, active: dict[OpType, list[EditOp]], segments: list[Segment], tpf: int
) -> list[MusicCue]:
    if edl.levels.music == 0:
        return []
    assets = {a.id: a for a in edl.assets}
    cues = []
    for op, a, b in _placed(active[OpType.MUSIC], segments, tpf):
        track = assets[op.params["assetId"]]
        start, end = ticks_to_samples(a * tpf), ticks_to_samples(b * tpf)
        cues.append(
            MusicCue(
                op.id,
                track.id,
                start,
                end,
                op.params["gainDb"] + _decibels(edl.levels.music),
                op.params["duckDb"],
                arrange(track.bars, track.samples, end - start, op.params["firstBar"]),
                tuple(
                    ticks_to_samples(output_frame(segments, d // tpf) * tpf)
                    for d in op.params["drops"]
                    if op.start_tick < d < op.end_tick
                ),
            )
        )
    return cues


def arrange(
    bars: Sequence[int], samples: int, length: int, first_bar: int = 0
) -> tuple[tuple[int, int], ...]:
    """Parts of a track that add up to `length` and finish on the track's own ending.

    Every change of place is at a bar line. The part after the opening repeats if the track is too
    short; if it is too long, bars are left out before the ending. The last part always runs to the
    end of the track, and its start moves by less than one bar to make the length exact.
    """
    marks = [b for b in bars if b < samples]
    begin = marks[min(first_bar, len(marks) - 1)] if marks and first_bar else 0
    if length <= 0 or samples <= begin:
        return ()
    if len(marks) < 12:
        # Without known bars the track repeats as a whole and fades at the end.
        pieces, left = [], length
        while left > 0:
            size = min(left, samples - begin)
            pieces.append((begin, begin + size))
            left -= size
            begin = 0
        return tuple(pieces)
    bar = (marks[-1] - marks[0]) / (len(marks) - 1)
    ending = marks[-min(9, len(marks) // 3)]  # the last eight bars or so, with the final notes
    tail = samples - ending
    if length <= tail + bar:
        return ((samples - length, samples),)
    pieces, left = [], length - tail
    start = begin
    loop = next((m for m in marks if m >= begin + 4 * bar), marks[0])
    while True:
        room = ending - start
        if left <= room:
            # Stop at the bar line nearest to what is needed; the ending starts a little earlier
            # or later to fill the rest.
            stop = min(
                (m for m in marks if m > start and m <= ending),
                key=lambda m: (abs(m - start - left), m),
                default=start + left,
            )
            rest = left - (stop - start)
            pieces.append((start, stop))
            pieces.append((ending - rest, samples))
            return tuple(pieces)
        pieces.append((start, ending))
        left -= room
        start = loop


def _shifts(cuts: list[EditOp], segments: list[Segment], tpf: int) -> list[int]:
    """Moves of the sound's change-over at each join, limited to half of the shorter side."""
    wanted = {o.end_tick // tpf: o.params["soundShift"] for o in cuts}
    shifts = []
    for a, b in itertools.pairwise(segments):
        shift = wanted.get(b.src_start, 0) if a.src_end < b.src_start else 0
        if not (a.plain and b.plain):
            shift = 0
        room = min(a.frames, b.frames) // 2
        shifts.append(max(-room, min(room, shift)))
    return shifts


def _too_many_flashes(plan: RenderPlan) -> list[CompileIssue]:
    second = math.ceil(plan.rate)
    flashes = sorted(
        (x.start, x.op_id)
        for x in plan.layers
        if x.params.get("kind") in FLASHING and x.params.get("strength", 1) >= 0.1
    )
    return [
        CompileIssue(
            "FLASHING",
            f"more than {MAX_FLASHES} flashes within one second can cause seizures",
            op_id=flashes[i + MAX_FLASHES][1],
        )
        for i in range(len(flashes) - MAX_FLASHES)
        if flashes[i + MAX_FLASHES][0] - flashes[i][0] < second
    ]


def _check_op(
    op: EditOp, edl: EDL, tracks: dict[str, Track], tpf: int, end_tick: int
) -> list[CompileIssue]:
    issues: list[CompileIssue] = []

    def add(code: str, message: str, path: str | None = None) -> None:
        issues.append(CompileIssue(code, message, op_id=op.id, path=path))

    try:
        PARAMS_BY_TYPE[op.type].model_validate(op.params)
    except ValidationError as exc:
        for e in exc.errors():
            add("PARAMS", e["msg"], ".".join(["params", *(str(p) for p in e["loc"])]))
    else:
        _check_params(op, edl, add)

    expected = TRACK_OF.get(op.type)
    if expected == "v1":
        track = tracks.get(op.track)
        if track is None:
            add("UNKNOWN_TRACK", f"track {op.track!r} does not exist", "track")
        elif track.kind != "video":
            add("TRACK_CONFLICT", f"a cut cannot be placed on a {track.kind} track", "track")
    elif expected and op.track != expected:
        add("TRACK_CONFLICT", f"{op.type.value} belongs on track {expected!r}", "track")

    if op.end_tick <= op.start_tick:
        add("BOUNDS", f"endTick {op.end_tick} is not after startTick {op.start_tick}", "endTick")
    if op.end_tick > end_tick:
        add("BOUNDS", f"endTick {op.end_tick} is past the source end {end_tick}", "endTick")
    for name, tick in (("startTick", op.start_tick), ("endTick", op.end_tick)):
        if tick % tpf:
            nearest = round(tick / tpf) * tpf
            add("FRAME_ALIGNMENT", f"{name} {tick} is not on a frame; nearest is {nearest}", name)
    return issues


def _check_params(op: EditOp, edl: EDL, add: Any) -> None:
    asset_id = op.params.get("assetId")
    if asset_id is not None:
        wanted = {OpType.SFX: "sound", OpType.MUSIC: "music"}.get(op.type, "picture")
        found = next((a for a in edl.assets if a.id == asset_id), None)
        if found is None:
            add("MISSING_ASSET", f"asset {asset_id!r} is not in this edit", "params.assetId")
        elif found.kind != wanted:
            add("ASSET_KIND", f"{found.name!r} is a {found.kind}, not a {wanted}", "params.assetId")
    if op.type is OpType.ZOOM:
        limit = max_zoom(edl.sources[0].height)
        if op.params["scale"] > limit + 1e-9:
            add(
                "ZOOM_TOO_FAR",
                f"{op.params['scale']:g}x would look soft; this footage allows {limit:.2g}x",
                "params.scale",
            )


__all__ = [
    "AUDIO_RATE",
    "CompileError",
    "CompileIssue",
    "Layer",
    "MusicCue",
    "RenderPlan",
    "Segment",
    "SoundCue",
    "arrange",
    "compile_edl",
    "max_zoom",
    "output_frame",
    "output_size",
    "parse_edl",
]
