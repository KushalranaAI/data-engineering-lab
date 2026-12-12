---
chapter: 14
title: Mistakes and decision flows
question: What do I re-read the night before an interview?
oneLine: Interviewers do not score the tool you pick; they score how you decide, what you rejected and what happens when it breaks.
minutes: 16
---

Chapters 1 to 13 taught each idea in the place it belongs along the journey of order 9137. This chapter gathers them. It puts every decision in the order you will meet it, lists the mistakes that cost marks in each interview round, and links each one to a place where you can practise the fix.

## In everyday life

A good doctor does not just say "take this pill". They say what they found, what they ruled out, and what to watch for. You trust the prescription because you heard the reasoning. Interview answers work the same way: the choice matters less than the path to it.

## 14.1 The five beats of every good answer (Foundation)

A weak answer names a tool. A strong answer explains a choice, and it almost always has the same five beats.

```flow
title: Five beats, in order
Restate the need -> Decide the kind of solution -> Tool + because -> What you rejected -> Risks + trade-off
```

Here they are for QuickBite's morning revenue report.

| Beat | What you do | Example |
|---|---|---|
| 1. Restate | Say back the facts that drive the design: how fresh, how big, from where | "Finance needs yesterday's revenue by 7 AM, from about 10M orders a day in Postgres." |
| 2. Decide | Name the kind of solution before any product | "That is a daily batch pipeline, ELT." |
| 3. Tool + because | The product, tied to a fact from beat 1 | "Raw Parquet in the lake, then dbt in the warehouse, because every transform is SQL." |
| 4. Rejected | The option you considered and why it lost | "I considered streaming, but nobody reads this report by the second." |
| 5. Risks + trade-off | What happens on failure, and what you gave up | "Each run overwrites its date partition, so retries are safe. The price is data that is a day old." |

