import { describe, expect, it } from "vitest";
import { SCENARIOS, build, scenarioById } from "../scenarios";
import { DEFAULT_WORKLOAD, KINDS, checkGoals, explainDesign, simulate, wireRefusal, type Graph } from ".";

const uses = (s: { graph: Graph }, kind: string) => s.graph.nodes.some((n) => n.kind === kind);

const sc = (id: string) => scenarioById(id)!;
const bad = (id: string, incident?: Parameters<typeof simulate>[2]) => {
  const s = sc(id);
  return simulate(s.graph, s.workload, incident).issues.filter((i) => i.severity === "bad");
};

describe("scenarios", () => {
  it("every scenario simulates with finite numbers and only allowed wires", () => {
    for (const s of SCENARIOS) {
      const r = simulate(s.graph, s.workload);
      expect(Number.isFinite(r.monthlyUsd), s.id).toBe(true);
      if (s.category !== "challenge") expect(r.freshnessSec, s.id).not.toBeNull();
      for (const e of s.graph.edges) expect(wireRefusal({ nodes: s.graph.nodes, edges: s.graph.edges.filter((x) => x !== e) }, e.from, e.to), `${s.id} ${e.id}`).toBeNull();
    }
  });

  it("the nightly pipeline is healthy and survives a retry", () => {
    expect(bad("nightly")).toEqual([]);
    expect(simulate(sc("nightly").graph, sc("nightly").workload, { incident: "retry" }).dupRowsPerDay).toBe(0);
    expect(explainDesign(sc("nightly").graph, sc("nightly").workload, simulate(sc("nightly").graph, sc("nightly").workload), "gcp").tone).toBe("good");
  });

  it("the naive pipeline re-reads all history and doubles rows on a retry", () => {
    expect(bad("naive").some((i) => i.text.includes("re-reads all"))).toBe(true);
    const r = simulate(sc("naive").graph, sc("naive").workload, { incident: "retry" });
    expect(r.dupRowsPerDay).toBeCloseTo(DEFAULT_WORKLOAD.rowsPerDay);
  });

  it("applying every one-click fix makes the naive pipeline healthy and cheaper", () => {
    let g = sc("naive").graph;
    const before = simulate(g, DEFAULT_WORKLOAD).monthlyUsd;
    for (let i = 0; i < 12; i++) {
      const a = simulate(g, DEFAULT_WORKLOAD).issues.find((x) => x.action && x.severity !== "info")?.action;
      if (!a) break;
      g = "add" in a
        ? { ...g, nodes: [...g.nodes, { id: a.add, kind: a.add, x: 0, y: 0, config: { ...KINDS[a.add].defaults } }] }
        : { ...g, nodes: g.nodes.map((n) => (n.id === a.nodeId ? { ...n, config: { ...n.config, ...a.patch } } : n)) };
    }
    const after = simulate(g, DEFAULT_WORKLOAD);
    expect(after.issues.filter((x) => x.severity !== "info")).toEqual([]);
    expect(after.monthlyUsd).toBeLessThan(before / 5);
  });

  it("live tracking is seconds fresh, and each incident breaks it in its own way", () => {
    const s = sc("live");
    expect(simulate(s.graph, s.workload).freshnessSec).toBeLessThanOrEqual(5);
    expect(bad("live")).toEqual([]);
    expect(bad("live", { incident: "hotKey" }).some((i) => i.text.includes("hot key"))).toBe(true);
    expect(bad("live", { incident: "cdcStall" }).some((i) => i.text.includes("stalled"))).toBe(true);
    expect(simulate(s.graph, s.workload, { incident: "retry" }).dupRowsPerDay).toBeGreaterThan(0);
    expect(bad("live", { incident: "peak" }).length).toBeGreaterThan(0);
  });

  it("flags streaming for a daily report, and deletes missed by polling", () => {
    const o = sc("overkill");
    expect(simulate(o.graph, o.workload).issues.some((i) => i.text.startsWith("Streaming is paying"))).toBe(true);
    const c = sc("cs-shopify-cdc");
    expect(simulate(c.graph, c.workload).missedDeletesPerDay).toBe(1_500_000);
  });

  it("partitioning the warehouse cuts the million-dollar query by the number of days", () => {
    const s = sc("cs-shopify-query");
    const before = simulate(s.graph, s.workload).nodes.wh.usd;
    const g = { ...s.graph, nodes: s.graph.nodes.map((n) => (n.id === "wh" ? { ...n, config: { partitioned: true } } : n)) };
    expect(before / simulate(g, s.workload).nodes.wh.usd).toBeGreaterThan(50);
  });

  it("storage and scan prices differ by cloud", () => {
    const s = sc("cs-shopify-query");
    const usd = (cloud: "gcp" | "aws" | "azure") => simulate(s.graph, s.workload, { cloud }).monthlyUsd;
    expect(usd("gcp")).not.toBe(usd("aws"));
  });
});

