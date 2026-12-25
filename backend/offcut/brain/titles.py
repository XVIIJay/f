"""Captions: how speech is split into lines, spelled, emphasised and placed."""

import math
import re
from dataclasses import dataclass

from ..compiler import is_kept
from ..edl import EditOp, OpType
from ..media.look import edges, panes_at
from .arrange import Line, Work
from .cutter import length
from .events import Scene
from .forms import (
    Amount,
)
from .moments import plain

RUDE = re.compile(
    r"^(fuck\w*|motherfuck\w*|shit\w*|bullshit|bitch\w*|asshole\w*|bastards?|cunts?|dick(head)?s?"
    r"|damn(ed|it)?|goddamn|piss(ed)?|slut\w*|whore\w*)$"
)
PHRASE_CHARS = 38
PHRASE_WORDS = 7
READING = 20.0  # characters per second
EARLY = 0.4  # seconds a caption may appear before its first word, when nothing else is shown
BORROW = 0.12  # seconds it may take from the caption before it


@dataclass
class Phrase:
    words: list[int]
    texts: list[str]
    a: int  # frames
    b: int


def _continues(text: str) -> bool:
    """Speech recognition gives "institute-wide" as "institute" and "-wide"."""
    return bool(re.match(r"-\w", text))


def phrases(s: Scene, dictionary: dict[str, str]) -> list[Phrase]:
    """Captions for all speech, also for what is cut out, so restored footage has captions."""
    f, fps = s.footage, s.fps
    shots = s.shots()

    def shot(i: int) -> int:
        middle = (f.words[i].start + f.words[i].end) / 2 * fps
        return next((n for n, (a, b) in enumerate(shots) if a <= middle < b), -1)

    groups: list[list[int]] = []
    for i, w in enumerate(f.words):
        if s.scope and not any(a <= w.start * fps < b for a, b in s.scope):
            continue
        last = groups[-1] if groups else []
        before = f.words[last[-1]] if last else None
        size = sum(len(f.words[j].text) + 1 for j in last)
        if last and last[-1] == i - 1 and _continues(w.text):
            last.append(i)
            continue
        if (
            before is None
            or last[-1] != i - 1
            or w.start - before.end > 0.6
            or re.search(r"[.?!…]$", before.text)
            or (re.search(r"[,;:]$", before.text) and size > PHRASE_CHARS * 0.55)
            or size + len(w.text) > PHRASE_CHARS
            or len(last) >= PHRASE_WORDS
            or shot(i) != shot(last[-1])
        ):
            groups.append([])
        groups[-1].append(i)
    # One word alone flashes by; it reads better with its neighbour.
    merged: list[list[int]] = []
    for g in groups:
        close = merged and f.words[g[0]].start - f.words[merged[-1][-1]].end < 0.4
        text = " ".join(f.words[i].text for i in [*(merged[-1] if merged else []), *g])
        ends = merged and re.search(r"[.?!…]$", f.words[merged[-1][-1]].text)
        same = merged and shot(g[0]) == shot(merged[-1][-1])
        short = merged and min(len(g), len(merged[-1])) == 1
        if close and same and short and not ends and len(text) <= PHRASE_CHARS + 6:
            merged[-1] += g
        else:
            merged.append(g)
    result: list[Phrase] = []
    for n, g in enumerate(merged):
        texts = spell([f.words[i].text for i in g], dictionary)
        a = max(0, round(f.words[g[0]].start * fps) - 1, result[-1].b if result else 0)
        after: float = s.footage.total
        if n + 1 < len(merged):
            after = f.words[merged[n + 1][0]].start * fps - 1
        say = f.words[g[-1]].end * fps
        # Long enough to read, as far as the next caption leaves room.
        need = a + len(" ".join(texts)) / (READING - 2) * fps
        b = round(min(max(say + 0.25 * fps, need), after, s.footage.total))
        if b - a >= 2:
            result.append(Phrase(g, texts, a, b))
    for earlier, p in zip([None, *result], result, strict=False):
        # Said too fast to read: appear a little before the first word.
        want = p.b - len(" ".join(p.texts)) / (READING - 1) * fps
        if p.a <= want:
            continue
        free = max(0.0, p.a - EARLY * fps)
        if earlier:
            read = earlier.a + len(" ".join(earlier.texts)) / (READING - 1) * fps
            free = max(free, min(earlier.b, max(read, earlier.b - BORROW * fps)))
        p.a = min(p.a, math.ceil(max(want, free)))
        if earlier:
            earlier.b = min(earlier.b, p.a)
    return result


def spell(texts: list[str], dictionary: dict[str, str]) -> list[str]:
    """Names and special words as the user wants them written."""
    if not dictionary:
        return texts
    result: list[str] = list(texts)
    said = [" ".join(plain(t)) for t in texts]
    for heard, written in dictionary.items():
        parts = [" ".join(plain(p)) for p in heard.split()]
        for i in range(len(texts) - len(parts) + 1):
            if parts and said[i : i + len(parts)] == parts:
                tail = re.search(r"[^\w]*$", result[i + len(parts) - 1])
                result[i] = written + (tail[0] if tail else "")
                for k in range(1, len(parts)):
                    result[i + k] = ""
    return result


