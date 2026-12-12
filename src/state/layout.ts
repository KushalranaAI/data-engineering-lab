import type { Graph, NodeKind } from "../engine";

const RANK: Record<NodeKind, number> = { oltp: 0, events: 0, cdc: 1, extract: 1, kafka: 2, flink: 3, lake: 3, spark: 4, airflow: 4, quality: 5, warehouse: 6, redis: 6, bi: 7 };

/** Layered left-to-right layout in the order the data flows; empty ranks are skipped. */
export function autoLayout(g: Graph): Graph {
  const used = [...new Set(g.nodes.map((n) => RANK[n.kind]))].sort((a, b) => a - b);
  const col = new Map(used.map((r, i) => [r, i]));
  const byCol = new Map<number, string[]>();
  for (const n of g.nodes) {
    const c = col.get(RANK[n.kind])!;
    byCol.set(c, [...(byCol.get(c) ?? []), n.id]);
  }
  const tallest = Math.max(1, ...[...byCol.values()].map((v) => v.length));
  const rowH = 130;
  return {
    ...g,
    nodes: g.nodes.map((n) => {
      const c = col.get(RANK[n.kind])!;
      const ids = byCol.get(c)!;
      const offset = ((tallest - ids.length) * rowH) / 2;
      return { ...n, x: 40 + c * 225, y: 40 + offset + ids.indexOf(n.id) * rowH };
    }),
  };
}
