"""Background paper fetch + indexing with live progress.

Papers are streamed in **deduplicated** batches from arXiv → Semantic Scholar
→ Hugging Face → IEEE until the project's ``papers_target`` is met (or the
sources exhaust). A lean JSON snapshot is also written to ``results/`` — not
surfaced in the UI; delete the folder anytime.
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import suppress

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import async_session
from app.models import Paper, ResearchProject
from app.services import analyzer, results_archive
from app.services.paper_fetcher import MAX_USER_QUOTA_HARD, dedupe_seed_from_rows, fetch_papers_exact

log = logging.getLogger(__name__)


async def _persist_papers(db: AsyncSession, project_id: int, papers: list[dict]) -> list[int]:
    saved_ids: list[int] = []
    for p in papers:
        paper = Paper(project_id=project_id, **p)
        db.add(paper)
        await db.flush()
        saved_ids.append(paper.id)
    return saved_ids


async def _set_progress(
    db: AsyncSession,
    project_id: int,
    *,
    status: str | None = None,
    target: int | None = None,
    fetched: int | None = None,
    error: str | None = None,
) -> None:
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        return
    if status is not None:
        project.status = status
    if target is not None:
        project.papers_target = target
    if fetched is not None:
        project.papers_fetched = fetched
    if error is not None:
        project.fetch_error = error
    await db.commit()


async def run_fetch_and_index(project_id: int, max_papers: int) -> None:
    """Top-level background task.

    Owns its own DB session so it survives request lifecycle. Catches its
    own exceptions and records them on the project so the UI can render a
    helpful failure state.
    """
    target = min(MAX_USER_QUOTA_HARD, max(3, int(max_papers)))
    new_ids: list[int] = []

    async with async_session() as db:
        await _set_progress(
            db,
            project_id,
            status="processing",
            target=target,
            fetched=0,
            error=None,
        )
        project = (
            await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
        ).scalar_one_or_none()
        if not project:
            return
        keywords = list(project.keywords or [])
        existing_rows = (
            await db.execute(select(Paper).where(Paper.project_id == project_id))
        ).scalars().all()
        preload = dedupe_seed_from_rows(
            {
                "title": p.title or "",
                "url": p.url or "",
                "pdf_url": p.pdf_url or "",
                "source": p.source or "",
            }
            for p in existing_rows
        )

        async def on_batch(source: str, papers: list[dict]) -> None:
            try:
                fresh_ids = await _persist_papers(db, project_id, papers)
                new_ids.extend(fresh_ids)
                count = (
                    await db.execute(
                        select(func.count(Paper.id)).where(Paper.project_id == project_id)
                    )
                ).scalar_one() or 0
                await _set_progress(db, project_id, fetched=int(count))
                log.info(
                    "project %s fetched %d papers from %s (running total %d/%d)",
                    project_id,
                    len(papers),
                    source,
                    count,
                    target,
                )
            except Exception:
                log.exception("project %s on_batch persist failed", project_id)

        try:
            await fetch_papers_exact(
                keywords, target, on_batch=on_batch, preload_fingerprints=preload
            )
        except Exception as exc:
            log.exception("project %s fetch failed", project_id)
            await _set_progress(db, project_id, status="failed", error=str(exc))
            return

        await _set_progress(db, project_id, status="completed")

    # Per-paper deep analysis (download → chunk → embed → insight →
    # annotations). The analyzer enforces its own concurrency cap so this
    # can't fan out 30 LLM calls at once.
    if new_ids:
        with suppress(Exception):
            await asyncio.shield(analyzer.analyze_papers_background(new_ids))

    # Full session JSON for local inspection only (not shown in the web UI).
    with suppress(Exception):
        async with async_session() as db_snap:
            await results_archive.save_snapshot(db_snap, project_id)