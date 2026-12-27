"""Apply SQL migrations and create the application role and the development workspace.

Usage: python -m offcut.migrate [--seed]
"""

import hashlib
import os
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

import psycopg
from psycopg import sql

from .config import settings

MIGRATIONS = Path(__file__).resolve().parent.parent / "migrations"


def migrate(owner_url: str, app_url: str) -> list[str]:
    app = urlsplit(app_url)
    role, password = app.username or "", unquote(app.password or "")
    if role != "offcut_app" or not password:
        raise SystemExit("OFFCUT_DATABASE_URL must use the role offcut_app with a password")
    applied = []
    with psycopg.connect(owner_url) as conn:
        conn.execute("SELECT pg_advisory_xact_lock(727001)")
        exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (role,)).fetchone()
        verb = "ALTER" if exists else "CREATE"
        conn.execute(
            sql.SQL("{} ROLE {} LOGIN PASSWORD {}").format(
                sql.SQL(verb), sql.Identifier(role), sql.Literal(password)
            )
        )
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        done = {r[0] for r in conn.execute("SELECT name FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name not in done:
                conn.execute(path.read_bytes())
                conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
                applied.append(path.name)
    return applied


def add_workspace(owner_url: str, name: str, token: str) -> str:
    """Create a workspace reachable with `token`, or return the one that already is."""
    digest = hashlib.sha256(token.encode()).hexdigest()
    with psycopg.connect(owner_url) as conn:
        row = conn.execute(
            "SELECT workspace_id FROM api_tokens WHERE token_sha256 = %s", (digest,)
        ).fetchone()
        if row is None:
            row = conn.execute(
                "INSERT INTO workspaces (name) VALUES (%s) RETURNING id", (name,)
            ).fetchone()
            assert row is not None
            conn.execute("INSERT INTO api_tokens VALUES (%s, %s, %s)", (digest, row[0], name))
        return str(row[0])


def main() -> None:
    cfg = settings()
    print("applied:", migrate(cfg.database_owner_url, cfg.database_url) or "nothing new")
    from .library import seed
    from .storage import ensure_bucket

    ensure_bucket()
    seed(cfg.database_owner_url)
    if "--seed" in sys.argv:
        token = os.environ.get("OFFCUT_API_TOKEN", "")
        if len(token) < 16:
            raise SystemExit("set OFFCUT_API_TOKEN (16+ characters) to seed a workspace")
        print("workspace:", add_workspace(cfg.database_owner_url, "Development", token))


if __name__ == "__main__":
    main()
