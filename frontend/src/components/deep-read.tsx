"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError, RESONA_API_BASE, api } from "@/lib/api";
import type {
  Annotation,
  DeepReadAnnotation,
  DeepReadResponse,
  PaperAnalysisStatus,
} from "@/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calculator,
  CheckCircle2,
  ExternalLink,
  FileText,
  Layers,
  Lightbulb,
  Loader2,
  NotebookPen,
  Plus,
  Quote,
  RefreshCcw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";

interface DeepReadProps {
  paperId: number;
  initialPage?: number;
}

const POLL_MS = 2500;

const COLOR_BG: Record<string, string> = {
  yellow:
    "border-yellow-300 bg-yellow-100 text-yellow-900 dark:border-yellow-700 dark:bg-yellow-950/70 dark:text-yellow-100",
  blue: "border-blue-300 bg-blue-100 text-blue-900 dark:border-blue-700 dark:bg-blue-950/70 dark:text-blue-100",
  green:
    "border-green-300 bg-green-100 text-green-900 dark:border-green-700 dark:bg-green-950/70 dark:text-green-100",
  red: "border-red-300 bg-red-100 text-red-900 dark:border-red-800 dark:bg-red-950/70 dark:text-red-100",
};

const HIGHLIGHT_INLINE: Record<string, string> = {
  yellow:
    "bg-yellow-200/70 text-yellow-900 dark:bg-yellow-500/30 dark:text-yellow-50 ring-1 ring-yellow-400/50 rounded px-0.5",
  blue: "bg-blue-200/70 text-blue-900 dark:bg-blue-500/30 dark:text-blue-50 ring-1 ring-blue-400/50 rounded px-0.5",
  green:
    "bg-green-200/70 text-green-900 dark:bg-green-500/30 dark:text-green-50 ring-1 ring-green-400/50 rounded px-0.5",
  red: "bg-red-200/70 text-red-900 dark:bg-red-500/30 dark:text-red-50 ring-1 ring-red-400/50 rounded px-0.5",
};

const COLOR_LABEL: Record<string, string> = {
  yellow: "Definition / Concept",
  blue: "Method / Math",
  green: "Result / Benchmark",
  red: "Open problem / Limitation",
};

type CenterTab = "reader" | "notes" | "pdf";

