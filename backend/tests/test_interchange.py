"""Projects for other editors: read back, played back, and compared with Offcut's own render."""

import itertools
import subprocess
import wave
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import replace
from fractions import Fraction
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import cv2
import numpy as np
import opentimelineio as otio
import pytest

from offcut.interchange import check, fcpxml, package, xmeml
from offcut.interchange.timeline import (
    Clip,
    Media,
    Motion,
    Parts,
    Timeline,
    Track,
    baked_ranges,
    build,
    fidelity,
    motion,
)
from offcut.media import mix
from offcut.media.look import look_at
from offcut.media.probe import Probe, probe
from offcut.media.render import EncodeSettings, render_chunk, split_chunks
from offcut.timebase import AUDIO_RATE

from .media_factory import make_video
from .polish_ops import op, words
from .test_compiler import TPF, cut
from .test_polish_compile import plan
from .test_polish_media import TPF as TPF30
from .test_polish_media import cut as cut30
from .test_polish_media import edl as media_edl
from .test_polish_media import sound

RATE = Fraction(30000, 1001)


def busy(**more: Any) -> Any:
    return plan(*OPS, **more)


OPS = (
        cut("c1", 100, 150), cut("c2", 400, 460),
        op("zoom", "z", 200, 300, move="push", scale=1.4, x=0.3, y=0.4),
        op("zoom", "w", 500, 540, move="whip", scale=1.3),
        op("effect", "f", 320, 340, kind="flash"),
        op("speed", "s", 700, 760, startPercent=200, endPercent=200),
        op("caption", "t", 300, 360, words=words("one --> two")),
        op("sfx", "b", 600, 601, assetId="hit"),
        op("audioMix", "g", 610, 650, gainDb=-6),
    )  # fmt: skip


# --- keyframes --------------------------------------------------------------------------------


@pytest.mark.parametrize("aspect", ["source", "9:16", "1:1"])
def test_keyframes_show_the_same_part_of_the_picture(aspect: str) -> None:
    path = [[0, 0.3, 0.5], [40, 0.6, 0.5], [90, 0.55, 0.5]]
    p = plan(
        op("reframe", "r", 0, 1000, layout="crop", x=0.4, y=0.5, path=path),
        op("zoom", "z", 20, 70, move="follow", scale=1.5, x=0.4, y=0.6),
        op("zoom", "y", 80, 95, move="snap", scale=1.2),
        aspect=aspect,
    )  # fmt: skip
    keys = motion(p, 10, 110)
    assert len(keys) < 60
    for frame in range(10, 110):
        look = look_at(p.layers, frame, 30)
        k = frame - 10
        scale, x, y = (
            float(np.interp(k, [m.at for m in keys], [getattr(m, n) for m in keys]))
            for n in ("scale", "x", "y")
        )
        for sx, sy in ((0.5, 0.5), (0.45, 0.6)):
            of = look.panes[0].of if look.panes else (0, 0, 1, 1)
            wanted = (
                (((sx - of[0]) / of[2] - look.x) * look.zoom + 0.5) * p.width,
                (((sy - of[1]) / of[3] - look.y) * look.zoom + 0.5) * p.height,
            )
            shown = (
                p.width / 2 + x + (sx - 0.5) * p.source_width * scale,
                p.height / 2 + y + (sy - 0.5) * p.source_height * scale,
            )
            assert shown == pytest.approx(wanted, abs=1.1)


def one(media: Media, clip: Clip, w: int = 1920, h: int = 1080) -> Timeline:
    return Timeline(
        "t", RATE, w, h, 300, (media,), (Track("Recording", "footage", "video", (clip,)),), ()
    )


def test_positions_have_the_units_of_a_real_premiere_export() -> None:
    # A 3840x1080 recording moved to (-300, 560) in an HD sequence, as Premiere itself wrote it.
    media = Media("m", "a", "media/a.mp4", "video", 300, 3840, 1080)
    keys = (Motion(0, 1.0, -300 - 960, 560 - 540),)
    root = ET.fromstring(xmeml.write(one(media, Clip("c", "m", 0, 100, 20, keys))))
    centre = next(p for p in root.iter("parameter") if p.findtext("parameterid") == "center")
    assert float(centre.findtext("value/horiz") or 0) == pytest.approx(-0.328125)
    assert float(centre.findtext("value/vert") or 0) == pytest.approx(0.0185185, abs=1e-6)


