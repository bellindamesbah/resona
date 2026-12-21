"""Generate verified citations for a free-form claim or paragraph.

Pipeline:
  1. Embed the claim with the active embedding provider.
  2. Cosine-search the project's `PaperChunk` rows (decoded from raw float32).
  3. For the top-K chunks, return the matching passage as the supporting
     quote and assemble a minimal BibTeX entry from the parent `Paper`.

We deliberately keep this LLM-free: every citation comes straight from a
chunk that exists in the project, so users can always click through and
verify. The Chat agent layer can later call `complete_chat` to phrase
each citation in prose, but the chunk is always the source of truth.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass

import numpy as np
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Paper, PaperChunk
from app.services.embeddings import embed_texts

log = logging.getLogger(__name__)


@dataclass
class CitationHit:
    paper_id: int
    chunk_id: int
    title: str
    authors: list[str]
    source: str
    url: str
    score: float
    quote: str
    quote_char_start: int
    quote_char_end: int
    citation_text: str
    bibtex_key: str
    bibtex: str


def _decode_vector(blob: bytes | None, dim: int) -> np.ndarray | None:
    if not blob or not dim:
        return None
    arr = np.frombuffer(blob, dtype=np.float32)
    if arr.size != dim:
        return None
    return arr


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    na = float(np.linalg.norm(a))
    nb = float(np.linalg.norm(b))
    if na == 0 or nb == 0:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def _bibtex_key(paper: Paper) -> str:
    first_author = ""
    if isinstance(paper.authors, list) and paper.authors:
        first_author = str(paper.authors[0])
    surname = first_author.split()[-1] if first_author else "anon"
    surname = re.sub(r"[^A-Za-z]", "", surname).lower() or "anon"

    title_word = ""
    if paper.title:
        for word in re.split(r"\W+", str(paper.title)):
            if len(word) >= 4:
                title_word = word.lower()
                break
    year = paper.created_at.year if paper.created_at else "nd"
    return f"{surname}{year}{title_word}"


def _bibtex_entry(paper: Paper, key: str) -> str:
    authors = " and ".join(paper.authors or []) if isinstance(paper.authors, list) else ""
    title = (paper.title or "").replace("\n", " ").strip()
    year = paper.created_at.year if paper.created_at else ""
    fields = [
        f"  title  = {{{title}}}",
        f"  author = {{{authors}}}",
        f"  year   = {{{year}}}",
    ]
    if paper.url:
        fields.append(f"  url    = {{{paper.url}}}")
    if paper.source:
        fields.append(f"  note   = {{{paper.source}}}")
    body = ",\n".join(fields)
    kind = "@misc" if (paper.source or "").lower() in {"arxiv", "upload", "ieee"} else "@article"
    return f"{kind}{{{key},\n{body}\n}}"


def _citation_text(paper: Paper, key: str) -> str:
    authors = paper.authors or []
    if isinstance(authors, list) and authors:
        if len(authors) == 1:
            who = str(authors[0])
        elif len(authors) == 2:
            who = f"{authors[0]} & {authors[1]}"
        else:
            who = f"{authors[0]} et al."
    else:
        who = "Anonymous"
    year = paper.created_at.year if paper.created_at else "n.d."
    return f"{who} ({year}) — \"{(paper.title or '').strip()}\" [{key}]"


async def generate_for_claim(
    db: AsyncSession,
    project_id: int,
    claim: str,
    top_k: int = 5,
    min_score: float = 0.0,
) -> list[CitationHit]:
    text = claim.strip()
    if not text:
        return []

    # 1. Embed the claim.
    vectors, _ = await embed_texts([text])
    if not vectors:
        return []
    query_vec = np.asarray(vectors[0], dtype=np.float32)

    # 2. Pull all chunks for the project (joined via Paper).
    rows = (
        await db.execute(
            select(PaperChunk, Paper)
            .join(Paper, Paper.id == PaperChunk.paper_id)
            .where(Paper.project_id == project_id)
        )
    ).all()

    if not rows:
        return []

    scored: list[tuple[float, PaperChunk, Paper]] = []
    for chunk, paper in rows:
        vec = _decode_vector(chunk.embedding, chunk.embedding_dim or 0)
        if vec is None or vec.size != query_vec.size:
            continue
        score = _cosine(query_vec, vec)
        if score < min_score:
            continue
        scored.append((score, chunk, paper))

    scored.sort(key=lambda t: t[0], reverse=True)

    hits: list[CitationHit] = []
    for score, chunk, paper in scored[:top_k]:
        key = _bibtex_key(paper)
        hits.append(
            CitationHit(
                paper_id=paper.id,
                chunk_id=chunk.id,
                title=paper.title or "",
                authors=list(paper.authors or []),
                source=paper.source or "",
                url=paper.url or "",
                score=round(score, 4),
                quote=chunk.text,
                quote_char_start=int(chunk.char_start or 0),
                quote_char_end=int(chunk.char_end or 0),
                citation_text=_citation_text(paper, key),
                bibtex_key=key,
                bibtex=_bibtex_entry(paper, key),
            )
        )
    return hits
