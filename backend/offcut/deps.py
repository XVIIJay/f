"""What all API routes share: who is asking, looking up rows, and starting jobs."""

import hashlib
from typing import Annotated, Any, Literal
from uuid import UUID

import anyio.from_thread
from fastapi import Depends, Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel
from temporalio.client import Client

from . import db
from .types import GENERAL_QUEUE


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


def find(
    conn: db.Conn,
    table: Literal["projects", "sources", "edls", "jobs", "plans", "shorts_candidates"],
    id_: UUID,
) -> Any:
    row = db.one(conn, f"SELECT * FROM {table} WHERE id = %s", id_)
    if row is None:
        raise HTTPException(404, f"{table[:-1].replace('_', ' ')} not found")
    return row


def job_view(j: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(j["id"]),
        "kind": j["kind"],
        "status": j["status"],
        "stages": j["stages"],
        "error": j["error"],
        "notes": j["notes"],
        "sourceId": str(j["source_id"]) if j["source_id"] else None,
        "edlId": str(j["edl_id"]) if j["edl_id"] else None,
        "planId": str(j["plan_id"]) if j["plan_id"] else None,
        "createdAt": j["created_at"].isoformat(),
        "finishedAt": j["finished_at"].isoformat() if j["finished_at"] else None,
    }


def new_job(conn: db.Conn, ws: str, project_id: UUID, kind: str, source_id: UUID) -> dict[str, Any]:
    return db.must(
        conn,
        "INSERT INTO jobs (workspace_id, project_id, kind, source_id) "
        "VALUES (%s, %s, %s, %s) RETURNING *",
        ws,
        project_id,
        kind,
        source_id,
    )


def start_job(request: Request, ws: str, job: dict[str, Any], name: str, args: list[Any]) -> None:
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
