import random
from fractions import Fraction
from typing import Any

import pytest

from offcut.compiler import CompileError, RenderPlan, compile_edl, parse_edl
from offcut.timebase import (
    STANDARD_RATES,
    TICKS_PER_SECOND,
    ceil_to_frame,
    floor_to_frame,
    snap_rate,
    ticks_per_frame,
)

RATE = Fraction(30000, 1001)
TPF = ticks_per_frame(RATE)


def cut(i: str, start: int, end: int, **over: Any) -> dict[str, Any]:
    return {
        "id": i, "type": "cut", "startTick": start * TPF, "endTick": end * TPF, "track": "v1",
        "params": {"category": "silence"}, "reason": "quiet", "confidence": 0.9,
        "createdBy": "ai", "locked": False, **over,
    }  # fmt: skip


def doc(*ops: dict[str, Any], frames: int = 1000) -> dict[str, Any]:
    return {
        "version": 1,
        "parentVersion": None,
        "sources": [
            {
                "id": "s1", "sha256": "a" * 64, "frameRate": {"num": 30000, "den": 1001},
                "durationFrames": frames, "width": 1920, "height": 1080, "outputAudioTracks": [0],
            }
        ],
        "tracks": [{"id": "v1", "kind": "video", "sourceId": "s1"}, {"id": "a1", "kind": "audio"}],
        "ops": list(ops),
        "brief": {},
    }  # fmt: skip


def plan(document: dict[str, Any], **kw: Any) -> RenderPlan:
    return compile_edl(parse_edl(document), **kw)


def codes(document: dict[str, Any], **kw: Any) -> set[str]:
    with pytest.raises(CompileError) as e:
        plan(document, **kw)
    return {i.code for i in e.value.issues}


def test_standard_rates_are_exact_in_ticks() -> None:
    for rate in STANDARD_RATES:
        assert ticks_per_frame(rate) * rate == TICKS_PER_SECOND


def test_frame_rounding_and_snapping() -> None:
    assert ceil_to_frame(1, TPF) == TPF and ceil_to_frame(TPF, TPF) == TPF
    assert floor_to_frame(2 * TPF - 1, TPF) == TPF
    assert snap_rate(Fraction(2997, 100)) == Fraction(30000, 1001)
    assert snap_rate(Fraction(30)) == 30


def test_no_ops_keeps_everything() -> None:
    p = plan(doc())
    assert [(s.src_start, s.src_end, s.out_start) for s in p.segments] == [(0, 1000, 0)]


def test_cuts_become_segments_regardless_of_order() -> None:
    p = plan(doc(cut("b", 500, 600), cut("a", 0, 100), cut("c", 600, 650), cut("d", 990, 1000)))
    assert [(s.src_start, s.src_end, s.out_start) for s in p.segments] == [
        (100, 500, 0),
        (650, 990, 400),
    ]
    assert p.total_frames == 740


def test_plan_is_deterministic_and_round_trips() -> None:
    a = plan(doc(cut("a", 0, 100), cut("b", 500, 600)))
    b = plan(doc(cut("b", 500, 600), cut("a", 0, 100)))
    assert a.content_hash == b.content_hash
    assert RenderPlan.from_json(a.to_json()) == a


def test_random_cuts_conserve_frames() -> None:
    rng = random.Random(7)
    for _ in range(200):
        edges = sorted(rng.sample(range(1001), 2 * rng.randint(1, 20)))
        ranges = list(zip(edges[::2], edges[1::2], strict=True))
        if sum(e - s for s, e in ranges) == 1000:
            continue
        p = plan(doc(*(cut(str(i), s, e) for i, (s, e) in enumerate(ranges))))
        kept = [f for s in p.segments for f in range(s.src_start, s.src_end)]
        removed = {f for s, e in ranges for f in range(s, e)}
        assert kept == [f for f in range(1000) if f not in removed]
        assert p.total_frames == len(kept)


@pytest.mark.parametrize(
    ("op", "code"),
    [
        (cut("a", 10, 1001), "BOUNDS"),
        (cut("a", 20, 10), "BOUNDS"),
        (cut("a", 10, 20, startTick=10 * TPF + 1), "FRAME_ALIGNMENT"),
        (cut("a", 10, 20, track="nope"), "UNKNOWN_TRACK"),
        (cut("a", 10, 20, track="a1"), "TRACK_CONFLICT"),
        (cut("a", 10, 20, params={"category": "vibes"}), "PARAMS"),
        (cut("a", 10, 20, params={"category": "silence", "x": 1}), "PARAMS"),
        (cut("a", 10, 20, type="zoom"), "UNSUPPORTED_OP"),
        (cut("a", 10, 20, type="explode"), "SCHEMA"),
        (cut("a", 10, 20, reason=""), "SCHEMA"),
        (cut("a", 10, 20, startTick=1.5), "SCHEMA"),
        (cut("a", 0, 1000), "EMPTY_OUTPUT"),
    ],
)
def test_invalid_ops_are_reported(op: dict[str, Any], code: str) -> None:
    assert code in codes(doc(op))


def test_overlap_nested_duplicate_and_missing_asset() -> None:
    d = doc(cut("a", 10, 100), cut("b", 20, 30), cut("c", 50, 60))
    with pytest.raises(CompileError) as e:
        plan(d)
    assert [i.op_id for i in e.value.issues if i.code == "OVERLAP"] == ["b", "c"]
    assert "DUPLICATE_ID" in codes(doc(cut("a", 1, 2), cut("a", 5, 6)))
    assert "MISSING_ASSET" in codes(doc(), available_sources=set())


def test_all_issues_reported_together() -> None:
    assert codes(doc(cut("a", 10, 20, track="nope", params={}), cut("b", 5, 2000))) == {
        "UNKNOWN_TRACK", "PARAMS", "BOUNDS",
    }  # fmt: skip
