import { create } from "zustand";
import { DEFAULT_WORKLOAD, KINDS, wireRefusal, type Action, type Cloud, type Graph, type Incident, type NodeConfig, type NodeKind, type Workload } from "../engine";
import { autoLayout } from "./layout";

interface WorkspaceState {
  graph: Graph;
  workload: Workload;
  cloud: Cloud;
  incident: Incident;
  selected: string | null;
  past: Graph[];
  future: Graph[];
  presenter: boolean;
  toast: { text: string; at: number } | null;
  rightTab: "guide" | "component" | "workload";
  detailed: boolean;
  /** bumps each time a whole design is loaded, so the board can fit it into view */
  loads: number;

  load: (graph: Graph, workload?: Workload, cloud?: Cloud, incident?: Incident) => void;
  commit: (graph: Graph) => void;
  addNode: (kind: NodeKind, at?: { x: number; y: number }) => void;
  moveNode: (id: string, x: number, y: number) => void;
  dragDone: () => void;
  connect: (from: string, to: string) => void;
  removeEdge: (id: string) => void;
  removeNode: (id: string) => void;
  updateConfig: (id: string, patch: NodeConfig) => void;
  select: (id: string | null) => void;
  setWorkload: (w: Partial<Workload>) => void;
  setCloud: (c: Cloud) => void;
  setIncident: (i: Incident) => void;
  undo: () => void;
  redo: () => void;
  layout: () => void;
  togglePresenter: () => void;
  notify: (text: string) => void;
  setRightTab: (t: WorkspaceState["rightTab"]) => void;
  toggleDetailed: () => void;
  applyAction: (a: Action) => void;
}

const uid = (kind: string) => `${kind}-${Math.random().toString(36).slice(2, 7)}`;
const clone = (g: Graph): Graph => JSON.parse(JSON.stringify(g));

let dragStart: Graph | null = null;

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  graph: { nodes: [], edges: [] },
  workload: DEFAULT_WORKLOAD,
  cloud: "gcp",
  incident: "none",
  selected: null,
  past: [],
  future: [],
  presenter: false,
  toast: null,
  rightTab: "guide",
  detailed: false,
  loads: 0,

  load: (graph, workload, cloud, incident) =>
    set((s) => ({ loads: s.loads + 1, graph: clone(graph), ...(workload ? { workload: { ...DEFAULT_WORKLOAD, ...workload } } : {}), ...(cloud ? { cloud } : {}), incident: incident ?? "none", past: [], future: [], selected: null })),

  commit: (graph) => set((s) => ({ graph, past: [...s.past.slice(-80), s.graph], future: [] })),

  addNode: (kind, at) => {
    const g = get().graph;
    const count = g.nodes.length;
    const pos = at ?? { x: 120 + (count % 4) * 60, y: 80 + (count % 5) * 50 };
    const n = { id: uid(kind), kind, x: pos.x, y: pos.y, config: { ...KINDS[kind].defaults } };
    get().commit({ ...g, nodes: [...g.nodes, n] });
    get().select(n.id);
  },

  moveNode: (id, x, y) => {
    if (!dragStart) dragStart = get().graph;
    set((s) => ({ graph: { ...s.graph, nodes: s.graph.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) } }));
  },
  dragDone: () => {
    if (dragStart) set((s) => ({ past: [...s.past.slice(-80), dragStart!], future: [] }));
    dragStart = null;
  },

  connect: (from, to) => {
    const g = get().graph;
    const refusal = wireRefusal(g, from, to);
    if (refusal) return get().notify(refusal);
    get().commit({ ...g, edges: [...g.edges, { id: uid("e"), from, to }] });
  },

  removeEdge: (id) => {
    const g = get().graph;
    get().commit({ ...g, edges: g.edges.filter((e) => e.id !== id) });
  },

  removeNode: (id) => {
    const g = get().graph;
    get().commit({ nodes: g.nodes.filter((n) => n.id !== id), edges: g.edges.filter((e) => e.from !== id && e.to !== id) });
    set((s) => ({ selected: s.selected === id ? null : s.selected }));
  },

  updateConfig: (id, patch) => {
    const g = get().graph;
    get().commit({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, config: { ...n.config, ...patch } } : n)) });
  },

  select: (id) => set((s) => ({ selected: id, rightTab: id ? "component" : s.rightTab === "component" ? "guide" : s.rightTab })),
  setRightTab: (rightTab) => set({ rightTab }),
  toggleDetailed: () => set((s) => ({ detailed: !s.detailed })),
  applyAction: (a) => {
    if ("add" in a) get().addNode(a.add);
    else get().updateConfig(a.nodeId, a.patch);
    get().notify(`Applied: ${a.label}`);
  },
  setWorkload: (w) => set((s) => ({ workload: { ...s.workload, ...w } })),
  setCloud: (cloud) => set({ cloud }),
  setIncident: (incident) => set({ incident }),

  undo: () => {
    const { past, graph, future } = get();
    if (!past.length) return;
    set({ graph: past[past.length - 1], past: past.slice(0, -1), future: [graph, ...future] });
  },
  redo: () => {
    const { past, graph, future } = get();
    if (!future.length) return;
    set({ graph: future[0], future: future.slice(1), past: [...past, graph] });
  },

  layout: () => get().commit(autoLayout(get().graph)),
  togglePresenter: () => set((s) => ({ presenter: !s.presenter })),
  notify: (text) => set({ toast: { text, at: Date.now() } }),
}));
