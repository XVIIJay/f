"""Postgres access. Every query runs inside a transaction scoped to one workspace."""

import functools
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from psycopg import Connection
from psycopg.rows import DictRow, dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from .config import settings

Conn = Connection[DictRow]


@functools.lru_cache
def pool() -> ConnectionPool[Conn]:
    return ConnectionPool(
        settings().database_url,
        connection_class=Connection[DictRow],
        kwargs={"row_factory": dict_row},
        min_size=1,
        max_size=20,
        open=True,
    )


@contextmanager
def workspace(workspace_id: str) -> Iterator[Conn]:
    with pool().connection() as conn:
        conn.execute("SELECT set_config('app.workspace_id', %s, true)", (workspace_id,))
        yield conn


def workspace_for_token(token_sha256: str) -> str | None:
    with pool().connection() as conn:
        row = conn.execute("SELECT workspace_for_token(%s) AS id", (token_sha256,)).fetchone()
        return str(row["id"]) if row and row["id"] else None


def one(conn: Conn, query: str, *params: Any) -> dict[str, Any] | None:
    return conn.execute(query, params).fetchone()


def must(conn: Conn, query: str, *params: Any) -> dict[str, Any]:
    row = one(conn, query, *params)
    if row is None:
        raise LookupError("row not found")
    return row


__all__ = ["Conn", "Jsonb", "must", "one", "pool", "workspace", "workspace_for_token"]
