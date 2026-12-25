"""Deterministic EDL compiler: validates an EDL and turns it into a frame-exact render plan.

Same EDL in, same plan out. No I/O, no clock, no randomness. `web/src/edit/plan.ts` follows the same
rules for the preview; fixtures/compiler-cases.json and fixtures/polish-cases.json test both.
"""

import hashlib
import itertools
import json
import math
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass
from fractions import Fraction
from typing import Any

from pydantic import ValidationError

from .edl import EDL, PARAMS_BY_TYPE, TRACK_OF, EditOp, OpType, Track
from .timebase import AUDIO_RATE, ticks_per_frame, ticks_to_samples

COMPILER_VERSION = 2
MAX_FLASHES = 3  # in any one second; more can cause seizures
FLASHING = {"flash", "dipWhite"}
SHARP_LINES = 675  # a zoom must leave at least this many real lines, or stay at 1.6x
SOFT_ZOOM = 1.6
ONE_AT_A_TIME = {OpType.CUT, OpType.SPEED, OpType.ZOOM, OpType.CAPTION, OpType.MUSIC}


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
    width: int
    height: int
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


def output_frame(segments: Sequence[Segment], frame: int) -> int:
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

    for type_, ops in active.items():
        ops.sort(key=lambda o: (o.start_tick, o.end_tick, o.id))
        if type_ in ONE_AT_A_TIME:
            issues += _overlaps(type_, ops)

    if issues:
        raise CompileError(issues)

    segments = _segments(active, source.duration_frames, tpf, float(source.frame_rate.fraction))
    if not segments:
        raise CompileError([CompileIssue("EMPTY_OUTPUT", "the cuts remove the entire video")])

    plan = RenderPlan(
        source_id=source.id,
        source_sha256=source.sha256,
        rate_num=source.frame_rate.num,
        rate_den=source.frame_rate.den,
        width=source.width,
        height=source.height,
        audio_tracks=tuple(
            t for t in source.output_audio_tracks if t not in edl.muted_audio_tracks
        ),
        segments=tuple(segments),
        total_frames=segments[-1].out_end,
        layers=tuple(_layers(edl, active, segments, tpf)),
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
    active: dict[OpType, list[EditOp]], total: int, tpf: int, fps: float
) -> list[Segment]:
    """Kept footage in order, split where the speed changes and where the picture is held."""
    kept, cursor = [], 0
    for op in active[OpType.CUT]:
        if op.start_tick // tpf > cursor:
            kept.append((cursor, op.start_tick // tpf))
        cursor = op.end_tick // tpf
    if cursor < total:
        kept.append((cursor, total))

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
    for start, end in kept:
        edges = {start, end, *(h for h in holds if start < h < end)}
        for a, b, _, _ in speeds:
            edges |= {e for e in (a, b) if start < e < end}
        for a, b in zip(sorted(edges), sorted(edges)[1:], strict=False):
            if a in holds:
                segments.append(Segment(a, a, out, hold=holds[a]))
                out = segments[-1].out_end
            first = last = 100
            for x, y, p, q in speeds:
                if x <= a and b <= y:  # part of a ramp keeps its part of the slope
                    first = p + (q - p) * (a - x) // (y - x)
                    last = p + (q - p) * (b - x) // (y - x)
            segments.append(Segment(a, b, out, first, last))
            out = segments[-1].out_end
    return segments


def _placed(ops: list[EditOp], segments: list[Segment], tpf: int) -> list[tuple[EditOp, int, int]]:
    """Ops with the output frames they cover. An op whose footage is cut out is left out."""
    placed = []
    for op in ops:
        a = output_frame(segments, op.start_tick // tpf)
        b = output_frame(segments, op.end_tick // tpf)
        if b > a:
            placed.append((op, a, b))
    return placed


def _layers(
    edl: EDL, active: dict[OpType, list[EditOp]], segments: list[Segment], tpf: int
) -> list[Layer]:
    levels = edl.levels
    layers = []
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
            if type_ is OpType.ZOOM:
                scale = 1 + (params["scale"] - 1) * level
                params["scale"] = min(scale, max_zoom(edl.sources[0].height))
            elif "strength" in params:
                params["strength"] = min(1.0, params["strength"] * level)
            if params.get("path"):
                params["path"] = [
                    [output_frame(segments, first + f) - a, x, y] for f, x, y in params["path"]
                ]
            if type_ is OpType.TRANSITION:
                middle = (a + b) / 2
                joins = [s.out_start for s in segments[1:]] or [a]
                params["join"] = min(joins, key=lambda j: (abs(j - middle), j)) - a
            if type_ is OpType.CAPTION:
                # A word whose sound was cut out disappears from the caption too.
                params["words"] = [
                    dict(w, start=output_frame(segments, _frame(first, w["startMs"], tpf)) - a)
                    for w in params["words"]
                    if is_kept(segments, _frame(first, (w["startMs"] + w["endMs"]) // 2, tpf))
                ]
                if not params["words"]:
                    continue
            layers.append(Layer(op.id, type_.value, a, b, params))
    return layers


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

    params_model = PARAMS_BY_TYPE.get(op.type)
    if params_model is None:
        # Never drop an op silently: the user would think it was applied.
        add("UNSUPPORTED_OP", f"op type {op.type.value!r} is not implemented yet", "type")
    else:
        try:
            params_model.model_validate(op.params)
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
    "parse_edl",
]
