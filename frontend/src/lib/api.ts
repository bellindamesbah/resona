import type {
  AnalyzeReport,
  Annotation,
  CitationResponse,
  ClarificationAnswerItem,
  DeepReadResponse,
  GraphData,
  IndexStatus,
  Insight,
  Paper,
  PersistedChatMessage,
  SearchHit,
  ResearchProgress,
  ResearchProject,
  RuntimeSettings,
} from "@/types";

export const RESONA_API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

function describeError(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (typeof b.detail === "string") return b.detail;
    // FastAPI validation errors come as { detail: [{loc, msg, type}, ...] }
    if (Array.isArray(b.detail)) {
      return b.detail
        .map((d) => {
          if (d && typeof d === "object" && "msg" in d) {
            const dd = d as { loc?: unknown[]; msg?: string };
            const loc = Array.isArray(dd.loc) ? dd.loc.join(".") : "";
            return loc ? `${loc}: ${dd.msg}` : dd.msg;
          }
          return JSON.stringify(d);
        })
        .filter(Boolean)
        .join("; ");
    }
    if (typeof b.message === "string") return b.message;
  }
  return `HTTP ${status}`;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${RESONA_API_BASE}${path}`, {
      headers: { "Content-Type": "application/json", ...options?.headers },
      ...options,
    });
  } catch (e) {
    throw new ApiError(
      `Cannot reach backend at ${RESONA_API_BASE}. Is it running?`,
      0,
      { cause: e instanceof Error ? e.message : String(e) },
    );
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(describeError(body, res.status), res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  research: {
    create: (query: string, opts?: { maxPapers?: number; local?: boolean }) =>
      request<ResearchProject>("/api/research", {
        method: "POST",
        body: JSON.stringify({
          query,
          max_papers: opts?.maxPapers ?? 30,
          local: opts?.local ?? false,
        }),
      }),
    clarify: (
      id: number,
      answers: Record<string, ClarificationAnswerItem>,
      opts?: { maxPapers?: number },
    ) =>
      request<ResearchProject>(`/api/research/${id}/clarify`, {
        method: "POST",
        body: JSON.stringify({
          answers,
          max_papers: opts?.maxPapers,
        }),
      }),
    update: (id: number, patch: { keywords?: string[]; query?: string }) =>
      request<ResearchProject>(`/api/research/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    delete: (id: number) =>
      request<void>(`/api/research/${id}`, { method: "DELETE" }),
    get: (id: number) => request<ResearchProject>(`/api/research/${id}`),
    list: () => request<ResearchProject[]>("/api/research"),
    progress: (id: number) =>
      request<ResearchProgress>(`/api/research/${id}/progress`),
    listMessages: (id: number) =>
      request<PersistedChatMessage[]>(`/api/research/${id}/messages`),
    sendMessage: (id: number, content: string) =>
      request<PersistedChatMessage[]>(`/api/research/${id}/messages`, {
        method: "POST",
        body: JSON.stringify({ content }),
      }),
  },
  papers: {
    list: (projectId: number) =>
      request<Paper[]>(`/api/papers?project_id=${projectId}`),
    get: (id: number) => request<Paper>(`/api/papers/${id}`),
    upload: async (projectId: number, file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(
        `${RESONA_API_BASE}/api/papers/upload?project_id=${projectId}`,
        { method: "POST", body: formData }
      );
      if (!res.ok) throw new Error("Upload failed");
      return res.json() as Promise<Paper[]>;
    },
    delete: (id: number) =>
      request(`/api/papers/${id}`, { method: "DELETE" }),
    importFromUrl: (projectId: number, url: string) =>
      request<Paper>(`/api/papers/import`, {
        method: "POST",
        body: JSON.stringify({ project_id: projectId, url }),
      }),
    analyze: (id: number, force = false) =>
      request<AnalyzeReport>(`/api/papers/${id}/analyze?force=${force}`, {
        method: "POST",
      }),
    deep: (id: number, opts?: { chunks?: "preview" | "all" }) =>
      request<DeepReadResponse>(
        `/api/papers/${id}/deep?chunks=${opts?.chunks ?? "preview"}`,
      ),
  },
  library: {
    search: (projectId: number, q: string, loose = false) =>
      request<SearchHit[]>(
        `/api/projects/${projectId}/search?q=${encodeURIComponent(q)}${loose ? "&loose=true" : ""}`,
      ),
    pdfUrl: (paperId: number, page?: number) =>
      `${RESONA_API_BASE}/api/papers/${paperId}/pdf${page ? `#page=${page}` : ""}`,
    passages: (paperId: number, page?: number) =>
      request<{ id: number; page: number; kind: string; text: string }[]>(
        `/api/papers/${paperId}/passages${page ? `?page=${page}` : ""}`,
      ),
  },
  annotations: {
    list: (paperId: number) =>
      request<Annotation[]>(`/api/papers/${paperId}/annotations`),
    create: (paperId: number, data: Partial<Annotation>) =>
      request<Annotation>(`/api/papers/${paperId}/annotations`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Annotation>) =>
      request<Annotation>(`/api/annotations/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    delete: (id: number) =>
      request(`/api/annotations/${id}`, { method: "DELETE" }),
    autoGenerate: (
      paperId: number,
      opts?: { maxAnnotations?: number; replaceExisting?: boolean },
    ) =>
      request<Annotation[]>(`/api/papers/${paperId}/annotations/auto`, {
        method: "POST",
        body: JSON.stringify({
          max_annotations: opts?.maxAnnotations ?? 8,
          replace_existing: opts?.replaceExisting ?? true,
        }),
      }),
  },
  insights: {
    generate: (paperId: number) =>
      request<Insight>(`/api/papers/${paperId}/insights`, { method: "POST" }),
    get: (paperId: number) =>
      request<Insight | null>(`/api/papers/${paperId}/insights`),
    batchGenerate: (projectId: number) =>
      request<Insight[]>(`/api/projects/${projectId}/insights`, {
        method: "POST",
      }),
  },
  graph: {
    get: (projectId: number) =>
      request<GraphData>(`/api/projects/${projectId}/graph`),
    generate: (projectId: number) =>
      request<GraphData>(`/api/projects/${projectId}/graph/generate`, {
        method: "POST",
      }),
  },
  citations: {
    indexStatus: (projectId: number) =>
      request<IndexStatus>(`/api/projects/${projectId}/index`),
    runIndex: (projectId: number, wait = false) =>
      request<{ project_id: number; results: { paper_id: number; chunks_indexed: number; skipped_reason: string | null }[] }>(
        `/api/projects/${projectId}/index?wait=${wait}`,
        { method: "POST" },
      ),
    generate: (
      projectId: number,
      claim: string,
      opts?: { topK?: number; minScore?: number },
    ) =>
      request<CitationResponse>(`/api/projects/${projectId}/citations`, {
        method: "POST",
        body: JSON.stringify({
          claim,
          top_k: opts?.topK ?? 5,
          min_score: opts?.minScore ?? 0,
        }),
      }),
  },
  settings: {
    get: () => request<RuntimeSettings>("/api/settings"),
    update: (patch: Partial<Record<keyof RuntimeSettings, string>>) =>
      request<RuntimeSettings>("/api/settings", {
        method: "PUT",
        body: JSON.stringify(patch),
      }),
  },
  system: {
    info: () =>
      request<{
        database_url: string;
        database_path: string | null;
        database_size_bytes: number | null;
        project_count: number;
        paper_count: number;
        annotation_count: number;
        chunk_count: number;
        insight_count: number;
        message_count: number;
      }>("/api/system/info"),
    shutdown: (purge: boolean) =>
      request<{
        status: string;
        purge: boolean;
        grace_seconds: number;
        snapshot: Record<string, number | boolean>;
      }>("/api/system/shutdown", {
        method: "POST",
        body: JSON.stringify({ purge, confirm: true }),
      }),
  },
};
