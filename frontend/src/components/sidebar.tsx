"use client";

import { useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { MessageSquare, Plus, Trash2 } from "lucide-react";
import type { ResearchProject } from "@/types";

interface SidebarProps {
  projects: ResearchProject[];
  activeProjectId: number | null;
  onSelectProject: (id: number) => void;
  onNewProject: () => void;
  onDeleteProject?: (id: number) => void;
}

function dedupeProjects(projects: ResearchProject[]): ResearchProject[] {
  // The backend used to spawn a new project per chat message; older DBs may
  // have duplicates that all share the same query text. Keep the most recent
  // one so the sidebar matches what the user actually has.
  const seen = new Map<string, ResearchProject>();
  for (const p of projects) {
    const key = (p.query || "").trim().toLowerCase().slice(0, 200);
    const existing = seen.get(key);
    if (!existing || new Date(p.created_at) > new Date(existing.created_at)) {
      seen.set(key, p);
    }
  }
  return [...seen.values()].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

function groupByDate(projects: ResearchProject[]) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);

  const groups: { label: string; items: ResearchProject[] }[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Earlier", items: [] },
  ];

  for (const p of projects) {
    const d = new Date(p.created_at);
    if (d >= today) groups[0].items.push(p);
    else if (d >= yesterday) groups[1].items.push(p);
    else groups[2].items.push(p);
  }

  return groups.filter((g) => g.items.length > 0);
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function Sidebar({
  projects,
  activeProjectId,
  onSelectProject,
  onNewProject,
  onDeleteProject,
}: SidebarProps) {
  const cleaned = dedupeProjects(projects);
  const groups = groupByDate(cleaned);
  const [pendingDelete, setPendingDelete] = useState<number | null>(null);

  return (
    <aside className="flex h-full min-h-0 w-64 shrink-0 flex-col border-r bg-card">
      <div className="p-4 flex items-center gap-2 font-semibold text-lg">
        <Image
          src="resona.svg"
          alt="Resona"
          width={24}
          height={24}
          priority
        />
        Resona
      </div>
      <div className="px-3 pb-3">
        <Button onClick={onNewProject} className="w-full justify-start gap-2" size="sm">
          <Plus className="h-4 w-4" />
          New Analysis
        </Button>
      </div>
      <Separator />
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-2">
          {groups.length === 0 ? (
            <p className="px-2 py-4 text-xs text-muted-foreground">
              No projects yet — start one above.
            </p>
          ) : null}
          {groups.map((group) => (
            <div key={group.label} className="mb-4">
              <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{group.label}</p>
              {group.items.map((project) => {
                const active = activeProjectId === project.id;
                return (
                  <div
                    key={project.id}
                    className={`group/row relative flex items-start gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
                      active ? "bg-accent" : "hover:bg-accent/70"
                    }`}
                  >
                    <button
                      onClick={() => onSelectProject(project.id)}
                      className="flex flex-1 min-w-0 items-start gap-2 text-left"
                      title={project.query}
                    >
                      <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{project.query.slice(0, 64)}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {formatTime(project.created_at)}
                        </span>
                      </span>
                    </button>
                    {onDeleteProject ? (
                      pendingDelete === project.id ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => {
                              onDeleteProject(project.id);
                              setPendingDelete(null);
                            }}
                          >
                            Delete
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-1.5 text-[11px]"
                            onClick={() => setPendingDelete(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label="Delete project"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDelete(project.id);
                          }}
                          className="opacity-0 transition-opacity group-hover/row:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                        </button>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </ScrollArea>
    </aside>
  );
}
