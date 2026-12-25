"""Routes for sounds, music, pictures, how words are spelled, and what an edit owes to whom."""

import re
from datetime import timedelta
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse
from pydantic import Field
from temporalio.client import Client, WorkflowFailureError
from temporalio.exceptions import ActivityError, ApplicationError

from . import db, library, storage
from .brain.understand import embedder
from .compiler import parse_edl
from .config import library_dir
from .deps import Body, Workspace, find
from .media.ffmpeg import MediaError
from .subtitles import subtitles
from .timebase import AUDIO_RATE
from .types import GENERAL_QUEUE, NewAsset, TrackRequest

router = APIRouter()
Kind = Literal["sound", "music", "picture"]


def asset_view(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": r["id"],
        "category": r["category"],
        "moods": r["moods"],
        "intensity": r["intensity"],
        "bpm": r["bpm"],
        "seconds": round(r["document"]["samples"] / AUDIO_RATE, 2),
        "builtIn": r["built_in"],
        "mark": r["mark"],
        "licence": r["licence"],
        "licenceUrl": r["licence_url"],
        "author": r["author"],
        "source": r["source"],
        "attribution": r["attribution"],
        "asset": r["document"],
    }


@router.get("/assets")
def list_assets(ws: Workspace, kind: Kind | None = None, q: str = "") -> list[dict[str, Any]]:
    """The library. A search orders by meaning, so "something breaks" finds a crash."""
    with db.workspace(ws) as conn:
        rows = [r for r in library.rows(conn) if kind in (None, r["kind"])]
    if q.strip() and rows:
        try:
            close = library.closeness(rows, embedder(), q[:200])
        except RuntimeError:  # the search model is not here yet, so only words count
            close = None
        words = set(re.findall(r"\w+", q.lower()))
        about = [set(re.findall(r"\w+", library.describe_row(r).lower())) for r in rows]
        named = [len(words & a) for a in about]
        score = [
            0.3 * n + (float(close[i]) if close is not None else 0) for i, n in enumerate(named)
        ]
        order = sorted(
            (i for i in range(len(rows)) if close is not None or named[i]), key=lambda i: -score[i]
        )
        rows = [rows[i] for i in order[:40]]
    return [asset_view(r) for r in rows]


async def _run(request: Request, name: str, arg: Any, result: Any) -> Any:
    """A short piece of work on a worker, with its reason if it fails."""
    client: Client = request.app.state.temporal
    try:
        return await client.execute_workflow(
            name,
            arg,
            id=f"{name}-{uuid4()}",
            task_queue=GENERAL_QUEUE,
            execution_timeout=timedelta(minutes=5),
            result_type=result,
        )
    except WorkflowFailureError as exc:
        cause: BaseException | None = exc.cause
        if isinstance(cause, ActivityError):
            cause = cause.cause
        known = isinstance(cause, ApplicationError) and cause.non_retryable
        raise HTTPException(422, str(cause.message) if known else "this did not work") from exc  # type: ignore[union-attr]


Text = Annotated[str, Query(max_length=300)]


@router.post("/assets", status_code=201)
async def add_asset(
    request: Request,
    ws: Workspace,
    kind: Kind,
    name: Annotated[str, Query(min_length=1, max_length=200)],
    licence: Annotated[str, Query(min_length=1, max_length=200)],
    category: Annotated[str, Query(max_length=40)] = "",
    author: Text = "",
    source: Text = "",
    attribution: Text = "",
) -> dict[str, Any]:
    """Add a file of your own. The licence says what allows you to use it; it cannot be left out."""
    if not licence.strip():
        raise HTTPException(422, "say what allows you to use this file")
    if kind == "sound" and category not in library.CATEGORIES:
        raise HTTPException(422, f"category must be one of {', '.join(library.CATEGORIES)}")
    data = bytearray()
    async for block in request.stream():
        data += block
        if len(data) > library.MAX_BYTES:
            raise HTTPException(413, f"files can be up to {library.MAX_BYTES // 1024**2} MB")
    if not data:
        raise HTTPException(422, "the file is empty")
    id_ = f"own-{uuid4()}"
    incoming = f"{ws}/incoming/{id_}"
    await run_in_threadpool(storage.upload_bytes, bytes(data), incoming, "application/octet-stream")
    asset = NewAsset(
        workspace_id=ws, id=id_, incoming=incoming, kind=kind, name=name,
        category=category if kind == "sound" else kind, licence=licence.strip(),
        author=author or "You", source=source or "Uploaded", attribution=attribution,
    )  # fmt: skip
    await _run(request, "AssetWorkflow", asset, type(None))
    return await run_in_threadpool(_asset, ws, id_)


def _asset(ws: str, id_: str) -> dict[str, Any]:
    with db.workspace(ws) as conn:
        rows = library.rows(conn, [id_])
    if not rows:
        raise HTTPException(404, "asset not found")
    return asset_view(rows[0])


@router.get("/assets/{asset_id}/media")
def asset_media(asset_id: str, ws: Workspace) -> dict[str, str]:
    """A signed link to the file. Built-in music is fetched first if nobody used it yet."""
    with db.workspace(ws) as conn:
        rows = library.rows(conn, [asset_id])
    if not rows:
        raise HTTPException(404, "asset not found")
    try:
        return {"url": storage.download_url(library.ensure(rows[0]))}
    except MediaError as exc:
        raise HTTPException(502, str(exc)) from exc


