"""Makes the files another editor needs and puts them in one ZIP."""

import re
import wave
import zipfile
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from ..compiler import Layer, RenderPlan
from ..config import library_dir
from ..media import mix
from ..media.captions import (
    PRESETS,
    Sprite,
    draw_caption,
    draw_title,
    font_for,
    shown_text,
    style_of,
)
from ..media.conform import color_args, grid_filters, picture_filters
from ..media.ffmpeg import input_args, run_ffmpeg, run_ffprobe
from ..media.probe import Probe
from ..media.render import Chunk, EncodeSettings, render_chunk
from ..timebase import AUDIO_RATE
from . import check, fcpxml, otio, xmeml
from .timeline import (
    Clip,
    Fidelity,
    Media,
    Parts,
    SoundUse,
    Timeline,
    _curve,
    _flat,
    baked_ranges,
    build,
    duck_levels,
    fidelity,
    pieces_of,
    samples_at,
    sound_level,
    without_text,
)

# What both Premiere Pro and Resolve open without converting it first.
OPENS = {"h264", "hevc", "prores", "mpeg2video", "dnxhd", "mjpeg"}
Progress = Callable[[float], None]


def safe_name(name: str, limit: int = 60) -> str:
    """A file name that is the same on every system and cannot leave the folder."""
    return re.sub(r"[^\w .-]+", "_", name).strip(" .")[:limit].strip(" .") or "file"


def why_converted(p: Probe) -> str | None:
    """Why the original recording cannot be used as it is."""
    if p.variable_frame_rate:
        return "it has a changing frame rate, which would move the cuts"
    if p.hdr:
        return "it is HDR and this edit is not"
    if p.codec not in OPENS or not re.search(r"mov|mp4", p.container):
        return "editors cannot open its format"
    if p.phase_seconds > 1e-4 or p.phase_seconds < -1e-4:
        return "its first picture is not at its beginning"
    return None


def timecode(path: Path, p: Probe) -> int:
    """The frame number a camera gave to the first picture."""
    out = run_ffprobe(
        path, "-show_entries", "stream_tags=timecode:format_tags=timecode",
        "-of", "default=nw=1:nk=1",
    )  # fmt: skip
    found = re.search(r"(\d\d):(\d\d):(\d\d)([:;.])(\d\d)", out)
    if not found:
        return 0
    h, m, s, f = (int(found[i]) for i in (1, 2, 3, 5))
    base = round(p.rate)
    frame = ((h * 60 + m) * 60 + s) * base + f
    if found[4] != ":":  # drop frame: numbers are left out at most minutes
        minutes = 60 * h + m
        frame -= base // 15 * (minutes - minutes // 10)
    return frame


