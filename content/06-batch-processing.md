---
chapter: 6
title: Batch processing
question: How do we process millions of orders at once, quickly and cheaply?
oneLine: Batch processing handles a bounded chunk of data in one run, Spark spreads that run across many machines, and every speed trick is about reading less data and moving less of it between machines.
minutes: 16
---

Chapter 5 drew the target: `fact_order_items` surrounded by dimensions. Something has to fill it. When yesterday's data is a few thousand rows, SQL in the warehouse is enough. When it is 50 million rows a day, with order 9137 somewhere among them as Parquet in the lake, one machine is too slow. This chapter answers: how do we process huge, fixed chunks of data quickly and cheaply?

## In everyday life

Think of counting 50,000 ballots after a festival vote. One person counting alone takes days. So you give each of 50 helpers a pile and they sort their own ballots by candidate. Then all the votes for each candidate are carried to one table, and each table adds up its candidate. Sorting and adding are quick because everyone works at once. The walking between tables is the slow part.

## 6.1 What batch is, and when to choose it (Foundation)

**Batch processing** takes a **bounded** dataset, one with a clear start and end such as all of yesterday's orders, and processes it as one unit. Most production data engineering is batch: daily loads, nightly transforms, weekly reports.

| Choose batch when | Do not choose batch when |
| --- | --- |
| Results can be minutes to hours old | Something must happen within seconds |
| The data has natural boundaries (hour, day, week) | A fraudulent payment must be blocked before it completes |
| The work is big joins and totals over many rows | A rider's live location must be shown (Chapter 7) |
| The answer needs complete data, such as an exact percentile | |

The reason is on the bill. For the same amount of data, a daily batch cluster wakes at 3 AM, works for about 30 minutes and shuts down. An hourly run does that 24 times. A streaming cluster stays on all 24 hours.

```sim
batch-vs-stream-cost
```

