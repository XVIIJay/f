"""HTTP API. OpenAPI document at /openapi.json."""

import asyncio
import hashlib
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

import anyio.from_thread
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from temporalio.client import Client, WorkflowFailureError

from . import db, storage, versions
from .activities import transcriber
from .analysis.silence import refine_words
from .analysis.transcribe import Transcript
from .brain.alternatives import alternatives
from .brain.scope import Target, propose
from .brain.understand import load_footage, new_edl
from .compiler import CompileError, compile_edl, parse_edl
from .config import settings
from .edits import EdlPatch, apply_patch, diff
from .edl import Brief, EditOp
from .media.probe import Probe
from .types import GENERAL_QUEUE, EditRequest, JobRef, PlanRequest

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


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, populate_by_name=True)


def current_workspace(authorization: Annotated[str, Header()] = "") -> str:
    scheme, _, token = authorization.partition(" ")
    found = None
    if scheme.lower() == "bearer" and token:
        found = db.workspace_for_token(hashlib.sha256(token.encode()).hexdigest())
    if found is None:
        raise HTTPException(401, "a valid API token is required")
    return found


Workspace = Annotated[str, Depends(current_workspace)]


def _find(
    conn: db.Conn, table: Literal["projects", "sources", "edls", "jobs", "plans"], id_: UUID
) -> Any:
    row = db.one(conn, f"SELECT * FROM {table} WHERE id = %s", id_)
    if row is None:
        raise HTTPException(404, f"{table[:-1]} not found")
    return row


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
        project = _find(conn, "projects", project_id)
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
        "jobs": [_job_view(j) for j in jobs],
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
        _find(conn, "projects", body.project_id)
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
        row: dict[str, Any] = _find(conn, "sources", source_id)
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
        job = _new_job(conn, ws, row["project_id"], "ingest", source_id)
    _start(request, ws, job, "IngestWorkflow", [JobRef(ws, str(job["id"]), str(source_id))])
    return _job_view(job)


@app.get("/sources/{source_id}/media")
def source_media(source_id: UUID, ws: Workspace) -> dict[str, Any]:
    """Signed, expiring links to derived files."""
    with db.workspace(ws) as conn:
        _find(conn, "sources", source_id)
        rows = conn.execute("SELECT * FROM proxies WHERE source_id = %s", (source_id,)).fetchall()
    return {
        r["kind"]: {"url": storage.download_url(r["object_key"]), "meta": r["meta"]} for r in rows
    }


