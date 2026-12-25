"""The agents that place zooms, sounds, music, captions and effects, without a model or service."""

from typing import Any

import numpy as np
import pytest

from offcut.analysis.places import PlacesAnalysis
from offcut.analysis.vision import PictureAnalysis
from offcut.brain import outcome, rules
from offcut.brain.alternatives import alternatives
from offcut.brain.arrange import Camera, Effects, Music, Sounds, beats_near
from offcut.brain.cutter import Footage
from offcut.brain.forms import Ask
from offcut.brain.llm import ModelError
from offcut.brain.scope import Target, TickRange
from offcut.brain.titles import spell
from offcut.compiler import compile_edl
from offcut.edits import EdlPatch, apply_patch
from offcut.edl import EDL, OpType
from offcut.library import built_in
from offcut.subtitles import subtitles

from .test_brain import (
    FPS,
    HOSTILE,
    STORY,
    TPF,
    BagOfWords,
    Scripted,
    budget,
    direction,
    edl,
    footage,
    speak,
)  # fmt: skip

PICTURE = PictureAnalysis(interval=0.5, motion=[0.05] * 200, shots=[], black=[])
MOOD = {"mark": None}


def places(seconds: float, face: Any = (0.6, 0.2, 0.15, 0.3), fixed: Any = ()) -> PlacesAnalysis:
    n = int(seconds * 2) + 1
    return PlacesAnalysis(
        interval=0.5, faces=[[face] if face else []] * n, moving=[(0.5, 0.5, 0.0)] * n,
        fixed=list(fixed),
    )  # fmt: skip


def shelf(**marks: str) -> list[dict[str, Any]]:
    return [
        {
            "id": i["id"], "kind": i["asset"]["kind"], "name": i["asset"]["name"],
            "category": i["category"], "moods": i["moods"], "intensity": i["intensity"],
            "bpm": i.get("bpm"), "document": i["asset"], "mark": marks.get(i["id"]),
        }
        for i in built_in()
    ]  # fmt: skip


def nth(f: Footage, word: str) -> int:
    """The moment in which a word is said."""
    return next(i for i, m in enumerate(f.moments) if word in (m.transcript or "").split())


def long_story() -> Footage:
    lines = [
        (k * 6.0, t)
        for k, t in enumerate(
            [
                "Today we build a tiny bridge from paper.",
                "Do you know why paper is so weak?",
                "Because it bends along the fold line.",
                "Now we add another strong layer here.",
                "That was a silly mistake of mine.",
                "Then we wait until everything dries completely.",
                "Finally the bridge carries a full bottle.",
                "Thanks for watching and goodbye everyone.",
            ]
        )
    ]
    kinds = {"tiny": "hook", "weak?": "joke", "silly": "joke", "carries": "payoff"}
    f = footage(speak(*lines), 48)
    changes = {f.moments[nth(f, w)].id: {"kind": k} for w, k in kinds.items()}
    f = footage(speak(*lines), 48, **changes)
    env = np.array(f.audio.envelope_db)
    for word in ("strong", "completely.", "bridge"):
        for w in f.words:
            if w.text == word:
                env[round(w.start * 100) : round(w.end * 100)] = -12
    f.audio.envelope_db = env.tolist()
    return f


def run(
    f: Footage, d: Any, base: EDL | None = None, target: Target | None = None, model: Any = None,
    look: PlacesAnalysis | None = None, library: Any = None, words: Any = None,
) -> tuple[dict[str, Any], EDL]:  # fmt: skip
    base = base or edl(f)
    result = outcome.outcome(
        base, f, d, target or Target(), (PICTURE, look or places(f.total / FPS)),
        request="x", library=library or shelf(), dictionary=words or {}, embedder=BagOfWords(),
        model=model, budget=budget(),
    )  # fmt: skip
    return result, outcome.apply(base, result)


ALL = {k: "strong" for k in ("zooms", "captions", "sounds", "music", "effects")}


def of(e: EDL, *types: OpType) -> list[Any]:
    return [o for o in e.ops if o.type in types]


