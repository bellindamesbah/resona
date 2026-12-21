"""Citation router.

Exposes the indexing surface and grounded citation generation.
"""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Paper, PaperChunk, ResearchProject
from app.schemas import CitationItem, CitationRequest, CitationResponse
from app.services import citations as citations_service
from app.services import indexer
from app.services.embeddings import active_embedding_model, active_embedding_provider

router = APIRouter(prefix="/api/projects", tags=["citations"])


class IndexStatus(BaseModel):
    project_id: int
    total_papers: int
    indexed_papers: int
    total_chunks: int
    embedding_provider: str
    embedding_model: str


class IndexResultItem(BaseModel):
    paper_id: int
    chunks_indexed: int
    skipped_reason: str | None = None


class IndexRunResponse(BaseModel):
    project_id: int
    results: list[IndexResultItem]


@router.get("/{project_id}/index", response_model=IndexStatus)
async def index_status(project_id: int, db: AsyncSession = Depends(get_db)):
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    total_papers = (
        await db.execute(
            select(func.count(Paper.id)).where(Paper.project_id == project_id)
        )
    ).scalar_one()

    indexed_papers = (
        await db.execute(
            select(func.count(func.distinct(PaperChunk.paper_id)))
            .join(Paper, Paper.id == PaperChunk.paper_id)
            .where(Paper.project_id == project_id)
        )
    ).scalar_one()

    total_chunks = (
        await db.execute(
            select(func.count(PaperChunk.id))
            .join(Paper, Paper.id == PaperChunk.paper_id)
            .where(Paper.project_id == project_id)
        )
    ).scalar_one()

    return IndexStatus(
        project_id=project_id,
        total_papers=total_papers,
        indexed_papers=indexed_papers,
        total_chunks=total_chunks,
        embedding_provider=active_embedding_provider(),
        embedding_model=active_embedding_model(),
    )


@router.post("/{project_id}/index", response_model=IndexRunResponse)
async def run_index(
    project_id: int,
    background: BackgroundTasks,
    wait: bool = False,
    db: AsyncSession = Depends(get_db),
):
    """Index every paper in the project.

    By default runs in the background and returns an empty result set so
    the request returns instantly. Pass `?wait=true` to block until done
    (useful for scripts or small projects).
    """
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if not wait:
        background.add_task(indexer.index_project, project_id)
        return IndexRunResponse(project_id=project_id, results=[])

    results = await indexer.index_project(project_id)
    return IndexRunResponse(
        project_id=project_id,
        results=[
            IndexResultItem(
                paper_id=r.paper_id,
                chunks_indexed=r.chunks_indexed,
                skipped_reason=r.skipped_reason,
            )
            for r in results
        ],
    )


@router.post("/{project_id}/citations", response_model=CitationResponse)
async def generate_citations(
    project_id: int,
    body: CitationRequest,
    db: AsyncSession = Depends(get_db),
):
    """Return up to ``top_k`` grounded citations for ``body.claim``.

    Requires the project to have indexed papers. Each item carries the
    cosine similarity, the supporting quote, and a ready-to-paste BibTeX
    entry — never an LLM hallucination.
    """
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    claim = (body.claim or "").strip()
    if not claim:
        raise HTTPException(status_code=400, detail="claim is required")

    top_k = max(1, min(body.top_k or 5, 20))
    min_score = max(0.0, min(body.min_score or 0.0, 1.0))

    hits = await citations_service.generate_for_claim(
        db,
        project_id=project_id,
        claim=claim,
        top_k=top_k,
        min_score=min_score,
    )
    return CitationResponse(
        project_id=project_id,
        claim=claim,
        items=[
            CitationItem(
                paper_id=h.paper_id,
                chunk_id=h.chunk_id,
                title=h.title,
                authors=h.authors,
                source=h.source,
                url=h.url,
                score=h.score,
                quote=h.quote,
                quote_char_start=h.quote_char_start,
                quote_char_end=h.quote_char_end,
                citation_text=h.citation_text,
                bibtex_key=h.bibtex_key,
                bibtex=h.bibtex,
            )
            for h in hits
        ],
    )
