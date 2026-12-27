"""The moment graph: what happens when, how much it matters, and what it depends on."""

import difflib
import itertools
import re
from typing import Literal

import numpy as np
from pydantic import Field

from ..analysis.audio import HOP_SECONDS, AudioAnalysis
from ..analysis.transcribe import Word
from ..analysis.vision import PictureAnalysis
from ..edl import Model

Kind = Literal[
    "hook", "setup", "action", "payoff", "joke", "reaction", "fail",
    "explain", "transition", "filler", "dead",
]  # fmt: skip

# Room left between words and a cut. A soft "s" at the end of a word looks like silence, and word
# times are often a little short, so less than this clips words.
TAIL, LEAD = 0.25, 0.15
SENTENCE_GAP = 3.0  # a pause this long ends a moment even in the middle of a sentence
LONG_MOMENT = 14.0
WORDLESS = 3.0  # a gap this long is a moment of its own
WORDLESS_PIECE = 8.0  # and longer ones are split, so that action can be told from waiting
FILLER_WORDS = {"um", "uh", "uhm", "erm", "er", "mm", "hmm", "mhm"}
SMALL_TALK = FILLER_WORDS | {"ok", "okay", "so", "right", "yeah", "well", "now", "and", "but"}
EXCLAMATIONS = re.compile(r"\b(wow|whoa|oh my|no way|what the|yes+|let'?s go|oh no)\b", re.I)


class Scores(Model):
    action: float = Field(ge=0, le=1)
    emotion: float = Field(ge=0, le=1)
    humor: float = Field(ge=0, le=1)
    story: float = Field(ge=0, le=1)
    clarity: float = Field(ge=0, le=1)
    novelty: float = Field(ge=0, le=1)


class Evidence(Model):
    source: str
    detail: str
    confidence: float = Field(ge=0, le=1)


class Moment(Model):
    id: str
    start_ms: int
    end_ms: int
    kind: Kind
    scores: Scores
    evidence: list[Evidence]
    depends_on: list[str]
    transcript: str | None = None
    subjects: list[str] = Field(default=[])

    @property
    def start(self) -> float:
        return self.start_ms / 1000

    @property
    def end(self) -> float:
        return self.end_ms / 1000


def plain(text: str) -> list[str]:
    return re.findall(r"[^\W_]+(?:'\w+)?", text.lower())


def segment(words: list[Word], duration: float) -> list[tuple[float, float, str]]:
    """Sentences, and long stretches without words, as (start, end, text)."""
    spoken: list[tuple[float, float, str]] = []
    current: list[Word] = []

    def close() -> None:
        if current:
            text = " ".join(w.text for w in current)
            spoken.append((current[0].start, max(w.end for w in current), text))
            current.clear()

    for i, w in enumerate(words):
        if current:
            gap = w.start - current[-1].end
            long = w.end - current[0].start > LONG_MOMENT
            comma = current[-1].text.endswith(",")
            # Starting the same sentence again is a new take, however short the pause.
            again = [plain(x.text) for x in words[i : i + 3]]
            restart = len(current) >= 3 and again == [plain(x.text) for x in current[:3]]
            if gap >= SENTENCE_GAP or restart or (long and (gap > 0.15 or comma)):
                close()
        current.append(w)
        # "vk." and "1." are not ends of sentences worth splitting on.
        if re.search(r"[.?!…]$", w.text) and len(current) >= 3:
            close()
    close()

    result: list[tuple[float, float, str]] = []
    cursor = 0.0
    for s in [*spoken, (duration, duration, "")]:
        if s[0] - cursor >= WORDLESS:
            a, b = cursor + (TAIL if cursor else 0), s[0] - (LEAD if s[0] < duration else 0)
            pieces = max(1, round((b - a) / WORDLESS_PIECE))
            edges = np.linspace(a, b, pieces + 1).tolist()
            result += [(x, y, "") for x, y in itertools.pairwise(edges)]
        if s[2]:
            result.append(s)
            cursor = max(cursor, s[1])
    return result or [(0.0, duration, "")]


def centrality(vectors: np.ndarray, spans: list[tuple[float, float, str]]) -> list[float]:
    """0..1: how much a sentence is about what the whole recording is about."""
    weight = np.array([min(len(plain(text)), 12) for *_, text in spans], dtype=np.float32)
    if not weight.any():
        return [0.0] * len(spans)
    topic = (vectors * weight[:, None]).sum(axis=0)
    close = vectors @ (topic / np.linalg.norm(topic)) * np.sqrt(weight / 12)
    order = np.argsort(np.argsort(close))
    result: list[float] = (order / max(1, len(spans) - 1)).tolist()
    return result


