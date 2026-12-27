"""Small values passed between the API, workflows and activities. No heavy imports."""

import os
from dataclasses import dataclass
from typing import Any

# Tests set the prefix, so they never share queues with a running development worker.
_PREFIX = os.environ.get("OFFCUT_QUEUE_PREFIX", "offcut")
GENERAL_QUEUE = f"{_PREFIX}-general"
SPEECH_QUEUE = f"{_PREFIX}-speech"  # give this one the GPU
RENDER_QUEUE = f"{_PREFIX}-render"


@dataclass
class JobRef:
    workspace_id: str
    job_id: str
    source_id: str


@dataclass
class EditRequest:
    pacing: str = "natural"
    base_edl_id: str | None = None  # version to build on; its locked ops are kept
    render: bool = False  # also render the finished video


@dataclass
class PlanRequest:
    request: str
    target: dict[str, Any]  # brain.scope.Target
    count: int = 1
    studio: bool = False
    parent_id: str | None = None  # the plan this one changes
    parent_direction: int = 0
    avoid: bool = False
    answer: str = ""
    mode: str = "all"  # brain.forms.Mode


@dataclass
class NewAsset:
    """A user's file, waiting in storage to be checked and added to the library."""

    workspace_id: str
    id: str
    incoming: str
    kind: str
    name: str
    category: str
    licence: str
    author: str
    source: str
    attribution: str


@dataclass
class TrackRequest:
    workspace_id: str
    source_id: str
    frame: int
    x: float
    y: float
    frames: int


@dataclass
class ReframeRequest:
    aspect: str  # edl.Aspect
    layout: str | None = None  # edl.Framing; None chooses for each shot
    base_edl_id: str | None = None


@dataclass
class ShortRequest:
    candidate_id: str
    variant: int = 0
    aspect: str = "9:16"


@dataclass
class RenderRequest:
    codec: str = "h264"  # media.render.Codec
    aspects: list[str] | None = None  # None: the shape of the edit


@dataclass
class RenderTask:
    edl_id: str
    render_id: str
    chunks: int
    # Fixed when the render starts, so a settings change cannot mix encodes within one file.
    preset: str
    crf: int
    codec: str = "h264"
    aspect: str = "source"
