"""Plans without a language model: reads simple requests with patterns."""

import re
from collections.abc import Callable
from typing import Any

import numpy as np

from ..analysis.embed import Embedder
from ..edl import Aspect, Framing
from .cutter import Footage, Pace, Weights, covered, cut, keep_score, length, needs
from .forms import AMOUNT_KINDS, Amount, Ask, Beat, Direction, Draft, Part, choice_of
from .moments import Moment, plain

PACE_WORDS: list[tuple[str, Pace]] = [
    (r"\b(frantic|hyper|hype|viral|super fast|very fast|as fast as|top youtuber)\b", "frantic"),
    (r"\b(fast(er)?|tight(er)?|snappy|energetic|quick(er)?|punchy|"
     r"youtuber|gaming|gamer|gameplay)\b", "fast"),
    (r"\b(relaxed|calm|slow(er)?|gentle|breath(e|ing)?|loose(r)?)\b", "relaxed"),
]
SHORT_FORM = re.compile(r"\b(shorts?|tiktok|reels?)\b", re.I)
PRESETS: list[tuple[str, str, Pace, Weights, float]] = [
    ("Clear story", "Keeps what the video is about and its order.", "natural",
     Weights(story=2, action=0.5), 1.0),
    ("High energy", "Prefers loud, lively and moving moments, with tight pauses.", "fast",
     Weights(action=2, emotion=2, humor=2, story=0.5), 0.75),
    ("Short and dense", "Only the strongest moments, for people in a hurry.", "fast",
     Weights(story=2, novelty=2), 0.5),
]  # fmt: skip


def asked_length(text: str) -> float | None:
    if m := re.search(r"\b(\d{1,2}):(\d{2})\b", text):
        return int(m[1]) * 60 + int(m[2])
    number = r"(\d+(?:\.\d+)?)[\s-]*"
    if m := re.search(number + r"(?:min(?:ute)?s?|m)\b", text, re.I):
        more = re.search(r"(\d+)\s*(?:s|sec(?:ond)?s?)\b", text[m.end() :], re.I)
        return float(m[1]) * 60 + (float(more[1]) if more else 0)
    if m := re.search(number + r"(?:s|sec(?:ond)?s?)\b", text, re.I):
        return float(m[1])
    return None


def named_parts(
    text: str, footage: Footage, embedder: Embedder, verbs: str
) -> tuple[list[int], list[str]]:
    """Moments named by phrases such as 'remove the part about the exam'."""
    pattern = (
        rf"\b(?:{verbs})\b\s+(?:out\s+)?(?:(?:the|all|any|every)\s+)?(?:(?:part|bit|section)s?\s+)?"
        r"(?:(?:where|when|about|with|on)\s+)?(?:(?:the|a|an|my|our)\s+)?([^.,;]+)"
    )
    found: list[int] = []
    missing: list[str] = []
    for m in re.finditer(pattern, text, re.I):
        phrase = re.split(r"\b(?:and|but|to|under)\b", m[1])[0].strip()
        if len(plain(phrase)) < 1 or re.search(
            r"\b(silen|paus|gap|filler|short|small talk|nothing|best|it\b)", phrase
        ):
            continue
        close = footage.vectors @ embedder.embed([phrase])[0]
        said = [
            i
            for i, x in enumerate(footage.moments)
            if x.transcript and (close[i] > 0.5 or phrase.lower() in x.transcript.lower())
        ]
        found += said
        if not said:
            missing.append(phrase)
    return sorted(set(found)), missing


