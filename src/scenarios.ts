import { DEFAULT_WORKLOAD, KINDS, type Cloud, type Graph, type Incident, type NodeConfig, type NodeKind, type Workload } from "./engine";
import { autoLayout } from "./state/layout";

/** Tiny builder so a scenario reads like the diagram it describes. */
export function build(spec: { nodes: [string, NodeKind, NodeConfig?][]; wires: string }): Graph {
  const nodes = spec.nodes.map(([id, kind, config]) => ({ id, kind, x: 0, y: 0, config: { ...KINDS[kind].defaults, ...config } }));
  const edges = spec.wires
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean)
    .map((w) => {
      const [from, to] = w.split(">").map((x) => x.trim());
      return { id: `${from}-${to}`, from, to };
    });
  return autoLayout({ nodes, edges });
}

export type ScenarioCategory = "quickbite" | "case-study";

export const CATEGORIES: { id: ScenarioCategory; title: string; blurb: string }[] = [
  { id: "quickbite", title: "QuickBite, a food delivery app", blurb: "One order, followed from the app database to the dashboard." },
  { id: "case-study", title: "Real companies", blurb: "Designs modelled on public engineering write-ups, with the source." },
];

export interface Scenario {
  id: string;
  category: ScenarioCategory;
  title: string;
  /** where the story comes from */
  source?: string;
  blurb: string;
  /** markdown: the longer story, with the link to the source */
  story?: string;
  tryThis: string[];
  graph: Graph;
  workload: Workload;
  cloud?: Cloud;
  incident?: Incident;
}

const W = DEFAULT_WORKLOAD;
/** live tracking adds rider GPS pings: far more events than orders */
const LIVE: Workload = { ...W, eventsPerSec: 6000 };
const SAFE_LAKE: NodeConfig = { format: "parquet", partitioned: true };

