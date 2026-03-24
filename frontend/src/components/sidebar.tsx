"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  MessageSquare,
  Plus,
  FlaskConical,
} from "lucide-react";
import type { ResearchProject } from "@/types";

interface SidebarProps {
  projects: ResearchProject[];
  activeProjectId: number | null;
  onSelectProject: (id: number) => void;
  onNewProject: () => void;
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

export function Sidebar({ projects, activeProjectId, onSelectProject, onNewProject }: SidebarProps) {
  const groups = groupByDate(projects);

  return (
    <aside className="w-64 border-r bg-card flex flex-col h-full shrink-0">
      <div className="p-4 flex items-center gap-2 font-semibold text-lg">
        <FlaskConical className="h-5 w-5" />
        Resona
      </div>
      <div className="px-3 pb-3">
        <Button onClick={onNewProject} className="w-full justify-start gap-2" size="sm">
          <Plus className="h-4 w-4" />
          New Analysis
        </Button>
      </div>
      <Separator />
      <ScrollArea className="flex-1">
        <div className="p-2">
          {groups.map((group) => (
            <div key={group.label} className="mb-4">
              <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{group.label}</p>
              {group.items.map((project) => (
                <button
                  key={project.id}
                  onClick={() => onSelectProject(project.id)}
                  className={`w-full text-left px-2 py-1.5 rounded-md text-sm flex items-center gap-2 hover:bg-accent transition-colors truncate ${
                    activeProjectId === project.id ? "bg-accent" : ""
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{project.query.slice(0, 40)}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </ScrollArea>
    </aside>
  );
}
