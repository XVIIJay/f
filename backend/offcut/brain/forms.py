"""What every form shares, and the words used for kinds and amounts of edits."""

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from annotated_types import MaxLen
from pydantic import Field, model_validator

from ..edl import Aspect, Framing, Model, OpType, Preset
from .cutter import Choice, Pace, Weights
from .llm import BadAnswer, Budget, Effort, LanguageModel, ModelError, Prompt, Tool
from .moments import Kind

log = logging.getLogger("offcut.brain")

ATTEMPTS = 3

PolishKind = Literal["zooms", "captions", "sounds", "music", "effects"]
Mode = Literal["all", "cut", "zooms", "captions", "sounds", "music", "effects", "reframe"]
# keep: leave it as it is. none: remove all of it. less: about half of what is there now.
Amount = Literal["keep", "none", "less", "light", "medium", "strong"]
AMOUNT_KINDS: tuple[PolishKind, ...] = ("zooms", "captions", "sounds", "music", "effects")
KIND_TYPES: dict[str, frozenset[OpType]] = {
    "cut": frozenset({OpType.CUT, OpType.SPEED}),
    "zooms": frozenset({OpType.ZOOM}),
    "captions": frozenset({OpType.CAPTION}),
    "sounds": frozenset({OpType.SFX}),
    "music": frozenset({OpType.MUSIC}),
    "effects": frozenset({OpType.EFFECT, OpType.TRANSITION}),
    "reframe": frozenset({OpType.REFRAME}),
}


class Form(Model):
    @model_validator(mode="before")
    @classmethod
    def _trim(cls, data: Any) -> Any:
        """Text here is only shown, so a word too many is cut off instead of costing an attempt."""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        for name, info in cls.model_fields.items():
            limit = next((m.max_length for m in info.metadata if isinstance(m, MaxLen)), None)
            for key in (name, info.alias):
                if limit and isinstance(text := data.get(key or name), str) and len(text) > limit:
                    data[key or name] = text[: limit - 1].rstrip() + "…"
        return data


Unit = Field(ge=0, le=1)


class Label(Form):
    n: int = Field(description="Number of the moment")
    kind: Kind
    story: float = Field(ge=0, le=1, description="How much the video needs it")
    humor: float = Unit
    emotion: float = Unit
    needs: list[int] = Field(description="Earlier moments without which it makes no sense")
    subject: str = Field(max_length=60, description="What it is about, 1 to 4 words")


class Labels(Form):
    moments: list[Label]


class Beat(Form):
    title: str = Field(min_length=1, max_length=80)
    first: int = Field(description="Number of the first moment")
    last: int = Field(description="Number of the last moment")


class Part(Form):
    """Seconds in the recording."""

    start: float = Field(ge=0)
    end: float = Field(gt=0)


class Direction(Form):
    name: str = Field(min_length=1, max_length=40, description="2 to 4 words")
    summary: str = Field(min_length=1, max_length=300, description="One or two plain sentences")
    pace: Pace
    target_seconds: float | None = Field(description="Finished length, or null if none was asked")
    keep: list[int] = Field(description="The few moments that must stay; most belong in no list")
    remove: list[int] = Field(description="Moments that must go; never one that is in keep")
    open_on: int | None = Field(description="Moment to open on, or null to keep the start")
    weights: Weights
    beats: list[Beat] = Field(max_length=8)
    speed_up: list[int] = Field(description="Moments shown four times as fast; usually none")
    slow_down: list[int] = Field(description="Moments shown at half speed; usually none")
    part: Part | None = Field(
        description="Only if the request is about one part of the video, such as the intro"
    )
    cut: bool = Field(description="false leaves every cut and the length exactly as they are")
    zooms: Amount
    captions: Amount
    sounds: Amount = Field(description="Sound effects")
    music: Amount
    effects: Amount = Field(description="Visual effects and transitions")
    aspect: Aspect | None = Field(
        default=None,
        description="Shape of the finished picture. null keeps it; 9:16 for Shorts, Reels and "
        "TikTok; source is the shape of the recording",
    )
    layout: Framing | None = Field(
        default=None, description="Only if the request names a layout for the new shape"
    )
    mood: str = Field(max_length=120, description="Mood of music and sounds, in a few words")
    caption_style: Preset | None = Field(
        description="word: one word at a time, for fast videos. impact: heavy capitals. neon: "
        "glowing. null keeps the usual one"
    )
    caption_language: str | None = Field(
        max_length=40, description="Only if a translation was asked for"
    )
    assumptions: list[str] = Field(max_length=6)


class Draft(Form):
    audience: str = Field(max_length=120)
    platform: str = Field(max_length=60)
    tone: str = Field(max_length=120)
    question: str | None = Field(
        max_length=200, description="Null unless the answer would change the edit a lot"
    )
    not_possible: list[str] = Field(
        max_length=5, description="Parts of the request that are not available"
    )
    directions: list[Direction]


@dataclass
class Ask:
    """One request from the person editing."""

    request: str
    count: Literal[1, 3] = 1
    scope: list[tuple[float, float]] | None = None  # seconds; None means the whole video
    history: list[str] = field(default_factory=list)  # earlier requests this one builds on
    previous: Direction | None = None
    mode: Mode = "all"  # which kind of edit may change
    now: dict[str, int] = field(default_factory=dict)  # edits of each kind in the open version
    finished: Callable[[float], float | None] | None = None  # recording time to finished time
    avoid: bool = False  # the previous plan was not liked: give a different one
    answer: str = ""


@dataclass
class Planned:
    draft: Draft
    planner: str
    note: str | None = None  # why simple rules were used
    attempts: int = 1


def choice_of(d: Direction) -> Choice:
    return Choice(
        pace=d.pace,
        target_seconds=d.target_seconds,
        must_keep=frozenset({*d.keep, *d.speed_up, *d.slow_down} - set(d.remove)),
        must_remove=frozenset(d.remove),
        weights=d.weights,
        open_on=d.open_on,
    )


def with_retries[F: Model](
    model: LanguageModel,
    prompt: Prompt,
    schema: type[F],
    check: Callable[[F], list[str]],
    budget: Budget,
    *,
    effort: Effort,
    tools: Sequence[Tool] = (),
) -> tuple[F, int]:
    for attempt in range(1, ATTEMPTS + 1):
        try:
            value = model.ask(prompt, schema, budget, effort, tools)
            problems = check(value)
            if not problems:
                return value, attempt
            raise BadAnswer(value.model_dump_json(by_alias=True), problems)
        except BadAnswer as bad:
            log.info("%s, attempt %d refused: %s", model.name, attempt, "; ".join(bad.problems))
            prompt.failed.append(bad)
    raise ModelError(f"the planning model gave {ATTEMPTS} answers that could not be used")
