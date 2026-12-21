"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Search,
  FileDown,
  Upload,
  ExternalLink,
  Link2,
  Loader2,
  Telescope,
  RefreshCw,
  Wand2,
} from "lucide-react";
import { ApiError, api } from "@/lib/api";
import type { Paper, ResearchProgress, SearchHit } from "@/types";
import * as XLSX from "xlsx";

interface ResultsViewProps {
  projectId: number | null;
  progress?: ResearchProgress | null;
}

export function ResultsView({ projectId, progress }: ResultsViewProps) {
  const router = useRouter();
  const [papers, setPapers] = useState<Paper[]>([]);
  const [papersLoading, setPapersLoading] = useState(false);
  const [papersError, setPapersError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const loadPapers = useCallback(async () => {
    if (!projectId) return;
    setPapersLoading(true);
    setPapersError(null);
    try {
      const data = await api.papers.list(projectId);
      setPapers(data);
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : "Could not load papers";
      setPapersError(msg);
      setPapers([]);
    } finally {
      setPapersLoading(false);
    }
  }, [projectId]);

  // Refetch on project switch *and* whenever the background fetcher reports
  // a new paper count, so the table mirrors the progress bar live.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadPapers();
  }, [loadPapers, progress?.papers_fetched, progress?.status]);

  useEffect(() => {
    if (!projectId || search.trim().length < 3) {
      setHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void api.library
        .search(projectId, search.trim())
        .then(setHits)
        .catch(() => setHits([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [projectId, search]);

  const openPaper = (paper: Paper) => {
    router.push(`/papers/${paper.id}`);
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

  const handleImport = async () => {
    if (!projectId) return;
    const url = importUrl.trim();
    if (!url) return;
    setImporting(true);
    setImportError(null);
    try {
      await api.papers.importFromUrl(projectId, url);
      setImportUrl("");
      await loadPapers();
    } catch (e) {
      const msg =
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Import failed";
      setImportError(msg);
    } finally {
      setImporting(false);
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
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 text-center text-muted-foreground">
        Start a research query to see fetched papers here.
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col p-6">
      {progress &&
      (progress.status === "processing" ||
        progress.status === "pending" ||
        (progress.papers_target > 0 && progress.papers_fetched < progress.papers_target)) ? (
        <FetchProgressBar progress={progress} />
      ) : null}

      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold">All Publications</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadPapers()}
            disabled={papersLoading}
          >
            <RefreshCw className={`mr-1 h-4 w-4 ${papersLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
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

      <div className="mb-4 rounded-lg border bg-card/50 p-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
          <Link2 className="h-3.5 w-3.5" />
          Import a paper by arXiv URL/ID or PDF link — the assistant will analyze it end-to-end.
        </div>
        <div className="flex gap-2">
          <Input
            value={importUrl}
            onChange={(e) => setImportUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleImport();
              }
            }}
            placeholder="https://arxiv.org/abs/2103.00020  ·  2401.12345  ·  https://example.org/paper.pdf"
            disabled={importing || !projectId}
            className="flex-1"
          />
          <Button onClick={handleImport} disabled={importing || !importUrl.trim() || !projectId}>
            {importing ? (
              <Loader2 className="h-4 w-4 mr-1 animate-spin" />
            ) : (
              <Wand2 className="h-4 w-4 mr-1" />
            )}
            Import & Analyze
          </Button>
        </div>
        {importError ? (
          <div className="mt-2 text-xs text-destructive">{importError}</div>
        ) : null}
      </div>

      <div className="flex gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search indexed text..."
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

      {hits.length > 0 ? (
        <div className="mb-4 rounded-lg border bg-card">
          {hits.map((hit) => (
            <button
              key={`${hit.passage_id}-${hit.page}`}
              type="button"
              className="flex w-full flex-col gap-1 border-b px-4 py-3 text-left last:border-b-0 hover:bg-muted/40"
              onClick={() => router.push(`/papers/${hit.paper_id}?page=${hit.page}`)}
            >
              <span className="text-sm font-medium">{hit.title}</span>
              <span className="text-xs text-muted-foreground">
                Page {hit.page} · {hit.why}
              </span>
              <span className="text-sm">{hit.excerpt}</span>
            </button>
          ))}
        </div>
      ) : null}

      {papersError ? (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {papersError}{" "}
          <button
            type="button"
            className="font-medium underline underline-offset-4 hover:no-underline"
            onClick={() => void loadPapers()}
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40%]">Title</TableHead>
              <TableHead>Authors</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-[120px]">Actions</TableHead>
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
                <TableCell>
                  <div className="flex flex-col gap-1">
                    <AnalysisPill status={paper.analysis_status} />
                    {paper.ingest_status ? (
                      <span className="text-[11px] text-muted-foreground">{paper.ingest_status}</span>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-1">
                    <Link
                      href={`/papers/${paper.id}`}
                      className={cn(
                        buttonVariants({ variant: "ghost", size: "icon" }),
                        "h-7 w-7",
                      )}
                      title="Open in Deep Read"
                    >
                      <Telescope className="h-3.5 w-3.5" />
                    </Link>
                    {paper.url && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="Open source"
                        onClick={() => window.open(paper.url, "_blank")}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {filteredPapers.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-12 text-center text-muted-foreground">
                  {papersLoading ? (
                    "Loading papers…"
                  ) : papers.length === 0 ? (
                    <>
                      No papers yet. The fetch can take a moment — use <strong>Refresh</strong> above, or reopen
                      this project from the sidebar once the run finishes.
                    </>
                  ) : (
                    "No papers match your filters."
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function AnalysisPill({ status }: { status?: string }) {
  if (!status || status === "pending")
    return (
      <Badge variant="outline" className="text-[10px]">Queued</Badge>
    );
  if (status === "analyzing")
    return (
      <Badge variant="outline" className="gap-1 text-[10px] border-primary/40 text-primary">
        <Loader2 className="h-2.5 w-2.5 animate-spin" /> Analyzing
      </Badge>
    );
  if (status === "ready")
    return (
      <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
        Ready
      </Badge>
    );
  if (status === "partial")
    return (
      <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300">
        Partial
      </Badge>
    );
  return (
    <Badge variant="outline" className="text-[10px] border-destructive/40 text-destructive">
      Failed
    </Badge>
  );
}

function FetchProgressBar({ progress }: { progress: ResearchProgress }) {
  const target = Math.max(progress.papers_target || 1, 1);
  const fetched = progress.papers_fetched ?? 0;
  const percent = Math.min(100, Math.round((fetched / target) * 100));
  const done = progress.status === "completed";
  return (
    <div className="mb-5 rounded-lg border border-primary/30 bg-primary/[0.04] p-4">
      <div className="flex items-center gap-3">
        {done ? (
          <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            Done — {fetched} papers fetched
          </span>
        ) : (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span className="text-sm font-medium">Fetching papers…</span>
          </>
        )}
        <span className="ml-auto font-mono text-xs text-muted-foreground">
          {fetched} / {target} · {percent}%
        </span>
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full transition-[width] duration-500 ${
            done ? "bg-emerald-500" : "bg-primary"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Papers stream in from arXiv, Semantic Scholar, IEEE and Hugging Face Daily Papers — they
        appear in the table below as they arrive. Indexing happens after fetching is done.
      </p>
    </div>
  );
}
