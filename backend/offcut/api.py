"""HTTP API. OpenAPI document at /openapi.json."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import PurePath
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import Field
from temporalio.client import Client, WorkflowFailureError

from . import api_library, db, library, storage, versions
from .activities import transcriber
from .analysis.audio import HOP_SECONDS, AudioAnalysis
from .analysis.silence import refine_words
from .analysis.transcribe import Transcript
from .brain.alternatives import alternatives
from .brain.forms import Mode
from .brain.outcome import apply
from .brain.scope import Target
from .brain.understand import load_footage, new_edl
from .compiler import CompileError, compile_edl, parse_edl
from .config import settings
from .deps import Body, Workspace, find, job_view, new_job, start_job
from .edits import EdlPatch, apply_patch, diff
from .edl import EDL, Aspect, Asset, Brief, Framing
from .interchange.timeline import Fidelity, fidelity
from .media.mix import speech_level
from .media.probe import Probe
from .media.render import Codec
from .types import (
    GENERAL_QUEUE,
    EditRequest,
    JobRef,
    PlanRequest,
    ReframeRequest,
    RenderRequest,
    ShortRequest,
)

PART_SIZE = 16 * 1024**2
MAX_PARTS = 10_000


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    cfg = settings()
    app.state.temporal = await Client.connect(
        cfg.temporal_address, namespace=cfg.temporal_namespace
    )
    yield
    db.pool().close()


app = FastAPI(title="Offcut API", version="0.1.0", lifespan=lifespan)
app.include_router(api_library.router)


# --- projects -------------------------------------------------------------------------------


class NewProject(Body):
    name: str = Field(min_length=1, max_length=200)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/projects", status_code=201)
def create_project(body: NewProject, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        row = db.must(
            conn,
            "INSERT INTO projects (workspace_id, name) VALUES (%s, %s) "
            "RETURNING id, name, created_at",
            ws,
            body.name,
        )
    return {"id": row["id"], "name": row["name"], "createdAt": row["created_at"]}


@app.get("/projects")
def list_projects(ws: Workspace) -> list[dict[str, Any]]:
    with db.workspace(ws) as conn:
        rows = conn.execute("SELECT * FROM projects ORDER BY created_at DESC LIMIT 100").fetchall()
    return [{"id": r["id"], "name": r["name"], "createdAt": r["created_at"]} for r in rows]


@app.get("/projects/{project_id}")
def get_project(project_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        project = find(conn, "projects", project_id)
        sources = conn.execute(
            "SELECT * FROM sources WHERE project_id = %s ORDER BY created_at", (project_id,)
        ).fetchall()
        jobs = conn.execute(
            "SELECT * FROM jobs WHERE project_id = %s ORDER BY created_at DESC LIMIT 50",
            (project_id,),
        ).fetchall()
        history = conn.execute(
            "SELECT e.id, e.version, e.parent_id, e.label, e.author, e.branch, e.created_at, "
            "EXISTS (SELECT 1 FROM renders r WHERE r.edl_id = e.id AND r.status = 'succeeded') "
            "AS rendered FROM edls e WHERE project_id = %s ORDER BY version",
            (project_id,),
        ).fetchall()
    return {
        "id": project["id"],
        "name": project["name"],
        "sources": [_source_view(s) for s in sources],
        "jobs": [job_view(j) for j in jobs],
        "headEdlId": project["head_edl_id"],
        "edls": [
            {
                "id": e["id"],
                "version": e["version"],
                "parentId": e["parent_id"],
                "label": e["label"],
                "author": e["author"],
                "branch": e["branch"],
                "rendered": e["rendered"],
                "createdAt": e["created_at"],
            }
            for e in history
        ],
    }


# --- upload ---------------------------------------------------------------------------------


class NewUpload(Body):
    project_id: UUID
    filename: str = Field(min_length=1, max_length=500)
    size_bytes: int = Field(gt=0)


class PartNumbers(Body):
    numbers: list[Annotated[int, Field(ge=1, le=MAX_PARTS)]] = Field(min_length=1, max_length=100)


Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class CompleteUpload(Body):
    # SHA-256 of every part as read from the user's disk, in order.
    part_sha256: list[Sha256] = Field(min_length=1, max_length=MAX_PARTS)


def _source_view(s: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": s["id"],
        "filename": s["filename"],
        "sizeBytes": s["size_bytes"],
        "partSize": s["part_size"],
        "status": s["status"],
        "error": s["error"],
        "probe": s["probe"],
    }


@app.post("/sources/upload-session", status_code=201)
def create_upload(body: NewUpload, ws: Workspace) -> dict[str, Any]:
    if body.size_bytes > settings().max_upload_bytes:
        raise HTTPException(413, f"files can be up to {settings().max_upload_bytes} bytes")
    part_size = PART_SIZE
    while part_size * MAX_PARTS < body.size_bytes:
        part_size *= 2
    source_id = uuid4()
    key = f"{ws}/sources/{source_id}"
    with db.workspace(ws) as conn:
        find(conn, "projects", body.project_id)
        row = db.must(
            conn,
            "INSERT INTO sources (id, workspace_id, project_id, filename, size_bytes, part_size, "
            "object_key, upload_id) VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING *",
            source_id,
            ws,
            body.project_id,
            body.filename,
            body.size_bytes,
            part_size,
            key,
            storage.create_multipart(key),
        )
    return _source_view(row)


def _uploading(ws: str, source_id: UUID) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        row: dict[str, Any] = find(conn, "sources", source_id)
    if row["status"] != "uploading" or not row["upload_id"]:
        raise HTTPException(409, "this upload is already complete")
    return row


@app.get("/sources/{source_id}/parts")
def uploaded_parts(source_id: UUID, ws: Workspace) -> dict[str, Any]:
    """Which parts storage already has. Used to resume."""
    row = _uploading(ws, source_id)
    parts = storage.list_parts(row["object_key"], row["upload_id"])
    return {
        "partSize": row["part_size"],
        "parts": [{"number": p["number"], "size": p["size"]} for p in parts],
    }


@app.post("/sources/{source_id}/part-urls")
def part_urls(source_id: UUID, body: PartNumbers, ws: Workspace) -> dict[str, str]:
    row = _uploading(ws, source_id)
    return {str(n): storage.part_url(row["object_key"], row["upload_id"], n) for n in body.numbers}


@app.post("/sources/{source_id}/complete", status_code=202)
def complete_upload(
    source_id: UUID, body: CompleteUpload, ws: Workspace, request: Request
) -> dict[str, Any]:
    row = _uploading(ws, source_id)
    count = -(-row["size_bytes"] // row["part_size"])
    parts = storage.list_parts(row["object_key"], row["upload_id"])
    missing = sorted(set(range(1, count + 1)) - {p["number"] for p in parts})
    if missing:
        raise HTTPException(409, {"message": "parts are missing", "missing": missing[:100]})
    if len(body.part_sha256) != count or sum(p["size"] for p in parts) != row["size_bytes"]:
        raise HTTPException(409, "the uploaded parts do not match the file")
    storage.complete_multipart(row["object_key"], row["upload_id"], parts)
    with db.workspace(ws) as conn:
        changed = db.one(
            conn,
            "UPDATE sources SET status = 'processing', part_sha256 = %s, upload_id = NULL "
            "WHERE id = %s AND status = 'uploading' RETURNING id",
            db.Jsonb(body.part_sha256),
            source_id,
        )
        if changed is None:
            raise HTTPException(409, "this upload is already complete")
        job = new_job(conn, ws, row["project_id"], "ingest", source_id)
    start_job(request, ws, job, "IngestWorkflow", [JobRef(ws, str(job["id"]), str(source_id))])
    return job_view(job)


@app.get("/sources/{source_id}/media")
def source_media(source_id: UUID, ws: Workspace) -> dict[str, Any]:
    """Signed, expiring links to derived files."""
    with db.workspace(ws) as conn:
        find(conn, "sources", source_id)
        rows = conn.execute("SELECT * FROM proxies WHERE source_id = %s", (source_id,)).fetchall()
    return {
        r["kind"]: {"url": storage.download_url(r["object_key"]), "meta": r["meta"]} for r in rows
    }


@app.get("/sources/{source_id}/transcript")
def source_transcript(source_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        source = find(conn, "sources", source_id)
        row = db.one(
            conn,
            "SELECT result FROM analyses WHERE source_sha256 = %s AND analyser = 'transcript' "
            "ORDER BY (version = %s) DESC, created_at DESC LIMIT 1",
            source["sha256"],
            transcriber().version,
        )
        heard = db.one(
            conn,
            "SELECT result FROM analyses WHERE source_sha256 = %s "
            "AND analyser = 'audio' ORDER BY created_at DESC LIMIT 1",
            source["sha256"],
        )
    if row is None:
        raise HTTPException(404, "there is no transcript yet")
    transcript = Transcript.model_validate(row["result"])
    sound = AudioAnalysis.model_validate(heard["result"]) if heard else None
    speech = sound.speech if sound else []
    transcript.words = refine_words(transcript.words, speech)
    level = speech_level(sound.envelope_db if sound else [], speech, HOP_SECONDS)
    # The preview needs these to make music quieter under speech exactly as the finished video.
    return {**transcript.model_dump(), "speech": speech, "speechLevel": level}


# --- edits and renders ----------------------------------------------------------------------


class NewEdit(Body):
    source_id: UUID
    pacing: Literal["relaxed", "natural", "fast"] = "natural"
    render: bool = False


@app.post("/projects/{project_id}/edits", status_code=202)
def create_edit(project_id: UUID, body: NewEdit, ws: Workspace, request: Request) -> dict[str, Any]:
    """Remove silence. Builds on the open version and keeps every op the user locked."""
    with db.workspace(ws) as conn:
        project = find(conn, "projects", project_id)
        source = find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        job = new_job(conn, ws, project_id, "edit", body.source_id)
    ref = JobRef(ws, str(job["id"]), str(body.source_id))
    head = project["head_edl_id"]
    edit = EditRequest(body.pacing, str(head) if head else None, body.render)
    start_job(request, ws, job, "EditWorkflow", [ref, edit, None, None])
    return job_view(job)


class NewPlan(Body):
    source_id: UUID
    request: str = Field(min_length=1, max_length=2000)
    target: Target = Target()
    directions: Literal[1, 3] = 1
    studio: bool = False
    parent_id: UUID | None = None  # change this plan
    parent_direction: int = Field(default=0, ge=0, le=2)
    avoid: bool = False  # give a different plan for the same request
    answer: str = Field(default="", max_length=500)
    mode: Mode = "all"  # which kinds of edit may change


@app.post("/projects/{project_id}/plan", status_code=202)
def create_plan(project_id: UUID, body: NewPlan, ws: Workspace, request: Request) -> dict[str, Any]:
    """Plan an edit. Nothing changes until the plan is run."""
    if body.target.kind == "ranges" and not body.target.ranges:
        raise HTTPException(422, "the selection is empty")
    with db.workspace(ws) as conn:
        find(conn, "projects", project_id)
        source = find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        if body.parent_id and find(conn, "plans", body.parent_id)["project_id"] != project_id:
            raise HTTPException(404, "plan not found")
        job = new_job(conn, ws, project_id, "plan", body.source_id)
    plan = PlanRequest(
        request=body.request,
        target=body.target.model_dump(by_alias=True),
        count=body.directions,
        studio=body.studio,
        parent_id=str(body.parent_id) if body.parent_id else None,
        parent_direction=body.parent_direction,
        avoid=body.avoid,
        answer=body.answer,
        mode=body.mode,
    )
    ref = JobRef(ws, str(job["id"]), str(source["id"]))
    start_job(request, ws, job, "PlanWorkflow", [ref, plan])
    return job_view(job)


def _plan_view(p: dict[str, Any]) -> dict[str, Any]:
    draft = p["draft"]
    return {
        "id": p["id"],
        "parentId": p["parent_id"],
        "request": p["request"],
        "answer": p["answer"],
        "target": p["target"],
        "studio": p["studio"],
        "planner": p["planner"],
        "note": p["note"],
        "audience": draft["audience"],
        "platform": draft["platform"],
        "tone": draft["tone"],
        "question": draft["question"],
        "notPossible": draft["notPossible"],
        "directions": [
            {
                "name": d["name"],
                "summary": d["summary"],
                "pace": d["pace"],
                "targetSeconds": d["targetSeconds"],
                "assumptions": d["assumptions"],
                **{k: r[k] for k in ("seconds", "cuts", "beats", "kept", "moments")},
                # Plans from before there was anything but cutting have none of these.
                "kinds": r.get("kinds", ["cut"]),
                "counts": r.get("counts", {}),
                "yours": r.get("yours", {}),
                "aspect": r.get("aspect"),
                "notes": r.get("notes", []),
                "planners": r.get("planners", {}),
                "tracks": [a["name"] for a in r.get("assets", []) if a["kind"] == "music"],
            }
            for d, r in zip(draft["directions"], p["results"], strict=True)
        ],
        "usage": p["usage"],
        "appliedEdlId": p["applied_edl_id"],
        "appliedDirection": p["applied_direction"],
        "createdAt": p["created_at"],
    }


@app.get("/projects/{project_id}/plans")
def list_plans(project_id: UUID, ws: Workspace) -> list[dict[str, Any]]:
    """The conversation about this project, oldest first."""
    with db.workspace(ws) as conn:
        find(conn, "projects", project_id)
        rows = conn.execute(
            "SELECT * FROM plans WHERE project_id = %s ORDER BY created_at DESC LIMIT 50",
            (project_id,),
        ).fetchall()
    return [_plan_view(p) for p in reversed(rows)]


class RunPlan(Body):
    direction: int = Field(default=0, ge=0, le=2)
    kinds: list[Mode] | None = None  # leave out what is not wanted; None means everything


@app.post("/plans/{plan_id}/run", status_code=201)
def run_plan(plan_id: UUID, body: RunPlan, ws: Workspace) -> dict[str, Any]:
    """Make the planned edit a new version. Uses the open version, even if it is newer."""
    with db.workspace(ws) as conn:
        plan = find(conn, "plans", plan_id)
        if body.direction >= len(plan["results"]):
            raise HTTPException(404, "the plan has no such direction")
        project = _lock_project(conn, plan["project_id"])
        parent = None
        if project["head_edl_id"]:
            parent = find(conn, "edls", project["head_edl_id"])
            base = parse_edl(parent["document"])
        else:
            source = find(conn, "sources", plan["source_id"])
            heard = db.one(
                conn,
                "SELECT result->'output_tracks' AS tracks FROM analyses WHERE source_sha256 = %s "
                "AND analyser = 'audio' ORDER BY created_at DESC LIMIT 1",
                source["sha256"],
            )
            info = Probe.model_validate(source["probe"])
            base = new_edl(source, info, heard["tracks"] if heard else [], 1, None)
        chosen = plan["draft"]["directions"][body.direction]
        result = {"target": plan["target"], "kinds": ["cut"], "assets": []}
        result |= plan["results"][body.direction]
        target = Target.model_validate(result["target"])
        try:
            after = apply(base, result, body.kinds)
        except CompileError as exc:
            raise HTTPException(422, {"message": str(exc), "issues": exc.as_dicts()}) from exc
        changes: dict[str, Any] = {
            "version": versions.next_version(conn, project["id"]),
            "parent_version": base.version if parent else None,
        }
        if target.kind == "all":
            changes["brief"] = Brief(
                request=plan["request"],
                pacing=chosen["pace"],
                target_seconds=chosen["targetSeconds"],
                audience=plan["draft"]["audience"],
                platform=plan["draft"]["platform"],
                tone=plan["draft"]["tone"],
                plan_id=str(plan_id),
            )
        short = plan["request"] if len(plan["request"]) <= 80 else plan["request"][:77] + "..."
        saved = versions.save(
            conn,
            ws,
            project["id"],
            after.model_copy(update=changes),
            parent=parent,
            label=short,
            author="ai",
        )
        conn.execute(
            "UPDATE plans SET applied_edl_id = %s, applied_direction = %s WHERE id = %s",
            (saved["id"], body.direction, plan_id),
        )
    return {"id": saved["id"], "projectId": project["id"], "edl": saved["document"]}


@app.get("/edls/{edl_id}/ops/{op_id}/alternatives")
def get_alternatives(edl_id: UUID, op_id: str, ws: Workspace) -> list[dict[str, Any]]:
    """Other ways to make one cut, each as a ready patch for PATCH /edls/{id}/ops."""
    with db.workspace(ws) as conn:
        edl = parse_edl(find(conn, "edls", edl_id)["document"])
        shelf = library.rows(conn)
        op = next((o for o in edl.ops if o.id == op_id), None)
        if op is None:
            raise HTTPException(404, "op not found")
        source = find(conn, "sources", UUID(edl.sources[0].id))
        footage = load_footage(conn, source)
    if footage is None:
        return []
    return [a.model_dump(mode="json", by_alias=True) for a in alternatives(edl, op, footage, shelf)]


MAX_NOTE = 5 * 1024**2


@app.post("/speech")
async def speech(request: Request, ws: Workspace) -> dict[str, str]:
    """Turn a spoken request into text with the local speech model. The sound is not kept."""
    sound = bytearray()
    async for block in request.stream():
        sound += block
        if len(sound) > MAX_NOTE:
            raise HTTPException(413, "the recording is too long")
    if not sound:
        raise HTTPException(422, "the recording is empty")
    key = f"{ws}/notes/{uuid4()}"
    await run_in_threadpool(storage.upload_bytes, bytes(sound), key, "application/octet-stream")
    client: Client = request.app.state.temporal
    try:
        text = await client.execute_workflow(
            "NoteWorkflow",
            key,
            id=f"note-{uuid4()}",
            task_queue=GENERAL_QUEUE,
            execution_timeout=timedelta(minutes=3),
            result_type=str,
        )
    except WorkflowFailureError as exc:
        await run_in_threadpool(storage.delete, key)
        raise HTTPException(422, "the recording could not be understood; try again") from exc
    return {"text": text}


@app.get("/edls/{edl_id}")
def get_edl(edl_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        row = find(conn, "edls", edl_id)
        renders = conn.execute(
            "SELECT * FROM renders WHERE edl_id = %s ORDER BY created_at DESC", (edl_id,)
        ).fetchall()
        exports = conn.execute(
            "SELECT * FROM exports WHERE edl_id = %s ORDER BY created_at DESC", (edl_id,)
        ).fetchall()
        name = db.must(conn, "SELECT name FROM projects WHERE id = %s", row["project_id"])["name"]
    return {
        "id": row["id"],
        "projectId": row["project_id"],
        "edl": row["document"],
        "renders": [
            {
                "id": r["id"],
                "status": r["status"],
                "createdAt": r["created_at"],
                "report": r["report"],
                "aspect": r["aspect"],
                "codec": r["codec"],
                "url": storage.download_url(r["object_key"]) if r["object_key"] else None,
                "downloadUrl": storage.download_url(
                    r["object_key"], _file_name(name, row["version"], r)
                )
                if r["object_key"]
                else None,
            }
            for r in renders
        ],
        "exports": [
            {
                "id": x["id"],
                "status": x["status"],
                "createdAt": x["created_at"],
                "media": x["media"],
                "report": x["report"],
                "downloadUrl": storage.download_url(
                    x["object_key"], f"{name}-v{row['version']}-project.zip"
                )
                if x["object_key"]
                else None,
            }
            for x in exports
        ],
    }


def _file_name(name: str, version: int, render: dict[str, Any]) -> str:
    shape = "" if render["aspect"] == "source" else f"-{render['aspect'].replace(':', 'x')}"
    codec = "" if render["codec"] == "h264" else f"-{render['codec']}"
    return f"{name}-v{version}{shape}{codec}{PurePath(render['object_key']).suffix}"


def _lock_project(conn: db.Conn, project_id: UUID) -> dict[str, Any]:
    row = db.one(conn, "SELECT * FROM projects WHERE id = %s FOR UPDATE", project_id)
    if row is None:
        raise HTTPException(404, "project not found")
    return row


def _assets(conn: db.Conn, edl: EDL, patch: EdlPatch) -> list[Asset]:
    """Descriptions of newly used library files. They come from the database, not the client."""
    known = {a.id for a in edl.assets}
    used = {c.op.params.get("assetId") for c in patch.ops if c.op}
    fresh = [i for i in used if isinstance(i, str) and i not in known]
    return [Asset.model_validate(r["document"]) for r in library.rows(conn, fresh)]


@app.patch("/edls/{edl_id}/ops", status_code=201)
def change_ops(edl_id: UUID, body: EdlPatch, ws: Workspace) -> dict[str, Any]:
    """Apply a user's changes as a new version. The given version must be the open one."""
    with db.workspace(ws) as conn:
        parent = find(conn, "edls", edl_id)
        project = _lock_project(conn, parent["project_id"])
        if project["head_edl_id"] != edl_id:
            raise HTTPException(409, "this project was changed somewhere else; reload to continue")
        try:
            edl = apply_patch(
                parse_edl(parent["document"]),
                body,
                versions.next_version(conn, project["id"]),
                _assets(conn, parse_edl(parent["document"]), body),
            )
        except CompileError as exc:
            raise HTTPException(422, {"message": str(exc), "issues": exc.as_dicts()}) from exc
        saved = versions.save(
            conn, ws, project["id"], edl, parent=parent, label=body.label, author="user"
        )
    return {"id": saved["id"], "projectId": project["id"], "edl": saved["document"]}