@router.get("/fonts/{name}.ttf")
def font(name: str, _: Workspace) -> FileResponse:
    """The caption fonts, so that the preview draws the same letters as the export."""
    fonts = {p.stem: p for p in (library_dir() / "fonts").glob("*.ttf")}
    if name not in fonts:
        raise HTTPException(404, "font not found")
    return FileResponse(fonts[name], media_type="font/ttf")


class Mark(Body):
    mark: Literal["favourite", "banned"] | None


@router.put("/assets/{asset_id}/mark")
def mark_asset(asset_id: str, body: Mark, ws: Workspace) -> dict[str, Any]:
    """Favourites are chosen first, banned ones never. Existing edits do not change."""
    _asset(ws, asset_id)
    with db.workspace(ws) as conn:
        conn.execute("DELETE FROM asset_marks WHERE asset_id = %s", (asset_id,))
        if body.mark:
            conn.execute(
                "INSERT INTO asset_marks (workspace_id, asset_id, mark) VALUES (%s, %s, %s)",
                (ws, asset_id, body.mark),
            )
    return _asset(ws, asset_id)


@router.delete("/assets/{asset_id}", status_code=204)
def delete_asset(asset_id: str, ws: Workspace) -> None:
    with db.workspace(ws) as conn:
        rows = library.rows(conn, [asset_id])
        if not rows:
            raise HTTPException(404, "asset not found")
        if rows[0]["built_in"]:
            raise HTTPException(409, "sounds that come with Offcut can be banned, not deleted")
        used = db.one(
            conn,
            "SELECT p.name FROM edls e JOIN projects p ON p.id = e.project_id "
            "WHERE e.document->'assets' @> %s LIMIT 1",
            db.Jsonb([{"id": asset_id}]),
        )
        if used:
            raise HTTPException(409, f"the project {used['name']!r} uses this file")
        conn.execute("DELETE FROM assets WHERE id = %s", (asset_id,))
    storage.delete(str(rows[0]["object_key"]))


Entry = Annotated[str, Field(min_length=1, max_length=80)]


class Dictionary(Body):
    entries: dict[Entry, Entry] = Field(max_length=500)


@router.get("/dictionary")
def get_dictionary(ws: Workspace) -> dict[str, dict[str, str]]:
    with db.workspace(ws) as conn:
        rows = conn.execute("SELECT heard, written FROM dictionary ORDER BY heard").fetchall()
    return {"entries": {r["heard"]: r["written"] for r in rows}}


@router.put("/dictionary")
def set_dictionary(body: Dictionary, ws: Workspace) -> dict[str, dict[str, str]]:
    """How names and special words are written in new captions."""
    with db.workspace(ws) as conn:
        conn.execute("DELETE FROM dictionary")
        for heard, written in body.entries.items():
            conn.execute(
                "INSERT INTO dictionary (workspace_id, heard, written) VALUES (%s, %s, %s) "
                "ON CONFLICT (workspace_id, heard) DO UPDATE SET written = EXCLUDED.written",
                (ws, heard.strip().lower(), written.strip()),
            )
    return get_dictionary(ws)


@router.get("/edls/{edl_id}/licences")
def licences(edl_id: UUID, ws: Workspace) -> dict[str, Any]:
    """Everything in an edit that somebody else made, and the credits to publish with it."""
    with db.workspace(ws) as conn:
        edl = parse_edl(find(conn, "edls", edl_id)["document"])
        used = {str(o.params["assetId"]) for o in edl.ops if o.enabled and "assetId" in o.params}
        rows = library.rows(conn, used)
    missing = sorted(used - {r["id"] for r in rows})
    names = {a.id: a.name for a in edl.assets}
    return {
        "items": [
            {k: v for k, v in asset_view(r).items() if k not in ("moods", "intensity", "bpm")}
            for r in rows
        ],
        "missing": [names.get(m, m) for m in missing],
        "credits": "\n".join(dict.fromkeys(r["attribution"] for r in rows if r["attribution"])),
    }


@router.get("/edls/{edl_id}/captions.{form}")
def captions_file(
    edl_id: UUID, form: Literal["srt", "vtt", "txt"], ws: Workspace
) -> PlainTextResponse:
    with db.workspace(ws) as conn:
        row = find(conn, "edls", edl_id)
    kinds = {"srt": "application/x-subrip", "vtt": "text/vtt", "txt": "text/plain"}
    return PlainTextResponse(
        subtitles(parse_edl(row["document"]), form),
        media_type=kinds[form],
        headers={"Content-Disposition": f'attachment; filename="captions.{form}"'},
    )


class NewTrack(Body):
    frame: int = Field(ge=0)
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    frames: int = Field(gt=0, le=2400)


@router.post("/sources/{source_id}/track")
async def track(source_id: UUID, body: NewTrack, ws: Workspace, request: Request) -> dict[str, Any]:
    """Follow a point of the picture, for a zoom, arrow or circle."""

    def check() -> None:
        with db.workspace(ws) as conn:
            find(conn, "sources", source_id)

    await run_in_threadpool(check)
    ask = TrackRequest(ws, str(source_id), body.frame, body.x, body.y, body.frames)
    found: dict[str, Any] = await _run(request, "TrackWorkflow", ask, dict[str, Any])
    return found
