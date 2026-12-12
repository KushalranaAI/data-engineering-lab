import { CLOUDS, INCIDENTS, KINDS, PRICE_NOTE, nodeTitle, type Cloud, type Graph, type Guide, type Incident, type SimResult, type Workload } from "../engine";

/** A compact, model-friendly description of a pipeline on the canvas and its simulated result. */
export function designContext(g: Graph, w: Workload, cloud: Cloud, incident: Incident, res: SimResult, guide: Guide) {
  const name = (id: string) => {
    const n = g.nodes.find((x) => x.id === id);
    return n ? nodeTitle(n, g.nodes) : id;
  };
  return {
    workload: { databaseChangesPerDay: w.rowsPerDay, appEventsPerSecond: w.eventsPerSec, peakOverAverage: w.peakX, bytesPerRow: w.rowBytes, hardDeletesPercent: w.deletesPct, warehouseQueriesPerDay: w.queriesPerDay },
    cloud: CLOUDS[cloud].label,
    priceNote: PRICE_NOTE,
    incidentApplied: INCIDENTS.find((i) => i.id === incident)?.label,
    components: g.nodes.map((n) => {
      const r = res.nodes[n.id];
      const spec = KINDS[n.kind];
      return {
        name: nodeTitle(n, g.nodes),
        kind: spec.label,
        managedServiceOnThisCloud: spec.clouds[cloud],
        settings: n.config,
        busyPercent: r ? Math.round(r.util * 100) : 0,
        dataLeavesSecondsOld: r ? Math.round(r.lagSec) : 0,
        storedGb: r?.storedGb !== undefined ? Math.round(r.storedGb) : undefined,
        monthlyCostUsd: r ? Math.round(r.usd) : 0,
        status: r?.note,
        bestFor: spec.bestFor,
        alternatives: spec.alternatives.map((a) => `${a.name}: ${a.tradeoff}`),
      };
    }),
    wires: g.edges.map((e) => `${name(e.from)} → ${name(e.to)}`),
    result: {
      dataAgeAtDashboardSeconds: res.freshnessSec,
      rowsLandedPerDay: Math.round(res.rowsPerDay),
      storedGb: Math.round(res.storedGb),
      monthlyCostUsd: res.monthlyUsd,
      duplicateRowsFromRetry: Math.round(res.dupRowsPerDay),
      deletedRowsLeftBehindPerDay: Math.round(res.missedDeletesPerDay),
    },
    simulatorFindings: res.issues.map((i) => ({ severity: i.severity, problem: i.text, why: i.why, fix: i.fix, tradeoff: i.tradeoff })),
    builtInAnalysis: { headline: guide.headline, summary: guide.summary, whatIfs: guide.whatIfs.map((x) => `${x.scenario}: ${x.verdict}`) },
  };
}
