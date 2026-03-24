import datetime
from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, JSON, String, Text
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
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    papers = relationship("Paper", back_populates="project", cascade="all, delete-orphan")
    graph_nodes = relationship("GraphNode", back_populates="project", cascade="all, delete-orphan")
    graph_edges = relationship("GraphEdge", back_populates="project", cascade="all, delete-orphan")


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
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    project = relationship("ResearchProject", back_populates="papers")
    annotations = relationship("Annotation", back_populates="paper", cascade="all, delete-orphan")
    insight = relationship("Insight", back_populates="paper", uselist=False, cascade="all, delete-orphan")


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
    metadata = Column(JSON, default=dict)

    project = relationship("ResearchProject", back_populates="graph_nodes")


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
