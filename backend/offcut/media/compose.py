"""Applies a Look and captions to frames, directly in YUV 4:2:0 so untouched frames stay exact.

Everything here also exists as a shader in web/src/player/gl.ts. Flashes, dips and pictures are
blends, which give the same result in YUV as in RGB.
"""

import functools
import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from fractions import Fraction
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw

from ..compiler import Layer
from .bigtext import Letter, big_motion, drift, paint, pieces, plan_for
from .captions import (
    PRESETS,
    STILL,
    Motion,
    Sprite,
    active_word,
    arrival,
    draw_caption,
    draw_title,
    shown_alone,
    style_of,
)
from .look import LINES, WHOLE, Drawing, Look, Pane, line_pattern, look_at

BLACK, WHITE, GREY = 16.0, 235.0, 128.0
SOFT_SIZE = 0.011  # blur radius, share of the height
GLOW_FROM = 0.6  # brightness that starts to glow
BACKDROP = 0.03  # blur radius of the backdrop, share of the height
BACKDROP_LIGHT = 0.55
SHUTTER = 0.8  # how much of a frame's movement is seen as blur
SPOT_DARK = 0.82
KR_KB = {"bt709": (0.2126, 0.0722), "bt601": (0.299, 0.114)}

Planes = list[np.ndarray]


def to_yuv(rgb: np.ndarray, matrix: str, offset: bool = True) -> np.ndarray:
    """0..1 RGB to limited-range YUV. Without offset for premultiplied colours."""
    kr, kb = KR_KB[matrix]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    y = kr * r + (1 - kr - kb) * g + kb * b
    u, v = (b - y) / (2 - 2 * kb), (r - y) / (2 - 2 * kr)
    out = np.stack([219 * y, 224 * u, 224 * v], axis=-1)
    return out + np.array([BLACK, GREY, GREY]) if offset else out


def _hex(colour: str) -> tuple[int, int, int]:
    return int(colour[1:3], 16), int(colour[3:5], 16), int(colour[5:7], 16)


