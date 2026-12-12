import { DEFAULT_WORKLOAD, fmtNum, type Workload } from "../engine";
import { useWorkspace } from "../state/workspace";

const toPos = (v: number, max: number) => (v <= 1 ? 0 : Math.round((Math.log10(v) / Math.log10(max)) * 1000));
const fromPos = (p: number, max: number) => (p <= 0 ? 1 : Math.round(10 ** ((p / 1000) * Math.log10(max))));
const nice = (v: number) => {
  if (v < 10) return v;
  const mag = 10 ** Math.floor(Math.log10(v) - 1);
  return Math.round(v / mag) * mag;
};

function Row({ label, k, hint, max, unit, log = true }: { label: string; k: keyof Workload; hint: string; max: number; unit: string; log?: boolean }) {
  const v = useWorkspace((s) => s.workload[k]);
  const setWorkload = useWorkspace((s) => s.setWorkload);
  const set = (x: number) => setWorkload({ [k]: Math.max(0, Math.min(max, x)) } as Partial<Workload>);
  return (
    <label className="traffic-row">
      <span className="row between">
        <span className="traffic-label">{label}</span>
        <span className="num-wrap">
          <input className="num" type="number" min={0} max={max} value={v} onChange={(e) => set(+e.target.value)} />
          <span className="muted small">{unit}</span>
        </span>
      </span>
      {log
        ? <input type="range" min={0} max={1000} value={toPos(v, max)} onChange={(e) => set(nice(fromPos(+e.target.value, max)))} />
        : <input type="range" min={0} max={max} value={v} onChange={(e) => set(+e.target.value)} />}
      <span className="help">{hint}</span>
    </label>
  );
}

/** What the business produces and asks for: the numbers every design decision starts from. */
export function WorkloadPanel() {
  const w = useWorkspace((s) => s.workload);
  const setWorkload = useWorkspace((s) => s.setWorkload);
  const rawGb = ((w.rowsPerDay + w.eventsPerSec * 86400) * w.rowBytes) / 1e9;
  return (
    <div className="traffic">
      <div className="scale">
        <span className="tag">Scale all</span>
        <div className="segmented small">
          <button onClick={() => setWorkload({ rowsPerDay: Math.round(w.rowsPerDay / 10), eventsPerSec: Math.round(w.eventsPerSec / 10) })} title="A tenth of the volume">÷10</button>
          <button onClick={() => setWorkload({ rowsPerDay: w.rowsPerDay * 10, eventsPerSec: w.eventsPerSec * 10 })} title="Ten times the volume">×10</button>
          <button onClick={() => setWorkload(DEFAULT_WORKLOAD)} title="Back to the QuickBite defaults">Reset</button>
        </div>
      </div>
      <p className="hint">That is about {fmtNum(w.rowsPerDay / 86400)} database changes/s on average and {rawGb >= 10 ? Math.round(rawGb) : rawGb.toFixed(1)} GB of raw data a day. Say numbers like these before naming any tool.</p>
      <Row label="Database changes" k="rowsPerDay" unit="/day" max={10_000_000_000} hint="Rows inserted or updated in the app database each day (orders, status changes)." />
      <Row label="App events" k="eventsPerSec" unit="/s" max={1_000_000} hint="Clicks and GPS pings per second on average. They only matter if an App events source is on the canvas." />
      <Row label="Peak vs average" k="peakX" unit="×" max={20} log={false} hint="Dinner rush compared with the daily average. Streams must be sized for the peak." />
      <Row label="Size of one row" k="rowBytes" unit="bytes" max={20_000} hint="As raw JSON. A slim order is about 500 bytes; an event carrying a full basket can be 10 KB." />
      <Row label="Hard deletes" k="deletesPct" unit="%" max={50} log={false} hint="Share of changes that delete a row. A query-based extract cannot see them." />
      <Row label="Analytical queries" k="queriesPerDay" unit="/day" max={10_000_000} hint="Queries against the warehouse. A dashboard is hundreds a day; a service calling it every second is 86,400." />
    </div>
  );
}
