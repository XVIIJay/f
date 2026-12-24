"""Deterministic EDL compiler: validates an EDL and turns it into a frame-exact render plan.

Same EDL in, same plan out. No I/O, no clock, no randomness.
"""

import hashlib
import json
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from fractions import Fraction
from typing import Any

from pydantic import ValidationError

from .edl import EDL, PARAMS_BY_TYPE, EditOp, OpType, Track
from .timebase import ticks_per_frame

COMPILER_VERSION = 1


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
    """Source frames [src_start, src_end) placed at out_start on the output timeline."""

    src_start: int
    src_end: int
    out_start: int

    @property
    def frames(self) -> int:
        return self.src_end - self.src_start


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

    def to_json(self) -> dict[str, Any]:
        return asdict(self)

    @staticmethod
    def from_json(data: Mapping[str, Any]) -> "RenderPlan":
        fields = dict(data)
        fields["segments"] = tuple(Segment(**s) for s in fields["segments"])
        fields["audio_tracks"] = tuple(fields["audio_tracks"])
        return RenderPlan(**fields)

    @property
    def rate(self) -> Fraction:
        return Fraction(self.rate_num, self.rate_den)

    @property
    def content_hash(self) -> str:
        blob = json.dumps([COMPILER_VERSION, self.to_json()], sort_keys=True)
        return hashlib.sha256(blob.encode()).hexdigest()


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


def compile_edl(edl: EDL, available_sources: set[str] | None = None) -> RenderPlan:
    """Raise CompileError listing every issue, or return the plan.

    `available_sources` are the source ids whose media exists; None skips the asset check.
    """
    issues: list[CompileIssue] = []

    for label, ids in (
        ("source", [s.id for s in edl.sources]),
        ("track", [t.id for t in edl.tracks]),
        ("op", [o.id for o in edl.ops]),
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

    cuts: list[EditOp] = []
    for op in edl.ops:
        op_issues = _check_op(op, tracks, tpf, end_tick)
        issues.extend(op_issues)
        if not op_issues and op.enabled:
            cuts.append(op)

    for name, ticks in (("markers", [m.tick for m in edl.markers]), ("splits", edl.splits)):
        for tick in ticks:
            if tick % tpf or tick > end_tick:
                issues.append(
                    CompileIssue("FRAME_ALIGNMENT", f"{tick} is not a source frame", path=name)
                )

    cuts.sort(key=lambda o: (o.start_tick, o.end_tick, o.id))
    # Compare with the furthest-reaching cut so far, so nested overlaps are all reported.
    furthest: EditOp | None = None
    for op in cuts:
        if furthest is not None and op.start_tick < furthest.end_tick:
            issues.append(
                CompileIssue(
                    "OVERLAP",
                    f"cut {op.id!r} starts at {op.start_tick}, before cut {furthest.id!r} "
                    f"ends at {furthest.end_tick}",
                    op_id=op.id,
                )
            )
        if furthest is None or op.end_tick > furthest.end_tick:
            furthest = op

    if issues:
        raise CompileError(issues)

    segments: list[Segment] = []
    cursor = out = 0
    for start, end in [
        *((o.start_tick // tpf, o.end_tick // tpf) for o in cuts),
        (source.duration_frames, source.duration_frames),
    ]:
        if start > cursor:
            segments.append(Segment(cursor, start, out))
            out += start - cursor
        cursor = end
    if not segments:
        raise CompileError([CompileIssue("EMPTY_OUTPUT", "the cuts remove the entire video")])

    return RenderPlan(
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
        total_frames=out,
    )


def _check_op(op: EditOp, tracks: dict[str, Track], tpf: int, end_tick: int) -> list[CompileIssue]:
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

    track = tracks.get(op.track)
    if track is None:
        add("UNKNOWN_TRACK", f"track {op.track!r} does not exist", "track")
    elif op.type is OpType.CUT and track.kind != "video":
        add("TRACK_CONFLICT", f"a cut cannot be placed on a {track.kind} track", "track")

    if op.end_tick <= op.start_tick:
        add("BOUNDS", f"endTick {op.end_tick} is not after startTick {op.start_tick}", "endTick")
    if op.end_tick > end_tick:
        add("BOUNDS", f"endTick {op.end_tick} is past the source end {end_tick}", "endTick")
    for name, tick in (("startTick", op.start_tick), ("endTick", op.end_tick)):
        if tick % tpf:
            nearest = round(tick / tpf) * tpf
            add("FRAME_ALIGNMENT", f"{name} {tick} is not on a frame; nearest is {nearest}", name)
    return issues
