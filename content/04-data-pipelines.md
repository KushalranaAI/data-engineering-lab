---
chapter: 4
title: Data pipelines
question: How does data move from the app to the warehouse every day, safely?
oneLine: A pipeline moves data in five stages (ingest, store, transform, serve, monitor), run by an orchestrator, and it must be safe to re-run.
minutes: 15
---

Chapter 3 taught us to question the data by hand. But order 9137 still starts in Postgres, and the analysts need it in the warehouse every morning. Something has to move it there, clean it on the way, and do that every night without losing or doubling a single row. This chapter answers: how does data move between the places from Chapter 1, automatically and safely?

## In everyday life

A pipeline is like a restaurant's daily supply chain. Vegetables are picked up from the farm (ingest), put in the cold room (store), washed and chopped (transform), plated and sent to tables (serve), and the manager checks freshness and counts every morning (monitor). The kitchen schedule that says what happens after what is the orchestrator. If a delivery arrives twice, a good kitchen does not cook double.

## 4.1 The five stages of every pipeline (Foundation)

Every pipeline, small or huge, has the same five stages.

```flow
title: Five stages, started and ordered by an orchestrator
Stages | Ingest: get it in -> Store: raw, then clean -> Transform: dedup, join, total -> Serve: dashboards, ML, apps -> Monitor: did it work?
Around them | Orchestrator: starts the run, keeps the order, retries, alerts
```

| Stage | What happens | QuickBite |
|---|---|---|
| Ingest | Get data from its source, by pulling on a schedule or by the source pushing | Pull yesterday's orders from Postgres |
| Store | Land it somewhere durable | Raw Parquet in the lake, clean tables in the warehouse |
| Transform | Dedup, handle NULLs, join, total (the SQL of Chapter 3) | One clean row per order |
| Serve | Hand the result to its users | Dashboards, analysts, ML |
| Monitor | On time? Rows lost or doubled? Columns changed? | Checks before the 7 AM deadline |

Monitoring is the stage people forget. Over one week in 2020, 15,841 positive COVID-19 cases were left out of England's daily figures because some files exceeded a maximum size in an automated transfer. Nothing crashed. [Open that case](#/sandbox?preset=cs-phe) and see what the dashboard shows while every job reports success.

