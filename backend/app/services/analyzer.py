"""End-to-end deep analysis for a single paper.

Pipeline:
  1. Ensure ``raw_content`` (download PDF if missing).
  2. Chunk + embed (best-effort: skip silently when AI routing is off).
  3. Generate insight (skip on AI failure).
  4. Generate grounded annotations (skip on AI failure).
  5. Stamp ``analysis_status`` + ``analyzed_at`` so the UI knows whether
     the deep-read page is ready.

Designed to be called from the research runner (background) or from
explicit user-triggered routes. Exceptions are caught per-stage so a
single failure (e.g. paywalled PDF) doesn't block the rest.
"""

from __future__ import annotations

import asyncio
import datetime
import logging
import re
from contextlib import suppress
from typing import Iterable

import arxiv
import httpx

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import async_session
from app.errors import AiRoutingDisabledError
from app.models import Annotation, Insight, Paper, PaperChunk
from app.services import annotator, indexer
from app.services.paper_processor import extract_text_from_pdf
from app.services.summarizer import generate_paper_insight

log = logging.getLogger(__name__)

# Bound concurrency so background analysis can't accidentally fan out
# 30 LLM requests at once. The user can still trigger a single analyze
# manually; this only limits *background* work.
_BG_SEMAPHORE = asyncio.Semaphore(2)

PDF_FETCH_TIMEOUT = 30
MAX_PDF_BYTES = 25 * 1024 * 1024

ARXIV_ID_RE = re.compile(
    r"(?:arxiv\.org/(?:abs|pdf|html)/)?"  # optional URL prefix
    r"([0-9]{4}\.[0-9]{4,5})(?:v\d+)?",  # 1234.56789 (with optional vN)
    re.IGNORECASE,
)


def _to_pdf_url(url: str) -> str:
    """Best-effort coercion to a PDF URL.

    Handles ``arxiv.org/abs/2103.xxxx`` → ``arxiv.org/pdf/2103.xxxx.pdf``
    and leaves other URLs alone.
    """
    if not url:
        return ""
    if url.endswith(".pdf"):
        return url
    if "arxiv.org/abs/" in url:
        return url.replace("/abs/", "/pdf/").rstrip("/") + ".pdf"
    return url


async def _fetch_pdf_text(url: str) -> str:
    if not url:
        return ""
    try:
        async with httpx.AsyncClient(timeout=PDF_FETCH_TIMEOUT, follow_redirects=True) as client:
            resp = await client.get(url)
        if resp.status_code != 200:
            return ""
        if len(resp.content) > MAX_PDF_BYTES:
            return ""
        return extract_text_from_pdf(resp.content)
    except Exception as exc:
        log.warning("pdf fetch failed for %s: %s", url, exc)
        return ""


async def _ensure_text(db: AsyncSession, paper: Paper) -> str:
    if paper.raw_content and len(paper.raw_content.strip()) > 50:
        return paper.raw_content
    pdf_url = _to_pdf_url(paper.pdf_url or paper.url or "")
    text = await _fetch_pdf_text(pdf_url)
    if text:
        paper.raw_content = text
        await db.commit()
        await db.refresh(paper)
        return text
    return paper.abstract or ""


async def _set_status(db: AsyncSession, paper: Paper, status: str, *, error: str | None = None) -> None:
    paper.analysis_status = status
    paper.analysis_error = error
    if status in {"ready", "partial", "failed"}:
        paper.analyzed_at = datetime.datetime.utcnow()
    await db.commit()
    await db.refresh(paper)


