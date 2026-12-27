"""The edit decision list: the single source of truth for an edit.

Op times are positions on the *source* timeline (tick 0 = container start), for every op type. The
compiler works out where they land in the finished video. See docs/decisions/0002 and 0009.
"""

from enum import StrEnum
from fractions import Fraction
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, RootModel, model_validator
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


Unit = Annotated[float, Field(ge=0, le=1)]
Milliseconds = Annotated[int, Field(ge=0, le=36_000_000)]
# A moving point: [source frames after the op starts, x, y]. x and y run from 0 to 1.
Path = Annotated[list[tuple[Annotated[int, Field(ge=0)], Unit, Unit]], Field(max_length=2000)]
# Part of the picture: left, top, width, height.
Box = tuple[Unit, Unit, Unit, Unit]
Aspect = Literal["source", "16:9", "9:16", "1:1", "4:5"]
Colour = Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]
AssetId = Annotated[str, Field(min_length=1, max_length=100)]


class CutParams(Model):
    """Removes [startTick, endTick) from the source timeline and closes the gap."""

    category: Literal["silence", "manual", "filler", "repeat", "story", "dead"]
    # Frames by which the sound changes over later (L cut) or earlier (J cut) than the picture.
    sound_shift: int = Field(default=0, ge=-120, le=120)


class SpeedParams(Model):
    """Percent of normal speed at the start and end; different values make a ramp."""

    start_percent: int = Field(ge=25, le=800)
    end_percent: int = Field(ge=25, le=800)


Move = Literal["punch", "push", "pull", "snap", "follow", "whip", "hold", "drift"]


class ZoomParams(Model):
    move: Move
    scale: float = Field(gt=1, le=3)
    x: Unit = 0.5
    y: Unit = 0.5
    ease: Literal["smooth", "snappy", "spring", "linear"] = "smooth"
    target: Literal["face", "subject", "text", "centre", "point"] = "centre"
    path: Path = []


Corner = Literal["topLeft", "topRight", "bottomLeft", "bottomRight"]
Framing = Literal["crop", "stack", "split", "pip", "fill"]


class ReframeParams(Model):
    """How one shot is shown in another picture format.

    crop follows the point. stack shows `box` (a facecam) above it, split gives both the same room,
    pip puts `box` in a corner, and fill shows the whole picture over a blurred copy.
    """

    layout: Framing = "crop"
    x: Unit = 0.5
    y: Unit = 0.5
    path: Path = []
    box: Box | None = None
    share: float = Field(default=0.36, ge=0.2, le=0.7)  # height of the upper part in a stack
    corner: Corner = "topLeft"
    # The recording itself changes to another picture where this starts.
    at_shot: bool = False

    @model_validator(mode="after")
    def _has_box(self) -> Self:
        if self.layout in ("stack", "split", "pip") and (
            self.box is None or min(self.box[2:]) < 0.02
        ):
            raise ValueError(f"{self.layout} needs the box of the second picture")
        return self


class SfxParams(Model):
    """The sound's loudest point lands on startTick."""

    asset_id: AssetId
    gain_db: float = Field(default=0, ge=-40, le=20)  # compared with the speech in the recording
    pitch_percent: float = Field(default=0, ge=-3, le=3)


class MusicParams(Model):
    asset_id: AssetId
    gain_db: float = Field(default=-8, ge=-40, le=20)  # compared with speech, when nobody speaks
    duck_db: float = Field(default=12, ge=0, le=14)  # further down while somebody speaks
    first_bar: int = Field(default=0, ge=0)
    drops: list[Annotated[int, Field(strict=True, ge=0)]] = Field(default=[], max_length=50)


class AudioMixParams(Model):
    """Level of the recording's own sound."""

    gain_db: float = Field(ge=-60, le=12)


Preset = Literal[
    "clean", "pop", "karaoke", "boxed", "comic", "minimal", "word", "impact", "neon"
]


class CaptionWord(Model):
    text: str = Field(min_length=1, max_length=100)
    start_ms: Milliseconds  # from the start of the op, in source time
    end_ms: Milliseconds
    strong: bool = False
    rude: bool = False


class CaptionParams(Model):
    words: list[CaptionWord] = Field(min_length=1, max_length=40)
    place: Literal["bottom", "middle", "top"] = "bottom"
    speaker: int = Field(default=0, ge=0, le=4)
    look: Preset | None = None  # another style than the rest, for one moment

    @model_validator(mode="after")
    def _two_strong(self) -> Self:
        if sum(w.strong for w in self.words) > 2:
            raise ValueError("at most two words of a caption can be emphasised")
        return self


Design = Literal["sticker", "frost", "candy", "gold", "alert", "neon"]


class Plain(Model):
    kind: Literal[
        "flash", "shake", "glow", "rgbSplit", "blur", "vignette", "speedLines", "colourPop", "grain"
    ]
    strength: Unit = 0.5


class Freeze(Model):
    """Holds the picture at startTick. The recording's sound pauses and music goes on."""

    kind: Literal["freeze"]
    seconds: float = Field(gt=0, le=10)


class Reveal(Model):
    kind: Literal["reveal"]
    shape: Literal["circle", "wipe"] = "circle"
    colour: Colour = "#000000"
    closing: bool = False


