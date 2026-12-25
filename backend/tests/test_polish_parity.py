"""The browser preview has its own copy of the rules for everything on top of the cuts.

Both sides check fixtures/polish-cases.json. Regenerate after a deliberate change:
OFFCUT_WRITE_FIXTURES=1 pytest tests/test_polish_parity.py
"""

import json
import os
import random
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from offcut.compiler import CompileError, compile_edl, parse_edl
from offcut.edl import Asset
from offcut.media.bigtext import big_layout, big_motion
from offcut.media.captions import (
    PRESETS,
    active_word,
    arrival,
    layout,
    shown_alone,
    word_colour,
)
from offcut.media.look import line_pattern, look_at
from offcut.media.mix import SoundFile, _music, _sound, ducking, stretch
from offcut.timebase import ticks_to_samples

from .polish_ops import ASSETS, op, words
from .test_compiler import TPF, cut, doc

FILE = Path(__file__).resolve().parents[2] / "fixtures" / "polish-cases.json"
FRAMES = 1000


def pcm(length: int, seed: int = 7) -> np.ndarray:
    """The same made-up sound in both languages: slow waves with a little noise."""
    out, state = np.zeros((length, 2)), seed
    for i in range(length):
        state = state * 48271 % 2147483647
        out[i, 0] = ((i % 211) / 211 - 0.5) * 0.4 + (state / 2147483647 - 0.5) * 0.02
        out[i, 1] = ((i % 173) / 173 - 0.5) * 0.4
    return out.astype(np.float32)


