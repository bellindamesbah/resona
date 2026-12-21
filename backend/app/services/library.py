"""Project-scoped paper library: ingest, identity, FTS5 search, PDF bytes."""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import engine
from app.models import FileArtifact, Paper, Passage, ResearchProject
from app.services.blob_store import read_bytes, sha256_bytes, store_bytes
from app.services.paper_processor import parse_bibtex
from app.services.pdf_parse import parse_pdf

_TITLE_SPACE = re.compile(r"\s+")


def normalize_title(title: str) -> str:
    return _TITLE_SPACE.sub(" ", (title or "").strip().lower())


_STOP = {
    "the", "a", "an", "of", "and", "or", "to", "in", "on", "for", "is", "are",
    "was", "were", "be", "by", "with", "that", "this", "from", "as", "at", "it",
    "its", "whether", "does", "do", "can", "how", "what", "when", "which", "into",
}


def fts_query(raw: str, loose: bool = False) -> str:
    q = (raw or "").strip()
    if not q:
        return ""
    if q.startswith('"') and q.endswith('"') and len(q) >= 2:
        inner = q[1:-1].replace('"', " ")
        return f'"{inner}"'
    tokens = re.findall(r"[A-Za-z0-9_]+", q)
    if not tokens:
        return ""
    if loose:
        kept = [token for token in tokens if len(token) > 2 and token.lower() not in _STOP]
        return " OR ".join(kept or tokens)
    if len(tokens) >= 2 and " " in q:
        return '"' + " ".join(tokens) + '"'
    return " ".join(tokens)


@dataclass
class IngestResult:
    paper: Paper
    artifact: FileArtifact | None
    duplicate: bool
    status: str


