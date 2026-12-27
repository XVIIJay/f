"""A few large decorated words. The layout and the movement are the same numbers as in
web/src/player/bigtext.ts; fixtures/polish-cases.json tests both.
"""

import functools
import itertools
import re
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw

from .captions import Motion, Sprite, _font, measure_with, premultiplied, right_to_left, softened
from .look import ease, edges

WIDEST = 0.86  # shares of the frame
TALLEST = 0.44
LARGEST = 0.32  # letter size, share of the shorter side
LINE = 0.98  # line height, in letter sizes
CAPS = 0.86  # baseline below the top of a line
MOST_LINES = 3
CAPTIONS = 0.18  # height kept free for captions
JOINED = r"[^\u0020-\u052f\u1e00-\u206f\u20a0-\u20bf]"
LEAVES = 0.16  # seconds


@dataclass(frozen=True)
class Design:
    font: str
    fills: tuple[tuple[str, str], ...]  # colour at the top and the bottom, for every line in turn
    edge: str
    outline: float  # in letter sizes
    depth: float  # how far the edge reaches down
    glow: str
    shine: float  # strength of the glow
    capitals: bool = True


DESIGNS = {
    "sticker": Design("LuckiestGuy-Regular", (("#fffcd6", "#ffe25e"), ("#dcffe2", "#6fe58d")),
                      "#122218", 0.11, 0.06, "#000000", 0.7),
    "frost": Design("TitanOne-Regular", (("#f4feff", "#63cbe2"),),
                    "#124a5a", 0.045, 0.09, "#7ff0ff", 0.8),
    "candy": Design("Baloo2-ExtraBold", (("#ffeafc", "#ff86e2"),),
                    "#7c2370", 0.05, 0.07, "#ff9cf0", 0.6, False),
    "gold": Design("Anton-Regular", (("#fff8d0", "#f2a91f"),),
                   "#4d2c05", 0.045, 0.07, "#ffc24a", 0.6),
    "alert": Design("LuckiestGuy-Regular", (("#ff9a8c", "#e2170f"), ("#ffffff", "#ffd9d5")),
                    "#2b0503", 0.1, 0.06, "#ff3b2f", 0.6),
    "neon": Design("Baloo2-ExtraBold", (("#ffffff", "#e2fbff"),),
                   "#0b7fd0", 0.02, 0, "#28d7ff", 1.0, False),
}  # fmt: skip


@dataclass(frozen=True)
class Letter:
    text: str
    x: float  # left edge and baseline, in pixels of the frame
    y: float
    line: int


@dataclass(frozen=True)
class BigLayout:
    size: float
    letters: tuple[Letter, ...]
    lines: int
    centre: tuple[float, float]


def design_font(text: str, design: Design) -> str:
    """Decorated fonts have few letters, so other alphabets get a font that has them."""
    if re.search(r"[\u0600-\u06ff\u0750-\u077f\ufb50-\ufeff]", text):
        return "NotoSansArabic-Bold"
    if re.search(r"[\u0590-\u05ff]", text):
        return "NotoSansHebrew-Bold"
    if re.search(r"[\u0250-\u1dff]", text):
        return "NotoSans-Bold"
    return "Baloo2-ExtraBold" if re.search(r"[\u0100-\u024f]", text) else design.font


def big_layout(
    text: str, measure: Callable[[str], float], width: int, height: int, size: float, place: str
) -> BigLayout:
    """The arrangement in one to three lines that allows the largest letters."""
    words = text.split()
    found: list[tuple[float, list[str]]] = []  # the most even lines, for each number of lines
    for count in range(1, min(MOST_LINES, len(words)) + 1):
        options = []
        for cuts in itertools.combinations(range(1, len(words)), count - 1):
            ends = [0, *cuts, len(words)]
            rows = [" ".join(words[a:b]) for a, b in itertools.pairwise(ends)]
            options.append((max(measure(r) for r in rows), rows))
        longest, rows = min(options, key=lambda x: x[0])
        fits = min(WIDEST * width / longest, TALLEST * height / (LINE * count))
        letter = min(LARGEST * min(width, height), fits)
        found.append((letter, rows))
    largest = max(letter for letter, _ in found)
    letter, rows = next(x for x in found if x[0] >= 0.97 * largest)
    letter *= size
    tall = LINE * letter * len(rows)
    highest, lowest = edges(height / width)
    top = {
        "top": highest * height,
        "middle": 0.44 * height - tall / 2,
        "bottom": (lowest - CAPTIONS) * height - tall,
    }[place]
    # Joined and right-to-left scripts change shape when they are taken apart.
    whole = right_to_left(text) or bool(re.search(JOINED, text))
    letters = []
    for n, row in enumerate(rows):
        left = (width - measure(row) * letter) / 2
        y = top + (n * LINE + CAPS) * letter
        parts = [row] if whole else list(row)
        for i, part in enumerate(parts):
            if part != " ":
                letters.append(Letter(part, left + measure("".join(parts[:i])) * letter, y, n))
    return BigLayout(letter, tuple(letters), len(rows), (width / 2, top + tall / 2))


def pieces(plan: BigLayout, enter: str) -> list[list[Letter]]:
    """What moves on its own."""
    if enter == "letters":
        return [[x] for x in plan.letters]
    if enter == "drop":
        return [[x for x in plan.letters if x.line == n] for n in range(plan.lines)]
    return [list(plan.letters)]


