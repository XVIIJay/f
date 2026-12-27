"""How zooms, sounds, music, captions, effects and speed changes land in the finished video."""

import itertools
import random
from typing import Any

import pytest

from offcut.compiler import arrange, compile_edl, parse_edl
from offcut.timebase import ticks_to_samples

from .polish_ops import ASSETS, op, words
from .test_compiler import TPF, codes, cut, doc


def edl(*ops: dict[str, Any], **more: Any) -> dict[str, Any]:
    return {**doc(*ops), "assets": ASSETS, **more}


def plan(*ops: dict[str, Any], **more: Any) -> Any:
    return compile_edl(parse_edl(edl(*ops, **more)))


def test_layers_follow_their_footage_when_something_before_is_cut() -> None:
    zoom = op("zoom", "z", 300, 400, move="punch", scale=1.3)
    before, after = plan(zoom), plan(zoom, cut("c", 100, 150))
    assert (before.layers[0].start, before.layers[0].end) == (300, 400)
    assert (after.layers[0].start, after.layers[0].end) == (250, 350)
    assert plan(zoom, cut("c", 290, 410)).layers == ()


def test_a_removed_word_leaves_the_caption_and_the_others_keep_their_time() -> None:
    caption = op("caption", "t", 300, 360, words=words("one two three four five", 400))
    p = plan(caption, cut("c", 310, 325))  # the second word
    shown = p.layers[0].params["words"]
    assert [w["text"] for w in shown] == ["one", "three", "four", "five"]
    assert [w["start"] for w in shown] == [0, 10, 36 - 15, 48 - 15]  # "three" starts at the join


def test_a_sound_lands_on_its_frame_and_disappears_with_its_footage() -> None:
    p = plan(op("sfx", "s", 300, 301, assetId="hit"), cut("c", 0, 100))
    assert p.sounds[0].at == ticks_to_samples(200 * TPF)
    assert plan(op("sfx", "s", 300, 301, assetId="hit"), cut("c", 290, 310)).sounds == ()


def test_speed_changes_are_exact_and_reach_every_frame_in_order() -> None:
    rng = random.Random(3)
    for _ in range(200):
        a, b = sorted(rng.sample(range(1, 1000), 2))
        p, q = rng.randint(25, 800), rng.randint(25, 800)
        segments = plan(op("speed", "v", a, b, startPercent=p, endPercent=q)).segments
        middle = next(s for s in segments if s.src_start == a)
        shown = [middle.source(k) for k in range(middle.frames)]
        assert shown[0] == a and all(x <= y < b for x, y in itertools.pairwise([*shown, b - 1]))
        assert abs(middle.frames - 200 * (b - a) / (p + q)) < 1
        assert segments[-1].src_end == 1000
        for x, y in itertools.pairwise(segments):
            assert (x.src_end, x.out_end) == (y.src_start, y.out_start)


def test_cutting_into_a_ramp_keeps_the_slope() -> None:
    ramp = op("speed", "v", 100, 300, startPercent=100, endPercent=300)
    s = plan(ramp, cut("c", 200, 250)).segments
    assert [(x.speed_in, x.speed_out) for x in s] == [
        (100, 100),
        (100, 200),
        (250, 300),
        (100, 100),
    ]


def test_a_freeze_holds_the_picture_and_moves_what_follows() -> None:
    p = plan(
        op("effect", "f", 300, 301, kind="freeze", seconds=2),
        op("sfx", "s", 400, 401, assetId="hit"),
    )
    assert p.total_frames == 1060 and p.sounds[0].at == ticks_to_samples(460 * TPF)
    assert [s.hold for s in p.segments] == [0, 60, 0]


def test_the_ending_of_the_music_meets_the_end_of_the_video() -> None:
    bars = [i * 96_000 for i in range(40)]
    total = 40 * 96_000
    rng = random.Random(5)
    for _ in range(300):
        length = rng.randint(100_000, 12_000_000)
        pieces = arrange(bars, total, length, rng.randint(0, 6))
        assert sum(b - a for a, b in pieces) == length and pieces[-1][1] == total
        assert all(0 <= a < b <= total for a, b in pieces)
        # Every jump but the last, which makes the length exact, is from bar line to bar line.
        assert all(b in bars for _, b in pieces[:-1]) and all(a in bars for a, _ in pieces[1:-1])


def test_levels_scale_every_edit_of_a_kind_at_once() -> None:
    ops = [
        op("zoom", "z", 10, 100, move="punch", scale=1.4),
        op("sfx", "s", 300, 301, assetId="hit"),
        op("music", "m", 0, 1000, assetId="song"),
        op("effect", "e", 200, 260, kind="glow", strength=0.8),
    ]
    p = plan(*ops, levels={"zoom": 0.5, "sounds": 0.5, "music": 0, "effects": 0.5})
    assert p.layers[0].params["scale"] == pytest.approx(1.2)
    assert p.layers[1].params["strength"] == pytest.approx(0.4)
    assert p.sounds[0].gain_db == pytest.approx(-6.02, abs=0.01) and p.music == ()


@pytest.mark.parametrize(
    ("ops", "code"),
    [
        ([op("zoom", "z", 0, 50, move="punch", scale=1.7)], "ZOOM_TOO_FAR"),
        ([op("zoom", "z", 0, 50, move="spin", scale=1.2)], "PARAMS"),
        ([op("zoom", "a", 0, 50, move="punch", scale=1.2),
          op("zoom", "b", 40, 90, move="push", scale=1.2)], "OVERLAP"),
        ([op("sfx", "s", 0, 1, assetId="nope")], "MISSING_ASSET"),
        ([op("sfx", "s", 0, 1, assetId="song")], "ASSET_KIND"),
        ([op("sfx", "s", 0, 1, assetId="hit", pitchPercent=9)], "PARAMS"),
        ([{**op("sfx", "s", 0, 1, assetId="hit"), "track": "music"}], "TRACK_CONFLICT"),
        ([op("effect", f"f{i}", i * 7, i * 7 + 5, kind="flash") for i in range(4)], "FLASHING"),
        ([op("caption", "t", 0, 50, words=words("a b c", strong=True))], "PARAMS"),
        ([op("effect", "e", 0, 50, kind="flash", colour="red")], "PARAMS"),
    ],
)  # fmt: skip
def test_invalid_polish_is_refused(ops: list[dict[str, Any]], code: str) -> None:
    assert code in codes(edl(*ops))


def test_three_flashes_a_second_are_allowed() -> None:
    plan(*(op("effect", f"f{i}", i * 10, i * 10 + 5, kind="flash") for i in range(3)))
