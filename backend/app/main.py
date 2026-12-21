from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import db_migrations, runtime_settings
from app.errors import AiRoutingDisabledError
from app.config import settings
from app.database import enable_wal, engine
from app.models import Base
from app.routers import (
    analysis,
    annotations,
    citations,
    graph,
    insights,
    library as library_router,
    papers,
    research,
    settings as settings_router,
    system as system_router,
)
from app.services.library import ensure_schema


@asynccontextmanager
async def lifespan(app: FastAPI):
    runtime_settings.load_overrides()
    await enable_wal()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    # Idempotent column migrations for older DBs that already had the
    # tables but missed newly-added columns.
    await db_migrations.apply(engine)
    await ensure_schema()
    yield


app = FastAPI(title="Resona", version="0.1.0", lifespan=lifespan)


@app.exception_handler(AiRoutingDisabledError)
async def ai_routing_disabled_handler(_request, exc: AiRoutingDisabledError):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(research.router)
app.include_router(papers.router)
app.include_router(library_router.router)
app.include_router(analysis.router)
app.include_router(annotations.router)
app.include_router(insights.router)
app.include_router(graph.router)
app.include_router(citations.router)
app.include_router(settings_router.router)
app.include_router(system_router.router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}
