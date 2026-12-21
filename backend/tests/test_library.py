"""Synthetic first-import checks. These documents are invented fixtures."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
import pytest_asyncio
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures" / "acceptance"
TMP = ROOT / "tests" / ".tmp-library"
TMP.mkdir(exist_ok=True)

os.environ["RESONA_DATABASE_URL"] = f"sqlite+aiosqlite:///{TMP / 'library.db'}"
os.environ["RESONA_DATA_DIR"] = str(TMP / "data")

from app.database import async_session, engine  # noqa: E402
from app.models import Base, Paper, ResearchProject  # noqa: E402
from app.services.library import ingest_bibtex, ingest_pdf, library_stats, search_project  # noqa: E402
from app.services.library import ensure_schema  # noqa: E402


@pytest_asyncio.fixture
async def db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    await ensure_schema()
    async with async_session() as session:
        project = ResearchProject(query="synthetic index", status="completed")
        session.add(project)
        await session.commit()
        await session.refresh(project)
        yield session, project.id


@pytest.mark.asyncio
async def test_first_import_counts_and_phrase_search(db):
    session, project_id = db
    initial = FIXTURES / "first_import"
    for name in ("a_v1.pdf", "renamed_copy.pdf", "b_v1.pdf"):
        await ingest_pdf(session, project_id, name, (initial / name).read_bytes())
    await ingest_bibtex(session, project_id, (initial / "catalog.bib").read_text())

    stats = await library_stats(session, project_id)
    assert stats["works"] == 3
    assert stats["full_text_documents"] == 2
    assert stats["metadata_only"] == 1
    assert stats["duplicate_files"] == 1

    lantern = await search_project(session, project_id, '"cobalt lantern"')
    assert lantern, "expected a hit for cobalt lantern"
    assert lantern[0]["page"] == 2
    assert lantern[0]["has_full_text"] is True

    compass = await search_project(session, project_id, '"amber compass"')
    assert compass
    assert compass[0]["page"] == 2
    assert compass[0]["paper_id"] != lantern[0]["paper_id"]

    papers = (
        await session.execute(select(Paper).where(Paper.project_id == project_id))
    ).scalars().all()
    metadata = [paper for paper in papers if paper.ingest_status == "metadata_only"]
    assert len(metadata) == 1
    assert "distillation" in metadata[0].title.lower()
    meta_hits = await search_project(session, project_id, metadata[0].title)
    assert meta_hits == []


@pytest.mark.asyncio
async def test_reimport_does_not_change_counts(db):
    session, project_id = db
    initial = FIXTURES / "first_import"
    payload = (initial / "a_v1.pdf").read_bytes()
    first = await ingest_pdf(session, project_id, "a_v1.pdf", payload)
    second = await ingest_pdf(session, project_id, "a_v1.pdf", payload)
    assert second.duplicate is True
    assert second.paper.id == first.paper.id
    stats = await library_stats(session, project_id)
    assert stats["works"] == 1
    assert stats["duplicate_files"] == 1
