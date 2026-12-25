"""What the renderer draws and mixes, measured in the finished file."""

import itertools
import subprocess
from fractions import Fraction
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image

from offcut.compiler import RenderPlan, compile_edl, parse_edl
from offcut.edl import Asset
from offcut.media import flashes, proxy
from offcut.media.bigtext import DESIGNS
from offcut.media.compose import Composer
from offcut.media.mix import SoundFile, Voice, ducking, render_audio
from offcut.media.probe import Probe, probe
from offcut.media.render import EncodeSettings, encode_audio, join, render_chunk, split_chunks
from offcut.media.verify import verify_render
from offcut.timebase import AUDIO_RATE, ticks_per_frame, ticks_to_samples

from .media_factory import H, W, frame_numbers, make_video, read_frames
from .polish_ops import ASSETS, op, words

pytestmark = pytest.mark.media
FPS = Fraction(30)
TPF = ticks_per_frame(FPS)


def edl(
    *ops: dict[str, Any], frames: int, tracks: tuple[int, ...] = (0,), **more: Any
) -> RenderPlan:
    source = {
        "id": "s", "sha256": "a" * 64, "frameRate": {"num": 30, "den": 1}, "durationFrames": frames,
        "width": W, "height": H, "outputAudioTracks": list(tracks),
    }  # fmt: skip
    document = {
        "version": 1, "sources": [source], "tracks": [{"id": "v1", "kind": "video"}],
        "ops": list(ops), "brief": {}, "assets": ASSETS, **more,
    }  # fmt: skip
    return compile_edl(parse_edl(document))


def cut(id_: str, a: int, b: int, **params: Any) -> dict[str, Any]:
    return {
        **op("speed", id_, a, b, TPF),
        "type": "cut",
        "params": {"category": "manual", **params},
    }


@pytest.fixture(scope="module")
def clip(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, Probe]:
    path = make_video(tmp_path_factory.mktemp("clip") / "a.mp4", FPS, 20)
    return path, probe(path)[0]


def picture(clip: tuple[Path, Probe], plan: RenderPlan, tmp: Path, **more: Any) -> Path:
    files = []
    for chunk in split_chunks(plan):
        files.append(tmp / f"{chunk.index}.mp4")
        render_chunk(*clip, plan, chunk, EncodeSettings("ultrafast", 12), files[-1], 2, **more)
    join(files, None, tmp / "out.mp4")
    return tmp / "out.mp4"


def test_speed_ramps_and_freezes_show_the_planned_frames(
    clip: tuple[Path, Probe], tmp_path: Path
) -> None:
    plan = edl(
        op("speed", "fast", 60, 180, TPF, startPercent=100, endPercent=400),
        op("speed", "slow", 200, 230, TPF, startPercent=50, endPercent=50),
        op("effect", "hold", 300, 301, TPF, kind="freeze", seconds=1),
        cut("c", 400, 500),
        frames=600,
    )
    want = [s.source(k) for s in plan.segments for k in range(s.frames)]
    assert frame_numbers(read_frames(picture(clip, plan, tmp_path))) == want
    assert len(want) == plan.total_frames


def test_frames_without_effects_are_untouched_beside_frames_with_effects(
    clip: tuple[Path, Probe], tmp_path: Path
) -> None:
    plan = edl(op("effect", "e", 100, 130, TPF, kind="flash", strength=1), frames=600)
    got = read_frames(picture(clip, plan, tmp_path))
    plain = edl(frames=600)
    (tmp_path / "p").mkdir()
    base = read_frames(picture(clip, plain, tmp_path / "p"))
    change = np.abs(got.astype(int) - base).mean(axis=(1, 2))
    assert change[100] > 60 and change[:100].max() < 1 and change[131:].max() < 1


