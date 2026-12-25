import subprocess
from fractions import Fraction
from pathlib import Path

import numpy as np
import pytest

from offcut.compiler import RenderPlan, Segment
from offcut.media import proxy
from offcut.media.ffmpeg import MediaError
from offcut.media.mix import render_audio
from offcut.media.probe import Probe, probe
from offcut.media.render import (
    EncodeSettings,
    chunk_hash,
    encode_audio,
    join,
    render_chunk,
    split_chunks,
)
from offcut.media.verify import verify_render

from .media_factory import flash_times, frame_numbers, make_video, read_frames, tone_onsets

pytestmark = pytest.mark.media
NTSC = Fraction(30000, 1001)


def plan_for(p: Probe, ranges: list[tuple[int, int]]) -> RenderPlan:
    segments, out = [], 0
    for a, b in ranges:
        segments.append(Segment(a, b, out))
        out += b - a
    tracks = tuple(range(len(p.audio_tracks)))
    return RenderPlan(
        "s", "a" * 64, p.rate_num, p.rate_den, p.width, p.height, p.width, p.height, tracks,
        tuple(segments), out,
    )  # fmt: skip


def render(src: Path, p: Probe, plan: RenderPlan, tmp: Path) -> Path:
    settings = EncodeSettings("ultrafast", 14)
    files = []
    for chunk in split_chunks(plan):
        files.append(tmp / f"chunk{chunk.index}.mp4")
        render_chunk(src, p, plan, chunk, settings, files[-1], threads=2)
    audio = None
    if p.audio_tracks:
        pcm = [proxy.decode_pcm(f, f.with_suffix(".pcm")) for f in proxy.extract_audio(src, p, tmp)]
        render_audio(pcm, plan, tmp / "mix.f32")
        audio = tmp / "mix.m4a"
        encode_audio(tmp / "mix.f32", audio)
    out = tmp / "out.mp4"
    join(files, audio, out)
    return out


def assert_synced(out: Path, rate: Fraction) -> None:
    """Every flash must have a tone starting within one frame, and no drift."""
    flashes, tones = flash_times(read_frames(out), rate), tone_onsets(out)
    assert len(flashes) > 3
    errors = [float(np.abs(tones - f).min()) for f in flashes]
    assert max(errors) <= 1 / float(rate), errors


@pytest.mark.parametrize("rate", [NTSC, Fraction(25), Fraction(60)])
def test_render_keeps_exactly_the_planned_frames(tmp_path: Path, rate: Fraction) -> None:
    src = make_video(tmp_path / "src.mp4", rate, 130)  # crosses two chunk boundaries
    p, _ = probe(src)
    fps = round(rate)
    assert (p.rate, p.duration_frames, p.variable_frame_rate) == (rate, 130 * fps, False)
    # No range ends during a tone, which would leave a flash with a faded scrap of sound.
    ranges = [
        (0, 7),
        (40, 41),
        (53, 10 * fps - 3),
        (20 * fps, 75 * fps - 4),
        (121 * fps - 5, 130 * fps),
    ]
    plan = plan_for(p, ranges)
    assert len(split_chunks(plan)) == 3
    out = render(src, p, plan, tmp_path)
    assert frame_numbers(read_frames(out)) == [f for a, b in ranges for f in range(a, b)]
    assert_synced(out, rate)
    report = verify_render(out, plan, has_audio=True)
    assert report["ok"], report


def test_phase_offset_does_not_move_frames(tmp_path: Path) -> None:
    """Video starting half a frame after the container start is the worst case for rounding."""
    src = make_video(
        tmp_path / "src.mkv", Fraction(30), 70, vf="settb=1/1000,setpts=PTS+0.5/30/TB",
        output_args=("-copyts", "-fps_mode", "passthrough", "-enc_time_base", "1/1000"),
    )  # fmt: skip
    p, _ = probe(src)
    ranges = [(10, 50), (100, 700), (1700, 2000)]
    out = render(src, p, plan_for(p, ranges), tmp_path)
    got = frame_numbers(read_frames(out))
    want = [f for a, b in ranges for f in range(a, b)]
    assert len(got) == len(want)
    offsets = {g - w for g, w in zip(got, want, strict=True)}
    assert len(offsets) == 1 and abs(offsets.pop()) <= 1


