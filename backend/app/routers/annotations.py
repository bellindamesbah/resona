from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Annotation
from app.schemas import AnnotationCreate, AnnotationResponse, AnnotationUpdate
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
    result = await auto_tag(text)
    return result
