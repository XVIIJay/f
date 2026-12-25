"""Where things are in the picture, twice a second: faces, movement and game displays."""

import subprocess
from pathlib import Path

import cv2
import numpy as np
from pydantic import BaseModel

from ..config import library_dir
from ..media.probe import Probe

ANALYSER_VERSION = "places:1"
WIDE = 480
COLUMNS, ROWS = 16, 9
FACE_SCORE = 0.75
FACE_MODEL = "face_detection_yunet_2023mar.onnx"

Box = tuple[float, float, float, float]  # x, y, width, height as shares of the frame
Spot = tuple[float, float, float]  # x, y, strength


class PlacesAnalysis(BaseModel):
    interval: float  # seconds between samples
    faces: list[list[Box]]  # largest first
    moving: list[Spot]  # centre of the movement
    # Cells that stay the same while the rest of the picture changes, such as a health bar.
    fixed: list[tuple[int, int]]  # column, row on a 16 by 9 grid


def analyse(proxy: Path, info: Probe) -> PlacesAnalysis:
    height = max(2, round(WIDE * info.height / info.width / 2) * 2)
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-skip_frame", "nokey", "-i", str(proxy)]
    cmd += ["-vf", f"scale={WIDE}:{height}", "-fps_mode", "passthrough"]
    cmd += ["-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    size = WIDE * height * 3
    detector = cv2.FaceDetectorYN.create(
        str(library_dir() / "models" / FACE_MODEL), "", (WIDE, height), FACE_SCORE
    )
    faces: list[list[Box]] = []
    moving: list[Spot] = []
    before: np.ndarray | None = None
    edge_sum = np.zeros((height, WIDE), np.float32)
    grey_sum, grey_squares = np.zeros_like(edge_sum), np.zeros_like(edge_sum)
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=size) as reader:
        assert reader.stdout
        while len(data := reader.stdout.read(size)) == size:
            picture = np.frombuffer(data, np.uint8).reshape(height, WIDE, 3)
            faces.append(_faces(detector, picture, height))
            grey = cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY).astype(np.float32)
            edges = np.abs(cv2.Laplacian(grey, cv2.CV_32F))
            moving.append(_centre(np.abs(grey - before)) if before is not None else (0.5, 0.5, 0))
            before = grey
            edge_sum += edges
            grey_sum += grey
            grey_squares += grey**2
    n = max(1, len(faces))
    spread = np.sqrt(np.maximum(grey_squares / n - (grey_sum / n) ** 2, 0))
    return PlacesAnalysis(
        interval=max(1, round(info.rate / 2)) / float(info.rate),
        faces=faces,
        moving=moving,
        fixed=_fixed(spread, edge_sum / n) if n >= 20 else [],
    )


def _faces(detector: cv2.FaceDetectorYN, picture: np.ndarray, height: int) -> list[Box]:
    _, found = detector.detect(picture)
    if found is None:
        return []
    boxes = [
        (
            round(float(f[0]) / WIDE, 3), round(float(f[1]) / height, 3),
            round(float(f[2]) / WIDE, 3), round(float(f[3]) / height, 3),
        )
        for f in found
    ]  # fmt: skip
    return sorted(boxes, key=lambda b: -b[2] * b[3])[:4]


def _cells(values: np.ndarray) -> np.ndarray:
    return np.asarray(cv2.resize(values, (COLUMNS, ROWS), interpolation=cv2.INTER_AREA))


def _centre(change: np.ndarray) -> Spot:
    """Middle of what moved, and how much of the picture that is."""
    cells = _cells(change)
    cells = np.maximum(cells - np.median(cells) - 2, 0)
    total = float(cells.sum())
    if total < 5:
        return 0.5, 0.5, 0.0
    x = float((cells.sum(axis=0) * (np.arange(COLUMNS) + 0.5)).sum() / total / COLUMNS)
    y = float((cells.sum(axis=1) * (np.arange(ROWS) + 0.5)).sum() / total / ROWS)
    # Movement all over the picture is the camera, not a subject.
    focus = float(np.sort(cells.ravel())[-24:].sum() / total)
    return round(x, 3), round(y, 3), round(focus * min(1.0, total / 200), 2)


def _fixed(spread: np.ndarray, edges: np.ndarray) -> list[tuple[int, int]]:
    """Only meaningful when the camera moves: with a still camera everything stays the same."""
    if float(np.percentile(spread, 30)) < 18:
        return []
    still = (spread < 0.45 * np.median(spread)) & (edges > 12)
    share = _cells(still.astype(np.float32))
    rows, columns = np.nonzero(share > 0.15)
    return [(int(c), int(r)) for c, r in zip(columns, rows, strict=True)]