def big_motion(enter: str, i: int, count: int, k: int, length: int, fps: float) -> Motion:
    """Movement of piece i of `count`, k frames after the words appear. Still in between."""
    t = (k + 1) / fps
    dx = dy = turn = blur = 0.0
    scale = opacity = 1.0
    if enter == "letters":
        t = (t - i * min(0.03, 0.45 / count)) / 0.26
        if t <= 0:
            return Motion(opacity=0)
        if t < 1:
            left = 1 - ease("snappy", t)
            dy, turn, blur = 0.75 * left, (10 if i % 2 else -10) * left, 0.05 * left
            scale, opacity = 0.5 + 0.5 * ease("spring", t), min(1.0, 3 * t)
    elif enter == "slam":
        t /= 0.13
        if t < 1:
            scale, blur, opacity = 1 + 1.3 * (1 - t) ** 2, 0.1 * (1 - t), min(1.0, 2 * t)
        elif t < 3:  # it shakes when it lands
            dx = 0.035 * (3 - t) / 2 * (1 if int(t * 4) % 2 else -1)
            dy = 0.025 * (3 - t) / 2 * (1 if int(t * 3) % 2 else -1)
    else:
        t /= 0.3
        if t < 1:
            left = 1 - ease("snappy", t)
            down = enter == "drop" and (i == 0)
            dy, blur, opacity = (-1.5 if down else 1.5) * left, 0.22 * left, min(1.0, 2.5 * t)
    over = 1 - (length - k) / max(1, min(LEAVES * fps, length / 3))
    if over > 0:
        opacity *= 1 - over
        scale *= 1 - 0.12 * over
        blur += 0.12 * over
    return Motion(dx, dy, scale, turn, blur, opacity)


def drift(k: int, length: int) -> float:
    """The words grow slowly for as long as they are there."""
    return 1 + 0.05 * k / max(1, length)


def _rgb(colour: str) -> tuple[int, int, int]:
    return int(colour[1:3], 16), int(colour[3:5], 16), int(colour[5:7], 16)


def shown(text: str, design: Design) -> str:
    text = " ".join(text.split())
    return text.upper() if design.capitals else text


@functools.lru_cache(maxsize=4)
def plan_for(
    text: str, name: str, width: int, height: int, size: float, place: str
) -> tuple[BigLayout, str]:
    design = DESIGNS[name]
    text = shown(text, design)
    font = design_font(text, design)
    return big_layout(text, measure_with(font), width, height, size, place), font


@functools.lru_cache(maxsize=96)
def paint(
    letters: tuple[Letter, ...], name: str, font_name: str, size: float
) -> tuple[Sprite, Sprite]:
    """The edge with its glow, and the letters that lie on it."""
    d, font = DESIGNS[name], _font(font_name, size)
    boxes = [font.getbbox(x.text, anchor="ls") for x in letters]
    room = size * (d.outline + d.depth + 0.4)
    x0 = int(min(x.x + b[0] for x, b in zip(letters, boxes, strict=True)) - room) & ~1
    y0 = int(min(x.y + b[1] for x, b in zip(letters, boxes, strict=True)) - room) & ~1
    x1 = int(max(x.x + b[2] for x, b in zip(letters, boxes, strict=True)) + room) + 2
    y1 = int(max(x.y + b[3] for x, b in zip(letters, boxes, strict=True)) + room) + 2
    area = (x1 - x0, y1 - y0)

    def drawn(colour: str, outline: float, down: float = 0.0) -> Image.Image:
        image = Image.new("RGBA", area, (*_rgb(colour), 0))
        draw = ImageDraw.Draw(image)
        for x in letters:
            draw.text((x.x - x0, x.y - y0 + down), x.text, font=font, anchor="ls", fill=colour,
                      stroke_width=outline * size)  # fmt: skip
        return image

    under = softened(drawn(d.glow, d.outline, d.depth * size), 0.11 * size)
    if d.shine < 1:
        under.putalpha(under.getchannel("A").point(lambda v: int(v * d.shine)))
    if not d.depth:  # light, not a shadow
        under = Image.alpha_composite(under, softened(drawn(d.glow, 0.02), 0.04 * size))
    steps = max(1, round(d.depth * size / 2))
    for n in range(steps, -1, -1):
        under = Image.alpha_composite(under, drawn(d.edge, d.outline, d.depth * size * n / steps))
    over = Image.new("RGBA", area, (0, 0, 0, 0))
    for line in sorted({x.line for x in letters}):
        row = [x for x in letters if x.line == line]
        mask = Image.new("L", area, 0)
        for x in row:
            at = x.x - x0, x.y - y0
            ImageDraw.Draw(mask).text(at, x.text, font=font, anchor="ls", fill=255)
        high, low = (np.array(_rgb(c), np.float32) for c in d.fills[line % len(d.fills)])
        # From the top of the capitals to the baseline.
        top = row[0].y - y0 - 0.72 * size
        down = np.clip((np.arange(area[1]) + 0.5 - top) / (0.72 * size), 0, 1)
        shade = (high + (low - high) * down[:, None] + 0.5).astype(np.uint8)
        fill = Image.fromarray(np.broadcast_to(shade[:, None], (*area[::-1], 3)).copy())
        over.paste(fill, mask=mask)
    return Sprite(premultiplied(under), x0, y0), Sprite(premultiplied(over), x0, y0)

