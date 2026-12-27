"""How much the picture moves, from the proxy's keyframes (two per second)."""

import subprocess
from pathlib import Path

import numpy as np
from pydantic import BaseModel

from ..media.probe import Probe

ANALYSER_VERSION = "motion:1"
W, H = 64, 36
BLACK_LEVEL = 20.0  # mean brightness; video black is 16
SHOT_CHANGE = 45.0  # mean difference of grey levels
FULL_ACTION = 12.0  # difference per half second that counts as full action in calm footage


class PictureAnalysis(BaseModel):
    interval: float  # seconds between samples
    motion: list[float]  # 0..1
    shots: list[float]  # seconds
    black: list[tuple[float, float]]


def analyse(proxy: Path, info: Probe) -> PictureAnalysis:
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-skip_frame", "nokey", "-i", str(proxy)]
    cmd += ["-vf", f"scale={W}:{H},format=gray", "-fps_mode", "passthrough"]
    raw = subprocess.run([*cmd, "-f", "rawvideo", "-"], check=True, capture_output=True).stdout
    frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, H, W).astype(np.float32)
    interval = max(1, round(info.rate / 2)) / float(info.rate)  # the proxy's keyframe distance
    return measure(frames, interval)


def measure(frames: np.ndarray, interval: float) -> PictureAnalysis:
    if len(frames) < 2:
        return PictureAnalysis(interval=interval, motion=[0.0] * len(frames), shots=[], black=[])
    change = np.abs(np.diff(frames, axis=0)).mean(axis=(1, 2))
    shots = change > SHOT_CHANGE
    moving = np.where(shots, 0, change)  # a cut in the source is not action
    scale = max(float(np.percentile(moving, 95)), FULL_ACTION)
    motion = np.concatenate(([0.0], np.clip(moving / scale, 0, 1)))
    dark = np.concatenate(([False], frames.mean(axis=(1, 2)) < BLACK_LEVEL, [False]))
    edges = np.flatnonzero(np.diff(dark.astype(np.int8)))
    return PictureAnalysis(
        interval=interval,
        motion=[round(float(m), 2) for m in motion],
        shots=[round((int(i) + 1) * interval, 2) for i in np.flatnonzero(shots)],
        black=[
            (round(int(a) * interval, 2), round(int(b) * interval, 2))
            for a, b in zip(edges[::2], edges[1::2], strict=True)
        ],
    )
