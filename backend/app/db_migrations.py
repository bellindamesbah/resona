"""Lightweight, idempotent column migrations.

Resona ships without Alembic to keep first-run setup trivial. When we
add a column to an existing model we still need to ALTER existing
SQLite/Postgres tables that ``Base.metadata.create_all`` will skip.

Each migration is a ``(table, column, ddl_type, default_sql)`` tuple
applied lazily on startup. The function is safe to call repeatedly.
"""

from __future__ import annotations

import logging

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

log = logging.getLogger(__name__)


# Columns that need to be present even on databases created before they
# were declared on the model.
_ADDITIVE_MIGRATIONS: list[tuple[str, str, str, str]] = [
    ("research_projects", "papers_target", "INTEGER", "0"),
    ("research_projects", "papers_fetched", "INTEGER", "0"),
    ("research_projects", "fetch_error", "TEXT", "NULL"),
    # SQLite uses INTEGER for booleans; "0" → False.
    ("annotations", "auto_generated", "INTEGER", "0"),
    # Per-paper deep-read pipeline state.
    ("papers", "analysis_status", "VARCHAR(16)", "'pending'"),
    ("papers", "analysis_error", "TEXT", "NULL"),
    ("papers", "analyzed_at", "DATETIME", "NULL"),
    ("papers", "file_sha256", "VARCHAR(64)", "''"),
    ("papers", "ingest_status", "VARCHAR(32)", "'queued'"),
    ("papers", "ingest_error", "TEXT", "NULL"),
    ("papers", "page_count", "INTEGER", "0"),
    ("papers", "has_full_text", "INTEGER", "0"),
    ("papers", "parser_version", "VARCHAR(64)", "''"),
]


async def _existing_columns(conn, table: str) -> set[str]:
    dialect = conn.dialect.name
    if dialect == "sqlite":
        rows = (await conn.execute(text(f"PRAGMA table_info({table})"))).all()
        return {row[1] for row in rows}
    if dialect == "postgresql":
        rows = (
            await conn.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = :t"
                ),
                {"t": table},
            )
        ).all()
        return {row[0] for row in rows}
    # Fallback: trust the ORM for unknown dialects.
    return set()


async def apply(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        for table, column, ddl_type, default_sql in _ADDITIVE_MIGRATIONS:
            try:
                cols = await _existing_columns(conn, table)
            except Exception as exc:
                # The table likely doesn't exist yet; ``create_all`` will
                # bring it up to spec.
                log.debug("migration introspect skipped for %s: %s", table, exc)
                continue
            if not cols:
                continue
            if column in cols:
                continue
            ddl = (
                f"ALTER TABLE {table} ADD COLUMN {column} {ddl_type} DEFAULT {default_sql}"
            )
            try:
                await conn.execute(text(ddl))
                log.info("Applied additive migration: %s", ddl)
            except Exception as exc:
                log.warning("Could not apply migration %s: %s", ddl, exc)