@app.get("/sources/{source_id}/transcript")
def source_transcript(source_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        source = _find(conn, "sources", source_id)
        row = db.one(
            conn,
            "SELECT result FROM analyses WHERE source_sha256 = %s AND analyser = 'transcript' "
            "ORDER BY (version = %s) DESC, created_at DESC LIMIT 1",
            source["sha256"],
            transcriber().version,
        )
        heard = db.one(
            conn,
            "SELECT result->'speech' AS speech FROM analyses WHERE source_sha256 = %s "
            "AND analyser = 'audio' ORDER BY created_at DESC LIMIT 1",
            source["sha256"],
        )
    if row is None:
        raise HTTPException(404, "there is no transcript yet")
    transcript = Transcript.model_validate(row["result"])
    speech = [(s, e) for s, e in heard["speech"]] if heard else []
    transcript.words = refine_words(transcript.words, speech)
    return transcript.model_dump()


# --- edits and renders ----------------------------------------------------------------------


class NewEdit(Body):
    source_id: UUID
    pacing: Literal["relaxed", "natural", "fast"] = "natural"
    render: bool = False


@app.post("/projects/{project_id}/edits", status_code=202)
def create_edit(project_id: UUID, body: NewEdit, ws: Workspace, request: Request) -> dict[str, Any]:
    """Remove silence. Builds on the open version and keeps every op the user locked."""
    with db.workspace(ws) as conn:
        project = _find(conn, "projects", project_id)
        source = _find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        job = _new_job(conn, ws, project_id, "edit", body.source_id)
    ref = JobRef(ws, str(job["id"]), str(body.source_id))
    head = project["head_edl_id"]
    edit = EditRequest(body.pacing, str(head) if head else None, body.render)
    _start(request, ws, job, "EditWorkflow", [ref, edit, None])
    return _job_view(job)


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


@app.post("/projects/{project_id}/plan", status_code=202)
def create_plan(project_id: UUID, body: NewPlan, ws: Workspace, request: Request) -> dict[str, Any]:
    """Plan an edit. Nothing changes until the plan is run."""
    if body.target.kind == "ranges" and not body.target.ranges:
        raise HTTPException(422, "the selection is empty")
    with db.workspace(ws) as conn:
        _find(conn, "projects", project_id)
        source = _find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        if body.parent_id and _find(conn, "plans", body.parent_id)["project_id"] != project_id:
            raise HTTPException(404, "plan not found")
        job = _new_job(conn, ws, project_id, "plan", body.source_id)
    plan = PlanRequest(
        request=body.request,
        target=body.target.model_dump(by_alias=True),
        count=body.directions,
        studio=body.studio,
        parent_id=str(body.parent_id) if body.parent_id else None,
        parent_direction=body.parent_direction,
        avoid=body.avoid,
        answer=body.answer,
    )
    _start(request, ws, job, "PlanWorkflow", [JobRef(ws, str(job["id"]), str(source["id"])), plan])
    return _job_view(job)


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
                "music": d["music"],
                "effects": d["effects"],
                "assumptions": d["assumptions"],
                **{k: r[k] for k in ("seconds", "cuts", "beats", "kept", "moments")},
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
        _find(conn, "projects", project_id)
        rows = conn.execute(
            "SELECT * FROM plans WHERE project_id = %s ORDER BY created_at DESC LIMIT 50",
            (project_id,),
        ).fetchall()
    return [_plan_view(p) for p in reversed(rows)]


class RunPlan(Body):
    direction: int = Field(default=0, ge=0, le=2)


@app.post("/plans/{plan_id}/run", status_code=201)
def run_plan(plan_id: UUID, body: RunPlan, ws: Workspace) -> dict[str, Any]:
    """Make the planned edit a new version. Uses the open version, even if it is newer."""
    with db.workspace(ws) as conn:
        plan = _find(conn, "plans", plan_id)
        if body.direction >= len(plan["results"]):
            raise HTTPException(404, "the plan has no such direction")
        project = _lock_project(conn, plan["project_id"])
        parent = None
        if project["head_edl_id"]:
            parent = _find(conn, "edls", project["head_edl_id"])
            base = parse_edl(parent["document"])
        else:
            source = _find(conn, "sources", plan["source_id"])
            heard = db.one(
                conn,
                "SELECT result->'output_tracks' AS tracks FROM analyses WHERE source_sha256 = %s "
                "AND analyser = 'audio' ORDER BY created_at DESC LIMIT 1",
                source["sha256"],
            )
            info = Probe.model_validate(source["probe"])
            base = new_edl(source, info, heard["tracks"] if heard else [], 1, None)
        chosen = plan["draft"]["directions"][body.direction]
        ops = [EditOp.model_validate(o) for o in plan["results"][body.direction]["ops"]]
        target = Target.model_validate(plan["target"])
        try:
            after = propose(base, ops, target)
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
        edl = parse_edl(_find(conn, "edls", edl_id)["document"])
        op = next((o for o in edl.ops if o.id == op_id), None)
        if op is None:
            raise HTTPException(404, "op not found")
        source = _find(conn, "sources", UUID(edl.sources[0].id))
        footage = load_footage(conn, source)
    if footage is None:
        return []
    return [a.model_dump(mode="json", by_alias=True) for a in alternatives(edl, op, footage)]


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
        row = _find(conn, "edls", edl_id)
        renders = conn.execute(
            "SELECT * FROM renders WHERE edl_id = %s ORDER BY created_at DESC", (edl_id,)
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
                "url": storage.download_url(r["object_key"]) if r["object_key"] else None,
                "downloadUrl": storage.download_url(
                    r["object_key"], f"{name}-v{row['version']}.mp4"
                )
                if r["object_key"]
                else None,
            }
            for r in renders
        ],
    }


