---
chapter: 11
title: Data engineering in the cloud
question: What is each piece of the platform called on Google Cloud, AWS and Azure, and how do we think about the bill?
oneLine: Every cloud offers the same six kinds of data service (ingest, store, batch, stream, warehouse, orchestrate) under different names, so know one cloud deeply, translate the others honestly, and choose managed or self-run and the pricing model by total cost.
minutes: 14
---

Chapters 1 to 10 gave order 9137 everything it needs: storage, formats, SQL, pipelines, models, batch, streaming, a stack of tools and quality gates. In a real job all of it runs on a rented cloud: Google Cloud, AWS or Azure. This chapter answers three things: what each idea is called on each cloud, what Google Cloud looks like in detail, and how to think about cost.

## In everyday life

Three supermarket chains all sell rice, oil and milk, each under its own brand names and prices. If you know what the recipe needs, you can shop in any of them. You only need the labels translated.

## 11.1 Same six jobs, different names (Foundation)

```flow
title: The pipeline from chapter 4, with Google Cloud's product for each job
Batch path | Ingest: Datastream -> Object storage: Cloud Storage -> Batch: Dataproc -> Warehouse: BigQuery
Stream path | Events: Pub/Sub -> Stream processing: Dataflow -> Warehouse: BigQuery
Control | Orchestration: Cloud Composer -> Schedules and watches every step
```

Every cloud sells the same six things: **ingestion**, **object storage** (the lake), **batch processing**, **stream processing**, a **warehouse**, and **orchestration**, which is the control layer over the rest. One more pattern cuts across them: **serverless query on the lake**, which runs SQL directly on Parquet files without loading them first, using partition and column pruning to stay cheap.

The concept comes first and the product name is only the label. "Batch processing on Google Cloud" is Dataproc. "A warehouse on AWS" is Redshift.

