"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { api } from "@/lib/api";
import type { Paper } from "@/types";

type Passage = { id: number; page: number; text: string };

function norm(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function PaperReader({
  paperId,
  page,
  needle,
  onPage,
}: {
  paperId: number;
  page: number;
  needle: string;
  onPage: (page: number, needle?: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [passages, setPassages] = useState<Passage[]>([]);
  const [find, setFind] = useState(needle);
  const [status, setStatus] = useState("Rendering local document…");
  const [error, setError] = useState<string | null>(null);
  const max = paper?.page_count || 1;
  const current = Math.min(max, Math.max(1, page));

  useEffect(() => {
    setFind(needle);
  }, [needle]);

  useEffect(() => {
    let cancelled = false;
    void api.papers.get(paperId).then((row) => {
      if (!cancelled) setPaper(row);
    }).catch((err: Error) => {
      if (!cancelled) setError(err.message);
    });
    void api.library.passages(paperId).then((rows) => {
      if (!cancelled) setPassages(rows);
    }).catch(() => {
      if (!cancelled) setPassages([]);
    });
    return () => {
      cancelled = true;
    };
  }, [paperId]);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    const box = boxRef.current;
    if (!canvas || !box || !paper?.has_full_text) return;
    setStatus("Rendering local document…");
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const doc = await pdfjs.getDocument({ url: api.library.pdfUrl(paperId) }).promise;
        if (cancelled) return;
        const pdfPage = await doc.getPage(current);
        const base = pdfPage.getViewport({ scale: 1 });
        const width = Math.max(380, (viewRef.current?.clientWidth || 720) - 43);
        const scale = width / base.width;
        const viewport = pdfPage.getViewport({ scale });
        const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
        canvas.width = Math.round(viewport.width * ratio);
        canvas.height = Math.round(viewport.height * ratio);
        box.style.width = `${width}px`;
        const context = canvas.getContext("2d");
        if (!context) return;
        await pdfPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: [ratio, 0, 0, ratio, 0, 0],
        }).promise;
        box.querySelectorAll(".pdfhilite").forEach((node) => node.remove());
        const text = await pdfPage.getTextContent();
        if (cancelled) return;
        const words = text.items.filter((item): item is typeof item & { str: string; transform: number[]; width: number } => "str" in item && Boolean(item.str?.trim()));
        const joined = words.map((item) => norm(item.str)).join(" ");
        const query = norm(find);
        const starts: number[] = [];
        if (query) {
          let offset = 0;
          while (starts.length < 80) {
            const at = joined.indexOf(query, offset);
            if (at < 0) break;
            starts.push(at);
            offset = at + Math.max(query.length, 1);
          }
        }
        let cursor = 0;
        for (const item of words) {
          const len = norm(item.str).length;
          if (starts.some((start) => start < cursor + len && start + query.length > cursor)) {
            const tx = pdfjs.Util.transform(viewport.transform, item.transform);
            const height = Math.hypot(tx[2], tx[3]);
            const mark = document.createElement("div");
            mark.className = "pdfhilite";
            mark.style.cssText = `left:${tx[4]}px;top:${tx[5] - height * 0.91}px;width:${Math.max(2, item.width * scale)}px;height:${height * 1.19}px`;
            box.append(mark);
          }
          cursor += len + 1;
        }
        const first = box.querySelector(".pdfhilite");
        if (first && viewRef.current) {
          viewRef.current.scrollTop = Math.max(0, (first as HTMLElement).offsetTop - viewRef.current.clientHeight * 0.38);
        }
        setStatus(
          (query
            ? starts.length
              ? `${starts.length} matching passage${starts.length === 1 ? "" : "s"} highlighted on this page. `
              : "No text match on this page. "
            : "") + "Local PDF",
        );
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Rendering failed");
          setStatus("Rendering failed");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [paper, paperId, current, find]);

  const pageText = passages.find((row) => row.page === current)?.text || "";

  const findNext = () => {
    const query = norm(find);
    if (!query || passages.length === 0) return;
    for (let i = 0; i < passages.length; i++) {
      const row = passages[(current - 1 + i) % passages.length];
      if (norm(row.text).includes(query)) {
        onPage(row.page, find);
        return;
      }
    }
    setStatus("No match in this document.");
  };

  if (error && !paper) {
    return <div className="warnbox">{error}</div>;
  }
  if (!paper) {
    return <div className="note">Opening the paper…</div>;
  }

  return (
    <div className="pane">
      <div className="paperhead">
        <div className="row">
          <span className="pill v">{paper?.has_full_text ? "Local PDF" : "Metadata only"}</span>
          {paper?.ingest_status ? <span className="pill">{paper.ingest_status}</span> : null}
        </div>
        <h2 className="space12 wrap">{paper?.title || "Paper"}</h2>
        <p className="sub space8 wrap">{paper?.authors?.join(", ")}</p>
      </div>
      <div className="pad">
        <div className="between">
          <div className="row tight">
            <button className="mini" aria-label="Previous page" disabled={current <= 1} onClick={() => onPage(current - 1, find)}>
              <ChevronLeft size={16} />
            </button>
            <span className="sub tabnums">Page {current} of {max}</span>
            <button className="mini" aria-label="Next page" disabled={current >= max} onClick={() => onPage(current + 1, find)}>
              <ChevronRight size={16} />
            </button>
          </div>
          {paper?.has_full_text ? (
            <a className="btn" href={api.library.pdfUrl(paperId)} download>
              <Download size={16} />
              Save PDF
            </a>
          ) : null}
        </div>
        <div className="search space12">
          <Search size={16} />
          <input
            aria-label="Find in PDF"
            placeholder="Find in PDF"
            value={find}
            onChange={(event) => setFind(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") findNext();
            }}
          />
          <button className="textlink" onClick={findNext}>Find</button>
        </div>
      </div>
      {paper?.has_full_text ? (
        <div className="pdfview" ref={viewRef}>
          <div className="pdfpage" ref={boxRef}>
            <canvas ref={canvasRef} />
          </div>
        </div>
      ) : (
        <div className="warnbox" style={{ margin: 16 }}>Metadata only. Import a full paper to verify its findings.</div>
      )}
      <div className="pad small">{status}</div>
      {pageText ? (
        <div className="pad">
          <h4>Extracted text · page {current}</h4>
          <div className="sheet space12"><p className="wrap">{pageText}</p></div>
        </div>
      ) : null}
      {error ? <div className="warnbox" style={{ margin: 16 }}>{error}</div> : null}
    </div>
  );
}
