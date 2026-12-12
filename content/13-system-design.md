---
chapter: 13
title: System design and the interview playbook
question: How do I design a full data platform out loud, step by step, and handle each kind of interview question?
oneLine: Start with requirements and scale, give each latency its own path, land everything raw in the lake, model it as a star, guard it with quality gates, orchestrate it, and explain every choice with a reason and an alternative.
minutes: 17
---

Chapters 1 to 12 each built one piece around order 9137. This chapter is where they meet. First we design QuickBite's whole data platform from scratch, with every decision pointing back to the chapter that taught it. Then we turn that design into a playbook for interviews.

## In everyday life

An architect designing a house does not start with "I will use Italian marble". They ask who lives there, how many rooms, what budget, and which way the sun comes in. Materials come last, and each one has a reason. A system design answer works the same way: questions first, tools last, a reason attached to each.

## 13.1 Requirements and scale come first (Foundation)

The question: "Design the data platform for a food delivery company like QuickBite. It needs live order tracking, daily business analytics and restaurant recommendations." In the interview version the company is big: 10 million orders a day.

| Requirement | Who uses it | Deadline | Path |
|---|---|---|---|
| Live order tracking | Customers | Under a second | Streaming |
| Business numbers | Analysts, finance | By 7 AM | Daily batch |
| Recommendations | The ML model | Refreshed hourly | Micro-batch |

Three speeds means three paths. That one observation already tells you the platform is the hybrid design from chapter 8.

Now the scale chain, each line built from the one above:

| Step | Number |
|---|---|
| Orders per day | 10 million, about 115 a second on average |
| Peak (lunch and dinner) | About 500 orders a second |
| Events per order | About 7 (placed, confirmed, accepted, preparing, ready, picked up, delivered) |
| Events | 70 million a day, about 3,500 a second at peak |
| Raw size at about 1 KB each | 70 GB a day, about 25 TB a year |
| As compressed Parquet | 5 to 7 TB a year |

Say the numbers out loud because they justify later choices: Kafka takes 3,500 events a second easily, and 70 GB a day is a moderate Spark job. Storage is cheap too: object storage is priced per GB per month, so 7 TB at about $0.023 per GB is about $161 a month.

Opening line: "Before I design anything, let me pin down requirements. We need real-time tracking under a second, daily analytics by 7 AM and hourly ML features. At 10 million orders a day that is about 70 million events, or 3,500 a second at peak."

## 13.2 The whole platform at a glance (Core)

```flow
title: Three speeds, three lanes, one event log
Real time | Orders DB + GPS -> Kafka -> Flink: joins order and driver -> Redis -> Customer app
Hourly | Kafka -> Lake: raw Parquet -> Spark micro-batch -> ML feature tables
Daily | Lake: raw Parquet -> Spark at 3 AM -> Warehouse + dbt: star schema -> Dashboards
```

One orchestrator (Airflow) runs the daily lane with chapter 10's quality gates. Everything lands raw in the lake first. That is the safety net: if a model has a bug, fix it and reprocess from the lake, never re-extract from production.

