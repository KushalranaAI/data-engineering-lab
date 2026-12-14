import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import { Check, ChevronRight, CircleCheck, CircleHelp, CircleX, Download, Link2, Plus, RefreshCw, Search, Trash2, Trophy, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { checkGoals, type Cloud, type Goal, type Graph, type Incident, type Workload } from "../engine";
import { useChat, useChatSource } from "../chat/store";
import { loadProgress, updateProgress, type Saved } from "../progress";
import { CATEGORIES, SCENARIOS, scenarioById, type Scenario } from "../scenarios";
import { useWorkspace } from "../state/workspace";
import { Markdown } from "../ui/Markdown";
import { Workspace } from "../workspace/Workspace";

interface Shared {
  graph: Graph;
  workload: Workload;
  cloud?: Cloud;
  incident?: Incident;
  name?: string;
  description?: string;
}

function decodeShared(d: string): Shared | null {
  try {
    const v = JSON.parse(decompressFromEncodedURIComponent(d) ?? "");
    return Array.isArray(v?.graph?.nodes) && Array.isArray(v?.graph?.edges) && v.workload ? v : null;
  } catch {
    return null;
  }
}

type Current = Pick<Scenario, "title" | "blurb" | "tryThis" | "source" | "story"> & Partial<Pick<Scenario, "id" | "goals" | "solution">>;

const apply = (s: Shared) => useWorkspace.getState().load(s.graph, s.workload, s.cloud, s.incident);

/** A starting point's "Try this" steps: tick them off as you go (saved per starting point), or ask about one. */
function TryList({ title, steps }: { title: string; steps: string[] }) {
  const route = useLocation().pathname;
  const [done, setDone] = useState<number[]>(() => loadProgress().tried?.[title] ?? []);
  useEffect(() => setDone(loadProgress().tried?.[title] ?? []), [title]);
  const toggle = (i: number) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    setDone(next);
    updateProgress((p) => (p.tried = { ...p.tried, [title]: next }));
  };
  const ask = (t: string) => useChat.getState().ask(`Help me with this exercise on "${title}": "${t}". What should I change on the canvas, and what should I expect to see?`, route);
  return (
    <>
      <span className="try-progress">Try this · {done.length}/{steps.length} done</span>
      <ol className="try-list">
        {steps.map((t, i) => {
          const on = done.includes(i);
          return (
            <li key={t} className={on ? "done" : ""}>
              <button className="try-check" onClick={() => toggle(i)} aria-pressed={on} title={on ? "Mark as not done" : "Mark as done"}>
                {on ? <Check size={12} strokeWidth={3} /> : i + 1}
              </button>
              <span className="grow">{t}</span>
              <button className="icon-btn sm try-ask" onClick={() => ask(t)} title="Not sure how? Ask the tutor about this step" aria-label="Ask about this step">
                <CircleHelp size={14} />
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** A challenge's targets, re-checked by the simulator on every change to the canvas. */
function Goals({ id, goals, solution }: { id: string; goals: Goal[]; solution?: Graph }) {
  const graph = useWorkspace((s) => s.graph);
  const workload = useWorkspace((s) => s.workload);
  const cloud = useWorkspace((s) => s.cloud);
  const lines = useMemo(() => checkGoals(graph, workload, cloud, goals), [graph, workload, cloud, goals]);
  const met = lines.filter((l) => l.ok).length;
  const solved = met === lines.length;
  useEffect(() => {
    if (solved) updateProgress((p) => (p.solved = [...new Set([...(p.solved ?? []), id])]));
  }, [solved, id]);
  return (
    <>
      <span className="try-progress">Targets · {met}/{lines.length} met</span>
      <ul className="goal-list">
        {lines.map((l) => (
          <li key={l.label} className={l.ok ? "ok" : "no"}>
            {l.ok ? <CircleCheck size={15} /> : <CircleX size={15} />}
            <span>
              {l.label}
              <small>{l.detail}</small>
            </span>
          </li>
        ))}
      </ul>
      {solved && <p className="goal-solved"><Trophy size={15} /> Every target met. Now try it on another cloud, or for less.</p>}
      {solution && !solved && (
        <button className="linkish goal-reveal" onClick={() => confirm("Replace your design with one possible solution?") && useWorkspace.getState().load(solution, workload, cloud)}>
          Stuck? Show one solution
        </button>
      )}
    </>
  );
}

export function Sandbox() {
  const [params, setParams] = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const presenter = useWorkspace((s) => s.presenter);
  const [saved, setSaved] = useState<Saved[]>(() => loadProgress().scenarios ?? []);
  const [current, setCurrent] = useState<Current | null>(null);
  const [query, setQuery] = useState("");
  const [openCat, setOpenCat] = useState<string | null>(() => scenarioById(params.get("preset"))?.category ?? "quickbite");
  const [saving, setSaving] = useState(false);
  const solvedIds = loadProgress().solved ?? [];
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");

  useEffect(() => {
    const shared = params.get("d") && decodeShared(params.get("d")!);
    const preset = scenarioById(params.get("preset"));
    const last = loadProgress().sandbox;
    if (shared) {
      apply(shared);
      setCurrent(shared.name ? { title: shared.name, blurb: shared.description ?? "", tryThis: [] } : null);
    } else if (preset) {
      apply(preset);
      setCurrent(preset);
      setOpenCat(preset.category);
    } else if (last) apply(last);
    else {
      apply(SCENARIOS[0]);
      setCurrent(SCENARIOS[0]);
    }
    // a link can open one component's card, e.g. #/sandbox?preset=live&select=log
    if (params.get("select")) useWorkspace.getState().select(params.get("select"));
    return useWorkspace.subscribe((s, prev) => {
      if (s.graph !== prev.graph || s.workload !== prev.workload || s.cloud !== prev.cloud) updateProgress((p) => (p.sandbox = { graph: s.graph, workload: s.workload, cloud: s.cloud }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get("preset"), params.get("d")]);

  useChatSource("sandbox", {
    label: current ? `Sandbox · ${current.title}` : "Sandbox",
    build: () => ({ scenario: current ? { title: current.title, source: current.source, about: current.blurb, story: current.story, suggestedExercises: current.tryThis } : "a free canvas" }),
  });

  const snapshot = (): Shared => {
    const { graph, workload, cloud, incident } = useWorkspace.getState();
    return { graph, workload, cloud, incident };
  };
  const store = (next: Saved[]) => {
    setSaved(next);
    updateProgress((p) => (p.scenarios = next));
  };

  const save = () => {
    if (!name.trim()) return;
    const sc: Saved = { id: `sc-${Date.now()}`, name: name.trim(), description: desc.trim(), savedAt: new Date().toISOString(), ...snapshot() };
    store([sc, ...saved]);
    setSaving(false);
    setName("");
    setDesc("");
    setCurrent({ title: sc.name, blurb: sc.description, tryThis: [] });
    useWorkspace.getState().notify(`Saved "${sc.name}" - it's in Your designs.`);
  };

  const share = async (s: Shared = snapshot()) => {
    const url = `${location.origin}${location.pathname}#/sandbox?d=${compressToEncodedURIComponent(JSON.stringify(s))}`;
    try {
      await navigator.clipboard.writeText(url);
      useWorkspace.getState().notify("Link copied - anyone who opens it gets this exact design, workload and cloud.");
    } catch {
      prompt("Copy this link:", url);
    }
  };

  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot(), null, 2)], { type: "application/json" }));
    a.download = "pipeline.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (f: File) => {
    const v = decodeFile(await f.text());
    if (v) apply(v);
    else useWorkspace.getState().notify("That file isn't a pipeline export.");
  };

  const left = presenter ? undefined : (
    <div className="side">
      <div className="side-head">
        <h2>Sandbox</h2>
        <p>Build a pipeline, set the workload, then break it. Click any component to see what it is best for. Everything saves in this browser.</p>
      </div>

      {current && (
        <section className="scenario-card">
          <span className="tag">{current.source ?? (current.goals ? "Challenge" : "Current scenario")}</span>
          <b>{current.title}</b>
          {current.blurb && <p>{current.blurb}</p>}
          {current.story && (
            <details className="scenario-story">
              <summary>The story behind it</summary>
              <Markdown>{current.story}</Markdown>
            </details>
          )}
          {current.goals && current.id && <Goals id={current.id} goals={current.goals} solution={current.solution} />}
          {current.tryThis.length > 0 && <TryList title={current.title} steps={current.tryThis} />}
        </section>
      )}

      <section className="side-section">
        <h4>Starting points <span className="muted small">{SCENARIOS.length}</span></h4>
        <label className="preset-search">
          <Search size={14} />
          <input placeholder="Search: live, deletes, Shopify, cost..." value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search starting points" />
        </label>
        {CATEGORIES.map((cat) => {
          const q = query.trim().toLowerCase();
          const list = SCENARIOS.filter((p) => p.category === cat.id && (!q || `${p.title} ${p.source ?? ""} ${p.blurb}`.toLowerCase().includes(q)));
          if (!list.length) return null;
          const open = !!q || openCat === cat.id;
          return (
            <div key={cat.id} className={`preset-group${open ? " open" : ""}`}>
              <button className="preset-group-head" onClick={() => setOpenCat(open && !q ? null : cat.id)} aria-expanded={open} title={cat.blurb}>
                <ChevronRight size={14} className="chev" />
                <span className="grow">{cat.title}</span>
                <span className="muted small">{list.length}</span>
              </button>
              {open && (
                <div className="preset-list">
                  {list.map((p) => (
                    <button key={p.id} className={`preset${current?.title === p.title ? " on" : ""}`} onClick={() => setParams({ preset: p.id })} title={p.blurb}>
                      <span className="preset-name">
                        <span>{p.title}{solvedIds.includes(p.id) ? " ✓" : ""}</span>
                        {p.source && <span className="preset-source">{p.source}</span>}
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      <section className="side-section">
        <h4>Your designs</h4>
        {saved.length === 0 && !saving && <p className="hint">Save a design with its workload to come back to it.</p>}
        {saved.length > 0 && (
          <ul className="my-scenarios">
            {saved.map((s) => (
              <li key={s.id}>
                <button className="linkish" onClick={() => { apply(s); setCurrent({ title: s.name, blurb: s.description, tryThis: [] }); }} title={s.description || "Load this design"}>{s.name}</button>
                <span className="row-actions">
                  <button className="icon-btn sm" title="Save the current canvas over this design" aria-label="Overwrite" onClick={() => { store(saved.map((x) => (x.id === s.id ? { ...x, ...snapshot(), savedAt: new Date().toISOString() } : x))); useWorkspace.getState().notify(`Updated "${s.name}".`); }}><RefreshCw size={14} /></button>
                  <button className="icon-btn sm" title="Copy a share link" aria-label="Copy share link" onClick={() => share(s)}><Link2 size={14} /></button>
                  <button className="icon-btn sm danger" title="Delete" aria-label="Delete" onClick={() => store(saved.filter((x) => x.id !== s.id))}><Trash2 size={14} /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {saving ? (
          <div className="save-form">
            <input placeholder="Name, e.g. Festival-night tracking" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} autoFocus />
            <textarea placeholder="What is it about? (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} />
            <div className="row gap">
              <button className="btn small primary" disabled={!name.trim()} onClick={save}>Save</button>
              <button className="btn small ghost" onClick={() => setSaving(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="btn small block" onClick={() => setSaving(true)}><Plus size={14} /> Save current design</button>
        )}
      </section>

      <details className="more">
        <summary>Share and export</summary>
        <div className="more-body">
          <div className="row gap">
            <button className="btn small" onClick={() => share()}><Link2 size={14} /> Copy link</button>
            <button className="btn small" onClick={exportJson}><Download size={14} /> Export</button>
            <button className="btn small" onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
          </div>
          <p className="hint">Press <kbd>P</kbd> for presenter mode and <kbd>L</kbd> to tidy the layout.</p>
        </div>
      </details>
    </div>
  );

  return (
    <>
      {/* a canvas to drag on plus two side panels: below 900px this says so, with a way back */}
      <kr-desktop-only what="The sandbox" back-href="#/learn" back-label="Back to the path" />
      <Workspace left={left} leftLabel="scenarios" />
    </>
  );
}

function decodeFile(text: string): Shared | null {
  try {
    const v = JSON.parse(text);
    return Array.isArray(v?.graph?.nodes) && Array.isArray(v?.graph?.edges) && v.workload ? v : null;
  } catch {
    return null;
  }
}
