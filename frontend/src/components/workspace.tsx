"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  Database,
  FileText,
  FlaskConical,
  History,
  Layers3,
  LibraryBig,
  ListChecks,
  LockKeyhole,
  NotebookPen,
  PanelLeft,
  Paperclip,
  Play,
  Plus,
  Scale,
  ScanEye,
  Search,
  Settings2,
  ShieldCheck,
  SquarePen,
  Telescope,
  Upload,
} from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { SettingsModal } from "@/components/settings-modal";
import { PaperReader } from "@/components/paper-reader";
import { AppTour, markTourSeen, tourWasSeen, type TourView } from "@/components/app-tour";
import type { Paper, ResearchProject, SearchHit } from "@/types";
import "@/styles/workspace.css";

type View = "ask" | "runs" | "papers" | "evidence" | "draft" | "lab" | "updates";
type Mode = "local" | "live" | "replay";

const NAV: { id: View; label: string; icon: typeof SquarePen }[] = [
  { id: "ask", label: "Ask", icon: SquarePen },
  { id: "runs", label: "Research runs", icon: History },
  { id: "papers", label: "Paper library", icon: LibraryBig },
  { id: "evidence", label: "Evidence", icon: Layers3 },
  { id: "draft", label: "Manuscript", icon: NotebookPen },
  { id: "lab", label: "Experiments", icon: FlaskConical },
  { id: "updates", label: "Updates", icon: Bell },
];

const TOUR_NAV = new Set<string>(["ask", "runs", "papers", "evidence", "draft", "lab", "updates"]);

const TEAM = [
  { name: "Planner", icon: ListChecks, color: "#6351d4", bg: "#eeebff", text: "Defines a testable question, outcome and stopping rule." },
  { name: "Direct scout", icon: Telescope, color: "#2166bc", bg: "#e9f3ff", text: "Searches for direct tests. It cannot see the challenge scout." },
  { name: "Challenge scout", icon: ScanEye, color: "#b76822", bg: "#fff2df", text: "Searches separately for negative results and boundary cases." },
  { name: "Index", icon: Database, color: "#466381", bg: "#edf1f7", text: "Resolves versions and stores searchable text with its source." },
  { name: "Reader", icon: BookOpen, color: "#2465bd", bg: "#e7f3ff", text: "Extracts observations without the preferred conclusion." },
  { name: "Verifier", icon: ShieldCheck, color: "#117968", bg: "#e6f6ef", text: "Checks the source independently before any comparison." },
  { name: "Methods", icon: Scale, color: "#9b53b6", bg: "#f6ebfb", text: "Separates observations from causal claims." },
  { name: "Editor", icon: NotebookPen, color: "#5a49d8", bg: "#eeeaff", text: "Drafts a short cited brief. Only you can approve manuscript text." },
] as const;

const LAB = [
  { name: "Experimental designer", text: "Hypotheses, protocols, baselines and ablations. Prepares the plan and waits for approval." },
  { name: "Research engineer", text: "Writes code, runs the experiment in a sandbox, and keeps the logs." },
  { name: "Statistician", text: "Significance, confidence intervals, bias and robustness. Produces the figures." },
] as const;

const POSITIONS: [number, number][] = [
  [8, 44], [25, 20], [25, 69], [42, 44], [59, 20], [59, 69], [76, 44], [92, 44],
];
const EDGES: [number, number][] = [
  [0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 5], [4, 6], [5, 6], [6, 7],
];

const LAB_QUESTION =
  "Design and run an experiment to determine whether memory compressed by a weaker model limits the reasoning capabilities of a stronger model.";

