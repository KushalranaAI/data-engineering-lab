---
chapter: 8
title: Batch or streaming?
question: For each QuickBite need, do we use batch, micro-batch or streaming, and how do we defend the choice?
oneLine: The maximum acceptable delay decides the processing model (hours means batch, minutes means micro-batch, seconds means streaming), and most real platforms run all three from one event log.
minutes: 13
---

Order 9137, Priya's paneer wrap, can now travel two ways. Chapter 6 gave it a cheap, simple batch path that runs at night. Chapter 7 gave it a fast, complicated streaming path that runs all day. This chapter answers the question that sits on every arrow of the platform: for each thing QuickBite needs, which path do we use, and how do we justify it?

## In everyday life

Think of getting from Pune to Delhi. The train is cheap and fine if arriving tomorrow is good enough. The flight is fast and costs several times more. You pay for the flight only when being late actually hurts, such as a wedding that starts tonight. Batch is the train and streaming is the flight.

## 8.1 The one question (Foundation)

"Batch or streaming?" is never answered with "streaming, because it is modern". It starts with one question back: **what is the maximum acceptable delay?**

| Tier | Data is this old | QuickBite example | Monthly compute, 10 million events a day |
|---|---|---|---|
| Batch | Hours to next day | Daily revenue, ML training | about $200 to $500 |
| Micro-batch | Minutes | "Today's orders" operations screen | about $800 to $2,000 |
| Streaming | Seconds or less | Fraud holds, the live rider map | about $3,000 to $8,000 |

The dollar figures are illustrative and vary by cloud. The ratio is the point: streaming costs roughly 10 to 20 times as much as batch for the same output. A daily job runs for 30 to 60 minutes and the cluster disappears. A stream runs 24 hours a day. The only thing the extra money buys is freshness.

Move the freshness target and watch the bill follow it:

```sim
batch-vs-stream-cost
```

