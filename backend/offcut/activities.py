"""Workflow steps. Each one is idempotent: it can be retried or repeated without side effects.

Outputs go to fixed object keys and upserted rows, and finished work is reused when found.
"""

import contextvars
import functools
import hashlib
import io
import logging
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import numpy as np
from temporalio import activity
from temporalio.exceptions import ApplicationError

from . import db, storage, versions
from .analysis import audio, silence
from .analysis.transcribe import Transcriber, Transcript, make_transcriber
from .compiler import CompileError, RenderPlan, compile_edl, parse_edl
from .config import settings
from .edits import merge_ai_cuts
from .edl import EDL, Brief, FrameRate, Source, Track
from .media import proxy, render
from .media.ffmpeg import MediaError, cpu_count
from .media.probe import Probe, probe
from .media.verify import verify_render
from .timebase import ticks_per_frame
from .types import EditRequest, JobRef, RenderTask

log = logging.getLogger("offcut.activities")


# --- plumbing -------------------------------------------------------------------------------


class Stage:
    """Progress and timing of one activity, shown to the user as one stage of the job."""

    def __init__(self, ref: JobRef, name: str):
        self.ref, self.name = ref, name
        self.meta: dict[str, Any] = {}
        self._last = 0.0

    def report(self, fraction: float, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self._last < 1:
            return
        self._last = now
        value = round(min(max(fraction, 0.0), 1.0), 3)
        with db.workspace(self.ref.workspace_id) as conn:
            conn.execute(
                "UPDATE jobs SET stages = stages || %s WHERE id = %s",
                (db.Jsonb({self.name: value}), self.ref.job_id),
            )

    def of(self, total: float) -> Callable[[float], None]:
        return lambda done: self.report(done / total if total else 0)


@contextmanager
def _heartbeats() -> Iterator[None]:
    stop = threading.Event()

    def beat() -> None:
        while not stop.wait(10):
            activity.heartbeat()

    thread = threading.Thread(target=contextvars.copy_context().run, args=(beat,), daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join()


def stage(name: str) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    """Wrap a step with heartbeats, progress, cost records, and permanent-error handling."""

    def decorate(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def run(ref: JobRef, *args: Any) -> Any:
            st, started = Stage(ref, name), time.monotonic()
            with _heartbeats():
                st.report(0, force=True)
                try:
                    result = fn(st, *args)
                except MediaError as exc:
                    raise ApplicationError(str(exc), type="media", non_retryable=True) from exc
                except CompileError as exc:
                    raise ApplicationError(
                        f"the edit is not valid: {exc}", type="compile", non_retryable=True
                    ) from exc
                st.report(1, force=True)
            with db.workspace(ref.workspace_id) as conn:
                conn.execute(
                    "INSERT INTO usage_events (workspace_id, job_id, stage, seconds, meta) "
                    "VALUES (%s, %s, %s, %s, %s)",
                    (
                        ref.workspace_id,
                        ref.job_id,
                        name,
                        time.monotonic() - started,
                        db.Jsonb(st.meta),
                    ),
                )
            return result

        # Temporal reads argument types from the signature; ours starts with the JobRef.
        hints = {k: v for k, v in fn.__annotations__.items() if k != "st"}
        run.__annotations__ = {"ref": JobRef, **hints}
        del run.__wrapped__
        run.__signature__ = _signature(fn)  # type: ignore[attr-defined]
        return run

    return decorate


def _signature(fn: Callable[..., Any]) -> Any:
    import inspect

    sig = inspect.signature(fn)
    first = inspect.Parameter("ref", inspect.Parameter.POSITIONAL_OR_KEYWORD, annotation=JobRef)
    return sig.replace(parameters=[first, *list(sig.parameters.values())[1:]])


@contextmanager
def _scratch() -> Iterator[Path]:
    root = settings().work_dir / "tmp"
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as d:
        yield Path(d)


def _source(ref: JobRef) -> dict[str, Any]:
    with db.workspace(ref.workspace_id) as conn:
        return db.must(conn, "SELECT * FROM sources WHERE id = %s", ref.source_id)


def _derived_key(ref: JobRef, name: str) -> str:
    return f"{ref.workspace_id}/derived/{ref.source_id}/{name}"


def _save_derived(ref: JobRef, kind: str, key: str, meta: dict[str, Any] | None = None) -> None:
    with db.workspace(ref.workspace_id) as conn:
        conn.execute(
            "INSERT INTO proxies (source_id, workspace_id, kind, object_key, meta) "
            "VALUES (%s, %s, %s, %s, %s) ON CONFLICT (source_id, kind) "
            "DO UPDATE SET object_key = EXCLUDED.object_key, meta = EXCLUDED.meta",
            (ref.source_id, ref.workspace_id, kind, key, db.Jsonb(meta or {})),
        )


def _cached(ref: JobRef, sha: str, analyser: str, version: str) -> Any | None:
    with db.workspace(ref.workspace_id) as conn:
        row = db.one(
            conn,
            "SELECT result FROM analyses WHERE source_sha256 = %s AND analyser = %s "
            "AND version = %s",
            sha,
            analyser,
            version,
        )
        return row["result"] if row else None


def _store(ref: JobRef, sha: str, analyser: str, version: str, result: Any) -> None:
    with db.workspace(ref.workspace_id) as conn:
        conn.execute(
            "INSERT INTO analyses (workspace_id, source_sha256, analyser, version, result) "
            "VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
            (ref.workspace_id, sha, analyser, version, db.Jsonb(result)),
        )


def transcriber() -> Transcriber:
    s = settings()
    return make_transcriber(
        s.transcriber, s.whisper_model, s.whisper_device, s.whisper_compute, cpu_count()
    )


# --- ingest ---------------------------------------------------------------------------------


@activity.defn
@stage("check")
def check_upload(st: Stage) -> None:
    """Hash the stored file and compare every part with what the browser read from disk."""
    row = _source(st.ref)
    with storage.local_copy(row["object_key"], lambda f: st.report(f * 0.6)) as path:
        size = path.stat().st_size
        if size != row["size_bytes"]:
            raise MediaError(f"upload is incomplete: {size} of {row['size_bytes']} bytes")
        whole, done = hashlib.sha256(), 0
        with path.open("rb") as f:
            for number, expected in enumerate(row["part_sha256"], start=1):
                part, left = hashlib.sha256(), row["part_size"]
                while left and (block := f.read(min(left, 4 * 1024**2))):
                    part.update(block)
                    whole.update(block)
                    left -= len(block)
                    done += len(block)
                    st.report(0.6 + 0.4 * done / size)
                if part.hexdigest() != expected:
                    raise MediaError(f"part {number} was damaged during upload; upload it again")
        if done != size:
            raise MediaError("the list of part checksums does not cover the whole file")
    st.meta["bytes"] = size
    with db.workspace(st.ref.workspace_id) as conn:
        conn.execute(
            "UPDATE sources SET sha256 = %s WHERE id = %s", (whole.hexdigest(), st.ref.source_id)
        )


@activity.defn
@stage("probe")
def probe_source(st: Stage) -> None:
    row = _source(st.ref)
    with storage.local_copy(row["object_key"]) as path:
        info, timestamp_map = probe(path)
    buffer = io.BytesIO()
    np.savez_compressed(buffer, **timestamp_map)  # type: ignore[arg-type]
    key = _derived_key(st.ref, "timestamps.npz")
    storage.upload_bytes(buffer.getvalue(), key, "application/octet-stream")
    _save_derived(st.ref, "timestamps", key)
    st.meta["seconds_of_video"] = info.duration_seconds
    with db.workspace(st.ref.workspace_id) as conn:
        conn.execute(
            "UPDATE sources SET probe = %s WHERE id = %s",
            (db.Jsonb(info.model_dump()), st.ref.source_id),
        )


@activity.defn
@stage("proxy")
def make_proxy(st: Stage) -> None:
    row = _source(st.ref)
    info = Probe.model_validate(row["probe"])
    with storage.local_copy(row["object_key"]) as path, _scratch() as tmp:
        layout = proxy.make_proxy(
            path, info, tmp / "proxy.mp4", tmp / "sprite.jpg", st.of(info.duration_seconds * 1.02)
        )
        for name, kind, mime, meta in (
            ("sprite.jpg", "sprite", "image/jpeg", layout),
            ("proxy.mp4", "proxy", "video/mp4", {}),
        ):
            key = _derived_key(st.ref, name)
            storage.upload(tmp / name, key, mime)
            _save_derived(st.ref, kind, key, meta)
        # The proxy carries track 1. The editor needs the others separately, to mute and solo them.
        for t in info.audio_tracks[1:]:
            out = tmp / f"preview{t.index}.m4a"
            with storage.local_copy(_derived_key(st.ref, f"track{t.index}.flac")) as flac:
                proxy.encode_audio_preview(flac, out)
            key = _derived_key(st.ref, out.name)
            storage.upload(out, key, "audio/mp4")
            _save_derived(st.ref, f"preview{t.index}", key)


@activity.defn
@stage("audio")
def extract_audio(st: Stage) -> None:
    row = _source(st.ref)
    info = Probe.model_validate(row["probe"])
    if not info.audio_tracks:
        return
    with storage.local_copy(row["object_key"]) as path, _scratch() as tmp:
        files = proxy.extract_audio(path, info, tmp, st.of(info.duration_seconds * 1.1))
        for track, file in zip(info.audio_tracks, files, strict=True):
            key = _derived_key(st.ref, file.name)
            storage.upload(file, key, "audio/flac")
            _save_derived(st.ref, f"audio{track.index}", key, {"title": track.title})
            peaks = proxy.waveform_peaks(proxy.decode_pcm(file, file.with_suffix(".pcm")))
            key = _derived_key(st.ref, f"peaks{track.index}.bin")
            storage.upload_bytes(peaks, key, "application/octet-stream")
            _save_derived(st.ref, f"peaks{track.index}", key, {"perSecond": proxy.PEAKS_PER_SECOND})


@contextmanager
def _pcm(ref: JobRef, index: int, tmp: Path) -> Iterator[np.ndarray]:
    with storage.local_copy(_derived_key(ref, f"track{index}.flac")) as flac:
        yield proxy.decode_pcm(flac, tmp / f"track{index}.pcm")


@activity.defn
@stage("listen")
def analyse_audio(st: Stage) -> None:
    row = _source(st.ref)
    info = Probe.model_validate(row["probe"])
    if not info.audio_tracks or _cached(st.ref, row["sha256"], "audio", audio.ANALYSER_VERSION):
        return
    with _scratch() as tmp:
        tracks = []
        for t in info.audio_tracks:
            with _pcm(st.ref, t.index, tmp) as pcm:
                tracks.append(audio.to_mono_16k(pcm))
            st.report(0.5 * len(tracks) / len(info.audio_tracks))
        result = audio.analyse(tracks, [t.title for t in info.audio_tracks])
    _store(st.ref, row["sha256"], "audio", audio.ANALYSER_VERSION, result.model_dump())


@activity.defn
@stage("transcript")
def transcribe(st: Stage) -> None:
    row = _source(st.ref)
    info = Probe.model_validate(row["probe"])
    engine = transcriber()
    if not info.audio_tracks or _cached(st.ref, row["sha256"], "transcript", engine.version):
        return
    analysis = _load_analysis(st.ref, row["sha256"])
    if analysis.speech:
        with _scratch() as tmp, _pcm(st.ref, analysis.speech_track, tmp) as pcm:
            mono = audio.to_mono_16k(pcm)
        result = engine.transcribe(mono, st.of(info.duration_seconds))
    else:  # recognisers invent words when given only noise
        result = Transcript(language="und", words=[])
    st.meta["engine"] = engine.version
    _store(st.ref, row["sha256"], "transcript", engine.version, result.model_dump())


def _load_analysis(ref: JobRef, sha: str) -> audio.AudioAnalysis:
    data = _cached(ref, sha, "audio", audio.ANALYSER_VERSION)
    if data is None:
        raise ApplicationError("audio analysis is missing; process the source again")
    return audio.AudioAnalysis.model_validate(data)


@activity.defn
def mark_ready(ref: JobRef) -> None:
    """The source can be edited. The proxy may still be rendering."""
    with db.workspace(ref.workspace_id) as conn:
        conn.execute("UPDATE sources SET status = 'ready' WHERE id = %s", (ref.source_id,))


# --- edit -----------------------------------------------------------------------------------


@activity.defn
@stage("cuts")
def build_edl(st: Stage, request: EditRequest) -> str:
    """Decide the cuts and save a new EDL version. Returns the EDL id."""
    ref = st.ref
    with db.workspace(ref.workspace_id) as conn:
        job = db.must(conn, "SELECT edl_id FROM jobs WHERE id = %s", ref.job_id)
        if job["edl_id"]:  # an earlier attempt got this far
            return str(job["edl_id"])
    row = _source(ref)
    info = Probe.model_validate(row["probe"])
    source_id = str(row["id"])
    ops, output_tracks = [], []
    if info.audio_tracks:
        analysis = _load_analysis(ref, row["sha256"])
        words = _cached(ref, row["sha256"], "transcript", transcriber().version)
        if words is None:
            raise ApplicationError("the transcript is missing; process the source again")
        output_tracks = analysis.output_tracks
        ops = silence.find_silences(
            analysis,
            Transcript.model_validate(words).words,
            ticks_per_frame(info.rate),
            info.duration_frames,
            request.pacing,
        )
    with db.workspace(ref.workspace_id) as conn:
        project = db.must(
            conn, "SELECT id FROM projects WHERE id = %s FOR UPDATE", row["project_id"]
        )
        parent = None
        if request.base_edl_id:
            parent = db.must(
                conn,
                "SELECT * FROM edls WHERE id = %s AND project_id = %s",
                request.base_edl_id,
                project["id"],
            )
        base = parse_edl(parent["document"]) if parent else None
        if base:
            ops = merge_ai_cuts(base.ops, ops, ticks_per_frame(info.rate))
        edl = EDL(
            version=versions.next_version(conn, project["id"]),
            parent_version=parent["version"] if parent else None,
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
            ops=ops,
            brief=Brief(request="Remove silence", pacing=request.pacing),  # type: ignore[arg-type]
            markers=base.markers if base else [],
            splits=base.splits if base else [],
            muted_audio_tracks=base.muted_audio_tracks if base else [],
        )
        compile_edl(edl, {source_id})  # never save an edit that cannot be rendered
        saved = versions.save(
            conn,
            ref.workspace_id,
            project["id"],
            edl,
            parent=parent,
            label=f"Removed silence, {request.pacing} pace",
            author="ai",
        )
        conn.execute("UPDATE jobs SET edl_id = %s WHERE id = %s", (saved["id"], ref.job_id))
    st.meta["cuts"] = len(ops)
    return str(saved["id"])


def _plan(ref: JobRef, edl_id: str) -> tuple[RenderPlan, dict[str, Any], Probe]:
    with db.workspace(ref.workspace_id) as conn:
        document = db.must(conn, "SELECT document FROM edls WHERE id = %s", edl_id)["document"]
        available = {
            str(r["id"]) for r in conn.execute("SELECT id FROM sources WHERE status = 'ready'")
        }
        plan = compile_edl(parse_edl(document), available)
        row = db.must(conn, "SELECT * FROM sources WHERE id = %s", plan.source_id)
    return plan, row, Probe.model_validate(row["probe"])


def _chunk_key(ref: JobRef, task: RenderTask, plan: RenderPlan, chunk: render.Chunk) -> str:
    digest = render.chunk_hash(plan, chunk, render.EncodeSettings(task.preset, task.crf))
    return f"{ref.workspace_id}/chunks/{digest}.mp4"


@activity.defn
def plan_render(ref: JobRef, edl_id: str) -> RenderTask:
    """Create the render row and count the chunks."""
    try:
        plan, _, _ = _plan(ref, edl_id)
    except CompileError as exc:
        raise ApplicationError(f"the edit is not valid: {exc}", non_retryable=True) from exc
    with db.workspace(ref.workspace_id) as conn:
        job = db.must(conn, "SELECT render_id FROM jobs WHERE id = %s FOR UPDATE", ref.job_id)
        render_id = job["render_id"]
        if render_id is None:
            render_id = db.must(
                conn,
                "INSERT INTO renders (workspace_id, edl_id) VALUES (%s, %s) RETURNING id",
                ref.workspace_id,
                edl_id,
            )["id"]
            conn.execute(
                "UPDATE jobs SET render_id = %s, edl_id = %s WHERE id = %s",
                (render_id, edl_id, ref.job_id),
            )
    return RenderTask(
        edl_id=edl_id,
        render_id=str(render_id),
        chunks=len(render.split_chunks(plan)),
        preset=settings().render_preset,
        crf=settings().render_crf,
    )


@activity.defn
def render_chunk(ref: JobRef, task: RenderTask, index: int) -> bool:
    """Encode one chunk unless an identical one exists. Returns True if it was reused."""
    plan, row, info = _plan(ref, task.edl_id)
    chunk = render.split_chunks(plan)[index]
    key = _chunk_key(ref, task, plan, chunk)
    if storage.exists(key):
        return True
    started = time.monotonic()
    encode = render.EncodeSettings(task.preset, task.crf)
    threads = max(1, cpu_count() // settings().render_parallel)
    with _heartbeats(), storage.local_copy(row["object_key"]) as path, _scratch() as tmp:
        render.render_chunk(path, info, plan, chunk, encode, tmp / "c.mp4", threads)
        storage.upload(tmp / "c.mp4", key, "video/mp4")
    with db.workspace(ref.workspace_id) as conn:
        conn.execute(
            "INSERT INTO usage_events (workspace_id, job_id, stage, seconds, meta) "
            "VALUES (%s, %s, 'video chunk', %s, %s)",
            (
                ref.workspace_id,
                ref.job_id,
                time.monotonic() - started,
                db.Jsonb({"frames": chunk.frames}),
            ),
        )
    return False


@activity.defn
def report_progress(ref: JobRef, name: str, fraction: float) -> None:
    Stage(ref, name).report(fraction, force=True)


def _audio_key(ref: JobRef, task: RenderTask) -> str:
    return f"{ref.workspace_id}/renders/{task.render_id}.m4a"


@activity.defn
@stage("mix")
def render_audio(st: Stage, task: RenderTask) -> None:
    """Assemble, level and encode the whole soundtrack. Runs beside the video chunks."""
    plan, _, info = _plan(st.ref, task.edl_id)
    if not plan.audio_tracks:
        return
    with _scratch() as tmp:
        pcm = []
        for index in plan.audio_tracks:
            with _pcm(st.ref, index, tmp) as samples:
                pcm.append(samples)
        render.render_audio(pcm, plan, tmp / "mix.f32")
        render.encode_audio(
            tmp / "mix.f32", tmp / "mix.m4a", st.of(float(plan.total_frames / info.rate))
        )
        storage.upload(tmp / "mix.m4a", _audio_key(st.ref, task), "audio/mp4")


@activity.defn
@stage("finish")
def finish_render(st: Stage, task: RenderTask) -> None:
    """Join the pieces, check the result, and only then publish it."""
    ref = st.ref
    plan, _, info = _plan(ref, task.edl_id)
    bucket = settings().s3_bucket
    with _scratch() as tmp:
        files = []
        for chunk in render.split_chunks(plan):
            files.append(tmp / f"{chunk.index}.mp4")
            storage.s3().download_file(bucket, _chunk_key(ref, task, plan, chunk), str(files[-1]))
        mix = tmp / "mix.m4a" if plan.audio_tracks else None
        if mix:
            storage.s3().download_file(bucket, _audio_key(ref, task), str(mix))
        out = tmp / "final.mp4"
        render.join(files, mix, out)
        st.report(0.1)
        seconds = float(plan.total_frames / info.rate)
        report = verify_render(
            out, plan, mix is not None, lambda t: st.report(0.1 + 0.8 * t / seconds)
        )
        report["sizeBytes"] = out.stat().st_size
        if not report["ok"]:
            failed = [c for c in report["checks"] if not c["passed"] and c["level"] == "error"]
            with db.workspace(ref.workspace_id) as conn:
                conn.execute(
                    "UPDATE renders SET report = %s WHERE id = %s",
                    (db.Jsonb(report), task.render_id),
                )
            detail = "; ".join(f"{c['name']}: {c['detail']}" for c in failed)
            raise ApplicationError(f"the finished video failed its checks ({detail})")
        key = f"{ref.workspace_id}/renders/{task.render_id}.mp4"
        storage.upload(out, key, "video/mp4", lambda f: st.report(0.9 + 0.1 * f))
    with db.workspace(ref.workspace_id) as conn:
        conn.execute(
            "UPDATE renders SET status = 'succeeded', object_key = %s, report = %s WHERE id = %s",
            (key, db.Jsonb(report), task.render_id),
        )


# --- outcome --------------------------------------------------------------------------------


@activity.defn
def finish_job(ref: JobRef, error: str | None) -> None:
    with db.workspace(ref.workspace_id) as conn:
        status = "failed" if error else "succeeded"
        job = db.must(
            conn,
            "UPDATE jobs SET status = %s, error = %s, finished_at = now() "
            "WHERE id = %s RETURNING kind, render_id",
            status,
            error,
            ref.job_id,
        )
        if error and job["kind"] == "ingest":
            conn.execute(
                "UPDATE sources SET status = 'failed', error = %s WHERE id = %s",
                (error, ref.source_id),
            )
        if error and job["render_id"]:
            conn.execute("UPDATE renders SET status = 'failed' WHERE id = %s", (job["render_id"],))


GENERAL: list[Callable[..., Any]] = [
    check_upload,
    probe_source,
    make_proxy,
    extract_audio,
    analyse_audio,
    mark_ready,
    build_edl,
    plan_render,
    report_progress,
    render_audio,
    finish_render,
    finish_job,
]
SPEECH: list[Callable[..., Any]] = [transcribe]
RENDER: list[Callable[..., Any]] = [render_chunk]
