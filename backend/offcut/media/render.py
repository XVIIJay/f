"""Executes a RenderPlan.

Video is split into chunks at fixed source times, encoded in parallel and joined without
re-encoding. Changing one cut therefore only changes the hash of the chunks around it.
Audio is mixed in one continuous pass (mix.py), because joining separately encoded AAC leaves gaps.
"""

import hashlib
import json
import re
import subprocess
import tempfile
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

from ..compiler import Layer, RenderPlan, Segment
from ..timebase import AUDIO_RATE
from .compose import Composer
from .conform import color_args, grid_filters, picture_filters
from .ffmpeg import MediaError, Progress, input_args, run_ffmpeg
from .probe import Probe

RENDERER_VERSION = 3
CHUNK_SECONDS = 60
TARGET_LUFS = -14.0
MAX_GAIN_DB = 20.0
# Leaves room for AAC overshoot below the -1 dBTP ceiling.
LIMIT_DBFS = -2.0


Codec = Literal["h264", "hevc", "av1", "prores"]
# The same look at the numbers each encoder uses for it.
SVT_PRESET = {"ultrafast": 12, "superfast": 11, "veryfast": 10, "faster": 9, "fast": 8}


@dataclass(frozen=True)
class EncodeSettings:
    preset: str = "veryfast"
    crf: int = 18
    codec: Codec = "h264"

    @property
    def suffix(self) -> str:
        return ".mov" if self.codec == "prores" else ".mp4"

    @property
    def mime(self) -> str:
        return "video/quicktime" if self.codec == "prores" else "video/mp4"


@dataclass(frozen=True)
class Chunk:
    """Pieces of the edit that are encoded together as one file."""

    index: int
    pieces: tuple[Segment, ...]

    @property
    def start(self) -> int:
        return self.pieces[0].out_start

    @property
    def frames(self) -> int:
        return self.pieces[-1].out_end - self.start

    @property
    def ranges(self) -> list[tuple[int, int]]:
        """Source frames to decode, in order, without overlaps."""
        merged: list[tuple[int, int]] = []
        for p in self.pieces:
            a, b = p.src_start, max(p.src_end, p.src_start + 1)
            if merged and a <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
            else:
                merged.append((a, b))
        return merged

    def layers(self, plan: RenderPlan) -> list[Layer]:
        end = self.start + self.frames
        return [x for x in plan.layers if x.start < end and x.end > self.start]


