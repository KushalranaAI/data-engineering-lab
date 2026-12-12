import type { Cloud, Graph, NodeConfig, NodeKind, SimNode } from "./types";

/**
 * Prices are rounded list prices for teaching, not quotes. Storage and scan prices differ by cloud;
 * compute uses one general-purpose 4 vCPU machine per cloud. Check the vendor's pricing page before quoting any of them.
 */
export interface CloudSpec {
  id: Cloud;
  label: string;
  /** object storage, USD per GB-month */
  storageGb: number;
  /** warehouse scan, USD per TB scanned */
  scanTb: number;
  /** one 4 vCPU machine, USD per hour */
  vmHour: number;
}

export const CLOUDS: Record<Cloud, CloudSpec> = {
  gcp: { id: "gcp", label: "Google Cloud", storageGb: 0.02, scanTb: 6.25, vmHour: 0.134 },
  aws: { id: "aws", label: "AWS", storageGb: 0.023, scanTb: 5, vmHour: 0.192 },
  azure: { id: "azure", label: "Azure", storageGb: 0.018, scanTb: 5, vmHour: 0.192 },
};
export const PRICE_NOTE = "Rounded list prices for teaching. Check the vendor's pricing page before quoting them.";

/** Capacities are round teaching numbers. They show why a design fails; they are not benchmarks. */
export const PARTITION_CAP = 10_000; // events/s one partition accepts
export const SUBTASK_CAP = 8_000; // events/s one stream-processor subtask handles
export const CDC_CAP = 20_000; // changes/s one log reader keeps up with
export const EXTRACT_ROWS_PER_SEC = 50_000; // rows/s a query-based extract reads from the source
export const EXECUTOR_GB_PER_MIN = 1; // GB one batch executor processes per minute
export const SPARK_STARTUP_MIN = 2; // cluster start + planning per run
export const REDIS_CAP = 80_000; // ops/s
export const SPOT_DISCOUNT = 0.3; // spot machines cost about 30% of the list price
export const HISTORY_DAYS = 365; // how much history the source table and the warehouse hold
/** Bytes on disk compared with the same rows as CSV text. JSON repeats every key; Parquet is columnar and compressed. */
export const FORMAT_SIZE = { json: 1.4, csv: 1, parquet: 0.22 } as const;
/** Share of a file a job must read when it needs a few columns: text formats read everything. */
export const FORMAT_READ = { json: 1, csv: 1, parquet: 0.3 } as const;
/** A typical analytical query touches a few columns of a wide table. */
export const QUERY_COLUMN_SHARE = 0.15;
export const HOT_KEY_SHARE = 0.4;
export const CHECKPOINT_SEC = 60;

export const intervalSec = (every?: "hourly" | "daily") => (every === "hourly" ? 3600 : 86400);

export interface Alternative {
  name: string;
  tradeoff: string;
}

export interface KindSpec {
  kind: NodeKind;
  label: string;
  short: string;
  color: string;
  /** what it is, in a sentence or two */
  blurb: string;
  bestFor: string[];
  avoidWhen: string;
  alternatives: Alternative[];
  /** the managed product on each cloud */
  clouds: Record<Cloud, string>;
  pricing: string;
  /** a company that wrote about running it, with the write-up */
  realWorld?: { who: string; what: string; url: string };
  defaults: NodeConfig;
}