The sandbox has a **Cloud switch** with Google Cloud, AWS and Azure. [Open the nightly pipeline](#/sandbox?preset=nightly), flip the switch and click each component: the design stays the same while the product names and the bill change.

## 11.2 Google Cloud in depth (Core)

Google Cloud's catalogue is smaller than AWS's but more joined-up, and its centre is BigQuery. Several names changed recently, so the former name is in brackets to help you read older adverts.

| Job | Service | What to remember |
|---|---|---|
| Object storage | Cloud Storage (GCS) | Classes Standard, Nearline, Coldline, Archive: colder is cheaper to keep, dearer to read |
| Warehouse | BigQuery | Serverless; pay per data scanned or buy capacity. Reads GCS files as external tables |
| Iceberg tables | Lakehouse for Apache Iceberg (formerly BigLake) | Open-format tables on the lake |
| Batch (Spark) | Dataproc | Managed Spark clusters, Spot VMs for savings |
| Stream and batch code | Dataflow | Runs Apache Beam: one pipeline, batch or streaming mode |
| Messaging | Pub/Sub | Like Kafka, but serverless: no partitions or brokers to manage |
| Kafka | Managed Service for Apache Kafka | Real Kafka run by Google; generally available since November 2024 |
| Orchestration | Cloud Composer | Managed Airflow |
| CDC ingestion | Datastream | Streams database changes into BigQuery or GCS |
| Catalog | Knowledge Catalog (formerly Dataplex Universal Catalog) | Search, lineage, quality. The older Data Catalog is being shut down |

The APIs and command-line tools still say `dataplex` and `biglake`, so you will keep meeting the old words in code.

```flow
title: QuickBite on Google Cloud, with Cloud Composer running the nightly DAG
Orders | Postgres -> Datastream: CDC -> BigQuery: raw tables -> dbt: star schema -> Looker
App events | Click and GPS events -> Pub/Sub -> Dataflow: live counts, fraud rules -> BigQuery
SaaS tools | Payments, support -> Fivetran or Data Transfer -> GCS: Parquet by date -> BigQuery
```

In one sentence: "GCS for the lake, BigQuery for analytics and SQL transformation, Pub/Sub and Dataflow for streaming, Dataproc for Spark, Cloud Composer for orchestration."

## 11.3 BigQuery: warehouse and engine in one (Core)

```flow
title: Three services on AWS, one on Google Cloud
AWS | S3: stores files -> EMR or Glue: Spark transforms -> Redshift or Athena: answers queries
Google Cloud | GCS: stores raw files -> BigQuery: stores, transforms and queries in SQL
```

Many transforms that need a Spark cluster on AWS are simply SQL in BigQuery, usually through dbt, and BigQuery scales the compute itself. You pay per query, not per cluster-hour. Spark or Beam is still the tool for work SQL cannot do.

On-demand pricing charges by bytes scanned, at about $6.25 per TiB. So chapters 2 and 6 save real money:

- Select only the columns you need. Never `SELECT *`.
- Partition by date and filter on it, so one day's query scans one day, not five years.
- Cluster by columns you filter on often, such as `city`.

```sim
scan-cost
```

A real case shows the stakes. Before launch, a Shopify team checked the bytes billed by a query its service would run 60 times a minute. The table was not clustered, each call scanned about 75 GB, and the projected bill was $949,218.75 a month. Clustering on the two columns in the `WHERE` clause cut the scan about 150 times, to an estimated $1,370.67. It was a projection at 2022 prices, caught before launch, not money spent ([Shopify Engineering](https://shopify.engineering/reducing-bigquery-costs)). [Open the million-dollar query](#/sandbox?preset=cs-shopify-query), read the warehouse's cost, then partition it by date.

## 11.4 AWS and Azure, translated (Core)

You do not need all three in depth. You need to recognise the names.

| Concept | Google Cloud | AWS | Azure |
|---|---|---|---|
| Lake | Cloud Storage | S3 | ADLS Gen2 |
| Warehouse | BigQuery | Redshift | Synapse |
| SQL on lake files | BigQuery external tables | Athena | Synapse serverless SQL |
| Open tables on the lake | Lakehouse for Apache Iceberg | S3 Tables | Delta Lake on Databricks |
| Managed Spark | Dataproc | EMR, Glue | Databricks |
| Messaging | Pub/Sub | Kinesis | Event Hubs |
| Managed Kafka | Managed Service for Apache Kafka | MSK | Event Hubs (Kafka protocol) |
| Stream processing | Dataflow | Amazon Managed Service for Apache Flink (formerly Kinesis Data Analytics) | Stream Analytics |
| Orchestration | Cloud Composer | MWAA | Data Factory |
| Database CDC | Datastream | DMS | Data Factory |
| Catalog | Knowledge Catalog | Glue Data Catalog | Microsoft Purview |

Read across a row: "Dataproc on Google Cloud is EMR on AWS and Databricks on Azure."

**AWS** has the broadest set of services and the most job listings. Athena queries Parquet in S3 directly and charges by data scanned, and Glue is serverless Spark plus a catalog. **Azure** dominates companies built on Microsoft products; Databricks is often the centre there, with Delta Lake for ACID tables on Parquet. Microsoft is also gathering these services under the name Microsoft Fabric.

Where each has an edge: AWS for breadth, Google Cloud for the easiest serverless warehouse and for one programming model across batch and streaming (Beam), Azure for Microsoft integration, and Databricks, on all three, for the most mature lakehouse.

## 11.5 Managed or run it yourself? (Core)

**Managed** means the provider runs the machines, patches, scaling and failover (BigQuery, Snowflake, Cloud Composer, Pub/Sub). **Self-managed** means you install open-source software on cloud machines and look after it yourself: rebalancing, disk alerts, broken brokers, upgrades, security patches.

The same Kafka workload, per month, with illustrative figures:

| | Self-hosted | Managed |
|---|---|---|
| Servers | about $2,000 | about $3,500 |
| People: half an engineer at a fully loaded $15,000 a month | about $7,500 | nobody on call for brokers |
| **True total** | **about $9,500** | **about $3,500** |

The server line is the number people compare, and it misleads.

Self-managing is cheaper per unit and gives full control, at the price of engineer time, so it suits large teams with dedicated platform engineers. Small teams should use managed services almost everywhere, because engineering time is the scarcest resource.

## 11.6 Paying less: pricing models (Advanced)

| Model | The deal | Rough saving | Right for |
|---|---|---|---|
| On-demand | Pay as you go | None | Development, spiky work |
| Committed use | Promise 1 to 3 years of use | about 30% to 60% | Always-on: warehouse, Kafka, streaming |
| Spot VMs (formerly "preemptible" on Google Cloud) | Spare machines that can be taken back at short notice | about 60% to 90% | Retryable batch jobs |

The savings are rough ranges that vary by provider and machine type.

Spot suits batch because of chapter 4. If a machine is taken back mid-job, Airflow retries the task on a new machine, and because the job is idempotent the output is identical. An illustrative example: a 30-minute daily Spark job on 10 machines drops from about $0.50 to about $0.15 a run, or about $182 to $55 a year. Small for one job, large across hundreds.

[Take the bill-cutting challenge](#/sandbox?preset=ch-bill): volume is ten times last year's and the pipeline must come in under $1,500 a month without breaking. Look at the lake's file format, the batch job's machines and the warehouse's layout, then flip the Cloud switch to price the same design elsewhere.

## 11.7 Talking about cloud (Core)

Be broad and deep. **Breadth** is the six categories and the names on all three clouds. **Depth** is one cloud hands-on: on Google Cloud, BigQuery partitioning, clustering and cost, Pub/Sub and Dataflow, Composer and Dataproc.

Translate honestly: "I know Google Cloud best; on AWS the equivalent is Athena, and I would check the setup details" is more believable than claiming all three. And keep chapter 9's four-part sentence: "For the warehouse I would use BigQuery, because the workload is analytical SQL with unpredictable volume, and serverless means we pay per query. If volume were steady, reserved capacity could be cheaper."

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| "I'd use Spark", with no service | Concept only | "Spark on Dataproc, with Spot VMs for the workers" |
| "Everything managed", full stop | No cost awareness | "Managed for most parts, spot for batch, committed use for always-on" |
| Comparing only server bills | Ignores engineer time | "Compare total cost, including the people who run it" |
| Claiming depth on all three clouds | Fails on the first follow-up | "Deep on one, honest translation for the others" |
| "Google's catalog is Data Catalog" | That product is being shut down | "Knowledge Catalog, formerly Dataplex Universal Catalog" |

## Revise in 60 seconds

- Six categories: ingest, object storage, batch, stream, warehouse, orchestration, plus serverless query on the lake.
- Google Cloud: GCS, BigQuery, Dataproc, Pub/Sub and Dataflow, Cloud Composer, Datastream, Knowledge Catalog.
- AWS: S3, Redshift or Athena, EMR or Glue, Kinesis or MSK, MWAA, DMS.
- Azure: ADLS Gen2, Synapse, Databricks, Event Hubs, Data Factory.
- BigQuery on-demand is about $6.25 per TiB scanned, so scan less: columns, partitions, clustering.
- Managed against self-run: compare total cost including engineers.
- Pricing: on-demand for flexibility, committed use for always-on, spot for retryable batch.
- Be deep on one cloud and translate the rest honestly.

## Practice

<details><summary>Name the Google Cloud service for: the lake, the warehouse, managed Spark, streaming messages, managed Airflow, database CDC.</summary>

Cloud Storage (GCS), BigQuery, Dataproc, Pub/Sub, Cloud Composer, Datastream.

</details>

<details><summary>A BigQuery query over five years of orders costs too much. Name three fixes.</summary>

Select only the needed columns instead of `SELECT *`, partition the table by date and filter on the date, and cluster by commonly filtered columns such as city.

</details>

<details><summary>Self-hosted Kafka costs about $2,000 a month in servers; managed costs about $3,500. Which is cheaper?</summary>

Usually managed. Self-hosting needs around half an engineer to operate, about $7,500 a month in this example, so its true cost is about $9,500.

</details>

<details><summary>Why is it safe to run a nightly Spark job on spot VMs but not the Kafka cluster?</summary>

The batch job is idempotent and retryable: if a machine is taken back, Airflow retries and the output is the same. Kafka must be always on, so it gets committed-use pricing instead.

</details>

<details><summary>A job advert asks for "Dataplex and BigLake". What are those called now?</summary>

Knowledge Catalog (formerly Dataplex Universal Catalog) and Lakehouse for Apache Iceberg (formerly BigLake). The APIs still use the old names, so both vocabularies are worth recognising.

</details>

## Next

The platform now runs in the cloud and holds everything QuickBite knows: Priya's phone number, her address in Delhi, every order she has placed, including 9137. Who is allowed to see that, how is it protected, and what does the law require? Chapter 12 covers security and governance.
