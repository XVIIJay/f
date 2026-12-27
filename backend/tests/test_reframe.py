"""Other picture shapes: sizes, layouts, the virtual camera, and a line moved to the front."""

import itertools
import random
from typing import Any

import numpy as np
import pytest

from offcut.analysis.camera import _Smoother, solve, thin
from offcut.analysis.subjects import SubjectsAnalysis, find_facecam, find_shots
from offcut.brain import director, outcome
from offcut.brain.forms import Ask
from offcut.brain.framing import Shot, Shots, framing_ops, inside, plan_framing
from offcut.brain.rules import by_rules
from offcut.brain.scope import Target, TickRange, propose, violations
from offcut.compiler import along, output_size
from offcut.edl import OpType
from offcut.media.look import panes_at
from offcut.media.render import split_chunks
from offcut.timebase import ticks_to_samples

from .polish_ops import op
from .test_brain import STORY, BagOfWords, Scripted, budget, footage
from .test_brain import edl as edit_of
from .test_compiler import TPF, codes, cut, doc
from .test_polish_compile import plan

BOX = [0.02, 0.6, 0.3, 0.35]


@pytest.mark.parametrize(
    ("source", "aspect", "size"),
    [
        ((1920, 1080), "9:16", (1080, 1920)), ((1920, 1080), "4:5", (1080, 1350)),
        ((1920, 1080), "1:1", (1080, 1080)), ((1920, 1080), "16:9", (1920, 1080)),
        ((960, 540), "9:16", (540, 960)), ((1080, 1920), "16:9", (1920, 1080)),
        ((3840, 2160), "9:16", (2160, 3840)), ((1080, 1920), "9:16", (1080, 1920)),
    ],
)  # fmt: skip
def test_sizes(source: tuple[int, int], aspect: str, size: tuple[int, int]) -> None:
    assert output_size(*source, aspect) == size


def framings(p: Any) -> list[tuple[int, int, str]]:
    return [(x.start, x.end, x.params["layout"]) for x in p.layers if x.type == "reframe"]


def test_framing_is_ignored_in_the_shape_of_the_recording() -> None:
    assert plan(op("reframe", "r", 0, 500)).layers == ()


def test_a_layout_changes_only_at_a_cut() -> None:
    a = op("reframe", "a", 0, 300, layout="crop", x=0.2)
    b = op("reframe", "b", 300, 1000, layout="fill")
    # Nothing happens in the picture at 300, so the longer one decides for the whole run.
    assert framings(plan(a, b, aspect="9:16")) == [(0, 1000, "fill")]
    # With a jump, each side has its own. So it does if the recording itself cuts there.
    assert framings(plan(a, b, cut("c", 280, 320), aspect="9:16")) == [
        (0, 280, "crop"), (280, 960, "fill"),
    ]  # fmt: skip
    b["params"]["atShot"] = True
    assert framings(plan(a, b, aspect="9:16")) == [(0, 300, "crop"), (300, 1000, "fill")]


