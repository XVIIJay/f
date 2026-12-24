"""HTTP API. OpenAPI document at /openapi.json."""

import asyncio
import hashlib
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

import anyio.from_thread
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from temporalio.client import Client

from . import db, storage
from .activities import transcriber
from .compiler import CompileError, compile_edl, parse_edl
from .config import settings
from .types import GENERAL_QUEUE, EditRequest, JobRef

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


def _find(conn: db.Conn, table: Literal["projects", "sources", "edls", "jobs"], id_: UUID) -> Any:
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
        edls = conn.execute(
            "SELECT id, version, created_at, document->'brief' AS brief FROM edls "
            "WHERE project_id = %s ORDER BY version DESC",
            (project_id,),
        ).fetchall()
    return {
        "id": project["id"],
        "name": project["name"],
        "sources": [_source_view(s) for s in sources],
        "jobs": [_job_view(j) for j in jobs],
        "edls": [
            {
                "id": e["id"],
                "version": e["version"],
                "createdAt": e["created_at"],
                "brief": e["brief"],
            }
            for e in edls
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
    if row is None:
        raise HTTPException(404, "there is no transcript yet")
    result: dict[str, Any] = row["result"]
    return result


# --- edits and renders ----------------------------------------------------------------------


class NewEdit(Body):
    source_id: UUID
    pacing: Literal["relaxed", "natural", "fast"] = "natural"


@app.post("/projects/{project_id}/edits", status_code=202)
def create_edit(project_id: UUID, body: NewEdit, ws: Workspace, request: Request) -> dict[str, Any]:
    """Remove silence from a source and render the result."""
    with db.workspace(ws) as conn:
        source = _find(conn, "sources", body.source_id)
        if source["project_id"] != project_id:
            raise HTTPException(404, "source not found")
        if source["status"] != "ready":
            raise HTTPException(409, f"the source is not ready (status: {source['status']})")
        job = _new_job(conn, ws, project_id, "edit", body.source_id)
    ref = JobRef(ws, str(job["id"]), str(body.source_id))
    _start(request, ws, job, "EditWorkflow", [ref, EditRequest(body.pacing), None])
    return _job_view(job)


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