describe("phase 2: gate, registry, table format, orchestrator", () => {
  const run = (id: string, incident?: Parameters<typeof simulate>[2]) => simulate(sc(id).graph, sc(id).workload, incident);
  const withNode = (id: string, at: string, to: string) => {
    const s = sc(id);
    const edges = s.graph.edges.filter((e) => !(e.from === at && e.to === to));
    return { nodes: [...s.graph.nodes, { id: "q", kind: "quality" as const, x: 0, y: 0, config: { ...KINDS.quality.defaults } }], edges: [...edges, { id: "a", from: at, to: "q" }, { id: "b", from: "q", to }] };
  };

  it("a partial load reaches the dashboard silently, and a quality gate stops it", () => {
    const s = sc("cs-phe");
    expect(run("cs-phe", { incident: "partialLoad" }).issues.some((i) => i.severity === "bad" && i.text.includes("10%"))).toBe(true);
    const gated = simulate(withNode("cs-phe", "job", "wh"), s.workload, { incident: "partialLoad" });
    expect(gated.issues.filter((i) => i.severity === "bad")).toEqual([]);
    expect(gated.issues.some((i) => i.text.includes("last good data"))).toBe(true);
    const g = withNode("cs-phe", "job", "wh");
    const off = { ...g, nodes: g.nodes.map((n) => (n.id === "q" ? { ...n, config: { ...n.config, checkVolume: false } } : n)) };
    expect(simulate(off, s.workload, { incident: "partialLoad" }).issues.some((i) => i.severity === "bad")).toBe(true);
  });

  it("a gate keeps duplicates away from readers, but the unsafe write is still flagged", () => {
    const s = sc("cs-cloudflare");
    expect(run("cs-cloudflare", { incident: "retry" }).dupRowsPerDay).toBeGreaterThan(0);
    const gated = simulate(withNode("cs-cloudflare", "job", "wh"), s.workload, { incident: "retry" });
    expect(gated.dupRowsPerDay).toBe(0);
    expect(gated.issues.filter((i) => i.severity === "bad")).toEqual([]);
    expect(gated.issues.some((i) => i.severity === "warn" && i.text.startsWith("Stopped by the quality gate"))).toBe(true);
  });

  it("a schema registry refuses a renamed field; without one the stream job breaks", () => {
    expect(run("live", { incident: "schemaChange" }).issues.some((i) => i.severity === "bad" && i.text.includes("renamed"))).toBe(true);
    expect(run("hybrid", { incident: "schemaChange" }).issues.filter((i) => i.severity === "bad")).toEqual([]);
  });

  it("a deletion request needs a table format on the lake", () => {
    expect(run("cs-deutsche-wohnen", { incident: "deleteRequest" }).issues.some((i) => i.severity === "bad" && i.text.includes("rewrite"))).toBe(true);
    expect(run("hybrid", { incident: "deleteRequest" }).issues.filter((i) => i.severity === "bad")).toEqual([]);
  });

  it("without an orchestrator, jobs on separate timers each add a full wait", () => {
    const s = sc("nightly");
    const bare = { ...s.graph, nodes: s.graph.nodes.filter((n) => n.kind !== "airflow") };
    const without = simulate(bare, s.workload);
    expect(without.freshnessSec!).toBeGreaterThan(simulate(s.graph, s.workload).freshnessSec! + 80_000);
    expect(without.issues.some((i) => i.text.startsWith("Nothing orchestrates"))).toBe(true);
  });

  it("case studies open on the incident that breaks them", () => {
    for (const s of SCENARIOS.filter((x) => x.category === "case-study" && x.incident))
      expect(simulate(s.graph, s.workload, { incident: s.incident }).issues.some((i) => i.severity === "bad"), s.id).toBe(true);
  });
});

describe("challenges", () => {
  const challenges = SCENARIOS.filter((s) => s.category === "challenge");
  it("there are challenges, and each starting design fails at least one goal", () => {
    expect(challenges.length).toBeGreaterThanOrEqual(4);
    for (const s of challenges) expect(checkGoals(s.graph, s.workload, "gcp", s.goals!).some((l) => !l.ok), s.id).toBe(true);
  });
  it("each solution meets every goal on every cloud, using only allowed wires", () => {
    for (const s of challenges) {
      for (const cloud of ["gcp", "aws", "azure"] as const) expect(checkGoals(s.solution!, s.workload, cloud, s.goals!).filter((l) => !l.ok), `${s.id} on ${cloud}`).toEqual([]);
      for (const e of s.solution!.edges) expect(wireRefusal({ nodes: s.solution!.nodes, edges: s.solution!.edges.filter((x) => x !== e) }, e.from, e.to), `${s.id} ${e.id}`).toBeNull();
    }
  });
  it("the orchestrator is on the canvas wherever there are scheduled jobs in a healthy design", () => {
    for (const s of challenges) if (uses({ graph: s.solution! }, "spark")) expect(uses({ graph: s.solution! }, "airflow"), s.id).toBe(true);
  });
});

describe("wiring", () => {
  const g = build({ nodes: [["db", "oltp"], ["lake", "lake"], ["job", "spark"], ["wh", "warehouse"]], wires: "lake>job, job>wh" });
  it("explains refused wires", () => {
    expect(wireRefusal(g, "db", "wh")).toMatch(/loaded from/);
    expect(wireRefusal(g, "wh", "job")).toMatch(/Wires follow the data/);
    expect(wireRefusal(g, "job", "lake")).toMatch(/loop/);
    expect(wireRefusal(g, "job", "wh")).toMatch(/already/);
  });
});
