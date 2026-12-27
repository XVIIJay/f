"""Derived files made once per source: proxy, thumbnail sprite, per-track audio, waveform peaks."""

from pathlib import Path

import numpy as np

from ..timebase import AUDIO_RATE
from .conform import color_args, grid_filters, picture_filters
from .ffmpeg import Progress, input_args, run_ffmpeg
from .probe import Probe

SPRITE_COLUMNS = SPRITE_ROWS = 10
SPRITE_WIDTH = 160
PEAKS_PER_SECOND = 100


def make_proxy(
    source: Path, p: Probe, proxy: Path, sprite: Path, on_progress: Progress | None = None
) -> dict[str, float]:
    """540p proxy on the frame grid plus a sprite, from one decode. Returns the sprite layout."""
    height = min(540, p.height)
    width = max(2, round(p.width * height / p.height / 2) * 2)
    thumb_height = max(2, round(SPRITE_WIDTH * p.height / p.width / 2) * 2)
    interval = max(1.0, p.duration_seconds / (SPRITE_COLUMNS * SPRITE_ROWS))
    gop = max(1, round(p.rate / 2))  # half a second, so scrubbing seeks are cheap
    graph = (
        f"[0:{p.video_stream}]{grid_filters(p)},{picture_filters(p, width, height)},split[v][s];"
        f"[s]fps=1/{interval:.6f}:start_time=0:round=down,scale={SPRITE_WIDTH}:{thumb_height}[t]"
    )
    audio: list[str] = []
    if p.audio_tracks:
        # Browsers play one track. Separate tracks stay available as their own files.
        audio = ["-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-ac", "2"]
        audio += ["-ar", str(AUDIO_RATE), "-c:a", "aac", "-b:a", "128k"]
    # Thumbnails are tiled afterwards. FFmpeg reports no progress until all outputs have begun, and
    # a tiled sheet only starts when the last thumbnail is in.
    thumbs = sprite.with_suffix(".yuv")
    run_ffmpeg(
        [
            *input_args(source),
            *("-filter_complex", graph, "-map", "[v]"),
            *("-frames:v", str(p.duration_frames)),
            *("-c:v", "libx264", "-preset", "veryfast", "-crf", "26"),
            *("-g", str(gop), "-keyint_min", str(gop), "-sc_threshold", "0", "-bf", "0"),
            *color_args(p),
            *audio,
            *("-t", f"{p.duration_seconds:.6f}", "-map_metadata", "-1"),
            *("-movflags", "+faststart", str(proxy)),
            *("-map", "[t]", "-frames:v", str(SPRITE_COLUMNS * SPRITE_ROWS)),
            *("-f", "rawvideo", "-pix_fmt", "yuv420p", str(thumbs)),
        ],
        on_progress,
        background=True,
        frame_rate=float(p.rate),
    )
    raw = ["-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{SPRITE_WIDTH}x{thumb_height}"]
    tile = ["-vf", f"tile={SPRITE_COLUMNS}x{SPRITE_ROWS}", "-frames:v", "1", "-q:v", "5"]
    run_ffmpeg([*raw, "-i", str(thumbs), *tile, "-update", "1", str(sprite)])
    thumbs.unlink()
    return {
        "intervalSeconds": interval,
        "columns": SPRITE_COLUMNS,
        "rows": SPRITE_ROWS,
        "tileWidth": SPRITE_WIDTH,
        "tileHeight": thumb_height,
    }


def extract_audio(
    source: Path, p: Probe, out_dir: Path, on_progress: Progress | None = None
) -> list[Path]:
    """Each audio track as 48 kHz stereo FLAC, padded so sample 0 is grid time 0."""
    outputs = [out_dir / f"track{t.index}.flac" for t in p.audio_tracks]
    args = input_args(source)
    for t, path in zip(p.audio_tracks, outputs, strict=True):
        args += ["-map", f"0:a:{t.index}", "-af", "aresample=async=1:first_pts=0"]
        args += ["-ac", "2", "-ar", str(AUDIO_RATE), "-sample_fmt", "s16", str(path)]
    if outputs:
        run_ffmpeg(args, on_progress)
    return outputs


def encode_audio_preview(flac: Path, out: Path) -> None:
    """Small AAC copy of one track for the browser editor."""
    codec = ["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]
    run_ffmpeg([*input_args(flac), *codec, str(out)], background=True)


def decode_pcm(flac: Path, out: Path) -> np.ndarray:
    """Decode to a memory-mapped (samples, 2) int16 array, so long files do not fill RAM."""
    run_ffmpeg([*input_args(flac), "-f", "s16le", "-ac", "2", "-ar", str(AUDIO_RATE), str(out)])
    if out.stat().st_size == 0:
        return np.zeros((0, 2), dtype=np.int16)
    return np.memmap(out, dtype=np.int16, mode="r").reshape(-1, 2)


def waveform_peaks(pcm: np.ndarray) -> bytes:
    """One unsigned byte per 10 ms: the peak level, 0 to 255."""
    hop = AUDIO_RATE // PEAKS_PER_SECOND
    n = -(-len(pcm) // hop)
    peaks = np.zeros(n, dtype=np.uint8)
    for start in range(0, n, 10_000):
        block = np.abs(pcm[start * hop : (start + 10_000) * hop].astype(np.int32)).max(axis=1)
        block = np.pad(block, (0, -len(block) % hop))
        values = block.reshape(-1, hop).max(axis=1)
        peaks[start : start + len(values)] = np.minimum(values * 255 // 32767, 255)
    return peaks.tobytes()
