"""What every output frame looks like: camera position and effect strengths, as plain numbers.

`web/src/player/look.ts` holds the same formulas for the preview. fixtures/polish-cases.json tests
both, so change them together.
"""

import itertools
import math
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from ..compiler import Layer

EASES = {
    "smooth": (0.4, 0.0, 0.2, 1.0),
    "snappy": (0.1, 0.9, 0.2, 1.0),
    "linear": (0.0, 0.0, 1.0, 1.0),
}
# Seconds a move takes to arrive and to return.
MOVE_IN = {"punch": 0.13, "snap": 0.067, "hold": 0.35, "follow": 0.4, "whip": 0.2}
MOVE_OUT = {"punch": 0.25, "snap": 0.0, "hold": 0.5, "follow": 0.4, "whip": 0.3}
LINES = 64  # speed lines around the centre


@dataclass(frozen=True)
class Drawing:
    """A pointer, picture or inset over the frame."""

    kind: str
    x: float
    y: float
    size: float
    opacity: float
    params: dict[str, Any]


@dataclass(frozen=True)
class Look:
    zoom: float = 1.0
    x: float = 0.5  # centre of the visible part
    y: float = 0.5
    turn: float = 0.0  # degrees
    smear: float = 0.0  # horizontal motion blur, share of the width
    split: float = 0.0  # distance between red and blue, share of the width
    blur: float = 0.0
    glow: float = 0.0
    colour: float = 1.0  # saturation
    vignette: float = 0.0
    grain: float = 0.0
    lines: float = 0.0
    seed: int = 0
    flash: float = 0.0
    dim: float = 0.0
    reveal: tuple[str, float, str] | None = None  # shape, share of the picture shown, colour
    drawings: tuple[Drawing, ...] = field(default=())

    @property
    def moves(self) -> bool:
        return self.zoom != 1 or self.x != 0.5 or self.y != 0.5 or self.turn != 0


PLAIN = Look()


def ease(name: str, t: float) -> float:
    """Progress 0..1 to eased progress. A spring passes 1 a little before it settles."""
    if t <= 0:
        return 0.0
    if t >= 1:
        return 1.0
    if name == "spring":
        return 1 - math.exp(-6 * t) * math.cos(9 * t) * (1 - t)
    x1, y1, x2, y2 = EASES[name]
    lo, hi = 0.0, 1.0
    for _ in range(30):
        mid = (lo + hi) / 2
        if 3 * (1 - mid) ** 2 * mid * x1 + 3 * (1 - mid) * mid**2 * x2 + mid**3 < t:
            lo = mid
        else:
            hi = mid
    s = (lo + hi) / 2
    return 3 * (1 - s) ** 2 * s * y1 + 3 * (1 - s) * s**2 * y2 + s**3


