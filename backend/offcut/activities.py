"""Workflow steps. Each one is idempotent: it can be retried or repeated without side effects.

Outputs go to fixed object keys and upserted rows, and finished work is reused when found.
"""

import contextvars
import functools
import hashlib
import io
import itertools
import logging
import subprocess
import tempfile
import textwrap
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from pathlib import Path
from typing import Any

import numpy as np
from pydantic import ValidationError
from temporalio import activity
from temporalio.exceptions import ApplicationError

from . import db, library, storage, versions
from .analysis import audio, places, silence, subjects, track, vision
from .analysis.audio import AudioAnalysis
from .analysis.transcribe import Transcriber, Transcript, make_transcriber
from .analysis.vision import PictureAnalysis
from .brain import director, outcome, shorts
from .brain import understand as brain
from .brain.cutter import Footage
from .brain.forms import Ask, Direction, Draft
from .brain.framing import plan_framing
from .brain.llm import ModelError
from .brain.scope import Target, propose, used_assets
from .compiler import CompileError, RenderPlan, compile_edl, parse_edl
from .config import settings
from .edits import merge_ai_cuts
from .edl import EDL, Brief, OpType
from .interchange import package
from .media import mix, proxy, render
from .media.ffmpeg import MediaError, cpu_count
from .media.probe import Probe, probe
from .media.verify import verify_render
from .subtitles import subtitles
from .timebase import ticks_per_frame
from .types import (
    EditRequest,
    JobRef,
    NewAsset,
    PlanRequest,
    ReframeRequest,
    RenderRequest,
    RenderTask,
    ShortRequest,
    TrackRequest,
)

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
        for heard, file in zip(info.audio_tracks, files, strict=True):
            key = _derived_key(st.ref, file.name)
            storage.upload(file, key, "audio/flac")
            _save_derived(st.ref, f"audio{heard.index}", key, {"title": heard.title})
            peaks = proxy.waveform_peaks(proxy.decode_pcm(file, file.with_suffix(".pcm")))
            key = _derived_key(st.ref, f"peaks{heard.index}.bin")
            storage.upload_bytes(peaks, key, "application/octet-stream")
            _save_derived(st.ref, f"peaks{heard.index}", key, {"perSecond": proxy.PEAKS_PER_SECOND})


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
    transcript, heard = _heard(ref, row, info)
    ops = []
    if info.audio_tracks:
        ops = silence.find_silences(
            heard,
            transcript.words,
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
        fresh = brain.new_edl(
            row,
            info,
            heard.output_tracks,
            versions.next_version(conn, project["id"]),
            parent["version"] if parent else None,
        )
        changes: dict[str, Any] = {
            "ops": ops,
            "assets": used_assets(ops, base.assets) if base else [],
            "brief": Brief(request="Remove silence", pacing=request.pacing),  # type: ignore[arg-type]
            "version": fresh.version,
            "parent_version": fresh.parent_version,
        }
        edl = (base or fresh).model_copy(update=changes)
        compile_edl(edl, {str(row["id"])})  # never save an edit that cannot be rendered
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


def _heard(ref: JobRef, row: dict[str, Any], info: Probe) -> tuple[Transcript, AudioAnalysis]:
    """Transcript and audio analysis; empty for footage without sound."""
    if not info.audio_tracks:
        silent = [-100.0] * int(info.duration_seconds / audio.HOP_SECONDS)
        nothing = AudioAnalysis(speech=[], envelope_db=silent, speech_track=0, output_tracks=[])
        return Transcript(language="und", words=[]), nothing
    words = _cached(ref, row["sha256"], "transcript", transcriber().version)
    if words is None:
        raise ApplicationError("the transcript is missing; process the source again")
    return Transcript.model_validate(words), _load_analysis(ref, row["sha256"])


# --- plan -----------------------------------------------------------------------------------


@activity.defn
def preview_made(ref: JobRef) -> bool:
    """Whether the preview copy exists. Fails if nothing is making it any more."""
    with db.workspace(ref.workspace_id) as conn:
        state = db.must(
            conn,
            "SELECT EXISTS (SELECT 1 FROM proxies WHERE source_id = %s AND kind = 'proxy') AS made,"
            " EXISTS (SELECT 1 FROM jobs WHERE source_id = %s AND kind = 'ingest'"
            " AND status = 'running') AS busy",
            ref.source_id,
            ref.source_id,
        )
    if not state["made"] and not state["busy"]:
        message = "the preview copy could not be made; upload the file again"
        raise ApplicationError(message, non_retryable=True)
    return bool(state["made"])


@activity.defn
@stage("watch")
def watch(st: Stage) -> None:
    """Measure how much the picture moves and where things are, once per file."""
    row = _source(st.ref)
    info = Probe.model_validate(row["probe"])
    todo = [
        (name, analyser)
        for name, analyser in (("motion", vision), ("places", places))
        if not _cached(st.ref, row["sha256"], name, analyser.ANALYSER_VERSION)
    ]
    if not todo:
        return
    with db.workspace(st.ref.workspace_id) as conn:
        made = db.one(
            conn,
            "SELECT object_key FROM proxies WHERE source_id = %s AND kind = 'proxy'",
            st.ref.source_id,
        )
    if made is None:
        raise ApplicationError("the preview copy is missing", non_retryable=True)
    with storage.local_copy(made["object_key"], lambda f: st.report(f * 0.5)) as path:
        for name, analyser in todo:
            result = analyser.analyse(path, info)
            _store(st.ref, row["sha256"], name, analyser.ANALYSER_VERSION, result.model_dump())


@activity.defn
@stage("understand")
def understand(st: Stage) -> None:
    """Split the footage into moments, and let the planning model describe them."""
    ref, row = st.ref, _source(st.ref)
    info = Probe.model_validate(row["probe"])
    model = brain.language_model()
    transcript, heard = _heard(ref, row, info)
    version = brain.moments_version(transcriber().version, model)
    with db.workspace(ref.workspace_id) as conn:
        if brain.load(conn, row["sha256"], version):
            return
    picture = PictureAnalysis.model_validate(
        _cached(ref, row["sha256"], "motion", vision.ANALYSER_VERSION)
    )
    moments, vectors = brain.measure(transcript, heard, picture, info)
    st.report(0.2)
    if model:
        budget = brain.new_budget()
        try:
            moments = director.refine(moments, model, budget)
        except ModelError as exc:
            # Measured moments still work. They are kept under their own version, so the model
            # gets another chance with the next plan.
            log.warning("moments were not refined: %s", exc)
            st.meta["note"] = str(exc)
            version = brain.moments_version(transcriber().version, None)
        st.meta |= {"model": model.name, **budget.usage()}
    st.meta["moments"] = len(moments)
    with db.workspace(ref.workspace_id) as conn:
        brain.save(conn, ref.workspace_id, row["sha256"], version, moments, vectors)


def _footage(
    ref: JobRef, row: dict[str, Any], info: Probe, model: Any
) -> tuple[Footage, AudioAnalysis]:
    transcript, heard = _heard(ref, row, info)
    with db.workspace(ref.workspace_id) as conn:
        known = brain.load(conn, row["sha256"], brain.moments_version(transcriber().version, model))
        known = known or brain.load(
            conn, row["sha256"], brain.moments_version(transcriber().version, None)
        )
    if known is None:
        raise ApplicationError("the footage was not analysed; try again")
    return brain.footage_of(transcript, heard, info, *known), heard


def _seen(ref: JobRef, row: dict[str, Any]) -> tuple[PictureAnalysis, places.PlacesAnalysis]:
    return (
        PictureAnalysis.model_validate(
            _cached(ref, row["sha256"], "motion", vision.ANALYSER_VERSION)
        ),
        places.PlacesAnalysis.model_validate(
            _cached(ref, row["sha256"], "places", places.ANALYSER_VERSION)
        ),
    )


def _subjects(ref: JobRef, row: dict[str, Any], info: Probe) -> subjects.SubjectsAnalysis:
    """Where people are at any time. Measured the first time another picture shape is wanted."""
    known = _cached(ref, row["sha256"], "subjects", subjects.ANALYSER_VERSION)
    if known is None:
        with db.workspace(ref.workspace_id) as conn:
            made = db.one(
                conn,
                "SELECT object_key FROM proxies WHERE source_id = %s AND kind = 'proxy'",
                ref.source_id,
            )
        if made is None:
            raise ApplicationError("the preview copy is missing", non_retryable=True)
        with storage.local_copy(made["object_key"]) as path:
            known = subjects.analyse(path, info).model_dump()
        _store(ref, row["sha256"], "subjects", subjects.ANALYSER_VERSION, known)
    return subjects.SubjectsAnalysis.model_validate(known)


@activity.defn
@stage("frame")
def reframe(st: Stage, request: ReframeRequest) -> str:
    """Frame every shot for another picture shape and save that as a new version."""
    ref, row = st.ref, _source(st.ref)
    info = Probe.model_validate(row["probe"])
    with db.workspace(ref.workspace_id) as conn:
        job = db.must(conn, "SELECT edl_id, project_id FROM jobs WHERE id = %s", ref.job_id)
        if job["edl_id"]:  # an earlier attempt got this far
            return str(job["edl_id"])
    found = _subjects(ref, row, info)
    st.report(0.9)
    transcript, heard = _heard(ref, row, info)
    footage = brain.footage_of(transcript, heard, info, [], np.zeros((0, 384), np.float32))
    ops, notes, _ = plan_framing(
        found,
        footage,
        info.width / info.height,
        request.layout,  # type: ignore[arg-type]
    )
    st.meta["shots"] = len(ops)
    with db.workspace(ref.workspace_id) as conn:
        project = db.must(
            conn, "SELECT id, head_edl_id FROM projects WHERE id = %s FOR UPDATE", job["project_id"]
        )
        parent = None
        if project["head_edl_id"]:
            parent = db.must(conn, "SELECT * FROM edls WHERE id = %s", project["head_edl_id"])
        base = (
            parse_edl(parent["document"])
            if parent
            else brain.new_edl(row, info, heard.output_tracks, 1, None)
        )
        after = propose(
            base,
            ops,
            Target(),
            {OpType.REFRAME},
            aspect=request.aspect,  # type: ignore[arg-type]
        )
        after = after.model_copy(
            update={
                "version": versions.next_version(conn, project["id"]),
                "parent_version": base.version if parent else None,
            }
        )
        saved = versions.save(
            conn, ref.workspace_id, project["id"], after, parent=parent,
            label=f"Framed for {request.aspect}", author="ai",
        )  # fmt: skip
        conn.execute(
            "UPDATE jobs SET edl_id = %s, notes = %s WHERE id = %s",
            (saved["id"], notes, ref.job_id),
        )
    return str(saved["id"])


@activity.defn
@stage("plan")
def make_plan(st: Stage, request: PlanRequest) -> str:
    """Write a plan and work out the edit each direction leads to. Changes nothing."""
    ref = st.ref
    with db.workspace(ref.workspace_id) as conn:
        job = db.must(conn, "SELECT plan_id, project_id FROM jobs WHERE id = %s", ref.job_id)
        if job["plan_id"]:  # an earlier attempt got this far
            return str(job["plan_id"])
        head = db.one(
            conn,
            "SELECT e.document FROM projects p JOIN edls e ON e.id = p.head_edl_id WHERE p.id = %s",
            job["project_id"],
        )
        history, previous = _conversation(conn, request)
    model, row = brain.language_model(), _source(ref)
    info = Probe.model_validate(row["probe"])
    footage, heard = _footage(ref, row, info, model)
    if head:
        base = parse_edl(head["document"])
    else:
        base = brain.new_edl(row, info, heard.output_tracks, 1, None)
    seen = _seen(ref, row)
    target = Target.model_validate(request.target)
    spans = target.frames(footage.ticks_per_frame)
    ask = Ask(
        request=request.request,
        count=3 if request.count == 3 else 1,
        scope=None if spans is None else [(a / footage.fps, b / footage.fps) for a, b in spans],
        history=history,
        previous=previous,
        avoid=request.avoid,
        answer=request.answer,
        mode=request.mode,  # type: ignore[arg-type]
        now=outcome.count(base),
        finished=outcome.finished_time(base, footage),
    )
    budget = brain.new_budget()
    st.report(0.1)
    with _frames(ref, needed=request.studio and model is not None) as frames:
        planned = director.make_plan(
            ask,
            footage,
            model,
            brain.embedder(),
            budget,
            studio=request.studio,
            frames=frames,
            trial=lambda d: outcome.finished_seconds(base, footage, d, target),
        )
    st.report(0.6)
    with db.workspace(ref.workspace_id) as conn:
        tools = outcome.tools_for(conn, embedder=brain.embedder(), model=model, budget=budget)
    said = f"{request.request} {request.answer}".strip()
    shown = functools.cache(lambda: _subjects(ref, row, info))
    results = [
        outcome.outcome(base, footage, d, target, seen, shown, request=said, **tools)
        for d in planned.draft.directions
    ]
    usage = budget.usage() | {"attempts": planned.attempts}
    st.meta |= {"model": planned.planner, "studio": request.studio, **usage}
    with db.workspace(ref.workspace_id) as conn:
        plan = db.must(
            conn,
            "INSERT INTO plans (workspace_id, project_id, source_id, parent_id, request, answer, "
            "target, studio, planner, note, draft, results, usage) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            ref.workspace_id,
            job["project_id"],
            ref.source_id,
            request.parent_id,
            request.request,
            request.answer,
            db.Jsonb(target.model_dump(by_alias=True)),
            request.studio,
            planned.planner,
            planned.note,
            db.Jsonb(planned.draft.model_dump(by_alias=True)),
            db.Jsonb(results),
            db.Jsonb(usage),
        )
        conn.execute("UPDATE jobs SET plan_id = %s WHERE id = %s", (plan["id"], ref.job_id))
    return str(plan["id"])


@activity.defn
@stage("shorts")
def find_shorts(st: Stage, longest: float) -> None:
    """Look for parts that could stand alone. Changes no edit."""
    ref, row, model = st.ref, _source(st.ref), brain.language_model()
    info = Probe.model_validate(row["probe"])
    footage, _ = _footage(ref, row, info, model)
    budget = brain.new_budget()
    found, planner, note = shorts.find_shorts(footage, longest, model, budget)
    st.meta |= {"model": planner, "found": len(found), **budget.usage()}
    with db.workspace(ref.workspace_id) as conn:
        job = db.must(conn, "SELECT project_id FROM jobs WHERE id = %s FOR UPDATE", ref.job_id)
        # The job is the batch, so a repeated step does not add everything twice.
        conn.execute("DELETE FROM shorts_candidates WHERE batch = %s", (ref.job_id,))
        for rank, c in enumerate(found):
            conn.execute(
                "INSERT INTO shorts_candidates (workspace_id, project_id, source_id, batch, rank, "
                "document) VALUES (%s, %s, %s, %s, %s, %s)",
                (ref.workspace_id, job["project_id"], ref.source_id, ref.job_id, rank,
                 db.Jsonb(c.model_dump(mode="json", by_alias=True))),
            )  # fmt: skip
        notes = [note] if note else []
        if not found:
            notes.append("No part of this video is long enough and complete enough on its own.")
        conn.execute("UPDATE jobs SET notes = %s WHERE id = %s", (notes, ref.job_id))


@activity.defn
@stage("short")
def make_short(st: Stage, request: ShortRequest) -> str:
    """Turn a candidate into an edit of its own, on its own branch."""
    ref, row = st.ref, _source(st.ref)
    info = Probe.model_validate(row["probe"])
    with db.workspace(ref.workspace_id) as conn:
        job = db.must(conn, "SELECT edl_id, project_id FROM jobs WHERE id = %s", ref.job_id)
        if job["edl_id"]:  # an earlier attempt got this far
            return str(job["edl_id"])
        found = db.must(
            conn, "SELECT document FROM shorts_candidates WHERE id = %s", request.candidate_id
        )
        tools = outcome.tools_for(
            conn, embedder=brain.embedder(), model=None, budget=brain.new_budget()
        )
    candidate = shorts.Candidate.model_validate(found["document"])
    variant = candidate.variants[request.variant]
    footage, heard = _footage(ref, row, info, brain.language_model())
    if variant.last >= len(footage.moments):
        raise ApplicationError("the footage was analysed again; find Shorts again")
    base = brain.new_edl(row, info, heard.output_tracks, 1, None)
    d = shorts.direction(footage, variant, request.aspect)
    looks = functools.cache(lambda: _subjects(ref, row, info))
    result = outcome.outcome(
        base, footage, d, Target(), _seen(ref, row), looks, request="", **tools
    )
    edl = shorts.finish(outcome.apply(base, result), footage, variant)
    with db.workspace(ref.workspace_id) as conn:
        project = db.must(
            conn, "SELECT id, head_edl_id FROM projects WHERE id = %s FOR UPDATE", job["project_id"]
        )
        parent = None
        if project["head_edl_id"]:
            parent = db.must(conn, "SELECT * FROM edls WHERE id = %s", project["head_edl_id"])
        branches = {
            r["branch"]
            for r in conn.execute(
                "SELECT DISTINCT branch FROM edls WHERE project_id = %s", (project["id"],)
            )
        }
        stem = textwrap.shorten(f"Short: {candidate.title}", 56, placeholder="…")
        names = (stem if n == 1 else f"{stem} ({n})" for n in itertools.count(1))
        branch = next(n for n in names if n not in branches)
        changes: dict[str, Any] = {
            "version": versions.next_version(conn, project["id"]),
            "parent_version": parent["version"] if parent else None,
            "brief": Brief(
                request=candidate.title, pacing="fast", target_seconds=variant.seconds,
                platform="Short-form",
            ),
        }  # fmt: skip
        if parent:  # tracks the person switched off stay off
            changes["muted_audio_tracks"] = parse_edl(parent["document"]).muted_audio_tracks
        saved = versions.save(
            conn, ref.workspace_id, project["id"], edl.model_copy(update=changes), parent=parent,
            label=f"{variant.name}: {candidate.title}"[:200], author="ai", branch=branch,
        )  # fmt: skip
        conn.execute(
            "UPDATE jobs SET edl_id = %s, notes = %s WHERE id = %s",
            (saved["id"], result["notes"], ref.job_id),
        )
    return str(saved["id"])


def _conversation(conn: db.Conn, request: PlanRequest) -> tuple[list[str], Direction | None]:
    """Earlier requests, oldest first, and the direction that is being changed."""
    texts: list[str] = []
    previous, next_id = None, request.parent_id
    while next_id and len(texts) < 6:
        row = db.must(conn, "SELECT * FROM plans WHERE id = %s", next_id)
        if previous is None:
            try:
                directions = Draft.model_validate(row["draft"]).directions
                previous = directions[min(request.parent_direction, len(directions) - 1)]
            except ValidationError:
                pass  # made by an older version; its request is still part of the conversation
        texts.insert(0, row["request"])
        next_id = row["parent_id"]
    return texts, previous


@contextmanager
def _frames(ref: JobRef, *, needed: bool) -> Iterator[Callable[[list[float]], list[bytes]] | None]:
    if not needed:
        yield None
        return
    with db.workspace(ref.workspace_id) as conn:
        made = db.must(
            conn,
            "SELECT object_key FROM proxies WHERE source_id = %s AND kind = 'proxy'",
            ref.source_id,
        )
    with storage.local_copy(made["object_key"]) as path:
        yield brain.frame_reader(path)


@activity.defn
def note_to_text(key: str) -> str:
    """What was said in a short voice note. The recording is deleted afterwards."""
    try:
        # Not through the file cache, so no copy of the recording stays on disk.
        with _heartbeats(), _scratch() as tmp:
            path = tmp / "note"
            path.write_bytes(storage.download_bytes(key))
            cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-t", "60", "-ac", "1"]
            raw = subprocess.run([*cmd, "-ar", "16000", "-f", "f32le", "-"], capture_output=True)
            if raw.returncode:
                raise ApplicationError("the recording could not be read", non_retryable=True)
            sound = np.frombuffer(raw.stdout, dtype=np.float32)
            if not audio.detect_speech(sound):
                return ""
            return " ".join(w.text for w in transcriber().transcribe(sound).words)
    finally:
        storage.delete(key)


@contextmanager
def _told() -> Iterator[None]:
    """A problem with somebody's file reaches them as a reason and is not tried again."""
    try:
        yield
    except MediaError as exc:
        raise ApplicationError(str(exc), type="media", non_retryable=True) from exc


@activity.defn
def add_asset(new: NewAsset) -> None:
    """Check an uploaded sound, track or picture and add it to the library with its licence."""
    key = f"{new.workspace_id}/assets/{new.id}"
    kind: Any = new.kind
    with _heartbeats(), _scratch() as tmp, _told():
        path = tmp / "file"
        path.write_bytes(storage.download_bytes(new.incoming))
        asset, bpm = library.import_file(path, kind, new.name, key, new.id)
    about = {"name": new.name, "category": new.category, "moods": []}
    vector = (
        "["
        + ",".join(f"{x:.6f}" for x in brain.embedder().embed([library.describe_row(about)])[0])
        + "]"
    )
    with db.workspace(new.workspace_id) as conn:
        conn.execute(
            "INSERT INTO assets (id, workspace_id, kind, name, category, bpm, document, "
            "object_key, embedding) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (id) DO NOTHING",
            (new.id, new.workspace_id, new.kind, new.name, new.category, bpm,
             db.Jsonb(asset.model_dump(mode="json", by_alias=True)), key, vector),
        )  # fmt: skip
        conn.execute(
            "INSERT INTO asset_licences (asset_id, workspace_id, licence, author, source, "
            "attribution) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (asset_id) DO NOTHING",
            (new.id, new.workspace_id, new.licence, new.author, new.source, new.attribution),
        )
    storage.delete(new.incoming)


@activity.defn
def track_point(ask: TrackRequest) -> dict[str, Any]:
    with db.workspace(ask.workspace_id) as conn:
        row = db.must(conn, "SELECT probe FROM sources WHERE id = %s", ask.source_id)
        made = db.one(
            conn,
            "SELECT object_key FROM proxies WHERE source_id = %s AND kind = 'proxy'",
            ask.source_id,
        )
    if made is None:
        raise ApplicationError("the preview copy is not finished yet", non_retryable=True)
    fps = float(Probe.model_validate(row["probe"]).rate)
    with _heartbeats(), storage.local_copy(made["object_key"]) as path, _told():
        return track.follow(path, fps, ask.frame, ask.x, ask.y, ask.frames)


def _plan(
    ref: JobRef, edl_id: str, aspect: str | None = None
) -> tuple[RenderPlan, dict[str, Any], Probe, EDL]:
    with db.workspace(ref.workspace_id) as conn:
        document = db.must(conn, "SELECT document FROM edls WHERE id = %s", edl_id)["document"]
        available = {
            str(r["id"]) for r in conn.execute("SELECT id FROM sources WHERE status = 'ready'")
        }
        edl = parse_edl(document)
        if aspect:
            edl = edl.model_copy(update={"aspect": aspect})
        plan = compile_edl(edl, available)
        row = db.must(conn, "SELECT * FROM sources WHERE id = %s", plan.source_id)
    return plan, row, Probe.model_validate(row["probe"]), edl


def _has_sound(plan: RenderPlan) -> bool:
    return bool(plan.audio_tracks or plan.sounds or plan.music)


@contextmanager
def _pictures(ref: JobRef, plan: RenderPlan, chunk: render.Chunk) -> Iterator[dict[str, Path]]:
    """Files of the pictures shown in a chunk."""
    layers = chunk.layers(plan)
    ids = {x.params["assetId"] for x in layers if x.params.get("kind") == "overlay"}
    with db.workspace(ref.workspace_id) as conn:
        keys = {r["id"]: r["object_key"] for r in library.rows(conn, ids)} if ids else {}
    if missing := ids - keys.keys():
        raise MediaError(f"{len(missing)} pictures in this edit were deleted from the library")
    with ExitStack() as stack:
        yield {i: stack.enter_context(storage.local_copy(k)) for i, k in keys.items()}


def _encoding(task: RenderTask) -> render.EncodeSettings:
    return render.EncodeSettings(task.preset, task.crf, task.codec)  # type: ignore[arg-type]


def _chunk_key(ref: JobRef, task: RenderTask, plan: RenderPlan, chunk: render.Chunk) -> str:
    encode = _encoding(task)
    return f"{ref.workspace_id}/chunks/{render.chunk_hash(plan, chunk, encode)}{encode.suffix}"


@activity.defn
def plan_render(ref: JobRef, edl_id: str, request: RenderRequest) -> list[RenderTask]:
    """Create a render row for every shape and count the chunks."""
    cfg, tasks = settings(), []
    try:
        shapes = request.aspects or [_plan(ref, edl_id)[3].aspect]
        plans = {a: _plan(ref, edl_id, a)[0] for a in dict.fromkeys(shapes)}
    except CompileError as exc:
        raise ApplicationError(f"the edit is not valid: {exc}", non_retryable=True) from exc
    with db.workspace(ref.workspace_id) as conn:
        db.must(conn, "SELECT id FROM jobs WHERE id = %s FOR UPDATE", ref.job_id)
        for aspect, plan in plans.items():
            row = db.one(
                conn,
                "SELECT id FROM renders WHERE job_id = %s AND aspect = %s",
                ref.job_id,
                aspect,
            ) or db.must(
                conn,
                "INSERT INTO renders (workspace_id, edl_id, job_id, aspect, codec) "
                "VALUES (%s, %s, %s, %s, %s) RETURNING id",
                ref.workspace_id,
                edl_id,
                ref.job_id,
                aspect,
                request.codec,
            )
            tasks.append(
                RenderTask(
                    edl_id=edl_id, render_id=str(row["id"]),
                    chunks=len(render.split_chunks(plan)), preset=cfg.render_preset,
                    crf=cfg.render_crf, codec=request.codec, aspect=aspect,
                )
            )  # fmt: skip
        conn.execute(
            "UPDATE jobs SET render_id = %s, edl_id = %s WHERE id = %s",
            (tasks[0].render_id, edl_id, ref.job_id),
        )
    return tasks


@activity.defn
def render_chunk(ref: JobRef, task: RenderTask, index: int) -> bool:
    """Encode one chunk unless an identical one exists. Returns True if it was reused."""
    plan, row, info, _ = _plan(ref, task.edl_id, task.aspect)
    chunk = render.split_chunks(plan)[index]
    key = _chunk_key(ref, task, plan, chunk)
    if storage.exists(key):
        return True
    started = time.monotonic()
    encode = _encoding(task)
    threads = max(1, cpu_count() // settings().render_parallel)
    with (
        _heartbeats(),
        storage.local_copy(row["object_key"]) as path,
        _pictures(ref, plan, chunk) as pictures,
        _scratch() as tmp,
    ):
        out = tmp / f"chunk{encode.suffix}"
        render.render_chunk(path, info, plan, chunk, encode, out, threads, pictures)
        storage.upload(out, key, encode.mime)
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
    suffix = ".sound.mov" if task.codec == "prores" else ".m4a"
    return f"{ref.workspace_id}/renders/{task.render_id}{suffix}"


@activity.defn
@stage("mix")
def render_audio(st: Stage, task: RenderTask) -> None:
    """Assemble, level and encode the whole soundtrack. Runs beside the video chunks."""
    plan, row, info, edl = _plan(st.ref, task.edl_id)
    if not _has_sound(plan):
        return
    used = {c.asset for c in plan.sounds} | {c.asset for c in plan.music}
    with db.workspace(st.ref.workspace_id) as conn:
        files = library.load_sounds(conn, edl.assets, used)
    voice = mix.Voice()
    if info.audio_tracks:
        heard = _load_analysis(st.ref, row["sha256"])
        level = mix.speech_level(heard.envelope_db, heard.speech, audio.HOP_SECONDS)
        voice = mix.Voice(heard.speech, level)
    with _scratch() as tmp:
        pcm = []
        for index in plan.audio_tracks:
            with _pcm(st.ref, index, tmp) as samples:
                pcm.append(samples)
        mix.render_audio(pcm, plan, tmp / "mix.f32", voice, files)
        key = _audio_key(st.ref, task)
        out = tmp / key.rsplit("/", 1)[1]
        render.encode_audio(tmp / "mix.f32", out, st.of(float(plan.total_frames / info.rate)))
        storage.upload(out, key, "audio/mp4")


@activity.defn
@stage("finish")
def finish_render(st: Stage, task: RenderTask) -> None:
    """Join the pieces, check the result, and only then publish it."""
    ref = st.ref
    plan, _, info, _ = _plan(ref, task.edl_id, task.aspect)
    encode = _encoding(task)
    sound_name = _audio_key(ref, task).rsplit("/", 1)[1]
    bucket = settings().s3_bucket
    with _scratch() as tmp:
        files = []
        for chunk in render.split_chunks(plan):
            files.append(tmp / f"{chunk.index}{encode.suffix}")
            storage.s3().download_file(bucket, _chunk_key(ref, task, plan, chunk), str(files[-1]))
        sound = tmp / sound_name if _has_sound(plan) else None
        if sound:
            storage.s3().download_file(bucket, _audio_key(ref, task), str(sound))
        out = tmp / f"final{encode.suffix}"
        render.join(files, sound, out)
        st.report(0.1)
        seconds = float(plan.total_frames / info.rate)
        report = verify_render(
            out, plan, sound is not None, lambda t: st.report(0.1 + 0.8 * t / seconds)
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
        key = f"{ref.workspace_id}/renders/{task.render_id}{encode.suffix}"
        storage.upload(out, key, encode.mime, lambda f: st.report(0.9 + 0.1 * f))
    with db.workspace(ref.workspace_id) as conn:
        conn.execute(
            "UPDATE renders SET status = 'succeeded', object_key = %s, report = %s WHERE id = %s",
            (key, db.Jsonb(report), task.render_id),
        )


@activity.defn
@stage("export")
def export_project(st: Stage, edl_id: str, media: bool) -> None:
    """Write the edit as projects for other editors, with everything they need."""
    ref = st.ref
    try:
        plan, row, info, edl = _plan(ref, edl_id)
    except CompileError as exc:
        raise ApplicationError(f"the edit is not valid: {exc}", non_retryable=True) from exc
    shown = edl.model_copy(
        update={
            "caption_style": edl.caption_style.model_copy(update={"burn_in": True}),
            "levels": edl.levels.model_copy(update={"captions": 1.0}),
        }
    )
    sounds = {c.asset for c in plan.sounds} | {c.asset for c in plan.music}
    pictures = {x.params["assetId"] for x in plan.layers if x.params.get("kind") == "overlay"}
    with db.workspace(ref.workspace_id) as conn:
        export = db.must(conn, "SELECT id FROM exports WHERE job_id = %s", ref.job_id)
        name = db.must(
            conn,
            "SELECT p.name FROM projects p JOIN edls e ON e.project_id = p.id WHERE e.id = %s",
            edl_id,
        )["name"]
        files = library.load_sounds(conn, edl.assets, sounds)
        used = [library.licence(r) for r in library.rows(conn, sounds | pictures)]
    voice = mix.Voice()
    if info.audio_tracks:
        heard = _load_analysis(ref, row["sha256"])
        level = mix.speech_level(heard.envelope_db, heard.speech, audio.HOP_SECONDS)
        voice = mix.Voice(heard.speech, level)
    everything = render.Chunk(0, plan.segments)
    with (
        storage.local_copy(row["object_key"]) as source,
        _pictures(ref, plan, everything) as shown_files,
        _scratch() as tmp,
    ):
        pcm = []
        for index in plan.audio_tracks:
            with _pcm(ref, index, tmp) as samples:
                pcm.append(samples)
        given = package.Input(
            name=name, source=source, filename=row["filename"], probe=info, plan=plan,
            subtitles=subtitles(shown, "srt"), tracks=pcm, voice=voice, files=files,
            pictures=shown_files, assets=used, media=media, threads=cpu_count(),
            preset=settings().render_preset,
        )  # fmt: skip
        out = tmp / "project.zip"
        try:
            report = package.make(given, tmp / "project", out, lambda f: st.report(0.9 * f))
        except ValueError as exc:
            raise ApplicationError(f"the project failed its checks ({exc})") from exc
        key = f"{ref.workspace_id}/exports/{export['id']}.zip"
        storage.upload(out, key, "application/zip", lambda f: st.report(0.9 + 0.1 * f))
    with db.workspace(ref.workspace_id) as conn:
        conn.execute(
            "UPDATE exports SET status = 'succeeded', object_key = %s, report = %s WHERE id = %s",
            (key, db.Jsonb(report), export["id"]),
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
        for table in ("renders", "exports") if error else ():
            conn.execute(
                f"UPDATE {table} SET status = 'failed' WHERE job_id = %s AND status = 'running'",
                (ref.job_id,),
            )


GENERAL: list[Callable[..., Any]] = [
    add_asset,
    track_point,
    check_upload,
    probe_source,
    make_proxy,
    extract_audio,
    analyse_audio,
    mark_ready,
    build_edl,
    preview_made,
    watch,
    understand,
    make_plan,
    reframe,
    find_shorts,
    make_short,
    plan_render,
    report_progress,
    render_audio,
    finish_render,
    export_project,
    finish_job,
]
SPEECH: list[Callable[..., Any]] = [transcribe, note_to_text]
RENDER: list[Callable[..., Any]] = [render_chunk]