[Open the nightly pipeline](#/sandbox?preset=nightly) and name the stage of each box.

## 4.2 ETL vs ELT: where does the cleaning happen? (Foundation)

The letters are the same three steps: Extract, Transform, Load. Only the order differs.

```flow
title: ETL transforms before loading; ELT loads raw first
ETL | Postgres -> Transform outside: Spark or Python -> Warehouse: only the final form
ELT | Postgres -> Load raw: lake or warehouse -> Transform inside: SQL, often dbt -> Clean tables
```

| | ETL | ELT |
|---|---|---|
| Transform location | Outside (Spark, Python) | Inside the warehouse (SQL) |
| Raw data kept? | No, only the final form | Yes, loaded first |
| Fixing a bug | Extract again from the source | Re-run SQL on the raw data |
| Infrastructure | A separate compute cluster | The warehouse does the compute |
| Today | When ELT cannot do the job | The default |

"Because it is modern" is the weak reason for ELT. Three things changed:

1. **Storage got cheap.** Cloud object storage costs about two cents per GB a month, so 1 TB kept for a year is about $276. Keeping every raw byte became the safe default.
2. **Storage split from compute.** ETL needed a transform server running all day. A cloud warehouse charges for compute only while queries run.
3. **Business logic keeps changing.** Say QuickBite finds a discount bug that is six months old. With ETL you must pull six months again from a source that may no longer have it. With ELT the raw data is still in the lake: fix the SQL and re-run.

ETL is still right when the logic cannot be written in SQL, when sensitive data must be masked before it lands, or when the data is too big to store twice.

Teams split "transform later" into three layers, the medallion architecture:

```flow
title: Bronze, Silver, Gold
Bronze: raw, as it arrived, never edited -> Silver: deduplicated, typed, joined -> Gold: shaped around business questions -> Consumers: dashboards, ML, apps
```

Order 9137 lands in Bronze exactly as the app sent it, duplicates included. In Silver the text "450" becomes the number 450 and there is one row per real order. Dashboards read only Gold.

## 4.3 Ingestion: four ways to get data in (Core)

Choose wrong here and you either re-read data you already have, or silently miss updates and deletes.

| Pattern | How it works | Latency | Use when |
|---|---|---|---|
| Full load | Copy the whole table every run | Hours | Small reference tables (cities, menu categories) |
| Incremental | Copy only rows changed since the last run, by `updated_at` or a growing id | Minutes to hours | Medium tables with a reliable timestamp. The default |
| CDC (Change Data Capture) | Read the database's own change log; every insert, update and delete arrives as an event | Seconds to minutes | Large tables, low latency, or deletes must be seen |
| Event stream | The source publishes events to Kafka as they happen | Under a second | The source already emits events, like rider GPS pings |

An incremental extract is one bounded query:

```sql
SELECT *
FROM app_events
WHERE event_timestamp >= '2026-10-01 00:00:00'
  AND event_timestamp <  '2026-10-02 00:00:00';
```

CDC tools include Debezium (open source, publishes to Kafka), AWS DMS and Fivetran. [See the CDC connector in the live design](#/sandbox?preset=live&select=cdc), then [the full-load extract of the first attempt](#/sandbox?preset=naive&select=ex), and ask why it hurts the app database.

**Size and change rate come first.** Take a 500 GB table where 0.1% of rows change each day. A full daily copy moves about 15 TB a month; incremental moves about 15 GB, a thousand times less.

**The source often picks the method.** Databases suit CDC. Webhooks can be lost while your endpoint is down, so add a nightly job that pulls the same data to fill gaps. For file drops, wait until the file is complete and remember file names, so a re-sent file is not loaded twice.

## 4.4 Change detection: how do we know what changed? (Core)

"Incremental" is a family of methods, and each one is blind to something.

| Method | New rows | Updates | Deletes | Cost |
|---|---|---|---|---|
| Timestamp (`updated_at > last_run`) | Yes | Only if the app always sets it | No | Cheap with an index |
| Auto-increment id (`id > last_max_id`) | Yes | No | No | Cheap; append-only tables only |
| Checksum (hash and compare every row) | Yes | Yes | Yes | Reads the whole table each run |
| CDC from the log | Yes | Yes | Yes | No query load; more parts to run |

A cancelled order that is deleted from Postgres would stay in the warehouse forever under timestamp detection. Shopify reported this about its older extractor, which polled `updated_at` at most once an hour: it missed hard deletes and any state between two polls, so the company moved to reading the database log. [Open that case](#/sandbox?preset=cs-shopify-cdc) and read how many deleted rows stay in the warehouse each day.

If deletes matter, use CDC. If the table is append-only, use the id. If `updated_at` is reliable and indexed, use the timestamp.

## 4.5 Orchestration: who runs what, when (Core)

A real pipeline is many tasks that must happen in order. The plan is a **DAG** (Directed Acyclic Graph): tasks are boxes, an arrow means "this must succeed before that starts" (directed), and no arrow may loop back (acyclic), because a loop would mean A waits for B while B waits for A, forever.

```flow
title: A nightly DAG; the two extracts run in parallel
Orders | extract_orders -> load_to_lake: waits for both extracts -> transform -> quality_checks -> refresh_dashboard
Customers | extract_customers -> load_to_lake: same task
```

- If an upstream task fails, nothing downstream runs. The dashboard shows yesterday's correct data instead of today's wrong data.
- `quality_checks` sits before `refresh_dashboard`: data is checked before anyone sees it.
- A failed task is retried automatically, for example 3 times, 5 minutes apart. Then the team gets an alert naming the task.
- Runs start by time (cron `0 3 * * *` is 3 AM daily) or by event (a file lands).

Apache Airflow, with DAGs written in Python, is the most widely used orchestrator; Dagster and Prefect are the common alternatives. [See the orchestrator in the nightly design](#/sandbox?preset=nightly&select=af). Because it retries on its own, every task must be safe to run twice.

## 4.6 Idempotency: safe to run twice (Advanced)

**Idempotent** means running the pipeline twice with the same input gives the same result as running it once. It matters because orchestrators retry at night with nobody watching.

One bad night with a blind INSERT: attempt 1 crashes after writing 0.5M of 1M rows. Attempt 2 writes all 1M, so the table has 1.5M. The task is slow to report success, the orchestrator runs attempt 3, and the table has 2.5M rows. Revenue is 2.5 times too high, and nothing ever crashed.

```sim
retry-trap
```

Two ways to make every attempt end at exactly 1M rows:

```sql
-- Partition overwrite: replace the whole day
DELETE FROM daily_revenue WHERE date = '2026-10-01';
INSERT INTO daily_revenue (date, product_id, revenue)
SELECT date, product_id, SUM(amount) FROM orders
WHERE date = '2026-10-01' GROUP BY date, product_id;

-- MERGE (upsert): match on a key, update or insert
MERGE INTO daily_revenue AS t
USING (SELECT date, product_id, SUM(amount) AS revenue FROM orders
       WHERE date = '2026-10-01' GROUP BY date, product_id) AS s
ON t.date = s.date AND t.product_id = s.product_id
WHEN MATCHED THEN UPDATE SET revenue = s.revenue
WHEN NOT MATCHED THEN INSERT (date, product_id, revenue)
  VALUES (s.date, s.product_id, s.revenue);
```

[Open the case of a file that doubled in size](#/sandbox?preset=cs-cloudflare), where a retry is already applied, and fix how the batch job writes.

Ask one question of every step: what happens if this runs twice?

| Step | Not safe to repeat | Safe version |
|---|---|---|
| A counter | `count = count + batch_count` | Recompute from the source |
| Writing a file | Append to it | Overwrite the day's file |

**Backfills.** A backfill re-runs the pipeline for past dates, after a bug fix or for a new column. Four rules keep it safe: keep the raw data; take the date as a parameter, never "today"; overwrite partitions, never append; keep extract separate from transform.

```
def run_pipeline(processing_date):
    extract_data(start=processing_date, end=processing_date + 1 day)
    load_to_lake(partition=processing_date)
    transform_in_warehouse(date=processing_date)
    run_quality_checks(date=processing_date)

for date in date_range("2026-01-01", "2026-09-30"):   # backfill
    run_pipeline(processing_date=date)
```

**Four reliability patterns** make failures rare, small and loud:

| Pattern | Idea |
|---|---|
| Retry with backoff | Wait longer before each try; most failures are short. In Airflow: `retries=3`, `retry_exponential_backoff=True` |
| Dead-letter table | Set a broken record aside so 2 million good ones continue; alert above 1% |
| Checkpoint | Save progress, so a job that crashes at partition 71 of 100 restarts at 71 |
| SLA alerts | Alert on freshness, volume (2.1M rows when 3.0M is normal), run time and null rate |

## 4.7 Worked examples (Advanced)

**A. The daily app-events pipeline.** Postgres has `app_events` with 200 million rows, growing 2 million a day. Analysts need a clean table in the warehouse by 7 AM.

| Stage | Decision | Reason |
|---|---|---|
| Ingest | Incremental on `event_timestamp` | 2M rows instead of 200M |
| Store | Parquet with Snappy, one folder per date | Raw copy for reprocessing |
| Transform | ELT: ROW_NUMBER dedup, join users, partition overwrite | All SQL; a retry cannot double anything |
| Serve | A materialized view for the dashboard | Fast reads |
| Monitor | Row count within 5% of the source, latest event is yesterday | Not done until checks pass |

The trade-off sentence: "I considered CDC for lower latency, but for a daily deadline, running Kafka is not justified." [Build it in the morning report challenge](#/sandbox?preset=ch-morning).

**B. 10 million events a day, live and daily.** Product wants a dashboard at most 30 seconds behind; analysts want daily tables. Size it first: 10M events of 500 bytes is 5 GB a day, and 10M divided by 86,400 seconds is about 116 events a second, perhaps 460 at the dinner peak. That is small for Kafka.

```flow
title: One topic, two speeds
Live | App events -> Kafka topic: keyed by user_id -> Stream job: counts per minute -> Redis -> Live dashboard
Daily | App events -> Kafka topic: same topic -> Bronze: raw Parquet by date -> Daily job: Gold tables -> Analyst tables
```

[Open the hybrid design](#/sandbox?preset=hybrid) to see both paths on one log.

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| Full load on a 500M-row table growing 100K a day | Reads 500M rows to get 100K; slows the source | Incremental on `updated_at` |
| Blind `INSERT INTO` | Every retry duplicates rows | Partition overwrite or MERGE |
| Monitoring as an afterthought | "Ran successfully" only means the code did not crash | The run is not done until row count, freshness and schema checks pass |
| One bad record fails the whole run | 2 million good rows wait for one broken one | A dead-letter table, with an alert above 1% |

## Revise in 60 seconds

- Five stages: ingest, store, transform, serve, monitor. The orchestrator runs them in order.
- ELT is the default: load raw, transform with SQL in the warehouse. ETL for non-SQL logic or data that must be masked first.
- Medallion: Bronze (raw), Silver (clean), Gold (business-ready).
- Ingestion: full load (small), incremental (default), CDC (large, deletes, low latency), event stream.
- Change detection: timestamp misses deletes; id misses updates and deletes; checksum is expensive; CDC catches all.
- DAG: tasks and arrows, no loops; downstream waits for upstream success.
- Idempotent means safe to run twice: partition overwrite or MERGE, never a blind INSERT.
- Events per day divided by 86,400 is events per second: 10M a day is about 116.

## Practice

<details><summary>Your pipeline reads all 300M rows of orders every night to get 1M new ones. What would you change, and what new risk appears?</summary>

Switch to incremental extraction on an indexed `updated_at` column. New risk: deletes, and rows whose `updated_at` is not refreshed, are missed. If deletes matter, use CDC.

</details>

<details><summary>The orchestrator retried your load task and revenue for 3 October doubled. Why, and how do you fix it?</summary>

The task used a blind INSERT, so the retry inserted the same rows again. Delete the 3 October partition before inserting (partition overwrite), or use MERGE on date and product.

</details>

<details><summary>When would you choose ETL over ELT?</summary>

When the transform needs logic SQL cannot express, when personal data must be masked before it lands, or when the data is too large to store both raw and transformed.

</details>

<details><summary>A QuickBite restaurant is deleted from Postgres but still appears in the warehouse. Which change-detection method is probably in use?</summary>

Timestamp-based or id-based incremental. Neither can see a deleted row. A checksum comparison or CDC from the database log would catch it.

</details>

<details><summary>A vendor drops a 2M-row CSV on SFTP every night. How do you ingest it?</summary>

A file sensor waits for the file to be complete, copies it raw to Bronze and records the file name so a re-sent file is skipped. A batch load then overwrites that date's partition. No streaming needed.

</details>

## Next

The pipeline now lands clean data in the warehouse every morning. But what shape should those tables have: one giant table, or dozens of small ones? And how do we keep history when Priya moves from Pune to Delhi? Chapter 5 designs the tables the pipeline writes into: facts, dimensions and the star schema.