def move_frames(seconds: float, fps: float, length: int) -> int:
    return min(math.floor(seconds * fps + 0.5), length // 2)


def follow(path: Sequence[Sequence[float]], k: int, x: float, y: float) -> tuple[float, float]:
    """The point at frame k of a path, or the fixed point if there is no path."""
    if not path:
        return x, y
    if k <= path[0][0]:
        return path[0][1], path[0][2]
    for a, b in itertools.pairwise(path):
        if k < b[0]:
            t = (k - a[0]) / (b[0] - a[0])
            return a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t
    return path[-1][1], path[-1][2]


def _camera(layer: Layer, k: int, fps: float) -> dict[str, float]:
    p, length = layer.params, layer.end - layer.start
    move, scale = p["move"], p["scale"]
    smear = 0.0
    if move in ("push", "pull"):
        amount = ease(p["ease"], k / max(1, length - 1))
        if move == "pull":
            amount = 1 - amount
    else:
        enter = max(1, move_frames(MOVE_IN[move], fps, length))
        leave = move_frames(MOVE_OUT[move], fps, length)
        amount = 1.0
        if k < enter:
            amount = ease(p["ease"], k / enter)
            if move == "whip":
                smear = 0.5 * (k / enter) * (1 - k / enter)
        elif k >= length - leave:
            amount = 1 - ease("smooth", (k - (length - leave) + 1) / leave)
    zoom = 1 + (scale - 1) * amount
    # The visible part glides from the whole frame to its place, always inside the picture.
    x, y = follow(p["path"], k, p["x"], p["y"])
    half = 0.5 / scale
    x, y = min(max(x, half), 1 - half), min(max(y, half), 1 - half)
    share = min(1.0, (1 - 1 / zoom) / (1 - 1 / scale))
    return {
        "zoom": zoom,
        "x": 0.5 + (x - 0.5) * share,
        "y": 0.5 + (y - 0.5) * share,
        "smear": smear,
    }


def _random(seed: int) -> list[float]:
    """The same numbers in Python and in the browser."""
    values, state = [], (seed * 7919 + 17) % 2147483647
    for _ in range(LINES):
        state = state * 48271 % 2147483647
        values.append(state / 2147483647)
    return values


def look_at(layers: Sequence[Layer], frame: int, fps: float) -> Look:
    """Everything except captions, for one output frame."""
    here = [x for x in layers if x.start <= frame < x.end and x.type != "caption"]
    if not here:
        return PLAIN
    now: dict[str, Any] = {}
    drawings: list[Drawing] = []

    def most(name: str, value: float) -> None:
        now[name] = max(now.get(name, 0.0), value)

    shake_x = shake_y = 0.0
    for layer in here:
        p, k, length = layer.params, frame - layer.start, layer.end - layer.start
        if layer.type == "zoom":
            for name, value in _camera(layer, k, fps).items():
                if name == "smear":
                    most(name, value)
                else:
                    now[name] = value
            continue
        kind, s = p["kind"], p.get("strength", 1.0)
        fade = max(1, move_frames(0.15, fps, length))
        steady = min(1.0, (k + 1) / fade, (length - k) / fade)
        dying = 1 - k / length
        if layer.type == "transition":
            side = max(p["join"], length - p["join"], 1)
            near = max(0.0, 1 - abs(k + 0.5 - p["join"]) / side)
            most({"dipBlack": "dim", "dipWhite": "flash", "whip": "smear"}[kind],
                 near * (0.25 if kind == "whip" else 1))  # fmt: skip
        elif kind == "flash":
            most("flash", s * dying**2)
        elif kind == "shake":
            t, reach = k / fps, 0.02 * s * dying
            shake_x += reach * math.sin(46 * t)
            shake_y += reach * math.cos(57 * t + 1.3)
            now["turn"] = now.get("turn", 0.0) + 0.8 * s * dying * math.sin(38 * t + 0.7)
            now["cover"] = max(now.get("cover", 0.0), 3.2 * reach)
        elif kind == "rgbSplit":
            most("split", 0.012 * s * dying)
        elif kind == "speedLines":
            most("lines", s * steady)
            now["seed"] = k // 2
        elif kind == "colourPop":
            now["colour"] = now.get("colour", 1.0) + 0.6 * s * steady
        elif kind in ("glow", "blur", "vignette", "grain"):
            most(kind, s * steady)
        elif kind == "reveal":
            shown = ease("smooth", (k + 1) / length)
            now["reveal"] = (p["shape"], 1 - shown if p["closing"] else shown, p["colour"])
        elif kind in ("arrow", "circle"):
            x, y = follow(p["path"], k, p["x"], p["y"])
            size = p["size"] * ease("spring", (k + 1) / max(1, math.floor(0.3 * fps + 0.5)))
            drawings.append(Drawing(kind, x, y, size, min(1.0, (length - k) / fade), p))
        elif kind == "overlay":
            drawings.append(Drawing(kind, p["x"], p["y"], p["size"], p["opacity"] * steady, p))
        elif kind == "pip":
            drawings.append(Drawing(kind, p["x"], p["y"], p["size"], steady, p))
    cover = now.pop("cover", 0.0)
    look = Look(**now, drawings=tuple(drawings))
    if cover:
        # A shaken picture is a little larger, so its edges stay out of sight.
        look = replace(look, zoom=look.zoom * (1 + cover), x=look.x + shake_x, y=look.y + shake_y)
    return look


def line_pattern(seed: int) -> list[float]:
    return [1.0 if v > 0.55 else 0.0 for v in _random(seed)]
