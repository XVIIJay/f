"""What every output frame looks like: camera position and effect strengths, as plain numbers.

`web/src/player/look.ts` holds the same formulas for the preview. fixtures/polish-cases.json tests
both, so change them together.
"""

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from ..compiler import Layer, along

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


Rect = tuple[float, float, float, float]


@dataclass(frozen=True)
class Pane:
    """Part of the recording at a place in the finished picture: left, top, width, height."""

    to: Rect
    of: Rect
    soft: bool = False  # a dark, blurred backdrop
    edge: bool = False  # with a light border


@dataclass(frozen=True)
class Look:
    panes: tuple[Pane, ...] = ()  # none: the recording as it is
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


def _window(area: Rect, x: float, y: float, shape: float) -> Rect:
    """The largest window of a shape inside an area, as close to a point as it goes.

    `shape` is its width by its height, both as shares of the recording.
    """
    left, top, width, height = area
    w, h = min(width, height * shape), min(height, width / shape)
    x = min(max(x - w / 2, left), left + width - w)
    return x, min(max(y - h / 2, top), top + height - h), w, h


WHOLE = (0.0, 0.0, 1.0, 1.0)


def panes_at(p: Mapping[str, Any], k: int) -> tuple[Pane, ...]:
    """What is shown where. The pane that follows the subject comes first, a backdrop last."""
    shape, source, layout = p["shape"], p["source"], p["layout"]
    x, y = along(p["path"], k, p["x"], p["y"])

    def pane(to: Rect, area: Rect, x: float, y: float, **more: bool) -> Pane:
        return Pane(to, _window(area, x, y, to[2] * shape / (to[3] * source)), **more)

    if layout == "fill":
        w, h = min(1.0, source / shape), min(1.0, shape / source)
        whole = Pane(((1 - w) / 2, (1 - h) / 2, w, h), WHOLE)
        return whole, pane(WHOLE, WHOLE, 0.5, 0.5, soft=True)
    if layout == "crop":
        return (pane(WHOLE, WHOLE, x, y),)
    box = p["box"]
    bx, by = box[0] + box[2] / 2, box[1] + box[3] / 2
    if layout == "pip":
        w = 0.4
        h = w * shape / (box[2] * source / box[3])
        gap = 0.04 * min(1.0, 1 / shape)
        top, bottom = edges(1 / shape)
        left = gap if p["corner"].endswith("Left") else 1 - gap - w
        above = max(gap * shape, top - 0.02) if p["corner"].startswith("top") else bottom - h
        return pane(WHOLE, WHOLE, x, y), pane((left, above, w, h), box, bx, by, edge=True)
    share, main = p["share"], WHOLE
    if layout == "split":  # both are shown equally large
        w, h = box[2:]
        share, main = 0.5, (min(max(x - w / 2, 0), 1 - w), min(max(y - 0.4 * h, 0), 1 - h), w, h)
    return (
        pane((0.0, share, 1.0, 1 - share), main, x, main[1] + main[3] / 2 if main != WHOLE else y),
        pane((0.0, 0.0, 1.0, share), box, bx, by),
    )


def edges(tall: float) -> tuple[float, float]:
    """Where text may begin and end. Phone apps cover the ends of tall videos with their buttons."""
    return (0.13, 0.78) if tall > 1.5 else (0.08, 0.91)


def _camera(
    layer: Layer, k: int, fps: float, show: Callable[[float, float], tuple[float, float]]
) -> dict[str, float]:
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
    x, y = show(*along(p["path"], k, p["x"], p["y"]))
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

    panes: tuple[Pane, ...] = ()
    for layer in here:
        if layer.type == "reframe":
            panes = panes_at(layer.params, frame - layer.start)

    def show(x: float, y: float) -> tuple[float, float]:
        """Where a point of the recording is in the finished picture."""
        if not panes:
            return x, y
        to, of = panes[0].to, panes[0].of
        return to[0] + (x - of[0]) / of[2] * to[2], to[1] + (y - of[1]) / of[3] * to[3]

    shake_x = shake_y = 0.0
    for layer in here:
        if layer.type == "reframe":
            continue
        p, k, length = layer.params, frame - layer.start, layer.end - layer.start
        if layer.type == "zoom":
            for name, value in _camera(layer, k, fps, show).items():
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
            x, y = show(*along(p["path"], k, p["x"], p["y"]))
            larger = 1.0
            if panes:
                to = panes[0].to
                larger = to[3] / panes[0].of[3]
                if not (to[0] <= x <= to[0] + to[2] and to[1] <= y <= to[1] + to[3]):
                    continue  # what it points at is outside the picture
            grown = ease("spring", (k + 1) / max(1, math.floor(0.3 * fps + 0.5)))
            size = p["size"] * grown * larger
            drawings.append(Drawing(kind, x, y, size, min(1.0, (length - k) / fade), p))
        elif kind == "overlay":
            drawings.append(Drawing(kind, p["x"], p["y"], p["size"], p["opacity"] * steady, p))
        elif kind == "pip":
            drawings.append(Drawing(kind, p["x"], p["y"], p["size"], steady, p))
        elif kind == "title":
            drawings.append(Drawing(kind, 0.5, 0.5, 1.0, steady, p))
    cover = now.pop("cover", 0.0)
    look = Look(**now, panes=panes, drawings=tuple(drawings))
    if cover:
        # A shaken picture is a little larger, so its edges stay out of sight.
        look = replace(look, zoom=look.zoom * (1 + cover), x=look.x + shake_x, y=look.y + shake_y)
    return look


def line_pattern(seed: int) -> list[float]:
    return [1.0 if v > 0.55 else 0.0 for v in _random(seed)]