class NewBranch(Body):
    name: str = Field(min_length=1, max_length=60)


@app.post("/edls/{edl_id}/branch", status_code=201)
def create_branch(edl_id: UUID, body: NewBranch, ws: Workspace) -> dict[str, Any]:
    """Copy any version to the start of a named branch and open it."""
    with db.workspace(ws) as conn:
        parent = find(conn, "edls", edl_id)
        project = _lock_project(conn, parent["project_id"])
        if db.one(
            conn,
            "SELECT 1 AS x FROM edls WHERE project_id = %s AND branch = %s LIMIT 1",
            project["id"],
            body.name,
        ):
            raise HTTPException(409, f"there is already a branch called {body.name}")
        base = parse_edl(parent["document"])
        edl = base.model_copy(
            update={
                "version": versions.next_version(conn, project["id"]),
                "parent_version": base.version,
            }
        )
        saved = versions.save(
            conn,
            ws,
            project["id"],
            edl,
            parent=parent,
            label=f"Started from version {base.version}",
            author="user",
            branch=body.name,
        )
    return {"id": saved["id"], "projectId": project["id"], "edl": saved["document"]}


class NewHead(Body):
    edl_id: UUID


@app.post("/projects/{project_id}/head")
def open_version(project_id: UUID, body: NewHead, ws: Workspace) -> dict[str, Any]:
    """Open an existing version: undo, redo and restore. Nothing is deleted."""
    with db.workspace(ws) as conn:
        _lock_project(conn, project_id)
        row = find(conn, "edls", body.edl_id)
        if row["project_id"] != project_id:
            raise HTTPException(404, "edl not found")
        versions.set_head(conn, project_id, body.edl_id)
    return {"headEdlId": body.edl_id}


