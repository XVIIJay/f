"""Fast edits: big words, a moving camera and a sound under what moves, chosen by rules."""

import itertools

import pytest

from offcut.brain.events import is_common
from offcut.brain.forms import Ask
from offcut.brain.rules import asked_kinds
from offcut.compiler import compile_edl
from offcut.edl import OpType

from .test_brain import FPS, TPF, direction
from .test_polish_brain import ALL, long_story, of, places, run


def big(after):
    return [o for o in of(after, OpType.EFFECT) if o.params["kind"] == "bigText"]


def test_big_words_are_said_as_they_appear_and_never_look_the_same_twice() -> None:
    f = long_story()
    _, after = run(f, direction(pace="frantic", **ALL))
    found = big(after)
    assert len(found) >= 3
    for o in found:
        text = o.params["text"].split()
        first = next(w for w in f.words if abs(w.start * FPS - o.start_tick / TPF) <= 1.01)
        assert first.text.startswith(text[0]) and not is_common(text[0])
        assert (o.end_tick - o.start_tick) / TPF >= 0.8 * FPS
    designs = [o.params["design"] for o in found]
    assert all(a != b for a, b in itertools.pairwise(designs))
    assert len({o.params["text"].lower() for o in found}) == len(found)


def test_big_words_go_where_no_face_is() -> None:
    f = long_story()
    high = run(f, direction(pace="frantic", **ALL), look=places(48, face=(0.4, 0.1, 0.2, 0.25)))[1]
    low = run(f, direction(pace="frantic", **ALL), look=places(48, face=(0.4, 0.4, 0.2, 0.25)))[1]
    assert big(high) and "top" not in {o.params["place"] for o in big(high)}
    assert big(low) and {o.params["place"] for o in big(low)} == {"top"}


def test_a_calm_edit_has_none_of_it() -> None:
    f = long_story()
    calm = dict(ALL, zooms="medium", effects="medium", sounds="medium")
    _, after = run(f, direction(pace="relaxed", **calm))
    assert not big(after) and after.caption_style.preset == "clean"
    assert not any("slowly between" in o.reason for o in after.ops)


def test_a_fast_edit_shows_single_words_and_keeps_the_camera_moving() -> None:
    f = long_story()
    _, after = run(f, direction(pace="frantic", **ALL))
    plan = compile_edl(after)
    assert after.caption_style.preset == "word"
    moving = sum(x.end - x.start for x in plan.layers if x.type == "zoom")
    assert moving > 0.6 * plan.total_frames


def test_what_appears_has_a_sound_and_sounds_do_not_pile_up() -> None:
    f = long_story()
    _, after = run(f, direction(pace="frantic", **ALL))
    plan = compile_edl(after)
    at = sorted(c.at / 48_000 for c in plan.sounds)
    assert all(b - a >= 0.3 for a, b in itertools.pairwise(at))
    for o in big(after):
        shown = plan.output(o.start_tick // TPF) / FPS
        assert min(abs(shown - x) for x in at) < 0.5, o.params["text"]


@pytest.mark.parametrize(
    ("text", "sounds", "effects"),
    [
        ("lots of zooms, sounds and effects", "strong", "strong"),
        ("a few zooms and effects", "keep", "light"),
        ("lots of zooms but no effects", "keep", "none"),
        ("no sounds, effects", "none", "medium"),
    ],
)
def test_an_amount_counts_for_the_whole_list(text: str, sounds: str, effects: str) -> None:
    found = asked_kinds(Ask(request=text), text)
    assert (found["sounds"], found["effects"]) == (sounds, effects)
