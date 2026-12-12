import { ExternalLink, MousePointerClick, Trash2 } from "lucide-react";
import { CLOUDS, KINDS, PRICE_NOTE, fmtAge, fmtGb, fmtUsd, nodeTitle, type NodeConfig, type SimNode } from "../engine";
import { useWorkspace } from "../state/workspace";
import { KindIcon } from "../ui/icons";
import { useSim, utilColor } from "./sim";

function Toggle({ on, set, label, help }: { on?: boolean; set: (v: boolean) => void; label: string; help: string }) {
  return (
    <label className="setting switch-row">
      <span className="setting-text">
        <span className="setting-label">{label}</span>
        <span className="help">{help}</span>
      </span>
      <input type="checkbox" className="switch" checked={!!on} onChange={(e) => set(e.target.checked)} />
    </label>
  );
}

function Slider({ label, value, min, max, set, help, unit = "" }: { label: string; value: number; min: number; max: number; set: (v: number) => void; help?: string; unit?: string }) {
  return (
    <label className="setting">
      <span className="row between"><span className="setting-label">{label}</span><b className="setting-value">{value}{unit}</b></span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => set(+e.target.value)} />
      {help && <span className="help">{help}</span>}
    </label>
  );
}

function Choice<T extends string>({ label, value, options, set, help }: { label: string; value: T; options: [T, string][]; set: (v: T) => void; help?: string }) {
  return (
    <label className="setting">
      <span className="setting-label">{label}</span>
      <select value={value} onChange={(e) => set(e.target.value as T)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      {help && <span className="help">{help}</span>}
    </label>
  );
}

const EVERY: ["hourly" | "daily", string][] = [["daily", "Once a day"], ["hourly", "Every hour"]];

function Settings({ n, set }: { n: SimNode; set: (p: NodeConfig) => void }) {
  const c = n.config;
  switch (n.kind) {
    case "extract":
      return (
        <>
          <Choice label="What it copies" value={c.mode ?? "incremental"} set={(mode) => set({ mode })} options={[["incremental", "Incremental: rows changed since last run"], ["full", "Full load: the whole table"]]}
            help="Incremental reads far less, but it cannot see a deleted row. A full load is always correct and re-reads everything." />
          <Choice label="Schedule" value={c.every ?? "daily"} set={(every) => set({ every })} options={EVERY} help="The data is at least this old when it lands." />
        </>
      );
    case "kafka":
      return (
        <>
          <Slider label="Partitions" value={c.partitions ?? 1} min={1} max={96} set={(partitions) => set({ partitions })} help="Each partition takes about 10k events/s and is read by one consumer at a time. Order holds only within a partition." />
          <Slider label="Retention" value={c.retentionDays ?? 7} min={1} max={90} unit=" days" set={(retentionDays) => set({ retentionDays })} help="How far back a consumer can replay after a bug fix. Longer retention means more broker disk." />
          <Toggle on={c.schemaRegistry} set={(schemaRegistry) => set({ schemaRegistry })} label="Schema registry" help="Producers register the shape of their events. An incompatible change (a renamed field) is refused before any consumer sees it." />
        </>
      );
    case "flink":
      return (
        <>
          <Slider label="Parallel subtasks" value={c.parallelism ?? 1} min={1} max={64} set={(parallelism) => set({ parallelism })} help="Each handles about 8k events/s and runs all day. More subtasks than partitions sit idle." />
          <Toggle on={c.idempotentSink} set={(idempotentSink) => set({ idempotentSink })} label="Upsert by event id" help="A replayed event overwrites its earlier write instead of adding a second one. This is what makes retries safe." />
        </>
      );
    case "spark":
      return (
        <>
          <Choice label="Schedule" value={c.every ?? "daily"} set={(every) => set({ every })} options={EVERY} help="Each run processes the data since the previous one." />
          <Slider label="Executors" value={c.executors ?? 1} min={1} max={200} set={(executors) => set({ executors })} help="Each processes about 1 GB a minute. You pay only while a run lasts." />
          <Choice label="How it writes" value={c.write ?? "append"} set={(write) => set({ write })} options={[["append", "Append (plain INSERT)"], ["overwrite", "Overwrite the run's partition"], ["merge", "MERGE on a key (upsert)"]]}
            help="Append adds rows again on every retry. Overwrite and MERGE give the same table whether the run happens once or five times." />
          <Toggle on={c.spot} set={(spot) => set({ spot })} label="Spot executors" help="Spare cloud machines at about 70% off that can be taken back. Safe for batch when the write is idempotent." />
        </>
      );
    case "lake":
      return (
        <>
          <Choice label="File format" value={c.format ?? "json"} set={(format) => set({ format })} options={[["json", "JSON (text, repeats every key)"], ["csv", "CSV (text, no types)"], ["parquet", "Parquet (columnar, compressed)"]]}
            help="Parquet stores each column together, so files are about 5x smaller and a job reads only the columns it needs." />
          <Toggle on={c.partitioned} set={(partitioned) => set({ partitioned })} label="Partition by date" help="One folder per day. A job for yesterday opens one folder instead of every file ever written." />
          <Toggle on={c.tableFormat} set={(tableFormat) => set({ tableFormat })} label="Table format (Iceberg)" help="A layer over the files that tracks which files make up each table. Adds transactions, schema checks, time travel and row-level deletes: a lakehouse." />
          <Slider label="Retention" value={c.retentionDays ?? 365} min={7} max={1095} unit=" days" set={(retentionDays) => set({ retentionDays })} help="Raw data kept for reprocessing. Deleting on a schedule also limits how long personal data lives." />
        </>
      );
    case "quality":
      return (
        <>
          <Toggle on={c.checkUnique} set={(checkUnique) => set({ checkUnique })} label="Keys are unique" help="No two rows share an order id. Catches a retried load that wrote everything twice." />
          <Toggle on={c.checkVolume} set={(checkVolume) => set({ checkVolume })} label="Volume is normal" help="Today's row count is close to the recent average. Catches a load that delivered a fraction of the data." />
          <Toggle on={c.checkSchema} set={(checkSchema) => set({ checkSchema })} label="Columns are present" help="Every expected column exists and is filled. Catches a field the source renamed or dropped." />
        </>
      );
    case "airflow":
      return <p className="hint">Nothing to configure. With it on the canvas, scheduled jobs run as one chain: each starts when the one before it finishes.</p>;
    case "warehouse":
      return <Toggle on={c.partitioned} set={(partitioned) => set({ partitioned })} label="Partition by date" help="A query for one day scans one day. Without it, every query scans all history, and scans are what you pay for." />;
    case "bi":
      return (
        <Choice label="Data may be at most" value={String(c.needSec ?? 108000)} set={(v) => set({ needSec: +v })}
          options={[["5", "5 seconds old (live screen)"], ["900", "15 minutes old (ops screen)"], ["5400", "Last hour's data (up to 1.5 h old)"], ["108000", "Yesterday's data each morning (up to 30 h old)"]]}
          help="Ask this first. The answer decides batch, micro-batch or streaming, and most of the bill." />
      );
    default:
      return <p className="hint">Nothing to configure here. Its load comes from the Workload tab.</p>;
  }
}

export function Inspector() {
  const graph = useWorkspace((s) => s.graph);
  const selected = useWorkspace((s) => s.selected);
  const cloud = useWorkspace((s) => s.cloud);
  const { updateConfig, removeNode, applyAction } = useWorkspace.getState();
  const sim = useSim();
  const n = graph.nodes.find((x) => x.id === selected);
  if (!n)
    return (
      <div className="inspector empty">
        <MousePointerClick size={22} />
        <p>Click a component on the canvas to see what it is best for, its alternatives and trade-offs, and to change its settings.</p>
      </div>
    );
  const spec = KINDS[n.kind];
  const r = sim.nodes[n.id];
  const issues = sim.issues.filter((i) => i.nodeId === n.id);
  return (
    <div className="inspector">
      <div className="inspector-head" style={{ ["--kind" as string]: spec.color }}>
        <KindIcon kind={n.kind} size={18} />
        <div>
          <h3>{nodeTitle(n, graph.nodes)}</h3>
          <span className="muted small">On {CLOUDS[cloud].label}: {spec.clouds[cloud]}</span>
        </div>
      </div>
      <p className="inspector-blurb">{spec.blurb}</p>

      {r && (
        <dl className="facts">
          {r.util > 0 && <><dt>Busy</dt><dd style={{ color: utilColor(r.util) }}>{Math.round(r.util * 100)}%</dd></>}
          <dt>Data leaves</dt><dd>{fmtAge(r.lagSec)} old</dd>
          {r.storedGb !== undefined && <><dt>Stored</dt><dd>{fmtGb(r.storedGb)}</dd></>}
          <dt title={PRICE_NOTE}>Cost</dt><dd title={PRICE_NOTE}>{fmtUsd(r.usd)}/mo</dd>
          {r.note && <><dt>Now</dt><dd>{r.note}</dd></>}
        </dl>
      )}

      {issues.map((i) => (
        <div key={i.text} className={`advice ${i.severity} open`}>
          <div className="advice-head static"><span className="grow">{i.text}</span></div>
          {i.action && "nodeId" in i.action && i.action.nodeId === n.id && <button className="btn small fix-btn" onClick={() => applyAction(i.action!)}>{i.action.label}</button>}
        </div>
      ))}

      <h4 className="settings-sub">Settings</h4>
      <div className="settings">
        <Settings n={n} set={(p) => updateConfig(n.id, p)} />
      </div>

      <h4 className="settings-sub">Best for</h4>
      <ul className="card-list">{spec.bestFor.map((b) => <li key={b}>{b}</li>)}</ul>

      <h4 className="settings-sub">Not the right tool when</h4>
      <p className="card-text">{spec.avoidWhen}</p>

      <h4 className="settings-sub">Alternatives and their trade-offs</h4>
      <ul className="card-list alt">
        {spec.alternatives.map((a) => <li key={a.name}><b>{a.name}</b> {a.tradeoff}</li>)}
      </ul>

      <h4 className="settings-sub">On each cloud</h4>
      <dl className="facts">
        {Object.values(CLOUDS).map((c) => <span key={c.id} className="fact-row"><dt>{c.label}</dt><dd>{spec.clouds[c.id]}</dd></span>)}
      </dl>
      <p className="card-text"><b>How you pay:</b> {spec.pricing}</p>

      {spec.realWorld && (
        <>
          <h4 className="settings-sub">In the real world</h4>
          <p className="card-text">
            <b>{spec.realWorld.who}.</b> {spec.realWorld.what}{" "}
            <a href={spec.realWorld.url} target="_blank" rel="noreferrer">Read the write-up <ExternalLink size={12} /></a>
          </p>
        </>
      )}

      <div className="inspector-actions">
        <span className="grow" />
        <button className="icon-btn danger" onClick={() => removeNode(n.id)} title="Delete (Del)" aria-label="Delete component"><Trash2 size={16} /></button>
      </div>
    </div>
  );
}
