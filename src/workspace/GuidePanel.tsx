import { ChevronDown, CircleCheck, Lightbulb, OctagonAlert, TriangleAlert, Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { AiGuideCard } from "../ai/AiGuideCard";
import { designContext } from "../ai/context";
import { useAiExplanation } from "../ai/useAiExplanation";
import { INCIDENTS, explainDesign, type Issue } from "../engine";
import { useWorkspace } from "../state/workspace";
import { useSim } from "./sim";

const SEVERITY_ICON = { bad: OctagonAlert, warn: TriangleAlert, info: Lightbulb };

/** One problem: the headline is always visible, the explanation opens on demand. */
function AdviceCard({ a, open: initiallyOpen = false }: { a: Issue; open?: boolean }) {
  const applyAction = useWorkspace((s) => s.applyAction);
  const select = useWorkspace((s) => s.select);
  const [open, setOpen] = useState(initiallyOpen);
  const Icon = SEVERITY_ICON[a.severity];
  return (
    <div className={`advice ${a.severity}${open ? " open" : ""}`}>
      <button className="advice-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon size={16} className="advice-icon" />
        <span className="grow">{a.text}</span>
        <ChevronDown size={16} className="chev" />
      </button>
      {open && (
        <div className="advice-body">
          <p><span className="tag">Why</span>{a.why}</p>
          <p><span className="tag">Try</span>{a.fix}</p>
          <p><span className="tag">Trade-off</span>{a.tradeoff}</p>
          {a.nodeId && <button className="linkish" onClick={() => select(a.nodeId!)}>Show the component</button>}
        </div>
      )}
      {a.action && (
        <button className="btn small fix-btn" onClick={() => applyAction(a.action!)}>
          <Wand2 size={14} /> {a.action.label}
        </button>
      )}
    </div>
  );
}

export function GuidePanel() {
  const graph = useWorkspace((s) => s.graph);
  const workload = useWorkspace((s) => s.workload);
  const cloud = useWorkspace((s) => s.cloud);
  const incident = useWorkspace((s) => s.incident);
  const setIncident = useWorkspace((s) => s.setIncident);
  const sim = useSim();
  const guide = useMemo(() => explainDesign(graph, workload, sim, cloud, incident), [graph, workload, sim, cloud, incident]);
  const aiContext = useMemo(() => designContext(graph, workload, cloud, incident, sim, guide), [graph, workload, cloud, incident, sim, guide]);
  const ai = useAiExplanation(
    "Review this data pipeline design and its simulated result for the learner: what is happening, the biggest problems with fixes and honest trade-offs, which alternative tools would fit, and what to try next.",
    aiContext,
    { enabled: graph.nodes.length > 1 },
  );
  const aiDone = ai.status === "done" || (!!ai.data && ai.status !== "error");

  if (guide.tone === "empty") return <div className="guidepanel"><p className="hint">{guide.headline} This panel then explains what breaks first, why, and how to fix it.</p></div>;

  const ToneIcon = guide.tone === "good" ? CircleCheck : guide.tone === "bad" ? OctagonAlert : TriangleAlert;
  const running = INCIDENTS.find((i) => i.id === incident);
  const info = sim.issues.filter((i) => !i.why);
  return (
    <div className="guidepanel">
      {incident !== "none" && running && (
        <section className="status-card running">
          <h3><span className="pulse" /> Incident: {running.label}</h3>
          <p>{running.what}</p>
          <button className="btn small" onClick={() => setIncident("none")}>Back to a normal day</button>
        </section>
      )}
      <AiGuideCard {...ai} />
      {!aiDone && (
        <section className={`status-card ${guide.tone}`}>
          <h3><ToneIcon size={16} /> {guide.headline}</h3>
          <p className="path-line">{guide.summary}</p>
        </section>
      )}
      {guide.advice.length > 0 && (
        <section className="stack">
          <h4><kr-character name="tick" mood="think" size={34} /> Tick says: fix next</h4>
          {guide.advice.map((a, i) => <AdviceCard key={a.text} a={a} open={i === 0} />)}
        </section>
      )}
      {guide.advice.length === 0 && guide.tone === "good" && <p className="hint">Nothing to fix at this load. Raise the workload or apply an incident to find the next weak spot.</p>}

      {guide.whatIfs.length > 0 && (
        <section className="stack">
          <h4>What if… <span className="h-note">re-simulated instantly</span></h4>
          <ul className="whatifs">
            {guide.whatIfs.map((w) => (
              <li key={w.incident}>
                <div className="row between">
                  <span>{w.scenario}</span>
                  <b className={w.ok ? "good" : "bad"}>{w.ok ? "survives" : "breaks"}</b>
                </div>
                <span className="whatif-verdict">{w.verdict}</span>
                {!w.ok && <button className="linkish" onClick={() => setIncident(w.incident)}>Apply this incident</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {info.length > 0 && (
        <details className="signals">
          <summary>Notes <span className="count">{info.length}</span></summary>
          <ul className="issues">{info.map((i) => <li key={i.text} className={i.severity}>{i.text}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
