from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import GraphEdge, GraphNode
from app.schemas import GraphResponse
from app.services.knowledge_graph import generate_graph

router = APIRouter(prefix="/api/projects", tags=["graph"])


@router.get("/{project_id}/graph", response_model=GraphResponse)
async def get_graph(project_id: int, db: AsyncSession = Depends(get_db)):
    nodes_result = await db.execute(select(GraphNode).where(GraphNode.project_id == project_id))
    edges_result = await db.execute(select(GraphEdge).where(GraphEdge.project_id == project_id))

    return GraphResponse(
        nodes=nodes_result.scalars().all(),
        edges=edges_result.scalars().all(),
    )


@router.post("/{project_id}/graph/generate", response_model=GraphResponse)
async def create_graph(project_id: int, db: AsyncSession = Depends(get_db)):
    result = await generate_graph(project_id, db)
    return result
