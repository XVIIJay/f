"""Checks a finished render by reading the file back, independently of how it was made."""

import json
import re
import subprocess
import tempfile
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import IO, Any

import numpy as np

from ..compiler import MAX_FLASHES, RenderPlan
from . import flashes
from .ffmpeg import Progress, input_args, run_ffprobe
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
        black = _decode_all(path, 1 / frame, check, on_progress)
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
    path: Path, fps: float, check: Callable[..., None], on_progress: Progress | None
) -> list[tuple[str, str]]:
    """Decode every frame, failing on any error, and count flashes. Returns the black passages."""
    small = "scale=320:-2:flags=fast_bilinear,blackdetect=d=0.1:pix_th=0.05,scale=32:18:flags=area"
    cmd = ["ffmpeg", "-v", "info", "-nostats", "-nostdin", "-xerror", "-err_detect", "explode"]
    cmd += [*input_args(path), "-map", "0:v:0", "-vf", small, "-pix_fmt", "rgb24"]
    size = 32 * 18 * 3

    def frames(reader: IO[bytes]) -> Iterator[np.ndarray]:
        n = 0
        while len(data := reader.read(size)) == size:
            yield np.frombuffer(data, np.uint8).reshape(18, 32, 3)
            n += 1
            if on_progress and n % 200 == 0:
                on_progress(n / fps)

    with tempfile.TemporaryFile() as log:
        with subprocess.Popen(
            [*cmd, "-f", "rawvideo", "-"], stdout=subprocess.PIPE, stderr=log, bufsize=size * 64
        ) as process:
            assert process.stdout
            found = flashes.measure(frames(process.stdout), fps)
        log.seek(0)
        text = log.read().decode(errors="replace")
    failed = process.returncode != 0
    check("decodes cleanly", not failed, text.strip()[-300:] if failed else "every frame decoded")
    for name, (most, when) in found.items():
        label = "flashing" if name == "light" else "red flashing"
        detail = f"at most {most} flashes in one second"
        if most > MAX_FLASHES:
            detail += f", at {int(when) // 60}:{int(when) % 60:02d}; this can cause seizures"
        check(label, most <= MAX_FLASHES, detail, level="warning")
    return re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", text)
