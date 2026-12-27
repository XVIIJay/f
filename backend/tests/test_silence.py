from fractions import Fraction

import numpy as np
import pytest

from offcut.analysis.audio import (
    AudioAnalysis,
    choose_output_tracks,
    choose_speech_track,
    envelope_db,
    to_mono_16k,
)
from offcut.analysis.silence import PACING, find_silences, refine_words, spoken_regions
from offcut.analysis.transcribe import Word
from offcut.timebase import TICKS_PER_SECOND, ticks_per_frame

TPF = ticks_per_frame(Fraction(30))
SPEECH, ROOM = -25.0, -65.0


def scene(
    seconds: float, speech: list[tuple[float, float]], loud: list[tuple[float, float]] = ()
) -> AudioAnalysis:
    env = np.full(round(seconds * 100), ROOM)
    for a, b in [*speech, *loud]:
        env[round(a * 100) : round(b * 100)] = SPEECH
    return AudioAnalysis(speech=speech, envelope_db=env.tolist(), speech_track=0, output_tracks=[0])


def word(a: float, b: float) -> Word:
    return Word(start=a, end=b, text="x", confidence=1)


def cuts(a: AudioAnalysis, words: list[Word] = (), pacing: str = "natural") -> list[tuple]:
    frames = len(a.envelope_db) * 30 // 100
    ops = find_silences(a, list(words), TPF, frames, pacing)
    for o in ops:
        assert o.start_tick % TPF == 0 and o.end_tick % TPF == 0
    return [(o.start_tick / TICKS_PER_SECOND, o.end_tick / TICKS_PER_SECOND) for o in ops]


@pytest.mark.parametrize("pacing", list(PACING))
def test_cut_keeps_handles_around_speech(pacing: str) -> None:
    [(a, b)] = cuts(scene(10, [(0, 4), (6, 10)]), pacing=pacing)
    p = PACING[pacing]
    assert 4 + p.tail <= a < 4 + p.tail + 0.034
    assert 6 - p.lead - 0.034 < b <= 6 - p.lead


def test_short_pause_stays_and_pacing_changes_that() -> None:
    a = scene(10, [(0, 4), (4.5, 10)])
    assert cuts(a) == [] and len(cuts(a, pacing="fast")) == 1


def test_leading_and_trailing_silence_go_to_the_edge() -> None:
    result = cuts(scene(10, [(3, 6)]))
    assert result[0][0] == 0 and result[-1][1] == 10


def test_loud_wordless_moment_survives() -> None:
    result = cuts(scene(12, [(0, 3), (9, 12)], loud=[(5, 7)]))
    assert all(b <= 5 or a >= 7 for a, b in result) and len(result) == 2


def test_click_and_faint_scrap_are_removed_with_the_silence() -> None:
    assert len(cuts(scene(10, [(0, 3), (7, 10)], loud=[(5, 5.03)]))) == 1
    a = scene(10, [(0, 3), (7, 10)])
    a.envelope_db[500:520] = [(SPEECH + ROOM) / 2 + 3] * 20
    assert len(cuts(a)) == 1


def test_short_loud_hit_survives() -> None:
    """A 0.1 s gunshot has no words and is short, but it is content."""
    result = cuts(scene(10, [(0, 3), (7, 10)], loud=[(5, 5.1)]))
    assert len(result) == 2 and all(b <= 5 or a >= 5.1 for a, b in result)


def test_word_the_detector_missed_is_protected() -> None:
    result = cuts(scene(10, [(0, 3), (7, 10)]), [word(4.9, 5.1)])
    assert all(b <= 4.9 or a >= 5.1 for a, b in result) and len(result) == 2


def test_stretched_word_does_not_block_a_cut() -> None:
    assert spoken_regions([word(2.8, 5)], [(0, 3)]) == [(0, 3)]
    assert len(cuts(scene(10, [(0, 3), (7, 10)]), [word(2.8, 5)])) == 1


def test_refined_words_follow_the_speech() -> None:
    words = refine_words([word(2.8, 5), word(5.9, 7.2), word(20, 20.3)], [(0, 3), (7, 10)])
    assert [(w.start, w.end) for w in words] == [(2.8, 3), (7, 7.2), (20, 20.3)]


def test_constant_background_means_no_cuts() -> None:
    a = scene(10, [(0, 3), (7, 10)])
    a.envelope_db = [SPEECH - 4] * 1000
    assert cuts(a) == []


def test_random_scenes_never_touch_speech_or_overlap() -> None:
    rng = np.random.default_rng(3)
    for _ in range(300):
        edges = np.sort(rng.uniform(0, 60, 2 * rng.integers(1, 15))).round(2)
        speech = [(float(a), float(b)) for a, b in zip(edges[::2], edges[1::2], strict=True)]
        previous = 0.0
        for a, b in cuts(scene(60, speech), pacing=str(rng.choice(list(PACING)))):
            assert a >= previous and b > a
            previous = b
            assert not any(s < b and e > a for s, e in speech if e > s)


def test_track_choices() -> None:
    rng = np.random.default_rng(1)
    game, mic = rng.normal(0, 0.1, (2, 160_000)).astype(np.float32)
    assert choose_output_tracks([game + mic, game, mic]) == [0]
    assert choose_output_tracks([game, mic]) == [0, 1]
    assert choose_output_tracks([game, np.zeros_like(mic)]) == [0]
    talk = [(0.0, 5.0)]
    loud, clean = np.full(100, -20.0), np.concatenate([np.full(50, -70.0), np.full(50, -20.0)])
    assert choose_speech_track(["", ""], [talk, talk], [loud, clean]) == 1
    assert choose_speech_track(["Mic", "Game"], [talk, talk], [loud, clean]) == 0


def test_resampler_keeps_time_and_level() -> None:
    t = np.arange(48000 * 130) / 48000
    tone = (np.sin(2 * np.pi * 440 * t) * 16384 * ((t > 100) & (t < 101))).astype(np.int16)
    env = envelope_db(to_mono_16k(np.stack([tone, tone], 1)))
    on = np.flatnonzero(env > -20)
    assert (on[0], on[-1]) == (10000, 10099)
    assert env[10050] == pytest.approx(-9.0, abs=0.1)