export const SCENARIOS: Scenario[] = [
  {
    id: "naive",
    category: "quickbite",
    title: "The first attempt (broken on purpose)",
    blurb: "A nightly pipeline built the obvious way. It runs, the scheduler shows green, and almost every choice in it is a classic mistake.",
    tryThis: [
      "Open the Guide tab and read the first problem. Apply its one-click fix and watch the numbers change.",
      "Click the Scheduled extract. Why does a full load hurt the app database?",
      "Click the Data lake and switch JSON to Parquet. How much less is stored per day?",
      "Under Incident, choose 'A task is retried'. What happens to the row count? Fix it on the Spark job.",
      "Get the Guide to say 'Healthy' for under $300 a month.",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract", { mode: "full" }], ["lake", "lake"], ["job", "spark"], ["wh", "warehouse"], ["dash", "bi"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash",
    }),
    workload: W,
  },
  {
    id: "nightly",
    category: "quickbite",
    title: "Nightly revenue pipeline",
    blurb: "Yesterday's orders, ready by morning: incremental extract, Parquet in the lake by date, an idempotent Spark job, a partitioned warehouse.",
    tryThis: [
      "Click each component and read 'Best for'. Say out loud why each was chosen.",
      "On the Workload tab, set 5% of changes to deletes. What breaks, and which component fixes it?",
      "Set the dashboard to need last hour's data. What is the cheapest change that meets it?",
      "Switch the cloud between Google Cloud, AWS and Azure. Which line of the bill moves most?",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", { write: "overwrite", spot: true }], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash",
    }),
    workload: W,
  },
  {
    id: "live",
    category: "quickbite",
    title: "Where is my order? (live tracking)",
    blurb: "The customer wants to see the rider now. Order changes and GPS pings flow through an event log and a stream processor into a serving store.",
    tryThis: [
      "Read the freshness in the top bar, then compare the monthly cost with the nightly pipeline.",
      "Run the incident 'Traffic goes 4x'. What falls behind first? Fix it without overspending.",
      "Run 'One key goes hot'. Why does adding partitions not help?",
      "Run 'A task is retried'. Then make the sink an upsert and run it again.",
      "Run 'CDC connector stalls'. What is at risk on the app database?",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["gps", "events"], ["cdc", "cdc"], ["log", "kafka"], ["flink", "flink", { parallelism: 4 }], ["redis", "redis"], ["app", "bi", { needSec: 5 }]],
      wires: "db>cdc, cdc>log, gps>log, log>flink, flink>redis, redis>app",
    }),
    workload: LIVE,
  },
  {
    id: "overkill",
    category: "quickbite",
    title: "Streaming for a daily report",
    blurb: "The team chose Kafka and Flink 'because it's modern'. The report is read once each morning.",
    tryThis: [
      "Read the Guide's warning. How much is paid each month for freshness nobody uses?",
      "Rebuild it as extract → lake → Spark → warehouse and compare the cost.",
      "When would this design be the right one? Change the dashboard's need until the warning goes away.",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["cdc", "cdc"], ["log", "kafka"], ["flink", "flink", { idempotentSink: true }], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"]],
      wires: "db>cdc, cdc>log, log>flink, flink>wh, wh>dash",
    }),
    workload: W,
  },
  {
    id: "hybrid",
    category: "quickbite",
    title: "Both speeds from one log",
    blurb: "The real platform: one event log feeds a live path for the app and a cheap nightly path for analysts. Streaming only where it earns its cost.",
    tryThis: [
      "Find the two dashboards and compare their freshness.",
      "Which components run all day, and which only for minutes? Check each one's cost.",
      "Delete the live path. How much of the bill was it?",
    ],
    graph: build({
      nodes: [
        ["db", "oltp"], ["gps", "events"], ["cdc", "cdc"], ["log", "kafka", { partitions: 12 }],
        ["flink", "flink", { parallelism: 4, idempotentSink: true }], ["redis", "redis"], ["app", "bi", { needSec: 5 }],
        ["lake", "lake", SAFE_LAKE], ["job", "spark", { write: "overwrite", spot: true }], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"],
      ],
      wires: "db>cdc, cdc>log, gps>log, log>flink, flink>redis, redis>app, log>lake, lake>job, job>wh, wh>dash",
    }),
    workload: LIVE,
  },
  {
    id: "cs-shopify-cdc",
    category: "case-study",
    title: "Polling misses deletes",
    source: "Shopify Engineering, 2021",
    blurb: "An extractor that polls updated_at cannot see a row that was deleted. Shopify moved to reading the database log.",
    story:
      "Shopify's older extractor queried `updated_at` on read replicas, at most once an hour. It missed hard deletes, states between two polls, and updates that skipped the timestamp. They moved to Debezium reading the MySQL binlog, one connector per shard, into Kafka: about 150 connectors, with a p99 under 10 seconds and around 65,000 records a second on average during their 2020 peak weekend.\n\nThe new pain moved elsewhere: initial snapshots that take hours, and schema changes coupled to the app's internal model.\n\nSource: [Capturing Every Change From Shopify's Sharded Monolith](https://shopify.engineering/capturing-every-change-shopify-sharded-monolith). This canvas is a simplified model of that change, not Shopify's real system.",
    tryThis: [
      "Read the Guide: how many deleted rows stay in the warehouse each day?",
      "Replace the extract with CDC → event log → lake. Does the problem go away?",
      "What did the fix cost per month, and what new incident can now happen?",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract", { every: "hourly" }], ["lake", "lake", SAFE_LAKE], ["job", "spark", { every: "hourly", write: "overwrite" }], ["wh", "warehouse", { partitioned: true }], ["dash", "bi", { needSec: 5400 }]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash",
    }),
    workload: { ...W, rowsPerDay: 50_000_000, deletesPct: 3 },
  },
  {
    id: "cs-shopify-query",
    category: "case-study",
    title: "The million-dollar query",
    source: "Shopify Engineering, 2022",
    blurb: "A service was about to query an unclustered table 60 times a minute. The projected bill was caught before launch.",
    story:
      "Before launch, a Shopify team checked the bytes billed by the query its service would run on BigQuery. The table was not clustered, so each call scanned about 75 GB. At 60 requests a minute that projected to $949,218.75 a month. Clustering the table on the two columns in the WHERE clause cut the bytes scanned by about 150 times, to an estimated $1,370.67 a month. It was a projected cost caught in review, not money spent.\n\nSource: [Reducing BigQuery Costs: How We Fixed A $1 Million Query](https://shopify.engineering/reducing-bigquery-costs). The table size here is a model, so the dollar figures will not match theirs.",
    tryThis: [
      "Read the warehouse's monthly cost. Then click it and partition by date.",
      "On the Workload tab, halve the queries per day. Is layout or query count the bigger lever?",
      "Switch clouds. Why does the bill change when the design does not?",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", { write: "overwrite", spot: true }], ["wh", "warehouse"], ["svc", "bi"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>svc",
    }),
    workload: { ...W, rowsPerDay: 20_000_000, queriesPerDay: 86_400 },
  },
];

export const scenarioById = (id: string | null) => SCENARIOS.find((s) => s.id === id);