export function Workspace({
  paperId,
  paperPage = 1,
  paperQuery = "",
  onPaperPage,
}: {
  paperId?: number;
  paperPage?: number;
  paperQuery?: string;
  onPaperPage?: (page: number, query?: string) => void;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const requested = searchParams.get("view");
  const [view, setView] = useState<View>(
    requested === "runs" || requested === "papers" || requested === "evidence" || requested === "draft" || requested === "lab" || requested === "updates"
      ? requested
      : "ask",
  );
  const [mode, setMode] = useState<Mode>("local");
  const [modeOpen, setModeOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [active, setActive] = useState<ResearchProject | null>(null);
  const [question, setQuestion] = useState("");
  const [depth, setDepth] = useState<"quick" | "deep">("deep");
  const [papers, setPapers] = useState<Paper[]>([]);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [askHits, setAskHits] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<number | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      const rows = await api.research.list();
      setProjects(rows);
      setActive((current) => current ?? rows[0] ?? null);
    } catch {
      setNotice("The API is not reachable. Start it with make dev.");
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const loadPapers = useCallback(async (projectId: number) => {
    try {
      setPapers(await api.papers.list(projectId));
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "Could not load papers");
    }
  }, []);

  useEffect(() => {
    if (active) void loadPapers(active.id);
    else setPapers([]);
  }, [active, loadPapers]);

  useEffect(() => {
    if (!active || query.trim().length < 3) {
      setHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      const loose = !query.trim().startsWith('"') && query.trim().split(/\s+/).length > 3;
      void api.library.search(active.id, query.trim(), loose).then(setHits).catch(() => setHits([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [active, query]);

  useEffect(() => {
    if (!tourWasSeen()) setTourOpen(true);
  }, []);

  const closeTour = useCallback(() => {
    markTourSeen();
    setTourOpen(false);
  }, []);

  const showTourView = useCallback((next: TourView) => {
    setView(next);
    setNavOpen(false);
    setModeOpen(false);
    if (paperId) router.push(next === "ask" ? "/" : `/?view=${next}`);
  }, [paperId, router]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (tourOpen) return;
      if (event.key === "n" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        setQuestion("");
        setView("ask");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tourOpen]);

  const go = (next: View) => {
    setView(next);
    setNavOpen(false);
    setModeOpen(false);
    if (paperId) router.push(next === "ask" ? "/" : `/?view=${next}`);
  };

  const openPaper = (id: number, page?: number, query?: string) => {
    const params = new URLSearchParams();
    if (page) params.set("page", String(page));
    if (query) params.set("q", query);
    const suffix = params.toString();
    router.push(`/papers/${id}${suffix ? `?${suffix}` : ""}`);
  };

  const ask = async () => {
    const text = question.trim();
    if (!text) return;
    if (mode === "live") {
      setNotice("Live discovery is disconnected. No provider is configured, and nothing leaves this machine.");
      return;
    }
    if (mode === "replay") {
      setNotice("Replay fixtures are not loaded in this workspace. Ask in Local mode.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      let project = active;
      if (!project) {
        project = await api.research.create(text, { local: true });
        setProjects((rows) => [project!, ...rows]);
      } else if (project.query !== text) {
        project = await api.research.update(project.id, { query: text });
        setProjects((rows) => rows.map((row) => (row.id === project!.id ? project! : row)));
      }
      setActive(project);
      const found = await api.library.search(project.id, text, depth === "deep").catch(() => [] as SearchHit[]);
      setAskHits(found);
      setSearched(true);
      setQuery(text);
      if (found.length === 0) {
        setNotice("No local passages matched. Import PDFs into this project, then search again.");
      }
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "Could not start the question");
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    let project = active;
    if (!project) {
      try {
        project = await api.research.create(question.trim() || "Local library", { local: true });
        setProjects((rows) => [project!, ...rows]);
        setActive(project);
      } catch (error) {
        setNotice(error instanceof ApiError ? error.message : "Could not open a local project");
        return;
      }
    }
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        await api.papers.upload(project.id, file);
      }
      await loadPapers(project.id);
      go("papers");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const page = paperId ? { id: "papers" as View, label: "Full text" } : (NAV.find((item) => item.id === view) ?? NAV[0]);
  const fullText = papers.filter((paper) => paper.has_full_text).length;
  const metadataOnly = papers.filter((paper) => paper.ingest_status === "metadata_only").length;

  return (
    <div className={`rs-workspace${compact ? " compact" : ""}${navOpen ? " navopen" : ""}`}>
      <button id="scrim" aria-label="Close sidebar" onClick={() => setNavOpen(false)} />
      <aside id="sidebar">
        <div className="brandline">
          <button className="brand" onClick={() => go("ask")}>
            <img src="/resona-mark.svg" alt="" />
            Resona
          </button>
          <button className="mini" aria-label="Collapse sidebar" onClick={() => setCompact(true)}>
            <PanelLeft size={18} />
          </button>
        </div>
        <button className="newQ" onClick={() => { setQuestion(""); go("ask"); }}>
          <Plus size={16} />
          New research
          <kbd className="push">N</kbd>
        </button>
        <div className="slabel">Workspace</div>
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav${(paperId ? item.id === "papers" : view === item.id) ? " current" : ""}`}
              data-tour={TOUR_NAV.has(item.id) ? item.id : undefined}
              onClick={() => go(item.id)}
            >
              <Icon size={18} />
              {item.label}
              {item.id === "papers" && papers.length > 0 ? (
                <span className="push navnum">{papers.length}</span>
              ) : null}
            </button>
          );
        })}
        <div className="slabel">Projects</div>
        {projects.length === 0 ? (
          <p className="sub" style={{ padding: "0 12px" }}>No projects yet.</p>
        ) : (
          projects.slice(0, 8).map((project) => (
            <button
              key={project.id}
              className="nav"
              onClick={() => { setActive(project); setQuestion(project.query); go("ask"); }}
            >
              <span className="projdot">{project.query.slice(0, 1).toUpperCase()}</span>
              <span className="clip">{project.query}</span>
              {active?.id === project.id ? <Check className="push" size={16} color="#5646d8" /> : null}
            </button>
          ))
        )}
        <div className="sidefoot">
          <button className="nav" onClick={() => setTourOpen(true)}>
            <BookOpen size={18} />
            Tour
          </button>
          <button className="nav" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={18} />
            Preferences
          </button>
          <div className="user">
            <span className="avatar" aria-hidden>R</span>
            <span className="left">
              Local workspace
              <small>No account in v1</small>
            </span>
          </div>
        </div>
      </aside>

      <div id="workspace">
        <header id="top">
          <div className="crumb">
            <button className="mini openrail" aria-label="Open sidebar" onClick={() => { setCompact(false); setNavOpen(true); }}>
              <PanelLeft size={18} />
            </button>
            <span className="clip">{active ? active.query : "Resona"}</span>
            <span className="slash">/</span>
            <span className="label">{page.label}</span>
          </div>
          <div className="row tight nowrap">
            <button className={`modebtn ${mode}`} onClick={() => setModeOpen((open) => !open)}>
              <LockKeyhole size={15} />
              {mode === "local" ? "Local" : mode === "live" ? "Live" : "Replay"}
              <span className="replayWords">mode</span>
              <ChevronDown size={14} />
            </button>
          </div>
        </header>
        <main id="main" className={paperId ? "papers" : view}>
          {paperId ? (
            <PaperReader
              paperId={paperId}
              page={paperPage}
              needle={paperQuery}
              onPage={(next, query) => onPaperPage?.(next, query)}
            />
          ) : null}
          {paperId ? null : modeOpen ? (
            <div className="box" style={{ marginBottom: 18 }}>
              <div className="stack">
                <button className="nav" onClick={() => { setMode("local"); setModeOpen(false); }}>
                  <LockKeyhole size={16} /> Local — private indexed papers only
                </button>
                <button className="nav" onClick={() => { setMode("live"); setModeOpen(false); setNotice("Live discovery stays disconnected until a provider and budget are configured."); }}>
                  Live — disconnected. Nothing is sent.
                </button>
                <button className="nav" onClick={() => { setMode("replay"); setModeOpen(false); }}>
                  Replay — no frozen fixture is loaded
                </button>
              </div>
            </div>
          ) : null}
          {paperId ? null : notice ? <div className="warnbox" style={{ marginBottom: 16 }}>{notice}</div> : null}
          {!paperId && view === "ask" ? (
            <Ask
              question={question}
              depth={depth}
              busy={busy}
              onQuestion={setQuestion}
              onDepth={setDepth}
              onRun={() => void ask()}
              onAttach={() => fileRef.current?.click()}
              onSuggest={() => { setQuestion(LAB_QUESTION); setDepth("deep"); }}
              hits={askHits}
              searched={searched}
              recent={projects.slice(0, 2)}
              onOpenHit={(hit) => openPaper(hit.paper_id, hit.page, question)}
              onOpenRecent={(project) => { setActive(project); setQuestion(project.query); setSearched(false); setAskHits([]); }}
              onLibrary={() => go("papers")}
            />
          ) : null}
          {!paperId && view === "runs" ? (
            <Runs
              projects={projects}
              activeId={active?.id ?? null}
              onOpen={(project) => { setActive(project); setQuestion(project.query); go("ask"); }}
            />
          ) : null}
          {!paperId && view === "papers" ? (
            <Library
              papers={papers}
              hits={hits}
              query={query}
              fullText={fullText}
              metadataOnly={metadataOnly}
              busy={busy}
              onQuery={setQuery}
              onImport={() => fileRef.current?.click()}
              onOpen={(paper, page) => openPaper(paper.id, page)}
              onOpenHit={(hit) => openPaper(hit.paper_id, hit.page, query)}
            />
          ) : null}
          {!paperId && view === "evidence" ? <Evidence hits={hits} onOpen={(hit) => openPaper(hit.paper_id, hit.page, query)} /> : null}
          {!paperId && view === "draft" ? <Manuscript /> : null}
          {!paperId && view === "lab" ? (
            <Lab
              selected={selectedRole}
              onSelect={setSelectedRole}
              onUseQuestion={() => { setQuestion(LAB_QUESTION); go("ask"); }}
            />
          ) : null}
          {!paperId && view === "updates" ? <Updates /> : null}
        </main>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.bib,application/pdf"
        multiple
        hidden
        onChange={(event) => void upload(event.target.files)}
      />
      <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
      <AppTour open={tourOpen} onClose={closeTour} onView={showTourView} />
    </div>
  );
}

function Ask({
  question,
  depth,
  busy,
  onQuestion,
  onDepth,
  onRun,
  onAttach,
  onSuggest,
  hits,
  searched,
  recent,
  onOpenHit,
  onOpenRecent,
  onLibrary,
}: {
  question: string;
  depth: "quick" | "deep";
  busy: boolean;
  onQuestion: (value: string) => void;
  onDepth: (value: "quick" | "deep") => void;
  onRun: () => void;
  onAttach: () => void;
  onSuggest: () => void;
  hits: SearchHit[];
  searched: boolean;
  recent: ResearchProject[];
  onOpenHit: (hit: SearchHit) => void;
  onOpenRecent: (project: ResearchProject) => void;
  onLibrary: () => void;
}) {
  return (
    <>
      <section className="hero">
        <Wave />
        <div className="eyebrow">Research workspace</div>
        <h1>What are you investigating?</h1>
      </section>
      <div className="composer">
        <textarea
          aria-label="Research question"
          maxLength={1800}
          placeholder="Ask a research question or paste a claim to investigate…"
          value={question}
          onChange={(event) => onQuestion(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              onRun();
            }
          }}
        />
        <div className="composebar">
          <div className="row">
            <button className="btn" onClick={onAttach} aria-label="Attach papers">
              <Paperclip size={16} />
            </button>
            <button className="btn shade" onClick={() => onDepth(depth === "deep" ? "quick" : "deep")}>
              {depth === "deep" ? "Ranked search" : "Exact phrase"}
              <ChevronDown size={14} />
            </button>
            <button className="btn" onClick={onLibrary}>
              <LibraryBig size={16} />
              Library
            </button>
          </div>
          <button className="btn primary lg" id="runButton" disabled={busy || !question.trim()} onClick={onRun}>
            <Search size={16} />
            {busy ? "Searching…" : "Search library"}
          </button>
        </div>
      </div>
      <div className="underbar">
        <LockKeyhole size={14} />
        Local search across imported papers. No AI answer is generated.
        <button className="textlink push" onClick={onSuggest}>Use the lab question</button>
      </div>
      {searched ? (
        <div className="space24">
          <div className="between planbar">
            <h2>Local paper search</h2>
            <button className="textlink" onClick={onLibrary}>Open library</button>
          </div>
          {hits.length === 0 ? (
            <div className="box">
              <h3>No matching passages</h3>
              <p className="sub space8">Import a PDF, then search a phrase that appears in the text.</p>
            </div>
          ) : (
            <div className="stack">
              {hits.map((hit) => (
                <button key={`${hit.passage_id}-${hit.page}`} className="recentItem" onClick={() => onOpenHit(hit)}>
                  <span className="fileic"><Search size={16} /></span>
                  <span className="left wrap">
                    {hit.title}
                    <span className="meta">Page {hit.page} · {hit.excerpt}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space24">
          <div className="between planbar">
            <h2>Local paper search</h2>
            <button className="textlink" onClick={onAttach}>Import papers</button>
          </div>
          <div className="box">
            <h3>Search saved evidence and imported text</h3>
            <p className="sub space8">
              Search PDFs by keyword or exact phrase and jump to the matching page. Agent roles stay idle until a reviewed run exists.
            </p>
          </div>
        </div>
      )}
      {recent.length > 0 ? (
        <>
          <div className="between pastbar">
            <h2>Recent research</h2>
          </div>
          {recent.map((project) => (
            <button key={project.id} className="recentItem" onClick={() => onOpenRecent(project)}>
              <span className="fileic"><History size={16} /></span>
              <span className="left wrap">
                {project.query}
                <span className="meta">Local search</span>
              </span>
            </button>
          ))}
        </>
      ) : null}
    </>
  );
}

function Wave() {
  const paths: string[] = [];
  for (let i = 0; i < 18; i++) {
    const pts: string[] = [];
    for (let j = 0; j <= 48; j++) {
      const t = j / 48;
      const u = i / 17;
      const x = t * 360;
      const y = 62 + Math.sin(6 * t + u * 2.7) * 19 + Math.cos(10 * t + u * 3.4) * 17 + (u - 0.5) * Math.sin(t * 3.1) * 41 + 10 * t;
      pts.push(`${j ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    paths.push(pts.join(""));
  }
  return (
    <svg viewBox="0 0 360 130" className="art" aria-hidden="true">
      <defs>
        <linearGradient id="wave">
          <stop stopColor="#8972fb" stopOpacity="0" />
          <stop offset=".3" stopColor="#8b76f0" stopOpacity=".29" />
          <stop offset=".66" stopColor="#5744e0" stopOpacity=".52" />
          <stop offset="1" stopColor="#689ce3" stopOpacity="0" />
        </linearGradient>
      </defs>
      {paths.map((d) => (
        <path key={d} d={d} fill="none" stroke="url(#wave)" strokeWidth=".85" />
      ))}
    </svg>
  );
}

function Runs({
  projects,
  activeId,
  onOpen,
}: {
  projects: ResearchProject[];
  activeId: number | null;
  onOpen: (project: ResearchProject) => void;
}) {
  if (projects.length === 0) {
    return (
      <div className="empty">
        <History />
        <h3>No research runs</h3>
        <p className="sub">Ask a question to start one. Nothing is fetched until you do.</p>
      </div>
    );
  }
  return (
    <>
      <div className="between start">
        <div>
          <h1>Research runs</h1>
          <p className="sub space8">Each project keeps its question, papers and later reviews.</p>
        </div>
      </div>
      <div className="stack space24">
        {projects.map((project) => (
          <button key={project.id} className="lineitem" onClick={() => onOpen(project)}>
            <Activity size={18} />
            <span className="left">
              <strong>{project.query}</strong>
              <span className="sub">{project.status} · {project.papers_fetched} papers fetched</span>
            </span>
            {project.id === activeId ? <span className="pill v">Current</span> : null}
          </button>
        ))}
      </div>
    </>
  );
}

function Library({
  papers,
  hits,
  query,
  fullText,
  metadataOnly,
  busy,
  onQuery,
  onImport,
  onOpen,
  onOpenHit,
}: {
  papers: Paper[];
  hits: SearchHit[];
  query: string;
  fullText: number;
  metadataOnly: number;
  busy: boolean;
  onQuery: (value: string) => void;
  onImport: () => void;
  onOpen: (paper: Paper, page?: number) => void;
  onOpenHit: (hit: SearchHit) => void;
}) {
  return (
    <>
      <div className="between start">
        <div>
          <h1>Paper library</h1>
          <p className="sub space8">
            {papers.length} works · {fullText} indexed PDF{fullText === 1 ? "" : "s"}
            {metadataOnly ? ` · ${metadataOnly} metadata record${metadataOnly === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <button className="btn primary" onClick={onImport} disabled={busy}>
          <Upload size={16} />
          Import papers
        </button>
      </div>
      <div className="row space24">
        <div className="search left wrapMob">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search library"
            placeholder='Search papers, authors, passages or “exact phrases”'
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
        </div>
      </div>
      {hits.length > 0 ? (
        <div className="pane space16">
          {hits.map((hit) => (
            <article key={`${hit.passage_id}-${hit.page}`} className="record">
              <span className="fileic purple"><FileText size={16} /></span>
              <div className="left">
                <button className="recordTitle" onClick={() => onOpenHit(hit)}>{hit.title}</button>
                <div className="row tight space8">
                  <span className="pill">Page {hit.page}</span>
                  <span className="pill">{hit.has_full_text ? "Local PDF" : "Metadata only"}</span>
                </div>
                <button className="excerpt wrap" onClick={() => onOpenHit(hit)}>{hit.excerpt}</button>
              </div>
            </article>
          ))}
        </div>
      ) : papers.length === 0 ? (
        <div className="empty">
          <LibraryBig />
          <h3>No papers yet</h3>
          <p className="sub">Import a PDF or BibTeX file. A renamed copy of the same file stays one work.</p>
        </div>
      ) : (
        <div className="pane space16">
          {papers.map((paper) => (
            <article key={paper.id} className="record">
              <span className={`fileic${paper.has_full_text ? " purple" : paper.ingest_status === "metadata_only" ? " orange" : ""}`}>
                <FileText size={16} />
              </span>
              <div className="left">
                <button className="recordTitle" onClick={() => onOpen(paper)}>{paper.title}</button>
                <div className="space4 sub">{paper.authors?.join(", ")}</div>
                <div className="row tight space8">
                  <span className="pill">
                    {paper.ingest_status === "metadata_only"
                      ? "Metadata only"
                      : paper.page_count
                        ? `${paper.page_count} pages`
                        : paper.ingest_status || "Pending"}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

function Evidence({ hits, onOpen }: { hits: SearchHit[]; onOpen: (hit: SearchHit) => void }) {
  if (hits.length === 0) {
    return (
      <div className="empty">
        <Layers3 />
        <h3>No compared evidence</h3>
        <p className="sub">Search the library for a phrase. Matching pages open on the original PDF. Studies are not pooled.</p>
      </div>
    );
  }
  return (
    <>
      <h1>Evidence</h1>
      <p className="sub space8">Passages from the current search. Open a row to see the source page.</p>
      <div className="scroll space16">
        <table>
          <thead>
            <tr>
              <th scope="col">Study</th>
              <th scope="col">Page</th>
              <th scope="col">Excerpt</th>
              <th scope="col">Coverage</th>
            </tr>
          </thead>
          <tbody>
            {hits.map((hit) => (
              <tr key={hit.passage_id} onClick={() => onOpen(hit)} style={{ cursor: "pointer" }}>
                <td>{hit.title}</td>
                <td>{hit.page}</td>
                <td>{hit.excerpt}</td>
                <td>{hit.has_full_text ? "Full text" : "Not full text"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Manuscript() {
  return (
    <>
      <h1>Manuscript</h1>
      <p className="sub space8 reading">
        Unsupported sentences will be listed first. Suggested edits stay on a copy until you accept each one. Nothing here rewrites the original.
      </p>
      <div className="empty">
        <NotebookPen />
        <h3>No manuscript loaded</h3>
        <p className="sub">Paste or import a draft after a reviewed brief exists. Export stays closed until a person approves the current revision.</p>
      </div>
    </>
  );
}

function Lab({
  selected,
  onSelect,
  onUseQuestion,
}: {
  selected: number | null;
  onSelect: (index: number) => void;
  onUseQuestion: () => void;
}) {
  return (
    <>
      <div className="between start">
        <div>
          <div className="eyebrow violet" style={{ marginBottom: 8 }}>Research lab</div>
          <h1>Ten roles, one approval</h1>
          <p className="sub space8 reading">
            The first seven roles read, check and draft. The lab roles design a protocol, estimate cost, and wait. They do not run experiments in this version.
          </p>
        </div>
      </div>
      <div className="graph space24">
        <Flow selected={selected} onSelect={onSelect} />
        <div className="graphfoot between">
          <span className="small">Select a role to inspect its work</span>
          <span className="small hideMob">Seven reading roles · three lab roles not running</span>
        </div>
      </div>
      {selected != null && selected < TEAM.length ? (
        <div className="box space16">
          <h3>{TEAM[selected].name}</h3>
          <p className="sub space8">{TEAM[selected].text}</p>
        </div>
      ) : null}
      <h2 className="space24">Still to build</h2>
      <div className="stack space16">
        {LAB.map((role) => (
          <div key={role.name} className="lineitem">
            <FlaskConical size={18} />
            <span className="left">
              <strong>{role.name}</strong>
              <span className="sub">{role.text}</span>
            </span>
            <span className="pill a">Not running</span>
          </div>
        ))}
      </div>
      <div className="box space24">
        <h3>A question for the lab</h3>
        <p className="space8">{LAB_QUESTION}</p>
        <p className="sub">
          When this is built, Resona will prepare the protocol, estimate GPU cost, wait for your approval, run the sandbox, and return figures. Today it only keeps the question.
        </p>
        <button className="btn primary space16" onClick={onUseQuestion}>Use this question</button>
      </div>
    </>
  );
}

function Flow({ selected, onSelect }: { selected: number | null; onSelect: (index: number) => void }) {
  return (
    <div className="diagram" aria-label="Research roles">
      <svg className="wire" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {EDGES.map(([from, to]) => {
          const [x, y] = POSITIONS[from];
          const [a, b] = POSITIONS[to];
          const mid = (x + a) / 2;
          return <path key={`${from}-${to}`} d={`M${x} ${y} C ${mid} ${y} ${mid} ${b} ${a} ${b}`} />;
        })}
      </svg>
      {TEAM.map((role, index) => {
        const Icon = role.icon;
        return (
          <button
            key={role.name}
            className={`node${selected === index ? " running" : ""}`}
            style={{ left: `${POSITIONS[index][0]}%`, top: `${POSITIONS[index][1]}%`, ["--t" as string]: role.color, ["--bg" as string]: role.bg }}
            aria-label={role.name}
            onClick={() => onSelect(index)}
          >
            <span className="bubble"><Icon size={18} /></span>
            <span className="tag">{role.name}</span>
          </button>
        );
      })}
    </div>
  );
}

function Updates() {
  return (
    <div className="empty">
      <Bell />
      <h3>No updates</h3>
      <p className="sub">A corrected version of a paper will show the new evidence and the statements it makes stale. Recurring checks stay off.</p>
    </div>
  );
}
