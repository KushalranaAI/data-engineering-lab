import { ArrowRight, Boxes, Coins, MousePointerClick, Siren, Sparkles, Spline } from "lucide-react";
import { Link } from "react-router-dom";
import { INCIDENTS, PALETTE, type NodeKind } from "../engine";
import { TOOL_GROUPS } from "../tools";
import { LESSONS } from "../lessons";
import { loadProgress } from "../progress";
import { SIMS } from "../sims";
import { EXERCISES } from "../sql/exercises";
import { CATEGORIES, SCENARIOS } from "../scenarios";
import { KindIcon } from "../ui/icons";
import { Packet } from "../ui/Packet";
import type { Place } from "../design/world.js";

/** A tiny animated pipeline: the product in one picture. */
function HeroDiagram() {
  const wires = ["M86,130 C120,130 120,130 150,130", "M206,130 C236,130 236,70 270,70", "M206,130 C236,130 236,190 270,190", "M326,70 C356,70 356,100 390,112", "M326,190 C356,190 356,160 390,148"];
  const nodes: { x: number; y: number; kind: NodeKind; label: string; util?: number }[] = [
    { x: 30, y: 104, kind: "oltp", label: "App DB" },
    { x: 150, y: 104, kind: "kafka", label: "Kafka", util: 0.42 },
    { x: 270, y: 44, kind: "flink", label: "Flink", util: 0.78 },
    { x: 270, y: 164, kind: "spark", label: "Spark", util: 0.2 },
    { x: 390, y: 104, kind: "warehouse", label: "Warehouse" },
  ];
  return (
    <div className="hero-visual" aria-hidden>
      <svg viewBox="0 0 470 260" className="hero-svg">
        {wires.map((d, i) => (
          <g key={i}>
            <path d={d} className="hero-wire" />
            {[0, 1, 2].map((k) => (
              <Packet key={k} who="tick" size={17}>
                <animateMotion dur="1.8s" repeatCount="indefinite" begin={`${-k * 0.6 - i * 0.2}s`} path={d} />
              </Packet>
            ))}
          </g>
        ))}
      </svg>
      {nodes.map((n, i) => (
        <div key={i} className="hero-node" style={{ left: `${(n.x / 470) * 100}%`, top: `${(n.y / 340) * 100}%` }}>
          <KindIcon kind={n.kind} size={14} />
          <span>{n.label}</span>
          {n.util !== undefined && (
            <i className="hero-util">
              <b style={{ width: `${n.util * 100}%`, background: n.util > 0.75 ? "var(--warm)" : "var(--good)" }} />
            </i>
          )}
        </div>
      ))}
      <div className="hero-metrics">
        <span><small>Freshness</small><b className="good">3 s</b></span>
        <span><small>Stored</small><b>402 GB</b></span>
        <span><small>Cost</small><b>$1,240/mo</b></span>
      </div>
    </div>
  );
}

const HOW = [
  { icon: Spline, title: "Wire it", text: "Drag sources, an event log, processing, a lake and a warehouse onto the canvas. Data flows along your wires." },
  { icon: MousePointerClick, title: "Click it", text: "Every component shows what it is best for, when it is the wrong tool, its alternatives and what each one trades away." },
  { icon: Coins, title: "Price it", text: "Set millions of rows a day and see storage, freshness and the monthly bill on Google Cloud, AWS or Azure." },
  { icon: Siren, title: "Break it", text: "Retry a task, send four times the traffic, rename a column, ask to be deleted. Every failure explains itself, with a fix and its trade-off." },
];

export function Home() {
  const done = loadProgress().lessonsDone ?? [];
  const next = LESSONS.find((l) => !done.includes(l.slug));
  // the world map: one stop per lesson, lit when the lesson is marked done
  const places: Place[] = LESSONS.map((l) => ({ id: l.slug, title: l.title, href: `#/learn/${l.slug}`, done: done.includes(l.slug) ? 1 : 0, total: 1 }));
  return (
    <div className="page home">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Open source · runs in your browser · no account</p>
          <h1>
            Learn data engineering by <em>building</em> the pipeline.
          </h1>
          <p className="lead">Follow one food order from the app database to a dashboard. Wire Kafka, Flink, Spark, a lake and a warehouse on a canvas, push millions of rows through them, write real SQL, and fix what breaks.</p>
          <div className="row gap">
            <Link className="btn primary big" to={`/learn/${(next ?? LESSONS[0]).slug}`}>
              {done.length ? "Continue the path" : "Start the path"} <ArrowRight size={18} />
            </Link>
            <Link className="btn big" to="/sandbox?preset=naive">Open the sandbox</Link>
            <Link className="btn big" to="/sql">Practise SQL</Link>
            <Link className="btn big" to="/ai"><Sparkles size={16} /> Add an AI reviewer</Link>
          </div>
          <p className="hero-stats">
            <span><b>{LESSONS.length}</b> lessons</span>
            <span><b>{EXERCISES.length}</b> SQL exercises</span>
            <span><b>{SIMS.length}</b> simulators</span>
            <span><b>{PALETTE.length}</b> components</span>
            <span><b>{SCENARIOS.length}</b> scenarios</span>
            <span><b>{INCIDENTS.length - 1}</b> incidents</span>
            <span><b>{TOOL_GROUPS.reduce((n, g) => n + g.tools.length, 0)}</b> tools explained</span>
          </p>
        </div>
        <HeroDiagram />
      </section>

      <kr-world
        current="dataeng"
        ref={(el: (HTMLElement & { places: Place[] }) | null) => void (el && (el.places = places))}
        here={next?.slug}
        resume-href={next ? `#/learn/${next.slug}` : undefined}
        resume-label={next ? `Chapter ${next.chapter}: ${next.title}` : undefined}
      />

      {CATEGORIES.map((cat) => (
        <section key={cat.id}>
          <h2 className="section-title">{cat.title}</h2>
          <div className="entry-grid">
            {SCENARIOS.filter((s) => s.category === cat.id).map((s) => (
              <Link key={s.id} to={`/sandbox?preset=${s.id}`} className="card entry">
                <span className="entry-icon"><Boxes size={20} /></span>
                <h3>{s.title}</h3>
                <p>{s.blurb}</p>
                <span className="entry-go">{s.source ?? (s.goals ? `${s.goals.length} targets` : "Open")} <ArrowRight size={14} /></span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="how">
        <h2 className="section-title">How the sandbox works</h2>
        <div className="how-grid">
          {HOW.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className="how-step">
              <span className="how-num">{i + 1}</span>
              <Icon size={18} className="how-icon" />
              <b>{title}</b>
              <p>{text}</p>
            </div>
          ))}
        </div>
        <p className="footnote">It is a model, not real infrastructure. Capacities are round teaching numbers and prices are rounded list prices: they show why a design fails and where the money goes, not exact figures.</p>
      </section>

      <section className="family-next">
        <kr-next-roadmap current="dataeng" />
      </section>
    </div>
  );
}
