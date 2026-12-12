import { LayoutGrid, MonitorPlay, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Redo2, Rows3, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { CLOUDS, INCIDENTS, PRICE_NOTE, fmtAge, fmtGb, fmtNum, type Cloud, type Incident } from "../engine";
import { useWorkspace } from "../state/workspace";
import { useSim } from "./sim";

function Metric({ label, children, tone = "", hint }: { label: string; children: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="metric" title={hint}>
      <span className="label">{label}</span>
      <span className={`value ${tone}`}>{children}</span>
    </div>
  );
}

/** The status bar above the canvas: the live numbers, the cloud and incident pickers, and canvas tools. */
export function Hud({ left, right }: { left?: { open: boolean; toggle: () => void; label: string }; right?: { open: boolean; toggle: () => void } }) {
  const sim = useSim();
  const presenter = useWorkspace((s) => s.presenter);
  const detailed = useWorkspace((s) => s.detailed);
  const past = useWorkspace((s) => s.past.length);
  const future = useWorkspace((s) => s.future.length);
  const cloud = useWorkspace((s) => s.cloud);
  const incident = useWorkspace((s) => s.incident);
  const { undo, redo, layout, toggleDetailed, togglePresenter, setCloud, setIncident } = useWorkspace.getState();
  const dashboards = useWorkspace((s) => s.graph.nodes).filter((n) => n.kind === "bi").map((n) => sim.nodes[n.id]?.lagSec ?? 0);
  const late = sim.issues.some((i) => i.severity === "bad" && i.text.startsWith("Data reaches"));
  const [lo, hi] = [Math.min(...dashboards), Math.max(...dashboards)];
  return (
    <div className="hud">
      {left && !presenter && (
        <button className="icon-btn" onClick={left.toggle} title={left.open ? `Hide ${left.label}` : `Show ${left.label}`} aria-label={left.open ? `Hide ${left.label}` : `Show ${left.label}`}>
          {left.open ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
        </button>
      )}
      <div className="metrics">
        <Metric label="Freshness" tone={!dashboards.length ? "" : late ? "bad" : "good"} hint="How old the data is when it reaches each dashboard">
          {!dashboards.length ? "-" : lo === hi ? fmtAge(hi) : `${fmtAge(lo)} / ${fmtAge(hi)}`}
        </Metric>
        <Metric label="Rows landed" hint="Rows per day arriving at warehouses and serving stores">{fmtNum(sim.rowsPerDay)}/day</Metric>
        <Metric label="Stored" hint="Data kept across the lake, the event log and the warehouse">{fmtGb(sim.storedGb)}</Metric>
        <Metric label="Cost" hint={PRICE_NOTE}>${sim.monthlyUsd.toLocaleString("en-US")}/mo</Metric>
        {sim.dupRowsPerDay > 0 && <Metric label="Duplicates" tone="bad" hint="Rows written twice by the retry">{fmtNum(sim.dupRowsPerDay)}</Metric>}
        {sim.missedDeletesPerDay > 0 && <Metric label="Missed deletes" tone="bad" hint="Rows deleted in the app that stay in the analytics copy">{fmtNum(sim.missedDeletesPerDay)}/day</Metric>}
      </div>
      <span className="grow" />
      <label className="hud-pick" title={PRICE_NOTE}>
        <span className="label">Cloud</span>
        <select value={cloud} onChange={(e) => setCloud(e.target.value as Cloud)}>
          {Object.values(CLOUDS).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <label className="hud-pick" title="Apply something going wrong, and see what the design does">
        <span className="label">Incident</span>
        <select className={incident !== "none" ? "on" : ""} value={incident} onChange={(e) => setIncident(e.target.value as Incident)}>
          {INCIDENTS.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
        </select>
      </label>
      {!presenter && (
        <div className="tools">
          <button className="icon-btn" onClick={undo} disabled={!past} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={17} /></button>
          <button className="icon-btn" onClick={redo} disabled={!future} title="Redo (Ctrl+Y)" aria-label="Redo"><Redo2 size={17} /></button>
          <span className="tool-sep" />
          <button className="icon-btn" onClick={layout} title="Tidy the layout (L)" aria-label="Tidy layout"><LayoutGrid size={17} /></button>
          <button className={`icon-btn${detailed ? " on" : ""}`} onClick={toggleDetailed} title={detailed ? "Show fewer numbers on cards" : "Show run times and cost on cards"} aria-pressed={detailed} aria-label="Detailed cards"><Rows3 size={17} /></button>
          {right && (
            <button className={`icon-btn${right.open ? " on" : ""}`} onClick={right.toggle} title={right.open ? "Hide the guide panel" : "Show the guide panel"} aria-pressed={right.open} aria-label={right.open ? "Hide guide panel" : "Show guide panel"}>
              {right.open ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
            </button>
          )}
          <button className="icon-btn" onClick={togglePresenter} title="Presenter mode for recording (P)" aria-label="Presenter mode"><MonitorPlay size={17} /></button>
        </div>
      )}
    </div>
  );
}
