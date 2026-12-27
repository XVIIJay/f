"""The version tree. Callers hold a row lock on the project, so versions never collide."""

from typing import Any, Literal

from . import db
from .edl import EDL


def next_version(conn: db.Conn, project_id: Any) -> int:
    row = db.must(
        conn,
        "SELECT coalesce(max(version), 0) + 1 AS n FROM edls WHERE project_id = %s",
        project_id,
    )
    return int(row["n"])


def save(
    conn: db.Conn,
    workspace_id: str,
    project_id: Any,
    edl: EDL,
    *,
    parent: dict[str, Any] | None,
    label: str,
    author: Literal["ai", "user"],
    branch: str | None = None,
) -> dict[str, Any]:
    """Store a version and open it."""
    saved = db.must(
        conn,
        "INSERT INTO edls (workspace_id, project_id, version, parent_id, document, label, author, "
        "branch) VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING *",
        workspace_id,
        project_id,
        edl.version,
        parent["id"] if parent else None,
        db.Jsonb(edl.dump()),
        label,
        author,
        branch or (parent["branch"] if parent else "Main"),
    )
    set_head(conn, project_id, saved["id"])
    return saved


def set_head(conn: db.Conn, project_id: Any, edl_id: Any) -> None:
    conn.execute("UPDATE projects SET head_edl_id = %s WHERE id = %s", (edl_id, project_id))
