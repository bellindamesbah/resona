"use client";

import { useEffect, useId, useRef, useState } from "react";

export const TOUR_KEY = "resona-tour-v1";

export type TourView = "ask" | "runs" | "papers" | "evidence" | "draft" | "lab" | "updates";

type Step = {
  view: TourView;
  title: string;
  body: string;
};

const STEPS: Step[] = [
  {
    view: "ask",
    title: "Start with a question or a paper",
    body: "Resona is a local research workspace. Ask searches papers already imported into the current project. It returns matching passages and opens the source page. It does not write an AI answer.",
  },
  {
    view: "ask",
    title: "Local, Live, and Replay",
    body: "Local stays on this machine and searches indexed text. Live discovery is disconnected, so nothing is sent to a provider. Replay has no frozen fixture loaded. Default external spend is zero.",
  },
  {
    view: "papers",
    title: "Build the paper library",
    body: "Import PDFs and BibTeX. Identical files are stored once. A catalog entry without a PDF stays metadata only and cannot supply a full-text passage. Search a phrase, then open the matching page.",
  },
  {
    view: "evidence",
    title: "Read the source, not a summary",
    body: "Evidence lists passages from the current search. Open a row to see the page. Studies are not pooled, and a page locator is not a verified measurement.",
  },
  {
    view: "runs",
    title: "Saved questions",
    body: "Each local search is kept as a project. Open one to return to that question. These are saved searches, not completed multi-agent runs.",
  },
  {
    view: "lab",
    title: "The research roles are a map",
    body: "Experiments shows the intended roles: planner, two independent scouts, reader, verifier, methods, and editor, plus three lab roles. None of those roles run yet. Selecting a role only shows its description.",
  },
  {
    view: "draft",
    title: "Manuscript and updates come later",
    body: "Manuscript review, approved edits, and corrected-version updates are not running. A draft is never rewritten in place. Updates will show what a new paper version makes stale.",
  },
  {
    view: "ask",
    title: "Providers stay optional",
    body: "Preferences holds API keys and model IDs. Local search works without them. A hosted model is used only after you choose that provider and save a key.",
  },
];

export function tourWasSeen(): boolean {
  try {
    return window.localStorage.getItem(TOUR_KEY) === "done";
  } catch {
    return false;
  }
}

export function markTourSeen() {
  try {
    window.localStorage.setItem(TOUR_KEY, "done");
  } catch {
    /* private mode */
  }
}

export function AppTour({
  open,
  onClose,
  onView,
}: {
  open: boolean;
  onClose: () => void;
  onView: (view: TourView) => void;
}) {
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  useEffect(() => {
    if (!open) return;
    setIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open || !step) return;
    onView(step.view);
    cardRef.current?.focus();
  }, [open, index, step, onView]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight" || event.key === "Enter") {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (event.key === "Enter" && tag === "BUTTON") return;
        event.preventDefault();
        if (last) onClose();
        else setIndex((value) => Math.min(value + 1, STEPS.length - 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setIndex((value) => Math.max(value - 1, 0));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, last, onClose]);

  if (!open || !step) return null;

  return (
    <div className="tourlayer">
      <div
        ref={cardRef}
        className="tourcard"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="between">
          <span className="eyebrow violet">Tour</span>
          <span className="small tabnums">{index + 1} / {STEPS.length}</span>
        </div>
        <h2 id={titleId} className="space12">{step.title}</h2>
        <p className="sub space8">{step.body}</p>
        <div className="toursteps" aria-hidden>
          {STEPS.map((item, stepIndex) => (
            <span key={item.title} className={stepIndex === index ? "on" : stepIndex < index ? "done" : ""} />
          ))}
        </div>
        <div className="between space16">
          <button className="btn flat" onClick={onClose}>Skip</button>
          <div className="row tight">
            <button className="btn" disabled={index === 0} onClick={() => setIndex((value) => value - 1)}>
              Back
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (last) onClose();
                else setIndex((value) => value + 1);
              }}
            >
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
