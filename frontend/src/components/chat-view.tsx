"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Cpu,
  FlaskConical,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type {
  ChatMessage,
  ClarificationAnswerItem,
  ClarificationQuestion,
  ResearchProgress,
  ResearchProject,
} from "@/types";

const EXAMPLE_CATEGORIES = [
  {
    title: "AI & Machine Learning",
    icon: Cpu,
    prompts: [
      "Write a SOTA on reinforcement learning techniques in LLM powered applications",
      "Summarize the top-cited papers on self-supervised learning for robotics from 2023-2025",
      "Identify emerging research gaps in multi-agent reinforcement learning",
    ],
  },
  {
    title: "Quantum Computing & Cryptography",
    icon: FlaskConical,
    prompts: [
      "Summarize the latest advancements in topological quantum computing",
      "Analyze cryptographic vulnerabilities in post-quantum encryption schemes",
      "Investigate the computational complexity of quantum algorithms compared to classical methods",
    ],
  },
  {
    title: "Biotech & Computational Biology",
    icon: BookOpen,
    prompts: [
      "Examine the role of nonlinear dynamics in biological systems",
      "Derive and explain the mathematical models behind protein folding",
      "Analyze the presence of quantum effects in enzyme catalysis and photosynthesis",
    ],
  },
];

/** Matches backend ``MAX_USER_QUOTA_HARD`` — local research runs, high ceiling */
const MAX_PAPER_TARGET_UI = 8000;
const PAPER_TARGET_OPTIONS = [10, 20, 30, 50, 80, 120, 200, 500, 1000, 2000];

interface ChatViewProps {
  project: ResearchProject | null;
  progress: ResearchProgress | null;
  messages: ChatMessage[];
  paperTarget: number;
  onPaperTargetChange: (n: number) => void;
  onSendMessage: (message: string) => void;
  onClarify: (answers: Record<string, ClarificationAnswerItem>) => void;
  onUpdateKeywords?: (next: string[]) => void;
  onRetry?: () => void;
  isLoading: boolean;
}

