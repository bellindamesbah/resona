from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, model_validator

from app.models import GraphNode as GraphNodeOrm


class ResearchCreate(BaseModel):
    """Kick off a new project.

    ``max_papers`` is the **total** target across the active sources (Arxiv
    + Semantic Scholar + IEEE). The fetcher splits it across providers so
    a request for 50 papers ends up roughly 17 from each.
    """

    query: str
    max_papers: int = 30
    local: bool = False


class ClarificationOption(BaseModel):
    id: str
    label: str


class ClarificationQuestion(BaseModel):
    """Claude-style MCQ clarification.

    Backwards-compatible: when only ``question`` is set the UI renders a
    single free-text answer.
    """

    question: str
    options: list[ClarificationOption] = []
    allow_multiple: bool = False
    allow_other: bool = True
    why: str | None = None  # short rationale shown under the question


class ClarificationAnswerItem(BaseModel):
    selected: list[str] = []
    other: str | None = None


class ClarificationAnswer(BaseModel):
    """Structured answers, keyed by question index ("0", "1", ...).

    Falls back to free text via ``other`` when no options were offered or
    none matched the user's intent.
    """

    answers: dict[str, ClarificationAnswerItem]
    max_papers: int | None = None


class ResearchResponse(BaseModel):
    id: int
    query: str
    keywords: list[str]
    status: str
    clarification_questions: list[ClarificationQuestion] | None = None
    papers_target: int = 0
    papers_fetched: int = 0
    fetch_error: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}

    @model_validator(mode="before")
    @classmethod
    def _coerce_questions(cls, data: Any) -> Any:
        """Accept legacy clarification rows that stored plain strings."""
        if isinstance(data, BaseModel):
            return data
        # SQLAlchemy ORM instance or dict
        raw_q = None
        if isinstance(data, dict):
            raw_q = data.get("clarification_questions")
        else:
            raw_q = getattr(data, "clarification_questions", None)
        if raw_q is None:
            return data
        if isinstance(raw_q, list) and raw_q and all(isinstance(q, str) for q in raw_q):
            normalized = [
                {"question": q, "options": [], "allow_multiple": False, "allow_other": True}
                for q in raw_q
            ]
            if isinstance(data, dict):
                data["clarification_questions"] = normalized
            else:
                # Build a fresh dict so we don't mutate the ORM instance.
                return {
                    "id": data.id,
                    "query": data.query,
                    "keywords": data.keywords or [],
                    "status": data.status,
                    "clarification_questions": normalized,
                    "papers_target": getattr(data, "papers_target", 0) or 0,
                    "papers_fetched": getattr(data, "papers_fetched", 0) or 0,
                    "fetch_error": getattr(data, "fetch_error", None),
                    "created_at": data.created_at,
                }
        return data


class ResearchProgress(BaseModel):
    project_id: int
    status: str
    papers_target: int
    papers_fetched: int
    indexed_papers: int
    total_chunks: int
    fetch_error: str | None = None


class ResearchUpdate(BaseModel):
    """Editable fields on a research project."""

    keywords: list[str] | None = None
    query: str | None = None


class ChatMessageCreate(BaseModel):
    content: str


class ChatMessageResponse(BaseModel):
    id: int
    project_id: int
    role: str
    content: str
    extra: dict | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class CitationRequest(BaseModel):
    """Generate citations for a free-form claim or paragraph."""

    claim: str
    top_k: int = 5
    min_score: float = 0.0


class CitationItem(BaseModel):
    paper_id: int
    chunk_id: int
    title: str
    authors: list[str]
    source: str
    url: str
    score: float
    quote: str
    quote_char_start: int
    quote_char_end: int
    citation_text: str
    bibtex_key: str
    bibtex: str


class CitationResponse(BaseModel):
    project_id: int
    claim: str
    items: list[CitationItem]


class PaperResponse(BaseModel):
    id: int
    project_id: int
    title: str
    authors: list[str]
    abstract: str
    source: str
    url: str
    pdf_url: str
    category: str
    analysis_status: str = "pending"
    analysis_error: str | None = None
    analyzed_at: datetime | None = None
    created_at: datetime
    file_sha256: str = ""
    ingest_status: str = "queued"
    ingest_error: str | None = None
    page_count: int = 0
    has_full_text: bool = False

    model_config = {"from_attributes": True}


class SearchHit(BaseModel):
    paper_id: int
    passage_id: int
    page: int
    excerpt: str
    rank: float
    title: str
    ingest_status: str
    has_full_text: bool
    file_sha256: str
    why: str


class LibraryStats(BaseModel):
    project_id: int
    works: int
    full_text_documents: int
    metadata_only: int
    duplicate_files: int
    failed: int
    needs_ocr: int
    artifacts: list[dict]


class PaperImportRequest(BaseModel):
    """Import a paper from an arXiv ID/URL or a generic PDF URL."""

    project_id: int
    url: str


class AnalyzeResponse(BaseModel):
    paper_id: int
    status: str
    indexed_chunks: int
    insight: bool
    annotations: int
    warnings: list[str] = []
    error: str | None = None


class DeepReadChunk(BaseModel):
    idx: int
    text: str
    char_start: int
    char_end: int


class DeepReadAnnotation(BaseModel):
    id: int
    tag: str
    text: str
    comment: str
    highlight_color: str
    auto_generated: bool
    start_offset: int
    end_offset: int


class DeepReadResponse(BaseModel):
    paper: PaperResponse
    insight: "InsightResponse | None" = None
    annotations: list[DeepReadAnnotation]
    chunk_count: int
    chunks_preview: list[DeepReadChunk]
    raw_content_chars: int
    has_pdf: bool


class AnnotationCreate(BaseModel):
    text: str = ""
    highlight_color: str = "yellow"
    tag: str = ""
    comment: str = ""
    start_offset: int = 0
    end_offset: int = 0


class AnnotationUpdate(BaseModel):
    text: str | None = None
    highlight_color: str | None = None
    tag: str | None = None
    comment: str | None = None


class AnnotationResponse(BaseModel):
    id: int
    paper_id: int
    text: str
    highlight_color: str
    tag: str
    comment: str
    start_offset: int
    end_offset: int
    auto_generated: bool = False
    created_at: datetime

    model_config = {"from_attributes": True}


class AutoAnnotateRequest(BaseModel):
    """Configure NotebookLM-style annotation generation.

    ``replace_existing`` only nukes auto-generated rows so a user's hand
    notes are never destroyed by a regen.
    """

    max_annotations: int = 8
    replace_existing: bool = True


class InsightResponse(BaseModel):
    id: int
    paper_id: int
    summary: str
    key_contributions: list[str]
    math_insights: list[str]
    benchmarks: list[str]
    challenges: list[str]
    created_at: datetime

    model_config = {"from_attributes": True}


class GraphNodeResponse(BaseModel):
    id: int
    label: str
    node_type: str
    metadata: dict

    @model_validator(mode="before")
    @classmethod
    def _coerce_from_orm(cls, data: Any) -> Any:
        if isinstance(data, GraphNodeOrm):
            return {
                "id": data.id,
                "label": data.label,
                "node_type": data.node_type,
                "metadata": data.node_metadata or {},
            }
        return data


class GraphEdgeResponse(BaseModel):
    id: int
    source_node_id: int
    target_node_id: int
    relation_type: str

    model_config = {"from_attributes": True}


class GraphResponse(BaseModel):
    nodes: list[GraphNodeResponse]
    edges: list[GraphEdgeResponse]


DeepReadResponse.model_rebuild()