def _lock_project(conn: db.Conn, project_id: UUID) -> dict[str, Any]:
    row = db.one(conn, "SELECT * FROM projects WHERE id = %s FOR UPDATE", project_id)
    if row is None:
        raise HTTPException(404, "project not found")
    return row


@app.patch("/edls/{edl_id}/ops", status_code=201)
def change_ops(edl_id: UUID, body: EdlPatch, ws: Workspace) -> dict[str, Any]:
    """Apply a user's changes as a new version. The given version must be the open one."""
    with db.workspace(ws) as conn:
        parent = _find(conn, "edls", edl_id)
        project = _lock_project(conn, parent["project_id"])
        if project["head_edl_id"] != edl_id:
            raise HTTPException(409, "this project was changed somewhere else; reload to continue")
        try:
            edl = apply_patch(
                parse_edl(parent["document"]), body, versions.next_version(conn, project["id"])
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
        parent = _find(conn, "edls", edl_id)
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
        row = _find(conn, "edls", body.edl_id)
        if row["project_id"] != project_id:
            raise HTTPException(404, "edl not found")
        versions.set_head(conn, project_id, body.edl_id)
    return {"headEdlId": body.edl_id}


@app.get("/edls/{edl_id}/compare/{other_id}")
def compare(edl_id: UUID, other_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        a, b = (_find(conn, "edls", i) for i in (edl_id, other_id))
    if a["project_id"] != b["project_id"]:
        raise HTTPException(409, "these versions belong to different projects")
    return diff(parse_edl(a["document"]), parse_edl(b["document"]))


@app.post("/edls/{edl_id}/render", status_code=202)
def render_edl(edl_id: UUID, ws: Workspace, request: Request) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        row = _find(conn, "edls", edl_id)
        try:
            plan = compile_edl(parse_edl(row["document"]))
        except CompileError as exc:
            raise HTTPException(422, {"issues": exc.as_dicts()}) from exc
        job = _new_job(conn, ws, row["project_id"], "render", UUID(plan.source_id))
        conn.execute("UPDATE jobs SET edl_id = %s WHERE id = %s", (edl_id, job["id"]))
    ref = JobRef(ws, str(job["id"]), plan.source_id)
    _start(request, ws, job, "EditWorkflow", [ref, None, str(edl_id)])
    return _job_view(job)


# --- jobs -----------------------------------------------------------------------------------


def _job_view(j: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(j["id"]),
        "kind": j["kind"],
        "status": j["status"],
        "stages": j["stages"],
        "error": j["error"],
        "sourceId": str(j["source_id"]) if j["source_id"] else None,
        "edlId": str(j["edl_id"]) if j["edl_id"] else None,
        "planId": str(j["plan_id"]) if j["plan_id"] else None,
        "createdAt": j["created_at"].isoformat(),
        "finishedAt": j["finished_at"].isoformat() if j["finished_at"] else None,
    }


def _new_job(
    conn: db.Conn, ws: str, project_id: UUID, kind: str, source_id: UUID
) -> dict[str, Any]:
    return db.must(
        conn,
        "INSERT INTO jobs (workspace_id, project_id, kind, source_id) "
        "VALUES (%s, %s, %s, %s) RETURNING *",
        ws,
        project_id,
        kind,
        source_id,
    )


def _start(request: Request, ws: str, job: dict[str, Any], name: str, args: list[Any]) -> None:
    client: Client = request.app.state.temporal

    async def start() -> None:
        await client.start_workflow(
            name, args=args, id=f"{job['kind']}-{job['id']}", task_queue=GENERAL_QUEUE
        )

    try:
        anyio.from_thread.run(start)
    except Exception as exc:
        message = "the job could not be started; try again"
        with db.workspace(ws) as conn:
            conn.execute(
                "UPDATE jobs SET status = 'failed', error = %s, finished_at = now() WHERE id = %s",
                (message, job["id"]),
            )
            if job["kind"] == "ingest":
                conn.execute(
                    "UPDATE sources SET status = 'failed', error = %s WHERE id = %s",
                    (message, job["source_id"]),
                )
        raise HTTPException(503, message) from exc


@app.get("/jobs/{job_id}")
def get_job(job_id: UUID, ws: Workspace) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        return _job_view(_find(conn, "jobs", job_id))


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
