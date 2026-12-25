"""Prove that the browser preview matches the exported file, frame by frame and in sound.

Usage: PYTHONPATH=. python scripts/preview_check.py SPEECH_VIDEO [--web http://localhost:3000]
Uses frames that carry their own number, with the speech of the given video, against a running
stack. Needs Node with Playwright.
"""

import argparse
import base64
import json
import os
import subprocess
import tempfile
from fractions import Fraction
from pathlib import Path

import httpx
import numpy as np
from e2e import call, follow, upload

from offcut.compiler import compile_edl, parse_edl
from offcut.timebase import ticks_to_samples
from tests.media_factory import frame_numbers, make_video, read_frames

RATE = Fraction(30000, 1001)
SECONDS = 40
BROWSER = Path(__file__).resolve().parents[2] / "web/tests/preview.browser.cjs"


def footage(speech: Path, tmp: Path) -> Path:
    bars = make_video(tmp / "bars.mp4", RATE, SECONDS, audio=False)
    out = tmp / "check.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(bars), "-i", str(speech)]
    cmd += ["-map", "0:v", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k"]
    subprocess.run([*cmd, "-shortest", str(out)], check=True)
    return out


def polish(tpf: int) -> list[dict]:
    """Speed changes, a held picture, sounds, music and a quieter passage."""
    sounds = [a["id"] for a in call("GET", "/assets?kind=sound")[:3]]
    music = call("GET", "/assets?kind=music")[0]["id"]
    made = [
        ("speed", "v1", 150, 260, {"startPercent": 200, "endPercent": 200}),
        ("speed", "v1", 600, 690, {"startPercent": 100, "endPercent": 300}),
        ("speed", "v1", 760, 800, {"startPercent": 50, "endPercent": 50}),
        ("effect", "effects", 420, 421, {"kind": "freeze", "seconds": 0.8}),
        ("audioMix", "voice", 330, 390, {"gainDb": -8}),
        ("music", "music", 90, 1100, {"assetId": music, "drops": [700 * tpf]}),
        *(
            ("sfx", "sounds", a, a + 1, {"assetId": x, "pitchPercent": p})
            for a, x, p in zip((60, 300, 640), sounds, (0, 2, -3), strict=True)
        ),
    ]
    return [
        {"type": t, "track": row, "startTick": a * tpf, "endTick": b * tpf, "params": params,
         "reason": "Preview check", "confidence": 1, "createdBy": "user"}
        for t, row, a, b, params in made
    ]  # fmt: skip


def compare_sound(
    preview: np.ndarray, export: np.ndarray, retimed: np.ndarray
) -> tuple[list[float], float, float]:
    """Offset in ms of each second of preview, the worst match (1 is identical in shape), and the
    largest difference in level where the speed is changed, in dB.

    Sound at another speed is pieced together from the best fitting parts. The preview hears a
    compressed copy and may choose others, so there only the loudness can be compared.
    """
    offsets, worst, uneven, reach = [], 1.0, 0.0, 4800
    for start in range(reach, len(preview) - 48000 - reach, 48000):
        piece = preview[start : start + 48000]
        around = export[start - reach : start + 48000 + reach]
        if piece.std() < 0.003:
            continue
        if retimed[start : start + 48000].any():
            level = 20 * np.log10(piece.std() / export[start : start + 48000].std())
            uneven = max(uneven, abs(float(level)))
            continue
        size = 1 << 18
        f = np.fft.rfft(around, size) * np.conj(np.fft.rfft(piece, size))
        lag = int(np.argmax(np.fft.irfft(f, size)[: 2 * reach]))
        match = float(np.corrcoef(piece, around[lag : lag + 48000])[0, 1])
        offsets.append((lag - reach) / 48)
        worst = min(worst, match)
    return offsets, worst, uneven


def as_exported(sound: np.ndarray, export: np.ndarray, retimed: np.ndarray) -> np.ndarray:
    """Preview sound with the gain and limiter of render.py, which only the export applies."""
    n = min(len(sound), len(export))
    # Far below the limiter only the gain is seen.
    quiet = (np.abs(export[:n]) < 0.4) & ~retimed[:n]
    gain = float(sound[:n][quiet] @ export[:n][quiet] / (sound[:n][quiet] @ sound[:n][quiet]))
    print(f"  the export is {20 * np.log10(gain):.1f} dB louder than the preview")
    limit = float(np.abs(export).max())
    af = f"volume={gain:.4f},alimiter=limit={limit:.4f}:attack=5:release=50:level=0:latency=1"
    raw = ["-f", "f32le", "-ar", "48000", "-ac", "1"]
    cmd = ["ffmpeg", "-v", "error", *raw, "-i", "-", "-af", af, *raw, "-"]
    out = subprocess.run(cmd, input=sound.tobytes(), check=True, capture_output=True).stdout
    return np.frombuffer(out, dtype=np.float32)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("speech", type=Path)
    parser.add_argument("--web", default="http://localhost:3000")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=os.environ.get("OFFCUT_WORK_DIR")) as name:
        tmp = Path(name)
        project = call("POST", "/projects", json={"name": "Preview check"})["id"]
        source, job = upload(footage(args.speech, tmp), project)
        follow(job)
        body = {"sourceId": source, "pacing": "fast"}
        job = call("POST", f"/projects/{project}/edits", json=body)
        follow(job)
        edl_id = call("GET", f"/jobs/{job['id']}")["edlId"]
        edl = call("GET", f"/edls/{edl_id}")["edl"]
        # Add a very short clip and a cut in the middle of speech, the hardest joins.
        tpf = 705_600_000 * RATE.denominator // RATE.numerator
        free = [s for s in compile_edl(parse_edl(edl)).segments if s.src_end - s.src_start > 40]
        ops = []
        for i, s in enumerate(free[:3]):
            a = s.src_start + 11
            op = {**edl["ops"][0], "id": f"hard-{i}", "startTick": a * tpf}
            ops.append({"action": "put", "id": op["id"], "op": {**op, "endTick": (a + 17) * tpf}})
        for i, op in enumerate(polish(tpf)):
            ops.append({"action": "put", "id": f"polish-{i}", "op": {**op, "id": f"polish-{i}"}})
        view = call("PATCH", f"/edls/{edl_id}/ops", json={"label": "Hard joins", "ops": ops})
        follow(call("POST", f"/edls/{view['id']}/render", json={}))
        url = call("GET", f"/edls/{view['id']}")["renders"][0]["downloadUrl"]
        export = tmp / "export.mp4"
        export.write_bytes(httpx.get(url, timeout=120).content)

        cmd = ["node", str(BROWSER), args.web, project, "parity"]
        seen = json.loads(subprocess.run(cmd, check=True, capture_output=True, text=True).stdout)
        frames = frame_numbers(read_frames(export))
        cmd = ["ffmpeg", "-v", "error", "-i", str(export), "-f", "f32le", "-ac", "2", "-"]
        pcm = subprocess.run(cmd, check=True, capture_output=True).stdout

    segments = compile_edl(parse_edl(view["edl"])).segments
    wrong = sum(a != b for a, b in zip(frames, seen["stills"], strict=False))
    played = seen["played"]
    heard = np.frombuffer(base64.b64decode(played["audio"]), dtype=np.float32)
    export_sound = np.frombuffer(pcm, dtype=np.float32)[::2]
    retimed = np.zeros(len(export_sound) + 48000, bool)
    for s in segments:
        if not s.plain and not s.hold:
            a, b = (ticks_to_samples(f * tpf) for f in (s.out_start, s.out_end))
            retimed[a:b] = True
    offsets, match, uneven = compare_sound(
        as_exported(heard, export_sound, retimed), export_sound, retimed
    )

    pictures = [(t, f) for t, f in played["pictures"] if 0.1 < t < 14]
    late = [t * float(RATE) - out for t, out in pictures]
    print(
        json.dumps(
            {
                "joins": len(segments) - 1,
                "exportFrames": len(frames),
                "previewFrames": len(seen["stills"]),
                "wrongFrames": wrong,
                "soundOffsetMs": [round(min(offsets), 2), round(max(offsets), 2)],
                "worstSoundMatch": round(match, 4),
                "speededLevelDifferenceDb": round(uneven, 2),
                "secondsOfSoundCompared": len(offsets),
                "pictureBehindSoundFrames": {
                    "median": round(float(np.median(late)), 2),
                    "worst": round(max(late), 2),
                    "refreshes": len(late),
                },
                "browserErrors": seen["errors"],
            },
            indent=2,
        )
    )
    ok = not wrong and len(frames) == len(seen["stills"]) and max(map(abs, offsets)) <= 1
    raise SystemExit(
        0 if ok and match > 0.98 and uneven < 1 and not seen["errors"] else "preview differs"
    )


if __name__ == "__main__":
    main()
