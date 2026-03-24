"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import {
  Search,
  Filter,
  FileDown,
  Upload,
  ExternalLink,
  Trash2,
  MessageSquarePlus,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Annotation, Paper } from "@/types";
import * as XLSX from "xlsx";

const HIGHLIGHT_COLORS = [
  { value: "yellow", label: "Definition", className: "bg-yellow-100 text-yellow-800 border-yellow-300" },
  { value: "blue", label: "Math", className: "bg-blue-100 text-blue-800 border-blue-300" },
  { value: "green", label: "Benchmark", className: "bg-green-100 text-green-800 border-green-300" },
  { value: "red", label: "Open Problem", className: "bg-red-100 text-red-800 border-red-300" },
] as const;

interface ResultsViewProps {
  projectId: number | null;
}

export function ResultsView({ projectId }: ResultsViewProps) {
  const [papers, setPapers] = useState<Paper[]>([]);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [selectedPaper, setSelectedPaper] = useState<Paper | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [newAnnotation, setNewAnnotation] = useState<{
    text: string;
    tag: string;
    comment: string;
    highlight_color: "yellow" | "blue" | "green" | "red";
  }>({ text: "", tag: "", comment: "", highlight_color: "yellow" });

  const loadPapers = useCallback(async () => {
    if (!projectId) return;
    try {
      const data = await api.papers.list(projectId);
      setPapers(data);
    } catch {
      /* empty */
    }
  }, [projectId]);

  useEffect(() => {
    loadPapers();
  }, [loadPapers]);

  const loadAnnotations = async (paperId: number) => {
    try {
      const data = await api.annotations.list(paperId);
      setAnnotations(data);
    } catch {
      /* empty */
    }
  };

  const openPaper = (paper: Paper) => {
    setSelectedPaper(paper);
    loadAnnotations(paper.id);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!projectId || !e.target.files?.[0]) return;
    try {
      await api.papers.upload(projectId, e.target.files[0]);
      loadPapers();
    } catch {
      /* empty */
    }
  };

  const handleAddAnnotation = async () => {
    if (!selectedPaper) return;
    try {
      await api.annotations.create(selectedPaper.id, newAnnotation);
      setNewAnnotation({ text: "", tag: "", comment: "", highlight_color: "yellow" });
      loadAnnotations(selectedPaper.id);
    } catch {
      /* empty */
    }
  };

  const handleDeleteAnnotation = async (id: number) => {
    try {
      await api.annotations.delete(id);
      if (selectedPaper) loadAnnotations(selectedPaper.id);
    } catch {
      /* empty */
    }
  };

  const handleExport = () => {
    const data = filteredPapers.map((p) => ({
      Title: p.title,
      Authors: p.authors.join(", "),
      Source: p.source,
      Category: p.category,
      URL: p.url,
      Abstract: p.abstract,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Papers");
    XLSX.writeFile(wb, "resona-papers.xlsx");
  };

  const filteredPapers = papers.filter((p) => {
    const matchesSearch =
      !search ||
      p.title.toLowerCase().includes(search.toLowerCase()) ||
      p.authors.some((a) => a.toLowerCase().includes(search.toLowerCase()));
    const matchesSource = sourceFilter === "all" || p.source === sourceFilter;
    return matchesSearch && matchesSource;
  });

  const sources = ["all", ...new Set(papers.map((p) => p.source))];

  if (!projectId) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        Start a research query to see results here.
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold">All Publications</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => document.getElementById("file-upload")?.click()}>
            <Upload className="h-4 w-4 mr-1" />
            Upload
          </Button>
          <input id="file-upload" type="file" className="hidden" accept=".pdf,.bib" onChange={handleUpload} />
          <Button variant="outline" size="sm" onClick={handleExport}>
            <FileDown className="h-4 w-4 mr-1" />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="flex gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search papers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex gap-1">
          {sources.map((s) => (
            <Button
              key={s}
              variant={sourceFilter === s ? "default" : "outline"}
              size="sm"
              onClick={() => setSourceFilter(s)}
              className="capitalize"
            >
              {s === "all" ? "All" : s}
            </Button>
          ))}
        </div>
      </div>

      <div className="border rounded-lg flex-1 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40%]">Title</TableHead>
              <TableHead>Authors</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="w-[80px]">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredPapers.map((paper) => (
              <TableRow key={paper.id} className="cursor-pointer" onClick={() => openPaper(paper)}>
                <TableCell className="font-medium">{paper.title}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {paper.authors.slice(0, 2).join(", ")}
                  {paper.authors.length > 2 && ` +${paper.authors.length - 2}`}
                </TableCell>
                <TableCell>
                  <Badge variant="secondary" className="capitalize">{paper.source}</Badge>
                </TableCell>
                <TableCell className="text-sm">{paper.category || "—"}</TableCell>
                <TableCell>
                  {paper.url && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(paper.url, "_blank");
                      }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {filteredPapers.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                  {papers.length === 0 ? "No papers found. Run a research query first." : "No papers match your filters."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!selectedPaper} onOpenChange={() => setSelectedPaper(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh]">
          {selectedPaper && (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg">{selectedPaper.title}</DialogTitle>
                <p className="text-sm text-muted-foreground">
                  {selectedPaper.authors.join(", ")}
                </p>
              </DialogHeader>
              <ScrollArea className="max-h-[50vh]">
                <div className="space-y-4 pr-4">
                  <div>
                    <h4 className="text-sm font-medium mb-1">Abstract</h4>
                    <p className="text-sm text-muted-foreground">{selectedPaper.abstract || "No abstract available."}</p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-sm font-medium">Annotations</h4>
                    </div>
                    <div className="space-y-2 mb-3">
                      {annotations.map((ann) => {
                        const color = HIGHLIGHT_COLORS.find((c) => c.value === ann.highlight_color);
                        return (
                          <div key={ann.id} className={`p-2 rounded border text-sm ${color?.className || ""}`}>
                            <div className="flex justify-between">
                              <Badge variant="outline" className="text-xs">{ann.tag || ann.highlight_color}</Badge>
                              <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => handleDeleteAnnotation(ann.id)}>
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                            {ann.text && <p className="mt-1">{ann.text}</p>}
                            {ann.comment && <p className="mt-1 italic">{ann.comment}</p>}
                          </div>
                        );
                      })}
                    </div>

                    <div className="space-y-2 border rounded-lg p-3">
                      <div className="flex gap-2">
                        {HIGHLIGHT_COLORS.map((c) => (
                          <Button
                            key={c.value}
                            variant={newAnnotation.highlight_color === c.value ? "default" : "outline"}
                            size="sm"
                            onClick={() => setNewAnnotation((prev) => ({ ...prev, highlight_color: c.value as "yellow" | "blue" | "green" | "red" }))}
                            className="text-xs"
                          >
                            {c.label}
                          </Button>
                        ))}
                      </div>
                      <Input
                        placeholder="Tag (e.g. Theorem, New Benchmark)"
                        value={newAnnotation.tag}
                        onChange={(e) => setNewAnnotation((prev) => ({ ...prev, tag: e.target.value }))}
                      />
                      <Textarea
                        placeholder="Highlighted text"
                        value={newAnnotation.text}
                        onChange={(e) => setNewAnnotation((prev) => ({ ...prev, text: e.target.value }))}
                        rows={2}
                      />
                      <Textarea
                        placeholder="Your comment"
                        value={newAnnotation.comment}
                        onChange={(e) => setNewAnnotation((prev) => ({ ...prev, comment: e.target.value }))}
                        rows={2}
                      />
                      <Button size="sm" onClick={handleAddAnnotation}>
                        <MessageSquarePlus className="h-3.5 w-3.5 mr-1" />
                        Add Annotation
                      </Button>
                    </div>
                  </div>
                </div>
              </ScrollArea>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
