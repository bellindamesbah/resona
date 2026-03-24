import type { Annotation, GraphData, Insight, Paper, ResearchProject } from "@/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(error.detail || res.statusText);
  }
  return res.json();
}

export const api = {
  research: {
    create: (query: string) =>
      request<ResearchProject>("/api/research", {
        method: "POST",
        body: JSON.stringify({ query }),
      }),
    clarify: (id: number, answers: Record<string, string>) =>
      request<ResearchProject>(`/api/research/${id}/clarify`, {
        method: "POST",
        body: JSON.stringify({ answers }),
      }),
    get: (id: number) => request<ResearchProject>(`/api/research/${id}`),
    list: () => request<ResearchProject[]>("/api/research"),
  },
  papers: {
    list: (projectId: number) =>
      request<Paper[]>(`/api/papers?project_id=${projectId}`),
    get: (id: number) => request<Paper>(`/api/papers/${id}`),
    upload: async (projectId: number, file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(
        `${API_BASE}/api/papers/upload?project_id=${projectId}`,
        { method: "POST", body: formData }
      );
      if (!res.ok) throw new Error("Upload failed");
      return res.json() as Promise<Paper[]>;
    },
    delete: (id: number) =>
      request(`/api/papers/${id}`, { method: "DELETE" }),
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
};
