import type { Cloud, Graph, Incident, Workload } from "./engine";

/** A saved sandbox design: the pipeline plus the workload, cloud and incident to run it with. */
export interface Saved {
  id: string;
  name: string;
  description: string;
  savedAt: string;
  graph: Graph;
  workload: Workload;
  cloud?: Cloud;
  incident?: Incident;
}

/** Local-first progress: everything lives in this browser. */
export interface Progress {
  sandbox?: { graph: Graph; workload: Workload; cloud?: Cloud };
  scenarios?: Saved[];
  /** which "Try this" steps are ticked, per starting point (by title) */
  tried?: Record<string, number[]>;
  /** challenge ids whose goals were all met at least once */
  solved?: string[];
  /** lesson slugs marked as done */
  lessonsDone?: string[];
  /** SQL exercise ids answered correctly, and the query last typed for each ("free" is the playground) */
  sqlSolved?: string[];
  sqlDrafts?: Record<string, string>;
}

const KEY = "data-engineer:progress:v1";

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* storage unavailable - start fresh */
  }
  return {};
}

export function updateProgress(fn: (p: Progress) => void) {
  const p = loadProgress();
  fn(p);
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or blocked - progress just won't persist */
  }
}