def split_chunks(plan: RenderPlan) -> list[Chunk]:
    window = CHUNK_SECONDS * plan.rate_num // plan.rate_den
    by_window: dict[tuple[bool, int], list[Segment]] = {}  # a moved opening comes first
    for seg in plan.segments:
        if not seg.plain:
            by_window.setdefault((not seg.opening, seg.src_start // window), []).append(seg)
            continue
        start = seg.src_start
        while start < seg.src_end:
            w = start // window
            end = min(seg.src_end, (w + 1) * window)
            piece = Segment(start, end, seg.out_start + start - seg.src_start)
            by_window.setdefault((not seg.opening, w), []).append(piece)
            start = end
    return [Chunk(i, tuple(by_window[w])) for i, w in enumerate(sorted(by_window))]


def chunk_hash(plan: RenderPlan, chunk: Chunk, settings: EncodeSettings) -> str:
    """Positions count from the start of the chunk, so a change elsewhere leaves it alone."""
    layers = chunk.layers(plan)
    key = [
        RENDERER_VERSION,
        plan.source_sha256,
        [plan.rate_num, plan.rate_den, plan.width, plan.height],
        [plan.source_width, plan.source_height],
        [asdict(p) | {"out_start": p.out_start - chunk.start} for p in chunk.pieces],
        [[x.type, x.start - chunk.start, x.end - chunk.start, x.params] for x in layers],
        plan.caption_style if any(x.type == "caption" for x in layers) else None,
        asdict(settings),
    ]
    return hashlib.sha256(json.dumps(key, sort_keys=True).encode()).hexdigest()


def _encoder(p: Probe, settings: EncodeSettings, threads: int) -> list[str]:
    gop, crf = round(p.rate * 2), settings.crf
    codec = {
        "h264": [
            *("-c:v", "libx264", "-profile:v", "high", "-threads", str(threads)),
            *("-preset", settings.preset, "-crf", str(crf), "-g", str(gop), "-flags", "+cgop"),
        ],
        "hevc": [
            *("-c:v", "libx265", "-tag:v", "hvc1", "-preset", settings.preset),
            *("-crf", str(crf + 3), "-g", str(gop)),
            *("-x265-params", f"log-level=error:open-gop=0:pools={threads}"),
        ],
        "av1": [
            *("-c:v", "libsvtav1", "-preset", str(SVT_PRESET.get(settings.preset, 7))),
            *("-crf", str(round(crf * 1.65)), "-g", str(gop), "-svtav1-params", f"lp={threads}"),
        ],
        "prores": [
            *("-c:v", "prores_ks", "-profile:v", "hq", "-vendor", "apl0"),
            *("-pix_fmt", "yuv422p10le", "-threads", str(threads)),
        ],
    }[settings.codec]
    return [
        *("-r", f"{p.rate_num}/{p.rate_den}", "-an", "-map_metadata", "-1"),
        *codec,
        *color_args(p),
        *("-video_track_timescale", str(p.rate_num * (1 if p.rate_den > 1 else 1000))),
    ]


def render_chunk(
    source: Path,
    p: Probe,
    plan: RenderPlan,
    chunk: Chunk,
    settings: EncodeSettings,
    out: Path,
    threads: int,
    pictures: Mapping[str, Path] | None = None,
) -> None:
    # Decode from a second early, so the first wanted frame never depends on seek rounding.
    ranges = chunk.ranges
    preroll = max(0, ranges[0][0] - round(p.rate))
    wanted = "+".join(f"between(n,{a - preroll},{b - 1 - preroll})" for a, b in ranges)
    graph = (
        f"[0:{p.video_stream}]{grid_filters(p)},select='{wanted}',setpts=N,"
        f"{picture_filters(p, plan.source_width, plan.source_height)}[v]"
    )
    seek = f"{float(preroll / p.rate):.6f}"
    count = sum(b - a for a, b in ranges)
    read = [
        *input_args(source, "-threads", str(threads), "-ss", seek),
        *("-filter_complex", graph, "-map", "[v]", "-frames:v", str(count)),
    ]
    layers = chunk.layers(plan)
    if not layers and all(x.plain for x in chunk.pieces):
        run_ffmpeg([*read, *_encoder(p, settings, threads), str(out)])
        return

    matrix = "bt601" if p.color_space in ("smpte170m", "bt470bg") and not p.hdr else "bt709"
    composer = Composer(
        plan.width, plan.height, float(p.rate), layers, plan.caption_style, pictures, matrix,
        (plan.source_width, plan.source_height),
    )  # fmt: skip
    w, h = plan.source_width, plan.source_height
    size = w * h + 2 * ((w + 1) // 2) * ((h + 1) // 2)
    decode = ["ffmpeg", "-v", "error", "-nostdin", *read, "-f", "rawvideo", "-"]
    encode = ["ffmpeg", "-v", "error", "-nostdin", "-y", "-f", "rawvideo", "-pix_fmt", "yuv420p"]
    encode += ["-s", f"{plan.width}x{plan.height}", "-r", f"{p.rate_num}/{p.rate_den}", "-i", "-"]
    encode += [*_encoder(p, settings, threads), str(out)]
    with (
        tempfile.TemporaryFile() as log,
        subprocess.Popen(decode, stdout=subprocess.PIPE, stderr=log, bufsize=size) as reader,
        subprocess.Popen(encode, stdin=subprocess.PIPE, stderr=log) as writer,
    ):
        assert reader.stdout and writer.stdin
        try:
            frames = (f for a, b in ranges for f in range(a, b))
            shown, data = -1, b""
            for piece in chunk.pieces:
                for k in range(piece.frames):
                    source_frame = piece.source(k)
                    while shown < source_frame:
                        shown, data = next(frames), reader.stdout.read(size)
                        if len(data) < size:
                            raise MediaError("the video could not be read to the end")
                    writer.stdin.write(composer.frame(data, piece.out_start + k))
            writer.stdin.close()
            failed = writer.wait()
        except (BrokenPipeError, MediaError) as exc:
            log.seek(0)
            detail = log.read().decode(errors="replace").strip()[-500:]
            raise MediaError(f"rendering failed: {detail or exc}") from exc
        finally:
            reader.kill()
            writer.kill()
        if failed:
            log.seek(0)
            raise MediaError(f"rendering failed: {log.read().decode(errors='replace')[-500:]}")


def raw_audio_input(path: Path) -> list[str]:
    return ["-f", "f32le", "-ar", str(AUDIO_RATE), "-ac", "2", "-i", str(path)]


def measure_loudness(
    input_: list[str], filters: str = "", true_peak: bool = False
) -> tuple[float, float]:
    """Integrated LUFS, and true peak in dBTP if asked (-99 when silent or not asked)."""
    chain = ",".join(filter(None, [filters, f"ebur128=framelog=quiet{':peak=true' * true_peak}"]))
    log = run_ffmpeg([*input_, "-map", "0:a:0", "-af", chain, "-f", "null", "-"], loglevel="info")
    summary = log[log.rindex("Summary:") :]

    def read(label: str) -> float:
        m = re.search(rf"{label}:\s+(-?inf|-?[\d.]+)", summary)
        value = float(m.group(1)) if m else float("-inf")
        return max(value, -99.0)

    return read("I"), read("Peak")


def loudness_filter(raw: list[str]) -> str:
    """One constant gain plus a peak limiter: levels inside the edit keep their relationships.

    Limiting strong peaks lowers the loudness a little, so the gain is corrected once for that.
    """

    def chain(gain: float) -> str:
        limit = 10 ** (LIMIT_DBFS / 20)
        return (
            f"volume={gain:.2f}dB,alimiter=limit={limit:.4f}:attack=5:release=50:level=0:latency=1"
        )

    measured, _ = measure_loudness(raw)
    if measured <= -69:  # silence
        return chain(0)
    gain = min(TARGET_LUFS - measured, MAX_GAIN_DB)
    if gain > 0:
        limited, _ = measure_loudness(raw, chain(gain))
        gain = min(gain + min(max(TARGET_LUFS - limited, 0), 3), MAX_GAIN_DB)
    return chain(gain)


def encode_audio(raw: Path, out: Path, on_progress: Progress | None = None) -> None:
    """AAC, or uncompressed sound for a .mov file."""
    source = raw_audio_input(raw)
    codec = ["-c:a", "pcm_s24le"] if out.suffix == ".mov" else ["-c:a", "aac", "-b:a", "256k"]
    run_ffmpeg(
        [*source, "-af", loudness_filter(source), *codec, str(out)],
        on_progress,
    )


def join(chunks: list[Path], audio: Path | None, out: Path) -> None:
    """Put the encoded pieces in one file. Nothing is re-encoded."""
    listing = out.with_suffix(".txt")
    listing.write_text("".join(f"file '{c}'\n" for c in chunks))
    args = input_args(listing, "-f", "concat", "-safe", "0")
    if audio is not None:
        args += [*input_args(audio), "-map", "0:v", "-map", "1:a"]
    if out.suffix == ".mov":
        args += ["-tag:v", "apch"]
    run_ffmpeg([*args, "-c", "copy", "-movflags", "+faststart", str(out)])
    listing.unlink()