Beats 4 and 5 separate a strong answer from an average one. Rehearse all five on [the morning revenue report challenge](#/sandbox?preset=ch-morning).

## 14.2 The decision chain for any design question (Core)

"Build a pipeline for X" is really nine smaller decisions. Asking them in the same order every time stops you from jumping to tools.

```flow
title: Nine decisions, in order
Requirements -> Storage -> Format -> Ingestion -> ETL or ELT
Batch or stream -> Model -> Quality -> Security
```

Requirements come first: nothing can be picked until you know the delay the business accepts, the volume and who reads the result. Batch or stream changes the tools in every later box. Model, quality and security are the parts weak answers forget.

| Decision | First question to ask | Practise it |
|---|---|---|
| Storage (chapter 1) | Transactional or analytical? Raw or clean? | [The broken first attempt](#/sandbox?preset=naive) |
| Format (chapter 2) | Moving between systems (Avro) or stored for analytics (Parquet)? | [The lake's format setting](#/sandbox?preset=nightly&select=lake) |
| Ingestion (chapter 4) | Under 1M rows? A reliable `updated_at`? Need deletes? | [Polling misses deletes](#/sandbox?preset=cs-shopify-cdc) |
| ETL or ELT (chapter 4) | Can the warehouse do every step in SQL? | [The nightly design](#/sandbox?preset=nightly) |
| Batch or stream (chapter 8) | "What is the longest delay the business accepts?" | [Streaming for a daily report](#/sandbox?preset=overkill) |
| SQL join and ranking | One row per group? Keep unmatched rows? | 14.3 below |
| Writing safely | Whole day, single rows, or new events only? | 14.4 below |
| Model (chapter 5) | One row per what? Does history matter? | 14.5 below |
| Streaming details (chapter 7) | What window, what guarantee, what key? | 14.6 below |
| Tools (chapter 9) | Which layer, and which requirement does the tool meet? | [The tool library](#/tools) |
| Quality (chapter 10) | Which failure would stay silent? | [A load that loses rows quietly](#/sandbox?preset=cs-phe) |
| Managed or self-hosted, and cost (chapter 11) | Is the team's time worth more than the bill? Spot machines for retry-safe batch? | [Cut the bill](#/sandbox?preset=ch-bill) |
| Security (chapter 12) | Which tier is this data? | [Deleted means deleted](#/sandbox?preset=ch-forget) |

## 14.3 SQL choices: which join, which ranking (Foundation)

In a SQL round, always say which join or function you chose and why. For joins, ask top to bottom and stop at the first yes.

| Question | Join | Practise it |
|---|---|---|
| Only rows that match on both sides? | `INNER JOIN` | [Top categories](#/sql?ex=top-categories) |
| Every row from the main table, matched or not? | `LEFT JOIN` | [Customers with zero orders](#/sql?ex=left-join-zero), [never ordered](#/sql?ex=never-ordered) |
| Unmatched rows from both sides? | `FULL OUTER JOIN` | The reconciliation join: source versus warehouse, what is missing on each side |

Never write `RIGHT JOIN`. Swap the tables and write `LEFT JOIN`, so the main table is always on the left.

For ranking, the three functions differ only on ties. Scores of 90, 90, 80:

| Function | Result | Use it for |
|---|---|---|
| `ROW_NUMBER` | 1, 2, 3 | Exactly one row per group; the base of the dedup pattern |
| `RANK` | 1, 1, 3 | Gaps after ties, like a sports table |
| `DENSE_RANK` | 1, 1, 2 | No gaps, so "top 3" really gives three places |

Run the three side by side on daily order counts:

```sql run
WITH daily AS (
  SELECT order_date, COUNT(*) AS orders
  FROM orders
  GROUP BY order_date
)
SELECT order_date, orders,
       ROW_NUMBER() OVER (ORDER BY orders DESC) AS row_num,
       RANK()       OVER (ORDER BY orders DESC) AS rnk,
       DENSE_RANK() OVER (ORDER BY orders DESC) AS dense_rnk
FROM daily
ORDER BY orders DESC, order_date
LIMIT 12;
```

Then practise [ranking within each city](#/sql?ex=rank-per-city) and [keeping the latest row per key](#/sql?ex=dedup-latest).

Say it like this: "I will use a LEFT JOIN because we want every customer, even those with no orders."

## 14.4 Writing safely: overwrite, MERGE or insert (Core)

Pipelines get retried and backfills run old dates again. How a job writes its output decides whether a second run fixes things or doubles them. Expect this in every design round.

| What changes | Write pattern | Why it is safe |
|---|---|---|
| A whole day is rebuilt | Overwrite that day's partition | Running it twice gives the same table |
| Single rows change after landing (status updates, CDC events) | `MERGE` on the key: update if it exists, insert if not | The key decides, not the run count |
| Only new events arrive | Insert with a key you check, or dedup with `ROW_NUMBER` afterwards | Repeats are detected |
| Never | A plain `INSERT INTO` with nothing cleared first | Every retry adds the same rows again: a dashboard showing twice the real revenue |

```sim
retry-trap
```

See the same failure in a full pipeline: [a retried append doubles the rows](#/sandbox?preset=cs-cloudflare).

Say it like this: "Each run overwrites its own date partition, so retries and backfills are safe."

## 14.5 Modeling choices: grain, SCD, star or snowflake (Core)

A modeling round gives you a business and asks for a schema. Start with four decisions.

1. **Grain first.** One sentence: "one row per ___". Every number you store must belong at that level, or sums count it twice.
2. **Fact or dimension.** If you add it up, it is a fact measure. If you filter or group by it, it is a dimension attribute.
3. **Does history matter?** If a customer moves from Mumbai to Bengaluru, should January's orders stay with Mumbai? Then it is Type 2: a new row with dates. If the old value was simply wrong, Type 1 overwrites it.
4. **Star or snowflake?** Star by default, because it means fewer joins. Snowflake one dimension only when it is huge and its parts change on their own.

```sim
grain-fanout
```

## 14.6 Streaming choices: window, delivery, partition key (Advanced)

When an interviewer says "aggregate this stream", name a window type first and justify it.

| Choice | Options | Rule |
|---|---|---|
| Window | Tumbling: fixed blocks. Sliding: overlapping, for "the last 5 minutes". Session: closes after a quiet gap | Pick by the question asked. Sessions need session windows, or one visit is cut in half |
| Delivery guarantee | At-most-once, at-least-once, exactly-once | For money, never at-most-once. Use at-least-once plus an idempotent write keyed on the transaction id. Exactly-once is possible and costs more |
| Partition key | The thing that needs ordering | Same key, same partition, in order. You cannot have more working consumers than partitions |

Always: window by event time, not arrival time. Wait for stragglers with a watermark and allowed lateness. Send very late events to a dead-letter topic for a batch fix later.

```sim
late-events
```

```sim
partitions-consumers
```

On Google Cloud, Pub/Sub carries the events and Dataflow handles windows, watermarks and late data. Managed Service for Apache Kafka is there when a team wants Kafka itself. Put it under load: [the rider map on festival night](#/sandbox?preset=ch-live).

## 14.7 Every interview mistake, by round (Core)

**SQL round** (chapter 3)

| Mistake | Say or do instead |
|---|---|
| `SELECT *` on a wide table | Name the columns: 4 of 50 columns is about 12.5 times less data |
| An aggregate beside a plain column with no `GROUP BY` | Add the `GROUP BY`; some MySQL setups return an arbitrary row instead of an error |
| Filtering a total in `WHERE` | `HAVING` filters groups after grouping. [Practise](#/sql?ex=having-filter) |
| `DISTINCT` to hide extra rows | Fix the join condition that made the duplicates |
| Three levels of nested subqueries, or CTEs named `t1`, `t2` | A chain of CTEs named for the step. [Practise](#/sql?ex=cte-big-days) |
| NULLs in join keys | Check first: `NULL = NULL` is never true, so rows vanish |
| `AVG` on a column with NULLs, expecting zeros | `AVG` skips NULLs; use `COALESCE` if NULL means zero. [Practise](#/sql?ex=avg-null-trap) |
| Guessing when asked to optimise | Start with `EXPLAIN`: a full scan means add an index or a partition filter |

**Pipeline design round** (chapters 4 and 13)

| Mistake | Say or do instead |
|---|---|
| Naming tools before requirements | Restate sources, volume, delay and consumers first |
| No plan for failures | Retries, idempotent tasks, an alert naming the failed task |
| Full load on a 500M-row table | Incremental on `updated_at`; CDC if deletes matter |
| Spark ETL for plain SQL work | ELT with dbt in the warehouse; Spark only for non-SQL logic |
| Monitoring as an afterthought | Row counts, freshness and schema checks as the fifth stage |
| Never saying what you rejected | "I considered CDC, but a daily SLA does not justify a Kafka cluster" |

**Data modeling round** (chapter 5)

| Mistake | Say or do instead |
|---|---|
| One flat table with 100 columns | Star schema: facts plus shared dimensions |
| Order total repeated on every item row | Store item amounts; get order totals with `SUM` |
| No date dimension | `dim_date` with weekday, quarter, holidays, fiscal periods |
| Type 1 on city | Type 2 for anything reports group by |
| Daily summaries and single sales in one fact table | Separate fact tables, one grain each |

## 14.8 Tips that win small marks (Foundation)

- **Open with a numbered plan.** "I will walk through five stages: ingest, store, transform, serve, monitor" tells the interviewer your answer is structured before you start.
- **Let the interviewer help you.** In SQL rounds, say the plan before writing; thirty lines in silence gives them no chance to follow or hint.
- **Watch the clock.** A 45-minute design round is 5 needs, 5 sketch, 25 stages, 5 quality, 5 trade-offs, not 20 minutes on ingestion.
- **Say what a query costs.** "This scans the orders table twice, once in the CTE and once in the join." Awareness is enough.

```sim
scan-cost
```

- **"Real-time" is a question, not an answer.** In business talk it usually means "faster than once a day". Ask for the delay before choosing streaming.
- **Partitioning and small files go together.** After "partition by date", add "and I would control file sizes so we do not get thousands of tiny files".
- **Restricted data has its own rulebooks.** Card numbers fall under PCI-DSS and US health records under HIPAA.
- **Quote storage prices per month.** Object-storage prices are per GB per month, so 7 TB at about $0.023 per GB is about $161 a month.
- **Go deep on one cloud and translate the rest.** S3 is Cloud Storage, EMR is Dataproc, Redshift is BigQuery, Kinesis is Pub/Sub.

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| Analytics on the live app database | Big queries slow the app | Copy the data out; analysts query the warehouse |
| "A data lake with ACID" | That has a name | A lakehouse: Iceberg or Delta on top of the lake |
| CSV or JSON for analytics | Slow to scan, no enforced types | Land raw, convert to Parquet with Snappy; Avro for streaming messages |
| Shuffle join with a tiny table | Moves the big table for nothing | Broadcast the small table |
| 200 tiny output files | Every file costs a listing and an open | Coalesce to files of 128 MB to 1 GB |
| One Kafka partition | No parallelism | Size partitions to throughput, for example 12 |
| "I'd use a data warehouse" with no name or reason | Nothing to assess | "BigQuery, because it is serverless and we are on Google Cloud", plus one alternative |
| "The pipeline succeeded" as the only check | A wrong currency keeps the row count and breaks every value | Row counts, schema, dbt tests, freshness, volume and business-rule checks that stop the run and alert |
| Designing before classifying | Protection gets bolted on | Classify first: public, internal, confidential, restricted |
| "We did..." with no numbers | Your part is invisible | "I" for your part, a number for the result, and the obstacle you solved |

## Revise in 60 seconds

- Five beats: restate, decide, tool + because, what you rejected, risks + trade-off.
- Nine decisions in order: requirements, storage, format, ingestion, ETL or ELT, batch or stream, model, quality, security.
- Joins: stop at the first yes. INNER, LEFT, FULL OUTER. Never RIGHT.
- Ranking: `ROW_NUMBER` for one per group, `RANK` with gaps, `DENSE_RANK` without.
- Writes: whole day, overwrite; single rows, `MERGE`; new events, insert with a dedup key; never a blind `INSERT`.
- Modeling: grain sentence first; Type 2 when history matters; star by default.
- Streaming: window by need; at-least-once plus dedup for money; key by the thing that needs order; event time and a watermark always.
- Every mistake shares one root: a choice made without saying why, or without saying what happens when it breaks.

## Practice

<details><summary>An interviewer says "we need this dashboard in real time". What do you say first?</summary>

Ask for the delay: "What is the longest delay between an order and the dashboard that is still useful?" If minutes are fine, recommend micro-batch. Only sub-second needs such as fraud blocking justify streaming.

</details>

<details><summary>Give the five-beat answer for loading 500K product reviews a day from a REST API.</summary>

Restate: "500K JSON reviews a day from an API; analysts need them next morning." Decide: daily batch, ELT. Tool: "Land raw JSON in object storage, convert to Parquet, load into the warehouse and model with dbt, because every transform is SQL." Rejected: "Streaming, but nobody reads reviews by the second." Risks: "Each run overwrites its date partition, so retries are safe; schema drift in the API is caught by a schema check."

</details>

<details><summary>A rerun of yesterday's job doubled revenue. What went wrong and what is the fix?</summary>

The job appended with a plain `INSERT INTO`, so the rerun added the same rows again. Overwrite yesterday's partition (or `MERGE` on `order_id`), then re-run that date. Add a uniqueness test on `order_id` so it cannot happen silently again.

</details>

<details><summary>A customer moved from Mumbai to Bengaluru and the revenue-by-city report for January changed. Why?</summary>

City was stored as Type 1, so the update overwrote it and January's orders moved to Bengaluru. Use SCD Type 2 on city: a new row with `valid_from` and `valid_to`, so old orders keep pointing at the Mumbai row.

</details>

<details><summary>Which window for "average session length on the app"?</summary>

Session windows with an inactivity gap, for example 30 minutes. Tumbling windows would cut a visit that crosses a window edge into two half-sessions.

</details>

<details><summary>Name three mistakes from three different rounds and the fix for each.</summary>

SQL: `DISTINCT` to hide duplicates; fix the join. Design: no idempotency; partition overwrite or `MERGE`. Modeling: no grain sentence; say "one row per ___" first. Any three from 14.7 work.

</details>

## Next

Order 9137 has reached the end of its journey, and so have you. Go back to Start here for the big picture, then use this chapter as your last read before each interview. Between interviews, keep the habit small: one SQL exercise a day and one sandbox challenge a week.
