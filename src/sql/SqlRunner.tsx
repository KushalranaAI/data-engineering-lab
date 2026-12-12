import { Play } from "lucide-react";
import { useState, type ReactNode } from "react";
import { MAX_ROWS, type Cell, type QueryResult } from "./result";

export type RunState = { status: "idle" } | { status: "running" } | { status: "done"; result: QueryResult; ms: number } | { status: "error"; message: string };

/** Runs SQL in the in-browser DuckDB. The engine is loaded on first use, so pages that never run a query never download it. */
export async function execute(sql: string): Promise<RunState> {
  const started = performance.now();
  try {
    const { runSql } = await import("./db");
    return { status: "done", result: await runSql(sql), ms: Math.round(performance.now() - started) };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message.replace(/^Error: /, "") : String(e) };
  }
}

const show = (v: Cell) => (v === null ? "NULL" : typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v));

export function ResultView({ state }: { state: RunState }) {
  if (state.status === "idle") return null;
  if (state.status === "running") return <p className="sql-status"><span className="pulse" /> Running… the first query downloads the database engine (about 36 MB).</p>;
  if (state.status === "error") return <pre className="sql-error">{state.message}</pre>;
  const { result, ms } = state;
  return (
    <div className="sql-result">
      <div className="sql-table-wrap">
        <table>
          <thead>
            <tr>{result.columns.map((c, i) => <th key={i}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {result.rows.map((r, i) => (
              <tr key={i}>{r.map((v, j) => <td key={j} className={v === null ? "null" : typeof v === "number" ? "num" : ""}>{show(v)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sql-status">
        {result.total} row{result.total === 1 ? "" : "s"}{result.total > MAX_ROWS ? `, showing the first ${MAX_ROWS}` : ""} · {ms} ms
      </p>
    </div>
  );
}

/** A runnable query inside a lesson: edit it, run it, see the rows. */
export function SqlBlock({ code, children }: { code: string; children?: ReactNode }) {
  const [sql, setSql] = useState(code);
  const [state, setState] = useState<RunState>({ status: "idle" });
  const run = async () => {
    setState({ status: "running" });
    setState(await execute(sql));
  };
  return (
    <div className="sql-block">
      <textarea
        className="sql-editor"
        value={sql}
        spellCheck={false}
        rows={Math.min(18, sql.split("\n").length + 1)}
        onChange={(e) => setSql(e.target.value)}
        onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && run()}
        aria-label="SQL query"
      />
      <div className="row gap">
        <button className="btn small primary" onClick={run} disabled={state.status === "running"}><Play size={14} /> Run</button>
        {sql !== code && <button className="btn small ghost" onClick={() => setSql(code)}>Reset</button>}
        <span className="hint">Ctrl+Enter runs it. Edit freely: nothing here can break.</span>
        {children}
      </div>
      <ResultView state={state} />
    </div>
  );
}