def _reframed(s: Scene, a: int, b: int) -> dict[str, float]:
    """The same as _place, where the picture is arranged in another shape."""
    plan, p = s.plan, s.places
    low, high = edges(plan.height / plan.width)
    areas = {"bottom": (high - 0.13, high), "top": (low, low + 0.13), "middle": (0.44, 0.56)}
    count, hits = 0, dict.fromkeys(areas, 0)
    for f in range(a, b, max(1, round(p.interval * s.fps))):
        out = plan.output(f)
        layer = next(
            (x for x in plan.layers if x.type == "reframe" and x.start <= out < x.end), None
        )
        faces = p.faces[min(len(p.faces) - 1, round(f / s.fps / p.interval))] if p.faces else []
        if layer is None or not is_kept(plan.segments, f):
            continue
        count += 1
        spans = [
            (pane.to[1] + (y - pane.of[1]) / pane.of[3] * pane.to[3], h / pane.of[3] * pane.to[3])
            for pane in panes_at(layer.params, out - layer.start)
            for x, y, w, h in faces
            if not pane.soft and pane.of[0] < x + w / 2 < pane.of[0] + pane.of[2]
        ]
        for name, (top, bottom) in areas.items():
            hits[name] += any(y < bottom and y + h > top for y, h in spans)
    return {name: n / max(1, count) for name, n in hits.items()}


def _place(s: Scene, a: int, b: int) -> dict[str, float]:
    """How much of each caption area is taken by faces or fixed displays."""
    if any(x.type == "reframe" for x in s.plan.layers):
        return _reframed(s, a, b)
    p = s.places
    lo = int(a / s.fps / p.interval)
    samples = p.faces[lo : int(b / s.fps / p.interval) + 2]
    taken = {}
    for name, (top, bottom) in {"bottom": (0.78, 0.92), "top": (0.07, 0.21)}.items():
        faces = sum(
            any(y < bottom and y + h > top and x < 0.85 and x + w > 0.15 for x, y, w, h in f)
            for f in samples
        )
        fixed = any(top * 9 < r + 0.7 and bottom * 9 > r + 0.3 and 3 <= c <= 12 for c, r in p.fixed)
        taken[name] = faces / max(1, len(samples)) + fixed
    return taken


def caption_ops(
    w: Work, lines: dict[int, Line], amount: Amount, found: list[Phrase]
) -> list[EditOp]:
    s, f = w.scene, w.scene.footage
    ops: list[EditOp] = []
    place = "bottom"
    since = -1e9
    for n, p in enumerate(found):
        taken = _place(s, p.a, p.b)
        other = min((k for k in taken if k != place), key=lambda k: taken[k])
        # Captions that jump around are hard to read, so they move only for a good reason.
        if taken[place] > 0.3 and taken[other] < taken[place] - 0.2:
            place, since = other, p.a / s.fps
        elif place != "bottom" and taken["bottom"] <= 0.05 and p.a / s.fps - since > 5:
            place = "bottom"
        line = lines.get(n)
        start = p.a / s.fps
        strong = set(line.strong if line else ()) if amount != "light" else set()
        if line and line.translation and w.language:
            texts = line.translation.split() or p.texts
            total, at, words = sum(len(t) + 1 for t in texts), 0, []
            begin, end = f.words[p.words[0]].start, f.words[p.words[-1]].end
            for i, t in enumerate(texts[:40]):
                x = begin + (end - begin) * at / total
                at += len(t) + 1
                words.append((i, t, x, begin + (end - begin) * at / total))
        else:
            words = [
                (i, t, f.words[j].start, f.words[j].end)
                for i, (j, t) in enumerate(zip(p.words, p.texts, strict=True))
                if t
            ]
            for n in range(len(words) - 1, 0, -1):
                if _continues(words[n][1]):
                    (i, t, x, _), (_, rest, _, y) = words[n - 1], words[n]
                    words[n - 1 : n + 1] = [(i, t + rest, x, y)]
        entries = [
            {
                "text": t[:100],
                "startMs": max(0, round((x - start) * 1000)),
                "endMs": max(1, round((y - start) * 1000)),
                "strong": i in strong,
                "rude": bool(RUDE.match("".join(plain(t)))),
            }
            for i, t, x, y in words
        ]
        if not entries:
            continue
        reason = f"Caption for what is said at {length(start)}"
        if place != "bottom":
            where = "at the top" if place == "top" else "in the middle"
            reason += f"; {where} because something is in the way below"
        params = {"words": entries, "place": place}
        ops.append(w.op(OpType.CAPTION, p.a, p.b, params, reason, 0.9))
    return ops