def write_wav(path: Path, pcm: np.ndarray) -> None:
    data = pcm if pcm.dtype == np.int16 else None
    with wave.open(str(path), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(AUDIO_RATE)
        for at in range(0, len(pcm), AUDIO_RATE * 30):
            part = pcm[at : at + AUDIO_RATE * 30]
            if data is None:
                part = np.clip(np.rint(part * 32767), -32768, 32767).astype("<i2")
            out.writeframes(np.ascontiguousarray(part).tobytes())


@dataclass(frozen=True)
class Input:
    name: str  # of the project
    source: Path
    filename: str  # of the recording
    probe: Probe
    plan: RenderPlan
    subtitles: str  # also if this edit does not show them
    tracks: Sequence[np.ndarray]  # int16 stereo, one for each used track of the recording
    voice: mix.Voice
    files: Mapping[str, mix.SoundFile]
    pictures: Mapping[str, Path]
    assets: Sequence[Mapping[str, Any]]  # what is used, with licences
    media: bool  # whether the recording goes in
    threads: int = 2
    preset: str = "veryfast"


class Maker:
    def __init__(self, i: Input, folder: Path, report: Progress):
        self.i, self.plan, self.folder, self.report = i, i.plan, folder, report
        self.count = 0
        (folder / "media").mkdir(parents=True)

    def media(self, name: str, suffix: str, kind: Any, frames: int, **more: int) -> Media:
        self.count += 1
        file = f"media/{safe_name(name)}{suffix}"
        return Media(f"m{self.count}", name, file, kind, max(1, frames), **more)

    def path(self, m: Media) -> Path:
        return self.folder / m.file

    # --- pictures ---

    def recording(self) -> tuple[Media, str | None]:
        """The recording, and why it is not the original file if it is not."""
        p, w, h = self.i.probe, self.plan.source_width, self.plan.source_height
        reason = why_converted(p)
        stem, _, suffix = self.i.filename.rpartition(".")
        if reason:
            m = self.media(
                f"{stem or self.i.filename} (converted)", ".mp4", "video", p.duration_frames,
                width=w, height=h,
            )  # fmt: skip
            run_ffmpeg(
                [
                    *input_args(self.i.source), "-map", f"0:{p.video_stream}",
                    "-vf", f"{grid_filters(p)},{picture_filters(p, w, h)}",
                    "-frames:v", str(p.duration_frames), "-r", f"{p.rate_num}/{p.rate_den}",
                    "-c:v", "libx264", "-preset", self.i.preset, "-crf", "15", "-g",
                    str(round(p.rate)), *color_args(p), "-an", str(self.path(m)),
                ]
            )  # fmt: skip
            return m, reason
        name = safe_name(stem or suffix) + (f".{safe_name(suffix)}" if stem else "")
        m = Media(
            "m0",
            name,
            f"media/{name}",
            "video",
            p.duration_frames,
            w,
            h,
            timecode(self.i.source, p),
        )
        if self.i.media:
            self.path(m).symlink_to(self.i.source)
        return m, None

    def baked(self) -> list[tuple[tuple[int, int], Media]]:
        plan, result = without_text(self.plan), []
        ranges = baked_ranges(plan)
        total, done = sum(b - a for a, b in ranges), 0
        for n, (a, b) in enumerate(ranges, 1):
            name = f"Effect {n:03}"
            m = self.media(name, ".mp4", "video", b - a, width=plan.width, height=plan.height)
            render_chunk(
                self.i.source, self.i.probe, plan, Chunk(0, pieces_of(plan, a, b)),
                EncodeSettings(self.i.preset, 14), self.path(m), self.i.threads, self.i.pictures,
            )  # fmt: skip
            result.append(((a, b), m))
            done += b - a
            self.report(done / total)
        return result

    def picture(self, name: str, sprite: Sprite) -> Media:
        w, h = self.plan.width, self.plan.height
        full = np.zeros((h, w, 4), np.float32)
        high, wide = sprite.rgba.shape[:2]
        full[sprite.y : sprite.y + high, sprite.x : sprite.x + wide] = sprite.rgba
        # Editors expect colour that is not multiplied with its transparency.
        full[..., :3] /= np.maximum(full[..., 3:], 1e-4)
        m = self.media(name, ".png", "image", 1, width=w, height=h)
        data = np.rint(np.clip(full, 0, 1) * 255).astype(np.uint8)
        Image.fromarray(data, "RGBA").save(self.path(m), compress_level=3)
        return m

    def texts(self) -> tuple[list[tuple[Layer, Media]], list[tuple[Layer, Media]]]:
        plan = self.plan
        captions, titles = list[tuple[Layer, Media]](), list[tuple[Layer, Media]]()
        size = plan.width, plan.height
        for x in plan.layers:
            if x.type == "caption" and plan.caption_style:
                sprite = draw_caption(x.params, -1, plan.caption_style, *size, still=True)
                assert sprite
                captions.append((x, self.picture(f"Caption {len(captions) + 1:04}", sprite)))
            elif x.type == "effect" and x.params["kind"] == "title":
                sprite = draw_title(x.params["text"], x.params["place"], *size)
                titles.append((x, self.picture(f"Title {len(titles) + 1:03}", sprite)))
        return captions, titles

    # --- sound ---

    def voices(self) -> tuple[list[Media], dict[int, Media]]:
        plan, tracks = self.plan, self.i.tracks
        result = []
        for n, pcm in enumerate(tracks, 1):
            name = "Recording sound" + (f" {n}" if len(tracks) > 1 else "")
            m = self.media(name, ".wav", "audio", self.i.probe.duration_frames)
            write_wav(self.path(m), pcm)
            result.append(m)
        uneven = [i for i, s in enumerate(plan.segments) if not s.plain and not s.hold]
        found = {}
        if uneven and tracks:
            # The same sound as in the finished video, at the changed speed.
            whole = np.memmap(
                self.folder.parent / "voice.f32", np.float32, "w+",
                shape=(samples_at(plan, plan.total_frames), 2),
            )  # fmt: skip
            mix._voice(list(tracks), replace(plan, gains=()), whole, lambda: None)
            shifts = [0, *(plan.sound_shifts or [0] * (len(plan.segments) - 1)), 0]
            for i in uneven:
                s = plan.segments[i]
                a, b = s.out_start + shifts[i], s.out_end + shifts[i + 1]
                if b > a:
                    m = self.media(f"Recording sound at speed {i + 1}", ".wav", "audio", b - a)
                    write_wav(self.path(m), whole[samples_at(plan, a) : samples_at(plan, b)])
                    found[i] = m
        return result, found

    def _use(
        self, name: str, start: int, end: int, play: Callable[[np.ndarray], None], base: int
    ) -> tuple[int, int, Media] | None:
        """Write a sound that begins on a frame, so that no editor moves it."""
        plan, per = self.plan, samples_at(self.plan, 1000) / 1000
        first = max(0, int(start / per))
        while first and samples_at(plan, first) > start:
            first -= 1
        last = min(plan.total_frames, int(np.ceil(end / per)))
        if last <= first:
            return None
        out = np.zeros((samples_at(plan, last) - base, 2), np.float32)
        play(out)
        m = self.media(name, ".wav", "audio", last - first)
        write_wav(self.path(m), out[samples_at(plan, first) - base :])
        return first, last, m

    def sounds(self) -> list[SoundUse]:
        plan, voice, result = self.plan, self.i.voice, []
        duck = mix.ducking(plan, voice.speech)
        total = samples_at(plan, plan.total_frames)
        for n, cue in enumerate(plan.sounds, 1):
            file = self.i.files[cue.asset]
            ratio = 1 + cue.pitch_percent / 100
            begin = cue.at - int(np.floor(file.asset.transient / ratio + 0.5))
            end = min(total, begin + int(len(file.pcm) / ratio))
            if end <= max(0, begin):
                continue
            # Numbers count from a little before the sound, so the buffer stays short.
            base = samples_at(plan, max(0, int(begin * plan.rate / AUDIO_RATE) - 1))
            moved, plain = replace(cue, at=cue.at - base, gain_db=0.0), _quiet(file)
            name = f"{n:03} {file.asset.name}"

            def play(out: np.ndarray, c: Any = moved, f: Any = plain) -> None:
                mix._sound(c, f, 0.0, [], out)

            if used := self._use(name, max(0, begin), end, play, base):
                a, b, m = used
                held = float(mix._interp(duck, cue.at, 1)[0])
                db = round(sound_level(voice.level_db, cue.gain_db, held, file.asset), 2)
                result.append(
                    SoundUse(Clip(file.asset.name, m.id, a, b, levels=_flat([(0, db)])), m)
                )
        return result

    def music(self) -> list[SoundUse]:
        plan, voice, result = self.plan, self.i.voice, []
        duck = mix.ducking(plan, voice.speech)
        for n, cue in enumerate(plan.music, 1):
            file = self.i.files[cue.asset]
            whole = replace(
                cue, start=0, end=cue.end - cue.start, gain_db=0.0, duck_db=0.0, drops=()
            )
            base = samples_at(plan, max(0, int(cue.start * plan.rate / AUDIO_RATE) - 1))
            offset, plain = cue.start - base, _quiet(file)

            def play(out: np.ndarray, c: Any = whole, f: Any = plain, at: int = offset) -> None:
                part = np.zeros((c.end, 2), np.float32)
                mix._music(c, f, 0.0, [], part)
                room = min(len(part), len(out) - at)
                out[at : at + room] = part[:room]

            used = self._use(f"Music {n} {file.asset.name}", cue.start, cue.end, play, base)
            if used:
                a, b, m = used
                level = voice.level_db + cue.gain_db - file.asset.level_db
                drops = [(d - mix.DROP - mix.DROP_FADE, d - mix.DROP, d) for d in cue.drops]
                keys = _curve(duck_levels(plan, duck, cue.duck_db, level, drops), a, b)
                result.append(SoundUse(Clip(file.asset.name, m.id, a, b, levels=_flat(keys)), m))
        return result


def _quiet(file: mix.SoundFile) -> mix.SoundFile:
    """The file at the level it has, so that its volume can be set in the editor."""
    return replace(file, asset=file.asset.model_copy(update={"level_db": 0.0}))


def make(i: Input, folder: Path, zip_path: Path, report: Progress) -> dict[str, Any]:
    """Write the ZIP and return the report. ValueError: the projects do not match the edit."""
    maker = Maker(i, folder, lambda f: report(0.1 + 0.6 * f))
    recording, reason = maker.recording()
    report(0.1)
    parts = Parts(recording)
    parts.voices, parts.uneven = maker.voices()
    parts.baked = maker.baked()
    report(0.7)
    parts.captions, parts.titles = maker.texts()
    parts.sounds, parts.music = maker.sounds(), maker.music()
    t = build(i.name, i.plan, parts)
    stem = safe_name(i.name, 40)
    names = {
        "premiere": f"{stem} (Premiere).xml", "resolve": f"{stem} (Resolve).fcpxml",
        "otio": f"{stem}.otio",
    }  # fmt: skip
    writers = {"premiere": xmeml.write, "resolve": fcpxml.write, "otio": otio.write}
    for k, write in writers.items():
        (folder / names[k]).write_bytes(write(t))
    inside = i.media or reason is not None
    missing = set() if inside else {recording.file}
    checks = check.compare(i.plan, t, {k: folder / n for k, n in names.items()}, folder, missing)
    if bad := [c for c in checks if not c["passed"]]:
        raise ValueError("; ".join(f"{c['name']}: {c['detail']}" for c in bad))
    rows = fidelity(i.plan)
    _papers(i, folder, t, rows, names, recording, reason, inside)
    report(0.8)
    files = sorted(p for p in folder.rglob("*") if p.is_file())
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_STORED, allowZip64=True) as out:
        for n, path in enumerate(files):
            small = path.suffix in (".xml", ".fcpxml", ".otio", ".txt", ".srt")
            how = zipfile.ZIP_DEFLATED if small else zipfile.ZIP_STORED
            out.write(path, f"{stem}/{path.relative_to(folder)}", how)
            report(0.8 + 0.15 * (n + 1) / len(files))
    return {
        "ok": True, "checks": checks, "files": len(files), "sizeBytes": zip_path.stat().st_size,
        "fidelity": [r.model_dump(mode="json", by_alias=True) for r in rows],
        "recording": recording.file.split("/")[-1], "converted": reason, "hasRecording": inside,
    }  # fmt: skip