def rounded(value: Any) -> Any:
    if isinstance(value, float):
        return round(value, 6) + 0.0
    if isinstance(value, dict):
        return {k: rounded(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [rounded(v) for v in value]
    return value


def _ops(rng: random.Random) -> list[dict]:
    def span(low: int, high: int) -> tuple[int, int]:
        a = rng.randrange(0, FRAMES - high)
        return a, a + rng.randint(low, high)

    def row(count: int, low: int, high: int) -> list[tuple[int, int]]:
        """Places that do not overlap."""
        found, at = [], rng.randint(0, 60)
        for _ in range(count):
            end = at + rng.randint(low, high)
            if end > FRAMES:
                break
            found.append((at, end))
            at = end + rng.randint(0, 120)
        return found

    def path() -> list:
        if rng.random() < 0.5:
            return []
        return [[f, round(rng.random(), 3), round(rng.random(), 3)] for f in range(0, 60, 7)]

    ops = [
        cut(f"c{i}", a, b, enabled=rng.random() > 0.2,
            params={"category": "silence", "soundShift": rng.randint(-12, 12)})
        for i, (a, b) in enumerate(row(rng.randint(0, 6), 5, 90))
    ]  # fmt: skip
    ops += [
        op("speed", f"s{i}", a, b, startPercent=rng.choice([50, 100, 133, 400]),
           endPercent=rng.choice([50, 100, 275]))
        for i, (a, b) in enumerate(row(rng.randint(0, 3), 20, 200))
    ]  # fmt: skip
    ops += [
        op("zoom", f"z{i}", a, b, scale=round(rng.uniform(1.05, 1.6), 3),
           x=round(rng.random(), 3), y=round(rng.random(), 3), path=path(),
           move=rng.choice(["punch", "push", "pull", "snap", "follow", "whip", "hold",
                            "drift"]),
           ease=rng.choice(["smooth", "snappy", "spring", "linear"]))
        for i, (a, b) in enumerate(row(rng.randint(1, 5), 6, 120))
    ]  # fmt: skip
    ops += [
        op("caption", f"t{i}", a, b, words=words("One two three four five", rng.randint(90, 400)),
           **({"look": "impact"} if i == 1 else {}))
        for i, (a, b) in enumerate(row(rng.randint(0, 5), 40, 80))
    ]
    boxed = {"box": [0.02, 0.6, 0.3, 0.35]}
    ops += [
        op("reframe", f"r{i}", a, b, x=round(rng.random(), 3), y=round(rng.random(), 3),
           path=path(), atShot=rng.random() > 0.6, **rng.choice([
               {}, {"layout": "fill"}, {"layout": "stack", **boxed}, {"layout": "split", **boxed},
               {"layout": "pip", "corner": rng.choice(["topRight", "bottomLeft"]), **boxed},
           ]))
        for i, (a, b) in enumerate(row(rng.randint(0, 7), 20, 200))
    ]  # fmt: skip
    plain = ["shake", "glow", "rgbSplit", "blur", "vignette", "speedLines", "colourPop", "grain"]
    effects: list[dict] = [{"kind": k, "strength": round(rng.random(), 3)} for k in plain]
    effects += [
        {"kind": "flash"},
        {"kind": "freeze", "seconds": round(rng.uniform(0.1, 1.5), 2)},
        {"kind": "reveal", "shape": "wipe"},
        {"kind": "reveal", "closing": True, "colour": "#1d5c4a"},
        {"kind": "arrow", "x": 0.3, "y": 0.6, "path": path()},
        {"kind": "circle", "x": 0.7, "y": 0.2},
        {"kind": "overlay", "assetId": "logo", "opacity": 0.8},
        {"kind": "pip", "x": 0.2, "y": 0.8},
        {"kind": "title", "text": "What this is about"},
        {"kind": "spotlight", "x": 0.4, "y": 0.3, "path": path()},
    ]
    for i, params in enumerate(rng.sample(effects, 6)):
        ops.append(op("effect", f"e{i}", *span(3, 90), **params))
    for i in range(2):
        a = rng.randrange(0, FRAMES - 60)
        ops.append(op("effect", f"b{i}", a, a + rng.randint(5, 60), kind="bigText",
                      text="Three, FOUR!", design=rng.choice(["gold", "neon"])))  # fmt: skip
    for i in range(2):
        kind = rng.choice(["dipBlack", "dipWhite", "whip"])
        ops.append(op("transition", f"x{i}", *span(4, 30), kind=kind))
        ops.append(op("audioMix", f"m{i}", *span(4, 200), gainDb=rng.randint(-30, 6)))
    for i in range(4):
        a, _ = span(1, 1)
        ops.append(op("sfx", f"h{i}", a, a + 1, assetId="hit", pitchPercent=rng.choice([0, 2, -3]),
                      gainDb=rng.randint(-6, 6)))  # fmt: skip
    a, b = span(300, 700)
    drops = [rng.randrange(a + 1, b) * TPF for _ in range(2)]
    ops.append(op("music", "song", a, b, assetId="song", firstBar=rng.randint(0, 4), drops=drops))
    return ops


def edits() -> list[dict]:
    rng, result = random.Random(4), []
    while len(result) < 24:
        document = doc(*_ops(rng), frames=FRAMES)
        document["assets"] = ASSETS
        document["levels"] = {
            "zoom": rng.choice([1, 0.5, 2]), "effects": rng.choice([1, 0.5, 2, 0]), "captions": 1,
            "sounds": rng.choice([1, 0.5]), "music": rng.choice([1, 2]),
        }  # fmt: skip
        document["aspect"] = rng.choice(["source", "16:9", "9:16", "9:16", "1:1", "4:5"])
        if rng.random() > 0.5:
            a = rng.randrange(0, FRAMES - 120)
            document["opening"] = {
                "startTick": a * TPF, "endTick": (a + rng.randint(10, 120)) * TPF,
            }  # fmt: skip
        speech = [[round(t, 2), round(t + rng.uniform(0.4, 3), 2)] for t in range(1, 33, 4)]
        try:
            plan = compile_edl(parse_edl(document))
        except CompileError as exc:
            assert {i.code for i in exc.issues} == {"FLASHING"}, exc
            continue
        fps, looks = float(plan.rate), []
        for frame in rng.sample(range(plan.total_frames), 25):
            look = look_at(plan.layers, frame, fps)
            looks.append([frame, {**asdict(look), "panes": [
                [*p.to, *p.of, p.soft, p.edge] for p in look.panes
            ], "drawings": [
                [d.kind, d.x, d.y, d.size, d.opacity, d.away, d.at] for d in look.drawings
            ]}])  # fmt: skip
        result.append(rounded({
            "edl": document,
            "speech": speech,
            "segments": [
                [s.src_start, s.src_end, s.out_start, s.speed_in, s.speed_out, s.hold, s.opening]
                for s in plan.segments
            ],
            "length": plan.total_frames,
            "size": [plan.width, plan.height],
            "outputs": [plan.output(f) for f in range(0, FRAMES + 1, 9)],
            "layers": [[x.op_id, x.type, x.start, x.end, x.params] for x in plan.layers],
            "looks": looks,
            "sounds": [[c.op_id, c.at, c.gain_db, c.pitch_percent] for c in plan.sounds],
            "music": [
                [c.op_id, c.start, c.end, c.gain_db, c.duck_db, c.pieces, c.drops]
                for c in plan.music
            ],
            "gains": plan.gains,
            "shifts": plan.sound_shifts,
            "ducking": ducking(plan, [(a, b) for a, b in speech]),
        }))  # fmt: skip
    return result


def captions() -> list[dict]:
    """Layouts with a made-up font in which every letter is as wide as its place in a short list."""
    texts = [
        "Hi", "This is a caption", "NOBODY EXPECTED THAT TO HAPPEN SO QUICKLY",
        "Donaudampfschifffahrtsgesellschaftskapitänsmütze", "שלום לכולם וברוכים הבאים לסרטון שלי",
    ]  # fmt: skip

    def measure(text: str) -> float:
        return sum(0.4 + (ord(c) % 7) * 0.05 for c in text)

    result = []
    for text in texts:
        for w, h, size, place in ((1920, 1080, 0.052, "bottom"), (640, 360, 0.085, "top"),
                                  (1080, 1920, 0.078, "middle")):  # fmt: skip
            got = layout(text.split(), measure, w, h, size, place)
            result.append(rounded({
                "text": text, "frame": [w, h, size, place], "size": got.size,
                "words": [[x.index, x.x, x.y] for x in got.words],
                "box": [got.left, got.top, got.right, got.bottom],
            }))  # fmt: skip
    return result


def colours() -> list[list]:
    line = [
        {"text": t, "start": i * 9, "strong": i == 3, "rude": False}
        for i, t in enumerate("a b c d e".split())
    ]
    result = []
    for name in PRESETS:
        style = {"preset": name, "accent": "#ff0000"}
        for k in (0, 10, 40):
            active = active_word(line, k)
            shades = [word_colour(w, i, active, "#ffffff", style) for i, w in enumerate(line)]
            result.append([name, k, active, shades])
    return result


def arrivals() -> dict:
    """Which words stand alone, and how words, big and small, arrive and leave."""

    def measure(text: str) -> float:
        return sum(0.4 + (ord(c) % 7) * 0.05 for c in text)

    alone = []
    for text in ("one of these is so INSANE", "Wait, you can do that? I am in", "Übergrößenträger"):
        line = [
            {"text": t, "strong": t.isupper(), "big": t == "you"} for t in text.split()
        ]  # fmt: skip
        alone.append([line, [shown_alone(line, i) for i in range(len(line))]])
    layouts = []
    for text in ("MOST EXPENSIVE", "do not ever do this again", "25th", "שלום לכולם"):
        for w, h, size, place in ((1920, 1080, 1, "middle"), (1080, 1920, 0.7, "top"),
                                  (1280, 720, 1, "bottom")):  # fmt: skip
            got = big_layout(text, measure, w, h, size, place)
            layouts.append([text, [w, h, size, place], got.size, got.lines, got.centre,
                            [[x.text, x.x, x.y, x.line] for x in got.letters]])  # fmt: skip
    return rounded({
        "alone": alone,
        "words": [[kind, k, asdict(arrival(kind, k, 30))]
                  for kind in ("none", "rise", "pop") for k in range(7)],
        "layouts": layouts,
        "big": [[enter, i, k, asdict(big_motion(enter, i, 6, k, 45, 29.97))]
                for enter in ("letters", "slam", "drop", "rise") for i in (0, 5)
                for k in (0, 2, 5, 9, 15, 30, 42, 44)],
    })  # fmt: skip


def sound_mix() -> dict:
    """Sounds and music, laid into a short soundtrack."""
    document = doc(
        op("music", "song", 0, 240, assetId="song", drops=[150 * TPF]),
        op("sfx", "a", 20, 21, assetId="hit"),
        op("sfx", "b", 90, 91, assetId="hit", pitchPercent=-3, gainDb=4),
        frames=240,
    )
    bars = [i * 24_000 for i in range(14)]
    song = {**ASSETS[1], "samples": 14 * 24_000 + 9000, "bars": bars}
    document["assets"] = [ASSETS[0], song]
    plan = compile_edl(parse_edl(document))
    speech = [(1.0, 2.2), (6.0, 6.8)]
    out = np.zeros((ticks_to_samples(plan.total_frames * TPF), 2), np.float32)
    duck = ducking(plan, speech)
    files = {
        a["id"]: SoundFile(Asset.model_validate(a), pcm(a["samples"])) for a in document["assets"]
    }
    for cue in plan.sounds:
        _sound(cue, files[cue.asset], -21.5, duck, out)
    for tune in plan.music:
        _music(tune, files[tune.asset], -21.5, duck, out)
    return rounded(
        {
            "edl": document,
            "speech": speech,
            "level": -21.5,
            "samples": [[i, *map(float, out[i])] for i in range(37, len(out), 1511)],
        }
    )


def stretched() -> dict:
    document = doc(op("speed", "s", 30, 120, startPercent=100, endPercent=300), frames=200)
    plan = compile_edl(parse_edl(document))
    seg = plan.segments[1]
    first = ticks_to_samples(seg.src_start * TPF)
    count = ticks_to_samples(seg.out_end * TPF) - ticks_to_samples(seg.out_start * TPF)
    out = stretch(pcm(400_000), seg, first, count, TPF * 48_000 / 705_600_000)
    return rounded(
        {
            "edl": document,
            "count": count,
            "samples": [[i, *map(float, out[i])] for i in range(11, count, 499)],
        }
    )


def cases() -> dict:
    return json.loads(
        json.dumps(
            {
                "edits": edits(),
                "captions": captions(),
                "colours": colours(),
                "arrivals": arrivals(),
                "lines": [[s, line_pattern(s)] for s in (0, 1, 44)],
                "mix": sound_mix(),
                "stretch": stretched(),
            }
        )
    )


def test_shared_cases_match() -> None:
    now = cases()
    if os.environ.get("OFFCUT_WRITE_FIXTURES"):
        FILE.write_text(json.dumps(now, separators=(",", ":"), ensure_ascii=False) + "\n")
    saved = json.loads(FILE.read_text())
    for part in ("edits", "captions", "colours", "arrivals", "lines"):
        assert saved[part] == now[part], part
    # Sums of many single-precision numbers may differ in the last digits between processors.
    for part in ("mix", "stretch"):
        assert np.array(saved[part]["samples"]) == pytest.approx(
            np.array(now[part]["samples"]), abs=1e-4
        )