async def analyze_paper(
    paper_id: int,
    *,
    force: bool = False,
    skip_index: bool = False,
) -> dict:
    """Run the full pipeline for one paper.

    Returns a small report dict — useful for logs and for the HTTP
    response when called synchronously.
    """
    report: dict = {
        "paper_id": paper_id,
        "status": "pending",
        "indexed_chunks": 0,
        "insight": False,
        "annotations": 0,
        "warnings": [],
        "error": None,
    }

    async with async_session() as db:
        paper = (
            await db.execute(select(Paper).where(Paper.id == paper_id))
        ).scalar_one_or_none()
        if not paper:
            report["error"] = "Paper not found"
            report["status"] = "failed"
            return report

        if paper.analysis_status == "ready" and not force:
            report["status"] = "ready"
            report["indexed_chunks"] = await _count_chunks(db, paper.id)
            report["insight"] = await _has_insight(db, paper.id)
            report["annotations"] = await _count_annotations(db, paper.id)
            return report

        await _set_status(db, paper, "analyzing", error=None)

        text = await _ensure_text(db, paper)
        if not text or not text.strip():
            await _set_status(
                db,
                paper,
                "failed",
                error="No source text could be extracted (paywalled or no PDF).",
            )
            report["status"] = "failed"
            report["error"] = "no_text"
            return report

    # Stage 2 — index. Done outside the session above because index_paper
    # opens its own session.
    indexed = 0
    if not skip_index:
        try:
            res = await indexer.index_paper(paper_id)
            indexed = res.chunks_indexed
            if res.skipped_reason:
                report["warnings"].append(f"index: {res.skipped_reason}")
        except AiRoutingDisabledError:
            report["warnings"].append("index: AI routing disabled (no embeddings)")
        except Exception as exc:
            log.exception("indexing failed for paper %d", paper_id)
            report["warnings"].append(f"index: {exc}")
    report["indexed_chunks"] = indexed

    # Stages 3 + 4 — insight + annotations (each guarded).
    async with async_session() as db:
        paper = (
            await db.execute(select(Paper).where(Paper.id == paper_id))
        ).scalar_one()

        try:
            await generate_paper_insight(paper, db)
            report["insight"] = True
        except AiRoutingDisabledError:
            report["warnings"].append("insight: AI routing disabled")
        except Exception as exc:
            log.exception("insight generation failed for paper %d", paper_id)
            report["warnings"].append(f"insight: {exc}")

        try:
            ann = await annotator.auto_annotate(
                db,
                paper,
                max_annotations=8,
                replace_existing=True,
            )
            report["annotations"] = sum(1 for a in ann if a.auto_generated)
        except AiRoutingDisabledError:
            report["warnings"].append("annotations: AI routing disabled")
        except Exception as exc:
            log.exception("annotation generation failed for paper %d", paper_id)
            report["warnings"].append(f"annotations: {exc}")

        # Decide final status.
        had_text = True  # we got past the early no-text exit
        had_ai = report["insight"] or report["annotations"] > 0 or indexed > 0
        if had_ai:
            final = "ready"
        elif had_text:
            final = "partial"
        else:
            final = "failed"

        error_msg = "; ".join(report["warnings"]) if report["warnings"] else None
        await _set_status(db, paper, final, error=error_msg)
        report["status"] = final

    return report


async def _count_chunks(db: AsyncSession, paper_id: int) -> int:
    from sqlalchemy import func

    return int(
        (
            await db.execute(
                select(func.count(PaperChunk.id)).where(PaperChunk.paper_id == paper_id)
            )
        ).scalar_one()
        or 0
    )


async def _count_annotations(db: AsyncSession, paper_id: int) -> int:
    from sqlalchemy import func

    return int(
        (
            await db.execute(
                select(func.count(Annotation.id)).where(Annotation.paper_id == paper_id)
            )
        ).scalar_one()
        or 0
    )


async def _has_insight(db: AsyncSession, paper_id: int) -> bool:
    return (
        await db.execute(select(Insight.id).where(Insight.paper_id == paper_id))
    ).scalar_one_or_none() is not None


async def analyze_paper_background(paper_id: int) -> None:
    """Wrapper that respects the global background semaphore.

    Catches *every* exception so a single failure can't take down the
    background task or leave the project in a stuck state.
    """
    async with _BG_SEMAPHORE:
        try:
            report = await analyze_paper(paper_id)
            log.info("deep-analysis %s: %s", paper_id, report["status"])
        except Exception:
            log.exception("deep-analysis crash for paper %d", paper_id)


async def analyze_papers_background(paper_ids: Iterable[int]) -> None:
    """Fan-out helper used by the research runner."""
    tasks = [asyncio.create_task(analyze_paper_background(pid)) for pid in paper_ids]
    if tasks:
        with suppress(Exception):
            await asyncio.gather(*tasks, return_exceptions=True)


# ---------------------------------------------------------------------------
# Import from URL / arXiv ID
# ---------------------------------------------------------------------------


def _extract_arxiv_id(url_or_id: str) -> str | None:
    if not url_or_id:
        return None
    match = ARXIV_ID_RE.search(url_or_id)
    return match.group(1) if match else None


async def _import_arxiv(project_id: int, arxiv_id: str) -> Paper:
    def _query() -> "arxiv.Result":
        client = arxiv.Client()
        return next(client.results(arxiv.Search(id_list=[arxiv_id])))

    result = await asyncio.to_thread(_query)
    paper_dict = {
        "title": result.title,
        "authors": [a.name for a in result.authors],
        "abstract": result.summary or "",
        "source": "arxiv",
        "url": result.entry_id,
        "pdf_url": result.pdf_url or "",
        "category": result.primary_category or "",
    }
    async with async_session() as db:
        paper = Paper(project_id=project_id, **paper_dict)
        db.add(paper)
        await db.commit()
        await db.refresh(paper)
        return paper


async def _import_generic_url(project_id: int, url: str) -> Paper:
    title = url.rsplit("/", 1)[-1] or url
    async with async_session() as db:
        paper = Paper(
            project_id=project_id,
            title=title,
            source="upload",
            url=url,
            pdf_url=url if url.lower().endswith(".pdf") else "",
            abstract="",
        )
        db.add(paper)
        await db.commit()
        await db.refresh(paper)
        return paper


async def import_from_url(project_id: int, url: str) -> Paper:
    """Detect arXiv vs generic PDF/URL and persist a starter row.

    The deep-read pipeline still has to run separately (caller schedules
    ``analyze_paper`` so the import endpoint can return fast).
    """
    arxiv_id = _extract_arxiv_id(url)
    if arxiv_id:
        return await _import_arxiv(project_id, arxiv_id)
    return await _import_generic_url(project_id, url.strip())