def _papers(
    i: Input, folder: Path, t: Timeline, rows: Sequence[Fidelity], names: Mapping[str, str],
    recording: Media, reason: str | None, inside: bool,
) -> None:  # fmt: skip
    plan = i.plan
    if i.subtitles:
        (folder / "captions.srt").write_text(i.subtitles, encoding="utf-8")
    fonts = _fonts(plan)
    if fonts:
        (folder / "fonts").mkdir()
        for name in fonts:
            (folder / "fonts" / f"{name}.ttf").write_bytes(
                (library_dir() / "fonts" / f"{name}.ttf").read_bytes()
            )
        for licence in sorted((library_dir() / "licences").glob("*")):
            if any(licence.stem.split("-")[0].lower() in f.lower() for f in fonts):
                (folder / "fonts" / licence.name).write_bytes(licence.read_bytes())
        (folder / "fonts" / "fonts.txt").write_text(
            "Fonts in the captions and titles:\n" + "".join(f"- {f}.ttf\n" for f in fonts)
        )
    if i.assets:
        lines = ["Sounds, music and pictures in this edit, and their licences", ""]
        for a in i.assets:
            lines.append(f"{a['name']} ({a['kind']})")
            facts = {
                "By": a["author"], "Licence": a["licence"], "Licence text": a["licence_url"],
                "From": a["source"], "Credit line": a["attribution"],
            }  # fmt: skip
            lines += [f"  {k}: {' '.join(str(v).split())}" for k, v in facts.items() if v]
            lines.append("")
        (folder / "licences.txt").write_text("\n".join(lines), encoding="utf-8")
    (folder / "README.txt").write_text(
        _readme(t, rows, names, recording, reason, inside), encoding="utf-8"
    )