async def ensure_schema() -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS passage_fts USING fts5(
                    title,
                    authors,
                    abstract,
                    body,
                    paper_id UNINDEXED,
                    passage_id UNINDEXED,
                    project_id UNINDEXED,
                    page UNINDEXED,
                    tokenize = 'porter'
                )
                """
            )
        )


async def _project_or_404(db: AsyncSession, project_id: int) -> ResearchProject:
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if project is None:
        raise ValueError("project_not_found")
    return project


async def _index_passages(db: AsyncSession, paper: Paper, passages: list[Passage]) -> None:
    await db.execute(
        text("DELETE FROM passage_fts WHERE paper_id = :paper_id"),
        {"paper_id": paper.id},
    )
    authors = ", ".join(paper.authors or [])
    for passage in passages:
        await db.execute(
            text(
                """
                INSERT INTO passage_fts
                    (title, authors, abstract, body, paper_id, passage_id, project_id, page)
                VALUES
                    (:title, :authors, :abstract, :body, :paper_id, :passage_id, :project_id, :page)
                """
            ),
            {
                "title": paper.title or "",
                "authors": authors,
                "abstract": paper.abstract or "",
                "body": passage.text or "",
                "paper_id": paper.id,
                "passage_id": passage.id,
                "project_id": paper.project_id,
                "page": passage.page,
            },
        )


async def _replace_passages(db: AsyncSession, paper: Paper, pages: list) -> list[Passage]:
    await db.execute(delete(Passage).where(Passage.paper_id == paper.id))
    passages: list[Passage] = []
    cursor = 0
    for page in pages:
        text_value = page.text or ""
        passage = Passage(
            project_id=paper.project_id,
            paper_id=paper.id,
            page=page.page,
            kind="body",
            text=text_value,
            char_start=cursor,
            char_end=cursor + len(text_value),
        )
        db.add(passage)
        passages.append(passage)
        cursor += len(text_value) + 2
    await db.flush()
    await _index_passages(db, paper, passages)
    return passages


async def _find_by_sha(db: AsyncSession, project_id: int, digest: str) -> Paper | None:
    artifact = (
        await db.execute(
            select(FileArtifact).where(
                FileArtifact.project_id == project_id,
                FileArtifact.sha256 == digest,
                FileArtifact.status != "duplicate",
            )
        )
    ).scalars().first()
    if artifact and artifact.paper_id:
        return (
            await db.execute(select(Paper).where(Paper.id == artifact.paper_id))
        ).scalar_one_or_none()
    return (
        await db.execute(
            select(Paper).where(Paper.project_id == project_id, Paper.file_sha256 == digest)
        )
    ).scalar_one_or_none()


async def _find_by_title(db: AsyncSession, project_id: int, title: str) -> Paper | None:
    wanted = normalize_title(title)
    if not wanted:
        return None
    papers = (
        await db.execute(select(Paper).where(Paper.project_id == project_id))
    ).scalars().all()
    matches = [paper for paper in papers if normalize_title(paper.title) == wanted]
    if len(matches) == 1:
        return matches[0]
    return None


async def ingest_pdf(
    db: AsyncSession,
    project_id: int,
    filename: str,
    pdf_bytes: bytes,
) -> IngestResult:
    await _project_or_404(db, project_id)
    digest = sha256_bytes(pdf_bytes)
    store_bytes(pdf_bytes)

    existing = await _find_by_sha(db, project_id, digest)
    if existing is not None:
        artifact = FileArtifact(
            project_id=project_id,
            paper_id=existing.id,
            sha256=digest,
            filename=filename,
            byte_size=len(pdf_bytes),
            status="duplicate",
        )
        db.add(artifact)
        await db.commit()
        await db.refresh(existing)
        await db.refresh(artifact)
        return IngestResult(paper=existing, artifact=artifact, duplicate=True, status="duplicate")

    parsed = parse_pdf(pdf_bytes)
    title = parsed.title or filename.rsplit(".", 1)[0]
    paper = await _find_by_title(db, project_id, title)
    created = False
    if paper is None:
        paper = Paper(
            project_id=project_id,
            title=title,
            authors=parsed.authors,
            source="upload",
            ingest_status="parsing",
        )
        db.add(paper)
        await db.flush()
        created = True
    elif paper.has_full_text and paper.file_sha256 and paper.file_sha256 != digest:
        paper = Paper(
            project_id=project_id,
            title=title,
            authors=parsed.authors or paper.authors,
            source="upload",
            ingest_status="parsing",
        )
        db.add(paper)
        await db.flush()
        created = True

    paper.file_sha256 = digest
    paper.parser_version = parsed.parser_version
    paper.page_count = len(parsed.pages)
    if parsed.error:
        paper.ingest_status = "failed"
        paper.ingest_error = parsed.error
        paper.has_full_text = False
        paper.raw_content = paper.raw_content or ""
    elif parsed.needs_ocr:
        paper.ingest_status = "needs_ocr"
        paper.has_full_text = False
        paper.raw_content = ""
    else:
        paper.raw_content = parsed.full_text
        paper.has_full_text = bool(parsed.full_text.strip())
        paper.ingest_status = "indexed" if paper.has_full_text else "needs_ocr"
        paper.ingest_error = None
        if parsed.authors and not paper.authors:
            paper.authors = parsed.authors
        if created or paper.title == filename.rsplit(".", 1)[0]:
            paper.title = title
        await _replace_passages(db, paper, parsed.pages)

    artifact = FileArtifact(
        project_id=project_id,
        paper_id=paper.id,
        sha256=digest,
        filename=filename,
        byte_size=len(pdf_bytes),
        status=paper.ingest_status,
    )
    db.add(artifact)
    await db.commit()
    await db.refresh(paper)
    await db.refresh(artifact)
    return IngestResult(
        paper=paper,
        artifact=artifact,
        duplicate=False,
        status=paper.ingest_status,
    )


async def ingest_bibtex(db: AsyncSession, project_id: int, bibtex_str: str) -> list[Paper]:
    await _project_or_404(db, project_id)
    papers: list[Paper] = []
    for entry in parse_bibtex(bibtex_str):
        title = entry.get("title") or "Untitled"
        existing = await _find_by_title(db, project_id, title)
        if existing is not None:
            if entry.get("authors") and not existing.authors:
                existing.authors = entry["authors"]
            if entry.get("abstract") and not existing.abstract:
                existing.abstract = entry["abstract"]
            papers.append(existing)
            continue
        paper = Paper(
            project_id=project_id,
            title=title,
            authors=entry.get("authors") or [],
            abstract=entry.get("abstract") or "",
            source="bibtex",
            url=entry.get("url") or "",
            pdf_url=entry.get("pdf_url") or "",
            ingest_status="metadata_only",
            has_full_text=False,
        )
        db.add(paper)
        papers.append(paper)
    await db.commit()
    for paper in papers:
        await db.refresh(paper)
    return papers


async def search_project(
    db: AsyncSession, project_id: int, query: str, limit: int = 25, loose: bool = False
) -> list[dict]:
    match = fts_query(query, loose=loose)
    if not match:
        return []
    rows = (
        await db.execute(
            text(
                """
                SELECT
                    passage_fts.paper_id AS paper_id,
                    passage_fts.passage_id AS passage_id,
                    passage_fts.page AS page,
                    snippet(passage_fts, 3, '[', ']', '…', 16) AS excerpt,
                    bm25(passage_fts) AS rank,
                    papers.title AS title,
                    papers.ingest_status AS ingest_status,
                    papers.has_full_text AS has_full_text,
                    papers.file_sha256 AS file_sha256
                FROM passage_fts
                JOIN papers ON papers.id = passage_fts.paper_id
                WHERE passage_fts MATCH :match
                  AND passage_fts.project_id = :project_id
                ORDER BY rank
                LIMIT :limit
                """
            ),
            {"match": match, "project_id": project_id, "limit": limit},
        )
    ).mappings().all()
    hits = []
    for row in rows:
        hits.append(
            {
                "paper_id": row["paper_id"],
                "passage_id": row["passage_id"],
                "page": row["page"],
                "excerpt": row["excerpt"],
                "rank": row["rank"],
                "title": row["title"],
                "ingest_status": row["ingest_status"],
                "has_full_text": bool(row["has_full_text"]),
                "file_sha256": row["file_sha256"],
                "why": f"Matched indexed text on page {row['page']}",
            }
        )
    return hits


async def library_stats(db: AsyncSession, project_id: int) -> dict:
    papers = (
        await db.execute(select(Paper).where(Paper.project_id == project_id))
    ).scalars().all()
    artifacts = (
        await db.execute(select(FileArtifact).where(FileArtifact.project_id == project_id))
    ).scalars().all()
    unique_full_text = {
        paper.file_sha256
        for paper in papers
        if paper.has_full_text and paper.file_sha256
    }
    return {
        "project_id": project_id,
        "works": len(papers),
        "full_text_documents": len(unique_full_text),
        "metadata_only": sum(1 for paper in papers if paper.ingest_status == "metadata_only"),
        "duplicate_files": sum(1 for artifact in artifacts if artifact.status == "duplicate"),
        "failed": sum(1 for paper in papers if paper.ingest_status == "failed"),
        "needs_ocr": sum(1 for paper in papers if paper.ingest_status == "needs_ocr"),
        "artifacts": [
            {
                "id": artifact.id,
                "paper_id": artifact.paper_id,
                "sha256": artifact.sha256,
                "filename": artifact.filename,
                "status": artifact.status,
            }
            for artifact in artifacts
        ],
    }


def pdf_bytes_for_paper(paper: Paper) -> bytes | None:
    if not paper.file_sha256:
        return None
    try:
        return read_bytes(paper.file_sha256)
    except FileNotFoundError:
        return None
