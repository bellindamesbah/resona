"""Deep-read pipeline endpoints.

Distinct from ``papers.py`` which only does CRUD. This module exposes:

  POST /api/papers/{id}/analyze       — re-run the full pipeline
  GET  /api/papers/{id}/deep          — bundle for the deep-read page
  POST /api/papers/import             — import + analyze from a URL
  GET  /api/papers/{id}/raw           — raw extracted text (for debugging)
"""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Annotation, Insight, Paper, PaperChunk
from app.schemas import (
    AnalyzeResponse,
    DeepReadAnnotation,
    DeepReadChunk,
    DeepReadResponse,
    PaperImportRequest,
    PaperResponse,
)
from app.services import analyzer

router = APIRouter(tags=["analysis"])

CHUNK_PREVIEW_LIMIT = 6
CHUNK_PREVIEW_CHARS = 600


@router.post("/api/papers/{paper_id}/analyze", response_model=AnalyzeResponse)
async def analyze_paper_endpoint(
    paper_id: int,
    force: bool = False,
    db: AsyncSession = Depends(get_db),
):
    """Run the full pipeline synchronously and return the report."""
    paper = (
        await db.execute(select(Paper).where(Paper.id == paper_id))
    ).scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    return AnalyzeResponse(**await analyzer.analyze_paper(paper_id, force=force))


@router.get("/api/papers/{paper_id}/deep", response_model=DeepReadResponse)
async def deep_read(
    paper_id: int,
    chunks: str = "preview",
    db: AsyncSession = Depends(get_db),
):
    """Bundle for the deep-read workspace.

    ``chunks=preview`` (default) — first 6 chunks, truncated to 600 chars each.
        Cheap; suitable for the Results table preview.
    ``chunks=all``               — every chunk, full text. Used by the
        NotebookLM-style reader so the user can scroll the whole paper and
        we can highlight annotations inline against the source.
    """
    paper = (
        await db.execute(select(Paper).where(Paper.id == paper_id))
    ).scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")

    insight = (
        await db.execute(select(Insight).where(Insight.paper_id == paper_id))
    ).scalar_one_or_none()

    annotations = (
        await db.execute(
            select(Annotation)
            .where(Annotation.paper_id == paper_id)
            .order_by(Annotation.created_at.desc())
        )
    ).scalars().all()

    chunk_count = int(
        (
            await db.execute(
                select(func.count(PaperChunk.id)).where(PaperChunk.paper_id == paper_id)
            )
        ).scalar_one()
        or 0
    )

    want_all = (chunks or "").lower() == "all"
    chunks_query = (
        select(PaperChunk)
        .where(PaperChunk.paper_id == paper_id)
        .order_by(PaperChunk.idx)
    )
    if not want_all:
        chunks_query = chunks_query.limit(CHUNK_PREVIEW_LIMIT)

    chunk_rows = (await db.execute(chunks_query)).scalars().all()

    chunks_preview = [
        DeepReadChunk(
            idx=c.idx,
            text=(c.text or "") if want_all else (c.text or "")[:CHUNK_PREVIEW_CHARS],
            char_start=c.char_start or 0,
            char_end=c.char_end or 0,
        )
        for c in chunk_rows
    ]

    return DeepReadResponse(
        paper=PaperResponse.model_validate(paper),
        insight=insight,
        annotations=[
            DeepReadAnnotation(
                id=a.id,
                tag=a.tag or "",
                text=a.text or "",
                comment=a.comment or "",
                highlight_color=a.highlight_color or "yellow",
                auto_generated=bool(a.auto_generated),
                start_offset=a.start_offset or 0,
                end_offset=a.end_offset or 0,
            )
            for a in annotations
        ],
        chunk_count=chunk_count,
        chunks_preview=chunks_preview,
        raw_content_chars=len((paper.raw_content or "")),
        has_pdf=bool(paper.file_sha256 or paper.pdf_url),
    )


@router.post("/api/papers/import", response_model=PaperResponse)
async def import_paper(
    body: PaperImportRequest,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """Import a paper from arXiv ID/URL or generic URL and queue analysis.

    Returns immediately with the freshly-created Paper row in
    ``analysis_status="pending"``. The deep-read pipeline runs in the
    background; clients should poll ``GET /api/papers/{id}/deep`` (or
    ``GET /api/papers/{id}``) for completion.
    """
    url = (body.url or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="`url` is required")
    try:
        paper = await analyzer.import_from_url(body.project_id, url)
    except StopIteration:
        raise HTTPException(
            status_code=404, detail="No matching arXiv paper found for that URL/ID"
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Import failed: {exc}")

    background.add_task(analyzer.analyze_paper_background, paper.id)
    # Re-read from db so we serialize the freshly-defaulted columns.
    return paper


@router.get("/api/papers/{paper_id}/raw")
async def raw_text(paper_id: int, db: AsyncSession = Depends(get_db)):
    paper = (
        await db.execute(select(Paper).where(Paper.id == paper_id))
    ).scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    return {"paper_id": paper_id, "chars": len(paper.raw_content or ""), "text": paper.raw_content or ""}