def frame(value: int = 60) -> bytes:
    """A dark frame with a light square left of the middle."""
    y = np.full((H, W), value, np.uint8)
    y[80:100, 100:120] = 220
    return y.tobytes() + bytes([128]) * (W * H // 2)


def draw(layer: tuple[str, dict[str, Any]], k: int, length: int = 60, **more: Any) -> np.ndarray:
    params = {"path": []} | layer[1] if layer[0] == "zoom" else layer[1]
    name = {"dipBlack": "transition"}.get(layer[0], layer[0])
    ops = [op(name, "x", 0, length, TPF, **params)]
    plan = edl(*ops, frames=max(length, 100), **more)
    out = Composer(W, H, 30, list(plan.layers), plan.caption_style, None).frame(frame(), k)
    return np.frombuffer(out, np.uint8)[: W * H].reshape(H, W)


def centre(y: np.ndarray) -> tuple[float, float]:
    rows, columns = np.nonzero(y > 140)
    return float(columns.mean()), float(rows.mean())


def test_a_zoom_holds_its_target_and_peaks_when_promised() -> None:
    at = {"move": "punch", "scale": 1.5, "x": 110 / W, "y": 90 / H}
    y = draw(("zoom", at), 30)
    # The target is as close to the middle as the picture's edge allows.
    x, row = centre(y)
    half = 0.5 / 1.5
    want = (110 / W - max(110 / W, half)) * 1.5 * W + W / 2
    assert abs(x - want) < 1.5 and abs(row - H / 2) < 1.5
    size = [int((draw(("zoom", at), k) > 140).sum()) for k in range(8)]
    # Motion blur softens the edges on the way, by a pixel or two.
    assert all(b >= 0.99 * a for a, b in itertools.pairwise(size)) and size[0] < size[2] < size[4]
    assert size[4] == pytest.approx(size[7], rel=0.01) and size[7] == pytest.approx(900, rel=0.08)


def light(plan: Any, k: int, fill: int = 120) -> np.ndarray:
    """Brightness of a finished frame over a plain grey picture."""
    raw = bytes([fill]) * (W * H) + bytes([128]) * (2 * (W // 2) * (H // 2))
    composer = Composer(W, H, 30, list(plan.layers), plan.caption_style, None)
    return np.frombuffer(composer.frame(raw, k), np.uint8)[: W * H].reshape(H, W).astype(int)


def test_big_words_arrive_darken_the_picture_and_leave() -> None:
    for design, enter in itertools.product(DESIGNS, ("letters", "slam", "drop", "rise")):
        at = {"kind": "bigText", "text": "WOW yes", "design": design, "enter": enter}
        plan = edl(op("effect", "b", 0, 60, TPF, **at), frames=100)
        y = light(plan, 30)
        assert y.max() > 150, (design, enter)
        assert y[5, 5] < 115  # the picture around them steps back
        ink = np.argwhere(y > 135)
        (top, left), (bottom, right) = ink.min(0), ink.max(0)
        assert abs((left + right) / 2 - W / 2) < 0.04 * W
        assert bottom < 0.76 * H and top > 0.02 * H  # captions keep their place
        assert light(plan, 0).max() < y.max()  # it is still arriving
        assert abs(light(plan, 70) - 120).max() <= 1


def test_a_spotlight_keeps_its_subject_light() -> None:
    at = {"kind": "spotlight", "x": 0.3, "y": 0.4, "size": 0.4, "strength": 1.0}
    y = light(edl(op("effect", "s", 0, 60, TPF, **at), frames=100), 30)
    assert abs(y[int(0.4 * H), int(0.3 * W)] - 120) <= 3 and y[int(0.9 * H), int(0.9 * W)] < 45


def test_a_caption_leaves_out_what_big_words_already_say() -> None:
    style = {"preset": "word"}
    said = op("caption", "t", 0, 60, TPF, words=words("really amazing trick here", 500))
    big = op("effect", "b", 15, 30, TPF, kind="bigText", text="AMAZING!")
    plan = edl(said, big, frames=100, captionStyle=style)
    assert [w["big"] for w in plan.layers[-1].params["words"]] == [False, True, False, False]
    low = slice(int(0.78 * H), H)
    assert light(plan, 10)[low].max() > 200 and light(plan, 25)[low].max() < 125
    without = edl(said, frames=100, captionStyle=style)
    assert light(without, 25)[low].max() > 200


def test_a_dip_is_black_exactly_at_the_join() -> None:
    plan = edl(cut("c", 100, 200), op("transition", "t", 90, 210, TPF, kind="dipBlack"), frames=600)
    composer = Composer(W, H, 30, list(plan.layers), plan.caption_style, None)
    light = [
        np.frombuffer(composer.frame(frame(), k), np.uint8)[: W * H].mean() for k in range(120)
    ]
    assert int(np.argmin(light)) in (99, 100) and min(light) < 25 and light[80] > 60


def test_captions_highlight_the_word_that_is_said() -> None:
    style = {"preset": "karaoke", "accent": "#ff0000"}
    ops = {"words": words("alpha beta gamma delta", 500)}
    plan = edl(op("caption", "t", 0, 60, TPF, **ops), frames=100, captionStyle=style)
    composer = Composer(W, H, 30, list(plan.layers), plan.caption_style, None)

    def red_until(k: int) -> int:
        out = np.frombuffer(composer.frame(frame(), k), np.uint8)
        v = out[W * H + W * H // 4 :].reshape(H // 2, W // 2)
        found = np.nonzero((v[60:] > 190).any(axis=0))[0]
        return int(found.max()) if len(found) else 0

    reach = [red_until(k) for k in (2, 17, 32, 47)]
    assert reach == sorted(set(reach)) and reach[0] > 0


def test_a_picture_is_laid_over_the_video(clip: tuple[Path, Probe], tmp_path: Path) -> None:
    Image.new("RGBA", (64, 32), (255, 255, 255, 255)).save(tmp_path / "logo.png")
    plan = edl(
        op("effect", "o", 0, 90, TPF, kind="overlay", assetId="logo", x=0.5, y=0.85, size=0.2),
        frames=600,
    )
    got = read_frames(picture(clip, plan, tmp_path, pictures={"logo": tmp_path / "logo.png"}))
    assert got[45, 145:160, 140:180].mean() > 225 and got[125, 145:160, 140:180].mean() < 80


# --- sound ---


def sound(*, tone: float = 0.0) -> dict[str, SoundFile]:
    """A click whose loudest point is 20 ms in, and a steady tone as music."""
    hit = np.zeros((4800, 2), np.float32)
    hit[960:1100] = 0.5
    t = np.arange(40 * 96_000) / AUDIO_RATE
    song = np.repeat((0.25 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)[:, None], 2, axis=1)
    made = {a["id"]: Asset.model_validate(a) for a in ASSETS}
    return {"hit": SoundFile(made["hit"], hit), "song": SoundFile(made["song"], song)}


def mixed(
    plan: RenderPlan, tmp: Path, pcm: np.ndarray | None = None, voice: Any = None
) -> np.ndarray:
    tracks = [] if pcm is None else [pcm]
    count = render_audio(tracks, plan, tmp / "m.f32", voice, sound())
    return np.fromfile(tmp / "m.f32", np.float32).reshape(count, 2)[:, 0]


def level(x: np.ndarray, a: float, b: float) -> float:
    part = x[round(a * AUDIO_RATE) : round(b * AUDIO_RATE)]
    return float(20 * np.log10(np.sqrt((part**2).mean()) + 1e-9))


def test_sounds_hit_on_their_frame(clip: tuple[Path, Probe], tmp_path: Path) -> None:
    """Measured after encoding. The limit in the brief is one frame, 33 ms."""
    at = [47, 111, 200, 333, 480]
    ops = [op("sfx", f"s{f}", f, f + 1, TPF, assetId="hit", pitchPercent=f % 3) for f in at]
    plan = edl(*ops, cut("c", 50, 90), frames=600, tracks=())
    render_audio([], plan, tmp_path / "m.f32", None, sound())
    encode_audio(tmp_path / "m.f32", tmp_path / "m.m4a")
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(tmp_path / "m.m4a"), "-ac", "1", "-ar", "48000"]
        + ["-f", "f32le", "-"], capture_output=True, check=True,
    ).stdout  # fmt: skip
    x = np.abs(np.frombuffer(raw, np.float32))
    for f in at:
        wanted = ticks_to_samples(plan.output(f) * TPF)
        near = x[wanted - 4000 : wanted + 4000]
        hit = int(np.argmax(near > 0.5 * near.max())) - 4000
        assert abs(hit) < 0.25 * AUDIO_RATE / 30, (f, hit)


def test_music_steps_back_for_speech_and_returns(tmp_path: Path) -> None:
    plan = edl(op("music", "m", 0, 600, TPF, assetId="song", duckDb=12), frames=600, tracks=())
    x = mixed(plan, tmp_path, voice=Voice([(5.0, 8.0), (8.5, 10.0)], -20))
    free, held = level(x, 2, 4), level(x, 5.5, 9.8)
    assert free - held == pytest.approx(12, abs=0.3)
    assert level(x, 12, 14) == pytest.approx(free, abs=0.3)
    corners = ducking(plan, [(5.0, 8.0), (8.5, 10.0)])
    assert [p for p, _ in corners] == sorted(p for p, _ in corners)


def test_music_plays_through_cuts_without_a_gap_and_drops_before_a_payoff(tmp_path: Path) -> None:
    ops = [
        op("music", "m", 0, 600, TPF, assetId="song", drops=[300 * TPF]),
        cut("a", 100, 160), cut("b", 200, 220),
    ]  # fmt: skip
    plan = edl(*ops, frames=600, tracks=())
    x = mixed(plan, tmp_path)
    back = ticks_to_samples(plan.output(300) * TPF) / AUDIO_RATE
    assert level(x, back - 0.5, back - 0.05) < -80
    steady = [level(x, t, t + 0.1) for t in np.arange(0.2, back - 1, 0.1)]
    assert max(steady) - min(steady) < 0.5
    assert level(x, back + 0.05, back + 0.3) == pytest.approx(steady[0], abs=1)


def test_speech_keeps_its_pitch_at_another_speed(tmp_path: Path) -> None:
    t = np.arange(20 * AUDIO_RATE) / AUDIO_RATE
    tone = np.repeat((8000 * np.sin(2 * np.pi * 300 * t)).astype(np.int16)[:, None], 2, axis=1)
    for percent in (50, 200):
        plan = edl(op("speed", "v", 60, 360, TPF, startPercent=percent, endPercent=percent),
                   frames=600)  # fmt: skip
        x = mixed(plan, tmp_path, tone)
        part = x[3 * AUDIO_RATE : 4 * AUDIO_RATE]
        peak = np.argmax(np.abs(np.fft.rfft(part * np.hanning(len(part)))))
        assert abs(peak - 300) <= 3
        assert level(x, 3, 4) == pytest.approx(level(x, 0.5, 1.5), abs=1)


def test_sound_may_change_before_or_after_the_picture(tmp_path: Path) -> None:
    pcm = np.zeros((20 * AUDIO_RATE, 2), np.int16)
    pcm[:, :] = (np.arange(len(pcm)) // 1600)[:, None] * 10  # the value says which frame it is
    for shift in (-10, 0, 10):
        plan = edl(cut("c", 100, 200, soundShift=shift), frames=600)
        x = mixed(plan, tmp_path, pcm) * 32768 / 10
        said = x[800::1600].round() - np.arange(500)  # in the middle of each frame
        change = int(np.argmax(said > 50))
        assert abs(change - (100 + shift)) <= 1
        assert round(float(x[130 * 1600 + 800])) == 230


# --- the whole file ---


def test_a_finished_video_with_everything_passes_its_checks(
    clip: tuple[Path, Probe], tmp_path: Path
) -> None:
    src, p = clip
    plan = edl(
        cut("c", 100, 160),
        op("zoom", "z", 30, 80, TPF, move="snap", scale=1.3),
        op("caption", "t", 200, 260, TPF, words=words("this is a test")),
        op("sfx", "s", 200, 201, TPF, assetId="hit"),
        op("music", "m", 0, 600, TPF, assetId="song"),
        op("effect", "e", 300, 330, TPF, kind="shake"),
        op("speed", "v", 400, 500, TPF, startPercent=200, endPercent=200),
        frames=600,
    )  # fmt: skip
    files = []
    for chunk in split_chunks(plan):
        files.append(tmp_path / f"{chunk.index}.mp4")
        render_chunk(src, p, plan, chunk, EncodeSettings("ultrafast", 14), files[-1], 2)
    pcm = proxy.decode_pcm(proxy.extract_audio(src, p, tmp_path)[0], tmp_path / "a.pcm")
    render_audio([pcm], plan, tmp_path / "m.f32", Voice([(1, 5)], -20), sound())
    encode_audio(tmp_path / "m.f32", tmp_path / "m.m4a")
    join(files, tmp_path / "m.m4a", tmp_path / "out.mp4")
    report = verify_render(tmp_path / "out.mp4", plan, has_audio=True)
    assert report["ok"], report
    names = {c["name"]: c["passed"] for c in report["checks"]}
    assert names["flashing"] and names["loudness"] and names["true peak"]


def test_flashes_are_counted_like_the_standard_says() -> None:
    def blink(
        per_second: int, share: float = 1.0, colour: Any = (255, 255, 255)
    ) -> list[np.ndarray]:
        frames = []
        for n in range(90):
            f = np.zeros((18, 32, 3), np.uint8)
            if int(n / 30 * per_second * 2) % 2:
                f[:, : round(32 * share)] = colour
            frames.append(f)
        return frames

    assert flashes.measure(blink(3), 30)["light"][0] == 3
    assert flashes.measure(blink(5), 30)["light"][0] == 5
    assert flashes.measure(blink(5, share=0.2), 30)["light"][0] == 0
    assert flashes.measure(blink(5, colour=(255, 0, 0)), 30)["red"][0] == 5
    fade = [np.full((18, 32, 3), v, np.uint8) for v in np.linspace(0, 255, 90)]
    assert flashes.measure(fade, 30)["light"][0] == 0
    assert list(itertools.islice(flashes.measure([], 30), 2)) == ["light", "red"]
