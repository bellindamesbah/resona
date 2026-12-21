export type ResearchStatus =
  | "pending"
  | "clarification_needed"
  | "processing"
  | "completed"
  | "failed";

export interface ClarificationOption {
  id: string;
  label: string;
}

export interface ClarificationQuestion {
  question: string;
  why?: string | null;
  options: ClarificationOption[];
  allow_multiple: boolean;
  allow_other: boolean;
}

export interface ClarificationAnswerItem {
  selected: string[];
  other?: string | null;
}

export interface ResearchProject {
  id: number;
  query: string;
  keywords: string[];
  status: ResearchStatus;
  clarification_questions: ClarificationQuestion[] | null;
  papers_target: number;
  papers_fetched: number;
  fetch_error: string | null;
  created_at: string;
}

export interface ResearchProgress {
  project_id: number;
  status: ResearchStatus;
  papers_target: number;
  papers_fetched: number;
  indexed_papers: number;
  total_chunks: number;
  fetch_error: string | null;
}

export interface Paper {
  id: number;
  project_id: number;
  title: string;
  authors: string[];
  abstract: string;
  source: string;
  url: string;
  pdf_url: string;
  category: string;
  analysis_status?: PaperAnalysisStatus;
  analysis_error?: string | null;
  analyzed_at?: string | null;
  created_at: string;
  file_sha256?: string;
  ingest_status?: string;
  ingest_error?: string | null;
  page_count?: number;
  has_full_text?: boolean;
}

export interface SearchHit {
  paper_id: number;
  passage_id: number;
  page: number;
  excerpt: string;
  rank: number;
  title: string;
  ingest_status: string;
  has_full_text: boolean;
  file_sha256: string;
  why: string;
}

export interface Annotation {
  id: number;
  paper_id: number;
  text: string;
  highlight_color: "yellow" | "blue" | "green" | "red";
  tag: string;
  comment: string;
  start_offset: number;
  end_offset: number;
  auto_generated?: boolean;
  created_at: string;
}

export type PaperAnalysisStatus = "pending" | "analyzing" | "ready" | "partial" | "failed";

export interface AnalyzeReport {
  paper_id: number;
  status: PaperAnalysisStatus;
  indexed_chunks: number;
  insight: boolean;
  annotations: number;
  warnings: string[];
  error: string | null;
}

export interface DeepReadChunk {
  idx: number;
  text: string;
  char_start: number;
  char_end: number;
}

export interface DeepReadAnnotation {
  id: number;
  tag: string;
  text: string;
  comment: string;
  highlight_color: "yellow" | "blue" | "green" | "red";
  auto_generated: boolean;
  start_offset: number;
  end_offset: number;
}

export interface DeepReadResponse {
  paper: Paper;
  insight: Insight | null;
  annotations: DeepReadAnnotation[];
  chunk_count: number;
  chunks_preview: DeepReadChunk[];
  raw_content_chars: number;
  has_pdf: boolean;
}

export interface Insight {
  id: number;
  paper_id: number;
  summary: string;
  key_contributions: string[];
  math_insights: string[];
  benchmarks: string[];
  challenges: string[];
  created_at: string;
}

export interface GraphNodeMetadata {
  paper_ids?: number[];
  paper_titles?: string[];
  // Free-form bag for future fields; the renderer only relies on the
  // typed members above.
  [key: string]: unknown;
}

export interface GraphNode {
  id: number;
  label: string;
  node_type: string;
  metadata: GraphNodeMetadata;
}

export interface GraphEdge {
  id: number;
  source_node_id: number;
  target_node_id: number;
  relation_type: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  timestamp: string;
  project_id?: number;
  extra?: Record<string, unknown> | null;
}

export interface PersistedChatMessage {
  id: number;
  project_id: number;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  extra: Record<string, unknown> | null;
  created_at: string;
}

export interface CitationItem {
  paper_id: number;
  chunk_id: number;
  title: string;
  authors: string[];
  source: string;
  url: string;
  score: number;
  quote: string;
  quote_char_start: number;
  quote_char_end: number;
  citation_text: string;
  bibtex_key: string;
  bibtex: string;
}

export interface CitationResponse {
  project_id: number;
  claim: string;
  items: CitationItem[];
}

export interface IndexStatus {
  project_id: number;
  total_papers: number;
  indexed_papers: number;
  total_chunks: number;
  embedding_provider: string;
  embedding_model: string;
}

export type LlmProvider =
  | "none"
  | "ollama"
  | "openai"
  | "anthropic"
  | "google"
  | "kimi";

export interface RuntimeSettings {
  llm_provider: LlmProvider;

  ollama_host: string;
  ollama_model: string;
  ollama_embed_model: string;

  openai_api_key: string;
  openai_api_key__set: boolean;
  openai_model: string;
  openai_embed_model: string;

  anthropic_api_key: string;
  anthropic_api_key__set: boolean;
  anthropic_model: string;

  google_api_key: string;
  google_api_key__set: boolean;
  google_model: string;
  google_embed_model: string;

  kimi_api_key: string;
  kimi_api_key__set: boolean;
  kimi_model: string;
  kimi_base_url: string;
  kimi_embed_model: string;

  voyage_api_key: string;
  voyage_api_key__set: boolean;
  voyage_model: string;

  semantic_scholar_api_key: string;
  semantic_scholar_api_key__set: boolean;
  ieee_api_key: string;
  ieee_api_key__set: boolean;
}
