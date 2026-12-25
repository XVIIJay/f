"""Follows a point in the preview copy, for zooms, arrows and circles that stay on something."""

from pathlib import Path
from typing import Any

import cv2
import numpy as np

from ..media.ffmpeg import MediaError

WINDOW = 41
STEP = 0.2  # seconds between stored positions
MOST_SECONDS = 20


def follow(proxy: Path, fps: float, frame: int, x: float, y: float, frames: int) -> dict[str, Any]:
    """Positions as [frames after the start, x, y], until the end or until the point is lost."""
    video = cv2.VideoCapture(str(proxy), cv2.CAP_FFMPEG)
    try:
        # Seeking to a time before the frame and reading on is exact for any GOP layout.
        video.set(cv2.CAP_PROP_POS_FRAMES, frame)
        ok, picture = video.read()
        if not ok:
            raise MediaError("the preview copy has no such frame")
        height, width = picture.shape[:2]
        before = cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY)
        at = np.array([x * width, y * height], np.float32)
        around = np.zeros_like(before)
        reach = height // 14
        cx, cy = int(at[0]), int(at[1])
        around[max(0, cy - reach) : cy + reach, max(0, cx - reach) : cx + reach] = 255
        points = cv2.goodFeaturesToTrack(before, 40, 0.01, 5, mask=around)
        if points is None:
            raise MediaError("there is nothing to follow here; choose a spot with more detail")
        path: list[tuple[int, float, float]] = [(0, x, y)]
        step = max(1, round(STEP * fps))
        settings: dict[str, Any] = {
            "winSize": (WINDOW, WINDOW), "maxLevel": 4,
            "criteria": (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 20, 0.03),
        }  # fmt: skip
        first, lost = len(points), False
        for k in range(1, min(frames, round(MOST_SECONDS * fps)) + 1):
            ok, picture = video.read()
            if not ok:
                break
            now = cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY)
            moved, good, _ = cv2.calcOpticalFlowPyrLK(before, now, points, None, **settings)
            back, good2, _ = cv2.calcOpticalFlowPyrLK(now, before, moved, None, **settings)
            same = np.abs(back - points).reshape(-1, 2).max(axis=1) < 1.5
            keep = (good.ravel() == 1) & (good2.ravel() == 1) & same
            if keep.sum() < max(4, first // 5):
                lost = True
                break
            at = at + np.median((moved - points).reshape(-1, 2)[keep], axis=0)
            points, before = moved[keep], now
            if not (0 <= at[0] < width and 0 <= at[1] < height):
                lost = True
                break
            if k % step == 0:
                path.append((k, round(float(at[0] / width), 4), round(float(at[1] / height), 4)))
        return {"path": path, "lost": lost}
    finally:
        video.release()
