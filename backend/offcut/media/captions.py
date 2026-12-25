"""Draws captions. The layout uses word widths alone, as in web/src/player/captions.ts.

Sizes are shares of the frame, so the small preview and the full export break lines in the same
places.
"""

import functools
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ..config import library_dir
from .look import edges

WIDEST = 0.8  # share of the frame's width
TALL_WIDEST = 0.72  # leaves room for the buttons of phone apps
LINE = 1.22  # line height, in letter sizes
BASELINE = 0.92  # from the top of a line, in letter sizes
SPACE = 0.27
SPEAKERS = ["", "#8ce99a", "#74c0fc", "#ffa8d9", "#ffc078"]


@dataclass(frozen=True)
class Preset:
    font: str
    size: float  # share of the shorter side
    outline: float  # in letter sizes
    box: float  # opacity of the box behind the text
    capitals: bool
    fills: str  # which words are coloured or shown: none, active, spoken, appear


PRESETS = {
    "clean": Preset("Poppins-SemiBold", 0.052, 0.07, 0, False, "none"),
    "pop": Preset("Poppins-Bold", 0.078, 0.12, 0, True, "appear"),
    "karaoke": Preset("Poppins-Bold", 0.06, 0.1, 0, False, "spoken"),
    "boxed": Preset("Poppins-SemiBold", 0.05, 0, 0.78, False, "active"),
    "comic": Preset("Bangers-Regular", 0.085, 0.14, 0, True, "none"),
    "minimal": Preset("Poppins-SemiBold", 0.036, 0.05, 0, False, "none"),
}


@dataclass(frozen=True)
class PlacedWord:
    index: int
    text: str
    x: float  # left edge and baseline, in pixels of the frame
    y: float


@dataclass(frozen=True)
class Layout:
    size: float
    words: tuple[PlacedWord, ...]
    left: float
    top: float
    right: float
    bottom: float


def font_for(text: str, preset: Preset) -> str:
    if re.search(r"[\u0600-\u06ff\u0750-\u077f\ufb50-\ufeff]", text):
        return "NotoSansArabic-Bold"
    if re.search(r"[\u0590-\u05ff]", text):
        return "NotoSansHebrew-Bold"
    if re.search(r"[\u0250-\u1dff]", text):  # Greek, Cyrillic and others
        return "NotoSans-Bold"
    return preset.font


def right_to_left(text: str) -> bool:
    return bool(re.search(r"[\u0590-\u08ff\ufb1d-\ufeff]", text))


def shown_text(word: dict[str, Any], style: dict[str, Any]) -> str:
    text = str(word["text"])
    if word["rude"] and style["hideRude"]:
        text = re.sub(r"(?<=\w)\w", "*", text)
    return text.upper() if style["uppercase"] or PRESETS[style["preset"]].capitals else text


def layout(
    texts: Sequence[str],
    measure: Callable[[str], float],  # width of a text in letter sizes
    width: int,
    height: int,
    size: float,
    place: str,
) -> Layout:
    """At most two lines of similar length. Text that does not fit gets smaller."""
    sizes = [measure(t) for t in texts]
    letter = size * min(width, height)

    def length(a: int, b: int) -> float:
        return sum(sizes[a:b]) + SPACE * (b - a - 1)

    n = len(texts)
    breaks = [n]
    highest, lowest = edges(height / width)
    widest = (TALL_WIDEST if height / width > 1.5 else WIDEST) * width
    if length(0, n) * letter > widest and n > 1:
        half = min(range(1, n), key=lambda i: (max(length(0, i), length(i, n)), i))
        breaks = [half, n]
    longest = max(length(a, b) for a, b in zip([0, *breaks], breaks, strict=False))
    letter = min(letter, widest / longest)
    tall = LINE * letter * len(breaks)
    above = {"bottom": 1.0, "middle": 0.5, "top": 0.0}[place]
    edge = {"bottom": lowest, "top": highest, "middle": 0.5}[place]
    top = edge * height - above * tall
    backwards = right_to_left(" ".join(texts))
    words = []
    for row, (a, b) in enumerate(zip([0, *breaks], breaks, strict=False)):
        x = (width - length(a, b) * letter) / 2
        for i in range(b - 1, a - 1, -1) if backwards else range(a, b):
            words.append(PlacedWord(i, texts[i], x, top + (row * LINE + BASELINE) * letter))
            x += (sizes[i] + SPACE) * letter
    left = (width - longest * letter) / 2
    return Layout(letter, tuple(words), left, top, width - left, top + tall)


