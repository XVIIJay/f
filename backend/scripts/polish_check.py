"""Measure the zooms, captions and music of a finished video.

Usage: python scripts/polish_check.py EDITED.mp4 EDL.json
Faces are looked for in the finished pictures, not taken from what the planner knew. A zoom on a
face counts as on target when that face is completely visible at the closest point.
"""

import json
import sys

import cv2
import numpy as np

from offcut.brain.arrange import beats_near
from offcut.compiler import compile_edl, parse_edl
from offcut.config import library_dir
from offcut.media.captions import PRESETS, font_for, layout, measure_with, shown_text
from offcut.timebase import AUDIO_RATE

MAJOR = 1.5  # seconds removed at a join that music should notice
ON_BEAT = 0.08


def main() -> None:
    video = cv2.VideoCapture(sys.argv[1])
    with open(sys.argv[2]) as f:
        edl = parse_edl(json.load(f))
    plan = compile_edl(edl)
    fps, scale = float(plan.rate), 640 / plan.width
    size = (640, round(plan.height * scale))
    model = str(library_dir() / "models/face_detection_yunet_2023mar.onnx")
    detector = cv2.FaceDetectorYN.create(model, "", size, 0.75)

    def faces(frame: int) -> list[np.ndarray]:
        video.set(cv2.CAP_PROP_POS_FRAMES, frame)
        ok, picture = video.read()
        assert ok, f"frame {frame} is missing"
        found = detector.detect(cv2.resize(picture, size, interpolation=cv2.INTER_AREA))[1]
        return [] if found is None else [f[:4] / scale for f in found]

    aimed = [x for x in plan.layers if x.type == "zoom" and x.params["target"] == "face"]
    seen = [faces((x.start + x.end) // 2) for x in aimed]
    whole = [
        any(x >= 0 and y >= 0 and x + w <= plan.width and y + h <= plan.height for x, y, w, h in f)
        for f in seen
    ]
    every = sum(x.type == "zoom" for x in plan.layers)
    print(
        f"zooms: {every}, {len(aimed)} on a face; the whole face is visible in {sum(whole)}, ",
        end="",
    )
    print(f"no face was found in {sum(not f for f in seen)}")

    speeds, covered, titles = [], [], [x for x in plan.layers if x.type == "caption"]
    style = plan.caption_style or {}
    for x in titles:
        texts = [shown_text(w, style) for w in x.params["words"]]
        speeds.append(len(" ".join(texts)) / ((x.end - x.start) / fps))
    for x in titles[:: max(1, len(titles) // 150)]:
        texts = [shown_text(w, style) for w in x.params["words"]]
        preset = PRESETS[style["preset"]]
        room = measure_with(font_for(" ".join(texts), preset))
        box = layout(
            texts, room, plan.width, plan.height, preset.size * style["size"], x.params["place"]
        )
        covered.append(
            any(
                a < box.right and a + w > box.left and b < box.bottom and b + h > box.top
                for a, b, w, h in faces((x.start + x.end) // 2)
            )
        )
    if titles:
        fast = np.mean([s >= 20 for s in speeds])
        print(
            f"captions: {len(titles)}, median {np.median(speeds):.1f} characters a second, ", end=""
        )
        print(f"{fast:.1%} at 20 or more, fastest {max(speeds):.1f}; ", end="")
        print(f"touching a face: {sum(covered)} of {len(covered)} looked at")

    bars = {a.id: a.bars for a in edl.assets}
    near = []
    for a, b in zip(plan.segments, plan.segments[1:], strict=False):
        for cue in plan.music if b.src_start - a.src_end > MAJOR * fps else ():
            marks = beats_near(cue, bars[cue.asset], round(b.out_start / fps * AUDIO_RATE))
            near += [min(map(abs, marks))] if marks else []
    hits = sum(x <= ON_BEAT for x in near)
    print(f"music: {hits} of {len(near)} major joins within 80 ms of a beat")


if __name__ == "__main__":
    main()
