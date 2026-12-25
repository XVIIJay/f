"""Executes a RenderPlan.

Video is split into chunks at fixed source times, encoded in parallel and joined without
re-encoding. Changing one cut therefore only changes the hash of the chunks around it.
Audio is rendered in one continuous pass, because joining separately encoded AAC leaves gaps.
"""

import hashlib
import json
import re
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

from ..compiler import RenderPlan
from ..timebase import AUDIO_RATE, ticks_per_frame, ticks_to_samples
from .conform import color_args, grid_filters, picture_filters
from .ffmpeg import Progress, input_args, run_ffmpeg
from .probe import Probe

RENDERER_VERSION = 1
CHUNK_SECONDS = 60
FADE_SECONDS = 0.008
TARGET_LUFS = -14.0
MAX_GAIN_DB = 20.0
# Leaves room for AAC overshoot below the -1 dBTP ceiling.
LIMIT_DBFS = -2.0


@dataclass(frozen=True)
class EncodeSettings:
    preset: str = "veryfast"
    crf: int = 18


@dataclass(frozen=True)
class Chunk:
    """Source frame ranges, encoded together as one file."""

    index: int
    ranges: tuple[tuple[int, int], ...]

    @property
    def frames(self) -> int:
        return sum(end - start for start, end in self.ranges)


def split_chunks(plan: RenderPlan) -> list[Chunk]:
    window = CHUNK_SECONDS * plan.rate_num // plan.rate_den
    by_window: dict[int, list[tuple[int, int]]] = {}
    for seg in plan.segments:
        start = seg.src_start
        while start < seg.src_end:
            w = start // window
            end = min(seg.src_end, (w + 1) * window)
            by_window.setdefault(w, []).append((start, end))
            start = end
    return [Chunk(i, tuple(by_window[w])) for i, w in enumerate(sorted(by_window))]


def chunk_hash(plan: RenderPlan, chunk: Chunk, settings: EncodeSettings) -> str:
    key = [
        RENDERER_VERSION,
        plan.source_sha256,
        [plan.rate_num, plan.rate_den, plan.width, plan.height],
        chunk.ranges,
        asdict(settings),
    ]
    return hashlib.sha256(json.dumps(key).encode()).hexdigest()


def render_chunk(
    source: Path,
    p: Probe,
    plan: RenderPlan,
    chunk: Chunk,
    settings: EncodeSettings,
    out: Path,
    threads: int,
    on_progress: Progress | None = None,
) -> None:
    # Decode from a second early, so the first wanted frame never depends on seek rounding.
    preroll = max(0, chunk.ranges[0][0] - round(p.rate))
    wanted = "+".join(f"between(n,{a - preroll},{b - 1 - preroll})" for a, b in chunk.ranges)
    graph = (
        f"[0:{p.video_stream}]{grid_filters(p)},select='{wanted}',setpts=N,"
        f"{picture_filters(p, plan.width, plan.height)}[v]"
    )
    seek = f"{float(preroll / p.rate):.6f}"
    run_ffmpeg(
        [
            *input_args(source, "-threads", str(threads), "-ss", seek),
            *("-filter_complex", graph, "-map", "[v]", "-frames:v", str(chunk.frames)),
            *("-r", f"{p.rate_num}/{p.rate_den}", "-an", "-map_metadata", "-1"),
            *("-c:v", "libx264", "-profile:v", "high", "-threads", str(threads)),
            *("-preset", settings.preset, "-crf", str(settings.crf)),
            *("-g", str(round(p.rate * 2)), "-flags", "+cgop"),
            *color_args(p),
            *("-video_track_timescale", str(p.rate_num * (1 if p.rate_den > 1 else 1000))),
            str(out),
        ],
        on_progress,
    )


def render_audio(
    tracks: list[np.ndarray],
    plan: RenderPlan,
    out: Path,
    on_segment: Callable[[], None] | None = None,
) -> int:
    """Assemble the cut audio as raw stereo float32. Returns the number of samples.

    Both edges of every join fade to zero over 8 ms, so a join cannot click.
    """
    tpf = ticks_per_frame(plan.rate)
    fade = round(FADE_SECONDS * AUDIO_RATE)
    ramp = np.linspace(0, 1, fade, endpoint=False, dtype=np.float32)[:, None]
    total = ticks_to_samples(plan.total_frames * tpf)
    last = len(plan.segments) - 1
    with out.open("wb") as f:
        for i, seg in enumerate(plan.segments):
            if on_segment:
                on_segment()
            # Lengths come from absolute output positions, so rounding never accumulates.
            begin = ticks_to_samples(seg.out_start * tpf)
            count = ticks_to_samples((seg.out_start + seg.frames) * tpf) - begin
            src = ticks_to_samples(seg.src_start * tpf)
            for offset in range(0, count, AUDIO_RATE * 30):
                size = min(AUDIO_RATE * 30, count - offset)
                block = np.zeros((size, 2), dtype=np.float32)
                for pcm in tracks:
                    piece = pcm[src + offset : src + offset + size]
                    block[: len(piece)] += piece.astype(np.float32) / 32768
                n = max(1, min(fade, count // 2))
                if i > 0 and offset == 0:
                    block[:n] *= ramp[:n] * (fade / n)
                if i < last and offset + size == count:
                    m = min(n, size)
                    block[size - m :] *= (ramp[:n] * (fade / n))[:m][::-1]
                f.write(block.tobytes())
    assert out.stat().st_size == total * 8
    return total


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
    source = raw_audio_input(raw)
    run_ffmpeg(
        [*source, "-af", loudness_filter(source), "-c:a", "aac", "-b:a", "256k", str(out)],
        on_progress,
    )


def join(chunks: list[Path], audio: Path | None, out: Path) -> None:
    """Put the encoded pieces in one file. Nothing is re-encoded."""
    listing = out.with_suffix(".txt")
    listing.write_text("".join(f"file '{c}'\n" for c in chunks))
    args = input_args(listing, "-f", "concat", "-safe", "0")
    if audio is not None:
        args += [*input_args(audio), "-map", "0:v", "-map", "1:a"]
    run_ffmpeg([*args, "-c", "copy", "-movflags", "+faststart", str(out)])
    listing.unlink()
