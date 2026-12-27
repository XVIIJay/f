"""Synthetic footage whose every frame says which frame it is.

Each frame shows its number as a 16-bit barcode. Once a second a white patch flashes for one frame
and a tone starts at the same instant, so tests can measure sync in the finished file.
"""

import subprocess
from fractions import Fraction
from pathlib import Path

import numpy as np

W, H, BITS = 320, 180, 16
CELL = W // BITS


def make_frames(count: int, fps: int) -> bytes:
    frames = np.full((count, H, W), 60, dtype=np.uint8)
    for n in range(count):
        for bit in range(BITS):
            if n >> bit & 1:
                frames[n, 20:80, bit * CELL : (bit + 1) * CELL] = 220
        if n % fps == 0:
            frames[n, 110:170] = 220
    return frames.tobytes()


def make_video(
    path: Path,
    rate: Fraction,
    seconds: int,
    *,
    vf: str = "null",
    video_args: tuple[str, ...] = (),
    output_args: tuple[str, ...] = (),
    audio: bool = True,
) -> Path:
    fps = round(rate)
    raw, wav = path.with_suffix(".yuv"), path.with_suffix(".pcm")
    raw.write_bytes(make_frames(fps * seconds, fps))
    # Tones follow frame time, which for 29.97 fps is slightly slower than wall-clock seconds.
    duration = fps * seconds / float(rate)
    t = np.arange(round(duration * 48000)) / 48000
    phase = (t * float(rate) / fps) % 1.0
    tone = np.where(phase < 0.1, 0.4 * np.sin(2 * np.pi * 1000 * phase), 0)
    wav.write_bytes((np.repeat(tone, 2) * 32767).astype("<i2").tobytes())
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray"]
    cmd += ["-s", f"{W}x{H}", "-r", str(rate), "-i", str(raw)]
    if audio:
        cmd += ["-f", "s16le", "-ar", "48000", "-ac", "2", "-i", str(wav), "-c:a", "flac"]
        cmd += ["-strict", "-2"]
    cmd += ["-vf", f"{vf},format=yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12"]
    subprocess.run([*cmd, "-g", "50", *video_args, *output_args, str(path)], check=True)
    raw.unlink()
    wav.unlink()
    return path


def read_frames(path: Path) -> np.ndarray:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-fps_mode", "passthrough"]
        + ["-vf", f"scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(out, dtype=np.uint8).reshape(-1, H, W)


def frame_numbers(frames: np.ndarray) -> list[int]:
    bits = np.stack(
        [frames[:, 35:65, b * CELL + 6 : (b + 1) * CELL - 6].mean(axis=(1, 2)) for b in range(BITS)]
    )
    return ((bits > 140).astype(int) * (1 << np.arange(BITS))[:, None]).sum(axis=0).tolist()


def flash_times(frames: np.ndarray, rate: Fraction) -> np.ndarray:
    lit = frames[:, 120:160, 40:280].mean(axis=(1, 2)) > 140
    return np.flatnonzero(lit) / float(rate)


def tone_onsets(path: Path) -> np.ndarray:
    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", "48000"]
        + ["-f", "f32le", "-"],
        check=True,
        capture_output=True,
    ).stdout
    x = np.abs(np.frombuffer(out, dtype=np.float32))
    hop = 48
    level = x[: len(x) // hop * hop].reshape(-1, hop).max(axis=1)
    on = level > 0.25 * level.max()
    starts = [
        i for i in np.flatnonzero(on) if not on[max(0, i - 50) : i].any()
    ]  # 50 ms of quiet before
    return np.array(starts) * hop / 48000