@app.get("/edls/{edl_id}/compare/{other_id}")
def compare(edl_id: UUID, other_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        a, b = (find(conn, "edls", i) for i in (edl_id, other_id))
    if a["project_id"] != b["project_id"]:
        raise HTTPException(409, "these versions belong to different projects")
    return diff(parse_edl(a["document"]), parse_edl(b["document"]))


class NewFraming(Body):
    source_id: UUID
    aspect: Aspect
    layout: Framing | None = None  # None chooses one for each shot


@app.post("/projects/{project_id}/reframe", status_code=202)
def reframe(project_id: UUID, body: NewFraming, ws: Workspace, request: Request) -> dict[str, Any]:
    """Frame every shot for another picture shape, as a new version of the open edit."""
    if body.aspect == "source":
        raise HTTPException(422, "change the shape back with PATCH /edls/{id}/ops")
    with db.workspace(ws) as conn:
        find(conn, "projects", project_id)
        source = find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        job = new_job(conn, ws, project_id, "reframe", body.source_id)
    ref = JobRef(ws, str(job["id"]), str(body.source_id))
    start_job(request, ws, job, "ReframeWorkflow", [ref, ReframeRequest(body.aspect, body.layout)])
    return job_view(job)


class FindShorts(Body):
    source_id: UUID
    longest: Literal[60, 90, 180] = 60  # seconds


@app.post("/projects/{project_id}/shorts", status_code=202)
def find_shorts(
    project_id: UUID, body: FindShorts, ws: Workspace, request: Request
) -> dict[str, Any]:
    """Look for parts that could stand alone. Changes no edit."""
    with db.workspace(ws) as conn:
        find(conn, "projects", project_id)
        source = find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        job = new_job(conn, ws, project_id, "shorts", body.source_id)
    ref = JobRef(ws, str(job["id"]), str(body.source_id))
    start_job(request, ws, job, "ShortsWorkflow", [ref, float(body.longest), None])
    return job_view(job)


@app.get("/projects/{project_id}/shorts")
def list_shorts(project_id: UUID, ws: Workspace) -> list[dict[str, Any]]:
    """The parts found last, best first. Scores are estimates, not predictions of views."""
    with db.workspace(ws) as conn:
        find(conn, "projects", project_id)
        rows = conn.execute(
            "SELECT id, document FROM shorts_candidates WHERE batch = (SELECT batch FROM "
            "shorts_candidates WHERE project_id = %s ORDER BY created_at DESC LIMIT 1) "
            "ORDER BY rank",
            (project_id,),
        ).fetchall()
    return [{"id": r["id"], **r["document"]} for r in rows]


class OpenShort(Body):
    variant: int = Field(default=0, ge=0, le=2)
    aspect: Aspect = "9:16"


@app.post("/shorts/{candidate_id}/open", status_code=202)
def open_short(
    candidate_id: UUID, body: OpenShort, ws: Workspace, request: Request
) -> dict[str, Any]:
    """Make an edit of one part, on a branch of its own. The long video stays as it is."""
    with db.workspace(ws) as conn:
        row = find(conn, "shorts_candidates", candidate_id)
        if body.variant >= len(row["document"]["variants"]):
            raise HTTPException(404, "this part has no such variant")
        job = new_job(conn, ws, row["project_id"], "shorts", row["source_id"])
    ref = JobRef(ws, str(job["id"]), str(row["source_id"]))
    one = ShortRequest(str(candidate_id), body.variant, body.aspect)
    start_job(request, ws, job, "ShortsWorkflow", [ref, 0.0, one])
    return job_view(job)


class NewRender(Body):
    codec: Codec = "h264"
    # Shapes to make from this one edit. None makes the shape the edit has.
    aspects: list[Aspect] | None = Field(default=None, min_length=1, max_length=5)


@app.post("/edls/{edl_id}/render", status_code=202)
def render_edl(
    edl_id: UUID, ws: Workspace, request: Request, body: NewRender | None = None
) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        row = find(conn, "edls", edl_id)
        try:
            plan = compile_edl(parse_edl(row["document"]))
        except CompileError as exc:
            raise HTTPException(422, {"issues": exc.as_dicts()}) from exc
        job = new_job(conn, ws, row["project_id"], "render", UUID(plan.source_id))
        conn.execute("UPDATE jobs SET edl_id = %s WHERE id = %s", (edl_id, job["id"]))
    ref = JobRef(ws, str(job["id"]), plan.source_id)
    body = body or NewRender()
    output = RenderRequest(body.codec, list(body.aspects) if body.aspects else None)
    start_job(request, ws, job, "EditWorkflow", [ref, None, str(edl_id), output])
    return job_view(job)


@app.get("/edls/{edl_id}/fidelity")
def show_fidelity(edl_id: UUID, ws: Workspace) -> list[Fidelity]:
    """What other editors can hold of this edit, before anything is exported."""
    with db.workspace(ws) as conn:
        row = find(conn, "edls", edl_id)
    try:
        return fidelity(compile_edl(parse_edl(row["document"])))
    except CompileError as exc:
        raise HTTPException(422, {"issues": exc.as_dicts()}) from exc


class NewExport(Body):
    media: bool = True  # put the recording into the file


@app.post("/edls/{edl_id}/export", status_code=202)
def export_edl(
    edl_id: UUID, ws: Workspace, request: Request, body: NewExport | None = None
) -> dict[str, Any]:
    """Projects for Premiere Pro, DaVinci Resolve and OTIO, with their files, as one ZIP."""
    body = body or NewExport()
    with db.workspace(ws) as conn:
        row = find(conn, "edls", edl_id)
        try:
            plan = compile_edl(parse_edl(row["document"]))
        except CompileError as exc:
            raise HTTPException(422, {"issues": exc.as_dicts()}) from exc
        job = new_job(conn, ws, row["project_id"], "export", UUID(plan.source_id))
        conn.execute("UPDATE jobs SET edl_id = %s WHERE id = %s", (edl_id, job["id"]))
        conn.execute(
            "INSERT INTO exports (workspace_id, edl_id, job_id, media) VALUES (%s, %s, %s, %s)",
            (ws, edl_id, job["id"], body.media),
        )
    ref = JobRef(ws, str(job["id"]), plan.source_id)
    start_job(request, ws, job, "ExportWorkflow", [ref, str(edl_id), body.media])
    return job_view(job)


# --- jobs -----------------------------------------------------------------------------------


@app.get("/jobs/{job_id}")
def get_job(job_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        return job_view(find(conn, "jobs", job_id))


@app.get("/jobs/{job_id}/events")
async def job_events(job_id: UUID, ws: Workspace, request: Request) -> StreamingResponse:
    """Server-sent events: the whole job state each time it changes, until it ends."""
    first = await run_in_threadpool(get_job, job_id, ws)

    async def stream() -> AsyncIterator[str]:
        state, sent, quiet = first, None, 0
        while not await request.is_disconnected():
            if state != sent:
                yield f"data: {json.dumps(state)}\n\n"
                sent, quiet = state, 0
                if state["status"] != "running":
                    return
            elif (quiet := quiet + 1) % 20 == 0:
                yield ": still here\n\n"
            await asyncio.sleep(0.75)
            state = await run_in_threadpool(get_job, job_id, ws)

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )
