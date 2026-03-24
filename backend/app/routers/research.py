from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Paper, ResearchProject
from app.schemas import ClarificationAnswer, ResearchCreate, ResearchResponse
from app.services.llm import extract_keywords
from app.services.paper_fetcher import fetch_all

router = APIRouter(prefix="/api/research", tags=["research"])

MAX_CLARIFICATION_ROUNDS = 2


@router.post("", response_model=ResearchResponse)
async def create_research(body: ResearchCreate, db: AsyncSession = Depends(get_db)):
    result = await extract_keywords(body.query)

    project = ResearchProject(
        query=body.query,
        keywords=result.get("keywords", []),
        status="clarification_needed" if result.get("needs_clarification") else "processing",
        clarification_questions=result.get("clarification_questions") if result.get("needs_clarification") else None,
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)

    if project.status == "processing":
        papers = await fetch_all(project.keywords)
        for p in papers:
            db.add(Paper(project_id=project.id, **p))
        project.status = "completed"
        await db.commit()
        await db.refresh(project)

    return project


@router.post("/{project_id}/clarify", response_model=ResearchResponse)
async def clarify_research(project_id: int, body: ClarificationAnswer, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if project.clarification_count >= MAX_CLARIFICATION_ROUNDS:
        raise HTTPException(status_code=400, detail="Maximum clarification rounds reached")

    refined_query = project.query + " " + " ".join(body.answers.values())
    new_result = await extract_keywords(refined_query)

    project.keywords = new_result.get("keywords", project.keywords)
    project.clarification_count += 1

    if new_result.get("needs_clarification") and project.clarification_count < MAX_CLARIFICATION_ROUNDS:
        project.status = "clarification_needed"
        project.clarification_questions = new_result.get("clarification_questions")
    else:
        project.status = "processing"
        project.clarification_questions = None

        papers = await fetch_all(project.keywords)
        for p in papers:
            db.add(Paper(project_id=project.id, **p))
        project.status = "completed"

    await db.commit()
    await db.refresh(project)
    return project


@router.get("/{project_id}", response_model=ResearchResponse)
async def get_research(project_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@router.get("", response_model=list[ResearchResponse])
async def list_projects(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(ResearchProject).order_by(ResearchProject.created_at.desc()))
    return result.scalars().all()
