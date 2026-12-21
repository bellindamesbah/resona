"""System-level controls: graceful shutdown + state introspection.

Exposes a tiny surface so the frontend can stop the local backend
("close Resona") and optionally wipe the SQLite database in one click.

The shutdown sends ``SIGTERM`` to the current process *after* the
response is on the wire, so the client always sees a 202 before the
connection drops.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import signal
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import async_session, engine, get_db
from app.models import (
    Annotation,
    Base,
    ChatMessage,
    Insight,
    Paper,
    PaperChunk,
    ResearchProject,
)

router = APIRouter(prefix="/api/system", tags=["system"])

log = logging.getLogger(__name__)

# Tiny grace window so FastAPI can flush the response before we tear the
# process down. Tuned for local dev — half a second is plenty.
SHUTDOWN_GRACE_SECONDS = 0.5


class ShutdownRequest(BaseModel):
    """Body for ``POST /api/system/shutdown``.

    ``purge`` true wipes every database table *and* deletes the SQLite
    file (if local). Otherwise data is preserved so the next launch
    restores the workspace.
    """

    purge: bool = False
    confirm: bool = False


class SystemInfoResponse(BaseModel):
    database_url: str
    database_path: str | None
    database_size_bytes: int | None
    project_count: int
    paper_count: int
    annotation_count: int
    chunk_count: int
    insight_count: int
    message_count: int


def _sqlite_path() -> Path | None:
    """Return the local SQLite file path, if the URL points at one."""
    url = settings.database_url
    match = re.match(r"sqlite(?:\+\w+)?:///(?P<path>.+)", url)
    if not match:
        return None
    raw = match.group("path")
    if raw.startswith("/"):
        return Path(raw)
    return Path.cwd() / raw


@router.get("/info", response_model=SystemInfoResponse)
async def get_system_info(db: AsyncSession = Depends(get_db)):
    path = _sqlite_path()
    size: int | None = None
    if path and path.exists():
        try:
            size = path.stat().st_size
        except OSError:
            size = None

    counts = {}
    for label, model in (
        ("project_count", ResearchProject),
        ("paper_count", Paper),
        ("annotation_count", Annotation),
        ("chunk_count", PaperChunk),
        ("insight_count", Insight),
        ("message_count", ChatMessage),
    ):
        counts[label] = int(
            (await db.execute(select(func.count(model.id)))).scalar_one() or 0
        )

    return SystemInfoResponse(
        database_url=settings.database_url,
        database_path=str(path) if path else None,
        database_size_bytes=size,
        **counts,
    )


async def _purge_database() -> None:
    """Drop every table managed by ``Base`` and remove the SQLite file."""
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
    except Exception:
        log.exception("table drop failed during purge")

    try:
        await engine.dispose()
    except Exception:
        log.exception("engine dispose failed during purge")

    path = _sqlite_path()
    if path and path.exists():
        try:
            path.unlink()
            log.info("Removed sqlite file at %s", path)
        except OSError as exc:
            log.warning("Could not delete sqlite file %s: %s", path, exc)
    # Best-effort: clear ``-shm`` / ``-wal`` siblings if WAL mode was on.
    if path:
        for suffix in ("-shm", "-wal", "-journal"):
            companion = path.with_name(path.name + suffix)
            if companion.exists():
                try:
                    companion.unlink()
                except OSError:
                    pass


async def _delayed_shutdown(purge: bool) -> None:
    """Wait briefly so the HTTP response flushes, then signal the process."""
    await asyncio.sleep(SHUTDOWN_GRACE_SECONDS)
    if purge:
        try:
            await _purge_database()
        except Exception:
            log.exception("purge failed; shutting down anyway")
    log.warning("Resona backend shutdown requested via API (purge=%s)", purge)
    try:
        os.kill(os.getpid(), signal.SIGTERM)
    except Exception:
        # SIGTERM may be unavailable on some Windows configurations;
        # fall back to a direct exit so the user-visible behaviour is
        # the same.
        log.exception("SIGTERM failed; falling back to os._exit")
        os._exit(0)


@router.post("/shutdown")
async def shutdown(body: ShutdownRequest):
    """Gracefully terminate the backend.

    Returns 202 *immediately*; the actual ``SIGTERM`` is fired half a
    second later so the JSON body always reaches the client. The client
    should treat any subsequent fetch error as expected (the server is
    going away).
    """
    if not body.confirm:
        raise HTTPException(
            status_code=400,
            detail="Set `confirm=true` to acknowledge the shutdown.",
        )

    # Reset counts before purge so the response reflects what *will* be
    # destroyed, not what is left.
    snapshot = {"purge": body.purge}
    if body.purge:
        async with async_session() as db:
            for label, model in (
                ("projects", ResearchProject),
                ("papers", Paper),
                ("annotations", Annotation),
                ("chunks", PaperChunk),
                ("insights", Insight),
                ("messages", ChatMessage),
            ):
                snapshot[label] = int(
                    (await db.execute(select(func.count(model.id)))).scalar_one() or 0
                )

    asyncio.create_task(_delayed_shutdown(body.purge))
    return {
        "status": "shutting_down",
        "purge": body.purge,
        "grace_seconds": SHUTDOWN_GRACE_SECONDS,
        "snapshot": snapshot,
    }