[Open the full platform in the sandbox](#/sandbox?preset=hybrid) and find which components run all day and which run for minutes.

Each source is ingested differently, and each choice has a rejected alternative.

| Source | Size and pattern | Method | Why not something else? |
|---|---|---|---|
| Orders (Postgres) | 10M new rows a day, many status updates | CDC with Debezium into Kafka | An incremental `updated_at` query would load the production database; CDC reads the log instead |
| Driver GPS | Already a Kafka stream | Consume directly; a sink writes hourly Parquet to the lake | Nothing to extract |
| Restaurants (MySQL) | 200K rows, about 50 MB | Daily full load | It takes seconds; CDC adds complexity for no benefit |
| Users (MongoDB) | 50M users, about 5 GB | Daily incremental on `updated_at` | A full load wastes transfer time |

The same layers have different names on each cloud.

| Layer | Google Cloud | AWS |
|---|---|---|
| Lake | Cloud Storage | S3 |
| Event stream | Managed Service for Apache Kafka, or Pub/Sub | MSK, or Kinesis |
| Stream processing | Dataflow, or Flink on Dataproc | Amazon Managed Service for Apache Flink |
| Batch Spark | Dataproc | EMR or Glue |
| Warehouse | BigQuery | Redshift |

## 13.3 The real-time path (Core)

It is 8:30 PM and Priya's paneer wrap, order 9137, has just been picked up.

```flow
title: Where is order 9137?
order-events: 9137 picked up, driver 77 -> Flink: latest state per order and driver -> Redis: one record per order -> App: answer in milliseconds
driver-locations: driver 77 every 5 seconds -> Flink
```

Flink is stateful: it remembers the latest status of every order and the latest position of every driver, joins them on `driver_id`, and computes an ETA from the driver's distance to Priya. Redis holds one small record per order under the key `order:9137`.

The delivery guarantee is at-least-once with an idempotent write (chapter 7). If Flink crashes and replays an event, it sets the same key to the same value: no duplicates, no complicated exactly-once setup. No time window is needed either, because each event only updates one order's current state.

[Select the stream job in the full design](#/sandbox?preset=hybrid&select=flink), then try the challenge: [a rider map that survives festival night](#/sandbox?preset=ch-live).

## 13.4 The daily batch path and hourly features (Core)

```flow
title: The 3 AM job, one technique per step
Read one day: partition pruning -> Deduplicate: ROW_NUMBER -> Join restaurants: broadcast -> Join users: sort-merge -> Write and load: Parquet, staging -> dbt + tests: gate publishing
```

Only yesterday's folder is read. CDC and Kafka retries create duplicates, so the job keeps one row per order. Restaurants (200K rows) are small enough to broadcast to every executor, which avoids a shuffle; users (50M rows) are not.

```sim
shuffle-vs-broadcast
```

The deduplication is the pattern from chapter 3, here as a dbt model:

```sql
-- models/fct_orders.sql
WITH deduplicated AS (
  SELECT *,
         ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY event_time DESC) AS rn
  FROM {{ ref('stg_orders') }}
)
SELECT order_id, customer_key, restaurant_key, city_key, driver_key,
       date_key, order_total, delivery_fee, delivery_time_minutes, order_status
FROM deduplicated
WHERE rn = 1
```

Practise it on real rows: [keep the latest row per key](#/sql?ex=dedup-latest).

Hourly ML features run separately as a micro-batch. Hourly is fresh enough because users cannot tell the difference, and a true streaming job would cost several times more for nothing.

```sim
batch-vs-stream-cost
```

## 13.5 Model, quality and orchestration (Core)

The warehouse holds a star schema (chapter 5).

| Table | What it holds |
|---|---|
| `fct_orders` | Grain: one row per order. Foreign keys to each dimension, plus measures you add up |
| `dim_date` | Pre-filled for 10 years with `is_holiday`, `is_weekend`, quarter |
| `dim_restaurant` | SCD Type 2 on rating: a drop from 4.2 to 3.8 adds a new row, so old orders still point at the 4.2 version |
| `dim_customer` | SCD Type 2 on city, like Priya's move from Pune to Delhi. If history does not matter, Type 1 is fine; say which and why |
| `dim_city`, `dim_driver` | State, region and tier for roll-ups; who delivered |

Every analyst query becomes a two or three table join.

Quality gates, each of which stops the pipeline on failure:

| Check | What it protects |
|---|---|
| `unique` on `order_id` | No double-counted orders |
| `not_null` on every foreign key | Every order joins to its dimensions |
| `accepted_values` on `order_status` | Only delivered, cancelled or refunded |
| `relationships` from `customer_key` to `dim_customer` | No orphan orders |
| Freshness: latest order date is yesterday by 7 AM | The SLA |
| Volume within 20% of the 7-day average | Partial loads |
| Source versus warehouse row count | Nothing lost in between |

A failure sends a precise alert: "dbt test failed: 147 rows in fct_orders have NULL customer_key. Pipeline halted."

One Airflow DAG runs it daily at 3 AM with two retries:

```python
with DAG("daily_analytics_pipeline", schedule="0 3 * * *",
         start_date=datetime(2026, 1, 1), catchup=False,
         default_args={"retries": 2, "retry_delay": timedelta(minutes=5)}) as dag:
    extract >> load_to_lake >> spark_clean >> dbt_run >> dbt_test >> refresh_ml_features >> notify
```

If a task fails, nothing downstream runs. Re-running a date overwrites that date's partition, so the whole thing is idempotent. Build this lane yourself against a budget: [the morning revenue report](#/sandbox?preset=ch-morning).

## 13.6 How data engineering interviews work (Foundation)

| Round | What happens | How to prepare |
|---|---|---|
| SQL screen | Live coding, two or three problems of rising difficulty: joins, windows, CTEs, dedup, NULLs | It is the gatekeeper. One problem a day for 30 days |
| Pipeline design | "Design a pipeline for X" | The 45-minute method in 13.7 |
| Data modeling | "Design the model for X" | Star schema, grain, SCD |
| Deep dive | One level deeper on something you mentioned or listed on your CV | Spark partitions and broadcast joins, Kafka consumer groups, dbt, query tuning |
| Behavioural | "Tell me about a time when..." | Five or six STAR stories: Situation, Task, Action, Result |

Not every company runs every round. None of them scores "the right answer", since many designs are valid. They score structured thinking, trade-offs with reasons, awareness of failures (retries, duplicates, late data), depth when probed, and honesty about gaps.

## 13.7 Answering a design question in 45 minutes (Core)

```flow
title: The 45 minutes
Needs: 5 min -> Sketch: 5 min -> Walk through: 25 min -> Quality: 5 min -> Trade-offs: 5 min
```

Needs: ask about sources, volume, latency and who uses the data, then state your scale estimate. Sketch: the five stages with one tool each. Walk through: decision, tool and reason per stage. Quality: tests, freshness, volume, alerts. Trade-offs: what you considered and rejected, unprompted.

Sentence templates for the walk through:

| Stage | Template |
|---|---|
| Ingest | "The source is [type] at [volume]. I would use [CDC, incremental, full load or a stream] because [reason]." |
| Store | "Raw lands in object storage as Parquet with Snappy, partitioned by date. Modelled data goes to the warehouse." |
| Transform | "[ELT with dbt, or ETL with Spark] because [the transforms are SQL, or need Python]. Key steps: dedup, dimension joins, aggregation." |
| Serve | "Consumed by [dashboards, an API through Redis, or ML features], refreshed [daily by 7 AM, live, or hourly]." |
| Monitor | "Unique and not-null tests, freshness against the SLA, volume against the rolling average, an alert on failure." |

The trade-off moment separates strong answers from average ones. "I considered CDC for restaurants, but it is 200K rows that rarely change, so a daily full load is simpler." "At-least-once with idempotent writes instead of exactly-once: same correctness, far less setup."

## 13.8 Three practice questions, walked through (Advanced)

**Pipeline design: "a daily pipeline for average delivery time per restaurant".** A three-minute skeleton in five stages. Ingest with CDC from the orders database, landing daily Parquet by date. Store raw in the lake, analytics in the warehouse. Transform with dbt: dedup, join `fct_orders` to `dim_restaurant`, average `delivery_time_minutes`. Serve a daily ops dashboard. Monitor with unique and not-null tests, freshness by 7 AM and volume against the 7-day average. It is strong because the stages come in order, each with a tool and a reason, and quality is a stage.

**SQL: "top 3 per group".** The classic form is "top 3 restaurants by revenue in each city". Here is the same shape on the practice tables: the top 3 products by revenue in each category.

```sql run
WITH product_revenue AS (
  SELECT p.category,
         p.name AS product_name,
         SUM(oi.quantity * oi.unit_price) AS revenue
  FROM order_items oi
  JOIN products p ON oi.product_id = p.product_id
  GROUP BY p.category, p.name
),
ranked AS (
  SELECT *,
         DENSE_RANK() OVER (PARTITION BY category ORDER BY revenue DESC) AS revenue_rank
  FROM product_revenue
)
SELECT category, product_name, revenue, revenue_rank
FROM ranked
WHERE revenue_rank <= 3
ORDER BY category, revenue_rank
LIMIT 20;
```

It is strong because the CTEs are named, aggregation happens before ranking, and `DENSE_RANK` means ties do not skip a place. Now write one unaided: [rank within each city](#/sql?ex=rank-per-city) and [top categories](#/sql?ex=top-categories).

**Debugging: "yesterday the pipeline loaded 500K rows instead of the usual 5M".**

```flow
title: Check the source before you touch the pipeline
Volume alert fires -> Count yesterday in the source
Source also 500K | Real business drop: outage or holiday -> Tell people, fix nothing
Source has 5M | Pipeline lost rows -> Check logs, time zone filter, schema change -> Report cause, fix, backfill the date
```

If the pipeline lost rows, three usual suspects: extraction timed out or the CDC stream broke, the incremental filter shifted because of a time zone mistake, or a renamed column made rows drop. Because the job is idempotent, the backfill safely overwrites the partition. Re-running blindly when the problem is upstream only loads the same 500K again. [See a load that loses rows without any job failing](#/sandbox?preset=cs-phe).

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| `SELECT *` in a columnar warehouse | It reads and bills every column | Name only the columns you need |
| `WHERE` on an aggregate | `WHERE` runs before grouping | `HAVING` filters groups after |
| Ignoring NULLs | NULL join keys silently drop rows | Check NULL join keys; `COALESCE` where a default makes sense |
| `DISTINCT` to hide a join bug | The duplicates are still produced | Fix the join; use named CTEs |
| Naming tools before requirements | No fact to justify any choice | Sources, volume, latency and consumers first |
| No idempotency | A retry doubles the data | Overwrite partitions or upsert, so retries are safe |
| Streaming for a daily report | Pays all day for freshness nobody uses | Match the engine to the latency |
| No stated grain | `SUM` double-counts | "One row per ..." first, then matching measures |
| No SCD where history matters | Old reports change when an attribute changes | Type 2 on attributes like rating or city |
| "We did everything" | The interviewer cannot tell what you did | Say "I" for your part, and quantify: "4 hours to 45 minutes" |
| Blaming a past teammate | It signals how you will talk about this team | A real disagreement and how you worked it out together |

## Revise in 60 seconds

- Open with requirements and scale: 10M orders a day, about 500 a second at peak, 70M events a day, 70 GB a day, 5 to 7 TB a year as Parquet.
- Three speeds, three paths: stream (Flink to Redis), hourly micro-batch (Spark to features), daily batch (lake, Spark, warehouse with dbt, dashboards).
- Ingest per source: CDC for big busy tables, full load for tiny ones, incremental in between, consume existing streams.
- Lake first, so you can always reprocess. Star schema with SCD Type 2 where history matters.
- Quality gates stop bad data; the orchestrator runs the DAG idempotently.
- Interviews: SQL is the gatekeeper. Design answers go needs, sketch, five stages, quality, trade-offs.
- Debugging: check the source first, find the cause, then fix and backfill.

## Practice

<details><summary>A company has 2M orders a day with about 5 events each. Estimate peak events per second if peak is 4 times the average.</summary>

2M times 5 is 10M events a day. 10M divided by 86,400 seconds is about 116 a second on average. Times 4 is about 460 events a second at peak.

</details>

<details><summary>Why does the design need three processing paths instead of one?</summary>

The three requirements have different latencies: under a second, hourly, and next morning. Streaming everything would be expensive and complex. Batching everything could not meet the live-tracking need.

</details>

<details><summary>Why is the restaurant table loaded in full every day instead of using CDC?</summary>

It is only about 200K rows (50 MB) and rarely changes, so a full load takes seconds. CDC would add operational complexity for no real benefit.

</details>

<details><summary>Why broadcast the restaurant table but not the user table in the Spark job?</summary>

Restaurants (200K rows) fit in every executor's memory, so broadcasting avoids a shuffle. Users (50M rows) are too big, so a sort-merge join is used.

</details>

<details><summary>A dbt model had a bug for three days. How do you fix the data without touching production Postgres?</summary>

Fix the model, then re-run those three dates from the raw lake. Because the pipeline is idempotent, each re-run overwrites its own partition.

</details>

<details><summary>Give one trade-off statement you would volunteer at the end of a design answer.</summary>

For example: "I chose at-least-once with idempotent Redis writes instead of exactly-once, because it gives the same correctness with much less configuration."

</details>

<details><summary>What do interviewers score in a design round?</summary>

Structured thinking, trade-offs with reasons, awareness of failure modes, depth when probed, and honesty about what you do not know. Not one "right" architecture.

</details>

## Next

Priya's paneer wrap has travelled from a single row in Postgres to a live map in her app and a number on the morning dashboard. Chapter 14 gathers every decision flow and every interview mistake from that journey into one place. Read it last, the night before an interview.
