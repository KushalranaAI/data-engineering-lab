---
chapter: 9
title: The modern data stack
question: Which real product does each job on the order's journey, why was it chosen, and what is the alternative?
oneLine: The modern data stack is one specialist tool per layer (ingest, store, transform, orchestrate, serve, plus a catalog), joined by SQL, APIs and open formats, and for every layer you should name the tool, the reason and the alternative.
minutes: 13
---

Chapters 1 to 8 followed order 9137 through ideas: where it is stored, in what format, how it is queried, moved, modeled and processed, and at what speed. Job adverts do not list ideas. They list tools: "Snowflake, dbt, Airflow". This chapter puts a product name on every step of the order's journey, and says why that product and what you would use instead.

## In everyday life

An old kitchen bought one giant machine that cooked, washed and printed the bill. When one part broke, the whole machine was replaced. A modern kitchen buys the best oven, the best dishwasher and the best billing system separately, and they all use standard plugs. You can swap one without touching the others.

## 9.1 From one vendor to best-of-breed (Foundation)

| | Before: one vendor | Now: the modern stack |
|---|---|---|
| Who sells it | One supplier (Oracle, Teradata, IBM) sells database, ETL, reporting and admin together | A separate service per layer |
| Paying | Multi-year licences, your own hardware | Pay for what you use, in the cloud |
| Growing | Buy a bigger machine | Add more machines |
| Formats | Proprietary | Open (Parquet, Avro) |
| Changing one part | Replace everything | Replace that layer only |

The cloud made this possible by separating storage from compute. Once the two were independent, each layer could become its own service, with SQL as the common language. Replacing your ingestion tool no longer means replacing your warehouse. An advert asking for "Snowflake, dbt and Airflow" is naming three layers.

## 9.2 The layers at a glance (Foundation)