export const KINDS = {
  oltp: {
    kind: "oltp", label: "App database (Postgres)", short: "App DB", color: "#3b82f6",
    blurb: "The row-store database behind the app. It saves and fetches single orders in milliseconds while a customer waits (OLTP).",
    bestFor: ["Transactions: charge the card and create the order together, or not at all", "Reading and writing one row at a time by key", "Being the source of truth for business data"],
    avoidWhen: "You want totals over millions of rows. A row store reads every full row to reach one column, and the query competes with live customers.",
    alternatives: [
      { name: "MySQL", tradeoff: "Same role. Indexes point at the primary key, so updates touch fewer index entries, at the cost of an extra lookup on reads." },
      { name: "Cassandra / ScyllaDB", tradeoff: "Far higher write rates and no single primary, but no joins or multi-row transactions, and a bad partition key creates hot partitions." },
      { name: "MongoDB", tradeoff: "Flexible document shape with no migrations, but relationships across documents are yours to manage." },
    ],
    clouds: { gcp: "Cloud SQL / AlloyDB", aws: "RDS / Aurora", azure: "Azure Database for PostgreSQL" },
    pricing: "Per machine-hour plus storage. Sized for the app, not for analytics.",
    realWorld: { who: "Uber", what: "Moved from Postgres to MySQL in 2016, citing write amplification and replication volume under its write pattern.", url: "https://www.uber.com/blog/postgres-to-mysql-migration/" },
    defaults: {},
  },
  events: {
    kind: "events", label: "App events", short: "Events", color: "#94a3b8",
    blurb: "Things the app reports as they happen: clicks, rider GPS pings, searches. They are already a stream, so there is nothing to extract.",
    bestFor: ["Behaviour data that never lives in the database", "Anything that must be seen within seconds"],
    avoidWhen: "The fact already lives in a database table. Capture the table's changes instead of asking the app to report the same thing twice.",
    alternatives: [
      { name: "Webhooks", tradeoff: "A partner pushes to your endpoint. If the endpoint is down the event is lost, so pair it with a nightly reconciliation pull." },
      { name: "File drops", tradeoff: "Simple and cheap, but data arrives once a day." },
    ],
    clouds: { gcp: "App → Pub/Sub", aws: "App → Kinesis / MSK", azure: "App → Event Hubs" },
    pricing: "Free to emit. You pay for the log that receives them.",
    realWorld: { who: "Segment", what: "Mobile clients resend events after losing signal: about 0.6% of events within a four-week window were duplicates.", url: "https://www.twilio.com/en-us/blog/insights/exactly-once-delivery/" },
    defaults: {},
  },
  cdc: {
    kind: "cdc", label: "CDC (Debezium)", short: "CDC", color: "#f97316",
    blurb: "Change data capture: reads the database's own write-ahead log and turns every insert, update and delete into an event, seconds after it happens.",
    bestFor: ["Large, busy tables", "When deletes must reach the analytics copy", "Freshness in seconds without querying the source"],
    avoidWhen: "The table is small or freshness of a day is fine. A scheduled extract is far simpler to run.",
    alternatives: [
      { name: "Incremental extract", tradeoff: "A query on updated_at. Simple, but it cannot see deleted rows or states between two runs." },
      { name: "Managed connector (Fivetran, Airbyte)", tradeoff: "Nothing to operate, but billed per row synced, which grows expensive on update-heavy tables." },
    ],
    clouds: { gcp: "Datastream", aws: "DMS", azure: "Data Factory / Database Migration Service" },
    pricing: "One always-on connector machine, or a managed service billed per GB or per row.",
    realWorld: { who: "Shopify", what: "Replaced hourly polling of updated_at, which missed hard deletes, with Debezium on the binlog: about 150 connectors, p99 under 10 seconds.", url: "https://shopify.engineering/capturing-every-change-shopify-sharded-monolith" },
    defaults: {},
  },
  extract: {
    kind: "extract", label: "Scheduled extract", short: "Extract", color: "#eab308",
    blurb: "A query that runs on a schedule and copies rows out of the app database: the whole table (full load) or only rows changed since last time (incremental).",
    bestFor: ["Small reference tables (full load)", "Medium tables with a reliable updated_at (incremental)", "Daily reporting where next-morning data is fine"],
    avoidWhen: "Rows get deleted in the source, or you need data within minutes. The query never sees a row that is gone.",
    alternatives: [
      { name: "CDC from the log", tradeoff: "Sees every change including deletes and adds no query load, but you run a connector and an event log." },
      { name: "Full load every run", tradeoff: "Always correct, deletes included, but it re-reads the whole table to deliver one day of changes." },
    ],
    clouds: { gcp: "Composer task / BigQuery Data Transfer", aws: "Glue job / MWAA task", azure: "Data Factory copy activity" },
    pricing: "Minutes of a small job per run. The real cost is the load it puts on the source database.",
    realWorld: { who: "Shopify", what: "Its query-based extractor polled at most hourly and missed hard deletes and intermediate states.", url: "https://shopify.engineering/capturing-every-change-shopify-sharded-monolith" },
    defaults: { mode: "incremental", every: "daily" },
  },
  kafka: {
    kind: "kafka", label: "Event log (Kafka)", short: "Kafka", color: "#fb923c",
    blurb: "A durable, partitioned, append-only log. Producers write once; every consumer group reads the whole stream at its own pace and can replay it. Order holds only within a partition.",
    bestFor: ["Several consumers of the same events, each at its own speed", "A buffer between fast producers and slower processing", "Replaying history after fixing a bug"],
    avoidWhen: "Data arrives once a day, or there is a single consumer. You would run brokers around the clock for nothing.",
    alternatives: [
      { name: "Pub/Sub, Kinesis, Event Hubs", tradeoff: "Serverless: no partitions or brokers to size, but less control and vendor-specific APIs." },
      { name: "A queue (RabbitMQ, SQS)", tradeoff: "Good for handing each task to one worker, but a message is gone once read: no replay and no second reader." },
    ],
    clouds: { gcp: "Pub/Sub / Managed Service for Apache Kafka", aws: "MSK / Kinesis", azure: "Event Hubs" },
    pricing: "Three brokers running all day, plus disk for the retention window.",
    realWorld: { who: "LinkedIn", what: "Jay Kreps's 2013 essay: a central log turns N×M point-to-point pipelines into N+M. LinkedIn then wrote over 60 billion messages a day.", url: "https://www.linkedin.com/blog/engineering/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying" },
    defaults: { partitions: 6, retentionDays: 7, schemaRegistry: false },
  },
  flink: {
    kind: "flink", label: "Stream processor (Flink)", short: "Flink", color: "#e879f9",
    blurb: "Processes each event as it arrives and keeps state between events (counts, last position, open windows). It runs all day, every day.",
    bestFor: ["Results needed within seconds: fraud holds, live tracking, alerts", "Per-key state and event-time windows", "Joining two live streams"],
    avoidWhen: "The result is read once a day. Streaming costs several times more than batch for the same output, and it cannot use spot machines.",
    alternatives: [
      { name: "Spark Structured Streaming", tradeoff: "Micro-batches on the Spark you already run. Seconds to minutes of delay, not milliseconds." },
      { name: "Kafka Streams", tradeoff: "A library inside your service with no cluster, but only Kafka in and Kafka out." },
      { name: "A batch job every 15 minutes", tradeoff: "Often what 'real time' really needs, at a fraction of the cost and complexity." },
    ],
    clouds: { gcp: "Dataflow / Managed Service for Apache Flink", aws: "Managed Service for Apache Flink", azure: "Stream Analytics / Flink on HDInsight" },
    pricing: "Every subtask is a machine running 24 hours a day at list price.",
    realWorld: { who: "Uber", what: "Exactly-once ad-event aggregation with Flink and Kafka transactions; results arrive one checkpoint interval (2 minutes) late, and sinks still dedupe by a record id.", url: "https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/" },
    defaults: { parallelism: 2, idempotentSink: false },
  },
  spark: {
    kind: "spark", label: "Batch job (Spark)", short: "Spark", color: "#14b8a6",
    blurb: "Processes a bounded chunk of data (yesterday, the last hour) across many machines, then shuts down. Deduplicates, joins and totals.",
    bestFor: ["Daily or hourly loads over large files", "Logic SQL cannot express (Python, parsing, ML features)", "Backfills over history"],
    avoidWhen: "Every step is plain SQL and the data is already in the warehouse: SQL in the warehouse (dbt) needs no cluster at all.",
    alternatives: [
      { name: "Warehouse SQL with dbt (ELT)", tradeoff: "No cluster and analysts can maintain it, but only what SQL can express." },
      { name: "Hadoop MapReduce", tradeoff: "The older engine: writes to disk between every step, so it is many times slower. Legacy only." },
      { name: "Flink", tradeoff: "Seconds of freshness, but an always-on cluster and much harder operations." },
    ],
    clouds: { gcp: "Dataproc", aws: "EMR / Glue", azure: "Databricks / Synapse Spark" },
    pricing: "Executors × minutes per run. The cluster costs nothing between runs, and spot machines cut the bill by about 70%.",
    realWorld: { who: "Facebook", what: "Rebuilt a pipeline of hundreds of Hive jobs as one Spark job: 60 TB in, a 90 TB shuffle, 250,000+ tasks.", url: "https://engineering.fb.com/2016/08/31/core-infra/apache-spark-scale-a-60-tb-production-use-case/" },
    defaults: { executors: 4, every: "daily", write: "append", spot: false },
  },
  lake: {
    kind: "lake", label: "Data lake", short: "Lake", color: "#10b981",
    blurb: "Cheap object storage that keeps everything raw, in any format. If a later step has a bug, you fix it and reprocess from here without touching the app database.",
    bestFor: ["The raw landing zone for every source", "Reprocessing and backfills", "Huge volumes where the warehouse would cost too much"],
    avoidWhen: "It is the only thing analysts get. Raw files have no transactions, no schema checks and slow SQL.",
    alternatives: [
      { name: "Lakehouse table format (Iceberg, Delta, Hudi)", tradeoff: "Adds transactions, schema checks, time travel and row-level deletes on the same files, for the price of running table maintenance." },
      { name: "Load straight into the warehouse", tradeoff: "One system fewer, but raw data in a warehouse costs several times more to keep." },
    ],
    clouds: { gcp: "Cloud Storage", aws: "S3", azure: "ADLS Gen2" },
    pricing: "Per GB stored per month. The file format decides how many GB that is.",
    realWorld: { who: "Notion", what: "A 90%-update stream made warehouse ingestion slow and costly; landing it in a Hudi lake on S3 first saved over a million dollars in 2022.", url: "https://www.notion.com/blog/building-and-scaling-notions-data-lake" },
    defaults: { format: "json", partitioned: false, retentionDays: 365, tableFormat: false },
  },
  warehouse: {
    kind: "warehouse", label: "Warehouse", short: "Warehouse", color: "#f43f5e",
    blurb: "A column store for analysis (OLAP). One question may scan millions of rows but only a few columns, and seconds are fine. Holds the clean, modeled tables.",
    bestFor: ["Dashboards and analyst SQL", "The star schema: fact and dimension tables", "Totals across history"],
    avoidWhen: "You need single-row lookups in milliseconds for an app, or you want to keep raw logs and images cheaply.",
    alternatives: [
      { name: "Snowflake", tradeoff: "Each team gets its own compute over one copy of the data. You pay for compute time, not bytes scanned." },
      { name: "Redshift", tradeoff: "Deep AWS integration with provisioned clusters: predictable cost, but you size it." },
      { name: "Lakehouse (Iceberg on the lake)", tradeoff: "One copy at lake prices, but more to operate and tune." },
    ],
    clouds: { gcp: "BigQuery", aws: "Athena / Redshift", azure: "Synapse" },
    pricing: "Modelled here as pay per TB scanned, so table layout is the cost model: partition and cluster to scan less.",
    realWorld: { who: "Shopify", what: "Before a launch, a query on an unclustered table projected to $949,218 a month. Clustering on the filter columns cut the scan about 150×.", url: "https://shopify.engineering/reducing-bigquery-costs" },
    defaults: { partitioned: false },
  },
  redis: {
    kind: "redis", label: "Serving store (Redis)", short: "Redis", color: "#ef4444",
    blurb: "An in-memory key-value store. Holds the latest state per key (one order, one rider) so an app can read it in a millisecond.",
    bestFor: ["Live state an app reads by key", "Counters and leaderboards that update constantly"],
    avoidWhen: "You need history, joins or ad-hoc questions. It answers 'what is the value for this key now' and nothing else.",
    alternatives: [
      { name: "Bigtable / DynamoDB / Cassandra", tradeoff: "Durable and far larger than memory, at a few milliseconds instead of under one." },
      { name: "The warehouse", tradeoff: "Fine for a dashboard that refreshes every few minutes; far too slow per lookup for an app." },
    ],
    clouds: { gcp: "Memorystore", aws: "ElastiCache", azure: "Azure Cache for Redis" },
    pricing: "Per GB of memory per hour.",
    defaults: {},
  },
  bi: {
    kind: "bi", label: "Dashboard", short: "Dashboard", color: "#a78bfa",
    blurb: "Where people read the answer: a BI dashboard, an analyst's query, or a live screen in the app. Its freshness need decides everything upstream.",
    bestFor: ["Stating the requirement: how old may this data be?"],
    avoidWhen: "It reads the app database directly. Analytical queries slow down live customers.",
    alternatives: [
      { name: "A semantic layer (Looker's LookML, dbt metrics)", tradeoff: "One definition of 'revenue' for everyone, in exchange for maintaining the definitions." },
    ],
    clouds: { gcp: "Looker", aws: "QuickSight", azure: "Power BI" },
    pricing: "Per user. The queries it sends are billed by the warehouse.",
    realWorld: { who: "Uber", what: "The same metric read 6.53M in one tool and 6.20M in another because one query used stale filters. uMetric defines each metric once.", url: "https://www.uber.com/blog/umetric/" },
    defaults: { needSec: 108000 },
  },
} as Record<NodeKind, KindSpec>;