def test_fcpxml_measures_from_the_fitted_picture_with_up_as_positive() -> None:
    media = Media("m", "a", "media/a.mp4", "video", 300, 1920, 1080, first=900)
    keys = (Motion(0, 1080 / 1080, 108, 54), Motion(30, 1.5, 0, 0))
    data = fcpxml.write(one(media, Clip("c", "m", 0, 100, 20, keys), 1080, 1080))
    adjust = next(ET.fromstring(data).iter("adjust-transform"))
    assert adjust.attrib == {"position": "10 -5", "scale": "1.777778 1.777778"}
    times = [k.attrib["time"] for k in adjust.iter("keyframe")][:2]
    assert times == ["920920/30000s", "950950/30000s"]  # in the time of the file, with its timecode


# --- structure --------------------------------------------------------------------------------


@pytest.mark.parametrize("name", ["a.xml", "a.fcpxml"])
def test_other_programs_read_the_same_clips(name: str, tmp_path: Path) -> None:
    p = busy()
    if name == "a.fcpxml":  # this reader takes 29.97 for 29
        ops = [
            {
                **o,
                "startTick": o["startTick"] // TPF * TPF30,
                "endTick": o["endTick"] // TPF * TPF30,
            }
            for o in OPS
        ]
        p = media_edl(*ops, frames=1000)
    (tmp_path / "m").mkdir()
    recording = Media(
        "m0", "rec", "media/rec é.mp4", "video", 1000, p.source_width, p.source_height
    )
    voice = Media("m1", "sound", "media/sound.wav", "audio", 1000)
    baked = [
        ((a, b), Media(f"b{a}", f"e{a}", f"media/e{a}.mp4", "video", b - a, p.width, p.height))
        for a, b in baked_ranges(p)
    ]
    t = build("Test & <more>", p, Parts(recording, [voice], baked=baked))
    kept = [s for s in p.segments if s.plain]
    fps = float(p.rate)
    write = xmeml.write if name == "a.xml" else fcpxml.write
    (tmp_path / name).write_bytes(write(t))
    adapter = "fcp_xml" if name == "a.xml" else "fcpx_xml"
    found: Any = otio.adapters.read_from_file(str(tmp_path / name), adapter_name=adapter)
    if not isinstance(found, otio.schema.Timeline):
        found = next(iter(found.find_children(descended_from_type=otio.schema.Timeline)))
    main = [
        c for c in found.find_clips()
        if unquote(getattr(c.media_reference, "target_url", "")) == recording.file
    ]  # fmt: skip
    assert len(main) == len(kept)
    for c, s in zip(main, kept, strict=True):
        at = c.transformed_time_range(c.trimmed_range(), found.tracks)
        assert round(at.start_time.rescaled_to(fps).value) == s.out_start
        assert round(at.duration.rescaled_to(fps).value) == s.frames


def test_a_project_that_differs_from_the_edit_is_refused(tmp_path: Path) -> None:
    p = busy()
    recording = Media("m0", "r", "media/r.mp4", "video", 1000, p.source_width, p.source_height)
    t = build("Test", p, Parts(recording))
    good = xmeml.write(t)
    path = tmp_path / "x.xml"
    for data, passes in ((good, True), (good.replace(b"<start>100<", b"<start>101<"), False)):
        path.write_bytes(data)
        result = check.compare(p, t, {"premiere": path}, tmp_path, {recording.file})
        assert result[0]["passed"] is passes
    path.write_bytes(good)
    assert "missing" in check.compare(p, t, {"premiere": path}, tmp_path, set())[0]["detail"]


def test_captions_that_overlap_get_two_tracks(tmp_path: Path) -> None:
    ops = [op("caption", f"t{a}", a, a + 40, words=words("one")) for a in (200, 240, 600)]
    p = plan(*ops, opening={"startTick": 610 * TPF, "endTick": 630 * TPF})
    layers = [replace(x, start=0, end=30) if i == 0 else x for i, x in enumerate(p.layers)]
    size = (p.width, p.height)
    made = [
        (x, Media(f"c{i}", "c", f"media/{i}.png", "image", 1, *size)) for i, x in enumerate(layers)
    ]
    recording = Media("m0", "r", "media/r.mp4", "video", 1000, p.source_width, p.source_height)
    t = build("Test", p, Parts(recording, captions=made))
    for track in t.video:
        assert all(a.end <= b.start for a, b in itertools.pairwise(track.clips))
    assert sum(len(x.clips) for x in t.video if x.role == "captions") == len(made)


