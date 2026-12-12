import { DEFAULT_WORKLOAD, KINDS, type Cloud, type Goal, type Graph, type Incident, type NodeConfig, type NodeKind, type Workload } from "./engine";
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

export type ScenarioCategory = "quickbite" | "challenge" | "case-study";

export const CATEGORIES: { id: ScenarioCategory; title: string; blurb: string }[] = [
  { id: "quickbite", title: "QuickBite, a food delivery app", blurb: "One order, followed from the app database to the dashboard." },
  { id: "challenge", title: "Challenges", blurb: "A requirement and a budget. Build the pipeline that meets every target." },
  { id: "case-study", title: "Real companies and incidents", blurb: "Designs modelled on public engineering write-ups and postmortems, with the source." },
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
  /** challenges: targets checked live by the simulator */
  goals?: Goal[];
  /** challenges: one design that meets every goal (there are others) */
  solution?: Graph;
}

const W = DEFAULT_WORKLOAD;
/** live tracking adds rider GPS pings: far more events than orders */
const LIVE: Workload = { ...W, eventsPerSec: 6000 };
const SAFE_LAKE: NodeConfig = { format: "parquet", partitioned: true };
const SAFE_JOB: NodeConfig = { write: "overwrite", spot: true };
const DAY = 108000; // yesterday's data, each morning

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
      "Get the Guide to say 'Healthy' for under $400 a month.",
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
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", SAFE_JOB], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"]],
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
      "Run 'A column is renamed'. What would have refused that change before any consumer saw it?",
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
        ["db", "oltp"], ["gps", "events"], ["cdc", "cdc"], ["log", "kafka", { partitions: 12, schemaRegistry: true }],
        ["flink", "flink", { parallelism: 4, idempotentSink: true }], ["redis", "redis"], ["app", "bi", { needSec: 5 }],
        ["lake", "lake", { ...SAFE_LAKE, tableFormat: true }], ["job", "spark", SAFE_JOB], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"],
      ],
      wires: "db>cdc, cdc>log, gps>log, log>flink, flink>redis, redis>app, log>lake, lake>job, job>wh, wh>dash",
    }),
    workload: LIVE,
  },
  {
    id: "ch-morning",
    category: "challenge",
    title: "The morning revenue report",
    blurb: "Finance wants yesterday's revenue on a dashboard every morning. The numbers must be right even on a bad night, and the whole thing may cost $400 a month.",
    tryThis: [],
    goals: [{ type: "fresh", maxSec: DAY }, { type: "healthy" }, { type: "survives", incident: "retry" }, { type: "survives", incident: "partialLoad" }, { type: "survives", incident: "schemaChange" }, { type: "cost", maxUsd: 400 }],
    graph: build({ nodes: [["db", "oltp"], ["dash", "bi"]], wires: "" }),
    solution: build({
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", SAFE_JOB], ["q", "quality"], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"]],
      wires: "db>ex, ex>lake, lake>job, job>q, q>wh, wh>dash",
    }),
    workload: W,
  },
  {
    id: "ch-live",
    category: "challenge",
    title: "A rider map that survives festival night",
    blurb: "Customers watch their rider move, at most 5 seconds behind. It has to hold at four times the usual peak, restart cleanly, and stay under $2,500 a month.",
    tryThis: [],
    goals: [{ type: "fresh", maxSec: 5 }, { type: "healthy" }, { type: "survives", incident: "peak" }, { type: "survives", incident: "retry" }, { type: "survives", incident: "schemaChange" }, { type: "cost", maxUsd: 2500 }],
    graph: build({ nodes: [["db", "oltp"], ["gps", "events"], ["app", "bi", { needSec: 5 }]], wires: "" }),
    solution: build({
      nodes: [["db", "oltp"], ["gps", "events"], ["cdc", "cdc"], ["log", "kafka", { partitions: 12, schemaRegistry: true }], ["flink", "flink", { parallelism: 11, idempotentSink: true }], ["redis", "redis"], ["app", "bi", { needSec: 5 }]],
      wires: "db>cdc, cdc>log, gps>log, log>flink, flink>redis, redis>app",
    }),
    workload: { ...W, eventsPerSec: 4000 },
  },
  {
    id: "ch-forget",
    category: "challenge",
    title: "Deleted means deleted",
    blurb: "3% of changes are deletes, and customers can ask to be forgotten. Analysts need last hour's data, nothing deleted may linger, and the budget is $800 a month.",
    tryThis: [],
    goals: [{ type: "fresh", maxSec: 5400 }, { type: "healthy" }, { type: "survives", incident: "deleteRequest" }, { type: "survives", incident: "schemaChange" }, { type: "cost", maxUsd: 800 }],
    graph: build({ nodes: [["db", "oltp"], ["dash", "bi", { needSec: 5400 }]], wires: "" }),
    solution: build({
      nodes: [["db", "oltp"], ["cdc", "cdc"], ["log", "kafka", { schemaRegistry: true }], ["lake", "lake", { ...SAFE_LAKE, tableFormat: true }], ["dash", "bi", { needSec: 5400 }]],
      wires: "db>cdc, cdc>log, log>lake, lake>dash",
    }),
    workload: { ...W, rowsPerDay: 50_000_000, deletesPct: 3 },
  },
  {
    id: "ch-bill",
    category: "challenge",
    title: "Cut the bill, keep the numbers",
    blurb: "This pipeline works and nobody has looked at its cost. Volume is ten times last year's. Bring it under $1,500 a month without breaking anything.",
    tryThis: [],
    goals: [{ type: "fresh", maxSec: DAY }, { type: "healthy" }, { type: "survives", incident: "retry" }, { type: "cost", maxUsd: 1500 }],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", { format: "json", partitioned: true }], ["job", "spark", { executors: 60, write: "overwrite" }], ["wh", "warehouse"], ["dash", "bi"], ["af", "airflow"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash",
    }),
    solution: build({ nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", SAFE_JOB], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"]], wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash" }),
    workload: { ...W, rowsPerDay: 100_000_000, queriesPerDay: 300 },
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
      nodes: [["db", "oltp"], ["ex", "extract", { every: "hourly" }], ["lake", "lake", SAFE_LAKE], ["job", "spark", { every: "hourly", write: "overwrite" }], ["wh", "warehouse", { partitioned: true }], ["dash", "bi", { needSec: 5400 }], ["af", "airflow"]],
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
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", SAFE_JOB], ["wh", "warehouse"], ["svc", "bi"], ["af", "airflow"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>svc",
    }),
    workload: { ...W, rowsPerDay: 20_000_000, queriesPerDay: 86_400 },
  },
  {
    id: "cs-robinhood",
    category: "case-study",
    title: "A stalled connector fills the source disk",
    source: "Robinhood, 2022",
    blurb: "Log-based CDC gave Robinhood a data lake minutes fresh instead of a day. It also tied the app database's disk to the health of a consumer.",
    story:
      "Robinhood replaced daily snapshots of Postgres with Debezium, Kafka and Hudi tables on S3, taking freshness from one day to around 5 to 15 minutes. The catch they describe: a Postgres replication slot keeps write-ahead log until Debezium has consumed it, so a lagging or stalled connector makes log pile up on the primary. They alert on lag and give their most important tables a separate slot.\n\nSource: [Fresher Data Lake on AWS S3](https://robinhood.com/us/en/newsroom/fresher-data-lake-on-aws-s3/). This canvas is a simplified model, not Robinhood's system.",
    tryThis: [
      "The incident is already applied. Read the Guide: what is growing, and where?",
      "Set the incident back to a normal day. How fresh is the data, and what does that freshness cost?",
      "Would a scheduled extract have this failure? What would it lose instead?",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["cdc", "cdc"], ["log", "kafka", { schemaRegistry: true }], ["lake", "lake", { ...SAFE_LAKE, tableFormat: true }], ["dash", "bi", { needSec: 900 }]],
      wires: "db>cdc, cdc>log, log>lake, lake>dash",
    }),
    workload: { ...W, rowsPerDay: 80_000_000 },
    cloud: "aws",
    incident: "cdcStall",
  },
  {
    id: "cs-phe",
    category: "case-study",
    title: "15,841 cases missing from the daily count",
    source: "Public Health England, 2020",
    blurb: "An automated transfer silently left out positive test results for a week. Every job reported success.",
    story:
      "Between 25 September and 2 October 2020, 15,841 positive COVID-19 cases were left out of England's daily figures and reached contact tracing late. Public Health England's statement says some files containing positive results exceeded the maximum file size in the automated transfer from labs to the reporting dashboards.\n\nThe official statement does not name a file format; the widely repeated Excel explanation comes from press reports.\n\nSource: [PHE statement on delayed reporting of COVID-19 cases](https://www.gov.uk/government/news/phe-statement-on-delayed-reporting-of-covid-19-cases). The canvas models the shape of the failure: a load that delivers part of the data without an error.",
    tryThis: [
      "The incident is already applied. What does the dashboard show, and did any job fail?",
      "Add a Quality gate between the batch job and the warehouse. What happens to today's run?",
      "Turn off the gate's volume check. Which of the three checks was doing the work?",
      "The gate makes the dashboard a day old. Is that better or worse than what happened? Why?",
    ],
    graph: build({ nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark", SAFE_JOB], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"]], wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash" }),
    workload: { ...W, rowsPerDay: 2_000_000 },
    incident: "partialLoad",
  },
  {
    id: "cs-cloudflare",
    category: "case-study",
    title: "A file that doubled in size",
    source: "Cloudflare, 2025",
    blurb: "A query began returning duplicate rows, the file built from it doubled, and the system that loaded it fell over. Nothing checked the output before publishing it.",
    story:
      "On 18 November 2025 a permissions change on a ClickHouse cluster made a metadata query return duplicate rows, because the query did not filter by database name. The Bot Management feature file generated from it doubled in size, went past a limit of 200 features (about 60 were in use), and the proxy that loaded it failed. The file was rebuilt every five minutes from a cluster being updated in stages, so good and bad files alternated, and the team first suspected an attack.\n\nSource: [Cloudflare outage on November 18, 2025](https://blog.cloudflare.com/18-november-2025-outage/). In this model the duplicates come from a retried append instead of a query, but the lesson is the same: treat data you generate yourself as untrusted until it has been checked.",
    tryThis: [
      "The incident is already applied. How many rows were written twice?",
      "Fix it at the source: change how the batch job writes.",
      "Undo that, and instead add a Quality gate before the warehouse. Which fix would you ship, and why not both?",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", SAFE_LAKE], ["job", "spark"], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash",
    }),
    workload: W,
    incident: "retry",
  },
  {
    id: "cs-deutsche-wohnen",
    category: "case-study",
    title: "An archive that could not delete",
    source: "Berlin data protection authority, 2019",
    blurb: "A company kept tenants' personal data in an archive system with no way to remove what was no longer needed. The regulator treated the design itself as the violation.",
    story:
      "In October 2019 Berlin's data protection commissioner issued a fine of around 14.5 million euros against Deutsche Wohnen. Inspections had found an archive system for tenants' personal data \"that did not provide the possibility of removing data that was no longer required\": years-old salary statements, bank statements and health-insurance data. The fine cited privacy by design (GDPR Article 25) and the basic processing principles (Article 5).\n\nThe authority's release says the decision was not yet final, and later court proceedings changed the outcome, so do not quote the amount as what was paid.\n\nSource: [Berlin Commissioner's press release, 5 November 2019](https://www.datenschutz-berlin.de/fileadmin/user_upload/pdf/pressemitteilungen/2019/20191105-PR-Translation-Fine_DW.pdf).",
    tryThis: [
      "The incident is already applied: one customer asks to be deleted. What does the lake have to do?",
      "Click the Data lake and turn on the table format. What changed, and what new duty comes with it?",
      "The lake keeps three years of raw data. Who needs year three? Shorten the retention and read the cost.",
    ],
    graph: build({
      nodes: [["db", "oltp"], ["ex", "extract"], ["lake", "lake", { ...SAFE_LAKE, retentionDays: 1095 }], ["job", "spark", SAFE_JOB], ["wh", "warehouse", { partitioned: true }], ["dash", "bi"], ["af", "airflow"]],
      wires: "db>ex, ex>lake, lake>job, job>wh, wh>dash",
    }),
    workload: W,
    incident: "deleteRequest",
  },
];

export const scenarioById = (id: string | null) => SCENARIOS.find((s) => s.id === id);