Then see a team that skipped the question. [Open the streaming pipeline built for a daily report](#/sandbox?preset=overkill) and read the Guide's warning about freshness nobody uses.

## 8.2 The bill, line by line (Advanced)

One workload priced item by item: 1 million events an hour, 500 bytes each, about 12 GB a day. Every design also pays about $100 for Kafka and $8 for storage. All prices are illustrative.

| Design | Compute | Total a month | Versus batch |
|---|---|---|---|
| Hourly batch | 10 spot machines at about $0.05 an hour, 5 minutes each hour: about $30 | about $138 | 1x |
| Flink streaming | 6 workers and 1 coordinator, always on: about $900 | about $1,012 | about 7x |
| Micro-batch every minute | 10 regular machines kept on: about $1,382 | about $1,490 | about 11x |

The surprise is the last row: a one-minute micro-batch can cost more than true streaming, because Spark keeps a bigger cluster busy all day. Batch is cheap because it can use spot machines (spare capacity sold cheaply, which can be taken back) and can shut down.

The premium is worth paying when fresh data is worth more than the bill. A fraud check that stops $50,000 of losses a day easily pays for $1,000 a month. A "live" dashboard opened twice a day does not.

## 8.3 Latency, cost, complexity: pick two (Core)

| | Batch | Micro-batch | Streaming |
|---|---|---|---|
| Latency | Hours | Minutes | Seconds or less |
| Cost | Lowest, runs briefly | Moderate | Highest, always on |
| Complexity | Lowest: bounded data | Moderate | Highest: state, ordering, late data |
| When it fails | Re-run the job | Re-run the micro-batch | Checkpoints, rebuilt state, offsets |

Streaming's hidden price is the list from chapter 7: out-of-order events, late data, state in memory, exactly-once coordination and timing bugs that are hard to reproduce. Batch has none of these. Reaching for streaming because it sounds impressive is over-engineering.

## 8.4 When each one is right (Foundation)

Batch is the default. If nobody looks at the output until the next business day, it is batch.

| Batch use | Why the delay is fine |
|---|---|
| Daily revenue report | Read at 9 AM; nobody checks at 3 AM |
| Monthly financial close | Accounting runs monthly |
| ML model training | Train on yesterday, deploy today |
| Backfills | Re-running history has no deadline |

Streaming is right only when delay causes real harm: money lost, safety at risk, or users clearly let down.

| Streaming use | What delay costs |
|---|---|
| Fraud detection | The payment completes and the money is gone |
| Live order tracking | Frustration and support calls |
| Surge pricing | Price no longer matches demand |

Compare the two. [The nightly revenue pipeline](#/sandbox?preset=nightly) is cheap and a day old. [The live tracking pipeline](#/sandbox?preset=live) is seconds old: read its freshness, then its monthly cost. When you choose streaming, state the requirement: "Each payment must be checked within 2 seconds. An hourly batch would let fraud complete for up to 59 minutes."

## 8.5 Micro-batch: the middle ground (Core)

Micro-batch processes a small batch every few minutes. Spark Structured Streaming works this way: the same DataFrame code as a batch job, plus a trigger such as `trigger(processingTime="1 minute")`.

| The business says | Model | Why |
|---|---|---|
| "Show today's sales every 10 minutes" | Micro-batch | Minutes are fine |
| "Detect an unusual login within 5 seconds" | Streaming | Seconds are required |
| "Near-real-time inventory updates" | Micro-batch | "Near real-time" usually means minutes |

In business conversations "real-time" rarely means under a second. It usually means "faster than once a day", so ask. Micro-batch's biggest advantage is people: a team already running Spark gets fresher data without learning Flink. It falls short below about a second, because the trigger interval is a floor, and on session windows and complex event-time logic.

## 8.6 Hybrid, Lambda and Kappa (Advanced)

Most real platforms do not pick one model. Each part gets the model that fits its delay.

```flow
title: One event log, three speeds
Seconds | Kafka: order and GPS events -> Flink -> Redis -> Rider map, fraud holds
Minutes | Kafka -> Micro-batch: every 10 minutes -> Ops screen
Nightly | Kafka -> Lake: raw Parquet -> Spark: nightly -> Warehouse -> Revenue, payouts
```

[Open the hybrid design](#/sandbox?preset=hybrid) and compare the freshness of its two dashboards. Then delete the live path and see how much of the bill it was.

**Lambda** runs a batch layer and a speed layer side by side. For daily active users, the batch layer computes yesterday's exact number at 2 AM, after removing duplicates and late events. The speed layer estimates today's number live with HyperLogLog, a low-memory counting technique that is off by about 2%. Tomorrow's batch run replaces the estimate. The catch: the same logic lives in two codebases that must agree.

**Kappa** removes the second codebase. Everything is a stream, and to fix history you replay the log.

```flow
title: Kappa reprocessing, replay the log through fixed code and then switch
Live | Event log: 90 days kept -> Job v1: has the bug -> Old table -> Dashboard
Replay | Event log: from 3 months back -> Job v2: bug fixed -> New table -> Switch dashboard
```

Jay Kreps, who proposed this recipe, named its costs: the log must be retained as far back as you want to reprocess, and the output briefly needs twice the storage ([Questioning the Lambda Architecture](https://www.oreilly.com/radar/questioning-the-lambda-architecture/)). The retention is large: 1 million events a second at 500 bytes for 90 days is about 3.9 PB. Uber describes backfilling nine days of data, roughly 10 TB, by reading history from Hive with the same streaming code ([Uber Engineering](https://www.uber.com/blog/kappa-architecture-data-stream-processing/)).

| | Lambda | Kappa |
|---|---|---|
| Codebases | Two | One |
| Fixing history | Re-run the batch job | Replay the log |
| Log retention | Short is fine | Long and costly |
| Big joins, ML training | Easy in the batch layer | Hard or impractical |

The pragmatic position: one streaming codebase, plus batch jobs only for work that does not fit streaming.

## 8.7 The decision, and a worked example (Core)

```flow
title: Start with the delay, then check the harm
Hours | Ask the maximum delay -> Batch
Minutes | Ask the maximum delay -> Micro-batch
Seconds | Ask the maximum delay -> Does delay cost money or safety? -> Yes: streaming. No: micro-batch
```

When unsure, default to batch and add streaming later for the parts that need it. Decide per component, not for the whole system.

QuickBite Mart, a grocery arm, needs three things. Costs are illustrative.

| Need | Requirement | Design | About a month |
|---|---|---|---|
| Stock counts everywhere | Within 5 seconds; an oversold item costs about $50 | Streaming: Kafka, Flink, Redis | $1,000 |
| Daily sales report | Ready for a 7 AM meeting | Batch: 2 AM Spark job | $150 |
| Recommendations | Refreshed hourly | Batch: hourly job | $300 |

The total is about $1,450. A hundred oversells a day would cost $5,000 a day, so the streaming lane pays for itself. Streaming everything would cost about $3,000; batching everything breaks the 5-second promise.

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| "Streaming, because it's better" | Costlier and more complex for the same result | "Streaming only where the delay requirement demands it" |
| Kafka and Flink for a daily report | It is read at 9 AM either way | "A Spark batch at 2 AM, ready by 7 AM" |
| Streaming for "near real-time" | That usually means minutes | "What delay is acceptable? If minutes, micro-batch" |
| One model for the whole platform | Consumers need different freshness | "Streaming for operations, batch for analytics, one source" |
| No cost in the answer | The choice can change the bill tenfold | "About $140 batch against $1,000 streaming, worth it because fraud checks save far more" |
| "Micro-batch is real-time" | Its trigger interval is a floor | "Below a second needs Flink or Kafka Streams" |

## Revise in 60 seconds

- First question: what is the maximum acceptable delay?
- Hours is batch, minutes is micro-batch, seconds is streaming.
- Streaming costs roughly 10 to 20 times batch for identical output.
- Latency, cost, complexity: pick two.
- Business "real-time" usually means minutes.
- Hybrid is normal: one Kafka source, several lanes.
- Lambda is batch plus speed layers (two codebases); Kappa is stream only and replays the log.
- Unsure? Batch. Decide per component.

## Practice

<details><summary>Restaurant partners want their earnings page updated "in real time". What do you ask, and what do you likely build?</summary>

Ask the acceptable delay. Partners rarely need seconds, so a refresh every 10 to 15 minutes is enough: micro-batch. The payouts themselves stay a daily batch.

</details>

<details><summary>Classify: (a) rider ETA on the customer's screen, (b) weekly cuisine trends, (c) an operations dashboard refreshed every few minutes, (d) blocking a stolen account's login within 3 seconds.</summary>

(a) streaming, (b) batch, (c) micro-batch, (d) streaming.

</details>

<details><summary>What is the difference between Lambda and Kappa?</summary>

Lambda runs a batch layer and a speed layer in parallel and merges them when serving, so the logic exists twice. Kappa uses only streaming and recomputes history by replaying the event log through one codebase.

</details>

<details><summary>Six months after you built a Kappa system, data science wants to train on two years of history. What now?</summary>

Replaying two years through the stream processor is impractical, because of retention and replay speed. Add a targeted batch path: land events in the lake and train with Spark or the warehouse.

</details>

<details><summary>Your daily pipeline is 24 hours stale and product asks for "real-time analytics". How do you respond?</summary>

Ask which metrics and what delay. If 5 minutes is fine, use micro-batch. If a few metrics truly need seconds, add a streaming path for just those and keep batch for the rest. State the cost of each option.

</details>

## Next

Order 9137 can now move at any speed, and we know how to choose the speed. But the tool names are piling up: Fivetran, Kafka, S3, Spark, dbt, Snowflake, Airflow, Looker. Chapter 9 lays them out layer by layer, so each name has one job.
