import { createContext, useContext, useMemo, type ReactNode } from "react";
import { simulate, type SimResult } from "../engine";
import { useWorkspace } from "../state/workspace";

const SimCtx = createContext<SimResult | null>(null);

/** Runs the simulator once per change and shares the result with every node and edge. */
export function SimProvider({ children }: { children: ReactNode }) {
  const graph = useWorkspace((s) => s.graph);
  const workload = useWorkspace((s) => s.workload);
  const cloud = useWorkspace((s) => s.cloud);
  const incident = useWorkspace((s) => s.incident);
  const value = useMemo(() => simulate(graph, workload, { cloud, incident }), [graph, workload, cloud, incident]);
  return <SimCtx.Provider value={value}>{children}</SimCtx.Provider>;
}

export function useSim(): SimResult {
  const v = useContext(SimCtx);
  if (!v) throw new Error("useSim outside SimProvider");
  return v;
}

export const utilColor = (u: number) => (u >= 1 ? "var(--bad)" : u >= 0.85 ? "var(--hot)" : u >= 0.7 ? "var(--warm)" : "var(--good)");