def _along(size: int, a: float, b: float, length: int) -> tuple[int, int, int, int] | None:
    """How a plain resize can sample a*x + b: first source pixel, source length, result length and
    how much of the result comes before the wanted part."""
    step = Fraction(a).limit_denominator(64)
    if abs(step - a) * length > 1 / 64:
        return None
    n, den = step.numerator, step.denominator
    options = []
    for lead in range(den + math.ceil(4 / a)):
        first = b - a * (lead + 0.5) + 0.5
        start = round(first)
        blocks = math.ceil((lead + length + 4 / a) / den)
        if start == 0 and b < 0:  # the edge repeats in both
            blocks = min(blocks, size // n)
        # A resize repeats the edge of what it is given, so there must be room for the filter.
        room = (start == 0 or lead * a >= 2) and start >= 0
        whole = start + blocks * n
        if whole > size and (size - start) % n == 0:
            blocks = (size - start) // n
            whole = size
        if room and whole <= size and blocks * den >= lead + length:
            options.append((abs(first - start), lead, start, blocks))
    if not options:
        return None
    error, lead, start, blocks = min(options)
    return (start, blocks * n, blocks * den, lead) if error <= 1 / 32 + 1e-6 else None


def _stretch(p: np.ndarray, m: np.ndarray, w: int, h: int) -> np.ndarray | None:
    """The same picture as a cubic warpAffine without turning, in less than half the time.

    Positions agree to 1/32 of a pixel, which is also how finely warpAffine looks. None if the
    place cannot be reached that way.
    """
    across = _along(p.shape[1], float(m[0, 0]), float(m[0, 2]), w)
    down = _along(p.shape[0], float(m[1, 1]), float(m[1, 2]), h)
    if across is None or down is None:
        return None
    x, sw, dw, left = across
    y, sh, dh, top = down
    out = cv2.resize(p[y : y + sh, x : x + sw], (dw, dh), interpolation=cv2.INTER_CUBIC)
    return np.asarray(out[top : top + h, left : left + w])


@dataclass(frozen=True)
class Ready:
    """A sprite in the colours of the video. Its place is even, so both sizes fit."""

    light: np.ndarray  # brightness and opacity
    colour: np.ndarray  # both colour parts and opacity, at half the size
    x: int
    y: int

    @property
    def centre(self) -> tuple[float, float]:
        return self.x + self.light.shape[1] / 2, self.y + self.light.shape[0] / 2


def moved(
    r: Ready, m: Motion, letter: float, frame: tuple[int, int], grown: float = 1.0,
    around: tuple[float, float] = (0, 0),
) -> Ready:  # fmt: skip
    """The sprite while it arrives, turned and scaled around its middle. After that the whole
    group is `grown` around a point of the frame. What falls outside the frame is left out."""
    h, w = r.light.shape[:2]
    blur = m.blur * letter * grown
    size = m.scale * grown
    c, d = size * math.cos(math.radians(m.turn)), size * math.sin(math.radians(m.turn))
    cx, cy = r.centre
    across = around[0] + (cx + m.dx * letter - around[0]) * grown
    down = around[1] + (cy + m.dy * letter - around[1]) * grown

    def to(x: float, y: float) -> tuple[float, float]:
        return across + c * (x - cx) - d * (y - cy), down + d * (x - cx) + c * (y - cy)

    corners = [to(x, y) for x in (r.x, r.x + w) for y in (r.y, r.y + h)]
    room = 3 * blur + 2
    x0 = max(0, math.floor(min(x for x, _ in corners) - room)) & ~1
    y0 = max(0, math.floor(min(y for _, y in corners) - room)) & ~1
    x1 = max(x0 + 2, min(frame[0] + 1, math.ceil(max(x for x, _ in corners) + room))) + 1 & ~1
    y1 = max(y0 + 2, min(frame[1] + 1, math.ceil(max(y for _, y in corners) + room))) + 1 & ~1
    result = []
    for p, k in ((r.light, 1), (r.colour, 2)):
        a, b = to(r.x + 0.5 * k, r.y + 0.5 * k)  # pixel centres are at .5
        matrix = np.array([[c, -d, (a - x0) / k - 0.5], [d, c, (b - y0) / k - 0.5]])
        out = cv2.warpAffine(p, matrix, ((x1 - x0) // k, (y1 - y0) // k), flags=cv2.INTER_LINEAR)
        if blur / k >= 0.3:
            out = cv2.GaussianBlur(out, (0, 0), blur / k)
        result.append(np.asarray(out) * np.float32(m.opacity))
    return Ready(result[0], result[1], x0, y0)


class Composer:
    """Draws the frames of one plan. Keeps what repeats from frame to frame."""

    def __init__(
        self,
        width: int,
        height: int,
        fps: float,
        layers: Sequence[Layer],
        style: dict[str, Any] | None = None,
        pictures: Mapping[str, Path] | None = None,
        matrix: str = "bt709",
        source: tuple[int, int] | None = None,  # size of the recording, if it is another
    ):
        self.source = source or (width, height)
        self.w, self.h, self.fps, self.matrix = width, height, fps, matrix
        self.captions = [x for x in layers if x.type == "caption"]
        self.layers = [x for x in layers if x.type != "caption"]
        self.style, self.pictures = style or {}, pictures or {}
        self._noise: np.ndarray | None = None
        self._caption: tuple[Any, ...] | None = None
        self._big: dict[Any, list[Ready]] = {}

    def touches(self, frame: int) -> bool:
        return any(x.start <= frame < x.end for x in (*self.layers, *self.captions))

    def frame(self, data: bytes, frame: int) -> bytes:
        if not self.touches(frame):
            return data
        w, h = self.source
        flat = np.frombuffer(data, np.uint8)
        cw, ch = (w + 1) // 2, (h + 1) // 2
        planes = [
            flat[: w * h].reshape(h, w),
            flat[w * h : w * h + cw * ch].reshape(ch, cw),
            flat[w * h + cw * ch :].reshape(ch, cw),
        ]
        original = planes
        look = look_at(self.layers, frame, self.fps)
        if len(look.panes) == 1:
            # The crop and the zoom in one step keep the picture as sharp as it can be.
            of = look.panes[0].of
            planes = [self._warp(p, look, i > 0, of) for i, p in enumerate(planes)]
            look = replace(look, zoom=1, x=0.5, y=0.5, turn=0, was=None)
        elif look.panes:
            planes = self._arrange(planes, look.panes)
        planes = self.picture(planes, look, frame)
        if look.drawings or self.captions:
            planes = [p if p.flags.writeable else p.copy() for p in planes]
        for d in look.drawings:
            self._draw(planes, original, d)
        for layer in self.captions:
            if layer.start <= frame < layer.end:
                for ready in self._caption_at(layer, frame - layer.start):
                    self._blend(planes, ready)
        return b"".join(np.ascontiguousarray(p) for p in planes)

    # --- the picture ---------------------------------------------------------------------------

    def picture(self, planes: Planes, look: Look, frame: int) -> Planes:
        if look.moves:
            planes = [self._warp(p, look, i > 0) for i, p in enumerate(planes)]
        if look.smear * self.w >= 2:
            planes = [_smear(p, look.smear) for p in planes]
        if look.split:
            planes = self._split(planes, look.split)
        if look.blur or look.glow:
            planes = self._soften(planes, look)
        if look.colour != 1:
            table = np.clip(GREY + (np.arange(256) - GREY) * look.colour + 0.5, 0, 255)
            planes = [planes[0], *(cv2.LUT(p, table.astype(np.uint8)) for p in planes[1:])]
        if look.tint:
            colour, amount = look.tint
            y, u, v = to_yuv(np.array(_hex(colour)) / 255, self.matrix)
            planes = self._towards(planes, amount, y, (u, v))
        if look.spot:
            planes = self._light(planes, *look.spot)
        if look.vignette:
            planes = self._towards(planes, self._shade * 0.75 * look.vignette, BLACK)
        if look.grain:
            planes = [self._grain(planes[0], look.grain, frame), *planes[1:]]
        if look.lines:
            planes = self._towards(planes, self._lines(look.seed) * 0.85 * look.lines, WHITE)
        if look.flash:
            planes = self._towards(planes, look.flash, WHITE)
        if look.dim:
            planes = self._towards(planes, look.dim, BLACK)
        if look.reveal:
            shape, shown, colour = look.reveal
            y, u, v = to_yuv(np.array(_hex(colour)) / 255, self.matrix)
            planes = self._towards(planes, self._cover(shape, shown), y, (u, v))
        return planes

    def _arrange(self, planes: Planes, panes: Sequence[Pane]) -> Planes:
        out = [
            np.full((self.h, self.w), BLACK, np.uint8),
            *(np.full(((self.h + 1) // 2, (self.w + 1) // 2), GREY, np.uint8) for _ in range(2)),
        ]
        for pane in sorted(panes, key=lambda p: not p.soft):  # a backdrop lies under the rest
            x, y = round(pane.to[0] * self.w / 2) * 2, round(pane.to[1] * self.h / 2) * 2
            w = round((pane.to[0] + pane.to[2]) * self.w / 2) * 2 - x
            h = round((pane.to[1] + pane.to[3]) * self.h / 2) * 2 - y
            edge = max(2, round(0.003 * self.h / 2) * 2) if pane.edge else 0
            for i, p in enumerate(planes):
                k = 1 if i == 0 else 2
                part = _part(p, pane.of, w // k, h // k)
                if pane.soft:
                    part = _backdrop(part, BLACK if i == 0 else GREY)
                e = edge // k
                if e:
                    area = out[i][y // k - e : (y + h) // k + e, x // k - e : (x + w) // k + e]
                    area[:] = int(WHITE if i == 0 else GREY)
                out[i][y // k : (y + h) // k, x // k : (x + w) // k] = part
        return out

    def _warp(
        self, p: np.ndarray, look: Look, small: bool, of: Sequence[float] = WHOLE
    ) -> np.ndarray:
        """The camera's picture. A fast move is seen as the average of the way it went."""
        if look.was is None:
            return self._seen(p, look, small, of)
        zoom, x, y = look.was
        total: np.ndarray | None = None
        for i in range(look.steps):
            t = 1 - SHUTTER * (i + 0.5) / look.steps
            step = replace(
                look, zoom=zoom + (look.zoom - zoom) * t, x=x + (look.x - x) * t,
                y=y + (look.y - y) * t,
            )  # fmt: skip
            seen = self._seen(p, step, small, of, quick=True)
            total = seen.astype(np.uint16) if total is None else cv2.add(
                total, seen, dtype=cv2.CV_16U)  # fmt: skip
        assert total is not None
        return np.asarray((total + look.steps // 2) // look.steps, dtype=np.uint8)

    def _light(self, planes: Planes, x: float, y: float, size: float, dark: float) -> Planes:
        """Dark around the subject, with a soft bright rim. Worked out small: it has no detail."""
        h, w = max(2, self.h // 4), max(2, self.w // 4)
        down = ((np.arange(h, dtype=np.float32) + 0.5) / h - y)[:, None] / (size / 2)
        across = ((np.arange(w, dtype=np.float32) + 0.5) / w - x) * self.w / self.h / (size * 0.4)
        far = np.sqrt(across * across + down * down)
        shade = cv2.resize(_smooth(0.82, 1.2, far) * SPOT_DARK * dark, (self.w, self.h))
        rim = np.exp(-(((far - 0.92) / 0.14) ** 2)) * 0.22 * dark
        planes = self._towards(planes, shade, BLACK)
        return self._towards(planes, cv2.resize(rim, (self.w, self.h)), WHITE)

    def _seen(
        self, p: np.ndarray, look: Look, small: bool, of: Sequence[float], quick: bool = False
    ) -> np.ndarray:
        h, w = ((self.h + 1) // 2, (self.w + 1) // 2) if small else (self.h, self.w)
        # Square pixels: turn in units of the full frame's pixels, for both plane sizes.
        a = math.radians(look.turn)
        c, s = math.cos(a) / look.zoom, math.sin(a) / look.zoom
        m = np.array([
            [c, -s, look.x * w - c * w / 2 + s * h / 2],
            [s, c, look.y * h - s * w / 2 - c * h / 2],
        ])  # fmt: skip
        # From the finished picture to the part of the recording it shows.
        across, down = of[2] * p.shape[1] / w, of[3] * p.shape[0] / h
        m[0] *= across
        m[1] *= down
        m[:, 2] += of[0] * p.shape[1], of[1] * p.shape[0]
        # Pixel centres are at .5.
        m[:, 2] += m[:, 0] * 0.5 + m[:, 1] * 0.5 - 0.5
        if not small and not look.turn and not quick:
            fast = _stretch(p, m, w, h)
            if fast is not None:
                return fast
        flags = cv2.INTER_LINEAR if small or quick else cv2.INTER_CUBIC
        flags |= cv2.WARP_INVERSE_MAP
        out = cv2.warpAffine(p, m, (w, h), flags=flags, borderMode=cv2.BORDER_REPLICATE)
        return np.asarray(out)

    def _split(self, planes: Planes, split: float) -> Planes:
        """Red moves left and blue moves right."""
        kr, kb = KR_KB[self.matrix]
        y = (planes[0].astype(np.float32) - 16) / 219
        u, v = (
            cv2.resize((p.astype(np.float32) - 128) / 224, (self.w, self.h)) for p in planes[1:]
        )
        r, b = y + (2 - 2 * kr) * v, y + (2 - 2 * kb) * u
        g = (y - kr * r - kb * b) / (1 - kr - kb)
        d = split * self.w
        out = to_yuv(
            np.clip(np.stack([_shift(r, -d), g, _shift(b, d)], axis=-1), 0, 1), self.matrix
        )
        size = planes[1].shape[::-1]
        return [
            np.clip(out[..., 0] + 0.5, 0, 255).astype(np.uint8),
            *(
                np.clip(cv2.resize(out[..., i], size, interpolation=cv2.INTER_AREA) + 0.5, 0, 255)
                .astype(np.uint8) for i in (1, 2)
            ),
        ]  # fmt: skip

    def _soft(self, p: np.ndarray) -> np.ndarray:
        """Blurred at a quarter of the size, which looks the same and is far quicker."""
        h, w = p.shape
        small = cv2.resize(p, (max(1, w // 4), max(1, h // 4)), interpolation=cv2.INTER_AREA)
        sigma = max(0.3, SOFT_SIZE * small.shape[0])
        small = cv2.GaussianBlur(small, (0, 0), sigma, borderType=cv2.BORDER_REPLICATE)
        return np.asarray(cv2.resize(small, (w, h)))

    def _soften(self, planes: Planes, look: Look) -> Planes:
        if look.blur:
            k = look.blur
            planes = [np.asarray(cv2.addWeighted(p, 1 - k, self._soft(p), k, 0)) for p in planes]
        if look.glow:
            start = BLACK + GLOW_FROM * 219
            table = np.clip((np.arange(256) - start) * 1.1 * look.glow + 0.5, 0, 255)
            extra = cv2.LUT(self._soft(planes[0]), table.astype(np.uint8))
            planes = [np.minimum(cv2.add(planes[0], extra), int(WHITE)), *planes[1:]]
        return planes

    def _towards(
        self,
        planes: Planes,
        amount: float | np.ndarray,
        luma: float,
        chroma: tuple[float, float] = (GREY, GREY),
    ) -> Planes:
        """Blend with one colour, evenly or by a mask at full size."""
        targets = (luma, *chroma)
        if not isinstance(amount, np.ndarray):
            return [
                cv2.LUT(
                    p, np.clip(np.arange(256) + (t - np.arange(256)) * amount + 0.5, 0, 255)
                    .astype(np.uint8),
                )
                for p, t in zip(planes, targets, strict=True)
            ]  # fmt: skip
        small = cv2.resize(amount, planes[1].shape[::-1], interpolation=cv2.INTER_AREA)
        return [
            (p + (t - p.astype(np.float32)) * a + 0.5).astype(np.uint8)
            for p, t, a in zip(planes, targets, (amount, small, small), strict=True)
        ]

    @functools.cached_property
    def _polar(self) -> tuple[np.ndarray, np.ndarray]:
        """Distance from the centre, 1 in the corners, and angle 0..1, of every pixel."""
        x = (np.arange(self.w, dtype=np.float32) + 0.5) / self.w - 0.5
        y = ((np.arange(self.h, dtype=np.float32) + 0.5) / self.h - 0.5)[:, None]
        return np.sqrt(x * x + y * y) * math.sqrt(2), np.arctan2(y, x) / (2 * np.pi) + 0.5

    @functools.cached_property
    def _shade(self) -> np.ndarray:
        return _smooth(0.45, 1.05, self._polar[0])

    @functools.cached_property
    def _sector(self) -> np.ndarray:
        return np.asarray(np.minimum(self._polar[1] * LINES, LINES - 1), dtype=np.int32)

    @functools.cached_property
    def _reach(self) -> np.ndarray:
        return _smooth(0.5, 0.95, self._polar[0])

    def _lines(self, seed: int) -> np.ndarray:
        pattern = np.array(line_pattern(seed), dtype=np.float32)
        return np.asarray(pattern[self._sector] * self._reach)

    def _cover(self, shape: str, shown: float) -> np.ndarray:
        """1 where the colour hides the picture."""
        x = (np.arange(self.w, dtype=np.float32) + 0.5) / self.w
        soft = 0.01
        if shape == "wipe":
            row = np.clip((x - shown * (1 + soft)) / soft + 1, 0, 1)
            return np.broadcast_to(row, (self.h, self.w)).copy()
        y = ((np.arange(self.h, dtype=np.float32) + 0.5) / self.h - 0.5)[:, None] * self.h
        x = (x - 0.5) * self.w
        far = math.hypot(self.w, self.h) / 2
        r = np.sqrt(x * x + y * y) / far
        return np.asarray(np.clip((r - shown * (1 + soft)) / soft + 1, 0, 1), dtype=np.float32)

    def _grain(self, y: np.ndarray, amount: float, frame: int) -> np.ndarray:
        if self._noise is None:
            rng = np.random.default_rng(1)
            size = (max(8, self.h // 2 + 64), max(8, self.w // 2 + 64))
            noise = cv2.resize(rng.normal(0, 18, size).astype(np.float32), None, fx=2, fy=2)
            self._noise = noise.astype(np.int16)
        dx, dy = frame * 37 % 64, frame * 53 % 64
        noise = self._noise[dy : dy + self.h, dx : dx + self.w].astype(np.float32) * amount
        return np.asarray(np.clip(y + noise + 0.5, BLACK, WHITE), dtype=np.uint8)

    # --- on top --------------------------------------------------------------------------------

    def _prepare(self, sprite: Sprite) -> Ready:
        """In the colours of the video: brightness and opacity, and colour at half the size."""
        rgba = sprite.rgba
        h, w = rgba.shape[0] & ~1 or 2, rgba.shape[1] & ~1 or 2
        rgba = rgba[:h, :w]
        yuv = to_yuv(rgba[..., :3], self.matrix, offset=False)
        alpha = rgba[..., 3]
        a2 = _half(alpha)
        return Ready(
            np.dstack([yuv[..., 0] + BLACK * alpha, alpha]).astype(np.float32),
            np.dstack([
                _half(yuv[..., 1]) + GREY * a2, _half(yuv[..., 2]) + GREY * a2, a2
            ]).astype(np.float32),
            sprite.x & ~1, sprite.y & ~1,
        )  # fmt: skip

    def _blend(self, planes: Planes, r: Ready) -> None:
        parts = ((r.light, 0, 1), (r.colour, 0, 2), (r.colour, 1, 2))
        for i, (part, at, last) in enumerate(parts):
            at, last = (0, 1) if i == 0 else (at, last)
            px, py = (r.x, r.y) if i == 0 else (r.x // 2, r.y // 2)
            h, w = planes[i].shape
            ax, ay = max(0, -px), max(0, -py)
            bx, by = min(part.shape[1], w - px), min(part.shape[0], h - py)
            if bx <= ax or by <= ay:
                continue
            area = planes[i][py + ay : py + by, px + ax : px + bx]
            inside = part[ay:by, ax:bx]
            mixed = inside[..., at] + area * (1 - inside[..., last])
            area[:] = (mixed + 0.5).astype(np.uint8)

    def _caption_at(self, layer: Layer, k: int) -> list[Ready]:
        """What to draw, from the bottom up. While a word arrives it is apart from the rest."""
        words = layer.params["words"]
        active = active_word(words, k)
        preset = PRESETS[style_of(layer.params, self.style)["preset"]]
        first = shown_alone(words, active)[0] if preset.fills == "alone" else active
        motion = arrival(preset.enters, k - (words[first]["start"] if first else 0), self.fps)
        resting = motion == STILL
        key = (layer.op_id, active, resting)
        if self._caption is None or self._caption[0] != key:
            parts = ("all",) if resting else ("old", "new")
            drawn = [
                draw_caption(layer.params, active, self.style, self.w, self.h, part=part)
                for part in parts
            ]
            self._caption = (key, [self._prepare(s) for s in drawn if s], bool(drawn[-1]))
        _, ready, arriving = self._caption
        if resting or not arriving:
            return list(ready)
        letter = preset.size * self.style["size"] * min(self.w, self.h)
        return [*ready[:-1], moved(ready[-1], motion, letter, (self.w, self.h))]

    def _painted(self, letters: tuple[Letter, ...], name: str, font: str, size: float,
                 together: bool) -> list[Ready]:  # fmt: skip
        key = (letters, name, together)
        if key not in self._big:
            if len(self._big) > 60:
                self._big.clear()
            under, over = paint(letters, name, font, size)
            if together:
                rest = under.rgba * (1 - over.rgba[..., 3:]) + over.rgba
                self._big[key] = [self._prepare(Sprite(rest, under.x, under.y))]
            else:
                self._big[key] = [self._prepare(under), self._prepare(over)]
        return self._big[key]

    def _big_text(self, planes: Planes, d: Drawing) -> None:
        p, (k, length) = d.params, d.at
        plan, font = plan_for(p["text"], p["design"], self.w, self.h, p["size"], p["place"])
        parts = pieces(plan, p["enter"])
        motions = [
            big_motion(p["enter"], i, len(parts), k, length, self.fps) for i in range(len(parts))
        ]
        if all(m == motions[0] for m in motions):  # they move as one
            parts, motions = [list(plan.letters)], motions[:1]
        painted = [self._painted(tuple(x), p["design"], font, plan.size, len(parts) == 1)
                   for x in parts]  # fmt: skip
        for layer in range(len(painted[0])):  # every edge lies under every letter
            for ready, m in zip(painted, motions, strict=True):
                if m.opacity > 0:
                    self._blend(planes, moved(
                        ready[layer], m, plan.size, (self.w, self.h), drift(k, length), plan.centre
                    ))  # fmt: skip

    def _draw(self, planes: Planes, original: Planes, d: Drawing) -> None:
        if d.opacity <= 0 or d.size <= 0:
            return
        if d.kind == "pip":
            return self._inset(planes, original, d)
        if d.kind == "bigText":
            return self._big_text(planes, d)
        if d.kind == "overlay":
            image = _picture(self.pictures[d.params["assetId"]], max(2, round(d.size * self.w)))
            h, w = image.shape[:2]
            sprite = Sprite(
                image * d.opacity, round(d.x * self.w - w / 2), round(d.y * self.h - h / 2)
            )
        elif d.kind == "title":
            sprite = _title(d.params["text"], d.params["place"], self.w, self.h)
            sprite = Sprite(sprite.rgba * d.opacity, sprite.x, sprite.y)
        else:
            sprite = pointer(d, self.w, self.h)
        self._blend(planes, self._prepare(sprite))

    def _inset(self, planes: Planes, original: Planes, d: Drawing) -> None:
        """Part of the original frame, in a corner with a light border."""
        sw, sh = self.source
        w = round(d.size * self.w) & ~1
        h = round(d.size * self.w * sh / sw) & ~1
        gap = round(0.03 * self.h) & ~1
        left = gap if d.params["corner"].endswith("Left") else self.w - w - gap & ~1
        top = gap if d.params["corner"].startswith("top") else self.h - h - gap & ~1
        edge = max(2, round(0.004 * self.h)) & ~1
        region = d.params["region"]
        x = min(max(d.x, region / 2), 1 - region / 2)
        y = min(max(d.y, region / 2), 1 - region / 2)
        for i, p in enumerate(original):
            k = 1 if i == 0 else 2
            ph, pw = p.shape
            a, b = round((x - region / 2) * pw), round((y - region / 2) * ph)
            part = p[b : b + max(1, round(region * ph)), a : a + max(1, round(region * pw))]
            part = cv2.resize(part, (w // k, h // k), interpolation=cv2.INTER_LINEAR)
            e = edge // k
            light = WHITE if i == 0 else GREY
            part = cv2.copyMakeBorder(part, e, e, e, e, cv2.BORDER_CONSTANT, value=light)
            area = planes[i][(top - edge) // k : (top + h + edge) // k,
                             (left - edge) // k : (left + w + edge) // k]  # fmt: skip
            area[:] = cv2.addWeighted(area, 1 - d.opacity, part, d.opacity, 0)


def _part(p: np.ndarray, of: Sequence[float], w: int, h: int) -> np.ndarray:
    """A window of the recording at a new size, at positions finer than a pixel."""
    ph, pw = p.shape
    x, y, across, down = of[0] * pw, of[1] * ph, of[2] * pw / w, of[3] * ph / h
    if across > 1.2:  # smaller than the recording: average, or thin lines would flicker
        a, b = round(x), round(y)
        part = p[b : b + max(1, round(of[3] * ph)), a : a + max(1, round(of[2] * pw))]
        return np.asarray(cv2.resize(part, (w, h), interpolation=cv2.INTER_AREA))
    m = np.array([[across, 0, x + across / 2 - 0.5], [0, down, y + down / 2 - 0.5]])
    flags = cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP
    return np.asarray(cv2.warpAffine(p, m, (w, h), flags=flags, borderMode=cv2.BORDER_REPLICATE))


def _backdrop(p: np.ndarray, base: float) -> np.ndarray:
    h, w = p.shape
    small = cv2.resize(p, (max(1, w // 8), max(1, h // 8)), interpolation=cv2.INTER_AREA)
    sigma = max(0.5, BACKDROP * small.shape[0])
    small = cv2.GaussianBlur(small, (0, 0), sigma, borderType=cv2.BORDER_REPLICATE)
    table = np.clip(base + (np.arange(256) - base) * BACKDROP_LIGHT + 0.5, 0, 255)
    return np.asarray(cv2.resize(cv2.LUT(small, table.astype(np.uint8)), (w, h)))


_title = functools.lru_cache(maxsize=4)(draw_title)


def _smear(p: np.ndarray, share: float) -> np.ndarray:
    size = (max(1, round(share * p.shape[1])), 1)
    return np.asarray(cv2.blur(p, size, borderType=cv2.BORDER_REPLICATE))


def _shift(p: np.ndarray, dx: float) -> np.ndarray:
    m = np.array([[1, 0, dx], [0, 1, 0]], np.float32)
    size = (p.shape[1], p.shape[0])
    return np.asarray(cv2.warpAffine(p, m, size, borderMode=cv2.BORDER_REPLICATE))


def _half(p: np.ndarray) -> np.ndarray:
    size = (p.shape[1] // 2, p.shape[0] // 2)
    return np.asarray(cv2.resize(p, size, interpolation=cv2.INTER_AREA))


def _smooth(a: float, b: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0, 1)
    return np.asarray(t * t * (3 - 2 * t), dtype=np.float32)


@functools.lru_cache(maxsize=8)
def _picture(path: Path, width: int) -> np.ndarray:
    image = Image.open(path).convert("RGBa")  # premultiplied, so edges stay clean when resized
    height = max(2, round(image.height * width / image.width))
    return np.asarray(image.resize((width, height), Image.Resampling.LANCZOS), np.float32) / 255


# Points of an arrow that points right at (0, 0), in units of its length.
ARROW = [
    (0, 0),
    (-0.42, -0.34),
    (-0.42, -0.13),
    (-1, -0.13),
    (-1, 0.13),
    (-0.42, 0.13),
    (-0.42, 0.34),
]


def pointer(d: Drawing, width: int, height: int) -> Sprite:
    size = d.size * height
    reach = size * 1.6 + 8
    a = math.radians(d.params["angle"])
    x = d.x * width + d.away * height * math.cos(a)
    y = d.y * height + d.away * height * math.sin(a)
    x0, y0 = math.floor(x - reach) & ~1, math.floor(y - reach) & ~1
    side = math.ceil(2 * reach) + 2
    k = 2  # drawn at twice the size, for smooth edges
    image = Image.new("RGBA", (side * k, side * k), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    cx, cy = (x - x0) * k, (y - y0) * k
    colour = d.params["colour"]
    if d.kind == "circle":
        for extra, fill in ((0.035, "#0c0c0e"), (0, colour)):
            thick = size * (0.07 + 2 * extra) * k
            r = size / 2 * k + thick / 2
            draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=fill, width=round(thick))
    else:
        a = math.radians(d.params["angle"] + 180)
        points = [
            (cx + size * k * (x * math.cos(a) - y * math.sin(a)),
             cy + size * k * (x * math.sin(a) + y * math.cos(a)))
            for x, y in ARROW
        ]  # fmt: skip
        line = [*points, points[0], points[1]]
        draw.line(line, fill="#0c0c0e", width=round(size * 0.1 * k), joint="curve")
        draw.polygon(points, fill=colour)
    image = image.convert("RGBa").resize((side, side), Image.Resampling.BOX)
    return Sprite(np.asarray(image, np.float32) / 255 * d.opacity, x0, y0)
