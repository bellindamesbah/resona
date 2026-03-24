from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Insight, Paper
from app.schemas import InsightResponse
from app.services.summarizer import generate_paper_insight

router = APIRouter(tags=["insights"])


@router.post("/api/papers/{paper_id}/insights", response_model=InsightResponse)
async def create_insight(paper_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")

    insight = await generate_paper_insight(paper, db)
    return insight


@router.get("/api/papers/{paper_id}/insights", response_model=InsightResponse | None)
async def get_insight(paper_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Insight).where(Insight.paper_id == paper_id))
    return result.scalar_one_or_none()


@router.post("/api/projects/{project_id}/insights", response_model=list[InsightResponse])
async def batch_insights(project_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Paper).where(Paper.project_id == project_id))
    papers = result.scalars().all()

    insights = []
    for paper in papers:
        insight = await generate_paper_insight(paper, db)
        insights.append(insight)
    return insights
