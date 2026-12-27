"""The virtual camera: where a crop looks, as smooth as possible while the subject stays inside.

It minimises how far the subject leaves a calm zone in the middle of the crop, plus a price on
speed and a much higher price on acceleration. Inside the calm zone nothing pulls, so the camera
rests while somebody only moves a little.
"""

from collections.abc import Sequence

import numpy as np

NARROWEST = 0.316  # width of a 9:16 crop from a 16:9 picture
CALM = 0.2 * NARROWEST
EDGE = 0.36 * NARROWEST  # further than this from the middle, a face is cut off
SETTLE = 0.9  # seconds a movement takes
ROUNDS = 40


class _Smoother:
    """Solves (W + speed + acceleration) c = W t for one set of weights in linear time."""

    def __init__(self, weights: np.ndarray, speed: float, acceleration: float):
        n = len(weights)
        a, b, c = weights.astype(float).copy(), np.zeros(n), np.zeros(n)
        if n > 1:
            a[:-1] += speed
            a[1:] += speed
            b[:-1] -= speed
        if n > 2:
            a[:-2] += acceleration
            a[1:-1] += 4 * acceleration
            a[2:] += acceleration
            b[:-2] -= 2 * acceleration
            b[1:-1] -= 2 * acceleration
            c[:-2] += acceleration
        # LDL' of a matrix with two diagonals beside the main one.
        d, e, f = a.tolist(), b.tolist(), c.tolist()
        for i in range(n):
            if i >= 1:
                d[i] -= e[i - 1] ** 2 * d[i - 1]
                e[i] -= e[i - 1] * d[i - 1] * f[i - 1]
            if i >= 2:
                d[i] -= f[i - 2] ** 2 * d[i - 2]
            e[i] /= d[i]
            f[i] /= d[i]
        self.d, self.e, self.f = d, e, f

    def solve(self, right: np.ndarray) -> np.ndarray:
        x, n = right.tolist(), len(right)
        for i in range(1, n):
            x[i] -= self.e[i - 1] * x[i - 1] + (self.f[i - 2] * x[i - 2] if i > 1 else 0)
        for i in range(n - 1, -1, -1):
            x[i] /= self.d[i]
            if i + 1 < n:
                x[i] -= self.e[i] * x[i + 1]
            if i + 2 < n:
                x[i] -= self.f[i] * x[i + 2]
        return np.array(x)


def solve(
    subject: Sequence[float], known: Sequence[bool], interval: float, half: float = NARROWEST / 2
) -> np.ndarray:
    """Camera positions along one axis, for subject positions at even steps of time."""
    s, seen = np.asarray(subject, float), np.asarray(known, bool)
    if not seen.any():
        return np.full(len(s), 0.5)
    at = np.flatnonzero(seen)
    s = np.interp(np.arange(len(s)), at, s[at])
    calm, edge = CALM * half / (NARROWEST / 2), EDGE * half / (NARROWEST / 2)
    weights = np.where(seen, 1.0, 0.05)
    slow = SETTLE / interval
    camera = np.full(len(s), float(np.median(s[at])))
    for _ in range(4):
        smoother = _Smoother(weights, 0.02 * slow**2, 0.05 * slow**4)
        for _ in range(ROUNDS):
            goal = np.clip(camera, s - calm, s + calm)
            after = smoother.solve(weights * goal)
            done = float(np.abs(after - camera).max()) < 1e-4
            camera = after
            if done:
                break
        lost = seen & (np.abs(camera - s) > edge)
        if not lost.any():
            break
        # A quick subject is worth a quicker camera, but only around that time.
        reach = np.convolve(lost, np.ones(5))[2:-2] > 0
        weights = np.where(reach, weights * 6, weights)
    # The crop cannot leave the picture, so neither does the path it is drawn from.
    return np.asarray(np.clip(camera, half, 1 - half))


def thin(path: list[tuple[int, float, float]], most: int = 1900) -> list[tuple[int, float, float]]:
    """The same path from fewer points (Douglas-Peucker)."""
    points = np.array(path, float)
    tolerance = 0.0004
    while True:
        keep = np.zeros(len(points), bool)
        keep[[0, -1]] = True
        stack = [(0, len(points) - 1)]
        while stack:
            a, b = stack.pop()
            if b - a < 2:
                continue
            t = (points[a + 1 : b, 0] - points[a, 0]) / (points[b, 0] - points[a, 0])
            line = points[a, 1:] + t[:, None] * (points[b, 1:] - points[a, 1:])
            off = np.abs(points[a + 1 : b, 1:] - line).max(axis=1)
            i = int(np.argmax(off))
            if off[i] > tolerance:
                keep[a + 1 + i] = True
                stack += [(a, a + 1 + i), (a + 1 + i, b)]
        if keep.sum() <= most:
            return [path[i] for i in np.flatnonzero(keep)]
        tolerance *= 1.6