def _fonts(plan: RenderPlan) -> list[str]:
    found, style = set(), plan.caption_style
    for x in plan.layers:
        if x.type == "caption" and style:
            own = style_of(x.params, style)
            text = " ".join(shown_text(w, own) for w in x.params["words"])
            found.add(font_for(text, PRESETS[own["preset"]]))
        elif x.params.get("kind") == "title":
            found.add(font_for(x.params["text"], PRESETS["boxed"]))
    return sorted(found)


def _readme(
    t: Timeline, rows: Sequence[Fidelity], names: Mapping[str, str], recording: Media,
    reason: str | None, inside: bool,
) -> str:  # fmt: skip
    file = recording.file.split("/")[-1]
    lines = [
        t.name, "=" * len(t.name), "",
        "Unpack everything first and keep the folder together.", "",
        f"Premiere Pro: File > Import, then choose \"{names['premiere']}\".",
        "  If it asks where files are, show it one file in the media folder. It finds the rest.",
        f"DaVinci Resolve: File > Import > Timeline, then choose \"{names['resolve']}\".",
        f"Other editors: \"{names['otio']}\" holds the cuts and tracks, without zooms or volume.",
        "",
    ]  # fmt: skip
    if not inside:
        lines += [f'The recording is not in this package. Copy "{file}" into the media folder.', ""]
    if reason:
        lines += [f"The recording was converted, because {reason}.", ""]
    lines += ["Tracks, from the bottom up:"]
    lines += [f"  V{n} {x.name}, {len(x.clips)} clips" for n, x in enumerate(t.video, 1)]
    lines += [f"  A{n} {x.name}, {len(x.clips)} clips" for n, x in enumerate(t.audio, 1)]
    lines += [
        "  Premiere may show each A track without its name. The clips carry names too.", "",
        "What became of the edit (Premiere / Resolve / OTIO):",
    ]  # fmt: skip
    lines += [
        f"  {r.count} x {r.name}: {r.premiere} / {r.resolve} / {r.otio}. {r.detail}" for r in rows
    ]
    lines += [
        "", "Finished clips lie above the original footage. Delete one to see what is below it.",
        "Where only a speed change plays, there is nothing below.",
        "The final loudness step of Offcut is not part of the project. Set the loudness when you",
        "export: -14 LUFS suits most video sites.",
        "These projects were checked by reading them back and comparing them with the edit, not by",
        "opening them in Premiere Pro or Resolve.", "",
    ]  # fmt: skip
    return "\n".join(lines)
