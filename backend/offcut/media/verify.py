"""Checks a finished render by reading the file back, independently of how it was made."""

import json
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np

from ..compiler import RenderPlan
from .ffmpeg import FFmpegError, Progress, input_args, run_ffmpeg, run_ffprobe
from .render import TARGET_LUFS, measure_loudness


def verify_render(
    path: Path, plan: RenderPlan, has_audio: bool, on_progress: Progress | None = None
) -> dict[str, Any]:
    """Return every check. `ok` is False if any check at level 'error' failed."""
    checks: list[dict[str, Any]] = []

    def check(name: str, passed: bool, detail: str, level: str = "error") -> None:
        checks.append({"name": name, "passed": bool(passed), "level": level, "detail": detail})

    frame = plan.rate_den / plan.rate_num
    expected = plan.total_frames * frame
    info = json.loads(run_ffprobe(path, "-show_streams", "-show_format", "-of", "json"))
    video = next(s for s in info["streams"] if s["codec_type"] == "video")
    audio = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)

    out = run_ffprobe(
        path, "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0"
    )
    pts = np.sort(np.array([float(x.strip(",")) for x in out.split()]))
    check("frame count", len(pts) == plan.total_frames, f"{len(pts)} of {plan.total_frames} frames")
    worst = float(np.abs(pts - pts[0] - np.arange(len(pts)) * frame).max())
    check("frame timing", worst < frame / 2, f"largest deviation {worst * 1000:.2f} ms")
    check(
        "picture size",
        (video["width"], video["height"]) == (plan.width, plan.height),
        f"{video['width']}x{video['height']}",
    )

    if has_audio:
        check("audio present", audio is not None, "audio stream found" if audio else "missing")
    if audio is not None:
        start = abs(float(audio["start_time"]) - float(video["start_time"]))
        length = abs(float(audio["duration"]) - expected)
        check("audio start", start <= frame, f"{start * 1000:.1f} ms from video start")
        check("audio length", length <= frame + 0.001, f"{length * 1000:.1f} ms from plan")

    # Both read the whole file and neither uses every core, so they run side by side.
    with ThreadPoolExecutor(1) as pool:
        loudness = pool.submit(measure_loudness, input_args(path), "", True) if audio else None
        black = _decode_all(path, check, on_progress)
    # Black can be intentional in the source, so it is reported rather than failed.
    check("black frames", not black, f"{len(black)} black passages", level="warning")

    if loudness is not None:
        lufs, peak = loudness.result()
        check("loudness", abs(lufs - TARGET_LUFS) <= 1, f"{lufs:.1f} LUFS", level="warning")
        check("true peak", peak <= -1.0, f"{peak:.1f} dBTP", level="warning")

    return {
        "ok": all(c["passed"] for c in checks if c["level"] == "error"),
        "expectedSeconds": expected,
        "checks": checks,
    }


def _decode_all(
    path: Path, check: Callable[..., None], on_progress: Progress | None
) -> list[tuple[str, str]]:
    """Decode every frame, failing on any error. Returns the black passages."""
    try:
        log = run_ffmpeg(
            [
                *input_args(path, "-xerror", "-err_detect", "explode"),
                *(
                    "-map",
                    "0:v:0",
                    "-vf",
                    "scale=320:-2:flags=fast_bilinear,blackdetect=d=0.1:pix_th=0.05",
                ),
                *("-f", "null", "-"),
            ],
            on_progress,
            loglevel="info",
        )
        check("decodes cleanly", True, "every frame decoded")
        return re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", log)
    except FFmpegError as exc:
        check("decodes cleanly", False, str(exc)[-300:])
        return []
