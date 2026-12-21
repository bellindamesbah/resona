import datetime
from sqlalchemy import Boolean, Column, DateTime, Enum, ForeignKey, Integer, JSON, LargeBinary, String, Text
from sqlalchemy.orm import DeclarativeBase, relationship


class Base(DeclarativeBase):
    pass


class ResearchProject(Base):
    __tablename__ = "research_projects"

    id = Column(Integer, primary_key=True)
    query = Column(Text, nullable=False)
    keywords = Column(JSON, default=list)
    status = Column(String(32), default="pending")
    clarification_count = Column(Integer, default=0)
    clarification_questions = Column(JSON, nullable=True)
    papers_target = Column(Integer, default=0)
    papers_fetched = Column(Integer, default=0)
    fetch_error = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    papers = relationship("Paper", back_populates="project", cascade="all, delete-orphan")
    graph_nodes = relationship("GraphNode", back_populates="project", cascade="all, delete-orphan")
    graph_edges = relationship("GraphEdge", back_populates="project", cascade="all, delete-orphan")
    messages = relationship(
        "ChatMessage",
        cascade="all, delete-orphan",
        order_by="ChatMessage.id",
    )


class ChatMessage(Base):
    """Persistent chat / agent transcript for a research project.

    Treating the project as the conversation makes the workspace the unit of
    memory: keywords, papers, insights, citations and chat history all hang
    off the same `ResearchProject`. The agent loop reads + writes here.
    """

    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False, index=True)
    role = Column(String(16), nullable=False)  # user | assistant | system | tool
    content = Column(Text, default="")
    extra = Column(JSON, default=dict)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class Paper(Base):
    __tablename__ = "papers"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False)
    title = Column(Text, nullable=False)
    authors = Column(JSON, default=list)
    abstract = Column(Text, default="")
    source = Column(String(32), default="arxiv")
    url = Column(Text, default="")
    pdf_url = Column(Text, default="")
    category = Column(String(128), default="")
    raw_content = Column(Text, default="")
    analysis_status = Column(String(16), default="pending", nullable=False)
    analysis_error = Column(Text, nullable=True)
    analyzed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    file_sha256 = Column(String(64), default="", index=True)
    ingest_status = Column(String(32), default="queued", nullable=False)
    ingest_error = Column(Text, nullable=True)
    page_count = Column(Integer, default=0)
    has_full_text = Column(Boolean, default=False, nullable=False)
    parser_version = Column(String(64), default="")

    project = relationship("ResearchProject", back_populates="papers")
    annotations = relationship("Annotation", back_populates="paper", cascade="all, delete-orphan")
    insight = relationship("Insight", back_populates="paper", uselist=False, cascade="all, delete-orphan")
    chunks = relationship("PaperChunk", back_populates="paper", cascade="all, delete-orphan")
    artifacts = relationship("FileArtifact", back_populates="paper", cascade="all, delete-orphan")
    passages = relationship("Passage", back_populates="paper", cascade="all, delete-orphan")


class PaperChunk(Base):
    __tablename__ = "paper_chunks"

    id = Column(Integer, primary_key=True)
    paper_id = Column(Integer, ForeignKey("papers.id"), nullable=False, index=True)
    idx = Column(Integer, nullable=False)
    text = Column(Text, nullable=False)
    char_start = Column(Integer, default=0)
    char_end = Column(Integer, default=0)
    # Stored as raw float32 bytes; dim recorded so we can decode without guessing.
    embedding = Column(LargeBinary, nullable=True)
    embedding_dim = Column(Integer, default=0)
    embedding_model = Column(String(128), default="")

    paper = relationship("Paper", back_populates="chunks")


class Citation(Base):
    __tablename__ = "citations"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False, index=True)
    claim = Column(Text, nullable=False)
    format = Column(String(16), default="bibtex")
    # List of {paper_id, chunk_id, citation_text, supporting_quote, char_start, char_end, stance}
    results = Column(JSON, default=list)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class Annotation(Base):
    __tablename__ = "annotations"

    id = Column(Integer, primary_key=True)
    paper_id = Column(Integer, ForeignKey("papers.id"), nullable=False)
    text = Column(Text, default="")
    highlight_color = Column(String(16), default="yellow")
    tag = Column(String(128), default="")
    comment = Column(Text, default="")
    start_offset = Column(Integer, default=0)
    end_offset = Column(Integer, default=0)
    # True when generated by the NotebookLM-style annotator so the UI can
    # badge them and the user can mass-regenerate without nuking manual notes.
    auto_generated = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    paper = relationship("Paper", back_populates="annotations")


class Insight(Base):
    __tablename__ = "insights"

    id = Column(Integer, primary_key=True)
    paper_id = Column(Integer, ForeignKey("papers.id"), nullable=False, unique=True)
    summary = Column(Text, default="")
    key_contributions = Column(JSON, default=list)
    math_insights = Column(JSON, default=list)
    benchmarks = Column(JSON, default=list)
    challenges = Column(JSON, default=list)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    paper = relationship("Paper", back_populates="insight")


class GraphNode(Base):
    __tablename__ = "graph_nodes"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False)
    label = Column(String(256), nullable=False)
    node_type = Column(String(32), default="concept")
    node_metadata = Column("metadata", JSON, default=dict)

    project = relationship("ResearchProject", back_populates="graph_nodes")


class FileArtifact(Base):
    __tablename__ = "file_artifacts"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False, index=True)
    paper_id = Column(Integer, ForeignKey("papers.id"), nullable=True, index=True)
    sha256 = Column(String(64), nullable=False, index=True)
    filename = Column(Text, default="")
    byte_size = Column(Integer, default=0)
    status = Column(String(32), default="indexed", nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    paper = relationship("Paper", back_populates="artifacts")


class Passage(Base):
    __tablename__ = "passages"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False, index=True)
    paper_id = Column(Integer, ForeignKey("papers.id"), nullable=False, index=True)
    page = Column(Integer, nullable=False)
    kind = Column(String(32), default="body")
    text = Column(Text, default="")
    char_start = Column(Integer, default=0)
    char_end = Column(Integer, default=0)

    paper = relationship("Paper", back_populates="passages")


class GraphEdge(Base):
    __tablename__ = "graph_edges"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("research_projects.id"), nullable=False)
    source_node_id = Column(Integer, ForeignKey("graph_nodes.id"), nullable=False)
    target_node_id = Column(Integer, ForeignKey("graph_nodes.id"), nullable=False)
    relation_type = Column(String(128), default="related_to")

    project = relationship("ResearchProject", back_populates="graph_edges")
    source_node = relationship("GraphNode", foreign_keys=[source_node_id])
    target_node = relationship("GraphNode", foreign_keys=[target_node_id])
