"""Small values passed between the API, workflows and activities. No heavy imports."""

import os
from dataclasses import dataclass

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
class RenderTask:
    edl_id: str
    render_id: str
    chunks: int
    # Fixed when the render starts, so a settings change cannot mix encodes within one file.
    preset: str
    crf: int