def test_the_report_names_everything_once() -> None:
    p = busy()
    rows = {r.name: r for r in fidelity(p)}
    assert rows["Cuts"].count == len(p.segments) - 1 and rows["Cuts"].premiere == "editable"
    assert (rows["Zooms"].resolve, rows["Zooms"].otio) == ("editable", "left out")
    assert rows["Whip zooms"].premiere == "approximated" == rows["Captions"].resolve
    assert rows["Flashes"].premiere == rows["Speed changes"].resolve == "baked"
    counted = sum(r.count for r in rows.values()) - rows["Cuts"].count
    assert counted == len(p.layers) + len(p.sounds) + len(p.gains) + 1


@pytest.mark.parametrize(
    ("name", "safe"), [("../../etc/passwd", "_.._etc_passwd"), ("a\nb:c", "a_b_c"), ("..", "file")]
)
def test_names_stay_inside_the_folder(name: str, safe: str) -> None:
    assert package.safe_name(name) == safe


# --- playing it back --------------------------------------------------------------------------


@pytest.fixture(scope="module")
def exported(tmp_path_factory: pytest.TempPathFactory) -> tuple[Any, Probe, Path, Path, Any]:
    tmp = tmp_path_factory.mktemp("export")
    source = make_video(tmp / "talk.mp4", Fraction(30), 8)
    p, _ = probe(source)
    compiled = media_edl(
        cut30("c1", 40, 60),
        cut30("c2", 100, 118),
        op("zoom", "z", 62, 95, TPF30, move="push", scale=1.5, x=0.3, y=0.4),
        op("effect", "f", 120, 130, TPF30, kind="flash"),
        op("effect", "h", 0, 30, TPF30, kind="title", text="A title", place="top"),
        op("effect", "w", 196, 208, TPF30, kind="bigText", text="WOW", design="gold"),
        op("effect", "l", 212, 224, TPF30, kind="spotlight", x=0.3, y=0.4),
        op("speed", "s", 150, 180, TPF30, startPercent=150, endPercent=150),
        op("caption", "t", 65, 90, TPF30, words=words("one two")),
        op("sfx", "b", 70, 71, TPF30, assetId="hit"),
        op("sfx", "b2", 72, 73, TPF30, assetId="hit", pitchPercent=3),
        op("music", "m", 0, 240, TPF30, assetId="song", duckDb=3),
        op("audioMix", "g", 190, 210, TPF30, gainDb=-6),
        frames=240,
    )
    rng = np.random.default_rng(1)
    pcm = (rng.normal(0, 2500, (8 * AUDIO_RATE, 2))).astype(np.int16)
    given = package.Input(
        name="My / talk", source=source, filename="talk.mp4", probe=p, plan=compiled,
        subtitles="1\n", tracks=[pcm], voice=mix.Voice([(1.0, 2.5), (4.5, 5.5)], -20.0),
        files=sound(tone=220), pictures={}, media=True, preset="ultrafast",
        assets=[
            {"name": "Song", "kind": "music", "author": "A\nB", "licence": "CC0", "source": "x",
             "licence_url": "", "attribution": None}
        ],
    )  # fmt: skip
    report = package.make(given, tmp / "project", tmp / "out.zip", lambda f: None)
    with zipfile.ZipFile(tmp / "out.zip") as z:
        z.extractall(tmp / "unpacked")
    root = next((tmp / "unpacked").iterdir())
    return given, p, root, source, report


def test_the_package_is_complete(exported: Any) -> None:
    _, _, root, _, report = exported
    names = {str(p.relative_to(root)) for p in root.rglob("*") if p.is_file()}
    assert (
        report["ok"] and all(c["passed"] for c in report["checks"]) and len(report["checks"]) == 3
    )
    assert {
        "captions.srt",
        "licences.txt",
        "README.txt",
        "fonts/fonts.txt",
        "media/talk.mp4",
    } <= names
    assert any(n.startswith("fonts/") and n.endswith(".ttf") for n in names)
    assert "By: A B" in (root / "licences.txt").read_text()
    assert "not by" in (root / "README.txt").read_text()