def by_rules(ask: Ask, footage: Footage, embedder: Embedder) -> Draft:
    text = f"{ask.request} {ask.answer}"
    seconds = footage.total / footage.fps
    before = ask.previous
    target = asked_length(text) if not ask.scope else None
    if target is None and SHORT_FORM.search(text) and not ask.scope:
        target = 60.0
    if target is None and before and not ask.scope:
        target = before.target_seconds
        if re.search(r"\b(shorter|less long)\b", text, re.I):
            target = (target or seconds) * 0.7
        elif target and re.search(r"\blonger\b", text, re.I):
            target *= 1.4
    if target is not None:
        target = max(3.0, target) if target < seconds else None
    pace: Pace | None = next(
        (p for w, p in PACE_WORDS if re.search(w, about_the_cut(text), re.I)), None
    )
    pace = pace or (before.pace if before else None)
    part = None if ask.scope else asked_part(text, footage, ask.finished)
    if part:
        target = None
    wants = asked_kinds(ask, text)
    remove, no_cut = named_parts(
        text, footage, embedder, "remove|cut|drop|delete|skip|without|lose"
    )
    speed_up, no_speed = named_parts(text, footage, embedder, "speed up|fast.?forward|time.?lapse")
    if re.search(rf"\b({FASTER})\b[^.,;]*\b(boring|quiet|silent|slow|empty|dead)", text, re.I):
        no_speed = []
        speed_up = [
            i
            for i, m in enumerate(footage.moments)
            if not m.transcript and m.end - m.start >= 2 and m.scores.action <= 0.8
        ]
    slow_down, no_slow = named_parts(
        text, footage, embedder, r"slow down|slow.?mo(?:tion)?(?:\s+(?:on|for|when|in|at))?"
    )
    keep, no_keep = named_parts(text, footage, embedder, "keep|include|focus on|only|leave in")
    if before and not ask.avoid:
        speed_up, slow_down = speed_up or before.speed_up, slow_down or before.slow_down
        remove = sorted({*before.remove, *remove} - set(keep))
        keep = sorted({*before.keep, *keep} - set(remove))
    remove = sorted(set(remove) - set(keep))
    closures = needs(footage.moments)
    keep = [i for i in keep if not closures[i] & set(remove)]
    presets = PRESETS if ask.count == 3 else PRESETS[:1]
    if ask.avoid and ask.count == 1:
        names = [p[0] for p in PRESETS]
        last = names.index(before.name) if before and before.name in names else 0
        presets = [PRESETS[(last + 1) % len(PRESETS)]]
    directions = []
    for name, summary, usual, weights, share in presets:
        aim = target
        if aim is None and share < 1 and not ask.scope:
            aim = max(3.0, round(seconds * share))
        d = Direction(
            name=name, summary=summary, pace=pace or usual, target_seconds=aim, keep=keep,
            remove=remove, open_on=None, weights=weights, beats=[], assumptions=[],
            speed_up=speed_up, slow_down=slow_down, part=part, mood=asked_mood(text),
            caption_style=asked_style(text), caption_language=None, **wants,
        )  # fmt: skip
        missing = [*no_cut, *no_keep, *no_speed, *no_slow] if d.cut else []
        told = _assumptions(ask, d, footage.moments, missing)
        directions.append(
            d.model_copy(update={"beats": rule_beats(footage, d), "assumptions": told})
        )
    return Draft(
        audience="", platform="Short-form" if SHORT_FORM.search(text) else "", tone="",
        question=None, not_possible=_not_available(ask.request), directions=directions,
    )  # fmt: skip


def _times(numbers: list[int], moments: list[Moment]) -> str:
    shown = [length(moments[i].start) for i in numbers[:6]]
    return ", ".join(shown) + (f" and {len(numbers) - 6} more" if len(numbers) > 6 else "")


def _assumptions(ask: Ask, d: Direction, moments: list[Moment], missing: list[str]) -> list[str]:
    result = [f'Nothing in the recording matches "{m}".' for m in missing[:3]]
    if ask.scope:
        result.append("Nothing outside your selection changes.")
    elif d.part:
        a, b = length(d.part.start), length(d.part.end)
        result.append(f"Only the recording from {a} to {b} changes.")
    elif not d.cut:
        result.append("The cut stays exactly as it is.")
    elif d.target_seconds is None:
        result.append("You named no length, so only pauses, repeats and small talk go.")
    if d.keep:
        result.append(f"Kept because you named it: {_times(d.keep, moments)}.")
    if d.remove:
        result.append(f"Removed because you named it: {_times(d.remove, moments)}.")
    return result


def _not_available(request: str) -> list[str]:
    kinds = {
        "Translations without a language model": r"translat|subtitles? in (?!the\b)\w+",
        "Text or effects behind a person": r"behind (me|him|her|them|the (player|person|speaker))",
    }
    return [f"{k} are not available yet." for k, w in kinds.items() if re.search(w, request, re.I)]


# --- which edits a request asks for ---

