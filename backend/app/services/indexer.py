"""Index papers for retrieval-grounded citation.

For each paper:
  1. Ensure raw_content is populated (fetch + extract from pdf_url if missing).
  2. Chunk the text with character-offset tracking.
  3. Embed chunks via the active provider.
  4. Persist as PaperChunk rows (replacing any existing chunks for that paper).

Falls back to embedding the abstract alone when no PDF text is available
so paywalled papers still contribute (with reduced recall).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import httpx
import numpy as np
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import async_session
from app.models import Paper, PaperChunk
from app.services import embeddings
from app.services.chunker import chunk_text
from app.services.blob_store import read_bytes
from app.services.paper_processor import extract_text_from_pdf

log = logging.getLogger(__name__)

PDF_FETCH_TIMEOUT = 30
MAX_PDF_BYTES = 25 * 1024 * 1024


@dataclass
class IndexResult:
    paper_id: int
    chunks_indexed: int
    skipped_reason: str | None = None


async def _fetch_pdf_text(pdf_url: str) -> str:
    if not pdf_url:
        return ""
    try:
        async with httpx.AsyncClient(timeout=PDF_FETCH_TIMEOUT, follow_redirects=True) as client:
            resp = await client.get(pdf_url)
            if resp.status_code != 200:
                log.info("pdf fetch %s -> %s", pdf_url, resp.status_code)
                return ""
            if len(resp.content) > MAX_PDF_BYTES:
                log.info("pdf too large at %s (%d bytes)", pdf_url, len(resp.content))
                return ""
            return extract_text_from_pdf(resp.content)
    except Exception as exc:  # network errors, malformed PDFs, etc. are non-fatal
        log.warning("pdf fetch failed for %s: %s", pdf_url, exc)
        return ""


async def _ensure_paper_text(paper: Paper, db: AsyncSession) -> str:
    if paper.raw_content and len(paper.raw_content.strip()) > 50:
        return paper.raw_content
    if paper.file_sha256:
        try:
            text = extract_text_from_pdf(read_bytes(paper.file_sha256))
        except FileNotFoundError:
            text = ""
        if text:
            paper.raw_content = text
            await db.commit()
            await db.refresh(paper)
            return text
    text = await _fetch_pdf_text(paper.pdf_url or "")
    if text:
        paper.raw_content = text
        await db.commit()
        await db.refresh(paper)
        return text
    return paper.abstract or ""


def _vectors_to_bytes(vectors: list[list[float]]) -> list[tuple[bytes, int]]:
    out: list[tuple[bytes, int]] = []
    for v in vectors:
        arr = np.asarray(v, dtype=np.float32)
        out.append((arr.tobytes(), int(arr.shape[0])))
    return out


async def index_paper(paper_id: int) -> IndexResult:
    async with async_session() as db:
        paper = (await db.execute(select(Paper).where(Paper.id == paper_id))).scalar_one_or_none()
        if not paper:
            return IndexResult(paper_id=paper_id, chunks_indexed=0, skipped_reason="not_found")

        text = await _ensure_paper_text(paper, db)
        if not text or not text.strip():
            return IndexResult(paper_id=paper_id, chunks_indexed=0, skipped_reason="no_text")

        chunks = chunk_text(text)
        if not chunks:
            return IndexResult(paper_id=paper_id, chunks_indexed=0, skipped_reason="empty_chunks")

        try:
            vectors, model_name = await embeddings.embed_texts([c.text for c in chunks])
        except Exception as exc:
            log.exception("embedding failed for paper %d", paper_id)
            return IndexResult(
                paper_id=paper_id,
                chunks_indexed=0,
                skipped_reason=f"embedding_error: {exc}",
            )

        encoded = _vectors_to_bytes(vectors)

        await db.execute(delete(PaperChunk).where(PaperChunk.paper_id == paper_id))
        for i, (chunk, (blob, dim)) in enumerate(zip(chunks, encoded)):
            db.add(
                PaperChunk(
                    paper_id=paper_id,
                    idx=i,
                    text=chunk.text,
                    char_start=chunk.char_start,
                    char_end=chunk.char_end,
                    embedding=blob,
                    embedding_dim=dim,
                    embedding_model=model_name,
                )
            )
        await db.commit()
        return IndexResult(paper_id=paper_id, chunks_indexed=len(chunks))


async def index_project(project_id: int) -> list[IndexResult]:
    async with async_session() as db:
        rows = (await db.execute(select(Paper.id).where(Paper.project_id == project_id))).all()
    paper_ids = [r[0] for r in rows]
    results: list[IndexResult] = []
    for pid in paper_ids:
        results.append(await index_paper(pid))
    return results


async def index_papers(paper_ids: list[int]) -> list[IndexResult]:
    return [await index_paper(pid) for pid in paper_ids]
