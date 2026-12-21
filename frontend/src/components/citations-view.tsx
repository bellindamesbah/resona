"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ApiError, api } from "@/lib/api";
import type { CitationItem, IndexStatus } from "@/types";
import {
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Loader2,
  RefreshCcw,
  Sparkles,
} from "lucide-react";

interface CitationsViewProps {
  projectId: number | null;
}

export function CitationsView({ projectId }: CitationsViewProps) {
  const [status, setStatus] = useState<IndexStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [claim, setClaim] = useState("");
  const [topK, setTopK] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [results, setResults] = useState<CitationItem[]>([]);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      setStatus(await api.citations.indexStatus(projectId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load index status");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
    setClaim("");
    setResults([]);
    setGenerateError(null);
  }, [refresh, projectId]);

  const runIndex = async (wait: boolean) => {
    if (!projectId) return;
    setIndexing(true);
    setError(null);
    try {
      await api.citations.runIndex(projectId, wait);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Indexing failed");
    } finally {
      setIndexing(false);
    }
  };

  const generate = async () => {
    if (!projectId) return;
    const text = claim.trim();
    if (!text) return;
    setGenerating(true);
    setGenerateError(null);
    setResults([]);
    try {
      const res = await api.citations.generate(projectId, text, { topK });
      setResults(res.items);
      if (res.items.length === 0) {
        setGenerateError(
          "No matching passages. Index more papers, lower the top-K, or rephrase the claim.",
        );
      }
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : "Citation request failed";
      setGenerateError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
    } catch {
      /* ignore */
    }
  };

  if (!projectId) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
        Select or create a project to manage citations.
      </div>
    );
  }

  const indexed = status?.indexed_papers ?? 0;
  const total = status?.total_papers ?? 0;
  const ratio = total > 0 ? indexed / total : 0;

  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto p-6">
      <div className="max-w-3xl mx-auto w-full space-y-6">
        <div>
          <h2 className="text-xl font-semibold">Citations</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Every citation is grounded in a passage that actually exists in your project. Index your
            papers, paste a claim or paragraph, and Resona returns the closest passages with a
            ready-to-paste BibTeX entry.
          </p>
        </div>

        <Card className="p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-medium">
                <Database className="h-4 w-4" />
                Index status
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {status
                  ? `${indexed} of ${total} papers indexed · ${status.total_chunks} chunks`
                  : loading
                    ? "Loading..."
                    : "—"}
              </p>
              {status && (
                <p className="text-[11px] text-muted-foreground mt-2">
                  Embedding provider:{" "}
                  <span className="font-mono">{status.embedding_provider}</span>{" "}
                  · model:{" "}
                  <span className="font-mono">{status.embedding_model}</span>
                </p>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
              <RefreshCcw className={`h-3 w-3 mr-1 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>

          {total > 0 && (
            <div className="mt-4 h-2 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full bg-foreground transition-all"
                style={{ width: `${Math.round(ratio * 100)}%` }}
              />
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => runIndex(false)} disabled={indexing} size="sm">
              {indexing ? (
                <>
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" /> Indexing...
                </>
              ) : (
                "Index in background"
              )}
            </Button>
            <Button
              onClick={() => runIndex(true)}
              disabled={indexing}
              variant="outline"
              size="sm"
            >
              Index and wait
            </Button>
          </div>

          {error && (
            <div className="mt-3 text-sm text-destructive border border-destructive/40 rounded-md p-2 bg-destructive/5">
              {error}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="h-4 w-4" />
            Generate verified citations
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Paste a sentence or paragraph; Resona retrieves the closest indexed passages and assembles
            BibTeX. No LLM rewriting — what you get is what is in your papers.
          </p>

          <Textarea
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            placeholder="e.g. Self-supervised pretraining improves Arabic dialect ASR on low-resource splits."
            className="mt-3 min-h-[96px] resize-y"
          />

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Top results
              <select
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="rounded-md border bg-background px-2 py-1 text-xs"
              >
                {[3, 5, 8, 12].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            <Button
              size="sm"
              onClick={generate}
              disabled={generating || !claim.trim() || indexed === 0}
              className="ml-auto"
            >
              {generating ? (
                <>
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                  Searching…
                </>
              ) : (
                "Generate"
              )}
            </Button>
          </div>

          {indexed === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground italic">
              You need to index at least one paper before generating citations.
            </p>
          ) : null}

          {generateError ? (
            <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
              {generateError}
            </div>
          ) : null}

          {results.length > 0 ? (
            <div className="mt-5 space-y-3">
              {results.map((item) => {
                const bibKey = `bib-${item.chunk_id}`;
                const quoteKey = `quote-${item.chunk_id}`;
                return (
                  <div
                    key={item.chunk_id}
                    className="rounded-lg border bg-card p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium leading-snug">{item.title}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {(item.authors || []).slice(0, 4).join(", ")}
                          {item.authors && item.authors.length > 4 ? " et al." : ""}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Badge variant="secondary" className="capitalize">
                            {item.source || "source"}
                          </Badge>
                          <span className="font-mono">key: {item.bibtex_key}</span>
                          <span className="font-mono">score: {item.score.toFixed(3)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.url ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Source
                          </a>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => copy(bibKey, item.bibtex)}
                        >
                          {copiedKey === bibKey ? (
                            <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3 mr-1" />
                          )}
                          BibTeX
                        </Button>
                      </div>
                    </div>

                    <blockquote className="rounded-md border-l-2 border-primary/40 bg-muted/40 px-3 py-2 text-sm italic text-foreground/90">
                      “{item.quote}”
                    </blockquote>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        {item.citation_text}
                      </span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        onClick={() => copy(quoteKey, item.quote)}
                      >
                        {copiedKey === quoteKey ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        Copy quote
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
