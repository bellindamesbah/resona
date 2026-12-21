from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import ChatMessage, Paper, PaperChunk, ResearchProject
from app.schemas import (
    ChatMessageCreate,
    ChatMessageResponse,
    ClarificationAnswer,
    ResearchCreate,
    ResearchProgress,
    ResearchResponse,
    ResearchUpdate,
)
from app.services import agent
from app.services.llm import extract_keywords
from app.services.paper_fetcher import MAX_USER_QUOTA_HARD
from app.services.research_runner import run_fetch_and_index

router = APIRouter(prefix="/api/research", tags=["research"])

MAX_CLARIFICATION_ROUNDS = 2
DEFAULT_PAPER_TARGET = 30
MAX_PAPER_TARGET = MAX_USER_QUOTA_HARD


def _clamp_max_papers(value: int | None) -> int:
    if not value or value <= 0:
        return DEFAULT_PAPER_TARGET
    return min(MAX_PAPER_TARGET, max(3, int(value)))


def _serialise_clarifications(raw: list | None) -> list[dict] | None:
    if not raw:
        return None
    out: list[dict] = []
    for item in raw:
        if isinstance(item, str):
            out.append(
                {
                    "question": item,
                    "options": [],
                    "allow_multiple": False,
                    "allow_other": True,
                }
            )
        elif isinstance(item, dict):
            out.append(
                {
                    "question": str(item.get("question", "")).strip(),
                    "why": item.get("why"),
                    "options": [
                        {"id": str(opt.get("id") or f"opt-{i}"), "label": str(opt.get("label", ""))}
                        for i, opt in enumerate(item.get("options") or [])
                        if isinstance(opt, dict) and opt.get("label")
                    ],
                    "allow_multiple": bool(item.get("allow_multiple", False)),
                    "allow_other": bool(item.get("allow_other", True)),
                }
            )
    return out or None


@router.post("", response_model=ResearchResponse)
async def create_research(
    body: ResearchCreate,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    if body.local:
        project = ResearchProject(
            query=body.query,
            keywords=[],
            status="completed",
            papers_target=0,
            papers_fetched=0,
        )
        db.add(project)
        await db.commit()
        await db.refresh(project)
        return project

    target = _clamp_max_papers(body.max_papers)

    extraction = await extract_keywords(body.query)

    project = ResearchProject(
        query=body.query,
        keywords=extraction.get("keywords") or [],
        status="clarification_needed" if extraction.get("needs_clarification") else "processing",
        clarification_questions=(
            _serialise_clarifications(extraction.get("clarification_questions"))
            if extraction.get("needs_clarification")
            else None
        ),
        papers_target=target,
        papers_fetched=0,
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)

    if project.status == "processing":
        background.add_task(run_fetch_and_index, project.id, target)

    return project


def _flatten_answers(answers) -> str:
    """Render structured answers back into a refining sentence for the LLM."""
    parts: list[str] = []
    for item in answers.values():
        chosen = list(item.selected or [])
        if item.other:
            chosen.append(item.other.strip())
        cleaned = [c for c in chosen if c and str(c).strip()]
        if cleaned:
            parts.append(", ".join(str(c) for c in cleaned))
    return ". ".join(parts)


@router.post("/{project_id}/clarify", response_model=ResearchResponse)
async def clarify_research(
    project_id: int,
    body: ClarificationAnswer,
    background: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if project.clarification_count >= MAX_CLARIFICATION_ROUNDS:
        raise HTTPException(status_code=400, detail="Maximum clarification rounds reached")

    refinement = _flatten_answers(body.answers)
    refined_query = f"{project.query}. Focus: {refinement}" if refinement else project.query
    extraction = await extract_keywords(refined_query)

    project.keywords = extraction.get("keywords") or project.keywords
    project.clarification_count += 1

    target = _clamp_max_papers(body.max_papers or project.papers_target)
    project.papers_target = target

    needs_more = (
        extraction.get("needs_clarification")
        and project.clarification_count < MAX_CLARIFICATION_ROUNDS
        and bool(extraction.get("clarification_questions"))
    )

    if needs_more:
        project.status = "clarification_needed"
        project.clarification_questions = _serialise_clarifications(
            extraction.get("clarification_questions")
        )
    else:
        project.status = "processing"
        project.clarification_questions = None
        project.papers_fetched = 0
        project.fetch_error = None
        background.add_task(run_fetch_and_index, project.id, target)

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


@router.get("/{project_id}/progress", response_model=ResearchProgress)
async def get_progress(project_id: int, db: AsyncSession = Depends(get_db)):
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    fetched_now = (
        await db.execute(
            select(func.count(Paper.id)).where(Paper.project_id == project_id)
        )
    ).scalar_one() or 0

    indexed_papers = (
        await db.execute(
            select(func.count(func.distinct(PaperChunk.paper_id)))
            .join(Paper, Paper.id == PaperChunk.paper_id)
            .where(Paper.project_id == project_id)
        )
    ).scalar_one() or 0

    total_chunks = (
        await db.execute(
            select(func.count(PaperChunk.id))
            .join(Paper, Paper.id == PaperChunk.paper_id)
            .where(Paper.project_id == project_id)
        )
    ).scalar_one() or 0

    # Reconcile: persist drift between Paper rows and the cached counter so
    # the next progress poll matches reality if a background task crashed.
    if int(project.papers_fetched or 0) != int(fetched_now):
        project.papers_fetched = int(fetched_now)
        await db.commit()

    return ResearchProgress(
        project_id=project_id,
        status=project.status,
        papers_target=int(project.papers_target or 0),
        papers_fetched=int(fetched_now),
        indexed_papers=int(indexed_papers),
        total_chunks=int(total_chunks),
        fetch_error=project.fetch_error,
    )


@router.patch("/{project_id}", response_model=ResearchResponse)
async def update_research(
    project_id: int,
    body: ResearchUpdate,
    db: AsyncSession = Depends(get_db),
):
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if body.keywords is not None:
        cleaned = [k.strip() for k in body.keywords if k and k.strip()]
        seen: set[str] = set()
        unique: list[str] = []
        for k in cleaned:
            low = k.lower()
            if low in seen:
                continue
            seen.add(low)
            unique.append(k)
        project.keywords = unique

    if body.query is not None and body.query.strip():
        project.query = body.query.strip()

    await db.commit()
    await db.refresh(project)
    return project


@router.delete("/{project_id}", status_code=204)
async def delete_research(project_id: int, db: AsyncSession = Depends(get_db)):
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    await db.delete(project)
    await db.commit()
    return None


@router.get("/{project_id}/messages", response_model=list[ChatMessageResponse])
async def list_messages(project_id: int, db: AsyncSession = Depends(get_db)):
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.project_id == project_id)
            .order_by(ChatMessage.id)
        )
    ).scalars().all()
    return rows


@router.post("/{project_id}/messages", response_model=list[ChatMessageResponse])
async def post_message(
    project_id: int,
    body: ChatMessageCreate,
    db: AsyncSession = Depends(get_db),
):
    """Append a user turn to the project and run the agent loop."""
    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    text = (body.content or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="content is required")

    last_seen = (
        await db.execute(
            select(ChatMessage.id)
            .where(ChatMessage.project_id == project_id)
            .order_by(ChatMessage.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none() or 0

    await agent.run_agent_turn(db, project, text)

    new_rows = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.project_id == project_id, ChatMessage.id > last_seen)
            .order_by(ChatMessage.id)
        )
    ).scalars().all()
    return new_rows