def play_sound(root: Path, frames: int) -> np.ndarray:
    """What an editor plays from the Premiere project."""
    project = ET.parse(next(root.glob("*.xml"))).getroot()
    files = {
        f.attrib["id"]: unquote(f.findtext("pathurl") or "") for f in project.iter("file") if len(f)
    }
    per = AUDIO_RATE // 30
    out = np.zeros((frames * per, 2))
    for track in project.findall("sequence/media/audio/track"):
        channel = int(track.attrib["currentExplodedTrackIndex"])
        for c in track.findall("clipitem"):
            a, b, first = (int(c.findtext(k) or 0) for k in ("start", "end", "in"))
            file = c.find("file")
            assert file is not None
            with wave.open(str(root / files[file.attrib["id"]])) as w:
                data = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2) / 32767
            part = data[first * per : (first + b - a) * per, channel]
            level = next(
                (p for p in c.iter("parameter") if p.findtext("parameterid") == "level"), None
            )
            gain = np.ones(len(part))
            if level is not None:
                gain *= float(level.findtext("value") or 1)
                if keys := level.findall("keyframe"):
                    at = [(int(k.findtext("when") or 0) - first) * per for k in keys]
                    gain = np.interp(
                        np.arange(len(part)), at, [float(k.findtext("value") or 0) for k in keys]
                    )
            out[a * per : a * per + len(part), channel] += part * gain
    return out


def test_the_project_sounds_like_the_finished_video(exported: Any, tmp_path: Path) -> None:
    given, _, root, _, _ = exported
    mix.render_audio(list(given.tracks), given.plan, tmp_path / "m.f32", given.voice, given.files)
    wanted = np.fromfile(tmp_path / "m.f32", np.float32).reshape(-1, 2)
    played = play_sound(root, given.plan.total_frames)
    error = np.sqrt(((played - wanted) ** 2).mean()) / np.sqrt((wanted**2).mean())
    assert error < 0.06  # the soft edges at cuts, and volume curves drawn as straight lines


def frames_of(path: Path, w: int, h: int) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "gray", "-"],
        capture_output=True, check=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w)


def test_the_project_looks_like_the_finished_video(exported: Any, tmp_path: Path) -> None:
    given, p, root, source, _ = exported
    plan_ = replace(given.plan, layers=tuple(x for x in given.plan.layers if x.type != "caption"))
    parts = []
    for c in split_chunks(plan_):
        path = tmp_path / f"{c.index}.mp4"
        render_chunk(source, p, plan_, c, EncodeSettings("ultrafast", 10), path, 2)
        parts.append(frames_of(path, plan_.width, plan_.height))
    wanted = np.concatenate(parts).astype(np.float32)

    project = ET.parse(next(root.glob("*.xml"))).getroot()
    files = {
        f.attrib["id"]: unquote(f.findtext("pathurl") or "") for f in project.iter("file") if len(f)
    }
    w, h = plan_.width, plan_.height
    shown = np.zeros_like(wanted)
    for track in project.findall("sequence/media/video/track")[:2]:  # the recording and effects
        for c in track.findall("clipitem"):
            a, b, first = (int(c.findtext(k) or 0) for k in ("start", "end", "in"))
            file = c.find("file")
            assert file is not None
            data = frames_of(root / files[file.attrib["id"]], p.width, p.height)
            keys: dict[str, list[tuple[float, ...]]] = {"scale": [(0, 100)], "center": [(0, 0, 0)]}
            for q in c.iter("parameter"):
                name = q.findtext("parameterid") or ""
                rows = []
                for k in q.findall("keyframe") or [q]:
                    v = k.find("value")
                    assert v is not None
                    values = [float(x.text or 0) for x in (v if len(v) else [v])]
                    rows.append((float(k.findtext("when") or 0), *values))
                keys[name] = rows
            for f in range(a, b):
                at = first + f - a
                size, x, y = (
                    float(np.interp(at, [r[0] for r in rows], [r[i] for r in rows]))
                    for rows, i in ((keys["scale"], 1), (keys["center"], 1), (keys["center"], 2))
                )
                s = size / 100
                move = np.array(
                    [[s, 0, w / 2 + x * p.width - s * (p.width - 1) / 2 - 0.5],
                     [0, s, h / 2 + y * p.height - s * (p.height - 1) / 2 - 0.5]]
                )  # fmt: skip
                shown[f] = cv2.warpAffine(data[at], move, (w, h), flags=cv2.INTER_LINEAR)
    titled = {
        f for x in plan_.layers if x.params.get("kind") == "title" for f in range(x.start, x.end)
    }
    off = [
        float(np.abs(shown[f] - wanted[f]).mean()) for f in range(len(wanted)) if f not in titled
    ]
    assert max(off) < 5
