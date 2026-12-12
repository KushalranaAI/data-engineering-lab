import { fmtAge, fmtGb, fmtNum, fmtUsd } from "./catalog";
import { simulate } from "./solve";
import type { Cloud, Graph, Incident, Issue, SimResult, Workload } from "./types";

export interface IncidentSpec {
  id: Incident;
  label: string;
  /** what happens, in one line */
  what: string;
}

export const INCIDENTS: IncidentSpec[] = [
  { id: "none", label: "Normal day", what: "Nothing goes wrong." },
  { id: "retry", label: "A task is retried", what: "A batch run fails halfway and the orchestrator runs it again; the stream job restarts from its checkpoint." },
  { id: "peak", label: "Traffic goes 4x", what: "A festival evening: four times the usual peak." },
  { id: "hotKey", label: "One key goes hot", what: "40% of all events carry the same key (one huge restaurant, one viral item)." },
  { id: "cdcStall", label: "CDC connector stalls", what: "The change-capture connector stops reading for an hour." },
  { id: "partialLoad", label: "Half-empty load", what: "The extract delivers a tenth of yesterday's rows. No job fails." },
  { id: "schemaChange", label: "A column is renamed", what: "The app team renames a field in the source without telling anyone." },
  { id: "deleteRequest", label: "Delete my data", what: "A customer asks for their personal data to be deleted, with 30 days to comply." },
];

export interface WhatIf {
  incident: Incident;
  scenario: string;
  ok: boolean;
  verdict: string;
}

export interface Guide {
  tone: "good" | "warn" | "bad" | "empty";
  headline: string;
  summary: string;
  /** issues that come with an explanation, worst first */
  advice: Issue[];
  whatIfs: WhatIf[];
}

/** Turns a result into words: a verdict, the problems with why / fix / trade-off, and what each incident would do. */
export function explainDesign(g: Graph, w: Workload, res: SimResult, cloud: Cloud, incident: Incident = "none"): Guide {
  if (g.nodes.length < 2) return { tone: "empty", headline: "Start with a source and wire it towards a dashboard.", summary: "", advice: [], whatIfs: [] };
  const advice = res.issues.filter((i) => i.why);
  const bad = res.issues.filter((i) => i.severity === "bad").length;
  const warn = res.issues.filter((i) => i.severity === "warn").length;
  const fresh = res.freshnessSec === null ? "nothing reaches a dashboard yet" : `data is ${fmtAge(res.freshnessSec)} old at the dashboard`;
  const headline = bad
    ? `${bad} thing${bad > 1 ? "s" : ""} would break this pipeline`
    : warn
      ? `It works, with ${warn} risk${warn > 1 ? "s" : ""} to fix`
      : res.freshnessSec === null
        ? "Wired so far, but nothing reads the result"
        : "Healthy: correct, on time and safe to re-run";
  const summary = `${fresh[0].toUpperCase()}${fresh.slice(1)}. ${fmtNum(res.rowsPerDay)} rows a day land, ${fmtGb(res.storedGb)} are kept, for about ${fmtUsd(res.monthlyUsd)} a month.`;
  const whatIfs: WhatIf[] =
    incident !== "none"
      ? []
      : INCIDENTS.filter((i) => i.id !== "none" && relevant(g, i.id)).map((i) => {
          const r = simulate(g, w, { cloud, incident: i.id });
          const before = new Set(res.issues.filter((x) => x.severity === "bad").map((x) => x.text));
          const fresh = r.issues.find((x) => x.severity === "bad" && !before.has(x.text));
          return { incident: i.id, scenario: i.label, ok: !fresh, verdict: fresh ? fresh.text : "Survives: nothing new breaks." };
        });
  return { tone: bad ? "bad" : warn ? "warn" : "good", headline, summary, advice, whatIfs };
}

function relevant(g: Graph, i: Incident): boolean {
  const has = (k: string) => g.nodes.some((n) => n.kind === k);
  if (i === "cdcStall") return has("cdc");
  if (i === "hotKey") return has("kafka");
  if (i === "retry") return has("spark") || has("flink");
  if (i === "partialLoad") return has("extract");
  if (i === "deleteRequest") return has("lake") || has("kafka");
  if (i === "peak") return has("kafka") || has("cdc");
  return true;
}

/** A target a challenge sets. Every goal is checked by re-running the simulator, never by looking at which components were used. */
export type Goal =
  | { type: "fresh"; maxSec: number }
  | { type: "cost"; maxUsd: number }
  | { type: "healthy" }
  | { type: "survives"; incident: Incident };

export interface GoalLine {
  label: string;
  ok: boolean;
  detail: string;
}

export function checkGoals(g: Graph, w: Workload, cloud: Cloud, goals: Goal[]): GoalLine[] {
  const res = simulate(g, w, { cloud });
  return goals.map((goal): GoalLine => {
    switch (goal.type) {
      case "fresh":
        return { label: `Every dashboard gets data at most ${fmtAge(goal.maxSec)} old`, ok: res.freshnessSec !== null && res.freshnessSec <= goal.maxSec, detail: res.freshnessSec === null ? "nothing reaches a dashboard" : `now ${fmtAge(res.freshnessSec)}` };
      case "cost":
        return { label: `Costs at most ${fmtUsd(goal.maxUsd)} a month`, ok: res.monthlyUsd <= goal.maxUsd, detail: `now ${fmtUsd(res.monthlyUsd)}` };
      case "healthy": {
        const open = res.issues.filter((i) => i.severity !== "info");
        return { label: "No problems or risks on a normal day", ok: res.freshnessSec !== null && open.length === 0, detail: open.length ? `${open.length} open: ${open[0].text}` : "none" };
      }
      case "survives": {
        const spec = INCIDENTS.find((i) => i.id === goal.incident)!;
        const broke = simulate(g, w, { cloud, incident: goal.incident }).issues.find((i) => i.severity === "bad");
        return { label: `Survives: ${spec.label.toLowerCase()}`, ok: res.freshnessSec !== null && !broke, detail: broke ? broke.text : "nothing breaks" };
      }
    }
  });
}