def test_variable_frame_rate(tmp_path: Path) -> None:
    # Uneven spacing with a 0.5 s stall every 60 frames, as phones and OBS produce.
    src = make_video(
        tmp_path / "src.mkv", Fraction(30), 20, audio=False,
        vf="settb=1/1000,setpts='(N+0.35*mod(N,3)+15*floor(N/60))/30/TB'",
        output_args=("-fps_mode", "passthrough", "-enc_time_base", "1/1000"),
    )  # fmt: skip
    p, ts_map = probe(src)
    assert p.variable_frame_rate and p.rate == 30
    plan = plan_for(p, [(30, 100), (200, p.duration_frames)])
    out = render(src, p, plan, tmp_path)
    got = frame_numbers(read_frames(out))
    shown = ts_map["frame_to_source"]
    want = [int(shown[f]) for s in plan.segments for f in range(s.src_start, s.src_end)]
    assert len(got) == len(want)
    # The timestamp map must agree with what FFmpeg displayed. Ties may round either way.
    assert np.mean(np.array(got) == np.array(want)) > 0.98
    assert np.abs(np.array(got) - np.array(want)).max() <= 1


def test_hdr_rotation_and_no_audio(tmp_path: Path) -> None:
    hdr = make_video(
        tmp_path / "hdr.mp4", Fraction(30), 3, audio=False,
        vf="format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc",
    )  # fmt: skip
    rotated = tmp_path / "rot.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-display_rotation", "90", "-i", str(hdr), "-c", "copy"]
        + [str(rotated)],
        check=True,
    )
    p, _ = probe(rotated)
    assert (p.hdr, p.rotation, p.width, p.height) == ("PQ", 90, 180, 320)
    plan = plan_for(p, [(10, 80)])
    out = render(rotated, p, plan, tmp_path)
    assert verify_render(out, plan, has_audio=False)["ok"]
    q, _ = probe(out)
    assert (q.color_transfer, q.color_space, q.hdr) == ("bt709", "bt709", None)


def probe_size(image: Path) -> tuple[int, int]:
    cmd = ["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0"]
    w, h = subprocess.check_output([*cmd, str(image)], text=True).strip().split(",")
    return int(w), int(h)


def test_proxy_matches_the_grid(tmp_path: Path) -> None:
    src = make_video(tmp_path / "src.mp4", NTSC, 100)
    p, _ = probe(src)
    seen: list[float] = []
    layout = proxy.make_proxy(src, p, tmp_path / "proxy.mp4", tmp_path / "sprite.jpg", seen.append)
    assert 0 < min(seen) < 0.8 * p.duration_seconds, "no progress until the end"
    assert seen[-1] == pytest.approx(p.duration_seconds)
    assert frame_numbers(read_frames(tmp_path / "proxy.mp4")) == list(range(3000))
    assert layout["intervalSeconds"] == pytest.approx(1.001)
    size = probe_size(tmp_path / "sprite.jpg")
    assert size == (10 * layout["tileWidth"], 10 * layout["tileHeight"])
    pcm = proxy.decode_pcm(proxy.extract_audio(src, p, tmp_path)[0], tmp_path / "a.pcm")
    peaks = proxy.waveform_peaks(pcm)
    assert len(peaks) == pytest.approx(10010, abs=2) and peaks[2] > 90 and peaks[50] == 0


def test_editing_one_cut_only_changes_nearby_chunks(tmp_path: Path) -> None:
    p = Probe(
        container="mp4", video_stream=0, codec="h264", pix_fmt="yuv420p", width=2, height=2,
        rotation=0, rate_num=30, rate_den=1, duration_frames=30 * 600, variable_frame_rate=False,
        phase_seconds=0, color_space="bt709", color_primaries="bt709", color_transfer="bt709",
        full_range=False, hdr=None, audio_tracks=[],
    )  # fmt: skip
    a = plan_for(p, [(0, 5000), (5100, 18000)])
    b = plan_for(p, [(0, 5000), (5150, 18000)])
    s = EncodeSettings()
    ha, hb = ([chunk_hash(x, c, s) for c in split_chunks(x)] for x in (a, b))
    assert sum(x != y for x, y in zip(ha, hb, strict=True)) == 1


def test_hostile_and_broken_files_are_refused(tmp_path: Path) -> None:
    secret = tmp_path / "secret.ts"
    make_video(tmp_path / "s.mp4", Fraction(30), 1).rename(secret)
    playlist = tmp_path / "evil.mp4"
    playlist.write_text(f"#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n{secret}\n#EXT-X-ENDLIST\n")
    concat = tmp_path / "evil2.mp4"
    concat.write_text(f"ffconcat version 1.0\nfile '{secret}'\n")
    junk = tmp_path / "junk.mp4"
    junk.write_bytes(b"\x00" * 5000)
    for bad in (playlist, concat, junk):
        with pytest.raises(MediaError):
            probe(bad)
