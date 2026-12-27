"""Counts flashes in finished video, following the WCAG 2.3.1 definition for photosensitive viewers.

A flash is a pair of opposing changes of at least 10 % of full brightness, where the darker side is
below 80 %, over at least a quarter of the picture. More than three in any second is dangerous.
"""

from collections.abc import Iterable

import numpy as np

SWING = 0.1
DARK = 0.8
AREA = 0.25
RED_SWING = 0.2
SPREAD = 3  # frames in which the parts of the picture may change one after the other


class _Swings:
    """Finds the frames at which large parts of the picture change direction."""

    def __init__(self, swing: float, dark: float):
        self.swing, self.dark = swing, dark
        self.recent: list[np.ndarray] = []
        self.last = 0  # +1 up, -1 down
        self.at: list[int] = []
        self.edge: np.ndarray | None = None
        self.way = np.zeros(0)

    def add(self, frame: int, now: np.ndarray) -> None:
        if self.edge is None:
            self.edge, self.way = now.copy(), np.zeros(now.shape, np.int8)
            return
        change = now - self.edge
        dim = np.minimum(now, self.edge) < self.dark
        up = (change >= self.swing) & (self.way <= 0) & dim
        down = (change <= -self.swing) & (self.way >= 0) & dim
        # The edge follows the brightest or darkest point since the last turn.
        follow = up | down | ((self.way > 0) & (change > 0)) | ((self.way < 0) & (change < 0))
        self.edge[follow] = now[follow]
        self.way[up], self.way[down] = 1, -1
        self.recent = [*self.recent[-SPREAD + 1 :], up.astype(np.int8) - down.astype(np.int8)]
        for sign in (1, -1):
            if sign != self.last and np.any([r == sign for r in self.recent], axis=0).mean() > AREA:
                self.last = sign
                self.at.append(frame)
                self.recent = []
                return


def worst_second(turns: list[int], fps: float) -> tuple[int, float]:
    """Most flashes within one second, and when that second starts."""
    most, when = 0, 0.0
    first = 0
    for i, frame in enumerate(turns):
        while frame - turns[first] >= fps:
            first += 1
        flashes = (i - first + 1) // 2
        if flashes > most:
            most, when = flashes, turns[first] / fps
    return most, when


def measure(frames: Iterable[np.ndarray], fps: float) -> dict[str, tuple[int, float]]:
    """`frames` are small RGB pictures, 8 bits. Returns the worst second for light and for red."""
    light, red = _Swings(SWING, DARK), _Swings(RED_SWING, 2.0)
    for n, frame in enumerate(frames):
        rgb = (frame.astype(np.float32) / 255) ** 2.2
        light.add(n, rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32))
        total = rgb.sum(axis=-1)
        strong = rgb[..., 0] / np.maximum(total, 1e-3) >= 0.8
        red.add(n, np.where(strong, np.maximum(rgb[..., 0] - rgb[..., 1] - rgb[..., 2], 0), 0))
    return {"light": worst_second(light.at, fps), "red": worst_second(red.at, fps)}