def describe(
    words: list[Word],
    audio: AudioAnalysis,
    picture: PictureAnalysis | None,
    vectors: np.ndarray,
    spans: list[tuple[float, float, str]],
) -> list[Moment]:
    """Moments from measurable signals and simple rules. A planner model refines them."""
    envelope: np.ndarray = np.array(audio.envelope_db)
    # Without words, one loud event is enough to make a stretch count.
    peaks: list[float] = [
        float(np.percentile(piece, 90 if text else 99))
        if len(piece := envelope[int(a / HOP_SECONDS) : int(b / HOP_SECONDS) + 1])
        else -100.0
        for a, b, text in spans
    ]
    usual = float(np.median([p for p, s in zip(peaks, spans, strict=True) if s[2]] or [-30.0]))
    starts = np.array([w.start for w in words])
    central = centrality(vectors, spans)
    moments: list[Moment] = []
    for i, (a, b, text) in enumerate(spans):
        louder = peaks[i] - usual
        moving = 0.0
        dark = False
        if picture:
            lo, hi = int(a / picture.interval), int(b / picture.interval) + 1
            moved = picture.motion[lo:hi]
            moving = float(np.mean(moved)) if moved else 0.0
            dark = any(s <= a + 0.5 and e >= b - 0.5 for s, e in picture.black)
        said = plain(text)
        own = words[int(np.searchsorted(starts, a)) : int(np.searchsorted(starts, b))]
        heard = float(np.mean([w.confidence for w in own])) if own else 0.0
        evidence = [
            Evidence(source="loudness", detail=f"{louder:+.0f} dB from usual speech", confidence=1)
        ]
        if picture:
            evidence.append(
                Evidence(source="motion", detail=f"{moving:.0%} of full motion", confidence=1)
            )
        kind: Kind
        if dark:
            kind = "dead"
            evidence.append(Evidence(source="picture", detail="black picture", confidence=1))
        elif not said:
            kind = "action" if louder > -10 or moving > 0.5 else "dead"
        elif len(said) <= 3 and set(said) <= SMALL_TALK:
            kind = "filler"
        elif EXCLAMATIONS.search(text) and len(said) <= 8:
            kind = "reaction"
        elif text.endswith("?"):
            kind = "setup"
        else:
            kind = "explain"
        novelty = 0.5
        if said and i:
            earlier = vectors[max(0, i - 40) : i] @ vectors[i]
            novelty = float(np.clip(1 - earlier.max(), 0, 1))
        story = 0.1 if kind in ("dead", "filler") else 0.5
        if said and kind != "filler":
            story = 0.2 + 0.6 * central[i]
        depends_on = []
        if said and kind != "filler" and i and (before := spans[i - 1][2]):
            close = a - spans[i - 1][1] < 3
            unfinished = before[-1] not in ".?!…"
            answers = before.endswith("?") and len(plain(before)) >= 4
            if close and (unfinished or answers):
                depends_on = [f"m{i - 1}"]
        moments.append(
            Moment(
                id=f"m{i}",
                start_ms=round(a * 1000),
                end_ms=round(b * 1000),
                kind=kind,
                scores=Scores(
                    action=round(moving, 2),
                    emotion=round(float(np.clip(0.3 + louder / 15, 0, 1)), 2),
                    humor=0,
                    story=round(story, 2),
                    clarity=round(heard, 2),
                    novelty=round(novelty, 2),
                ),
                evidence=evidence,
                depends_on=depends_on,
                transcript=text or None,
            )
        )
    return moments


def repeated_takes(moments: list[Moment], vectors: np.ndarray, reach: int = 6) -> dict[int, int]:
    """Moments said again shortly afterwards, mapped to the later take."""
    said = [plain(m.transcript or "") for m in moments]
    found: dict[int, int] = {}
    for i, first in enumerate(said):
        if len(first) < 5:
            continue
        for j in range(i + 1, min(i + 1 + reach, len(said))):
            if len(said[j]) < 5:
                continue
            same = difflib.SequenceMatcher(None, first, said[j], autojunk=False)
            # The start of a take that was broken off also counts.
            opening = said[j][: len(first)]
            broken = len(first) < len(said[j]) and (
                difflib.SequenceMatcher(None, first, opening, autojunk=False).ratio() > 0.85
            )
            if broken or (same.ratio() > 0.75 and float(vectors[i] @ vectors[j]) > 0.85):
                found[i] = j
    return found
