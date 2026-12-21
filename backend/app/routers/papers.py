from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Paper
from app.schemas import PaperResponse
from app.services import indexer, library

router = APIRouter(prefix="/api/papers", tags=["papers"])


@router.get("", response_model=list[PaperResponse])
async def list_papers(project_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Paper).where(Paper.project_id == project_id).order_by(Paper.created_at.desc())
    )
    return result.scalars().all()


@router.get("/{paper_id}", response_model=PaperResponse)
async def get_paper(paper_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    return paper


@router.post("/upload", response_model=list[PaperResponse])
async def upload_paper(
    project_id: int,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    content = await file.read()
    filename = file.filename or ""
    papers: list[Paper] = []

    if filename.lower().endswith(".pdf"):
        try:
            result = await library.ingest_pdf(db, project_id, filename, content)
        except ValueError:
            raise HTTPException(status_code=404, detail="Project not found")
        papers.append(result.paper)
    elif filename.lower().endswith(".bib"):
        try:
            papers = await library.ingest_bibtex(
                db, project_id, content.decode("utf-8", errors="ignore")
            )
        except ValueError:
            raise HTTPException(status_code=404, detail="Project not found")
    else:
        raise HTTPException(status_code=400, detail="Unsupported file type. Use .pdf or .bib")

    background.add_task(indexer.index_papers, [p.id for p in papers])
    return papers


@router.delete("/{paper_id}")
async def delete_paper(paper_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    await db.execute(text("DELETE FROM passage_fts WHERE paper_id = :paper_id"), {"paper_id": paper_id})
    await db.delete(paper)
    await db.commit()
    return {"ok": True}
