"""Persisted, grounded annotation generation.

The HTTP route in ``routers/annotations.py`` is a thin wrapper over the
helpers here so the analyzer pipeline (and the router) share a single
implementation. Quotes that don't ground against the source text are
silently dropped — the assistant never persists fabricated highlights.
"""

from __future__ import annotations

import re

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Annotation, Paper, PaperChunk
from app.services.llm import generate_annotations

ALLOWED_COLORS = {"yellow", "blue", "green", "red"}


def ground_quote(needle: str, haystack: str) -> tuple[int, int] | None:
    if not needle or not haystack:
        return None
    idx = haystack.find(needle)
    if idx >= 0:
        return idx, idx + len(needle)
    norm_needle = re.sub(r"\s+", " ", needle).strip()
    if not norm_needle:
        return None
    norm_hay = re.sub(r"\s+", " ", haystack)
    idx = norm_hay.find(norm_needle)
    if idx < 0:
        return None
    return idx, idx + len(norm_needle)


async def paper_text(db: AsyncSession, paper: Paper) -> str:
    """Best-available source text for a paper.

    Order: stored ``raw_content`` → joined ``PaperChunk`` text → abstract.
    """
    if paper.raw_content and paper.raw_content.strip():
        return paper.raw_content
    chunks = (
        await db.execute(
            select(PaperChunk.text)
            .where(PaperChunk.paper_id == paper.id)
            .order_by(PaperChunk.idx)
        )
    ).scalars().all()
    if chunks:
        return "\n\n".join(chunks)
    return paper.abstract or ""


async def auto_annotate(
    db: AsyncSession,
    paper: Paper,
    *,
    max_annotations: int = 8,
    replace_existing: bool = True,
) -> list[Annotation]:
    """Generate annotations for a paper, persist, return the merged list."""
    source_text = await paper_text(db, paper)
    if not source_text.strip():
        return []

    raw_items = await generate_annotations(
        title=paper.title or "",
        authors=list(paper.authors or []),
        abstract=paper.abstract or "",
        content=source_text,
        max_annotations=max(2, min(20, max_annotations)),
    )

    seen: set[str] = set()
    grounded: list[dict] = []
    for item in raw_items:
        quote = (item.get("text") or "").strip()
        if not quote or quote.lower() in seen:
            continue
        offsets = ground_quote(quote, source_text)
        if offsets is None:
            continue
        color = item.get("highlight_color") or "yellow"
        if color not in ALLOWED_COLORS:
            color = "yellow"
        grounded.append(
            {
                "text": quote[:1200],
                "comment": (item.get("comment") or "")[:600],
                "tag": (item.get("tag") or "Insight")[:128],
                "highlight_color": color,
                "start_offset": int(offsets[0]),
                "end_offset": int(offsets[1]),
            }
        )
        seen.add(quote.lower())

    if replace_existing:
        await db.execute(
            delete(Annotation).where(
                Annotation.paper_id == paper.id,
                Annotation.auto_generated.is_(True),
            )
        )

    for item in grounded:
        db.add(Annotation(paper_id=paper.id, auto_generated=True, **item))
    await db.commit()

    rows = (
        await db.execute(
            select(Annotation)
            .where(Annotation.paper_id == paper.id)
            .order_by(Annotation.created_at.desc())
        )
    ).scalars().all()
    return list(rows)
