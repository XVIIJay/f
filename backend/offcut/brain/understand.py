"""Loads or builds everything known about one source, and turns directions into edits."""

import functools
import subprocess
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np

from .. import db
from ..analysis import audio, vision
from ..analysis.embed import Embedder, MiniLmEmbedder
from ..analysis.silence import refine_words
from ..analysis.transcribe import Transcript
from ..compiler import compile_edl
from ..config import settings
from ..edl import EDL, Brief, FrameRate, Source, Track
from ..media.probe import Probe
from ..timebase import ticks_per_frame
from .cutter import Footage, cut, frames_of, subtract
from .director import Direction, choice_of, covered
from .llm import Budget, ClaudeModel, LanguageModel, LocalModel
from .moments import Moment, describe, segment
from .scope import Target, decided, propose

SEGMENTER = "moments:4"


@functools.lru_cache(maxsize=1)
def embedder() -> Embedder:
    return MiniLmEmbedder()


@functools.lru_cache(maxsize=1)
def language_model() -> LanguageModel | None:
    s = settings()
    choice = s.planner
    if choice == "auto":
        choice = "claude" if s.has_claude_key else "rules"
    if choice == "claude":
        return ClaudeModel(s.planner_model)
    if choice == "local":
        return LocalModel(s.local_model_url, s.local_model_name)
    return None


def new_budget() -> Budget:
    s = settings()
    deadline = time.monotonic() + s.plan_max_seconds
    return Budget(s.plan_max_usd, s.plan_max_tokens, deadline)


def moments_version(transcriber: str, model: LanguageModel | None) -> str:
    parts = [SEGMENTER, transcriber, audio.ANALYSER_VERSION, vision.ANALYSER_VERSION]
    return "|".join([*parts, embedder().version, model.name if model else "rules"])


def measure(
    transcript: Transcript, heard: audio.AudioAnalysis, picture: vision.PictureAnalysis, info: Probe
) -> tuple[list[Moment], np.ndarray]:
    words = refine_words(transcript.words, heard.speech)
    spans = segment(words, info.duration_seconds)
    vectors = embedder().embed([text for _, _, text in spans])
    return describe(words, heard, picture, vectors, spans), vectors


def save(
    conn: db.Conn, ws: str, sha: str, version: str, moments: list[Moment], vectors: np.ndarray
) -> None:
    with conn.cursor() as cursor:
        cursor.executemany(
            "INSERT INTO moments (workspace_id, source_sha256, version, n, start_ms, end_ms, kind, "
            "transcript, document, embedding) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT DO NOTHING",
            [
                (ws, sha, version, i, m.start_ms, m.end_ms, m.kind, m.transcript,
                 db.Jsonb(m.model_dump(by_alias=True)),
                 "[" + ",".join(f"{x:.6f}" for x in v) + "]")
                for i, (m, v) in enumerate(zip(moments, vectors, strict=True))
            ],
        )  # fmt: skip


def load(conn: db.Conn, sha: str, version: str) -> tuple[list[Moment], np.ndarray] | None:
    rows = conn.execute(
        "SELECT document, embedding::text AS v FROM moments "
        "WHERE source_sha256 = %s AND version = %s ORDER BY n",
        (sha, version),
    ).fetchall()
    if not rows:
        return None
    vectors = np.array([np.fromstring(r["v"][1:-1], sep=",") for r in rows], dtype=np.float32)
    return [Moment.model_validate(r["document"]) for r in rows], vectors


def footage_of(
    transcript: Transcript,
    heard: audio.AudioAnalysis,
    info: Probe,
    moments: list[Moment],
    vectors: np.ndarray,
) -> Footage:
    return Footage(
        words=refine_words(transcript.words, heard.speech),
        audio=heard,
        moments=moments,
        vectors=vectors,
        ticks_per_frame=ticks_per_frame(info.rate),
        total=info.duration_frames,
    )


