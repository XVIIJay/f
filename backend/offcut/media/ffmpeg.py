"""Running FFmpeg on untrusted uploads.

Inputs are limited to local files and real container formats, so an uploaded playlist cannot make
a worker open other files or network addresses.
"""

import os
import subprocess
import tempfile
from collections.abc import Callable, Sequence
from pathlib import Path

FORMATS = "mov,matroska,avi,mpegts,flv,mxf,flac,wav,concat"
UPLOAD_FORMATS = "mov,matroska,avi,mpegts,flv,mxf"
Progress = Callable[[float], None]


class MediaError(Exception):
    """The file itself is the problem, so retrying cannot help."""


class FFmpegError(Exception):
    pass


def input_args(path: Path, *before: str) -> list[str]:
    return [*before, "-protocol_whitelist", "file", "-format_whitelist", FORMATS, "-i", str(path)]


def run_ffmpeg(
    args: Sequence[str],
    on_progress: Progress | None = None,
    loglevel: str = "error",
    background: bool = False,
    frame_rate: float | None = None,
) -> str:
    """Run to completion and return stderr. on_progress gets output seconds, about twice a second.

    `background` lowers the CPU priority, for work that nobody is waiting on.
    `frame_rate` measures progress by encoded frames, for commands with several outputs, where
    FFmpeg reports no time until every output has started.
    If on_progress raises (for example on cancellation) FFmpeg is killed and the error propagates.
    """
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-loglevel", loglevel]
    if background:
        cmd = ["nice", "-n", "15", *cmd]
    cmd += ["-progress", "pipe:1", "-stats_period", "0.5", *args]
    with tempfile.TemporaryFile("w+", errors="replace") as err:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err, text=True)
        try:
            assert proc.stdout is not None
            for line in proc.stdout:
                key, _, value = line.strip().partition("=")
                if on_progress and frame_rate and key == "frame":
                    on_progress(int(value) / frame_rate)
                elif on_progress and not frame_rate and key == "out_time_us":
                    on_progress(int(value) / 1e6 if value.lstrip("-").isdigit() else 0.0)
            code = proc.wait()
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
        err.seek(0)
        stderr = err.read()
    if code != 0:
        raise FFmpegError(f"ffmpeg exited with {code}: {stderr[-2000:].strip()}")
    return stderr


def run_ffprobe(path: Path, *args: str, formats: str = FORMATS) -> str:
    cmd = ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", formats]
    done = subprocess.run(
        [*cmd, *args, str(path)], capture_output=True, text=True, errors="replace"
    )
    if done.returncode != 0:
        raise MediaError(done.stderr[-1000:].strip() or "ffprobe could not read this file")
    return done.stdout


def cpu_count() -> int:
    return len(os.sched_getaffinity(0))