def test_every_frame_has_a_layout_and_changes_only_at_jumps_whatever_is_cut() -> None:
    rng = random.Random(4)
    for _ in range(200):
        edges = [0, *sorted(rng.sample(range(20, 980), 5)), 1000]
        ops = [
            op(
                "reframe",
                f"r{a}",
                a,
                b,
                layout=rng.choice(["crop", "fill"]),
                atShot=rng.random() > 0.5,
            )
            for a, b in itertools.pairwise(edges)
            if rng.random() > 0.2
        ]
        spots = sorted(rng.sample(range(0, 1000, 10), 6))
        ops += [cut(f"c{a}", a, b) for a, b in zip(spots[::2], spots[1::2], strict=True)]
        p = plan(*ops, aspect="9:16")
        found = framings(p)
        assert found[0][0] == 0 and found[-1][1] == p.total_frames
        jumps = {y.out_start for x, y in itertools.pairwise(p.segments) if x.src_end != y.src_start}
        shots = {
            p.output(o["startTick"] // TPF)
            for o in ops if o["type"] == "reframe" and o["params"]["atShot"]
        }  # fmt: skip
        for x, y in itertools.pairwise(found):
            assert x[1] == y[0] and y[0] in jumps | shots


def test_camera_paths_pass_into_each_other_where_nothing_jumps() -> None:
    a = op("reframe", "a", 0, 300, x=0.2)
    b = op("reframe", "b", 300, 1000, x=0.8)
    path = plan(a, b, aspect="9:16").layers[0].params["path"]
    xs = [along(path, k, 0.5, 0.5)[0] for k in range(1000)]
    assert xs[0] == pytest.approx(0.2) and xs[-1] == pytest.approx(0.8)
    assert max(abs(y - x) for x, y in itertools.pairwise(xs)) < 0.6 / 12


def test_two_pictures_need_a_box() -> None:
    e = doc(op("reframe", "r", 0, 100, layout="split"))
    assert codes({**e, "aspect": "9:16"}) == {"PARAMS"}


def test_windows_stay_inside_the_picture_and_keep_its_proportions() -> None:
    rng = random.Random(1)
    for _ in range(300):
        shape, source = rng.choice([9 / 16, 1, 0.8, 16 / 9]), rng.choice([16 / 9, 4 / 3, 9 / 16])
        layout = rng.choice(["crop", "stack", "split", "pip", "fill"])
        params = {
            "layout": layout, "x": rng.random(), "y": rng.random(), "path": [], "box": BOX,
            "share": 0.36, "corner": "topLeft", "shape": shape, "source": source,
        }  # fmt: skip
        for pane in panes_at(params, 0):
            x, y, w, h = pane.of
            assert min(x, y) >= -1e-9 and x + w <= 1 + 1e-9 and y + h <= 1 + 1e-9
            to = pane.to[2] * shape / pane.to[3]
            assert w * source / h == pytest.approx(to, rel=1e-6)


# --- a line moved to the front ----------------------------------------------------------------


def opened(*ops: dict[str, Any], at: tuple[int, int] = (600, 660), **more: Any) -> Any:
    opening = {"startTick": at[0] * TPF, "endTick": at[1] * TPF}
    return plan(*ops, opening=opening, **more)


def test_the_opening_plays_first_and_only_once() -> None:
    p = opened(cut("c", 0, 100))
    assert [(s.src_start, s.src_end, s.out_start) for s in p.segments] == [
        (600, 660, 0), (100, 600, 60), (660, 1000, 560),
    ]  # fmt: skip
    assert p.total_frames == 900
    shown = sorted(s.source(k) for s in p.segments for k in range(s.frames))
    assert shown == list(range(100, 1000))


def test_ops_follow_the_line_that_moved() -> None:
    p = opened(
        *(
            op("zoom", i, a, a + 30, move="hold", scale=1.2)
            for i, a in (("a", 610), ("b", 100), ("c", 700))
        )
    )
    assert {x.op_id: (x.start, x.end) for x in p.layers} == {
        "a": (10, 40), "b": (160, 190), "c": (700, 730),
    }  # fmt: skip


def test_music_from_the_start_also_plays_under_the_opening() -> None:
    p = opened(op("music", "m", 0, 1000, assetId="song"))
    assert p.music[0].start == 0


def test_a_volume_change_on_the_line_that_moved_goes_with_it() -> None:
    p = opened(op("audioMix", "v", 610, 640, gainDb=-6))
    assert [(a, b) for a, b, _ in p.gains] == [tuple(ticks_to_samples(f * TPF) for f in (10, 40))]


def test_what_begins_in_a_pause_before_the_moved_line_goes_with_it() -> None:
    p = opened(
        cut("pause", 580, 600),
        op("zoom", "z", 590, 640, move="hold", scale=1.2),
        op("zoom", "x", 560, 575, move="hold", scale=1.2),
    )
    assert {x.op_id: (x.start, x.end) for x in p.layers} == {"z": (0, 40), "x": (620, 635)}


def test_the_opening_is_rendered_apart() -> None:
    chunks = split_chunks(opened())
    assert chunks[0].start == 0 and chunks[0].frames == 60
    assert [c.start for c in chunks] == sorted(c.start for c in chunks)
    assert sum(c.frames for c in chunks) == 1000


# --- the camera -------------------------------------------------------------------------------


def test_the_smoother_solves_its_equations() -> None:
    rng = np.random.default_rng(0)
    weights, right = rng.random(80) + 0.05, rng.random(80)
    d1, d2 = np.diff(np.eye(80), axis=0), np.diff(np.eye(80), 2, axis=0)
    matrix = np.diag(weights) + 3 * d1.T @ d1 + 40 * d2.T @ d2
    np.testing.assert_allclose(
        _Smoother(weights, 3, 40).solve(right), np.linalg.solve(matrix, right), atol=1e-10
    )


def test_the_camera_rests_while_the_subject_only_sways_and_follows_a_walk() -> None:
    t = np.arange(0, 60, 0.2)
    walk = np.interp(t, [0, 30, 34, 60], [0.3, 0.3, 0.7, 0.7])
    sway = 0.02 * np.sin(t * 2)
    known = np.random.default_rng(1).random(len(t)) > 0.2
    camera = solve((walk + sway).tolist(), known.tolist(), 0.2)
    assert np.abs(camera - walk - sway).max() < 0.12  # a 9:16 crop reaches 0.158 to each side
    still = np.abs(np.diff(camera[t < 25])) < 0.001
    assert still.mean() > 0.95
    assert np.abs(np.diff(camera, 2)).max() / 0.04 < 0.5  # no jerk


def test_very_short_shots_work() -> None:
    for n in range(1, 8):
        quick = np.linspace(0.1, 0.9, n).tolist()
        assert len(solve(quick, [True] * n, 0.2)) == n


def test_fewer_points_give_the_same_path() -> None:
    path = [(i * 6, float(np.sin(i / 20)) / 4 + 0.5, 0.5) for i in range(400)]
    less = thin(path)
    xs = np.interp([p[0] for p in path], [p[0] for p in less], [p[1] for p in less])
    assert len(less) < 200 and np.abs(xs - [p[1] for p in path]).max() < 0.0005


# --- what is in a shot ------------------------------------------------------------------------


def seen(n: int, *people: Any, **more: Any) -> SubjectsAnalysis:
    """`people` give a box for each look, or None."""
    faces = [[b for p in people if (b := p(i))] for i in range(n)]
    return SubjectsAnalysis(
        **{"step": 6, "faces": faces, "moving": [(0.5, 0.5, 0.0)] * n, "busy": [0.1] * n,
           "shots": []} | more
    )  # fmt: skip


def at(x: float, w: float = 0.08) -> Any:
    return lambda i: (x - w / 2, 0.3, w, 0.15)


def test_each_shot_gets_the_layout_that_fits() -> None:
    f = footage(STORY, 60)
    total = f.total // 6

    def layouts(s: SubjectsAnalysis, **more: Any) -> list[str]:
        return [o.params["layout"] for o in framing_ops(s, f, 16 / 9, **more)[0]]

    assert layouts(seen(total, at(0.3))) == ["crop"]
    assert layouts(seen(total, at(0.25), at(0.75))) == ["split"]
    assert layouts(seen(total)) == ["fill"]
    assert layouts(seen(total, moving=[(0.3, 0.5, 0.9)] * total)) == ["crop"]
    assert layouts(seen(total, at(0.1), facecam=(0.0, 0.7, 0.2, 0.3))) == ["stack"]
    ops, notes = framing_ops(seen(total, at(0.3)), f, 16 / 9, "split")
    assert ops[0].params["layout"] == "crop" and "second person" in notes[0]


def test_ops_tile_the_recording_and_keep_a_walking_person_inside() -> None:
    f = footage(STORY, 120)
    n = f.total // 6
    s = seen(n, lambda i: at(0.5 + 0.35 * float(np.sin(i / 40)))(i), shots=[900, 2400])
    ops, _ = framing_ops(s, f, 16 / 9)
    spans = [(o.start_tick, o.end_tick) for o in ops]
    assert spans[0][0] == 0 and spans[-1][1] == f.total * f.ticks_per_frame
    assert all(a[1] == b[0] for a, b in itertools.pairwise(spans)) and len(spans) == 3
    good, looks = inside(s, ops, f.ticks_per_frame, 16 / 9, 9 / 16)
    assert looks > 500 and good / looks > 0.97


def test_cuts_in_the_recording_are_found_to_the_frame() -> None:
    rng = np.random.default_rng(2)
    a, b = (rng.integers(0, 255, (36, 64)) for _ in range(2))
    frames = np.stack(
        [np.roll(a, i // 3, 1) if i < 40 else np.roll(b, i // 3, 1) for i in range(90)]
    )
    smooth = np.stack([np.linspace(0, 200, 64)[None].repeat(36, 0) + i for i in range(40)])
    assert find_shots(np.concatenate([smooth, frames]).astype(np.uint8))[0] == 40
    assert find_shots(smooth.astype(np.uint8)) == []


def test_a_facecam_is_a_small_still_face_away_from_the_middle() -> None:
    lines = np.zeros((360, 640), np.float32)
    down = lines.copy()
    lines[260:, 160] = down[260, :160] = 60
    faces: Any = [[(0.09, 0.78, 0.06, 0.1)]] * 50
    box = find_facecam(faces, [0.6] * 50, lines, down)
    assert box and box == pytest.approx((0, 0.7236, 0.2508, 0.2764), abs=0.002)
    assert find_facecam(faces, [0.05] * 50, lines, down) is None  # nothing else moves
    assert find_facecam([[(0.45, 0.4, 0.06, 0.1)]] * 50, [0.6] * 50, lines, down) is None


# --- asking for it ----------------------------------------------------------------------------


def test_requests_name_the_shape() -> None:
    f = footage(STORY, 20)

    def ask(text: str, **more: Any) -> tuple[Any, Any, bool]:
        planned = director.make_plan(Ask(text, **more), f, None, BagOfWords(), budget())
        d = planned.draft.directions[0]
        return d.aspect, d.layout, d.cut

    assert ask("make it vertical") == ("9:16", None, False)
    assert ask("square version with split screen") == ("1:1", "split", False)
    assert ask("put my facecam on top for tiktok")[:2] == ("9:16", "stack")
    assert ask("back to landscape")[0] == "16:9"
    assert ask("remove the pauses") == (None, None, True)
    assert ask("make it vertical", scope=[(1.0, 3.0)])[0] is None
    assert ask("closer please", mode="reframe")[0] == "9:16"


def test_only_a_request_for_it_changes_the_shape() -> None:
    f = footage(STORY, 20)
    base = edit_of(f)
    ops, _ = framing_ops(seen(100, at(0.3)), f, 16 / 9)
    kinds = {OpType.REFRAME}
    after = propose(base, ops, Target(), kinds, aspect="9:16")
    assert after.aspect == "9:16" and violations(base, after, Target(), kinds, "9:16") == []
    assert [i.code for i in violations(base, after, Target(), kinds)] == ["OUT_OF_SCOPE"]
    part = Target(kind="ranges", ranges=[TickRange(start_tick=0, end_tick=f.ticks_per_frame * 90)])
    assert violations(base, after, part, kinds, "9:16")


def test_a_plan_frames_first_and_going_back_keeps_the_framing() -> None:
    f = footage(STORY, 20)
    d = by_rules(Ask("make it vertical"), f, BagOfWords()).directions[0]
    looks = seen(100, at(0.3))
    result = outcome.outcome(edit_of(f), f, d, Target(), None, lambda: looks)
    after = outcome.apply(edit_of(f), result)
    assert after.aspect == "9:16" and [o.type for o in after.ops] == [OpType.REFRAME]
    # The person can take the plan without that part.
    assert outcome.apply(edit_of(f), result, ["cut"]).aspect == "source"
    back = d.model_copy(update={"aspect": "source"})
    again = outcome.apply(after, outcome.outcome(after, f, back, Target(), None, lambda: looks))
    assert again.aspect == "source" and again.ops == after.ops


def test_a_model_chooses_layouts_and_impossible_ones_go_back() -> None:
    f = footage(STORY, 20)
    looks = seen(100, at(0.3))

    def answer(layout: Any) -> Shots:
        return Shots(shots=[Shot(n=0, layout=layout, subject=0, why="Because")])

    model = Scripted(answer("split"), answer("fill"))
    ops, notes, who = plan_framing(looks, f, 16 / 9, None, "vertical", model, budget())
    assert [o.params["layout"] for o in ops] == ["fill"] and ops[0].reason == "Because"
    assert notes == [] and who == model.name
    assert "split needs two people" in str([bad.problems for bad in model.prompts[-1][3]])


def test_the_fast_crop_is_the_same_picture() -> None:
    import cv2

    from offcut.media.compose import _stretch

    rng = np.random.default_rng(0)
    p = cv2.GaussianBlur(rng.integers(0, 255, (1080, 1920), np.uint8), (0, 0), 1.2)
    for x in (0.0, 1920 - 607.5, *rng.uniform(0, 1920 - 607.5, 6)):
        m = np.array([[0.5625, 0, x + 0.28125 - 0.5], [0, 0.5625, 0.28125 - 0.5]])
        fast = _stretch(p, m, 1080, 1920)
        flags = cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP
        exact = cv2.warpAffine(p, m, (1080, 1920), flags=flags, borderMode=cv2.BORDER_REPLICATE)
        assert fast is not None and fast.shape == (1920, 1080)
        assert np.abs(fast.astype(int) - exact).max() <= 3
    odd = np.array([[0.7301, 0, 3.0], [0, 0.7301, 3.0]])
    assert _stretch(p, odd, 1080, 1350) is None