def outcome(base: EDL, footage: Footage, d: Direction, target: Target) -> dict[str, Any]:
    """The cuts a direction leads to, and what the person sees about them."""
    keep, remove = decided(base, footage.moments)
    choice = choice_of(d)
    # What the user did by hand wins, but only where the plan does not say otherwise.
    keep, remove = keep - choice.must_remove, remove - choice.must_keep
    choice = type(choice)(
        pace=choice.pace,
        target_seconds=choice.target_seconds,
        must_keep=choice.must_keep | keep,
        must_remove=choice.must_remove | remove,
        weights=choice.weights,
        open_on=choice.open_on,
    )
    ops = cut(footage, choice)
    after = propose(base, ops, target)
    enabled = [o for o in after.ops if o.enabled]
    whole = [(0, footage.total)]
    stays = subtract(whole, [frames_of(o, footage.ticks_per_frame) for o in enabled])
    gaps = subtract(whole, stays)
    kept = {i for i in range(len(footage.moments)) if not covered(footage, i, enabled)}
    beats = [
        {
            "title": b.title,
            "startMs": footage.moments[b.first].start_ms,
            "endMs": footage.moments[b.last].end_ms,
            "kept": any(i in kept for i in range(b.first, b.last + 1)),
        }
        for b in d.beats
    ]
    return {
        "ops": [o.model_dump(mode="json", by_alias=True) for o in ops],
        "seconds": round(compile_edl(after).total_frames / footage.fps, 2),
        # Neighbouring removed pieces are one cut to the viewer.
        "cuts": sum(1 for a, _ in gaps if a > 0),
        "beats": beats,
        "kept": len(kept),
        "moments": len(footage.moments),
    }


def new_edl(
    row: dict[str, Any], info: Probe, output_tracks: list[int], version: int, parent: int | None
) -> EDL:
    source_id = str(row["id"])
    return EDL(
        version=version,
        parent_version=parent,
        sources=[
            Source(
                id=source_id,
                sha256=row["sha256"],
                frame_rate=FrameRate(num=info.rate_num, den=info.rate_den),
                duration_frames=info.duration_frames,
                width=info.width,
                height=info.height,
                output_audio_tracks=output_tracks,
            )
        ],
        tracks=[Track(id="v1", kind="video", source_id=source_id)],
        ops=[],
        brief=Brief(),
    )


def load_footage(conn: db.Conn, row: dict[str, Any]) -> Footage | None:
    """The newest analysis of a source, or None if it has not been analysed."""
    found = {
        r["analyser"]: r["result"]
        for r in conn.execute(
            "SELECT analyser, result FROM analyses WHERE source_sha256 = %s ORDER BY created_at",
            (row["sha256"],),
        )
    }
    if "audio" not in found or "transcript" not in found:
        return None
    newest = db.one(
        conn,
        "SELECT version FROM moments WHERE source_sha256 = %s AND n = 0 "
        "ORDER BY created_at DESC LIMIT 1",
        row["sha256"],
    )
    known = load(conn, row["sha256"], newest["version"]) if newest else None
    return footage_of(
        Transcript.model_validate(found["transcript"]),
        audio.AudioAnalysis.model_validate(found["audio"]),
        Probe.model_validate(row["probe"]),
        *(known or ([], np.zeros((0, 384), dtype=np.float32))),
    )


def frame_reader(video: Path) -> Callable[[list[float]], list[bytes]]:
    def read(times: list[float]) -> list[bytes]:
        pictures = []
        for t in times:
            cmd = ["ffmpeg", "-v", "error", "-nostdin", "-ss", f"{t:.2f}", "-i", str(video)]
            cmd += ["-frames:v", "1", "-vf", "scale=512:-2", "-f", "mjpeg", "-"]
            pictures.append(subprocess.run(cmd, check=True, capture_output=True).stdout)
        return [p for p in pictures if p]

    return read
