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
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from ..config import library_dir
from .look import ease, edges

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
    fills: str  # which words are coloured or shown: none, active, spoken, appear, alone
    enters: str = "none"  # how a new word arrives: none, rise, pop
    shadow: float = 0  # softness of the shadow, in letter sizes
    glow: bool = False  # the shadow is light, in the colour of the word


PRESETS = {
    "clean": Preset("Poppins-SemiBold", 0.052, 0.07, 0, False, "none"),
    "pop": Preset("Poppins-Bold", 0.078, 0.12, 0, True, "appear", "pop"),
    "karaoke": Preset("Poppins-Bold", 0.06, 0.1, 0, False, "spoken"),
    "boxed": Preset("Poppins-SemiBold", 0.05, 0, 0.78, False, "active"),
    "comic": Preset("Bangers-Regular", 0.085, 0.14, 0, True, "none"),
    "minimal": Preset("Poppins-SemiBold", 0.036, 0.05, 0, False, "none"),
    "word": Preset("Baloo2-ExtraBold", 0.115, 0.1, 0, False, "alone", "rise", 0.09),
    "impact": Preset("Anton-Regular", 0.098, 0.08, 0, True, "appear", "pop", 0.12),
    "neon": Preset("Baloo2-ExtraBold", 0.075, 0.03, 0, False, "none", "none", 0.14, True),
}
TOGETHER = 10  # letters that may be shown at once where words come alone
STRONG_ALONE = 1.25  # a stressed word that is alone is larger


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


def shown_alone(words: Sequence[dict[str, Any]], active: int) -> tuple[int, int]:
    """Which words are on screen with this one. Short ones share a moment: "one of", "is so"."""
    first = 0
    for i in range(1, len(words) + 1):
        if i < len(words):
            text = " ".join(str(w["text"]) for w in words[first : i + 1])
            ends = str(words[i - 1]["text"])[-1:] in (",", ".", "!", "?", "…", ";", ":")
            apart = words[i]["strong"] or words[first]["strong"]
            apart = apart or words[i].get("big") != words[first].get("big")
            if i - first < 3 and len(text) <= TOGETHER and not ends and not apart:
                continue
        if active < i:
            return first, i
        first = i
    return first, len(words)


@dataclass(frozen=True)
class Motion:
    """How something is drawn that is still arriving. Distances are in letter sizes."""

    dx: float = 0.0
    dy: float = 0.0
    scale: float = 1.0
    turn: float = 0.0  # degrees
    blur: float = 0.0
    opacity: float = 1.0


STILL = Motion()


def arrival(kind: str, k: int, fps: float) -> Motion:
    """k frames after a word appears."""
    if kind == "rise":
        t = (k + 1) / fps / 0.12
        left = 1 - ease("snappy", t)
        return STILL if t >= 1 else Motion(0, 0.55 * left, 1, 0, 0.14 * left, min(1, 0.25 + t))
    if kind == "pop":
        t = (k + 1) / fps / 0.2
        return STILL if t >= 1 else Motion(scale=0.55 + 0.45 * ease("spring", t),
                                           opacity=min(1, 3 * t))  # fmt: skip
    return STILL


def word_colour(word: dict[str, Any], i: int, active: int, base: str, style: dict[str, Any]) -> str:
    preset = PRESETS[style["preset"]]
    fills = preset.fills
    if preset.glow:
        return base  # the light around it has the colour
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
    params = {"words": words, "place": place, "speaker": 0}
    sprite = draw_caption(params, -1, TITLE, width, height)
    assert sprite
    return sprite


def style_of(params: dict[str, Any], style: dict[str, Any]) -> dict[str, Any]:
    """The style of one caption: that of all captions, or its own."""
    look = params.get("look")
    return style | {"preset": look} if look else style