KINDS.quality = {
  kind: "quality", label: "Quality gate", short: "Quality", color: "#22c55e",
  blurb: "Checks a batch before anyone sees it: are the keys unique, did the usual number of rows arrive, are the expected columns there? If a check fails, the run stops and the dashboard keeps the last good data.",
  bestFor: ["Turning silent failures (doubled rows, half a load, a renamed column) into loud ones", "Tables a business decision or a customer depends on", "Stopping bad data before it spreads to every table built on it"],
  avoidWhen: "The data is exploratory and nobody acts on it yet. Every check is something to maintain, and a strict gate on noisy data stops the pipeline for nothing.",
  alternatives: [
    { name: "dbt tests", tradeoff: "unique, not_null, accepted_values and relationships in a few lines of YAML, but only on tables dbt builds in the warehouse." },
    { name: "Great Expectations / Soda", tradeoff: "Checks as code on any engine, including Spark and files, for more setup." },
    { name: "Observability (Monte Carlo, elementary)", tradeoff: "Learns normal volumes and distributions and alerts on anomalies without hand-written rules; it tells you after the fact, it does not block the load." },
  ],
  clouds: { gcp: "Dataplex data quality / dbt tests", aws: "Glue Data Quality / Deequ", azure: "Purview data quality / dbt tests" },
  pricing: "A few queries per run. The cost that matters is the incident it prevents.",
  realWorld: { who: "Cloudflare", what: "On 18 November 2025 a metadata query began returning duplicate rows, a generated feature file doubled in size, and the proxy that loaded it failed. Nothing checked the file before it was published.", url: "https://blog.cloudflare.com/18-november-2025-outage/" },
  defaults: { checkUnique: true, checkVolume: true, checkSchema: true },
};

