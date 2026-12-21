from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Annotation, Paper
from app.schemas import (
    AnnotationCreate,
    AnnotationResponse,
    AnnotationUpdate,
    AutoAnnotateRequest,
)
from app.services import annotator
from app.services.llm import auto_tag

router = APIRouter(tags=["annotations"])


@router.post("/api/papers/{paper_id}/annotations", response_model=AnnotationResponse)
async def create_annotation(paper_id: int, body: AnnotationCreate, db: AsyncSession = Depends(get_db)):
    annotation = Annotation(paper_id=paper_id, **body.model_dump())
    db.add(annotation)
    await db.commit()
    await db.refresh(annotation)
    return annotation


@router.get("/api/papers/{paper_id}/annotations", response_model=list[AnnotationResponse])
async def list_annotations(paper_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Annotation).where(Annotation.paper_id == paper_id).order_by(Annotation.created_at.desc())
    )
    return result.scalars().all()


@router.put("/api/annotations/{annotation_id}", response_model=AnnotationResponse)
async def update_annotation(annotation_id: int, body: AnnotationUpdate, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Annotation).where(Annotation.id == annotation_id))
    annotation = result.scalar_one_or_none()
    if not annotation:
        raise HTTPException(status_code=404, detail="Annotation not found")

    for key, value in body.model_dump(exclude_unset=True).items():
        setattr(annotation, key, value)

    await db.commit()
    await db.refresh(annotation)
    return annotation


@router.delete("/api/annotations/{annotation_id}")
async def delete_annotation(annotation_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Annotation).where(Annotation.id == annotation_id))
    annotation = result.scalar_one_or_none()
    if not annotation:
        raise HTTPException(status_code=404, detail="Annotation not found")
    await db.delete(annotation)
    await db.commit()
    return {"ok": True}


@router.post("/api/papers/{paper_id}/auto-tag")
async def auto_tag_text(paper_id: int, text: str, db: AsyncSession = Depends(get_db)):
    return await auto_tag(text)


@router.post(
    "/api/papers/{paper_id}/annotations/auto",
    response_model=list[AnnotationResponse],
)
async def auto_annotate_paper(
    paper_id: int,
    body: AutoAnnotateRequest | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Generate NotebookLM-style annotations for a paper using the LLM.

    Quotes are grounded against the paper's stored text so we never persist
    fabricated highlights. Manual annotations are preserved when
    ``replace_existing`` is true; only prior auto-generated rows are
    cleared.
    """
    body = body or AutoAnnotateRequest()
    paper = (
        await db.execute(select(Paper).where(Paper.id == paper_id))
    ).scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")

    source_text = await annotator.paper_text(db, paper)
    if not source_text.strip():
        raise HTTPException(
            status_code=422,
            detail=(
                "This paper has no source text yet. Upload a PDF or run indexing "
                "from the Citations tab so the assistant can read it."
            ),
        )
    return await annotator.auto_annotate(
        db,
        paper,
        max_annotations=body.max_annotations,
        replace_existing=body.replace_existing,
    )