class Pointer(Model):
    kind: Literal["arrow", "circle"]
    x: Unit
    y: Unit
    size: float = Field(default=0.12, gt=0, le=1)  # share of the picture's height
    angle: float = Field(default=45, ge=0, le=360)  # where the arrow comes from
    colour: Colour = "#ffd43b"
    path: Path = []


class Overlay(Model):
    """A picture from the library on top of the video."""

    kind: Literal["overlay"]
    asset_id: AssetId
    x: Unit = 0.5
    y: Unit = 0.5
    size: float = Field(default=0.3, gt=0, le=1)  # share of the picture's width
    opacity: Unit = 1


class Inset(Model):
    """Picture in picture: part of the frame, shown in a corner."""

    kind: Literal["pip"]
    x: Unit
    y: Unit
    region: float = Field(default=0.3, gt=0.02, le=1)
    size: float = Field(default=0.28, gt=0.05, le=0.6)
    corner: Corner = "bottomRight"


class Title(Model):
    """A line of text that explains what the viewer needs to know."""

    kind: Literal["title"]
    text: str = Field(min_length=1, max_length=120)
    place: Literal["top", "middle", "bottom"] = "top"


class Spotlight(Model):
    """Darkens everything except the subject."""

    kind: Literal["spotlight"]
    x: Unit = 0.5
    y: Unit = 0.5
    size: float = Field(default=0.5, gt=0.05, le=1)  # its height, share of the picture's
    strength: Unit = 0.8
    path: Path = []


class BigText(Model):
    """A few large decorated words over a softened picture."""

    kind: Literal["bigText"]
    text: str = Field(min_length=1, max_length=48)
    design: Design = "sticker"
    enter: Literal["letters", "slam", "drop", "rise"] = "slam"
    place: Literal["top", "middle", "bottom"] = "middle"
    size: float = Field(default=1, ge=0.4, le=1)  # share of the largest size that fits
    backdrop: Unit = 0.7  # how much the picture behind is blurred and tinted


class EffectParams(RootModel[
    Annotated[
        Plain | Freeze | Reveal | Pointer | Overlay | Inset | Title | Spotlight | BigText,
        Field(discriminator="kind"),
    ]
]):  # fmt: skip
    pass


class TransitionParams(Model):
    """Plays across the join nearest to the op's middle."""

    kind: Literal["dipBlack", "dipWhite", "whip"]


PARAMS_BY_TYPE: dict[OpType, type[BaseModel]] = {
    OpType.CUT: CutParams,
    OpType.SPEED: SpeedParams,
    OpType.ZOOM: ZoomParams,
    OpType.SFX: SfxParams,
    OpType.EFFECT: EffectParams,
    OpType.MUSIC: MusicParams,
    OpType.CAPTION: CaptionParams,
    OpType.REFRAME: ReframeParams,
    OpType.TRANSITION: TransitionParams,
    OpType.AUDIO_MIX: AudioMixParams,
}

# Each kind of op has its own row on the timeline. Cuts and speed live on the video track, "v1".
TRACK_OF: dict[OpType, str] = {
    OpType.CUT: "v1",
    OpType.SPEED: "v1",
    OpType.ZOOM: "zoom",
    OpType.REFRAME: "framing",
    OpType.EFFECT: "effects",
    OpType.TRANSITION: "effects",
    OpType.CAPTION: "captions",
    OpType.SFX: "sounds",
    OpType.MUSIC: "music",
    OpType.AUDIO_MIX: "voice",
}


class Asset(Model):
    """What the compiler needs to know about a sound, a music track or a picture."""

    id: AssetId
    kind: Literal["sound", "music", "picture"]
    name: str
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    samples: int = Field(default=0, ge=0)  # at 48 kHz
    transient: int = Field(default=0, ge=0)  # sample where it hits
    level_db: float = 0
    bars: list[int] = []  # samples
    width: int = 0
    height: int = 0


class CaptionStyle(Model):
    preset: Preset = "clean"
    size: float = Field(default=1, ge=0.5, le=2)
    colour: Colour = "#ffffff"
    accent: Colour = "#ffd43b"
    uppercase: bool = False
    hide_rude: bool = False
    burn_in: bool = True


class Levels(Model):
    """One slider per kind of edit: 0 is off, 1 is as planned."""

    zoom: float = Field(default=1, ge=0, le=2)
    effects: float = Field(default=1, ge=0, le=2)
    captions: float = Field(default=1, ge=0, le=1)
    sounds: float = Field(default=1, ge=0, le=2)
    music: float = Field(default=1, ge=0, le=2)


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


class Opening(Model):
    """Footage that is moved to the very start of the finished video."""

    start_tick: Annotated[int, Field(strict=True, ge=0)]
    end_tick: Annotated[int, Field(strict=True, gt=0)]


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
    assets: list[Asset] = []
    caption_style: CaptionStyle = CaptionStyle()
    levels: Levels = Levels()
    aspect: Aspect = "source"  # shape of the finished picture
    opening: Opening | None = None

    def dump(self) -> dict[str, Any]:
        return self.model_dump(mode="json", by_alias=True)
