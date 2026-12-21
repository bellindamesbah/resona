"""Library search, stats, and original PDF bytes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Paper, Passage
from app.schemas import LibraryStats, SearchHit
from app.services import library

router = APIRouter(tags=["library"])


@router.get("/api/projects/{project_id}/search", response_model=list[SearchHit])
async def search_library(
    project_id: int,
    q: str = Query(..., min_length=1),
    loose: bool = Query(False),
    db: AsyncSession = Depends(get_db),
):
    return await library.search_project(db, project_id, q, loose=loose)


@router.get("/api/projects/{project_id}/library", response_model=LibraryStats)
async def get_library_stats(project_id: int, db: AsyncSession = Depends(get_db)):
    return await library.library_stats(db, project_id)


@router.get("/api/papers/{paper_id}/pdf")
async def get_paper_pdf(paper_id: int, db: AsyncSession = Depends(get_db)):
    paper = (
        await db.execute(select(Paper).where(Paper.id == paper_id))
    ).scalar_one_or_none()
    if paper is None:
        raise HTTPException(status_code=404, detail="Paper not found")
    data = library.pdf_bytes_for_paper(paper)
    if not data:
        raise HTTPException(status_code=404, detail="Original PDF is not stored for this paper")
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="paper-{paper_id}.pdf"'},
    )


@router.get("/api/papers/{paper_id}/passages")
async def list_passages(
    paper_id: int,
    page: int | None = None,
    db: AsyncSession = Depends(get_db),
):
    paper = (
        await db.execute(select(Paper).where(Paper.id == paper_id))
    ).scalar_one_or_none()
    if paper is None:
        raise HTTPException(status_code=404, detail="Paper not found")
    query = select(Passage).where(Passage.paper_id == paper_id).order_by(Passage.page)
    if page is not None:
        query = query.where(Passage.page == page)
    rows = (await db.execute(query)).scalars().all()
    return [
        {
            "id": row.id,
            "page": row.page,
            "kind": row.kind,
            "text": row.text,
            "char_start": row.char_start,
            "char_end": row.char_end,
        }
        for row in rows
    ]