KINDS.airflow = {
  kind: "airflow", label: "Orchestrator (Airflow)", short: "Airflow", color: "#38bdf8",
  blurb: "The conductor. It starts the nightly run, makes each job wait for the one before it, retries a failed task, and alerts a person when retries run out. It is not a stage: no data flows through it.",
  bestFor: ["Jobs that must run in order: extract, then transform, then checks", "Automatic retries and an alert that names the failed task", "Backfills: re-running the same pipeline for past dates"],
  avoidWhen: "There is one job on a timer. A scheduled query or a cron entry is enough until a second job depends on the first.",
  alternatives: [
    { name: "Dagster", tradeoff: "You declare the tables you want and it works out the graph; easier to test locally, smaller ecosystem." },
    { name: "Prefect", tradeoff: "Plain Python functions with decorators and little setup; best for simple pipelines." },
    { name: "Cron or scheduled queries", tradeoff: "Nothing to run, but no dependencies between jobs: the transform can start before the extract has finished, and a failure is silent." },
  ],
  clouds: { gcp: "Cloud Composer", aws: "MWAA", azure: "Data Factory / Managed Airflow" },
  pricing: "A small always-on environment (scheduler, web server, workers), whatever the data volume.",
  realWorld: { who: "Knight Capital", what: "Not a data pipeline, but the clearest lesson on unattended automation: 97 automated emails about the faulty system were sent before the market opened and nobody acted on them, because they were not designed as alerts.", url: "https://www.sec.gov/files/litigation/admin/2013/34-70694.pdf" },
  defaults: {},
};

