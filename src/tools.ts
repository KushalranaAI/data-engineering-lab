import type { NodeKind } from "./engine";

/** A real tool, described the way you would defend it in a design review. */
export interface Tool {
  name: string;
  what: string;
  bestFor: string;
  avoidWhen: string;
  /** the closest alternative and what choosing it trades */
  versus: string;
  /** the canvas component that stands for it, if any */
  kind?: NodeKind;
}

export interface ToolGroup {
  title: string;
  /** the question this layer answers */
  question: string;
  tools: Tool[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    title: "Operational databases (OLTP)",
    question: "Where is the data born, and how does the app read and write it?",
    tools: [
      { name: "PostgreSQL", kind: "oltp", what: "Relational row store with ACID transactions, joins and constraints.", bestFor: "Core business data: orders, payments, anything that must never be half-written.", avoidWhen: "You need totals over millions of rows, or writes beyond what one primary can take.", versus: "MySQL fills the same role; its indexes point at the primary key, which changes the cost of updates versus lookups." },
      { name: "MySQL", kind: "oltp", what: "Relational row store, the other default for transactional apps.", bestFor: "The same jobs as Postgres, often with simpler replication and sharding layers on top.", avoidWhen: "Analytics on the live database, for the same reason as any row store.", versus: "Postgres has richer types and SQL features; the choice usually follows what the team already runs." },
      { name: "Cassandra / ScyllaDB", what: "Wide-column store: enormous write rates, read by partition key, no single primary.", bestFor: "Messaging, time series and IoT: huge append-heavy writes read back by a known key.", avoidWhen: "You need joins, ad-hoc queries or multi-row transactions, or you cannot choose a partition key that spreads load evenly.", versus: "Postgres gives transactions and joins but one write primary. A key that follows a skewed entity (one giant channel) makes hot partitions that more nodes do not fix." },
      { name: "MongoDB", what: "Document store: JSON-like records whose fields can differ.", bestFor: "Profiles and content where each record is one self-contained document with varying fields.", avoidWhen: "The data is relational and you would join across documents on every request.", versus: "Postgres with a JSON column covers much of this while keeping joins and transactions." },
      { name: "Redis", kind: "redis", what: "In-memory key-value store answering in under a millisecond.", bestFor: "Sessions, carts, counters, and the latest state a live screen reads by key.", avoidWhen: "The data must outlive memory, or you need to query by anything other than the key.", versus: "DynamoDB or Bigtable are durable and far larger than memory, at a few milliseconds instead of under one." },
    ],
  },
  {
    title: "Ingestion",
    question: "How does data leave the source without hurting it?",
    tools: [
      { name: "Debezium", kind: "cdc", what: "Open-source change data capture: reads a database's log and publishes every insert, update and delete to Kafka.", bestFor: "Large busy tables, deletes that must be seen, freshness in seconds.", avoidWhen: "The table is small or a daily copy is enough.", versus: "A scheduled incremental query is far simpler but cannot see deletes or states between two runs." },
      { name: "Fivetran", what: "Managed connectors for hundreds of SaaS sources and databases.", bestFor: "Getting Salesforce, Stripe or ad data into a warehouse with nobody to maintain connectors.", avoidWhen: "Volumes are large and update-heavy: billing per row synced grows fast.", versus: "Airbyte is open source and cheaper to run at volume, but you operate and upgrade it." },
      { name: "Airbyte", what: "Open-source connectors you host yourself, or use as a cloud service.", bestFor: "The same sources as Fivetran when cost or control matters.", avoidWhen: "Nobody on the team can own running it.", versus: "Fivetran removes the operations for a higher, usage-based bill." },
      { name: "Scheduled extract", kind: "extract", what: "A query on a timer: full table, or rows changed since last time.", bestFor: "Small reference tables and next-morning reporting.", avoidWhen: "Rows are deleted in the source, or minutes matter.", versus: "CDC sees everything and adds no query load, at the price of a connector and a log to run." },
    ],
  },
  {
    title: "Event logs and queues",
    question: "How do events get from producers to everyone who needs them?",
    tools: [
      { name: "Apache Kafka", kind: "kafka", what: "Durable, partitioned, append-only log. Many consumer groups read the same events at their own pace and can replay.", bestFor: "Several consumers of one stream, a buffer between stages, replay after a bug fix.", avoidWhen: "One consumer, or data that arrives once a day.", versus: "Pub/Sub and Kinesis remove the brokers and partitions to manage, with less control and vendor-specific APIs." },
      { name: "Google Pub/Sub", what: "Serverless publish-subscribe with no partitions or brokers to size.", bestFor: "Event pipelines on Google Cloud where nobody should operate a cluster.", avoidWhen: "You need Kafka's exact semantics, ecosystem or long replay by offset.", versus: "Managed Service for Apache Kafka on Google Cloud is real Kafka, run for you." },
      { name: "Amazon Kinesis / Azure Event Hubs", what: "The managed event streams of AWS and Azure. Event Hubs also speaks the Kafka protocol.", bestFor: "Staying inside one cloud's services and billing.", avoidWhen: "You want to move between clouds or use Kafka-native tooling everywhere.", versus: "MSK on AWS is managed Kafka itself." },
      { name: "RabbitMQ / SQS", what: "Message queues: each message goes to one worker and is removed once handled.", bestFor: "Handing out tasks: resize this image, send this email.", avoidWhen: "More than one system needs the same events, or you need to replay.", versus: "A log keeps events and lets every group read them; a queue forgets them once read." },
    ],
  },
  {
    title: "Processing",
    question: "Where do cleaning, joining and totalling run?",
    tools: [
      { name: "Apache Spark", kind: "spark", what: "Batch engine that spreads one job across many machines and keeps data in memory between steps.", bestFor: "Daily and hourly loads over big files, backfills, logic SQL cannot express.", avoidWhen: "Every step is SQL on data already in the warehouse.", versus: "dbt in the warehouse needs no cluster; Flink gives seconds of freshness with an always-on cluster." },
      { name: "Apache Flink", kind: "flink", what: "Stream processor: handles each event as it arrives and keeps per-key state and event-time windows.", bestFor: "Fraud checks, live tracking, alerts: answers within seconds.", avoidWhen: "The answer is read once a day. It runs around the clock and cannot use spot machines.", versus: "Spark Structured Streaming runs micro-batches on the Spark you already have: seconds to minutes, not milliseconds." },
      { name: "Hadoop MapReduce", what: "The original distributed batch engine: map, shuffle, reduce, writing to disk between every step.", bestFor: "Understanding how every later engine works. Legacy clusters still run it.", avoidWhen: "Starting anything new: Spark does the same work many times faster.", versus: "Spark keeps intermediate data in memory; that single change is most of the speed-up." },
      { name: "Apache Hive", what: "SQL on Hadoop that compiled queries to MapReduce. Its metastore (the catalogue of tables) outlived it.", bestFor: "Legacy Hadoop estates; the metastore is still used by Spark and Trino.", avoidWhen: "You want interactive speed.", versus: "Trino and Spark SQL read the same tables far faster." },
      { name: "Trino / Presto", what: "Interactive SQL engine that queries files in the lake directly.", bestFor: "Ad-hoc questions across the lake without loading data into a warehouse.", avoidWhen: "Long, heavy transformation jobs: it is built for queries, not ETL.", versus: "Athena is Trino as a pay-per-scan service; a warehouse is faster on data it manages itself." },
      { name: "dbt", what: "SQL models, one per file, built in dependency order inside the warehouse, with tests and documentation.", bestFor: "The T of ELT: staging tables, the star schema, daily metrics.", avoidWhen: "The logic needs Python, parsing or calls to other services.", versus: "Spark handles what SQL cannot, for the price of a cluster and engineers to write it." },
      { name: "Google Dataflow (Apache Beam)", what: "One programming model for batch and streaming, run as a managed service.", bestFor: "Streaming on Google Cloud with no cluster to operate.", avoidWhen: "The team already runs and knows Flink or Spark.", versus: "Flink gives more control over state and tuning; Dataflow gives fewer things to run." },
    ],
  },
  {
    title: "Files and table formats",
    question: "In what shape is the data stored and moved?",
    tools: [
      { name: "Parquet", what: "Columnar, compressed file format with min/max statistics per block.", bestFor: "Data at rest for analytics: engines read only the columns and blocks a query needs.", avoidWhen: "Single events in motion, or files a person must open and read.", versus: "ORC is its equivalent in the Hive world; CSV and JSON are several times larger and read whole." },
      { name: "Avro", what: "Compact row format whose schema lives in a registry and can evolve.", bestFor: "Events on Kafka: one record at a time, with producers and consumers on different schema versions.", avoidWhen: "Analytical storage: it cannot skip columns.", versus: "JSON needs no schema but repeats every field name in every record." },
      { name: "Apache Iceberg", kind: "lake", what: "Open table format over lake files: transactions, schema evolution, time travel, row-level deletes.", bestFor: "A lakehouse several engines share (Spark, Trino, Flink, warehouses).", avoidWhen: "A small team that would rather pay a warehouse than run table maintenance.", versus: "Delta Lake is strongest with Spark and Databricks; Hudi with frequent upserts and CDC." },
      { name: "Delta Lake", what: "Table format from Databricks: a transaction log beside Parquet files.", bestFor: "Spark-centred platforms, especially on Databricks.", avoidWhen: "Many non-Spark engines must write to the same tables.", versus: "Iceberg was designed engine-neutral from the start." },
      { name: "Apache Hudi", what: "Table format built at Uber for upserts and incremental pulls on a lake.", bestFor: "Update-heavy CDC streams landing in the lake within minutes.", avoidWhen: "Mostly append-only data, where its machinery is unneeded.", versus: "Copy-on-write favours reads; merge-on-read favours writes. Iceberg and Delta now cover similar ground." },
    ],
  },
  {
    title: "Warehouses and lakehouses",
    question: "Where do analysts and dashboards ask their questions?",
    tools: [
      { name: "BigQuery", kind: "warehouse", what: "Serverless warehouse on Google Cloud: no cluster, billed per data scanned or by reserved capacity.", bestFor: "Analytical SQL with unpredictable load and nobody to manage infrastructure.", avoidWhen: "Queries scan unpartitioned tables at high frequency: the bill follows bytes scanned.", versus: "Snowflake bills compute time on warehouses you size, which is more predictable for steady load." },
      { name: "Snowflake", what: "Warehouse on any cloud: one copy of the data, separate compute clusters per team.", bestFor: "Many teams querying at once without slowing each other down.", avoidWhen: "Compute is left running: you pay for time, whether or not queries are useful.", versus: "BigQuery has nothing to size; Snowflake gives control over exactly how much compute each workload gets." },
      { name: "Amazon Redshift", what: "AWS's warehouse, as provisioned clusters or serverless.", bestFor: "Platforms already deep in AWS.", avoidWhen: "You want zero sizing decisions.", versus: "Athena queries S3 in place and bills per scan, with no cluster at all." },
      { name: "Azure Synapse", what: "Azure's analytics service: dedicated and serverless SQL pools plus Spark. Microsoft is folding it into Fabric.", bestFor: "Organisations built on Power BI and Microsoft tooling.", avoidWhen: "A multi-cloud platform.", versus: "Databricks is often the centre of Azure data platforms instead." },
      { name: "Databricks", what: "Lakehouse platform: Spark and Delta Lake, with SQL analytics and machine learning on the same data.", bestFor: "Teams that need analytics and ML on one copy of the data.", avoidWhen: "The work is purely SQL dashboards, where a warehouse is simpler.", versus: "A warehouse is easier to run; a lakehouse stores once, cheaply, and asks more of the team." },
    ],
  },
  {
    title: "Orchestration, quality and discovery",
    question: "What runs it all, checks it and helps people find it?",
    tools: [
      { name: "Apache Airflow", kind: "airflow", what: "Pipelines as graphs of tasks written in Python, with schedules, retries and alerts.", bestFor: "Most teams: the biggest ecosystem and the name in most job adverts.", avoidWhen: "One job on a timer.", versus: "Dagster models the tables you want instead of the tasks; Prefect needs the least setup." },
      { name: "dbt tests / Great Expectations / Soda", kind: "quality", what: "Checks that run after each load: unique keys, no missing values, allowed values, row counts.", bestFor: "Stopping a bad load before a dashboard shows it.", avoidWhen: "Exploratory data nobody acts on yet.", versus: "Observability tools learn what normal looks like and alert on anomalies, without blocking the load." },
      { name: "Schema registry", kind: "kafka", what: "A service that stores event schemas and refuses incompatible changes.", bestFor: "Any topic with more than one team writing or reading.", avoidWhen: "A single team owns both ends and deploys them together.", versus: "Without one, a renamed field is discovered by the consumer that breaks." },
      { name: "DataHub / Dataplex / Atlan", what: "Data catalogues: search, descriptions, owners and lineage for every table.", bestFor: "Past about fifty tables, when nobody knows what depends on what, and for finding every copy of a person's data.", avoidWhen: "A handful of tables everyone already knows.", versus: "dbt's generated docs cover lineage for the tables dbt builds, and nothing else." },
    ],
  },
];
