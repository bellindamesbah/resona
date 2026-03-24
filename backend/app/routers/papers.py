from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import Paper
from app.schemas import PaperResponse
from app.services.paper_processor import extract_text_from_pdf, parse_bibtex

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
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    content = await file.read()
    filename = file.filename or ""
    papers = []

    if filename.endswith(".pdf"):
        text = extract_text_from_pdf(content)
        title = filename.replace(".pdf", "")
        paper = Paper(
            project_id=project_id,
            title=title,
            source="upload",
            raw_content=text,
        )
        db.add(paper)
        papers.append(paper)
    elif filename.endswith(".bib"):
        entries = parse_bibtex(content.decode("utf-8", errors="ignore"))
        for entry in entries:
            paper = Paper(project_id=project_id, **entry)
            db.add(paper)
            papers.append(paper)
    else:
        raise HTTPException(status_code=400, detail="Unsupported file type. Use .pdf or .bib")

    await db.commit()
    for p in papers:
        await db.refresh(p)
    return papers


@router.delete("/{paper_id}")
async def delete_paper(paper_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    await db.delete(paper)
    await db.commit()
    return {"ok": True}
