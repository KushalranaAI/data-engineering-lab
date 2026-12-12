export type NodeKind = "oltp" | "events" | "cdc" | "extract" | "kafka" | "flink" | "spark" | "lake" | "warehouse" | "redis" | "bi";

export type Cloud = "gcp" | "aws" | "azure";

export interface NodeConfig {
  /** extract: copy the whole table, or only rows changed since the last run */
  mode?: "full" | "incremental";
  /** extract, spark: how often the job runs */
  every?: "hourly" | "daily";
  /** kafka: number of partitions */
  partitions?: number;
  /** kafka, lake: days of data kept */
  retentionDays?: number;
  /** flink: parallel subtasks */
  parallelism?: number;
  /** flink: the sink upserts by key, so a replayed event overwrites instead of adding */
  idempotentSink?: boolean;
  /** spark: executors per run */
  executors?: number;
  /** spark: how the output is written */
  write?: "append" | "overwrite" | "merge";
  /** spark: run workers on spot (preemptible) machines */
  spot?: boolean;
  /** lake: file format */
  format?: "json" | "csv" | "parquet";
  /** lake, warehouse: laid out by date, so a query or job reads only the days it needs */
  partitioned?: boolean;
  /** bi: the oldest the data may be, in seconds */
  needSec?: number;
}

export interface SimNode {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  config: NodeConfig;
}

export interface SimEdge {
  id: string;
  from: string;
  to: string;
}

export interface Graph {
  nodes: SimNode[];
  edges: SimEdge[];
}

/** What the business produces and asks for. */
export interface Workload {
  /** rows inserted or changed in the app database per day */
  rowsPerDay: number;
  /** app events per second on average (clicks, GPS pings) */
  eventsPerSec: number;
  /** busiest moment compared with the average */
  peakX: number;
  /** bytes per row or event, as raw JSON */
  rowBytes: number;
  /** share of database changes that are hard deletes, 0-100 */
  deletesPct: number;
  /** analytical queries per day against the warehouse */
  queriesPerDay: number;
}

/** A thing that goes wrong, applied on top of the steady state. */
export type Incident = "none" | "retry" | "peak" | "hotKey" | "cdcStall";

export interface NodeResult {
  /** rows or events per second arriving at the busiest moment */
  load: number;
  /** load ÷ capacity, or run time ÷ interval for scheduled jobs */
  util: number;
  /** how old the data is when it leaves this component, seconds */
  lagSec: number;
  /** GB kept (storage components) */
  storedGb?: number;
  usd: number;
  /** a short line for the card, e.g. "run takes 12 min" */
  note?: string;
}

export interface EdgeResult {
  /** rows per second on this wire, on average */
  rps: number;
  /** 0..1 share that the target cannot keep up with */
  dropShare: number;
}

/** A one-click change the UI can apply. */
export interface Action {
  nodeId: string;
  patch: NodeConfig;
  label: string;
}

export interface Issue {
  severity: "bad" | "warn" | "info";
  /** the problem in one line */
  text: string;
  nodeId?: string;
  why?: string;
  fix?: string;
  tradeoff?: string;
  action?: Action;
}

export interface SimResult {
  /** age of the data at the dashboard, seconds (null when nothing reaches one) */
  freshnessSec: number | null;
  /** rows per day arriving at warehouses and serving stores */
  rowsPerDay: number;
  storedGb: number;
  monthlyUsd: number;
  /** rows per day written twice (only non-zero during a retry incident) */
  dupRowsPerDay: number;
  /** deleted rows per day that stay in the analytics copy forever */
  missedDeletesPerDay: number;
  nodes: Record<string, NodeResult>;
  edges: Record<string, EdgeResult>;
  issues: Issue[];
}
