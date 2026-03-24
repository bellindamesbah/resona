export interface ResearchProject {
  id: number;
  query: string;
  keywords: string[];
  status: "pending" | "clarification_needed" | "processing" | "completed";
  clarification_questions: string[] | null;
  created_at: string;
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
  created_at: string;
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
  created_at: string;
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

export interface GraphNode {
  id: number;
  label: string;
  node_type: string;
  metadata: Record<string, unknown>;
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
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  project_id?: number;
}
