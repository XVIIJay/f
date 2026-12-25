"""The edit decision list: the single source of truth for an edit.

Phase 1 time model: op times are positions on the *source* timeline (tick 0 = container start).
See docs/decisions/0002-edl-time-model.md.
"""

from enum import StrEnum
from fractions import Fraction
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from pydantic.alias_generators import to_camel

from .timebase import ticks_per_frame


class Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, alias_generator=to_camel, populate_by_name=True
    )


class OpType(StrEnum):
    CUT = "cut"
    SPEED = "speed"
    ZOOM = "zoom"
    SFX = "sfx"
    EFFECT = "effect"
    MUSIC = "music"
    CAPTION = "caption"
    REFRAME = "reframe"
    TRANSITION = "transition"
    AUDIO_MIX = "audioMix"


class FrameRate(Model):
    num: int = Field(gt=0)
    den: int = Field(gt=0)

    @property
    def fraction(self) -> Fraction:
        return Fraction(self.num, self.den)

    @model_validator(mode="after")
    def _representable(self) -> Self:
        ticks_per_frame(self.fraction)
        return self


class Source(Model):
    id: str = Field(min_length=1)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    frame_rate: FrameRate
    duration_frames: int = Field(gt=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    # Which of the source's audio tracks are summed into the output.
    output_audio_tracks: list[int] = []


class Track(Model):
    id: str = Field(min_length=1)
    kind: Literal["video", "audio", "caption"]
    source_id: str | None = None


class Brief(Model):
    """What was asked for."""

    request: str = ""
    pacing: Literal["relaxed", "natural", "fast", "frantic"] = "natural"
    target_seconds: float | None = None
    audience: str = ""
    platform: str = ""
    tone: str = ""
    plan_id: str | None = None
    enabled_edits: list[OpType] = [OpType.CUT]


class CutParams(Model):
    """Removes [startTick, endTick) from the source timeline and closes the gap."""

    category: Literal["silence", "manual", "filler", "repeat", "story", "dead"]


PARAMS_BY_TYPE: dict[OpType, type[Model]] = {OpType.CUT: CutParams}


class EditOp(Model):
    id: str = Field(min_length=1)
    type: OpType
    start_tick: Annotated[int, Field(strict=True, ge=0)]
    end_tick: Annotated[int, Field(strict=True, gt=0)]
    track: str
    params: dict[str, Any]
    reason: str = Field(min_length=1)
    confidence: float = Field(ge=0, le=1)
    created_by: Literal["ai", "user"]
    locked: bool = False
    # False keeps the footage. The op stays, so the decision is visible and can be reversed.
    enabled: bool = True


class Marker(Model):
    id: str = Field(min_length=1, max_length=100)
    tick: Annotated[int, Field(strict=True, ge=0)]
    label: str = Field(default="", max_length=200)


class EDL(Model):
    version: int = Field(ge=1)
    parent_version: int | None = None
    sources: list[Source] = Field(min_length=1)
    tracks: list[Track] = Field(min_length=1)
    ops: list[EditOp]
    brief: Brief
    markers: list[Marker] = []
    # Clip boundaries the user added. They change what can be selected, not what is rendered.
    splits: list[Annotated[int, Field(strict=True, ge=0)]] = []
    # Source audio tracks left out of the output mix.
    muted_audio_tracks: list[int] = []

    def dump(self) -> dict[str, Any]:
        return self.model_dump(mode="json", by_alias=True)


__all__ = [
    "EDL",
    "PARAMS_BY_TYPE",
    "Brief",
    "CutParams",
    "EditOp",
    "FrameRate",
    "Marker",
    "OpType",
    "Source",
    "Track",
    "ValidationError",
]
