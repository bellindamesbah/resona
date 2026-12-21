"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { ApiError, api, RESONA_API_BASE } from "@/lib/api";
import { defaultRuntimeSettings } from "@/lib/default-runtime-settings";
import {
  ANTHROPIC_CHAT_MODELS,
  GOOGLE_CHAT_MODELS,
  GOOGLE_EMBED_MODELS,
  KIMI_BASE_URL_SUGGESTIONS,
  KIMI_CHAT_MODELS,
  OLLAMA_CHAT_MODELS,
  OLLAMA_EMBED_MODELS,
  OLLAMA_HOST_SUGGESTIONS,
  OPENAI_CHAT_MODELS,
  OPENAI_EMBED_MODELS,
  VOYAGE_EMBED_MODELS,
} from "@/lib/settings-presets";
import { cn } from "@/lib/utils";
import type { LlmProvider, RuntimeSettings } from "@/types";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  Loader2,
  RefreshCw,
  Terminal,
  Wifi,
  WifiOff,
} from "lucide-react";

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type ConnState = "loading" | "connected" | "offline";

export function SettingsModal({ open, onOpenChange }: SettingsModalProps) {
  const [baseline, setBaseline] = useState<RuntimeSettings>(defaultRuntimeSettings);
  const [draft, setDraft] = useState<Partial<RuntimeSettings>>({});
  const [conn, setConn] = useState<ConnState>("loading");
  const [fetchDetail, setFetchDetail] = useState<string | null>(null);

  const [showSecrets, setShowSecrets] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const loadFromServer = useCallback(async () => {
    setConn("loading");
    setFetchDetail(null);
    try {
      const s = await api.settings.get();
      setBaseline(s);
      setDraft({});
      setConn("connected");
      setError(null);
    } catch (e) {
      setConn("offline");
      const msg =
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : "Failed to fetch settings";
      setFetchDetail(msg);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavedAt(null);
    void loadFromServer();
  }, [open, loadFromServer]);

  const activeProvider = (draft.llm_provider ?? baseline.llm_provider) as LlmProvider;

  const setField = <K extends keyof RuntimeSettings>(key: K, value: RuntimeSettings[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const patch: Record<string, string> = {};
      for (const [k, v] of Object.entries(draft)) {
        if (typeof v === "string") patch[k] = v;
      }
      const updated = await api.settings.update(patch);
      setBaseline(updated);
      setDraft({});
      setSavedAt(Date.now());
      setConn("connected");
      setFetchDetail(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
      if (e instanceof ApiError && e.message.includes("Cannot reach backend")) {
        setConn("offline");
        setFetchDetail(e.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "flex min-h-[min(380px,70vh)] max-h-[min(92vh,880px)] w-full flex-col gap-0 overflow-hidden p-0",
          "sm:max-w-2xl sm:rounded-2xl",
          "shadow-[0_25px_50px_-12px_rgba(0,0,0,0.2)] dark:shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)]",
          "ring-border/55 dark:ring-white/12",
        )}
      >
        <div className="min-h-0 flex flex-1 flex-col gap-0 overflow-hidden">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-6 pt-6 pb-5">
            <DialogHeader className="text-left shrink-0 space-y-2 pr-8">
              <DialogTitle className="text-xl font-semibold tracking-tight">Settings</DialogTitle>
              <DialogDescription className="text-[13px] leading-relaxed">
                Runtime overrides persist on this machine as{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">.resona-runtime.json</code>
                .
                <span className="mt-2 block text-muted-foreground">
                  Secrets go to your backend, then only to your chosen provider.&nbsp;&nbsp;
                  <span className="text-muted-foreground/85">Endpoint</span>
                  <code className="ml-1.5 rounded bg-muted px-1 py-0.5 align-middle font-mono text-[11px]">
                    {RESONA_API_BASE}
                  </code>
                </span>
              </DialogDescription>
            </DialogHeader>

            <ConnectionStrip
              conn={conn}
              fetchDetail={fetchDetail}
              onReconnect={() => void loadFromServer()}
            />

            {activeProvider === "none" ? (
              <div className="flex gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-4 py-3 text-[13px] leading-snug dark:bg-amber-500/10">
                <WifiOff className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                <p className="min-w-0 text-muted-foreground">
                  AI routing is off. Chat, indexing, embeddings, and the graph stay idle until you enable{" "}
                  <span className="font-medium text-foreground">Route AI requests here</span> on a backend
                  and choose <strong className="font-medium text-foreground">Save changes</strong>.
                </p>
              </div>
            ) : null}

            <Tabs defaultValue="ollama" className="w-full gap-0">
              <TabsList variant="line" className="-mb-px w-full justify-start gap-px border-b border-border/80 bg-transparent p-0">
                <TabsTrigger value="ollama">Ollama</TabsTrigger>
                <TabsTrigger value="providers">Providers</TabsTrigger>
                <TabsTrigger value="sources">Paper sources</TabsTrigger>
              </TabsList>

              <TabsContent value="ollama" className="mt-6 flex flex-col gap-6 outline-none">
                <SectionHeader
                  title="Ollama (local)"
                  tag="Chat + embeddings on device"
                  isActive={activeProvider === "ollama"}
                  providerId="ollama"
                  setField={setField}
                />
                <section
                  className={cn(
                    "space-y-5",
                    activeProvider === "ollama" ? "" : "opacity-[0.72] saturate-75",
                    "transition-[opacity]",
                  )}
                >
                  <OllamaModelRolesNotice />

                  <OllamaQuickStart
                    chatModel={(draft.ollama_model ?? baseline.ollama_model) || "llama3"}
                    embedModel={(draft.ollama_embed_model ?? baseline.ollama_embed_model) || "nomic-embed-text"}
                  />
                  <DatalistInput
                    domId="resona-ollama-host"
                    label="Ollama host"
                    value={draft.ollama_host ?? baseline.ollama_host}
                    onChange={(v) => setField("ollama_host", v)}
                    hint='Must match where "ollama serve" listens — pick or type.'
                    suggestions={OLLAMA_HOST_SUGGESTIONS}
                  />
                  <DatalistInput
                    domId="resona-ollama-chat"
                    label="Chat model"
                    value={draft.ollama_model ?? baseline.ollama_model}
                    onChange={(v) => setField("ollama_model", v)}
                    hint='Enter the NAME from `ollama list` (shown after `ollama pull`). Presets are shortcuts only — trust your machine’s list.'
                    suggestions={OLLAMA_CHAT_MODELS}
                  />
                  <DatalistInput
                    domId="resona-ollama-embed"
                    label="Embedding model"
                    value={draft.ollama_embed_model ?? baseline.ollama_embed_model}
                    onChange={(v) => setField("ollama_embed_model", v)}
                    hint="Must be an embedding-capable NAME in `ollama list` — citations and indexing embed paper chunks with this tag."
                    suggestions={OLLAMA_EMBED_MODELS}
                  />
                </section>
              </TabsContent>

              <TabsContent value="providers" className="mt-6 flex flex-col gap-5 outline-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSecrets((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {showSecrets ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    {showSecrets ? "Hide" : "Show"} keys while typing
                  </button>
                  {savedAt ? (
                    <span className="text-xs tabular-nums text-emerald-600 dark:text-emerald-400">Saved.</span>
                  ) : null}
                </div>

                <HostedOpenAI
                  sectionActive={activeProvider === "openai"}
                  baseline={baseline}
                  draft={draft}
                  showSecrets={showSecrets}
                  setField={setField}
                />
                <HostedAnthropic
                  sectionActive={activeProvider === "anthropic"}
                  baseline={baseline}
                  draft={draft}
                  showSecrets={showSecrets}
                  setField={setField}
                />
                <HostedGoogle
                  sectionActive={activeProvider === "google"}
                  baseline={baseline}
                  draft={draft}
                  showSecrets={showSecrets}
                  setField={setField}
                />
                <HostedKimi
                  sectionActive={activeProvider === "kimi"}
                  baseline={baseline}
                  draft={draft}
                  showSecrets={showSecrets}
                  setField={setField}
                />
              </TabsContent>

              <TabsContent value="sources" className="mt-6 flex flex-col gap-5 outline-none">
                <p className="text-[13px] leading-snug text-muted-foreground">
                  Optional keys for the academic APIs Resona uses when fetching papers.
                </p>
                <SecretInput
                  label="Semantic Scholar API Key"
                  hint="Optional. Raises the public rate limit."
                  isSet={baseline.semantic_scholar_api_key__set}
                  value={draft.semantic_scholar_api_key ?? ""}
                  onChange={(v) => setField("semantic_scholar_api_key", v)}
                  visible={showSecrets}
                />
                <SecretInput
                  label="IEEE Xplore API Key"
                  hint="Required to fetch IEEE papers."
                  isSet={baseline.ieee_api_key__set}
                  value={draft.ieee_api_key ?? ""}
                  onChange={(v) => setField("ieee_api_key", v)}
                  visible={showSecrets}
                />
              </TabsContent>
            </Tabs>

            {error ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
                {error}
              </div>
            ) : null}
          </div>

          <DialogFooter className="-mx-0 -mb-0 m-0 shrink-0 rounded-none rounded-b-2xl border-t border-border/75 bg-muted/35 px-6 py-4 sm:flex-row sm:justify-between sm:gap-3">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button type="button" onClick={handleSave} disabled={saving || Object.keys(draft).length === 0}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ConnectionStrip({
  conn,
  fetchDetail,
  onReconnect,
}: {
  conn: ConnState;
  fetchDetail: string | null;
  onReconnect: () => void;
}) {
  return (
    <div
      className={`flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-[13px] leading-snug ${
        conn === "connected"
          ? "border-emerald-500/20 bg-emerald-500/[0.06]"
          : conn === "offline"
            ? "border-amber-500/25 bg-amber-500/[0.06]"
            : "border-border/80 bg-muted/45"
      }`}
    >
      <div className="flex flex-1 items-start gap-2.5 min-w-0">
        {conn === "loading" && (
          <>
            <Loader2 className="mt-px size-4 shrink-0 animate-spin text-muted-foreground" />
            <span className="font-medium text-foreground">Connecting…</span>
            <span className="basis-full text-muted-foreground">Reading settings from the API.</span>
          </>
        )}
        {conn === "connected" && (
          <>
            <Wifi className="mt-px size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <div className="font-medium text-emerald-900 dark:text-emerald-400">Connected</div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1 gap-y-0.5 text-[12px] text-muted-foreground">
                <span>Last loaded from</span>
                <code className="rounded bg-muted/80 px-1 py-0.5 font-mono text-[10px]">{RESONA_API_BASE}</code>
                <span className="text-muted-foreground/80">/api/settings</span>
              </div>
            </div>
          </>
        )}
        {conn === "offline" && (
          <>
            <WifiOff className="mt-px size-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="min-w-0 space-y-2">
              <div>
                <div className="font-medium text-foreground">Offline</div>
                <div className="text-muted-foreground break-words">
                  {fetchDetail ?? "Backend unreachable."}
                </div>
              </div>
              <div className="rounded border border-border/80 bg-background/60 p-2 text-[11px] text-muted-foreground leading-relaxed">
                <strong className="font-medium text-foreground">Why?</strong> Settings are read/written via
                HTTP to your FastAPI backend at{" "}
                <code className="text-[10px]">{RESONA_API_BASE}</code> — not bundled inside Next.js on{" "}
                <code className="text-[10px]">localhost:3000</code>. Typical causes:&nbsp;(1)&nbsp;
                <code className="text-[10px]">uvicorn</code>
                isn’t running on that URL/port,&nbsp;(2)&nbsp;
                <code className="text-[10px]">NEXT_PUBLIC_API_URL</code> in{" "}
                <code className="text-[10px]">.env.local</code> doesn’t match where the API actually listens,&nbsp;(3)&nbsp;a
                VPN or firewall blocks the request. You can still edit this form offline; Save will work once
                the API is reachable.
              </div>
            </div>
          </>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 shrink-0 rounded-lg px-3"
        onClick={onReconnect}
      >
        <RefreshCw className="h-3 w-3 mr-1" />
        Reconnect
      </Button>
    </div>
  );
}

function OllamaModelRolesNotice() {
  return (
    <aside
      aria-label="How chat and embedding models are used"
      className="rounded-xl border border-border/75 bg-muted/40 px-4 py-3.5 shadow-sm dark:bg-muted/25"
    >
      <div className="flex gap-3.5">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background shadow-sm ring-1 ring-border/60 dark:bg-muted/65">
          <Info className="size-4 text-muted-foreground" aria-hidden />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Model roles
          </p>
          <dl className="space-y-3">
            <div className="grid gap-1 sm:grid-cols-[minmax(8rem,_auto)_minmax(0,1fr)] sm:gap-x-5 sm:items-start">
              <dt className="text-[13px] font-semibold leading-snug text-foreground">Chat model</dt>
              <dd className="text-[13px] leading-relaxed text-muted-foreground">
                Keyword extraction for search, chat answers, tagging, insights, and the knowledge graph.
              </dd>
            </div>
            <div className="grid gap-1 sm:grid-cols-[minmax(8rem,_auto)_minmax(0,1fr)] sm:gap-x-5 sm:items-start">
              <dt className="text-[13px] font-semibold leading-snug text-foreground">Embedding model</dt>
              <dd className="text-[13px] leading-relaxed text-muted-foreground">
                Vector index for passages so citations ground in real text.&nbsp;
                <span className="text-foreground/90">Use </span>
                <code className="rounded-md bg-muted/90 px-1.5 py-0.5 font-mono text-[11px]">ollama pull</code>
                <span className="text-foreground/90"> for each tag you need.</span>
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </aside>
  );
}

async function copyText(text: string, onDone?: () => void) {
  try {
    await navigator.clipboard.writeText(text);
    onDone?.();
  } catch {
    /* ignore */
  }
}

function OllamaQuickStart({ chatModel, embedModel }: { chatModel: string; embedModel: string }) {
  const [copiedWhich, setCopiedWhich] = useState<string | null>(null);

  const serve = "ollama serve";
  const pullChat = `ollama pull ${chatModel}`;
  const pullEmbed = `ollama pull ${embedModel}`;
  const verify = "ollama list && ollama ps";
  const all = [
    `# 1. Install macOS/Linux/Windows: https://ollama.com/download`,
    `# 2. One terminal — keep running:`,
    serve,
    ``,
    `# 3. Another terminal — pull models (matches fields above):`,
    pullChat,
    pullEmbed,
    ``,
    `# 4. Check:`,
    verify,
  ].join("\n");

  const flashCopy = (id: string) => {
    setCopiedWhich(id);
    setTimeout(() => setCopiedWhich((x) => (x === id ? null : x)), 1500);
  };

  return (
    <div className="rounded-md border bg-muted/30 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 bg-muted/50">
        <p className="text-xs font-medium flex items-center gap-1.5">
          <Terminal className="h-3.5 w-3.5" /> Set up Ollama
        </p>
        <div className="flex flex-wrap gap-1">
          <a
            href="https://ollama.com/download"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-7 text-xs no-underline")}
          >
            <Download className="h-3 w-3 mr-1 inline" /> Installer
            <ExternalLink className="h-3 w-3 ml-1 inline opacity-60" />
          </a>
        </div>
      </div>
      <div className="p-3 space-y-2">
        <p className="text-[11px] text-muted-foreground">
          Buttons copy one command each — paste into your own terminal (this page cannot start Ollama for you).
        </p>
        <div className="flex flex-wrap gap-2">
          <TinyCopyBtn
            id="serve"
            label="Copy serve"
            text={serve}
            copiedWhich={copiedWhich}
            onCopy={(t) =>
              copyText(t, () => {
                flashCopy("serve");
              })
            }
          />
          <TinyCopyBtn
            id="pullChat"
            label={`Pull chat (${chatModel})`}
            text={pullChat}
            copiedWhich={copiedWhich}
            onCopy={(t) =>
              copyText(t, () => {
                flashCopy("pullChat");
              })
            }
          />
          <TinyCopyBtn
            id="pullEmbed"
            label={`Pull embed (${embedModel})`}
            text={pullEmbed}
            copiedWhich={copiedWhich}
            onCopy={(t) =>
              copyText(t, () => {
                flashCopy("pullEmbed");
              })
            }
          />
          <TinyCopyBtn
            id="verify"
            label="Copy verify"
            text={verify}
            copiedWhich={copiedWhich}
            onCopy={(t) =>
              copyText(t, () => {
                flashCopy("verify");
              })
            }
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 text-xs"
            onClick={() =>
              copyText(all, () => {
                flashCopy("all");
              })
            }
          >
            {copiedWhich === "all" ? <Check className="h-3 w-3 mr-1" /> : <Copy className="h-3 w-3 mr-1" />}
            Copy script
          </Button>
        </div>
      </div>
    </div>
  );
}

function TinyCopyBtn({
  id,
  label,
  text,
  copiedWhich,
  onCopy,
}: {
  id: string;
  label: string;
  text: string;
  copiedWhich: string | null;
  onCopy: (t: string) => void;
}) {
  const done = copiedWhich === id;
  return (
    <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => onCopy(text)}>
      {done ? <Check className="h-3 w-3 mr-1" /> : <Copy className="h-3 w-3 mr-1" />}
      {label}
    </Button>
  );
}

function DatalistInput({
  domId,
  label,
  value,
  onChange,
  hint,
  suggestions,
}: {
  domId: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  suggestions: readonly string[];
}) {
  const listId = `${domId}-datalist`;

  return (
    <div>
      <label htmlFor={domId} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={domId}
        list={listId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1"
        placeholder="Pick a suggestion or type a custom value…"
      />
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {hint ? <p className="text-[11px] text-muted-foreground mt-1">{hint}</p> : null}
    </div>
  );
}

function HostedOpenAI(props: HostedSectionProps) {
  const { sectionActive, baseline, draft, showSecrets, setField } = props;
  return (
    <section className={`space-y-3 rounded-lg border p-4 transition-opacity ${sectionActive ? "" : "opacity-65"}`}>
      <SectionHeader
        title="OpenAI"
        tag="Chat + embeddings API"
        isActive={sectionActive}
        providerId="openai"
        setField={setField}
      />
      <SecretInput
        label="API Key"
        isSet={baseline.openai_api_key__set}
        value={draft.openai_api_key ?? ""}
        onChange={(v) => setField("openai_api_key", v)}
        visible={showSecrets}
        hint="platform.openai.com/api-keys"
      />
      <DatalistInput
        domId="resona-openai-chat"
        label="Chat model"
        value={draft.openai_model ?? baseline.openai_model}
        onChange={(v) => setField("openai_model", v)}
        hint="Popular IDs — or type any model available to your API key."
        suggestions={OPENAI_CHAT_MODELS}
      />
      <DatalistInput
        domId="resona-openai-embed"
        label="Embedding model"
        value={draft.openai_embed_model ?? baseline.openai_embed_model}
        onChange={(v) => setField("openai_embed_model", v)}
        suggestions={OPENAI_EMBED_MODELS}
      />
    </section>
  );
}

function HostedAnthropic(props: HostedSectionProps) {
  const { sectionActive, baseline, draft, showSecrets, setField } = props;
  return (
    <section className={`space-y-3 rounded-lg border p-4 transition-opacity ${sectionActive ? "" : "opacity-65"}`}>
      <SectionHeader
        title="Anthropic"
        tag="Claude + Voyage embeddings"
        isActive={sectionActive}
        providerId="anthropic"
        setField={setField}
      />
      <SecretInput
        label="Anthropic API Key"
        isSet={baseline.anthropic_api_key__set}
        value={draft.anthropic_api_key ?? ""}
        onChange={(v) => setField("anthropic_api_key", v)}
        visible={showSecrets}
        hint="console.anthropic.com"
      />
      <DatalistInput
        domId="resona-anthropic-chat"
        label="Chat model"
        value={draft.anthropic_model ?? baseline.anthropic_model}
        onChange={(v) => setField("anthropic_model", v)}
        suggestions={ANTHROPIC_CHAT_MODELS}
      />
      <p className="text-xs text-muted-foreground border-l-2 border-border pl-3">
        Claude has no first-party embeddings endpoint; Resona uses Voyage (below) when you pick Anthropic.
      </p>
      <SecretInput
        label="Voyage API Key (embeddings)"
        isSet={baseline.voyage_api_key__set}
        value={draft.voyage_api_key ?? ""}
        onChange={(v) => setField("voyage_api_key", v)}
        visible={showSecrets}
        hint="dashboard.voyageai.com — or set OpenAI embeddings as fallback elsewhere"
      />
      <DatalistInput
        domId="resona-voyage-embed"
        label="Voyage embedding model"
        value={draft.voyage_model ?? baseline.voyage_model}
        onChange={(v) => setField("voyage_model", v)}
        suggestions={VOYAGE_EMBED_MODELS}
      />
    </section>
  );
}

function HostedGoogle(props: HostedSectionProps) {
  const { sectionActive, baseline, draft, showSecrets, setField } = props;
  return (
    <section className={`space-y-3 rounded-lg border p-4 transition-opacity ${sectionActive ? "" : "opacity-65"}`}>
      <SectionHeader
        title="Google Gemini"
        tag="Gemini + embeds"
        isActive={sectionActive}
        providerId="google"
        setField={setField}
      />
      <SecretInput
        label="Google API Key"
        isSet={baseline.google_api_key__set}
        value={draft.google_api_key ?? ""}
        onChange={(v) => setField("google_api_key", v)}
        visible={showSecrets}
        hint="aistudio.google.com/app/apikey"
      />
      <DatalistInput
        domId="resona-google-chat"
        label="Chat model"
        value={draft.google_model ?? baseline.google_model}
        onChange={(v) => setField("google_model", v)}
        suggestions={GOOGLE_CHAT_MODELS}
      />
      <DatalistInput
        domId="resona-google-embed"
        label="Embedding model"
        value={draft.google_embed_model ?? baseline.google_embed_model}
        onChange={(v) => setField("google_embed_model", v)}
        suggestions={GOOGLE_EMBED_MODELS}
      />
    </section>
  );
}

function HostedKimi(props: HostedSectionProps) {
  const { sectionActive, baseline, draft, showSecrets, setField } = props;
  return (
    <section className={`space-y-3 rounded-lg border p-4 transition-opacity ${sectionActive ? "" : "opacity-65"}`}>
      <SectionHeader
        title="Moonshot Kimi"
        tag="Chat API"
        isActive={sectionActive}
        providerId="kimi"
        setField={setField}
      />
      <SecretInput
        label="Moonshot API Key"
        isSet={baseline.kimi_api_key__set}
        value={draft.kimi_api_key ?? ""}
        onChange={(v) => setField("kimi_api_key", v)}
        visible={showSecrets}
        hint="platform.kimi.ai"
      />
      <DatalistInput
        domId="resona-kimi-chat"
        label="Chat model"
        value={draft.kimi_model ?? baseline.kimi_model}
        onChange={(v) => setField("kimi_model", v)}
        suggestions={KIMI_CHAT_MODELS}
      />
      <DatalistInput
        domId="resona-kimi-base"
        label="Base URL"
        value={draft.kimi_base_url ?? baseline.kimi_base_url}
        onChange={(v) => setField("kimi_base_url", v)}
        hint="Regional endpoint — edit if your account uses the China endpoint."
        suggestions={KIMI_BASE_URL_SUGGESTIONS}
      />
      <p className="text-xs text-muted-foreground border-l-2 border-border pl-3">
        Kimi has no embeddings endpoint. Indexing uses Voyage, then OpenAI, then Ollama.
      </p>
    </section>
  );
}

interface HostedSectionProps {
  sectionActive: boolean;
  baseline: RuntimeSettings;
  draft: Partial<RuntimeSettings>;
  showSecrets: boolean;
  setField: <K extends keyof RuntimeSettings>(key: K, value: RuntimeSettings[K]) => void;
}

function SectionHeader({
  title,
  tag,
  isActive,
  providerId,
  setField,
}: {
  title: string;
  tag?: string;
  isActive: boolean;
  providerId: Exclude<LlmProvider, "none">;
  setField: <K extends keyof RuntimeSettings>(key: K, value: RuntimeSettings[K]) => void;
}) {
  const switchId = useId();

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="text-sm font-medium">{title}</span>
        {tag ? (
          <span className="text-[10px] text-muted-foreground rounded bg-muted px-1.5 py-px">{tag}</span>
        ) : null}
        {isActive ? (
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600">
            <CheckCircle2 className="h-3 w-3 shrink-0" /> active backend
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
            <AlertCircle className="h-3 w-3 shrink-0" /> not selected
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0 ml-auto pt-0.5">
        <Switch
          id={switchId}
          checked={isActive}
          onCheckedChange={(on) => {
            if (on) {
              setField("llm_provider", providerId);
            } else if (isActive) {
              setField("llm_provider", "none");
            }
          }}
        />
        <label htmlFor={switchId} className="text-xs text-muted-foreground cursor-pointer whitespace-nowrap">
          Route AI requests here
        </label>
      </div>
    </div>
  );
}

function SecretInput({
  label,
  value,
  onChange,
  isSet,
  visible,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  isSet: boolean;
  visible: boolean;
  hint?: string;
}) {
  const id = label.replace(/\s+/g, "-").toLowerCase();
  return (
    <div>
      <label htmlFor={`secret-${id}`} className="text-xs font-medium text-muted-foreground flex items-center gap-2">
        {label}
        {isSet ? (
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600">
            <CheckCircle2 className="h-3 w-3" /> stored
          </span>
        ) : null}
      </label>
      <Input
        id={`secret-${id}`}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={isSet ? "Leave blank to keep existing key" : "Paste key here"}
        className="mt-1 font-mono text-xs"
      />
      {hint && <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>}
    </div>
  );
}
