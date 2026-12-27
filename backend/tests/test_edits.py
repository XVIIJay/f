from typing import Any

import pytest

from offcut.compiler import CompileError, compile_edl, parse_edl
from offcut.edits import EdlPatch, apply_patch, diff, merge_ai_cuts
from offcut.edl import EDL

from .test_compiler import TPF, cut, doc


def patched(edl: EDL, **body: Any) -> EDL:
    return apply_patch(edl, EdlPatch.model_validate({"label": "x", **body}), 2)


def put(op: dict[str, Any]) -> dict[str, Any]:
    return {"action": "put", "id": op["id"], "op": op}


def spans(edl: EDL) -> list[tuple[int, int]]:
    return [(s.src_start, s.src_end) for s in compile_edl(edl).segments]


def test_user_change_locks_and_keeps_the_ai_reason() -> None:
    edl = parse_edl(doc(cut("a", 100, 200)))
    forged = cut("a", 100, 150, reason="forged", createdBy="user", confidence=0.1, locked=False)
    new = patched(edl, ops=[put(forged), put(cut("mine", 300, 400, createdBy="ai"))])
    a, mine = new.ops
    assert (a.created_by, a.reason, a.confidence, a.locked) == ("ai", "quiet", 0.9, True)
    assert (mine.created_by, mine.locked) == ("user", True)
    assert (new.version, new.parent_version) == (2, 1)
    assert spans(new) == [(0, 100), (150, 300), (400, 1000)]
    assert edl.ops[0].end_tick == 200 * TPF  # the parent is untouched


def test_disabled_cut_keeps_footage_and_may_be_overlapped() -> None:
    edl = parse_edl(doc(cut("a", 100, 200, enabled=False), cut("b", 150, 250)))
    assert spans(edl) == [(0, 150), (250, 1000)]


@pytest.mark.parametrize(
    "body",
    [
        {"ops": [{"action": "delete", "id": "nope"}]},
        {"ops": [{"action": "put", "id": "x"}]},
        {"ops": [put(cut("b", 150, 250))]},
        {"splits": [1]},
        {"markers": [{"id": "m", "tick": 5000 * TPF}]},
    ],
)
def test_bad_patches_are_refused(body: dict[str, Any]) -> None:
    with pytest.raises(CompileError):
        patched(parse_edl(doc(cut("a", 100, 200))), **body)


def test_mute_changes_the_mix_only() -> None:
    new = patched(parse_edl(doc()), mutedAudioTracks=[0])
    assert compile_edl(new).audio_tracks == () and spans(new) == [(0, 1000)]


def test_new_ai_cuts_respect_locked_ops() -> None:
    base = parse_edl(
        doc(
            cut("old", 10, 20),  # not locked: replaced by the new pass
            cut("kept", 100, 200, enabled=False, locked=True),
            cut("mine", 300, 400, createdBy="user", locked=True),
        )
    ).ops
    fresh = parse_edl(doc(cut("n1", 95, 210), cut("n2", 280, 420), cut("n3", 600, 700))).ops
    merged = merge_ai_cuts(list(base), list(fresh), TPF)
    edl = parse_edl(doc()).model_copy(update={"ops": merged})
    assert spans(edl) == [(0, 280), (420, 600), (700, 1000)]
    assert {"kept", "mine"} <= {o.id for o in merged} and "old" not in {o.id for o in merged}


def test_diff() -> None:
    a = parse_edl(doc(cut("a", 0, 30), cut("b", 100, 130)))
    b = parse_edl(doc(cut("b", 100, 160), cut("c", 200, 230)))
    d = diff(a, b)
    assert [o["id"] for o in d["added"]] == ["c"] and [o["id"] for o in d["removed"]] == ["a"]
    assert d["changed"][0]["after"]["endTick"] == 160 * TPF
    assert d["secondsBefore"] - d["secondsAfter"] == pytest.approx(30 * 1001 / 30000)
