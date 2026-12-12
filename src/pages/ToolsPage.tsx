import { Search } from "lucide-react";
import { useState } from "react";
import { KINDS } from "../engine";
import { TOOL_GROUPS } from "../tools";
import { KindIcon } from "../ui/icons";

/** Every tool a data engineer is asked to choose between, each with its best use, its limit and the nearest alternative. */
export function ToolsPage() {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const groups = TOOL_GROUPS.map((g) => ({ ...g, tools: g.tools.filter((t) => !q || `${t.name} ${t.what} ${t.bestFor} ${t.versus}`.toLowerCase().includes(q)) })).filter((g) => g.tools.length);
  return (
    <div className="page tools-page">
      <header className="tools-head">
        <h1>Tool library</h1>
        <p className="lead">
          {TOOL_GROUPS.reduce((n, g) => n + g.tools.length, 0)} tools, grouped by the job they do. For each: what it is best for, when it is the wrong choice, and what the nearest alternative trades away.
          Tools marked with an icon are components you can drop on the sandbox canvas.
        </p>
        <label className="preset-search">
          <Search size={14} />
          <input placeholder="Search: Cassandra, Hadoop, Snowflake, deletes..." value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search tools" />
        </label>
      </header>
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="section-title">{g.title}</h2>
          <p className="tools-question">{g.question}</p>
          <div className="tool-grid">
            {g.tools.map((t) => (
              <article key={t.name} className="card tool">
                <h3>
                  {t.kind && <KindIcon kind={t.kind} size={14} />} {t.name}
                </h3>
                <p>{t.what}</p>
                <dl>
                  <dt>Best for</dt>
                  <dd>{t.bestFor}</dd>
                  <dt>Not when</dt>
                  <dd>{t.avoidWhen}</dd>
                  <dt>Versus</dt>
                  <dd>{t.versus}</dd>
                </dl>
                {t.kind && <span className="tool-canvas">On the canvas: {KINDS[t.kind].label}</span>}
              </article>
            ))}
          </div>
        </section>
      ))}
      {!groups.length && <p className="hint">No tool matches "{query}".</p>}
    </div>
  );
}
