"use client";

import { useState, useEffect, useCallback } from "react";
import { Sidebar } from "@/components/sidebar";
import { ChatView } from "@/components/chat-view";
import { ResultsView } from "@/components/results-view";
import { InsightsView } from "@/components/insights-view";
import { KnowledgeGraph } from "@/components/knowledge-graph";
import { api } from "@/lib/api";
import type { ChatMessage, ResearchProject } from "@/types";

type Tab = "chat" | "results" | "insights" | "graph";

export default function Home() {
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [activeProject, setActiveProject] = useState<ResearchProject | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>("chat");
  const [isLoading, setIsLoading] = useState(false);

  const loadProjects = useCallback(async () => {
    try {
      const data = await api.research.list();
      setProjects(data);
    } catch {
      /* empty */
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleNewProject = () => {
    setActiveProject(null);
    setMessages([]);
    setActiveTab("chat");
  };

  const handleSelectProject = async (id: number) => {
    try {
      const project = await api.research.get(id);
      setActiveProject(project);
      setMessages([
        {
          id: `user-${project.id}`,
          role: "user",
          content: project.query,
          timestamp: project.created_at,
        },
        {
          id: `assistant-${project.id}`,
          role: "assistant",
          content: buildAssistantMessage(project),
          timestamp: project.created_at,
          project_id: project.id,
        },
      ]);
      setActiveTab("chat");
    } catch {
      /* empty */
    }
  };

  const handleSendMessage = async (message: string) => {
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: message,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);

    try {
      const project = await api.research.create(message);
      setActiveProject(project);
      loadProjects();

      const assistantMsg: ChatMessage = {
        id: `assistant-${project.id}`,
        role: "assistant",
        content: buildAssistantMessage(project),
        timestamp: new Date().toISOString(),
        project_id: project.id,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (e) {
      const errorMsg: ChatMessage = {
        id: `error-${Date.now()}`,
        role: "assistant",
        content: `Something went wrong: ${e instanceof Error ? e.message : "Unknown error"}. Make sure the backend is running and Ollama is available.`,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleClarify = async (answers: Record<string, string>) => {
    if (!activeProject) return;
    setIsLoading(true);

    const userMsg: ChatMessage = {
      id: `clarify-user-${Date.now()}`,
      role: "user",
      content: Object.values(answers).join("\n"),
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const project = await api.research.clarify(activeProject.id, answers);
      setActiveProject(project);

      const assistantMsg: ChatMessage = {
        id: `clarify-assistant-${Date.now()}`,
        role: "assistant",
        content: buildAssistantMessage(project),
        timestamp: new Date().toISOString(),
        project_id: project.id,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (e) {
      const errorMsg: ChatMessage = {
        id: `error-${Date.now()}`,
        role: "assistant",
        content: `Clarification failed: ${e instanceof Error ? e.message : "Unknown error"}`,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "chat", label: "Chat" },
    { id: "results", label: "Results" },
    { id: "insights", label: "Insights" },
    { id: "graph", label: "Knowledge Graph" },
  ];

  return (
    <div className="flex h-full">
      <Sidebar
        projects={projects}
        activeProjectId={activeProject?.id ?? null}
        onSelectProject={handleSelectProject}
        onNewProject={handleNewProject}
      />

      <main className="flex-1 flex flex-col min-w-0">
        <nav className="border-b px-6 flex items-center gap-6 h-12 shrink-0">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`text-sm font-medium py-3 border-b-2 transition-colors ${
                activeTab === tab.id
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === "chat" && (
          <ChatView
            project={activeProject}
            messages={messages}
            onSendMessage={handleSendMessage}
            onClarify={handleClarify}
            isLoading={isLoading}
          />
        )}
        {activeTab === "results" && <ResultsView projectId={activeProject?.id ?? null} />}
        {activeTab === "insights" && <InsightsView projectId={activeProject?.id ?? null} />}
        {activeTab === "graph" && <KnowledgeGraph projectId={activeProject?.id ?? null} />}
      </main>
    </div>
  );
}

function buildAssistantMessage(project: ResearchProject): string {
  if (project.status === "clarification_needed") {
    return "I need some clarification to better understand your research focus. Please answer the questions below.";
  }

  const lines = ["Research analysis complete!\n"];

  if (project.keywords.length > 0) {
    lines.push(`**Keywords extracted:** ${project.keywords.join(", ")}\n`);
  }

  lines.push(
    "I've fetched relevant papers from ArXiv, Semantic Scholar, and IEEE. " +
    "Switch to the **Results** tab to browse them, or go to **Insights** to generate AI summaries. " +
    "You can also build a **Knowledge Graph** to visualize concept relationships."
  );

  return lines.join("\n");
}
