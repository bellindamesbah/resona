from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GraphEdge, GraphNode, Paper, ResearchProject
from app.services.llm import extract_graph_relations


async def generate_graph(project_id: int, db: AsyncSession) -> dict:
    result = await db.execute(select(Paper).where(Paper.project_id == project_id))
    papers = result.scalars().all()

    if not papers:
        return {"nodes": [], "edges": []}

    papers_text = "\n\n".join(
        f"Title: {p.title}\nAbstract: {p.abstract}" for p in papers
    )

    relations = await extract_graph_relations(papers_text)

    await db.execute(delete(GraphEdge).where(GraphEdge.project_id == project_id))
    await db.execute(delete(GraphNode).where(GraphNode.project_id == project_id))
    await db.flush()

    label_to_node: dict[str, GraphNode] = {}
    for node_data in relations.get("nodes", []):
        label = node_data.get("label", "")
        if not label:
            continue
        node = GraphNode(
            project_id=project_id,
            label=label,
            node_type=node_data.get("type", "concept"),
            metadata={},
        )
        db.add(node)
        await db.flush()
        label_to_node[label] = node

    for edge_data in relations.get("edges", []):
        source_label = edge_data.get("source", "")
        target_label = edge_data.get("target", "")
        if source_label in label_to_node and target_label in label_to_node:
            edge = GraphEdge(
                project_id=project_id,
                source_node_id=label_to_node[source_label].id,
                target_node_id=label_to_node[target_label].id,
                relation_type=edge_data.get("relation", "related_to"),
            )
            db.add(edge)

    await db.commit()

    nodes = list(label_to_node.values())
    edges_result = await db.execute(select(GraphEdge).where(GraphEdge.project_id == project_id))
    edges = edges_result.scalars().all()

    return {"nodes": nodes, "edges": edges}