export const PALETTE: NodeKind[] = ["oltp", "events", "cdc", "extract", "kafka", "flink", "spark", "lake", "quality", "warehouse", "redis", "bi", "airflow"];

/** Which kinds each kind may send data to. Wires follow the data. */
export const CAN_SEND_TO: Record<NodeKind, NodeKind[]> = {
  oltp: ["cdc", "extract", "bi"],
  events: ["kafka"],
  cdc: ["kafka"],
  extract: ["lake", "warehouse", "quality"],
  kafka: ["flink", "spark", "lake"],
  flink: ["redis", "warehouse", "lake"],
  spark: ["warehouse", "lake", "quality"],
  lake: ["spark", "warehouse", "quality", "bi"],
  quality: ["warehouse", "lake"],
  airflow: [],
  warehouse: ["bi"],
  redis: ["bi"],
  bi: [],
};

const WIRE_HINT: Partial<Record<NodeKind, string>> = {
  oltp: "The app database is where data starts. Wire from it, not into it.",
  events: "App events are a source. Wire from them, not into them.",
  cdc: "CDC reads the app database's log. Wire the app database into it.",
  extract: "An extract queries the app database. Wire the app database into it.",
  kafka: "Only streams go onto the event log: wire CDC or app events into it.",
  flink: "A stream processor reads from the event log. Wire Kafka into it.",
  spark: "A batch job reads files from the lake, or a time range from the event log.",
  redis: "A serving store is filled by a stream processor.",
  bi: "A dashboard reads from the warehouse, a serving store, or tables in the lake.",
  quality: "A quality gate checks a batch before it is published: wire an extract, a batch job or the lake into it.",
  lake: "The lake receives data from an extract, the event log, or a processing job.",
  warehouse: "The warehouse is loaded from the lake, an extract, or a processing job.",
};