So the default is batch unless a latency requirement rules it out. Before choosing, ask: "What is the longest acceptable delay between the event and the result?" "Next morning" means batch. "Within seconds" means streaming. [Open the nightly pipeline](#/sandbox?preset=nightly) and read its freshness and monthly cost in the top bar.

## 6.2 MapReduce: the mental model (Foundation)

You may never use Hadoop, but **MapReduce** explains how every distributed engine works and why some steps are expensive. Count QuickBite orders per city with the data split across three workers:

```flow
title: Counting orders per city on three workers
Map | Each worker reads its own chunk -> Emits (city, 1) per order: fully parallel
Shuffle | Same city must meet on one machine -> Pairs cross the network: the slow part
Reduce | Each city's values are added -> Pune 3, Delhi 2, Mumbai 1
```

The **shuffle** is the slowest phase because the network is far slower than memory. A `GROUP BY` does exactly this: map, shuffle by the group key, reduce.

```sql run
SELECT c.city, COUNT(*) AS orders
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
GROUP BY c.city
ORDER BY orders DESC;
```

Now put numbers on it. QuickBite has 1 TB of web logs, about 10 billion lines, on 100 workers, and wants page views per URL.

| | Pairs sent to the shuffle | Data crossing the network |
| --- | --- | --- |
| No combiner | 10 billion (url, 1) pairs | 200 to 500 GB |
| With a combiner | About 100 million partial counts | 2 to 5 GB |

A **combiner** adds up the counts on each worker before anything is sent, cutting the shuffle by about 99%. Spark does this on `groupBy().sum()` and `count()` and calls it partial aggregation. Aggregate as early as possible, before the shuffle.

## 6.3 Apache Spark (Core)

**Spark** processes huge datasets across a cluster while you write code as if it were one table on one machine. It replaced Hadoop MapReduce mainly because it keeps data in memory between steps instead of writing to disk after each one.

| Part | Job |
| --- | --- |
| Driver | Runs your program, builds the plan, splits it into tasks. One per application |
| Executors | Worker processes on separate machines that do the work in parallel |
| Partitions | Slices of the dataset and the unit of parallelism. One task per partition |
| Storage | Not part of Spark. It reads from the lake, works in memory and writes back |

```python
daily_revenue = (
    spark.read.parquet("s3://quickbite-lake/orders/")
    .filter(col("order_date") == "2026-10-01")      # partition pruning (6.4)
    .groupBy("category")
    .agg(spark_sum("amount").alias("total_revenue"))
)
daily_revenue.write.mode("overwrite").parquet(       # idempotent (Chapter 4)
    "s3://quickbite-lake/output/daily_revenue/date=2026-10-01/")
```

What happens between that code and a finished job:

```flow
title: From code to work
Lazy code: nothing runs until write() or count() -> Optimizer: prunes columns, pushes filters down, picks joins -> Stages: the plan is cut at every shuffle -> Tasks: one per partition, run in waves
```

Fewer shuffles means fewer stages and a faster job. Aim for 128 to 256 MB per partition: 100 GB at 200 MB each is 500 partitions, or 5 waves on 100 cores. Tiny partitions lose to scheduling overhead, and partitions over 1 GB run executors out of memory. `repartition(n)` is a full shuffle that can rebalance; `coalesce(n)` only merges partitions, with no shuffle.

| Engine | What makes it different | When used |
| --- | --- | --- |
| Apache Spark | General engine, in-memory | The default for batch |
| Apache Flink | Streaming-first | When streaming is the main job |
| Trino | Interactive SQL on the lake | Ad hoc queries, not ETL |
| Warehouse SQL with dbt | No cluster to run | When the logic is SQL; often the simplest |

[Click the batch job in the nightly pipeline](#/sandbox?preset=nightly&select=job) to see its executors, its write mode and its cost.

## 6.4 Partitioning: read only what you need (Core)

**Partitioning** stores data in folders named after a column's values, such as one folder per date. Two skips follow from it.

| Skip | How it works | What it saves |
| --- | --- | --- |
| Partition pruning | The engine reads folder names only, so a filter on `order_date` skips every other folder without opening a file | A year of orders is 10 TB; one day is about 27 GB |
| Predicate pushdown | Each Parquet row group stores the min and max of every column, so groups that cannot match are skipped | Row groups whose max amount is under 1,000 never leave disk |

```sim
parquet-pruning
```

Pick a partition column that appears in almost every `WHERE`, has few distinct values and spreads data evenly: date, region, event type. Never `user_id` or `order_id`, because millions of folders of tiny files are worse than no partitioning (6.6). [Click the lake in the nightly pipeline](#/sandbox?preset=nightly&select=lake) and turn its date partitioning off to see what the job has to read.

## 6.5 Joins at scale: broadcast, shuffle and skew (Core)

Joining is where most batch jobs spend their time, because a join usually needs a shuffle.

| | Shuffle join | Broadcast join |
| --- | --- | --- |
| How | Both tables are redistributed by the join key so matching rows meet | The small table is copied whole to every executor |
| What moves | About 2 GB of orders, to meet a 10 MB menu table | Only the 10 MB table |
| Use for | Two large tables | A small side, under about 100 MB |

```sim
shuffle-vs-broadcast
```

Spark broadcasts on its own only below a configurable size, 10 MB by default, so write `orders.join(broadcast(menu_items), "menu_item_id")` instead of relying on it. This is why Chapter 5's star schema suits Spark: facts are huge and dimensions are usually small enough to broadcast.

`groupBy`, a join of two big tables, `distinct`, `repartition` and `orderBy` all shuffle. `filter`, `select`, `coalesce` and a broadcast join do not. At real scale the shuffle machinery becomes the job: Facebook's write-up of one production Spark job describes reading 60 TB of compressed data and performing a 90 TB shuffle and sort ([Apache Spark @Scale](https://engineering.fb.com/2016/08/31/core-infra/apache-spark-scale-a-60-tb-production-use-case/)). Uber moved shuffle off its compute machines' local disks into a remote shuffle service after those disks wore out far ahead of their rated life ([Uber's shuffle as a service](https://www.uber.com/blog/ubers-highly-scalable-and-distributed-shuffle-as-a-service/)).

A shuffle sends every row with the same key to the same task, which hurts when one key is much bigger than the rest. That is **skew**. If Mumbai has 100 times the rows of other cities, one task runs for 2 hours while the others finish in 2 minutes, and the job is only as fast as its slowest task.

```sim
skew-salting
```

**Salting** fixes it in three steps: add a random number from 0 to 9 to the hot key so Mumbai becomes `Mumbai_0` to `Mumbai_9`, aggregate by the salted key across 10 tasks, then aggregate those 10 partial results back by city. You spot skew in the Spark UI as one task taking far longer than the median. Spark 3's adaptive query execution can also split skewed join partitions on its own.

## 6.6 The small files problem (Advanced)

The same data can be fast or slow depending on how many files hold it.

| | 10,000 files of 100 KB | 8 files of 128 MB |
| --- | --- | --- |
| Total | 1 GB | 1 GB |
| Storage calls | 10,000 listings and opens, each a slow API call | 8 |
| Spark tasks | About 10,000, so scheduling can outlast the work | 8 |

Aim for 128 to 512 MB per file. Small files come from streaming writers that flush every few seconds (a file every 30 seconds is 2,880 a day), from over-partitioning, and from 200 executors each writing a sliver of a small output. Fixes: `coalesce(n)` before writing, and for files already written, **compaction**, where Delta Lake's `OPTIMIZE` or Iceberg's rewrite action merges them into large files.

## 6.7 Worked example and the batch bill (Advanced)

QuickBite records 50 million order events a day as Parquet in the lake, partitioned by date, 20 columns each. The menu dimension has 100,000 items, about 10 MB. The dashboard needs revenue by category every morning.

```flow
title: Each step leaves less data to handle
Read one date folder: 2 GB, not 730 GB -> Read 3 of 20 columns: about 300 MB -> Broadcast join the 10 MB menu: no shuffle -> Aggregate: 50M rows to about 100 -> coalesce(2) and overwrite: safe to retry
```

The job runs in a few minutes on 3 small executors for well under a dollar. At 500 GB a day the design holds: 2,000 files of 250 MB make 2,000 tasks, 50 executors with 4 cores run 200 at a time, so the read takes 10 waves.

Five levers decide what batch costs:

| Lever | Why it works |
| --- | --- |
| Spot workers | Spare machines, often 60 to 80% cheaper, that can be taken back. Spark re-runs lost tasks, so workers go on spot and the driver on a regular VM |
| Size to the deadline | 50 executors for 20 minutes cost about half of 200 executors for 5. If the deadline is 6 AM, slower is right |
| Run off-peak | Nightly runs do not compete with dashboards |
| Storage lifecycle | Move data older than 30 days to colder, cheaper storage |
| Only new data | Process today's partition, not all of history |

[Compare the broken first attempt](#/sandbox?preset=naive) with the nightly pipeline, then try the challenge: [cut the bill, keep the numbers](#/sandbox?preset=ch-bill).

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
| --- | --- | --- |
| Read everything, filter later | May read all 365 partitions from storage first | Filter on the partition column at read time and check the plan shows a partition filter |
| Default join for a 10 MB lookup table | Shuffles 2 GB of orders across the network | `broadcast()` tables under about 100 MB, explicitly |
| Ignoring the output file count | 200 shuffle partitions write 200 tiny files for 100 rows | `coalesce(2)`; target 128 to 512 MB files |
| Reprocessing all history every day | 18 billion rows read to get 50M new ones | Process yesterday's partition; backfill when needed |
| Saying nothing about re-runs | Retries append duplicates | Overwrite per partition, or `MERGE` |
| Ignoring a hot key | One task runs 2 hours while the other executors wait | Salt the key and aggregate twice, or turn on adaptive skew handling |
| A big cluster left on all day | Pays for 24 hours to do a few hours of work | Start, run, shut down; spot workers; size to the deadline |

## Revise in 60 seconds

- Batch is bounded data, minutes-to-hours latency, and the cheapest option. It is the default unless seconds matter. Ask the latency question first.
- MapReduce: map (parallel), shuffle (network, slow), reduce. Every optimization is a way to shuffle less.
- Combiner, or partial aggregation: add up on each worker before the shuffle. 10 billion pairs become about 100 million.
- Spark: the driver plans, executors work, partitions are the unit of parallelism. It is compute, not storage.
- Spark is lazy: stages are cut at shuffles, one task per partition. Aim for 128 to 256 MB per partition.
- Partition pruning skips folders; predicate pushdown skips row groups. Partition by date or region, never by ids.
- Broadcast join for a side under about 100 MB; shuffle join for two big tables.
- Skew: one hot key makes one slow task. Salt it and aggregate twice.
- Small files: aim for 128 to 512 MB; coalesce on write, compact afterwards. Cost levers: spot workers, size to the deadline, off-peak, storage lifecycle, only new data.

## Practice

<details><summary>Which MapReduce phase is the most expensive, and what reduces it?</summary>

The shuffle, because data moves across the network. Filtering early, partition pruning, broadcast joins and partial aggregation all cut how much data is shuffled.

</details>

<details><summary>A colleague partitions app events by user_id, with 40 million users. What happens?</summary>

Millions of folders with tiny files. Listing and opening files dominates and jobs slow down badly. Partition by date, perhaps also by event type.

</details>

<details><summary>You join 2 GB of daily orders with a 15 MB restaurants table. Which join and why?</summary>

A broadcast join. Copy the 15 MB table to every executor so the 2 GB orders table never crosses the network. Call `broadcast()` explicitly, because 15 MB is above Spark's default automatic limit.

</details>

<details><summary>An hourly pipeline has written 8,760 files of 2 MB to one folder this year. How do you fix it now and prevent it?</summary>

Now: run compaction (Delta `OPTIMIZE` or Iceberg's rewrite) to merge them into 128 to 512 MB files. Prevent: coalesce the output of each run, or compact on a schedule.

</details>

<details><summary>A 1 TB job takes 3 hours and the deadline allows 2. Where do you look?</summary>

The Spark UI. Look for one task much slower than the rest (skew, so salt it), a huge shuffle (broadcast the small side, filter earlier, drop needless `distinct` and `orderBy`), thousands of tiny input files (compact), or too few partitions for the cores (repartition). Only then add executors.

</details>

<details><summary>Why are spot machines fine for batch but risky for streaming?</summary>

A batch job can lose a worker and re-run its tasks; it still finishes. A streaming job runs all the time, and losing machines interrupts processing and its state.

</details>

## Next

Batch tells QuickBite's managers yesterday's story by 7 AM. But Priya, waiting hungry at 8:14 PM, wants to see her rider moving now, and the fraud team must block a stolen card before the payment completes. Tonight's batch is no use there. Chapter 7 handles data that never stops arriving: stream processing with Kafka and Flink.
