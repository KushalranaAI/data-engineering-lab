import { describe, expect, it } from "vitest";
import { SCENARIOS, build, scenarioById } from "../scenarios";
import { DEFAULT_WORKLOAD, explainDesign, simulate, wireRefusal } from ".";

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
      expect(r.freshnessSec, s.id).not.toBeNull();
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
      g = { ...g, nodes: g.nodes.map((n) => (n.id === a.nodeId ? { ...n, config: { ...n.config, ...a.patch } } : n)) };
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

describe("wiring", () => {
  const g = build({ nodes: [["db", "oltp"], ["lake", "lake"], ["job", "spark"], ["wh", "warehouse"]], wires: "lake>job, job>wh" });
  it("explains refused wires", () => {
    expect(wireRefusal(g, "db", "wh")).toMatch(/loaded from/);
    expect(wireRefusal(g, "wh", "job")).toMatch(/Wires follow the data/);
    expect(wireRefusal(g, "job", "lake")).toMatch(/loop/);
    expect(wireRefusal(g, "job", "wh")).toMatch(/already/);
  });
});
