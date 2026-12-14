import { ArrowDown, Check, CircleCheck, Eye, Lightbulb, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useChatSource } from "../chat/store";
import { loadProgress, updateProgress } from "../progress";
import { EXERCISES, exerciseById } from "../sql/exercises";
import { sameResult } from "../sql/result";
import { TABLES } from "../sql/seed";
import { ResultView, execute, type RunState } from "../sql/SqlRunner";

type Verdict = { ok: boolean; text: string } | null;

/** SQL practice on QuickBite's tables: real queries on a real engine, checked against a reference result. */
export function SqlPage() {
  const [params, setParams] = useSearchParams();
  const ex = exerciseById(params.get("ex"));
  const drafts = loadProgress().sqlDrafts ?? {};
  const key = ex?.id ?? "free";
  const [sql, setSql] = useState("");
  const [state, setState] = useState<RunState>({ status: "idle" });
  const [verdict, setVerdict] = useState<Verdict>(null);
  const [hint, setHint] = useState(false);
  const [solution, setSolution] = useState(false);
  const [solved, setSolved] = useState<string[]>(() => loadProgress().sqlSolved ?? []);

  useEffect(() => {
    setSql(drafts[key] ?? (ex ? "-- " + ex.title + "\n" : "SELECT c.city, COUNT(*) AS orders\nFROM orders o\nJOIN customers c ON c.customer_id = o.customer_id\nGROUP BY c.city\nORDER BY orders DESC;"));
    setState({ status: "idle" });
    setVerdict(null);
    setHint(false);
    setSolution(false);
    document.querySelector(".sql-page")?.scrollTo(0, 0); // small screens: the list sits below the editor, so picking an exercise jumps back up
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const edit = (v: string) => {
    setSql(v);
    updateProgress((p) => (p.sqlDrafts = { ...p.sqlDrafts, [key]: v }));
  };

  const run = async (check: boolean) => {
    setState({ status: "running" });
    setVerdict(null);
    const got = await execute(sql);
    setState(got);
    if (!check || !ex || got.status !== "done") return;
    const want = await execute(ex.solution);
    if (want.status !== "done") return;
    const r = sameResult(got.result, want.result, !!ex.ordered);
    setVerdict({ ok: r.ok, text: r.ok ? ex.why : r.why! });
    if (r.ok && !solved.includes(ex.id)) {
      const next = [...solved, ex.id];
      setSolved(next);
      updateProgress((p) => (p.sqlSolved = next));
    }
  };

  const reset = async () => {
    setState({ status: "running" });
    const { resetDb } = await import("../sql/db");
    await resetDb();
    setState({ status: "idle" });
  };

  useChatSource("sql", {
    label: ex ? `SQL practice · ${ex.title}` : "SQL playground",
    suggestions: ex ? ["Give me a hint without the answer", "Why is my query wrong?", "Explain the idea this exercise practises"] : ["What tables can I query?", "Explain window functions with an example on these tables"],
    build: () => ({
      exercise: ex ? { title: ex.title, topic: ex.topic, task: ex.task } : "free playground",
      tables: TABLES.map((t) => `${t.name}(${t.columns.join(", ")})`),
      learnersQuery: sql,
      lastRun: state.status === "error" ? { error: state.message } : state.status === "done" ? { columns: state.result.columns, rowCount: state.result.total, firstRows: state.result.rows.slice(0, 5) } : null,
      checkResult: verdict,
      note: "Guide with hints and reasoning. Do not hand over the full query unless the learner explicitly asks for it.",
    }),
  });

  return (
    <div className="sql-page">
      <aside className="sql-side">
        <h2>SQL practice</h2>
        <p className="hint">Real SQL on QuickBite's data, running in your browser. {solved.length} of {EXERCISES.length} solved.</p>
        <button className={`preset${!ex ? " on" : ""}`} onClick={() => setParams({})}>
          <span className="preset-name"><span>Playground</span><span className="preset-source">Run anything</span></span>
        </button>
        {(["Foundation", "Core", "Advanced"] as const).map((level) => (
          <div key={level} className="sql-level">
            <h4>{level}</h4>
            {EXERCISES.filter((e) => e.level === level).map((e) => (
              <button key={e.id} className={`preset${ex?.id === e.id ? " on" : ""}`} onClick={() => setParams({ ex: e.id })}>
                <span className="preset-name"><span>{e.title}</span><span className="preset-source">{e.topic}</span></span>
                {solved.includes(e.id) && <CircleCheck size={15} className="good" />}
              </button>
            ))}
          </div>
        ))}
        <details className="more" open>
          <summary>Tables</summary>
          <div className="more-body">
            {TABLES.map((t) => (
              <div key={t.name} className="sql-schema">
                <button className="linkish" onClick={() => edit(`SELECT * FROM ${t.name} LIMIT 20;`)} title="Preview this table"><b>{t.name}</b></button>
                <code>{t.columns.join(", ")}</code>
                <span className="hint">{t.about}</span>
              </div>
            ))}
          </div>
        </details>
      </aside>

      <main className="sql-main">
        {/* shown on small screens only, where the list and the tables come after the editor */}
        <button className="btn small sql-jump" onClick={() => document.querySelector(".sql-side")?.scrollIntoView({ behavior: "smooth" })}>
          <ArrowDown size={14} /> Exercises and tables
        </button>
        {ex ? (
          <section className="sql-task">
            <span className="tag">{ex.level} · {ex.topic}</span>
            <h1>{ex.title}</h1>
            <p>{ex.task}</p>
            {hint && <p className="sql-hint"><Lightbulb size={15} /> {ex.hint}</p>}
          </section>
        ) : (
          <section className="sql-task">
            <h1>Playground</h1>
            <p>Query the six tables listed under Tables any way you like. You can also CREATE, UPDATE and DROP: "Reset data" rebuilds everything.</p>
          </section>
        )}

        <textarea className="sql-editor big" value={sql} spellCheck={false} onChange={(e) => edit(e.target.value)} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && run(!!ex)} aria-label="SQL query" />
        <div className="row gap wrap">
          {ex && <button className="btn primary" onClick={() => run(true)} disabled={state.status === "running"}><Check size={15} /> Run and check</button>}
          <button className={`btn${ex ? "" : " primary"}`} onClick={() => run(false)} disabled={state.status === "running"}><Play size={15} /> Run</button>
          {ex && !hint && <button className="btn ghost" onClick={() => setHint(true)}><Lightbulb size={15} /> Hint</button>}
          {ex && <button className="btn ghost" onClick={() => setSolution(!solution)}><Eye size={15} /> {solution ? "Hide" : "Show"} a solution</button>}
          <button className="btn ghost" onClick={reset} title="Rebuild the practice tables"><RotateCcw size={15} /> Reset data</button>
        </div>

        {verdict && (
          <p className={`sql-verdict ${verdict.ok ? "ok" : "no"}`}>
            {verdict.ok ? <CircleCheck size={16} /> : <TriangleAlert size={16} />}
            <span><b>{verdict.ok ? "Correct." : "Not yet."}</b> {verdict.text}</span>
          </p>
        )}
        {ex && solution && <pre className="sql-solution">{ex.solution}</pre>}
        <ResultView state={state} />
      </main>
    </div>
  );
}