function reaches(g: Graph, from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of g.edges) if (e.from === id) stack.push(e.to);
  }
  return false;
}

/** Returns null when the wire is allowed, otherwise a short teaching message. */
export function wireRefusal(g: Graph, fromId: string, toId: string): string | null {
  if (fromId === toId) return "A component can't send data to itself.";
  const from = g.nodes.find((n) => n.id === fromId);
  const to = g.nodes.find((n) => n.id === toId);
  if (!from || !to) return "Unknown component.";
  if (from.kind === "airflow" || to.kind === "airflow") return "The orchestrator schedules the jobs. It is not part of the data flow, so it has no wires.";
  if (g.edges.some((e) => e.from === fromId && e.to === toId)) return "These two are already wired.";
  if (!CAN_SEND_TO[from.kind].includes(to.kind)) {
    if (CAN_SEND_TO[to.kind].includes(from.kind)) return `Wires follow the data: drag from ${KINDS[to.kind].label} to ${KINDS[from.kind].label}.`;
    return WIRE_HINT[to.kind] ?? `${KINDS[from.kind].label} can't send data to ${KINDS[to.kind].label}.`;
  }
  if (reaches(g, toId, fromId)) return "That wire would make a loop: this component would wait for its own output.";
  return null;
}

export function nodeTitle(n: SimNode, all: SimNode[]): string {
  const same = all.filter((m) => m.kind === n.kind);
  return same.length > 1 ? `${KINDS[n.kind].label} ${same.indexOf(n) + 1}` : KINDS[n.kind].label;
}

export function subtitleOf(n: SimNode): string {
  const c = n.config;
  switch (n.kind) {
    case "extract":
      return `${c.mode === "full" ? "full load" : "incremental"} · ${c.every ?? "daily"}`;
    case "kafka":
      return `${c.partitions ?? 1} partitions · ${c.retentionDays ?? 7} d kept${c.schemaRegistry ? " · registry" : ""}`;
    case "flink":
      return `${c.parallelism ?? 1} subtasks · ${c.idempotentSink ? "upsert sink" : "append sink"}`;
    case "spark":
      return `${c.executors ?? 1} executors · ${c.every ?? "daily"} · ${c.write ?? "append"}${c.spot ? " · spot" : ""}`;
    case "lake":
      return `${c.format ?? "json"} · ${c.partitioned ? "by date" : "one folder"}${c.tableFormat ? " · Iceberg" : ""}`;
    case "warehouse":
      return c.partitioned ? "partitioned by date" : "not partitioned";
    case "bi":
      return `needs data ≤ ${fmtAge(c.needSec ?? 108000)} old`;
    case "cdc":
      return "reads the write-ahead log";
    case "oltp":
      return "row store · source of truth";
    case "events":
      return "clicks, GPS pings";
    case "redis":
      return "latest state per key";
    case "quality": {
      const on = [c.checkUnique, c.checkVolume, c.checkSchema].filter(Boolean).length;
      return `${on} of 3 checks on`;
    }
    case "airflow":
      return "runs jobs in order · retries · alerts";
  }
}

export function fmtNum(v: number): string {
  if (v >= 1e9) return `${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k`;
  return v >= 10 || v === 0 ? String(Math.round(v)) : v.toFixed(1);
}

export function fmtAge(sec: number): string {
  if (sec < 1) return "under 1 s";
  if (sec < 90) return `${Math.round(sec)} s`;
  if (sec < 5400) return `${Math.round(sec / 60)} min`;
  if (sec < 129600) return `${Math.round(sec / 360) / 10} h`;
  return `${Math.round(sec / 8640) / 10} days`;
}

export function fmtGb(gb: number): string {
  if (gb >= 1e6) return `${(gb / 1e6).toFixed(1)} PB`;
  if (gb >= 1000) return `${(gb / 1000).toFixed(1)} TB`;
  if (gb >= 1) return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
  return `${Math.round(gb * 1000)} MB`;
}

export const fmtUsd = (v: number) => `$${v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(v >= 10 ? 0 : 2)}`;