def around(
    words: Sequence[PlacedWord], measure: Callable[[str], float], size: float
) -> tuple[float, float, float, float]:
    """The place that words take up: left, top, right and bottom."""
    top = min(w.y for w in words) - BASELINE * size
    bottom = max(w.y for w in words) + (LINE - BASELINE) * size
    return (
        min(w.x for w in words), top, max(w.x + measure(w.text) * size for w in words), bottom
    )  # fmt: skip


def draw_caption(
    params: dict[str, Any],
    active: int,
    style: dict[str, Any],
    width: int,
    height: int,
    still: bool = False,  # every word at once, none of them as the one being said
    part: str = "all",  # new: only what arrives with the active word. old: the rest
) -> Sprite | None:
    """None if there is nothing to draw."""
    style = style_of(params, style)
    preset = PRESETS[style["preset"]]
    words, size = params["words"], preset.size * style["size"]
    if preset.fills == "alone" and not still:
        if part == "old":
            return None
        a, b = shown_alone(words, active)
        words, active = words[a:b], active - a
        if words[0].get("big"):
            return None  # an effect shows it
        size *= STRONG_ALONE if b - a == 1 and words[0]["strong"] else 1
    texts = [shown_text(w, style) for w in words]
    font_name = font_for(" ".join(texts), preset)
    plan = layout(texts, measure_with(font_name), width, height, size, params["place"])
    font = _font(font_name, plan.size)
    shown = [w for w in plan.words if still or preset.fills != "appear" or w.index <= active]
    if part != "all" and preset.fills != "alone":
        shown = [w for w in shown if (w.index == active) == (part == "new")]
    if not shown:
        return None
    pad = 0.35 * plan.size
    left, top, right, bottom = plan.left, plan.top, plan.right, plan.bottom
    if part == "new":  # it moves around its own middle
        left, top, right, bottom = around(shown, measure_with(font_name), plan.size)
    room = max(0.35, 3 * preset.shadow) * plan.size
    x0 = max(0, int(left - room - plan.size * preset.outline)) & ~1
    y0 = max(0, int(top - room)) & ~1
    x1 = min(width, int(right + room + plan.size * preset.outline) + 2)
    y1 = min(height, int(bottom + room) + 2)
    image = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if preset.box:
        box = [plan.left - pad - x0, plan.top - pad / 2 - y0, plan.right + pad - x0,
               plan.bottom + pad / 2 - y0]  # fmt: skip
        draw.rounded_rectangle(box, 0.3 * plan.size, fill=(12, 12, 14, round(255 * preset.box)))
    base = SPEAKERS[params["speaker"]] or style["colour"]
    colours = [word_colour(w, i, active, base, style) for i, w in enumerate(words)]
    if preset.shadow:
        under = Image.new("RGBA", image.size, (0, 0, 0, 0))
        shade = ImageDraw.Draw(under)
        for w in shown:
            shade.text(
                (w.x - x0, w.y - y0 + (0 if preset.glow else 0.06 * plan.size)), w.text, font=font,
                anchor="ls", fill=style["accent"] if preset.glow else "#000000",
                stroke_width=plan.size * (0.03 if preset.glow else preset.outline),
            )  # fmt: skip
        image = _over(None, softened(under, preset.shadow * plan.size), 1)
        if preset.glow:
            image = _over(image, softened(under, 0.04 * plan.size), 1)
        draw = ImageDraw.Draw(image)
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
    return Sprite(premultiplied(image), x0, y0)


def premultiplied(image: Image.Image) -> np.ndarray:
    pixels = np.asarray(image, dtype=np.float32) / 255
    pixels[..., :3] *= pixels[..., 3:]
    return pixels


def softened(image: Image.Image, radius: float) -> Image.Image:
    """Blurred, without the dark edge that transparent black would give."""
    soft = image.convert("RGBa").filter(ImageFilter.GaussianBlur(radius))
    return soft.convert("RGBA")


def _over(below: Image.Image | None, image: Image.Image, times: int) -> Image.Image:
    result = below or Image.new("RGBA", image.size, (0, 0, 0, 0))
    for _ in range(times):
        result = Image.alpha_composite(result, image)
    return result