KIND_WORDS: dict[str, str] = {
    "zooms": r"zoom(s|ing|ed)?|punch.?ins?|camera moves?",
    "captions": r"captions?|subtitles?|subs",
    "sounds": r"sfx|sound effects?|sounds?(?! track)|whoosh(es)?",
    "music": r"music|songs?|soundtrack|beat",
    "effects": r"(?<!sound )effects?|vfx|transitions?|shakes?|flash(es)?|glow|vignette",
}
CUT_WORDS = (
    r"\b(cut|cuts|trim|short(er|en)?|tight(er|en)?|paus(e|es)|silen(ce|ces|t)|gaps?|filler|remove|"
    r"delete|drop|skip|keep|only|min(ute)?s?|sec(ond)?s?|fast(er)?|slow(er)?|relaxed|boring|"
    r"speed|time.?lapse|long(er)?|highlights?|best (parts|moments))\b"
)
WHOLE = (
    r"\b(edit|video|vlog|youtube|tutorial|engaging|fun|funny|exciting|polish(ed)?|hype|cinematic|"
    r"professional|everything|full|complete|montage|tiktok|reels?|shorts?|epic|energetic)\b"
)
FASTER = r"speed up|fast.?forward|time.?lapse"
STRONG = r"\b(lots? of|many|more|heavy|strong|intense|crazy|epic|hype|energetic|frantic|big)\b"
LIGHT = r"\b(few|light|subtle|some|a little|a bit of|gentle|quiet|calm|minimal|small)\b"


def _amount(clause: str, names: str) -> Amount:
    if re.search(rf"\b(no|without|remove|delete|drop|turn off|rid of|zero)\b.*({names})", clause):
        return "none"
    if re.search(rf"\b(less|fewer|halve|half|reduce|quieter|tone down)\b.*({names})", clause):
        return "less"
    if re.search(rf"({names}).*\b(less|quieter|softer|down)\b", clause):
        return "less"
    if re.search(STRONG, clause):
        return "strong"
    return "light" if re.search(LIGHT, clause) else "medium"


def _clauses(text: str) -> list[tuple[str, dict[str, str]]]:
    """Parts of a request, each with the kinds of edit it names."""
    parts = re.split(r"[.;,]|\b(?:and|but|with|then|plus)\b|(?=\bwithout\b)", text.lower())
    return [
        (p, {k: w for k, w in KIND_WORDS.items() if re.search(rf"\b({w})\b", p)}) for p in parts
    ]


def about_the_cut(text: str) -> str:
    """The request without what it says about zooms, captions, sounds, music and effects."""
    return " ".join(part for part, named in _clauses(text) if not named)


def asked_kinds(ask: Ask, text: str) -> dict[str, Any]:
    """Whether to cut, and how much of everything else, from the words of the request."""
    found: dict[str, Any] = dict.fromkeys(AMOUNT_KINDS, "keep")
    listed: Amount = "medium"
    for clause, named in _clauses(text):
        for kind, names in named.items():
            found[kind] = _amount(clause, names)
            alone = re.fullmatch(rf"\W*({names})\W*", clause)
            if alone and listed in ("strong", "light"):  # "lots of zooms, sounds and effects"
                found[kind] = listed
        listed = next((found[k] for k in named), listed)
    aspect, layout = asked_shape(text)
    if ask.scope:
        aspect = None
    named_any = any(v != "keep" for v in found.values()) or aspect is not None
    other = about_the_cut(text)
    cut = not named_any or bool(re.search(CUT_WORDS, other) or asked_length(text))
    if re.search(WHOLE, other) and not ask.scope:
        # A finished video was asked for, not one change.
        cut = True
        usual: Amount = "light"
        if re.search(STRONG, other):
            usual = "strong"
        elif not re.search(r"\b(calm|relaxed|simple|minimal|clean|gentle)\b", other):
            usual = "medium"
        if not re.search(r"\bonly\b", text, re.I):
            found = {k: usual if v == "keep" else v for k, v in found.items()}
    if ask.mode == "reframe":
        aspect = aspect or "9:16"
    return {"cut": cut, "aspect": aspect, "layout": layout, **found}


SHAPES: list[tuple[str, Aspect]] = [
    (r"\b(9:16|9 by 16|vertical|portrait|upright)\b", "9:16"),
    (r"\b(1:1|square)\b", "1:1"),
    (r"\b(4:5|4 by 5)\b", "4:5"),
    (r"\b(16:9|horizontal|landscape|widescreen)\b", "16:9"),
    (r"\b(original (shape|format|aspect)|not (vertical|square))\b", "source"),
]
LAYOUTS: list[tuple[str, Framing]] = [
    (r"\b(face ?cam|camera|webcam)\b[^.;]*\b(above|on top|over)\b", "stack"),
    (r"\bsplit(.?screen)?\b|\bone above the other\b", "split"),
    (r"\bpicture.in.picture\b|\bpip\b", "pip"),
    (r"\bblurred\b|\bwhole picture\b|\bwithout cropping\b", "fill"),
]


