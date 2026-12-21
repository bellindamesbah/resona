"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ApiError, api } from "@/lib/api";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Loader2,
  Power,
  ShieldOff,
} from "lucide-react";

interface ShutdownDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Choice = "keep" | "purge";

interface SystemInfo {
  database_path: string | null;
  database_size_bytes: number | null;
  project_count: number;
  paper_count: number;
  annotation_count: number;
  chunk_count: number;
  insight_count: number;
  message_count: number;
}

function formatBytes(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ShutdownDialog({ open, onOpenChange }: ShutdownDialogProps) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice>("keep");
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [doneSummary, setDoneSummary] = useState<{ purge: boolean } | null>(null);

  const reset = useCallback(() => {
    setChoice("keep");
    setConfirmText("");
    setSubmitting(false);
    setDone(false);
    setDoneSummary(null);
    setInfoError(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reset();
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.system.info();
        if (!cancelled) setInfo(res);
      } catch (e) {
        if (cancelled) return;
        setInfo(null);
        setInfoError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error
              ? e.message
              : "Could not reach backend",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, reset]);

  const requirePhrase = choice === "purge";
  const phraseOk = !requirePhrase || confirmText.trim().toUpperCase() === "DELETE";

  const handleShutdown = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await api.system.shutdown(choice === "purge");
      setDoneSummary({ purge: result.purge });
      setDone(true);
    } catch (e) {
      // The backend SIGTERMs itself ~500ms after responding, so a
      // network drop is *expected*. Treat any 0-status / fetch error
      // after submit as success — the response we wanted was the side
      // effect, not the body.
      const networkDrop =
        e instanceof ApiError && (e.status === 0 || e.status >= 500);
      if (networkDrop) {
        setDoneSummary({ purge: choice === "purge" });
        setDone(true);
      } else {
        setSubmitting(false);
        setInfoError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error
              ? e.message
              : "Shutdown request failed",
        );
      }
    }
  };

  const summaryStat = (label: string, value: number | string) => (
    <div key={label} className="rounded-md border bg-muted/30 px-2 py-1.5">
      <div className="font-mono text-xs">{value}</div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {done ? (
          <div className="space-y-4 text-center py-2">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <DialogTitle className="text-base">Resona backend stopped</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {doneSummary?.purge
                ? "Database wiped. Run the backend again with a fresh slate."
                : "Your data is safe and will be there when you launch the backend again."}
            </DialogDescription>
            <div className="rounded-md border bg-muted/30 p-3 text-left text-xs text-muted-foreground">
              You can close this tab. To start Resona again, run{" "}
              <code className="font-mono">uv run uvicorn app.main:app --reload</code> from{" "}
              <code className="font-mono">backend/</code>.
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Power className="h-4 w-4" />
                Shut down Resona
              </DialogTitle>
              <DialogDescription>
                Stops the local backend process. You can keep your workspace for
                next time or wipe everything now.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              {/* Snapshot */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Database className="h-3.5 w-3.5" />
                  Current workspace
                </div>
                {infoError ? (
                  <div className="text-xs text-destructive">{infoError}</div>
                ) : info ? (
                  <div className="grid grid-cols-3 gap-2">
                    {summaryStat("projects", info.project_count)}
                    {summaryStat("papers", info.paper_count)}
                    {summaryStat("messages", info.message_count)}
                    {summaryStat("annotations", info.annotation_count)}
                    {summaryStat("chunks", info.chunk_count)}
                    {summaryStat("size", formatBytes(info.database_size_bytes))}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading workspace size…
                  </div>
                )}
                {info?.database_path ? (
                  <div className="truncate text-[10px] text-muted-foreground font-mono">
                    {info.database_path}
                  </div>
                ) : null}
              </div>

              <Separator />

              {/* Choice */}
              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-muted-foreground mb-1">
                  When the backend stops…
                </legend>
                <ChoiceRow
                  selected={choice === "keep"}
                  onSelect={() => setChoice("keep")}
                  title="Keep my data"
                  description="Database stays put. Everything restores on next launch."
                  badge="Recommended"
                />
                <ChoiceRow
                  selected={choice === "purge"}
                  onSelect={() => setChoice("purge")}
                  title="Delete all data"
                  description="Drops every project, paper, message, annotation, chunk and embedding. Cannot be undone."
                  destructive
                />
              </fieldset>

              {requirePhrase ? (
                <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-destructive">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Type <span className="font-mono">DELETE</span> to confirm
                  </div>
                  <input
                    autoFocus
                    type="text"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder="DELETE"
                    className="w-full rounded-md border bg-background px-3 py-1.5 font-mono text-sm"
                  />
                </div>
              ) : null}
            </div>

            <DialogFooter className="gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button
                variant={choice === "purge" ? "destructive" : "default"}
                onClick={handleShutdown}
                disabled={submitting || !phraseOk}
              >
                {submitting ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : choice === "purge" ? (
                  <ShieldOff className="mr-1 h-4 w-4" />
                ) : (
                  <Power className="mr-1 h-4 w-4" />
                )}
                {choice === "purge" ? "Delete data & shut down" : "Shut down"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChoiceRow({
  selected,
  onSelect,
  title,
  description,
  badge,
  destructive = false,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description: string;
  badge?: string;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left transition-colors ${
        selected
          ? destructive
            ? "border-destructive/60 bg-destructive/5"
            : "border-primary bg-primary/5"
          : "border-border hover:bg-accent"
      }`}
    >
      <input
        type="radio"
        checked={selected}
        readOnly
        className="mt-1 accent-primary"
        tabIndex={-1}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={`text-sm font-medium ${
              destructive ? "text-destructive" : "text-foreground"
            }`}
          >
            {title}
          </span>
          {badge ? (
            <Badge variant="secondary" className="text-[10px]">
              {badge}
            </Badge>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
    </button>
  );
}
