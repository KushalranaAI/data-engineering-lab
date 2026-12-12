import { RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { simById, type Param, type SimDef } from ".";

const fmt = (v: number) => (v >= 1e9 ? `${v / 1e9}B` : v >= 1e6 ? `${Math.round(v / 1e5) / 10}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v % 1 === 0 ? v.toLocaleString("en-US") : String(Math.round(v * 100) / 100));

/** A slider on a log scale keeps 1 to 1,000,000 usable; values snap to two significant digits. */
const toPos = (p: Param, v: number) => Math.round((Math.log(v / p.min) / Math.log(p.max / p.min)) * 1000);
const fromPos = (p: Param, pos: number) => {
  const v = p.min * (p.max / p.min) ** (pos / 1000);
  const mag = 10 ** (Math.floor(Math.log10(v)) - 1);
  return Math.min(p.max, Math.max(p.min, Math.round(v / mag) * mag));
};

function Control({ p, value, set }: { p: Param; value: number; set: (v: number) => void }) {
  if (p.options)
    return (
      <label className="setting">
        <span className="setting-label">{p.label}</span>
        <select value={value} onChange={(e) => set(+e.target.value)}>
          {p.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
        </select>
      </label>
    );
  return (
    <label className="setting">
      <span className="row between">
        <span className="setting-label">{p.label}</span>
        <b className="setting-value">{fmt(value)}{p.unit ?? ""}</b>
      </span>
      {p.log
        ? <input type="range" min={0} max={1000} value={toPos(p, value)} onChange={(e) => set(fromPos(p, +e.target.value))} />
        : <input type="range" min={p.min} max={p.max} step={p.step ?? 1} value={value} onChange={(e) => set(+e.target.value)} />}
      {p.help && <span className="help">{p.help}</span>}
    </label>
  );
}

/** One focused simulator: sliders on the left, the result on the right, the trade-off underneath. */
export function SimView({ sim }: { sim: SimDef }) {
  const [p, setP] = useState(sim.defaults);
  const out = useMemo(() => sim.run(p), [sim, p]);
  const max = Math.max(1e-9, ...(out.bars ?? []).map((b) => b.value));
  const changed = sim.params.some((x) => p[x.key] !== sim.defaults[x.key]);
  // Tick reads the verdict: pleased or worried only when the tiles agree, thinking when they compare a bad way with a good one
  const tones = out.tiles.map((t) => t.tone);
  const tone = tones.includes("bad") === tones.includes("good") ? undefined : tones.includes("bad") ? "bad" : "good";
  return (
    <section className="simbox" aria-label={sim.title}>
      <header className="simbox-head">
        <div>
          <span className="tag">Simulator</span>
          <h3>{sim.title}</h3>
          <p>{sim.blurb}</p>
        </div>
        {changed && <button className="icon-btn" onClick={() => setP(sim.defaults)} title="Back to the starting values" aria-label="Reset"><RotateCcw size={15} /></button>}
      </header>
      <div className="simbox-body">
        <div className="simbox-controls">
          {sim.params.map((x) => <Control key={x.key} p={x} value={p[x.key]} set={(v) => setP({ ...p, [x.key]: v })} />)}
        </div>
        <div className="simbox-out">
          <div className="simbox-tiles">
            {out.tiles.map((t) => (
              <div key={t.label} className="simbox-tile">
                <span className="label">{t.label}</span>
                <b className={t.tone ?? ""}>{t.value}</b>
              </div>
            ))}
          </div>
          {out.bars && (
            <div className="simbox-bars">
              {out.barsTitle && <span className="tag">{out.barsTitle}</span>}
              {out.bars.map((b) => (
                <div key={b.label} className="simbox-bar">
                  <span className="row between"><span>{b.label}</span><b>{b.text}</b></span>
                  <span className={`meter ${b.tone ?? ""}`}><span style={{ width: `${Math.max(0.6, (b.value / max) * 100)}%` }} /></span>
                </div>
              ))}
            </div>
          )}
          <kr-guide className="kr-host" name="tick" size={84} mood={tone === "good" ? "happy" : tone === "bad" ? "oops" : "think"} tone={tone}>
            <p className="simbox-verdict">{out.verdict}</p>
          </kr-guide>
        </div>
      </div>
      <p className="simbox-tradeoff"><span className="tag">Trade-off</span>{sim.tradeoff}</p>
    </section>
  );
}

/** Used by lessons: renders the simulator named in a ```sim block, or says which id is unknown. */
export function SimEmbed({ id }: { id: string }) {
  const sim = simById(id.trim());
  return sim ? <SimView sim={sim} /> : <p className="hint">Unknown simulator "{id.trim()}".</p>;
}