def asked_shape(text: str) -> tuple[Aspect | None, Framing | None]:
    """The shape of the picture and the layout a request names."""
    shape = next((a for w, a in reversed(SHAPES) if re.search(w, text, re.I)), None)
    if shape is None and SHORT_FORM.search(text):
        shape = "9:16"
    layout = next((x for w, x in LAYOUTS if re.search(w, text, re.I)), None)
    return shape, layout if shape not in (None, "source") else None


def asked_mood(text: str) -> str:
    moods = (
        r"calm|sad|dark|epic|playful|funny|tense|bright|happy|groovy|driving|energetic|hype|"
        r"cinematic|relaxed|dramatic|emotional|chill|upbeat"
    )
    like = {
        "happy": "bright", "upbeat": "bright", "funny": "playful", "groovy": "groove",
        "energetic": "driving", "hype": "driving", "cinematic": "epic", "dramatic": "tense",
        "emotional": "sad", "chill": "calm", "relaxed": "calm",
    }  # fmt: skip
    said = dict.fromkeys(m.lower() for m in re.findall(rf"\b({moods})\b", text, re.I))
    return " ".join(dict.fromkeys(like.get(m, m) for m in said))


def asked_style(text: str) -> Any:
    if re.search(r"\b(word by word|(one|single) word( at a time)?)\b", text, re.I):
        return "word"
    names = "clean|pop|karaoke|boxed|comic|minimal|impact|neon"
    found = re.search(rf"\b({names})\b[^.;]*\bcaption", text, re.I)
    found = found or re.search(
        rf"\b(?:captions?|subtitles?)\b[^.;]*\b({names})\b", text, re.I
    )
    return found[1].lower() if found else None


WHERE = r"\b(in|on|for|to|of|at)\s+(the\s+)?"
CLOCK = r"(\d{1,2}):(\d{2})"


def asked_part(
    text: str, footage: Footage, finished: Callable[[float], float | None] | None
) -> Part | None:
    """ "The intro", "the last 20 seconds" or "from 1:00 to 2:00", as times in the recording."""
    whole = footage.total / footage.fps
    times = np.arange(0, whole, 0.1)
    shown = [finished(float(t)) if finished else float(t) for t in times]
    end = max((x for x in shown if x is not None), default=whole)

    def source(at: float) -> float:
        """The recording time that is shown at a time of the finished video."""
        return next(
            (float(t) for t, x in zip(times, shown, strict=True) if x is not None and x >= at),
            whole,
        )

    edge = min(30.0, max(5.0, 0.12 * end))
    number = r"(\d+)\s*(s|sec|seconds?|m|min|minutes?)\b"
    span: tuple[float, float] | None = None
    if m := re.search(rf"{CLOCK}\s*(?:to|-|–|and|until|till)\s*{CLOCK}", text):
        span = int(m[1]) * 60 + int(m[2]), int(m[3]) * 60 + int(m[4])
    elif m := re.search(rf"\b(first|last|opening|final)\s+{number}", text, re.I):
        size = float(m[2]) * (60 if m[3].lower().startswith("m") else 1)
        first = m[1].lower() in ("first", "opening")
        span = (0, size) if first else (max(0, end - size), end)
    elif re.search(rf"{WHERE}(intro|opening|beginning|start)\b", text, re.I):
        span = 0, edge
    elif re.search(rf"{WHERE}(outro|ending|end)\b", text, re.I):
        span = end - edge, end
    if span is None or span[1] - span[0] < 0.5 or span[0] >= end:
        return None
    until = max(
        (float(t) for t, x in zip(times, shown, strict=True) if x is not None and x < span[1]),
        default=whole,
    )
    return Part(start=round(source(span[0]), 2), end=round(until + 0.1, 2))


def rule_beats(footage: Footage, d: Direction) -> list[Beat]:
    """Up to four parts of similar length, each named by its most important sentence."""
    ops = cut(footage, choice_of(d))
    kept = [
        i for i, m in enumerate(footage.moments) if m.transcript and not covered(footage, i, ops)
    ]
    if not kept:
        return []
    beats = []
    for part in np.array_split(np.array(kept), min(4, len(kept))):
        best = max(part, key=lambda i: keep_score(footage.moments[i], d.weights))
        text = footage.moments[best].transcript or ""
        title = text if len(text) <= 70 else text[:67].rsplit(" ", 1)[0] + "..."
        beats.append(Beat(title=title, first=int(part[0]), last=int(part[-1])))
    return beats
