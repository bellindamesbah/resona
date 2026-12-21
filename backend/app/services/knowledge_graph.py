"""LLM-driven knowledge-graph extraction across a project's papers.

The prompt asks the LLM to attach ``paper_indices`` to each node so we can
show, in the UI, which papers contributed to a concept (and therefore
which papers a researcher should open when they click a node).
"""

from __future__ import annotations

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GraphEdge, GraphNode, Paper
from app.services.llm import extract_graph_relations


def _normalise_label(value: str) -> str:
    return (value or "").strip().lower()


async def generate_graph(project_id: int, db: AsyncSession) -> dict:
    papers = (
        await db.execute(
            select(Paper)
            .where(Paper.project_id == project_id)
            .order_by(Paper.id)
        )
    ).scalars().all()

    if not papers:
        return {"nodes": [], "edges": []}

    # Enumerate so the LLM can refer to each paper by index in `paper_indices`.
    enumerated = []
    for idx, p in enumerate(papers):
        abstract = (p.abstract or "").strip().replace("\n", " ")
        enumerated.append(f"[{idx}] Title: {p.title}\nAbstract: {abstract[:1200]}")
    papers_text = "\n\n".join(enumerated)

    relations = await extract_graph_relations(papers_text)

    await db.execute(delete(GraphEdge).where(GraphEdge.project_id == project_id))
    await db.execute(delete(GraphNode).where(GraphNode.project_id == project_id))
    await db.flush()

    label_to_node: dict[str, GraphNode] = {}

    for node_data in relations.get("nodes", []) or []:
        label = (node_data.get("label") or "").strip()
        if not label or _normalise_label(label) in label_to_node:
            continue

        # Resolve paper_indices → real Paper IDs we own. Anything out of
        # range is silently dropped to defend against hallucinated indices.
        raw_indices = node_data.get("paper_indices") or []
        paper_ids: list[int] = []
        paper_titles: list[str] = []
        seen: set[int] = set()
        for raw in raw_indices:
            try:
                ix = int(raw)
            except (TypeError, ValueError):
                continue
            if 0 <= ix < len(papers) and papers[ix].id not in seen:
                paper_ids.append(papers[ix].id)
                paper_titles.append(papers[ix].title)
                seen.add(papers[ix].id)

        node_type = (node_data.get("type") or "concept").strip().lower() or "concept"
        node = GraphNode(
            project_id=project_id,
            label=label[:240],
            node_type=node_type,
            node_metadata={
                "paper_ids": paper_ids,
                "paper_titles": paper_titles,
            },
        )
        db.add(node)
        await db.flush()
        label_to_node[_normalise_label(label)] = node

    for edge_data in relations.get("edges", []) or []:
        source = label_to_node.get(_normalise_label(edge_data.get("source") or ""))
        target = label_to_node.get(_normalise_label(edge_data.get("target") or ""))
        if source is None or target is None or source.id == target.id:
            continue
        relation = (edge_data.get("relation") or "related_to").strip()[:96]
        db.add(
            GraphEdge(
                project_id=project_id,
                source_node_id=source.id,
                target_node_id=target.id,
                relation_type=relation or "related_to",
            )
        )

    await db.commit()

    nodes = list(label_to_node.values())
    edges = (
        await db.execute(
            select(GraphEdge).where(GraphEdge.project_id == project_id)
        )
    ).scalars().all()

    return {"nodes": nodes, "edges": edges}