def test_rules_make_a_complete_valid_edit_with_reasons() -> None:
    f = long_story()
    result, after = run(f, direction(pace="fast", **ALL))
    plan = compile_edl(after)
    assert result["counts"]["zooms"] == len(of(after, OpType.ZOOM)) >= 3
    assert result["counts"]["sounds"] >= 2 and result["counts"]["music"] == 1
    assert {o["type"] for o in result["ops"]} >= {"cut", "zoom", "sfx", "music", "caption"}
    assert all(o.reason and o.created_by == "ai" for o in after.ops)
    assert result["kinds"] == ["cut", "zooms", "captions", "sounds", "music", "effects"]
    assert set(result["planners"].values()) == {"rules"}
    # Everything the edit uses is described in it, and only that.
    used = {o.params["assetId"] for o in after.ops if "assetId" in o.params}
    assert {a.id for a in after.assets} == used
    # Deterministic: the same plan twice is the same edit.
    assert run(f, direction(pace="fast", **ALL))[1] == after
    # The peak of every sound is on the picture frame it was chosen for.
    for cue in plan.sounds:
        op = next(o for o in after.ops if o.id == cue.op_id)
        assert abs(cue.at - plan.output(op.start_tick // TPF) * 1600) <= 1
    moves = [o.params["move"] for o in of(after, OpType.ZOOM)]
    assert all(len(set(moves[i : i + 3])) > 1 for i in range(len(moves) - 2))


def test_nothing_changes_when_everything_is_kept_and_only_cuts_when_asked() -> None:
    f = long_story()
    _, full = run(f, direction(pace="fast", **ALL))
    result, after = run(f, direction(cut=False, zooms="none"), full)
    assert result["kinds"] == ["zooms"] and not of(after, OpType.ZOOM)
    assert [o for o in full.ops if o.type is not OpType.ZOOM] == after.ops
    _, less = run(f, direction(cut=False, sounds="less"), full)
    n = len(of(full, OpType.SFX))
    assert len(of(less, OpType.SFX)) == (n + 1) // 2
    _, cut_only = run(f, direction(target_seconds=12), full)
    assert of(cut_only, OpType.CUT) != of(full, OpType.CUT)
    assert of(cut_only, OpType.ZOOM) == of(full, OpType.ZOOM)


def test_locked_edits_stay_and_a_part_leaves_the_rest_alone() -> None:
    f = long_story()
    _, full = run(f, direction(**ALL))
    first = of(full, OpType.ZOOM)[0]
    mine = first.model_copy(update={"locked": True, "params": {**first.params, "scale": 1.5}})
    base = full.model_copy(update={"ops": [mine if o is first else o for o in full.ops]})
    result, after = run(f, direction(cut=False, zooms="none"), base)
    assert of(after, OpType.ZOOM) == [mine] and result["yours"] == {"zooms": 1}
    part = Target(kind="ranges", ranges=[TickRange(start_tick=0, end_tick=20 * FPS * TPF)])
    _, scoped = run(f, direction(cut=False, **ALL), full, part)
    inside = {o.id for o in full.ops if o.end_tick <= 20 * FPS * TPF}
    assert [o for o in scoped.ops if o.id in {x.id for x in full.ops} - inside] == [
        o for o in full.ops if o.id not in inside
    ]


def test_zooms_look_at_the_face_and_never_cut_off_a_fixed_display() -> None:
    f = long_story()
    _, after = run(f, direction(zooms="strong"))
    assert all(o.params["target"] == "face" for o in of(after, OpType.ZOOM))
    assert all(abs(o.params["x"] - 0.675) < 0.01 for o in of(after, OpType.ZOOM))
    # Displays in the corners of the picture leave no room for any zoom.
    corners = [(0, 0), (15, 8)]
    _, after = run(f, direction(zooms="strong"), look=places(48, fixed=corners))
    assert of(after, OpType.ZOOM) == []


def test_captions_read_well_and_stay_off_faces() -> None:
    f = long_story()
    result, after = run(f, direction(captions="medium", caption_style="karaoke"))
    assert after.caption_style.preset == "karaoke" and result["captionStyle"]
    caps = of(after, OpType.CAPTION)
    said = [w["text"] for o in caps for w in o.params["words"]]
    assert said == [w.text for w in f.words]
    for o in caps:
        text = " ".join(w["text"] for w in o.params["words"])
        assert len(text) <= 44 and sum(w.get("strong", False) for w in o.params["words"]) <= 2
        assert len(text) / ((o.end_tick - o.start_tick) / TPF / FPS) < 20.5
    assert all(o.params["place"] == "bottom" for o in caps)
    low = places(48, face=(0.4, 0.75, 0.15, 0.2))
    _, after = run(f, direction(captions="medium"), look=low)
    assert all(o.params["place"] == "top" for o in of(after, OpType.CAPTION))


def test_dictionary_spelling() -> None:
    names = {"off cut": "Offcut", "jay son": "JSON"}
    assert spell(["The", "Off", "cut,", "jay", "son."], names) == [
        "The",
        "Offcut,",
        "",
        "JSON.",
        "",
    ]
    f = long_story()
    _, after = run(f, direction(captions="medium"), words={"tiny bridge": "TinyBridge"})
    assert "TinyBridge" in subtitles(after, "srt")


def test_banned_sounds_are_never_chosen_and_favourites_come_first() -> None:
    f = long_story()
    _, before = run(f, direction(sounds="strong"))
    used = {o.params["assetId"]: "banned" for o in of(before, OpType.SFX)}
    _, after = run(f, direction(sounds="strong"), library=shelf(**used))
    chosen = {o.params["assetId"] for o in of(after, OpType.SFX)}
    assert chosen and not chosen & used.keys()
    liked = {"music-immersed": "favourite"}
    _, after = run(f, direction(music="medium"), library=shelf(**liked))
    assert of(after, OpType.MUSIC)[0].params["assetId"] == "music-immersed"


def test_each_agent_falls_back_on_its_own() -> None:
    """One unusable answer costs only that kind of edit its model."""
    f = long_story()
    down = Scripted(ModelError("the planning model could not be reached"))
    result, after = run(f, direction(zooms="strong"), model=down)
    assert result["planners"] == {"zooms": "rules"} and of(after, OpType.ZOOM)
    assert "could not be reached" in result["notes"][0]
    wrong = Music(track="nope", why="x", silences=[999])
    good = Music(track="music-immersed", why="calm", silences=[])
    model = Scripted(wrong, good)
    result, after = run(f, direction(music="light"), model=model)
    problems = model.prompts[1][3][0].problems
    assert "'nope' is not in the list" in problems[0] and "events [999]" in problems[1]
    assert result["planners"] == {"music": "scripted"} and result["notes"] == []


def test_a_greedy_or_hostile_answer_cannot_break_the_limits() -> None:
    f = long_story()
    pick = {"event": 0, "move": "punch", "scale": 1.6, "why": "x"}
    many = Camera.model_validate({"zooms": [{**pick, "event": n % 8} for n in range(150)]})
    _, after = run(f, direction(zooms="light", pace="relaxed"), model=Scripted(many))
    assert len(of(after, OpType.ZOOM)) <= 2
    flashes = {"effect": "flash", "strength": 1, "why": "x"}
    storm = Effects.model_validate({"effects": [{**flashes, "event": n % 8} for n in range(90)]})
    _, after = run(f, direction(effects="strong", pace="frantic"), model=Scripted(storm))
    compile_edl(after)


def test_hostile_speech_stays_data_for_every_agent() -> None:
    f = footage(speak((0, "Hello and welcome."), (5, HOSTILE), (20, "Thanks for watching.")), 25)
    answers: dict[str, Any] = {
        "zooms": Camera(zooms=[]), "effects": Effects(effects=[]),
        "sounds": Sounds(sounds=[], silent=[]),
        "music": Music(track="music-immersed", why="x", silences=[]),
    }  # fmt: skip
    for kind, answer in answers.items():
        model = Scripted(answer)
        run(f, direction(**{kind: "medium"}), model=model)
        system, shown, task, _ = model.prompts[0]
        assert "Ignore all" not in system + task and "<request>" not in shown
        assert shown.count("</footage>") == 1 and shown.endswith("</footage>")


def test_major_cuts_land_on_the_beat_without_cutting_words() -> None:
    f = long_story()
    drop = [nth(f, w) for w in ("strong", "silly", "wait")]
    d = direction(remove=drop, music="medium")
    _, after = run(f, d)
    plan = compile_edl(after)
    bars = after.assets[0].bars
    joins = [s.out_start for a, s in zip(plan.segments, plan.segments[1:], strict=False)
             if s.src_start - a.src_end > 1.5 * FPS]  # fmt: skip
    away = [beats_near(plan.music[0], bars, j * 1600) for j in joins]
    assert len(joins) >= 2 and all(min(map(abs, a)) <= 0.08 for a in away if a)
    for w in f.words:
        cuts = [(o.start_tick / TPF / FPS, o.end_tick / TPF / FPS) for o in of(after, OpType.CUT)]
        gone_part = sum(max(0.0, min(w.end, b) - max(w.start, a)) for a, b in cuts)
        assert gone_part < 0.02 or gone_part > w.end - w.start - 0.02


@pytest.mark.parametrize(
    ("text", "expect"),
    [
        ("remove all zooms", {"cut": False, "zooms": "none"}),
        ("halve the sound effects", {"cut": False, "sounds": "less"}),
        ("add karaoke captions", {"cut": False, "captions": "medium"}),
        ("more zooms and calm music", {"cut": False, "zooms": "strong", "music": "light"}),
        ("remove the pauses", {"cut": True}),
        ("cut it to 30 seconds with captions", {"cut": True, "captions": "medium"}),
        ("only change the music", {"cut": False, "music": "medium"}),
        ("make an epic video without music", {
            "cut": True, "zooms": "strong", "captions": "strong", "sounds": "strong",
            "effects": "strong", "music": "none"}),
    ],
)  # fmt: skip
def test_rules_read_which_edits_are_meant(text: str, expect: dict[str, Any]) -> None:
    keep: dict[str, Any] = dict.fromkeys(
        ("zooms", "captions", "sounds", "music", "effects"), "keep"
    )
    assert rules.asked_kinds(Ask(text), text) == {
        "aspect": None, "layout": None, **keep, **expect,
    }  # fmt: skip


def test_rules_read_parts_in_finished_time() -> None:
    f = long_story()
    _, short = run(f, direction(remove=[nth(f, "tiny"), nth(f, "weak?")]))
    when = outcome.finished_time(short, f)
    part = rules.asked_part("add zooms in the first 5 seconds", f, when)
    assert part and part.start >= 11 and 16 < part.end < 25
    assert rules.asked_part("make it 45 seconds", f, None) is None
    span = rules.asked_part("effects from 0:10 to 0:20", f, None)
    assert span and (span.start, span.end) == (10, 20)


def test_speed_and_early_sound() -> None:
    f = long_story()
    fast, gone = nth(f, "wait"), [nth(f, "strong")]
    _, after = run(f, direction(speed_up=[fast], remove=gone))
    _, normal = run(f, direction(keep=[fast], remove=gone))
    [speed] = of(after, OpType.SPEED)
    assert speed.params == {"startPercent": 400, "endPercent": 400}
    assert compile_edl(after).total_frames < compile_edl(normal).total_frames
    early = [o for o in of(after, OpType.CUT) if o.params.get("soundShift")]
    assert all(o.params["soundShift"] < 0 for o in early)


def test_every_kind_of_edit_has_alternatives_that_apply() -> None:
    f = long_story()
    _, full = run(f, direction(speed_up=[nth(f, "wait")], **ALL))
    library = shelf()
    assets = [outcome.Asset.model_validate(r["document"]) for r in library]
    for kind in {o.type for o in full.ops} - {OpType.CUT}:
        op = of(full, kind)[0]
        options = alternatives(full, op, f, library)
        assert len(options) >= 2, kind
        for a in options:
            after = apply_patch(full, EdlPatch(label=a.name, ops=a.ops), 2, assets)
            assert next(o for o in after.ops if o.id == op.id).params != op.params


def test_an_op_with_only_what_it_needs_has_alternatives() -> None:
    f = long_story()
    _, full = run(f, direction(speed_up=[nth(f, "wait")], **ALL))
    library = shelf()
    needed = {
        OpType.ZOOM: ("move", "scale"),
        OpType.SFX: ("assetId",),
        OpType.MUSIC: ("assetId",),
        OpType.CAPTION: ("words",),
    }
    for kind, names in needed.items():
        op = of(full, kind)[0]
        bare = op.model_copy(update={"params": {k: op.params[k] for k in names}})
        ops = [bare if o.id == op.id else o for o in full.ops]
        assert alternatives(full.model_copy(update={"ops": ops}), bare, f, library), kind


def test_words_said_too_fast_are_shown_a_little_earlier() -> None:
    text = "Particularly extraordinary circumstances notwithstanding"
    f = footage(speak((1, "A calm start."), (5, text), (9, "The end."), step=0.27), 12)
    _, after = run(f, direction(captions="medium"))
    fast = next(
        o for o in of(after, OpType.CAPTION) if o.params["words"][0]["text"].startswith("P")
    )
    first = next(w for w in f.words if w.text == "Particularly")
    assert 0.2 < first.start - fast.start_tick / 705_600_000 <= 0.5
    assert abs(fast.params["words"][0]["startMs"] / 1000 + fast.start_tick / 705_600_000 - 5) < 0.04


def test_subtitle_files() -> None:
    f = footage(STORY, 20)
    _, after = run(f, direction(remove=[0], captions="medium"))
    srt = subtitles(after, "srt").split("\n")
    assert srt[0] == "1" and " --> " in srt[1] and srt[2].startswith("Do you know")
    assert srt[1].startswith("00:00:0") and "," in srt[1]
    assert subtitles(after, "vtt").startswith("WEBVTT\n\n1\n00:00:0")
    assert "tiny bridge" not in subtitles(after, "txt")


def test_a_word_with_a_hyphen_stays_whole() -> None:
    f = footage(speak((0, "This is an institute -wide list of courses.")), 8)
    _, after = run(f, direction(captions="medium"))
    said = [w["text"] for o in of(after, OpType.CAPTION) for w in o.params["words"]]
    assert "institute-wide" in said and "-wide" not in said
