"""Inspect a source and define its constant frame grid.

Frame n of the grid sits at n / frame_rate seconds after the container's start. Every later stage
(proxy, analysis, EDL, render) uses this grid, so a variable-frame-rate file behaves as constant.
"""

import json
from fractions import Fraction
from pathlib import Path
from typing import Any

import numpy as np
from pydantic import BaseModel

from ..timebase import STANDARD_RATES, snap_rate
from .ffmpeg import UPLOAD_FORMATS, MediaError, run_ffprobe

HDR_TRANSFERS = {"smpte2084": "PQ", "arib-std-b67": "HLG"}


class AudioTrack(BaseModel):
    index: int  # position among audio streams
    codec: str
    channels: int
    sample_rate: int
    title: str = ""


class Probe(BaseModel):
    container: str
    video_stream: int  # absolute stream index
    codec: str
    pix_fmt: str
    width: int  # as displayed: rotation applied, square pixels, even
    height: int
    rotation: int
    rate_num: int
    rate_den: int
    duration_frames: int
    variable_frame_rate: bool
    phase_seconds: float  # constant offset of real frames from the grid, under half a frame
    color_space: str
    color_primaries: str
    color_transfer: str
    full_range: bool
    hdr: str | None
    audio_tracks: list[AudioTrack]

    @property
    def rate(self) -> Fraction:
        return Fraction(self.rate_num, self.rate_den)

    @property
    def duration_seconds(self) -> float:
        return float(self.duration_frames / self.rate)


def probe(path: Path) -> tuple[Probe, dict[str, np.ndarray]]:
    """Return the probe and the timestamp map from grid frames back to original timestamps."""
    raw = run_ffprobe(path, "-show_format", "-show_streams", "-of", "json", formats=UPLOAD_FORMATS)
    info = json.loads(raw)
    streams: list[dict[str, Any]] = info.get("streams", [])
    videos = [
        s
        for s in streams
        if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")
    ]
    if not videos:
        raise MediaError("this file has no video stream")
    v = max(videos, key=lambda s: (s.get("disposition", {}).get("default", 0), -s["index"]))
    if not v.get("width") or not v.get("height"):
        raise MediaError("the video stream is damaged or uses an unsupported codec")

    container_start = Fraction(info["format"].get("start_time", "0"))
    time_base = Fraction(v["time_base"])
    pts = _frame_timestamps(path, v["index"])
    times = pts * float(time_base) - float(container_start)
    rate, vfr = _frame_rate(times)

    positions = times * float(rate)
    phase = 0.0
    if not vfr:
        # Circular mean, so offsets just under and just over a frame do not cancel to half a frame.
        phase = float(np.angle(np.mean(np.exp(2j * np.pi * positions))) / (2 * np.pi))
    grid = np.floor(positions - phase + 0.5).astype(np.int64)
    duration_frames = int(grid[-1]) + 1
    if duration_frames < 1:
        raise MediaError("the video stream has no displayable frames")

    # Same rule as FFmpeg's fps filter: a grid frame shows the last source frame at or before it.
    shown = np.clip(np.searchsorted(grid, np.arange(duration_frames), side="right") - 1, 0, None)
    timestamp_map = {
        "source_pts": pts,
        "frame_to_source": shown.astype(np.int32),
        "time_base": np.array([time_base.numerator, time_base.denominator], dtype=np.int64),
        "container_start_us": np.array([round(container_start * 1_000_000)], dtype=np.int64),
    }

    rotation = _rotation(v)
    width, height = _display_size(v, rotation)
    transfer = v.get("color_transfer", "unknown")
    return (
        Probe(
            container=info["format"]["format_name"],
            video_stream=v["index"],
            codec=v.get("codec_name", "unknown"),
            pix_fmt=v.get("pix_fmt", "unknown"),
            width=width,
            height=height,
            rotation=rotation,
            rate_num=rate.numerator,
            rate_den=rate.denominator,
            duration_frames=duration_frames,
            variable_frame_rate=vfr,
            phase_seconds=phase / float(rate),
            color_space=v.get("color_space", "unknown"),
            color_primaries=v.get("color_primaries", "unknown"),
            color_transfer=transfer,
            full_range=v.get("color_range") == "pc" or v.get("pix_fmt", "").startswith("yuvj"),
            hdr=HDR_TRANSFERS.get(transfer),
            audio_tracks=[
                AudioTrack(
                    index=i,
                    codec=a.get("codec_name", "unknown"),
                    channels=int(a.get("channels", 0)),
                    sample_rate=int(a.get("sample_rate", 0)),
                    title=a.get("tags", {}).get("title", ""),
                )
                for i, a in enumerate(s for s in streams if s.get("codec_type") == "audio")
            ],
        ),
        timestamp_map,
    )


def _frame_timestamps(path: Path, stream: int) -> np.ndarray:
    out = run_ffprobe(
        path, "-select_streams", str(stream), "-show_entries", "packet=pts,flags", "-of", "csv=p=0"
    )
    pts = []
    for line in out.splitlines():
        value, _, flags = line.partition(",")
        if "D" not in flags and value.lstrip("-").isdigit():  # D: hidden by an edit list
            pts.append(int(value))
    if not pts:
        raise MediaError("the video stream has no readable frames")
    return np.unique(np.array(pts, dtype=np.int64))


def _frame_rate(times: np.ndarray) -> tuple[Fraction, bool]:
    if len(times) < 2:
        return Fraction(30), False
    deltas = np.diff(times)
    median = float(np.median(deltas))
    vfr = bool(np.mean(np.abs(deltas - median) > 0.1 * median) > 0.005)
    if vfr:
        # Mean spacing without stalls: the median misjudges alternating long and short gaps.
        flowing = float(np.mean(deltas[deltas <= 1.9 * median]))
        # 29.97 and 30 cannot be told apart in uneven footage, so use whole rates.
        whole = [r for r in STANDARD_RATES if r.denominator == 1]
        rate = min(whole, key=lambda r: abs(float(r) - 1 / flowing))
    else:
        # Averaging the regular intervals removes container timestamp rounding (Matroska uses ms).
        regular = deltas[np.abs(deltas - median) <= 0.1 * median]
        rate = snap_rate(1 / Fraction(float(np.mean(regular))))
    if rate > 60:  # output is capped at 60 fps
        rate = Fraction(60000, 1001) if rate.denominator == 1001 else Fraction(60)
    return rate, vfr


def _rotation(stream: dict[str, Any]) -> int:
    for side in stream.get("side_data_list", []):
        if "rotation" in side:
            return round(float(side["rotation"])) % 360
    return 0


def _display_size(stream: dict[str, Any], rotation: int) -> tuple[int, int]:
    width, height = Fraction(stream["width"]), Fraction(stream["height"])
    num, _, den = stream.get("sample_aspect_ratio", "1:1").partition(":")
    if num.isdigit() and den.isdigit() and int(num) and int(den):
        width *= Fraction(int(num), int(den))
    if rotation in (90, 270):
        width, height = height, width
    return max(2, round(width / 2) * 2), max(2, round(height / 2) * 2)