@functools.lru_cache(maxsize=64)
def _font(name: str, size: float) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(library_dir() / "fonts" / f"{name}.ttf"), size)


def measure_with(font: str) -> Callable[[str], float]:
    big = _font(font, 200)
    return lambda text: big.getlength(text) / 200


def active_word(words: Sequence[dict[str, Any]], k: int) -> int:
    """The word being said k frames into a caption."""
    found = 0
    for i, w in enumerate(words):
        if w["start"] <= k:
            found = i
    return found


def word_colour(word: dict[str, Any], i: int, active: int, base: str, style: dict[str, Any]) -> str:
    fills = PRESETS[style["preset"]].fills
    if (
        word["strong"]
        or (fills in ("active", "appear") and i == active)
        or (fills == "spoken" and i <= active)
    ):
        return str(style["accent"])
    return base


@dataclass(frozen=True)
class Sprite:
    """A picture with transparency, and where it goes on the frame. Colour is premultiplied."""

    rgba: np.ndarray
    x: int
    y: int


TITLE = {
    "preset": "boxed", "size": 0.95, "colour": "#ffffff", "accent": "#ffffff", "uppercase": False,
    "hideRude": False,
}  # fmt: skip


def draw_title(text: str, place: str, width: int, height: int) -> Sprite:
    words = [{"text": t, "strong": False, "rude": False} for t in text.split()]
    return draw_caption({"words": words, "place": place, "speaker": 0}, -1, TITLE, width, height)


def draw_caption(
    params: dict[str, Any],
    active: int,
    style: dict[str, Any],
    width: int,
    height: int,
    still: bool = False,  # every word at once, none of them as the one being said
) -> Sprite:
    preset = PRESETS[style["preset"]]
    words = params["words"]
    texts = [shown_text(w, style) for w in words]
    font_name = font_for(" ".join(texts), preset)
    plan = layout(
        texts, measure_with(font_name), width, height, preset.size * style["size"], params["place"]
    )
    font = _font(font_name, plan.size)
    pad = 0.35 * plan.size
    x0 = max(0, int(plan.left - pad - plan.size * preset.outline)) & ~1
    y0 = max(0, int(plan.top - pad)) & ~1
    x1 = min(width, int(plan.right + pad + plan.size * preset.outline) + 2)
    y1 = min(height, int(plan.bottom + pad) + 2)
    image = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if preset.box:
        box = [plan.left - pad - x0, plan.top - pad / 2 - y0, plan.right + pad - x0,
               plan.bottom + pad / 2 - y0]  # fmt: skip
        draw.rounded_rectangle(box, 0.3 * plan.size, fill=(12, 12, 14, round(255 * preset.box)))
    base = SPEAKERS[params["speaker"]] or style["colour"]
    shown = [w for w in plan.words if still or preset.fills != "appear" or w.index <= active]
    colours = [word_colour(w, i, active, base, style) for i, w in enumerate(words)]
    for outline in (True, False) if preset.outline else (False,):
        for w in shown:
            draw.text(
                (w.x - x0, w.y - y0),
                w.text,
                font=font,
                anchor="ls",
                fill="#0c0c0e" if outline else colours[w.index],
                stroke_width=plan.size * preset.outline if outline else 0,
                stroke_fill="#0c0c0e" if outline else None,
            )
    pixels = np.asarray(image, dtype=np.float32) / 255
    pixels[..., :3] *= pixels[..., 3:]
    return Sprite(pixels, x0, y0)
