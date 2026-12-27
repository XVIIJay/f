"""Who or what to follow when the picture is cropped: five looks a second, and exact cuts.

`places.py` looks at key frames only, which is enough to aim a zoom. A crop has to stay on a moving
person all the time, so this one is denser, and it runs only when another format is wanted.
"""

import itertools
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from pydantic import BaseModel

from ..config import library_dir
from ..media.probe import Probe
from .places import FACE_MODEL, FACE_SCORE, WIDE, Box, Spot, _centre, _faces

ANALYSER_VERSION = "subjects:1"
RATE = 5  # looks a second
TINY = (64, 36)
CUT = 14.0  # mean difference of grey levels between two frames of different shots
CUT_RATIO = 5.0  # and how much that must stand out from the frames around it


class SubjectsAnalysis(BaseModel):
    step: int  # frames between looks
    faces: list[list[Box]]  # largest first
    moving: list[Spot]
    busy: list[float]  # share of the picture that changes, away from faces
    shots: list[int]  # frames where the recording itself cuts to another picture
    facecam: Box | None = None


def analyse(proxy: Path, info: Probe) -> SubjectsAnalysis:
    step = max(1, round(info.rate / RATE))
    height = max(2, round(WIDE * info.height / info.width / 2) * 2)
    with ThreadPoolExecutor(1) as pool:
        cuts = pool.submit(_shots, proxy)
        faces, moving, busy, across, down = _look(proxy, step, height)
        shots = cuts.result()
    return SubjectsAnalysis(
        step=step, faces=faces, moving=moving, busy=busy, shots=shots,
        facecam=find_facecam(faces, busy, across, down),
    )  # fmt: skip


def _look(
    proxy: Path, step: int, height: int
) -> tuple[list[list[Box]], list[Spot], list[float], np.ndarray, np.ndarray]:
    size = WIDE * height * 3
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(proxy)]
    cmd += ["-vf", f"select=not(mod(n\\,{step})),scale={WIDE}:{height}", "-fps_mode", "passthrough"]
    cmd += ["-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    detector = cv2.FaceDetectorYN.create(
        str(library_dir() / "models" / FACE_MODEL), "", (WIDE, height), FACE_SCORE
    )
    faces: list[list[Box]] = []
    moving: list[Spot] = []
    busy: list[float] = []
    # Edges that stay where they are, summed over time: the frame around a facecam.
    across, down = np.zeros((height, WIDE), np.float32), np.zeros((height, WIDE), np.float32)
    before: np.ndarray | None = None
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=size) as reader:
        assert reader.stdout
        while len(data := reader.stdout.read(size)) == size:
            picture = np.frombuffer(data, np.uint8).reshape(height, WIDE, 3)
            found = _faces(detector, picture, height)
            faces.append(found)
            grey = cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY).astype(np.float32)
            across += cv2.Sobel(grey, cv2.CV_32F, 1, 0)
            down += cv2.Sobel(grey, cv2.CV_32F, 0, 1)
            if before is None:
                moving.append((0.5, 0.5, 0.0))
                busy.append(0.0)
            else:
                change = np.abs(grey - before)
                moving.append(_centre(change))
                away = np.ones_like(change, bool)
                for x, y, w, h in found:
                    a, b = int((x - w / 2) * WIDE), int((x + 1.5 * w) * WIDE)
                    away[int(max(0, y - h / 2) * height) : int((y + 2 * h) * height),
                         max(0, a) : b] = False  # fmt: skip
                busy.append(round(float((change[away] > 6).mean()) if away.any() else 0.0, 3))
            before = grey
    n = max(1, len(faces))
    return faces, moving, busy, np.abs(across) / n, np.abs(down) / n


def _shots(proxy: Path) -> list[int]:
    w, h = TINY
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(proxy), "-fps_mode", "passthrough"]
    cmd += ["-vf", f"scale={w}:{h}:flags=area,format=gray", "-f", "rawvideo", "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    return find_shots(np.frombuffer(raw, np.uint8).reshape(-1, h, w))


def find_shots(frames: np.ndarray) -> list[int]:
    """Frames that start a new shot: a jump that stands out from the movement around it."""
    if len(frames) < 3:
        return []
    change = np.array([float(cv2.absdiff(a, b).mean()) for a, b in itertools.pairwise(frames)])
    found: list[int] = []
    for i in np.flatnonzero(change > CUT):
        around = np.concatenate([change[max(0, i - 8) : i], change[i + 1 : i + 9]])
        if change[i] > CUT_RATIO * (np.median(around) + 1) and (not found or i + 1 - found[-1] > 5):
            found.append(int(i) + 1)
    return found


def find_facecam(
    faces: list[list[Box]], busy: list[float], across: np.ndarray, down: np.ndarray
) -> Box | None:
    """A small picture of the player over the game: a face that hardly moves while all else does."""
    if len(faces) < 25 or float(np.median(busy)) < 0.25:
        return None
    centres = np.array([(x + w / 2, y + h / 2, w, h) for f in faces for x, y, w, h in f])
    if len(centres) < 0.5 * len(faces):
        return None
    middle = np.median(centres, axis=0)
    near = centres[np.abs(centres[:, :2] - middle[:2]).max(axis=1) < 0.05]
    x, y, w, h = (float(v) for v in np.median(near, axis=0)) if len(near) else (0, 0, 1, 1)
    if len(near) < 0.5 * len(faces) or w * h > 0.05:
        return None
    if 0.3 < x < 0.7 and 0.3 < y < 0.7:
        return None  # in the middle of the picture it is somebody in the scene
    return _surround((x, y, w, h), across, down)


def _surround(face: Box, across: np.ndarray, down: np.ndarray) -> Box:
    """The frame of the facecam: the clearest straight edges on each side of the face."""
    x, y, w, h = face
    rows, columns = across.shape
    band = slice(max(0, int((y - h / 2) * rows)), int((y + h / 2) * rows) + 1)
    beside = slice(max(0, int((x - w / 2) * columns)), int((x + w / 2) * columns) + 1)
    # The weakest tenth of a line counts, so a line has to be there all along.
    vertical = np.percentile(across[band], 20, axis=0)
    level = np.percentile(down[:, beside], 20, axis=1)

    def edge(line: np.ndarray, low: float, high: float, usual: float) -> float:
        a, b = max(1, int(low * len(line))), min(len(line) - 1, int(high * len(line)))
        if b <= a:
            return usual
        i = a + int(np.argmax(line[a:b]))
        clear = line[i] > 12 and line[i] > 4 * float(np.median(line))
        return (i + 0.5) / len(line) if clear else usual

    left = edge(vertical, x - 5 * w, x - 0.6 * w, max(0.0, x - 1.6 * w))
    right = edge(vertical, x + 0.6 * w, x + 5 * w, min(1.0, x + 1.6 * w))
    top = edge(level, y - 3 * h, y - 0.55 * h, max(0.0, y - 1.1 * h))
    bottom = edge(level, y + 0.6 * h, y + 5 * h, min(1.0, y + 1.7 * h))
    # A facecam in a corner has no edge at the end of the picture.
    left, top = (0.0 if v < 0.03 else v for v in (left, top))
    right, bottom = (1.0 if v > 0.97 else v for v in (right, bottom))
    return round(left, 3), round(top, 3), round(right - left, 3), round(bottom - top, 3)