| Layer | Its job | QuickBite's tool | Open its card |
|---|---|---|---|
| Ingestion | Move data in | Debezium (database changes), Fivetran (SaaS apps) | [CDC](#/sandbox?preset=hybrid&select=cdc) |
| Event log | Carry changes as messages | Kafka | [Event log](#/sandbox?preset=hybrid&select=log) |
| Raw storage | Keep every file cheaply | S3, or GCS on Google Cloud | [Data lake](#/sandbox?preset=hybrid&select=lake) |
| Modeled storage | Answer SQL on clean tables | Snowflake | [Warehouse](#/sandbox?preset=hybrid&select=wh) |
| Transformation | Clean and reshape | dbt for SQL, Spark for the rest | [Batch job](#/sandbox?preset=hybrid&select=job) |
| Orchestration | Run it all in order | Airflow | [Orchestrator](#/sandbox?preset=hybrid&select=af) |
| Analytics / BI | Show it to people | Looker | [Dashboard](#/sandbox?preset=hybrid&select=dash) |
| Catalog | Help people find and trust tables | DataHub | [Tool library](#/tools) |

Each card says what the component is best for and which cloud products play that part. Open each one and say out loud why it is there. The [tool library](#/tools) lists the same tools by layer.

## 9.3 Ingestion tools (Core)

| Tool | Type | Use when |
|---|---|---|
| Fivetran | Managed connectors: no code, handles schema changes | SaaS sources such as Salesforce, Stripe or Shopify, with budget |
| Airbyte | Open-source connectors, self-hosted or cloud | The same sources, when cost or open source matters |
| Debezium | Open-source CDC: reads database logs into Kafka | Postgres, MySQL or MongoDB changes in near real time |
| AWS DMS | Managed CDC and migration | Inside AWS (Datastream on Google Cloud) |
| Custom Python | Your own script | Niche sources with no connector |

Fivetran against Airbyte is the comparison you will meet most. Fivetran is fully managed, with nothing to run, but its usage-based billing grows expensive at scale. Airbyte is free software, and operating it is the price. Neither is "better": "Fivetran for speed and reliability when the budget allows; Airbyte when cost or open-source flexibility matters."

## 9.4 Storage: warehouses and lakehouses (Core)

Storage has two tiers, as in chapter 1: object storage for the lake (S3, ADLS Gen2, GCS), and a warehouse or lakehouse for modeled data.

| Product | Cloud | Pricing | What makes it different |
|---|---|---|---|
| Snowflake | Any | Compute credits | Compute and storage scale separately; isolated compute per team |
| BigQuery | Google Cloud | Per data scanned, or reserved capacity | Serverless: nothing to manage |
| Redshift | AWS | Clusters or serverless | Deep AWS integration |
| Azure Synapse | Azure | Dedicated or serverless | Microsoft ecosystem |
| Databricks | Any | Compute | Lakehouse: Spark plus Delta Lake, analytics and ML together |

```flow
title: Two ways to give teams compute
Snowflake | One shared copy of the data -> A virtual warehouse per team -> No team slows another
BigQuery | One shared copy of the data -> You send SQL, Google picks the machines -> Pay by data scanned
```

Snowflake lets each team run its own compute cluster, called a virtual warehouse, so loading, dashboards and data science do not compete. BigQuery hides compute entirely: simplest to operate, with less control.

Choosing: SQL analytics and dashboards, Snowflake or BigQuery. Analytics and ML on the same data, Databricks. An existing AWS investment, Redshift. A Microsoft shop, Synapse. Know one warehouse's architecture well enough to explain it.

## 9.5 Transformation with dbt (Core)

dbt (data build tool) is the standard way to do the T of ELT inside the warehouse. You write plain `SELECT` statements, one per file. Each file is a **model**. dbt turns models into tables or views and works out the run order from `ref()`.

```sql
-- models/daily_revenue.sql
SELECT f.order_date, m.category,
       SUM(f.item_amount) AS total_revenue
FROM {{ ref('fct_order_items') }} f
JOIN {{ ref('dim_menu_item') }} m ON f.menu_item_key = m.menu_item_key
GROUP BY f.order_date, m.category
```

```flow
title: dbt runs models in the order that ref() implies
Raw sources: as loaded -> Staging: clean, rename, dedup -> Marts: facts and dimensions -> Reports: daily_revenue
```

Because `daily_revenue` refers to `fct_order_items` and `dim_menu_item`, dbt builds those first. The same graph doubles as lineage, and the tests attached to models are the subject of chapter 10.

Underneath, a model is ordinary SQL. Run a small version of that report on the practice tables:

```sql run
SELECT o.order_date, p.category,
       SUM(oi.quantity * oi.unit_price) AS total_revenue
FROM order_items oi
JOIN orders o   ON o.order_id = oi.order_id
JOIN products p ON p.product_id = oi.product_id
GROUP BY o.order_date, p.category
ORDER BY o.order_date DESC, total_revenue DESC
LIMIT 20;
```

Why dbt won: analysts who know SQL can do work that once needed Spark engineers, the data never leaves the warehouse, and models live in Git with tests and generated documentation. ML features in Python, complex file parsing and API calls still belong in Spark or Python. Most platforms use both.

## 9.6 Orchestration, BI and the catalog (Core)

| Orchestrator | Defining feature | Best for |
|---|---|---|
| Airflow | DAGs in Python, the biggest ecosystem; managed as Cloud Composer, MWAA or Astronomer | Complex pipelines, large teams |
| Dagster | Asset-oriented: declare the tables you need; good local testing | New platforms |
| Prefect | Python functions with decorators | Simple pipelines, small teams |

Airflow's weak spot is running it yourself (scheduler, web server, workers, metadata database), which is why managed versions exist. [Open the orchestrator card](#/sandbox?preset=nightly&select=af) to see what it adds to the nightly pipeline.

| BI tool | Strength |
|---|---|
| Looker (Google) | A semantic layer, LookML, that keeps one definition of "revenue" |
| Tableau (Salesforce) | Drag-and-drop exploration |
| Metabase (open source) | Quick to set up |
| Power BI (Microsoft) | Azure and Excel integration |

A data engineer does not build the dashboards; analysts do. Your job is that the tables behind them are correct, fresh, fast and documented.

A **data catalog** answers a newcomer's questions: what tables exist, what does this column mean, who owns it, what produces it? Tools: DataHub and OpenMetadata (open source), Atlan and Alation (commercial). Past a few dozen tables, discovery becomes a real problem: someone renames a column and breaks three dashboards nobody knew existed.

## 9.7 QuickBite's stack, end to end (Advanced)

```flow
title: QuickBite's stack, with Airflow running the 3 AM DAG
Database | Postgres -> Debezium -> Kafka -> S3: Parquet by date -> Snowflake + dbt -> Looker
SaaS | Payments, analytics, support -> Fivetran -> S3: Parquet by date -> Snowflake + dbt -> Looker
```

Debezium streams Postgres changes into Kafka, because menu prices change often. Fivetran pulls the SaaS tools with ready connectors. Everything lands in S3 as Parquet partitioned by date, the raw copy for reprocessing. In Snowflake, dbt builds staging models, the star schema and daily metrics. Looker keeps "revenue" defined one way, and DataHub records every table's description, lineage and owner. Airflow's 3 AM DAG starts the syncs, waits for them, runs `dbt run` then `dbt test`, and alerts on failure, so dbt never runs on stale data.

On Google Cloud the same design is GCS, Datastream or Fivetran, BigQuery, dbt, Cloud Composer and Looker.

Whenever you name a tool, use four parts: the **layer**, a **specific tool**, the **reason** from the requirements, and the **alternative** with its trade-off. "For the warehouse I would use Snowflake, because each team gets its own compute. On an all-Google company I would pick BigQuery for its serverless model."

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| "I'd use a data warehouse" | Vague | "Snowflake, because compute and storage scale separately" |
| "I'd use Airflow", full stop | A tool without a reason | "Airflow, for its ecosystem and because the team knows it" |
| Kafka and Flink for a daily report | Chosen by fashion | Match the tool to the problem: a daily batch |
| Only one option per layer | Narrow knowledge | "Fivetran or Airbyte", "DataHub or Atlan" |
| "Snowflake is better than BigQuery" | No universal winner | State the trade-off and what it depends on |
| Spark for plain SQL joins | An extra cluster and extra code | "dbt in the warehouse; Spark for non-SQL logic" |

## Revise in 60 seconds

- One specialist tool per layer, open formats and SQL between them, any layer swappable.
- It exists because the cloud separated storage from compute.
- Ingest: Fivetran (managed), Airbyte (open source), Debezium (CDC into Kafka).
- Store: a lake plus a warehouse (Snowflake, BigQuery, Redshift, Synapse) or a lakehouse (Databricks).
- Snowflake gives each team separate compute; BigQuery is serverless and bills by data scanned.
- Transform: dbt is SQL models, a `ref()` graph, tests and Git; Spark for non-SQL work.
- Orchestrate: Airflow, Dagster, Prefect. BI: Looker, Tableau, Power BI, Metabase. Catalog: DataHub, Atlan.
- Answer shape: layer, tool, reason, alternative.

## Practice

<details><summary>What made the modern data stack possible?</summary>

The cloud separating storage from compute. Each layer could then become a specialised service, connected by SQL, APIs and open formats, and paid for by use.

</details>

<details><summary>A startup with five SaaS tools and no data engineers wants data in a warehouse next week. Fivetran or Airbyte?</summary>

Fivetran: ready connectors, fully managed, nothing to run. Airbyte is cheaper but needs someone to operate it, and the startup has nobody.

</details>

<details><summary>How does dbt know to build stg_orders before fct_order_items?</summary>

`fct_order_items` selects from `ref('stg_orders')`. dbt reads every `ref()` to build a dependency graph and runs the models in that order.

</details>

<details><summary>The data science team's heavy queries slow down executive dashboards. How does Snowflake solve this?</summary>

Give each team its own virtual warehouse, a separate compute cluster over the same shared storage, so the workloads do not compete.

</details>

<details><summary>Give a full tool-choice answer for orchestration.</summary>

"For orchestration I would use Airflow, because it has the largest ecosystem and the team already knows it; managed as Cloud Composer on Google Cloud. For a new platform I would also evaluate Dagster for its asset-based model and easier local testing."

</details>

<details><summary>Why should a data engineer care about a data catalog?</summary>

It makes tables discoverable and trustworthy, and it shows lineage, so you know which dashboards will break before you change a table.

</details>

## Next

The platform runs every night and Airflow shows success. But "the code did not crash" is not the same as "the numbers are right". What if the source sent half the rows, or order 9137 was loaded twice and revenue quietly doubled? Chapter 10 is about trusting the data.