export function ChatView({
  project,
  progress,
  messages,
  paperTarget,
  onPaperTargetChange,
  onSendMessage,
  onClarify,
  onUpdateKeywords,
  onRetry,
  isLoading,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const visibleMessages = useMemo(
    () =>
      messages
        .filter((m) => m.role !== "tool" || (m.content && m.content.trim()))
        .map((m) =>
          m.role === "assistant" ? { ...m, content: stripStrayToolCall(m.content) } : m,
        ),
    [messages],
  );

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
    } catch {
      /* ignore */
    }
  };

  const editUserMessage = (text: string) => {
    setInput(text);
    textareaRef.current?.focus();
  };

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = () => {
    if (!input.trim() || isLoading) return;
    onSendMessage(input.trim());
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  if (!project && messages.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 flex flex-col items-center justify-center px-6 max-w-4xl mx-auto w-full">
          <div className="text-center mb-10">
            <div className="flex items-center justify-center gap-2 mb-3">
              <Image
                src="/resona.svg"
                alt="Resona"
                width={32}
                height={32}
                priority
                className="h-8 w-8 dark:invert"
              />
              <h1 className="text-3xl font-semibold">Resona AI Search</h1>
            </div>
            <p className="text-muted-foreground max-w-lg mx-auto">
              An open-source research agent. Define a topic and Resona fetches papers, builds a project,
              and chats with you about it — using its own tools (search, retrieve, recall) on the project.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full mb-10">
            {EXAMPLE_CATEGORIES.map((cat) => (
              <Card key={cat.title} className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <cat.icon className="h-5 w-5 text-muted-foreground" />
                  <h3 className="font-medium text-sm">{cat.title}</h3>
                </div>
                <div className="space-y-2">
                  {cat.prompts.map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => onSendMessage(prompt)}
                      className="w-full text-left text-xs text-muted-foreground hover:text-foreground p-2 rounded-md hover:bg-accent transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="line-clamp-2">{prompt}</span>
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    </button>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>

        <div className="border-t p-4 max-w-3xl mx-auto w-full">
          <PaperTargetPicker value={paperTarget} onChange={onPaperTargetChange} />
          <div className="mt-2 flex gap-2">
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Describe your research area…"
              className="resize-none min-h-[44px] max-h-32"
              rows={1}
            />
            <Button onClick={handleSubmit} size="icon" disabled={!input.trim() || isLoading}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {project && (
        <ProjectHeader
          project={project}
          onUpdateKeywords={onUpdateKeywords}
        />
      )}

      <ScrollArea className="min-h-0 flex-1 p-4">
        <div className="max-w-3xl mx-auto space-y-6">
          {progress && project &&
          (project.status === "processing" ||
            project.status === "pending" ||
            (progress.status === "completed" && progress.papers_target > 0 && messages.length <= 2)) ? (
            <ProgressCard progress={progress} project={project} />
          ) : null}

          {project?.status === "failed" || progress?.status === "failed" ? (
            <FailedCard message={project?.fetch_error || progress?.fetch_error || "Fetch failed"} />
          ) : null}

          {visibleMessages.map((msg) => {
            if (msg.role === "tool") {
              return <ToolBubble key={msg.id} msg={msg} />;
            }
            const isUser = msg.role === "user";
            return (
              <div key={msg.id} className={`flex gap-3 ${isUser ? "justify-end" : ""}`}>
                {!isUser && (
                  <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center shrink-0">
                    <FlaskConical className="h-3.5 w-3.5 text-primary-foreground" />
                  </div>
                )}
                <div
                  className={`group/msg rounded-lg px-4 py-3 max-w-[80%] ${
                    isUser
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted"
                  }`}
                >
                  <div className="text-sm whitespace-pre-wrap">{msg.content}</div>
                  {!isUser ? (
                    <div className="flex gap-1 mt-2 pt-2 border-t border-border/40 opacity-0 group-hover/msg:opacity-100 transition-opacity">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        title="Copy"
                        onClick={() => copy(msg.id, msg.content)}
                      >
                        {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      </Button>
                      {onRetry && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          title="Regenerate"
                          onClick={onRetry}
                          disabled={isLoading}
                        >
                          <RotateCcw className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex gap-1 mt-2 pt-2 border-t border-primary-foreground/20 opacity-0 group-hover/msg:opacity-100 transition-opacity">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
                        title="Copy"
                        onClick={() => copy(msg.id, msg.content)}
                      >
                        {copiedId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
                        title="Edit and resend"
                        onClick={() => editUserMessage(msg.content)}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {project?.status === "clarification_needed" && project.clarification_questions ? (
            <ClarificationCard
              questions={project.clarification_questions}
              onSubmit={onClarify}
            />
          ) : null}

          {isLoading && (
            <div className="flex gap-3">
              <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center shrink-0">
                <Sparkles className="h-3.5 w-3.5 text-primary-foreground animate-pulse" />
              </div>
              <div className="bg-muted rounded-lg px-4 py-3 text-xs text-muted-foreground">
                Agent is thinking… (tool calls run on the backend)
              </div>
            </div>
          )}
          <div ref={scrollRef} />
        </div>
      </ScrollArea>

      <div className="border-t p-4 max-w-3xl mx-auto w-full">
        {!project ? (
          <PaperTargetPicker value={paperTarget} onChange={onPaperTargetChange} className="mb-2" />
        ) : null}
        <div className="flex gap-2">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask the agent — it can search, retrieve passages, and cite from your papers."
            className="resize-none min-h-[44px] max-h-32"
            rows={1}
          />
          <Button onClick={handleSubmit} size="icon" disabled={!input.trim() || isLoading}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function PaperTargetPicker({
  value,
  onChange,
  className,
}: {
  value: number;
  onChange: (n: number) => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-2 text-xs ${className ?? ""}`}>
      <span className="text-muted-foreground">How many papers should I fetch?</span>
      <div className="flex flex-wrap gap-1">
        {PAPER_TARGET_OPTIONS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={`rounded-full border px-2.5 py-0.5 transition-colors ${
              value === n
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background hover:bg-accent"
            }`}
          >
            {n}
          </button>
        ))}
        <input
          type="number"
          min={3}
          max={MAX_PAPER_TARGET_UI}
          value={value}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Number.isFinite(next) && next > 0)
              onChange(Math.min(MAX_PAPER_TARGET_UI, Math.max(3, next)));
          }}
          className="w-16 rounded-md border bg-background px-2 py-0.5"
        />
      </div>
    </div>
  );
}

function ProgressCard({
  progress,
  project,
}: {
  progress: ResearchProgress;
  project: ResearchProject;
}) {
  const target = Math.max(progress.papers_target || project.papers_target || 1, 1);
  const fetched = progress.papers_fetched ?? 0;
  const ratio = Math.min(1, fetched / target);
  const percent = Math.round(ratio * 100);
  const done = progress.status === "completed";

  return (
    <Card className="p-4 space-y-3 border-primary/30 bg-primary/[0.03]">
      <div className="flex items-start gap-3">
        <div className="mt-0.5">
          {done ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          ) : (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">
            {done ? "Fetched papers" : "Fetching papers…"}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {done
              ? `${fetched} of target ${target} across arXiv · Semantic Scholar · IEEE · Hugging Face`
              : `Asking arXiv, Semantic Scholar, IEEE and Hugging Face Daily Papers — saving to your project as they arrive.`}
          </div>
        </div>
        <Badge variant="secondary" className="shrink-0 font-mono text-[11px]">
          {fetched} / {target}
        </Badge>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${
            done ? "bg-emerald-500" : "bg-primary"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          Indexed: <strong className="font-medium text-foreground">{progress.indexed_papers}</strong> ·
          chunks: <strong className="font-medium text-foreground">{progress.total_chunks}</strong>
        </span>
        <span className="font-mono">{percent}%</span>
      </div>
    </Card>
  );
}

function FailedCard({ message }: { message: string }) {
  return (
    <Card className="p-4 border-destructive/40 bg-destructive/5">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 text-destructive" />
        <div>
          <div className="text-sm font-medium text-destructive">Fetch failed</div>
          <p className="mt-1 text-xs text-muted-foreground break-words">{message}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            You can edit keywords in the header above and try a follow-up message — the agent can
            retry with the <code className="font-mono">search_papers</code> tool.
          </p>
        </div>
      </div>
    </Card>
  );
}

function ProjectHeader({
  project,
  onUpdateKeywords,
}: {
  project: ResearchProject;
  onUpdateKeywords?: (next: string[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(project.keywords);
  const [pending, setPending] = useState("");

  useEffect(() => {
    setDraft(project.keywords);
  }, [project.keywords, project.id]);

  const dirty =
    draft.length !== project.keywords.length ||
    draft.some((k, i) => k !== project.keywords[i]);

  const addPending = () => {
    const value = pending.trim();
    if (!value) return;
    if (draft.some((k) => k.toLowerCase() === value.toLowerCase())) {
      setPending("");
      return;
    }
    setDraft((prev) => [...prev, value]);
    setPending("");
  };

  const removeAt = (idx: number) => {
    setDraft((prev) => prev.filter((_, i) => i !== idx));
  };

  const save = () => {
    onUpdateKeywords?.(draft);
    setEditing(false);
  };

  const cancel = () => {
    setDraft(project.keywords);
    setPending("");
    setEditing(false);
  };

  if (!editing) {
    return (
      <div className="border-b px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <div className="flex items-center gap-2 text-muted-foreground">
          <span>Status:</span>
          <Badge variant="secondary" className="text-xs capitalize">
            {project.status === "completed"
              ? "Ready"
              : project.status === "processing"
                ? "Fetching"
                : project.status.replace("_", " ")}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-xs text-muted-foreground shrink-0">Keywords</span>
          {project.keywords.length > 0 ? (
            project.keywords.map((k) => (
              <Badge key={k} variant="outline" className="text-xs">
                {k}
              </Badge>
            ))
          ) : (
            <span className="text-xs italic text-muted-foreground">none</span>
          )}
        </div>

        {onUpdateKeywords ? (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-7 text-xs"
            onClick={() => setEditing(true)}
          >
            <Pencil className="h-3 w-3 mr-1" />
            Edit keywords
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="border-b px-4 py-3 space-y-2">
      <div className="text-xs font-medium text-muted-foreground">
        Edit keywords — used by the agent for searches and retrieval
      </div>
      <div className="flex flex-wrap gap-1.5">
        {draft.map((k, i) => (
          <Badge key={`${k}-${i}`} variant="secondary" className="text-xs gap-1 pr-1">
            {k}
            <button
              type="button"
              aria-label={`Remove ${k}`}
              onClick={() => removeAt(i)}
              className="rounded hover:bg-foreground/10 p-0.5"
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
        {draft.length === 0 && (
          <span className="text-xs italic text-muted-foreground">No keywords yet — add one below.</span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Input
          value={pending}
          onChange={(e) => setPending(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addPending();
            }
          }}
          placeholder="Add keyword and press Enter…"
          className="h-8"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8"
          onClick={addPending}
          disabled={!pending.trim()}
        >
          <Plus className="h-3 w-3 mr-1" /> Add
        </Button>
        <Button type="button" size="sm" className="h-8" onClick={save} disabled={!dirty}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-8" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

// Defensive: if a model occasionally leaks a raw tool-call JSON into its
// "final" reply (e.g. {"tool": "search_papers", ...}), strip it so the user
// doesn't see the raw payload. The backend already routes real tool calls,
// so anything that reaches here is a presentation glitch.
const KNOWN_TOOLS = new Set([
  "list_papers",
  "search_papers",
  "retrieve_passages",
  "recall",
  "finish",
]);

function stripStrayToolCall(text: string): string {
  if (!text) return text;
  // Walk the string finding balanced { ... } slices that parse as a tool
  // call object and remove them.
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "{") {
      out += text[i];
      i++;
      continue;
    }
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = j + 1;
          break;
        }
      }
    }
    if (end === -1) {
      out += text.slice(i);
      break;
    }
    const slice = text.slice(i, end);
    let isToolCall = false;
    try {
      const parsed = JSON.parse(slice) as { tool?: unknown };
      if (parsed && typeof parsed === "object" && typeof parsed.tool === "string") {
        isToolCall = KNOWN_TOOLS.has(parsed.tool);
      }
    } catch {
      /* not JSON */
    }
    if (!isToolCall) {
      out += slice;
    }
    i = end;
  }
  // If we stripped everything, give the user a friendly placeholder.
  const cleaned = out.trim();
  if (!cleaned) {
    return "(running a tool — check the Results tab for new papers)";
  }
  return cleaned;
}

function ToolBubble({ msg }: { msg: ChatMessage }) {
  const [open, setOpen] = useState(false);
  const tool =
    msg.extra && typeof msg.extra === "object" && "tool" in msg.extra
      ? String((msg.extra as { tool?: unknown }).tool ?? "tool")
      : "tool";

  return (
    <div className="rounded-md border border-dashed border-border/80 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left font-medium hover:text-foreground"
        onClick={() => setOpen((v) => !v)}
      >
        <Wrench className="h-3 w-3 shrink-0" />
        <span>tool · {tool}</span>
        <span className="ml-auto text-[10px] opacity-70">{open ? "hide" : "show"}</span>
      </button>
      {open ? (
        <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-foreground/80">
          {msg.content}
        </pre>
      ) : null}
    </div>
  );
}

function ClarificationCard({
  questions,
  onSubmit,
}: {
  questions: ClarificationQuestion[];
  onSubmit: (answers: Record<string, ClarificationAnswerItem>) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, ClarificationAnswerItem>>({});

  const setAnswer = (idx: string, next: ClarificationAnswerItem) => {
    setAnswers((prev) => ({ ...prev, [idx]: next }));
  };

  const ready = questions.every((q, i) => {
    const item = answers[String(i)];
    if (!item) return false;
    if (item.selected.length > 0) return true;
    if (q.allow_other && item.other && item.other.trim()) return true;
    return false;
  });

  return (
    <Card className="p-5 space-y-5 max-w-[92%]">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Sparkles className="h-4 w-4 text-primary" />
        Quick clarification — pick the closest answer
      </div>

      {questions.map((q, qIdx) => {
        const item = answers[String(qIdx)] ?? { selected: [], other: "" };
        const inputName = `q-${qIdx}`;
        const onPick = (optionId: string, multi: boolean) => {
          if (multi) {
            const isOn = item.selected.includes(optionId);
            const nextSel = isOn
              ? item.selected.filter((s) => s !== optionId)
              : [...item.selected, optionId];
            setAnswer(String(qIdx), { ...item, selected: nextSel });
          } else {
            setAnswer(String(qIdx), { ...item, selected: [optionId] });
          }
        };

        return (
          <div key={qIdx} className="space-y-3">
            <div>
              <p className="text-sm font-medium">{q.question}</p>
              {q.why ? (
                <p className="mt-1 text-xs text-muted-foreground">{q.why}</p>
              ) : null}
            </div>

            {q.options.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {q.options.map((opt) => {
                  const checked = item.selected.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm cursor-pointer transition-colors ${
                        checked
                          ? "border-primary bg-primary/5"
                          : "border-border hover:bg-accent"
                      }`}
                    >
                      <input
                        type={q.allow_multiple ? "checkbox" : "radio"}
                        name={inputName}
                        checked={checked}
                        onChange={() => onPick(opt.id, q.allow_multiple)}
                        className="mt-0.5 accent-primary"
                      />
                      <span className="flex-1">{opt.label}</span>
                      {checked ? (
                        <Check className="h-4 w-4 text-primary shrink-0" />
                      ) : null}
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs italic text-muted-foreground">
                Free response — type below.
              </p>
            )}

            {q.allow_other ? (
              <Input
                value={item.other ?? ""}
                onChange={(e) => setAnswer(String(qIdx), { ...item, other: e.target.value })}
                placeholder={
                  q.options.length > 0
                    ? "Other (optional) — be specific…"
                    : "Your answer…"
                }
                className="text-sm"
              />
            ) : null}
          </div>
        );
      })}

      <div className="flex items-center justify-between pt-2 border-t">
        <span className="text-[11px] text-muted-foreground">
          The agent will rerun the search with your refined intent.
        </span>
        <Button size="sm" onClick={() => onSubmit(answers)} disabled={!ready}>
          Submit answers
        </Button>
      </div>
    </Card>
  );
}
