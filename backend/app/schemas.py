from datetime import datetime
from pydantic import BaseModel


class ResearchCreate(BaseModel):
    query: str


class ClarificationAnswer(BaseModel):
    answers: dict[str, str]


class ResearchResponse(BaseModel):
    id: int
    query: str
    keywords: list[str]
    status: str
    clarification_questions: list[str] | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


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
    created_at: datetime

    model_config = {"from_attributes": True}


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
    created_at: datetime

    model_config = {"from_attributes": True}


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

    model_config = {"from_attributes": True}


class GraphEdgeResponse(BaseModel):
    id: int
    source_node_id: int
    target_node_id: int
    relation_type: str

    model_config = {"from_attributes": True}


class GraphResponse(BaseModel):
    nodes: list[GraphNodeResponse]
    edges: list[GraphEdgeResponse]
