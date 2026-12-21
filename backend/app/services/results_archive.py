"""Persist a *full* project snapshot under ``<repo_root>/results/``.

These JSON files give the researcher a browseable artifact on disk — **the
frontend does not list or expose them.** Delete the ``results/`` folder
whenever you like.

For compliance context (not legal advice): arXiv metadata API use is governed
by https://arxiv.org/help/api/tou — respect rate limits. Hugging Face data is
preferably fetched via ``/api/papers/search`` rather than scraping HTML.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Annotation,
    ChatMessage,
    GraphEdge,
    GraphNode,
    Insight,
    Paper,
    ResearchProject,
)

log = logging.getLogger(__name__)

SCHEMA_VERSION = 2


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


def _safe_slug(query: str) -> str:
    s = re.sub(r"\s+", " ", query or "").strip().lower()
    return re.sub(r"[^a-z0-9\-]+", "-", s).strip("-")[:80] or "session"


async def build_snapshot(db: AsyncSession, project_id: int) -> dict[str, Any]:
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise ValueError("Project not found")

    papers_rows = (
        await db.execute(
            select(Paper).where(Paper.project_id == project_id).order_by(Paper.id)
        )
    ).scalars().all()

    paper_ids = [p.id for p in papers_rows]

    insights_by_paper = {}
    if paper_ids:
        ins = (
            await db.execute(select(Insight).where(Insight.paper_id.in_(paper_ids)))
        ).scalars().all()
        insights_by_paper = {i.paper_id: i for i in ins}

    ann_rows = []
    if paper_ids:
        ann_rows = (
            await db.execute(
                select(Annotation)
                .where(Annotation.paper_id.in_(paper_ids))
                .order_by(Annotation.created_at.asc())
            )
        ).scalars().all()

    messages = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.project_id == project_id)
            .order_by(ChatMessage.id)
        )
    ).scalars().all()

    g_nodes = (
        await db.execute(
            select(GraphNode).where(GraphNode.project_id == project_id).order_by(GraphNode.id)
        )
    ).scalars().all()

    g_edges = (
        await db.execute(
            select(GraphEdge).where(GraphEdge.project_id == project_id).order_by(GraphEdge.id)
        )
    ).scalars().all()

    annot_by_color: dict[str, dict[str, Any]] = {}
    for a in ann_rows:
        color = (a.highlight_color or "yellow").lower()
        if color not in annot_by_color:
            annot_by_color[color] = {"color": color, "count": 0, "examples": []}
        annot_by_color[color]["count"] += 1
        examples = annot_by_color[color]["examples"]
        if len(examples) < 40:
            examples.append(
                {
                    "paper_id": a.paper_id,
                    "tag": a.tag or "",
                    "text": (a.text or "")[:520],
                    "comment": (a.comment or "")[:520],
                    "auto_generated": bool(a.auto_generated),
                }
            )

    papers_out = []
    for p in papers_rows:
        ins = insights_by_paper.get(p.id)
        papers_out.append(
            {
                "id": p.id,
                "title": p.title,
                "authors": list(p.authors or []),
                "abstract": p.abstract or "",
                "source": p.source or "",
                "url": p.url or "",
                "pdf_url": p.pdf_url or "",
                "category": p.category or "",
                "analysis_status": p.analysis_status,
                "analysis_error": p.analysis_error,
                "analyzed_at": p.analyzed_at.isoformat() if p.analyzed_at else None,
                "chars_indexed_approx": len(p.raw_content or ""),
                "insight": None
                if not ins
                else {
                    "summary": ins.summary or "",
                    "key_contributions": list(ins.key_contributions or []),
                    "math_insights": list(ins.math_insights or []),
                    "benchmarks": list(ins.benchmarks or []),
                    "challenges": list(ins.challenges or []),
                },
            }
        )

    annotations_full = []
    for a in ann_rows:
        annotations_full.append(
            {
                "id": a.id,
                "paper_id": a.paper_id,
                "tag": a.tag or "",
                "text": a.text or "",
                "comment": a.comment or "",
                "highlight_color": a.highlight_color or "yellow",
                "auto_generated": bool(a.auto_generated),
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
        )

    nodes_out = [
        {
            "id": n.id,
            "label": n.label,
            "node_type": n.node_type,
            "metadata": dict(n.node_metadata or {}),
        }
        for n in g_nodes
    ]

    edges_out = [
        {
            "id": e.id,
            "source_node_id": e.source_node_id,
            "target_node_id": e.target_node_id,
            "relation_type": e.relation_type,
        }
        for e in g_edges
    ]

    msgs_out = [
        {
            "id": m.id,
            "role": m.role,
            "content": m.content or "",
            "extra": dict(m.extra or {}),
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m in messages
    ]

    msg_count = int(
        (await db.execute(select(func.count(ChatMessage.id)).where(ChatMessage.project_id == project_id))).scalar_one()
        or 0
    )

    return {
        "schema_version": SCHEMA_VERSION,
        "saved_at": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "session": {
            "id": project.id,
            "query": project.query,
            "created_at": project.created_at.isoformat() if project.created_at else None,
            "status": project.status or "",
            "papers_target": int(project.papers_target or 0),
            "papers_fetched": int(project.papers_fetched or 0),
            "fetch_error": project.fetch_error,
            "keywords": list(project.keywords or []),
            "clarification_questions": project.clarification_questions,
            "top_keywords": (list(project.keywords or [])[:12]),
            "stats": {
                "papers_total": len(papers_rows),
                "annotations_total": len(ann_rows),
                "annotations_llm": len([a for a in ann_rows if a.auto_generated]),
                "insights": len(insights_by_paper),
                "graph_nodes": len(g_nodes),
                "graph_edges": len(g_edges),
                "messages": msg_count,
            },
            "papers": papers_out,
            "annotations_full": annotations_full,
            "annotations_by_color_examples": sorted(annot_by_color.values(), key=lambda x: x["color"]),
            "knowledge_graph": {"nodes": nodes_out, "edges": edges_out},
            "messages_full_transcript": msgs_out,
        },
    }


async def save_snapshot(db: AsyncSession, project_id: int) -> Path | None:
    """Atomically writes ``results/YYYY-MM-DD/<slug>-p<id>-HHMMSS.json``."""
    import datetime as _dt

    try:
        snapshot = await build_snapshot(db, project_id)
    except ValueError:
        log.warning("save_snapshot skipped: project %s missing", project_id)
        return None

    root = _repo_root()
    day_dir = root / "results" / _dt.datetime.utcnow().strftime("%Y-%m-%d")
    day_dir.mkdir(parents=True, exist_ok=True)

    slug = _safe_slug(snapshot["session"]["query"])
    tcode = _dt.datetime.utcnow().strftime("%H%M%S")
    fname = f"{slug}--p{project_id}--{tcode}.json"
    final_path = day_dir / fname

    tmp = day_dir / f".tmp-{fname}"
    tmp.write_text(
        json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    tmp.replace(final_path)
    log.info("session snapshot saved: %s", final_path.relative_to(root))
    return final_path


__all__ = ["save_snapshot", "build_snapshot", "SCHEMA_VERSION"]