export function DeepRead({ paperId, initialPage = 1 }: DeepReadProps) {
  const [data, setData] = useState<DeepReadResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [annotating, setAnnotating] = useState(false);
  const [annotateError, setAnnotateError] = useState<string | null>(null);
  const [tab, setTab] = useState<CenterTab>(initialPage > 1 ? "pdf" : "reader");
  const [chunkSearch, setChunkSearch] = useState("");
  const [allAnnotations, setAllAnnotations] = useState<Annotation[]>([]);
  const chunkRefs = useRef(new Map<number, HTMLElement>());

  const status: PaperAnalysisStatus | undefined = data?.paper.analysis_status;
  const isAnalyzing =
    running || status === "analyzing" || status === "pending" || (data === null && error === null);

  const load = useCallback(async () => {
    try {
      const res = await api.papers.deep(paperId, { chunks: "all" });
      setData(res);
      setError(null);
    } catch (e) {
      const msg =
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Failed to load";
      setError(msg);
    }
  }, [paperId]);

  const loadAnnotations = useCallback(async () => {
    try {
      const res = await api.annotations.list(paperId);
      setAllAnnotations(res);
    } catch {
      /* show via deep response instead */
    }
  }, [paperId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadAnnotations();
  }, [load, loadAnnotations]);

  // Live-poll while analysis is mid-flight.
  useEffect(() => {
    if (!data) return;
    if (status === "ready" || status === "failed" || status === "partial") return;
    const t = setInterval(() => {
      void load();
      void loadAnnotations();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [data, status, load, loadAnnotations]);

  const triggerAnalyze = async (force = false) => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      await api.papers.analyze(paperId, force);
      await load();
      await loadAnnotations();
    } catch (e) {
      const msg =
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Analyze failed";
      setError(msg);
    } finally {
      setRunning(false);
    }
  };

  const triggerAutoAnnotate = async () => {
    if (annotating) return;
    setAnnotating(true);
    setAnnotateError(null);
    try {
      await api.annotations.autoGenerate(paperId, { maxAnnotations: 8, replaceExisting: true });
      await Promise.all([load(), loadAnnotations()]);
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : "Could not generate annotations";
      setAnnotateError(msg);
    } finally {
      setAnnotating(false);
    }
  };

  const annotationsByColor = useMemo(() => {
    const groups: Record<string, DeepReadAnnotation[]> = {
      yellow: [],
      blue: [],
      green: [],
      red: [],
    };
    for (const a of data?.annotations ?? []) {
      (groups[a.highlight_color] ??= []).push(a);
    }
    return groups;
  }, [data]);

  const filteredChunks = useMemo(() => {
    const all = data?.chunks_preview ?? [];
    const q = chunkSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter((c) => c.text.toLowerCase().includes(q));
  }, [data, chunkSearch]);

  const scrollToChunk = (idx: number) => {
    setTab("reader");
    requestAnimationFrame(() => {
      const el = chunkRefs.current.get(idx);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  if (!data && error) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-muted-foreground">
        <div>
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-destructive" />
          {error}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading workspace…
      </div>
    );
  }

  const { paper, insight, chunk_count, raw_content_chars, has_pdf } = data;

  return (
    <div className="grid h-full min-h-0 grid-cols-12">
      {/* ───────────────────────── LEFT — Sources rail ───────────────────────── */}
      <aside className="col-span-12 lg:col-span-3 xl:col-span-3 min-h-0 border-r bg-muted/20 flex flex-col">
        <SourcesRail
          paper={paper}
          status={status}
          chunkCount={chunk_count}
          rawChars={raw_content_chars}
          hasPdf={has_pdf}
          chunks={filteredChunks}
          chunkSearch={chunkSearch}
          onChunkSearch={setChunkSearch}
          onJump={scrollToChunk}
          running={running}
          isAnalyzing={isAnalyzing}
          onAnalyze={() => triggerAnalyze(status === "ready")}
        />
      </aside>

      {/* ───────────────────────── CENTER — Reader / Notes ───────────────────── */}
      <section className="col-span-12 lg:col-span-6 xl:col-span-6 min-h-0 flex flex-col bg-background">
        <CenterTabs tab={tab} onChange={setTab} notesCount={allAnnotations.length} hasPdf={has_pdf} />
        <div className="min-h-0 flex-1">
          {tab === "pdf" ? (
            has_pdf ? (
              <iframe
                title="Original PDF"
                className="h-full w-full bg-muted"
                src={`${RESONA_API_BASE}/api/papers/${paperId}/pdf#page=${initialPage}`}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
                No stored PDF for this paper.
              </div>
            )
          ) : tab === "reader" ? (
            <Reader
              paper={paper}
              chunks={data.chunks_preview}
              annotations={data.annotations}
              chunkRefs={chunkRefs}
              isAnalyzing={isAnalyzing}
            />
          ) : (
            <NotesPane
              paperId={paperId}
              annotations={allAnnotations}
              onChanged={loadAnnotations}
            />
          )}
        </div>
      </section>

      {/* ───────────────────────── RIGHT — Studio rail ───────────────────────── */}
      <aside className="col-span-12 lg:col-span-3 xl:col-span-3 min-h-0 border-l bg-muted/20 flex flex-col">
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-4 p-4">
            <StudioHeader
              onRunAnalysis={() => triggerAnalyze(status === "ready")}
              onAutoAnnotate={triggerAutoAnnotate}
              running={running || isAnalyzing}
              annotating={annotating}
              status={status}
            />
            {annotateError ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-xs text-destructive">
                {annotateError}
              </div>
            ) : null}

            <SummaryCard insight={insight} isAnalyzing={isAnalyzing} />

            <AnnotationGroups groupsByColor={annotationsByColor} />
          </div>
        </ScrollArea>
      </aside>
    </div>
  );
}

// =============================================================================
// LEFT — Sources rail
// =============================================================================

function SourcesRail({
  paper,
  status,
  chunkCount,
  rawChars,
  hasPdf,
  chunks,
  chunkSearch,
  onChunkSearch,
  onJump,
  running,
  isAnalyzing,
  onAnalyze,
}: {
  paper: DeepReadResponse["paper"];
  status?: PaperAnalysisStatus;
  chunkCount: number;
  rawChars: number;
  hasPdf: boolean;
  chunks: DeepReadResponse["chunks_preview"];
  chunkSearch: string;
  onChunkSearch: (v: string) => void;
  onJump: (idx: number) => void;
  running: boolean;
  isAnalyzing: boolean;
  onAnalyze: () => void;
}) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="p-4 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            <BookOpen className="h-3 w-3" />
            Source
          </div>
          <h2 className="text-sm font-semibold leading-snug">{paper.title}</h2>
          {paper.authors.length > 0 ? (
            <p className="text-xs text-muted-foreground line-clamp-3">
              {paper.authors.join(", ")}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Badge variant="secondary" className="capitalize text-[10px]">
              {paper.source}
            </Badge>
            {paper.category ? (
              <Badge variant="outline" className="text-[10px]">{paper.category}</Badge>
            ) : null}
            <StatusBadge status={status} />
          </div>
        </div>

        <Button
          size="sm"
          variant={status === "ready" ? "outline" : "default"}
          className="w-full"
          onClick={onAnalyze}
          disabled={running}
        >
          {running || isAnalyzing ? (
            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
          ) : status === "ready" ? (
            <RefreshCcw className="mr-1 h-3.5 w-3.5" />
          ) : (
            <Wand2 className="mr-1 h-3.5 w-3.5" />
          )}
          {status === "ready" ? "Re-run analysis" : "Run analysis"}
        </Button>

        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
          <Stat label="Chunks" value={chunkCount} icon={Layers} />
          <Stat label="Chars" value={rawChars} icon={FileText} />
        </div>

        <div className="flex flex-wrap gap-1">
          {paper.url ? (
            <a
              href={paper.url}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-7 text-xs flex-1 min-w-0",
              )}
            >
              Source <ExternalLink className="ml-1 h-3 w-3" />
            </a>
          ) : null}
          {hasPdf && paper.pdf_url ? (
            <a
              href={paper.pdf_url}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "h-7 text-xs flex-1 min-w-0",
              )}
            >
              PDF <ExternalLink className="ml-1 h-3 w-3" />
            </a>
          ) : null}
        </div>

        {paper.analysis_error ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/5 px-2 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mr-1 inline h-3 w-3" />
            {paper.analysis_error}
          </div>
        ) : null}

        <Separator />

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
            <Layers className="h-3 w-3" />
            Outline · {chunkCount} chunks
          </div>
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
            <Input
              value={chunkSearch}
              onChange={(e) => onChunkSearch(e.target.value)}
              placeholder="Find in source…"
              className="h-7 pl-7 text-xs"
            />
          </div>
          {chunks.length === 0 ? (
            <p className="text-[11px] italic text-muted-foreground">
              {chunkCount === 0
                ? "Source not chunked yet — run analysis to index it."
                : "No chunk matches your search."}
            </p>
          ) : (
            <ul className="space-y-1">
              {chunks.map((c) => (
                <li key={c.idx}>
                  <button
                    type="button"
                    onClick={() => onJump(c.idx)}
                    className="w-full text-left rounded-md border bg-card hover:bg-accent transition-colors px-2 py-1.5"
                  >
                    <div className="text-[10px] font-mono text-muted-foreground">
                      §{c.idx} · {c.char_start}–{c.char_end}
                    </div>
                    <p className="line-clamp-2 text-[11px] leading-snug">{c.text}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}

// =============================================================================
// CENTER — Reader / Notes tabs
// =============================================================================

function CenterTabs({
  tab,
  onChange,
  notesCount,
  hasPdf,
}: {
  tab: CenterTab;
  onChange: (t: CenterTab) => void;
  notesCount: number;
  hasPdf: boolean;
}) {
  return (
    <div className="flex items-center gap-1 border-b px-3 py-1 shrink-0">
      <TabButton active={tab === "reader"} onClick={() => onChange("reader")} icon={BookOpen}>
        Reader
      </TabButton>
      {hasPdf ? (
        <TabButton active={tab === "pdf"} onClick={() => onChange("pdf")} icon={FileText}>
          Original PDF
        </TabButton>
      ) : null}
      <TabButton active={tab === "notes"} onClick={() => onChange("notes")} icon={NotebookPen}>
        Notes
        {notesCount > 0 ? (
          <span className="ml-1.5 rounded-full bg-muted px-1.5 text-[10px] tabular-nums">
            {notesCount}
          </span>
        ) : null}
      </TabButton>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs transition-colors",
        active ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent",
      )}
    >
      <Icon className="h-3 w-3" />
      {children}
    </button>
  );
}

// ----- Reader (paper text + inline annotation highlights) -----

function Reader({
  paper,
  chunks,
  annotations,
  chunkRefs,
  isAnalyzing,
}: {
  paper: DeepReadResponse["paper"];
  chunks: DeepReadResponse["chunks_preview"];
  annotations: DeepReadAnnotation[];
  chunkRefs: React.MutableRefObject<Map<number, HTMLElement>>;
  isAnalyzing: boolean;
}) {
  // Sort longest-first so we don't highlight inside an already-highlighted span.
  const ordered = useMemo(
    () => [...annotations].sort((a, b) => (b.text?.length ?? 0) - (a.text?.length ?? 0)),
    [annotations],
  );

  return (
    <ScrollArea className="h-full">
      <article className="mx-auto w-full max-w-3xl space-y-6 px-6 py-6">
        <header className="space-y-1.5">
          <h1 className="text-xl font-semibold leading-snug">{paper.title}</h1>
          {paper.authors.length > 0 ? (
            <p className="text-xs text-muted-foreground">{paper.authors.join(", ")}</p>
          ) : null}
        </header>

        <section>
          <SectionHeading icon={FileText} title="Abstract" />
          <p className="mt-2 text-sm leading-relaxed text-foreground/90">
            {paper.abstract ? (
              renderHighlighted(paper.abstract, ordered)
            ) : (
              <span className="italic text-muted-foreground">No abstract available.</span>
            )}
          </p>
        </section>

        <Separator />

        <section className="space-y-4">
          <SectionHeading icon={BookOpen} title="Source content" />
          {chunks.length === 0 ? (
            <div className="rounded-md border border-dashed bg-muted/30 px-3 py-4 text-xs text-muted-foreground">
              {isAnalyzing
                ? "Downloading and chunking the paper now — this view will populate automatically."
                : "Nothing indexed yet. Run analysis to chunk and embed the source."}
            </div>
          ) : (
            <div className="space-y-5">
              {chunks.map((c) => (
                <div
                  key={c.idx}
                  ref={(el) => {
                    if (el) chunkRefs.current.set(c.idx, el);
                  }}
                  className="rounded-md border bg-card/60 px-4 py-3"
                >
                  <div className="text-[10px] font-mono text-muted-foreground mb-1.5">
                    §{c.idx} · chars {c.char_start}–{c.char_end}
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">
                    {renderHighlighted(c.text, ordered)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </article>
    </ScrollArea>
  );
}

// Wrap exact-match annotation quotes in colored spans. Greedy + longest-first
// so longer highlights win when two overlap. Falls back to plain text if no
// matches are found — never crashes the reader.
function renderHighlighted(
  text: string,
  annotations: DeepReadAnnotation[],
): React.ReactNode {
  if (!text) return text;
  if (annotations.length === 0) return text;

  type Hit = { start: number; end: number; color: string; tag: string };
  const hits: Hit[] = [];
  const taken: boolean[] = new Array(text.length).fill(false);

  for (const ann of annotations) {
    const needle = (ann.text || "").trim();
    if (needle.length < 6) continue; // avoid noisy short matches
    let from = 0;
    while (from < text.length) {
      const idx = text.indexOf(needle, from);
      if (idx === -1) break;
      const end = idx + needle.length;
      // Skip if any byte in the range is already taken.
      let conflict = false;
      for (let i = idx; i < end; i++) {
        if (taken[i]) {
          conflict = true;
          break;
        }
      }
      if (!conflict) {
        for (let i = idx; i < end; i++) taken[i] = true;
        hits.push({
          start: idx,
          end,
          color: ann.highlight_color,
          tag: ann.tag || COLOR_LABEL[ann.highlight_color] || "Note",
        });
      }
      from = end;
    }
  }

  if (hits.length === 0) return text;
  hits.sort((a, b) => a.start - b.start);

  const out: React.ReactNode[] = [];
  let cursor = 0;
  hits.forEach((h, i) => {
    if (cursor < h.start) out.push(text.slice(cursor, h.start));
    out.push(
      <mark
        key={`h-${i}`}
        title={h.tag}
        className={cn("not-italic", HIGHLIGHT_INLINE[h.color] ?? "")}
      >
        {text.slice(h.start, h.end)}
      </mark>,
    );
    cursor = h.end;
  });
  if (cursor < text.length) out.push(text.slice(cursor));
  return out;
}

// ----- Notes pane (manual + AI annotations, full CRUD) -----

function NotesPane({
  paperId,
  annotations,
  onChanged,
}: {
  paperId: number;
  annotations: Annotation[];
  onChanged: () => Promise<void> | void;
}) {
  const [draft, setDraft] = useState<{
    text: string;
    tag: string;
    comment: string;
    highlight_color: "yellow" | "blue" | "green" | "red";
  }>({ text: "", tag: "", comment: "", highlight_color: "yellow" });
  const [saving, setSaving] = useState(false);
  const formId = useId();

  const save = async () => {
    if (saving) return;
    if (!draft.text.trim() && !draft.comment.trim()) return;
    setSaving(true);
    try {
      await api.annotations.create(paperId, draft);
      setDraft({ text: "", tag: "", comment: "", highlight_color: "yellow" });
      await onChanged();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number) => {
    try {
      await api.annotations.delete(id);
      await onChanged();
    } catch {
      /* swallow */
    }
  };

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto w-full max-w-3xl space-y-5 px-6 py-6">
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2">
            <NotebookPen className="h-3.5 w-3.5" />
            <h3 className="text-sm font-medium">Add a note</h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["yellow", "blue", "green", "red"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDraft((d) => ({ ...d, highlight_color: c }))}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[10px] capitalize",
                  draft.highlight_color === c
                    ? cn("border-foreground", HIGHLIGHT_INLINE[c])
                    : "border-border text-muted-foreground hover:bg-accent",
                )}
              >
                {COLOR_LABEL[c]}
              </button>
            ))}
          </div>
          <Input
            placeholder="Tag (e.g. Theorem, New benchmark)"
            value={draft.tag}
            onChange={(e) => setDraft((d) => ({ ...d, tag: e.target.value }))}
            className="h-8 text-xs"
            id={`${formId}-tag`}
          />
          <Textarea
            placeholder="Verbatim quote from the paper (will get highlighted in the Reader)"
            value={draft.text}
            onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
            rows={2}
            className="text-xs"
          />
          <Textarea
            placeholder="Your note — why this matters"
            value={draft.comment}
            onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))}
            rows={2}
            className="text-xs"
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={save}
              disabled={saving || (!draft.text.trim() && !draft.comment.trim())}
            >
              {saving ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Plus className="h-3 w-3 mr-1" />}
              Save note
            </Button>
          </div>
        </Card>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{annotations.length}</span>
            note{annotations.length === 1 ? "" : "s"} on this paper
          </div>
          {annotations.length === 0 ? (
            <div className="rounded-md border border-dashed bg-muted/30 px-3 py-4 text-xs text-muted-foreground">
              No notes yet. Add one above, or let the assistant generate them with{" "}
              <strong>Auto-annotate</strong> in the Studio panel.
            </div>
          ) : (
            <ul className="space-y-2">
              {annotations.map((a) => (
                <li
                  key={a.id}
                  className={cn("rounded-md border px-3 py-2 text-sm", COLOR_BG[a.highlight_color] || "")}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Badge variant="outline" className="text-[10px]">
                        {a.tag || COLOR_LABEL[a.highlight_color] || a.highlight_color}
                      </Badge>
                      {a.auto_generated ? (
                        <span className="text-[10px] inline-flex items-center gap-1 opacity-90">
                          <Sparkles className="h-3 w-3" /> AI
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(a.id)}
                      className="opacity-60 hover:opacity-100"
                      title="Delete"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  {a.text ? <p className="leading-snug">{a.text}</p> : null}
                  {a.comment ? <p className="mt-1 text-xs italic opacity-90">{a.comment}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}

// =============================================================================
// RIGHT — Studio rail (AI artifacts)
// =============================================================================

function StudioHeader({
  onRunAnalysis,
  onAutoAnnotate,
  running,
  annotating,
  status,
}: {
  onRunAnalysis: () => void;
  onAutoAnnotate: () => void;
  running: boolean;
  annotating: boolean;
  status?: PaperAnalysisStatus;
}) {
  return (
    <Card className="p-3 space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <Sparkles className="h-3.5 w-3.5" />
        Studio
      </div>
      <p className="text-[11px] text-muted-foreground leading-relaxed">
        AI artifacts grounded in the source. Re-run analysis to refresh chunks, summary and
        annotations together — or just regenerate the highlights.
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant={status === "ready" ? "outline" : "default"}
          className="flex-1 min-w-0"
          onClick={onRunAnalysis}
          disabled={running}
        >
          {running ? (
            <Loader2 className="h-3 w-3 mr-1 animate-spin" />
          ) : status === "ready" ? (
            <RefreshCcw className="h-3 w-3 mr-1" />
          ) : (
            <Wand2 className="h-3 w-3 mr-1" />
          )}
          {status === "ready" ? "Re-run" : "Run analysis"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1 min-w-0"
          onClick={onAutoAnnotate}
          disabled={annotating}
          title="Re-read the paper and refresh AI annotations"
        >
          {annotating ? (
            <Loader2 className="h-3 w-3 mr-1 animate-spin" />
          ) : (
            <Sparkles className="h-3 w-3 mr-1" />
          )}
          Auto-annotate
        </Button>
      </div>
    </Card>
  );
}

function SummaryCard({
  insight,
  isAnalyzing,
}: {
  insight: DeepReadResponse["insight"];
  isAnalyzing: boolean;
}) {
  return (
    <Card className="p-3 space-y-3">
      <div className="flex items-center gap-1.5 text-xs font-medium">
        <Lightbulb className="h-3.5 w-3.5" />
        AI summary
      </div>
      {!insight ? (
        <div className="rounded-md border border-dashed bg-muted/30 px-2 py-2 text-[11px] text-muted-foreground">
          {isAnalyzing
            ? "Generating insight from the paper text…"
            : "No summary yet. Run analysis to generate one."}
        </div>
      ) : (
        <>
          <p className="text-xs leading-relaxed">{insight.summary}</p>
          {insight.key_contributions.length > 0 ? (
            <SubList icon={Lightbulb} title="Contributions" items={insight.key_contributions} />
          ) : null}
          {insight.math_insights.length > 0 ? (
            <SubList icon={Calculator} title="Math" items={insight.math_insights} />
          ) : null}
          {insight.benchmarks.length > 0 ? (
            <SubList icon={BarChart3} title="Benchmarks" items={insight.benchmarks} />
          ) : null}
          {insight.challenges.length > 0 ? (
            <SubList icon={AlertTriangle} title="Open challenges" items={insight.challenges} />
          ) : null}
        </>
      )}
    </Card>
  );
}

function AnnotationGroups({
  groupsByColor,
}: {
  groupsByColor: Record<string, DeepReadAnnotation[]>;
}) {
  const total = Object.values(groupsByColor).reduce((acc, arr) => acc + arr.length, 0);
  return (
    <Card className="p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <Quote className="h-3.5 w-3.5" />
          Highlights
        </div>
        <Badge variant="secondary" className="font-mono text-[10px]">
          {total}
        </Badge>
      </div>
      {total === 0 ? (
        <div className="rounded-md border border-dashed bg-muted/30 px-2 py-2 text-[11px] text-muted-foreground">
          Run <strong>Auto-annotate</strong> to surface definitions, methods, results and open
          problems with verbatim quotes from the paper.
        </div>
      ) : (
        <div className="space-y-3">
          {(["yellow", "blue", "green", "red"] as const).map((color) => {
            const items = groupsByColor[color];
            if (!items || items.length === 0) return null;
            return (
              <div key={color} className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
                  <span className={cn("h-2 w-2 rounded-full", dotForColor(color))} />
                  {COLOR_LABEL[color]}
                  <span className="text-muted-foreground/60">· {items.length}</span>
                </div>
                <div className="space-y-1.5">
                  {items.map((a) => (
                    <div
                      key={a.id}
                      className={cn("rounded-md border px-2 py-1.5 text-[11px] leading-snug", COLOR_BG[color])}
                    >
                      <div className="text-[9px] font-mono uppercase tracking-wide opacity-70">
                        {a.tag || "Note"}
                      </div>
                      <p>{a.text}</p>
                      {a.comment ? (
                        <p className="mt-0.5 italic opacity-80">{a.comment}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// =============================================================================
// Tiny shared bits
// =============================================================================

function StatusBadge({ status }: { status?: PaperAnalysisStatus }) {
  if (!status || status === "pending")
    return (
      <Badge variant="outline" className="gap-1 text-[10px]">
        <Loader2 className="h-2.5 w-2.5 animate-spin" /> Pending
      </Badge>
    );
  if (status === "analyzing")
    return (
      <Badge
        className="gap-1 text-[10px] bg-primary/10 text-primary border-primary/30"
        variant="outline"
      >
        <Loader2 className="h-2.5 w-2.5 animate-spin" /> Analyzing
      </Badge>
    );
  if (status === "ready")
    return (
      <Badge
        variant="outline"
        className="gap-1 text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
      >
        <CheckCircle2 className="h-2.5 w-2.5" /> Ready
      </Badge>
    );
  if (status === "partial")
    return (
      <Badge
        variant="outline"
        className="gap-1 text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300"
      >
        <AlertTriangle className="h-2.5 w-2.5" /> Partial
      </Badge>
    );
  return (
    <Badge
      variant="outline"
      className="gap-1 text-[10px] border-destructive/40 text-destructive"
    >
      <X className="h-2.5 w-2.5" /> Failed
    </Badge>
  );
}

function SectionHeading({
  icon: Icon,
  title,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
}) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold tracking-wide text-foreground/80">
      <Icon className="h-4 w-4" />
      {title}
    </h2>
  );
}

function Stat({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="rounded-md border bg-background px-2 py-1.5">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
        <Icon className="h-2.5 w-2.5" />
        {label}
      </div>
      <div className="font-mono text-xs">{value}</div>
    </div>
  );
}

function SubList({
  icon: Icon,
  title,
  items,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  items: string[];
}) {
  return (
    <div className="rounded-md bg-muted/40 p-2">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium">
        <Icon className="h-3 w-3 text-muted-foreground" />
        {title}
      </div>
      <ul className="space-y-0.5 text-[11px] text-foreground/90">
        {items.map((item, i) => (
          <li key={i}>• {item}</li>
        ))}
      </ul>
    </div>
  );
}

function dotForColor(color: string): string {
  switch (color) {
    case "yellow":
      return "bg-yellow-400";
    case "blue":
      return "bg-blue-500";
    case "green":
      return "bg-emerald-500";
    case "red":
      return "bg-red-500";
    default:
      return "bg-muted-foreground";
  }
}
