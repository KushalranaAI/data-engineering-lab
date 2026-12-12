---
chapter: 7
title: Stream processing
question: How do we handle each order the moment it happens?
oneLine: Streaming processes an endless flow of events as they arrive, with Kafka storing and delivering them and a stream processor computing on them in windows, and you must design for duplicates and late arrivals.
minutes: 16
---

Chapter 6 processed yesterday's orders in one cheap nightly run. Some QuickBite questions cannot wait until tomorrow. Where is Priya's rider right now? Is this card stolen? Did the kitchen get order 9137? This chapter answers: how do we process data that never stops arriving, within seconds?

## In everyday life

Batch is reading the day's newspaper the next morning. Streaming is a live cricket scorecard, where every ball updates the score at once. The scorer cannot wait for the match to end, so the score is kept per over. Now and then a ball is reported late, and the scorer needs a rule for whether it still counts in its over.

## 7.1 When streaming is the right answer (Foundation)

**Streaming** handles an **unbounded** flow of data, one with no natural end. The pipeline runs all the time and handles each event within seconds or milliseconds.

| Choose streaming when | Choose batch when |
| --- | --- |
| Fraud must be blocked before the payment settles | The report is read once a day |
| An alert must fire the moment a server goes down | The work joins full history across big tables |
| A screen must show live rider positions and ETAs | Nobody would notice fresher data |

Streaming is not better than batch. It is more complex, runs 24 hours a day and is harder to debug. The only reason to choose it is a latency requirement, so ask for that first. "Real-time" hides three different needs:

| They mean | Example | Tool |
| --- | --- | --- |
| Under a second | Block a fraudulent card payment | True streaming: Flink, Kafka Streams, Dataflow |
| Under a minute | Live order dashboard, inventory | Streaming or micro-batch (Spark Structured Streaming) |
| Within a few minutes | "Fresh" analytics | A batch job every 5 to 15 minutes |

[Open "streaming for a daily report"](#/sandbox?preset=overkill) to see what the wrong choice costs each month.

## 7.2 Events and event-driven design (Foundation)

An **event** is a record of something that happened: "Order 9137 was placed for 249 at 20:14:07." "Rider 3301 was at 19.0760, 72.8777 at 20:21:10."

| Property | Meaning | Example |
| --- | --- | --- |
| Immutable | Never changed once written | "Order cancelled" is a new event, not an edit of "order placed" |
| Timestamped | Carries **event time** (when it happened) and gets a **processing time** (when the system received it) | Happened 20:14:07, received 20:14:08 |
| Self-contained | Has everything needed to understand it | user_id, item, amount, time and device in one record |

```flow
title: Direct calls couple services; events through a log do not
Direct calls | Order service -> Calls payment, kitchen, analytics and waits -> Kitchen down: placing an order fails
Events | Order service -> order-events topic -> Payment, kitchen, analytics read on their own -> Rewards joins later: no change upstream
```

The producer does not know who listens, and each consumer works at its own speed. Jay Kreps's "The Log" describes the effect: a central log turns a pipeline for every source-and-destination pair into one connection per system ([The Log](https://www.linkedin.com/blog/engineering/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying)).

## 7.3 Kafka: the event log (Core)

**Apache Kafka** is a durable, distributed, append-only log. Producers add events to the end, and consumers read at their own pace. Events stay on disk (7 days by default, configurable), so a consumer can replay old events.

| Term | Meaning |
| --- | --- |
| Topic | A named stream of events: `order-events`, `payments`, `rider-locations` |
| Partition | A slice of a topic, so several machines work in parallel. Events are ordered inside one partition, not across partitions |
| Offset | An event's position number in its partition |
| Broker | A Kafka server. Each partition has a leader broker plus replicas that take over if it dies |
| Key | Kafka hashes the key to choose the partition, so all of user 4821's events land in one partition, in order |

[Click the event log in the live tracking design](#/sandbox?preset=live&select=log) to see its partitions and retention.

Kafka is a log, not a queue. A **queue** hands each message to one worker and deletes it once the worker confirms. A **log** keeps events, and each group of readers holds its own offset. Fix a bug, move the offset back, and last week is processed again.

| | Kafka | RabbitMQ | AWS SQS | Google Pub/Sub |
| --- | --- | --- | --- | --- |
| Model | Log, kept | Deletes after confirmation | Managed queue | Managed, log-like |
| Replay | Yes, reset the offset | No | No | Yes, seek to a time |

Data pipelines want a log. Handing out tasks wants a queue. On Google Cloud, Pub/Sub is the default and Managed Service for Apache Kafka exists for teams that need Kafka itself.

The key sets both order and balance. A key with few values, such as country, makes a **hot partition**: if 40% of orders come from one country, one partition carries 40% of the traffic. A key unique per event spreads load and gives no useful order. Choose the thing you process by: user_id, order_id, card_id. Discord met the storage version of this: its message store was partitioned by channel, and very busy channels produced hot partitions ([How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages)). In the live design, run the incident "One key goes hot" to see why more partitions do not help.

## 7.4 Consumer groups and sizing for the peak (Core)

A consumer reads from partitions and **commits** its offset after processing, then resumes from that offset on restart. Consumers that share work form a **consumer group**: Kafka gives each partition to exactly one consumer in the group. Another group reads the same topic with its own offsets, so live tracking and the lake loader do not interfere.

```sim
partitions-consumers
```

The scaling rule: the most useful consumers in a group equals the number of partitions. With 6 partitions, 3 consumers take 2 each, 6 take 1 each, and with 8, two sit idle. When a consumer joins or leaves, Kafka reassigns partitions (a **rebalance**), which pauses reading.

Size for the peak on day one. Assume one consumer handles about 8,400 events a second:

| Traffic | Per partition (12) | Consumers | Result |
| --- | --- | --- | --- |
| 50,000 a second | About 4,200 | 3 | 16,800 each, twice capacity; lag grows |
| 50,000 a second | About 4,200 | 8 | Comfortable |
| 200,000 a second | About 16,700 | 12, the maximum | Each 2 times overloaded; a 13th cannot help |

Create the topic with 24 to 48 partitions instead. Adding them later changes which partition each key goes to and breaks per-key order for data in flight. [Click the stream processor in the live design](#/sandbox?preset=live&select=flink), run "Traffic goes 4x" and fix the lag without overspending.

## 7.5 Delivery guarantees (Core)

Consumers crash and networks drop. The **delivery guarantee** decides what happens to an event when they do.

```flow
title: One payment event through a crash
At-most-once | Commit offset -> Crash -> Restart after the event: lost for good
At-least-once | Process -> Crash before commit -> Read and processed again: a duplicate
Exactly-once | Process and commit in one transaction -> Crash -> Both happened or neither
```

| Guarantee | Settings behind it | Use for |
| --- | --- | --- |
| At-most-once | Producer `acks=0`; consumer commits, then processes | Debug logs, rough metrics |
| At-least-once | Producer `acks=all` with retries; consumer processes, then commits | The usual choice, with idempotent writes |
| Exactly-once | Idempotent producer plus Kafka transactions | Billing; it holds only inside Kafka, topic to topic |

The moment a job writes to Postgres, Redis or a warehouse, Kafka's exactly-once no longer covers it. So the standard design is at-least-once plus an **idempotent** write, one that is safe to repeat (Chapter 4):

```sql
INSERT INTO processed_events (event_id, user_id, amount, processed_at)
VALUES (%s, %s, %s, NOW())
ON CONFLICT (event_id) DO NOTHING;  -- a replayed event is ignored
```

The practice `events` table contains duplicates on purpose. Count them:

```sql run
SELECT COUNT(*) AS rows_received,
       COUNT(DISTINCT event_id) AS distinct_events,
       COUNT(*) - COUNT(DISTINCT event_id) AS duplicates
FROM events;
```

Then remove them in the [dedup exercise](#/sql?ex=dedup-latest). Real systems do the same. Segment deduplicates by message id within a window of about four weeks and found about 0.6% of events in that window were duplicates ([Segment's write-up](https://www.twilio.com/en-us/blog/insights/exactly-once-delivery/)). Uber's ads pipeline uses Flink with Kafka transactions that commit at each checkpoint, set to 2 minutes, and still gives every aggregated record an id for idempotent writes downstream ([Uber's write-up](https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/)).

## 7.6 Windows, late events and watermarks (Advanced)

You cannot compute "total revenue" on a stream that never ends. A **window** cuts the stream into finite pieces.

| Window | Shape | Use for |
| --- | --- | --- |
| Tumbling | Fixed size, no overlap: 8:00 to 8:05, 8:05 to 8:10. Each event is in exactly one | Periodic totals: orders per 5 minutes |
| Sliding | Fixed size, overlapping: a 5-minute window that moves every minute | Rolling metrics: 5-minute rolling average |
| Session | Variable size, closed by a quiet gap | User visits |

A tumbling window is a `GROUP BY` on a rounded-down event time:

```sql run
SELECT date_trunc('hour', CAST(event_time AS TIMESTAMP)) AS window_start,
       COUNT(DISTINCT event_id) AS events
FROM events
GROUP BY window_start
ORDER BY window_start
LIMIT 20;
```

Events do not always arrive in order. Priya's phone loses signal in a lift, and her 8:14:20 tap reaches Kafka at 8:16:05. Has the 8:10 to 8:15 window already published its total?

- The **watermark** is the system's statement "I believe every event before 8:15 has now arrived".
- **Allowed lateness** (say 2 minutes) keeps the window open until 8:17, so Priya's tap is counted.
- An 8:13 event that arrives at 8:18:30 is too late. It is dropped, sent to a **side output** for later reconciliation, or used to publish a corrected result.

```sim
late-events
```

More allowed lateness means more complete results, later, with more windows held in memory. Always window by event time: windowing by arrival time would put a delayed burst into the 8:35 window even though it happened an hour earlier. Google's Dataflow paper frames this as a deliberate trade between correctness, latency and cost, with late data treated as normal ([The Dataflow Model](https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf)).

## 7.7 Schema registry, state and a worked example (Advanced)

Many teams write and read the same topics. If a producer renames `user_id` to `uid`, every consumer breaks, often without an error. A **schema registry** prevents it: the producer registers its schema and gets an id, each event carries only that id plus compact Avro bytes, and the consumer fetches the schema by id to decode. A breaking change is refused at registration.

| Compatibility mode | Rule | Safe example |
| --- | --- | --- |
| Backward | New schema can read old data | Add a field with a default |
| Forward | Old schema can read new data | Remove a field |
| Full | Both | Only changes safe both ways |

[The event log in the two-speed platform](#/sandbox?preset=hybrid&select=log) has its registry switched on. Run "A column is renamed" there and in the live design, and compare.

Counting orders in a window means remembering the count so far. That memory is **state**. It lives on the worker's local disk, and the job saves a **checkpoint** of it with its Kafka offsets every 30 to 60 seconds. After a crash it loads the last checkpoint, rewinds to those offsets and replays, which is why writes must be idempotent. Give all state an expiry (TTL), such as 24 hours for dedup ids, or it grows until the job runs out of memory.

| Engine | How it runs | Pick it when |
| --- | --- | --- |
| Kafka Streams | A library inside your app, no cluster | Kafka in, Kafka out, simple logic |
| Apache Flink | Its own cluster | Big state, complex windows, low latency |
| Spark Structured Streaming | Micro-batches on Spark | The team already runs Spark and seconds are fine |
| Apache Beam on Dataflow | Managed by Google | You want no cluster to run |

AWS's managed Flink is Amazon Managed Service for Apache Flink.

**Worked example.** QuickBite Pay handles 1 million payments a day, about 12 a second and 50 at peak. Fraud must be flagged within 5 seconds, before the payment settles, so a nightly batch would flag it after the money is gone.

```flow
title: Fraud flagged before the payment settles
Payments: Avro events -> Topic payments: 12 partitions, key user_id -> Flink: state per user -> Rules checked on every payment -> Topic fraud-alerts -> Dashboard and payment hold
```

The key is user_id because every rule is per user: an amount over 3 times the user's average, a different city within 10 minutes, more than 5 payments in 60 seconds. Delivery is at-least-once with an upsert keyed by `transaction_id`, so a restart cannot create two alerts. At 10,000 payments a second, size first: 64 partitions keyed by card_id is about 156 a second each, and state for 100 million cards at about 200 bytes is about 20 GB. Never call an outside API for each event: at 10 ms a call, one thread manages 100 events a second.

Now build it: [a rider map that survives festival night](#/sandbox?preset=ch-live).

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
| --- | --- | --- |
| Streaming for a daily report | Runs 24 hours a day for a report read once a morning | Batch at 3 AM |
| At-most-once for payments | A crash loses transactions for good | Process, then commit; upsert by transaction_id |
| One partition for a busy topic | One consumer at most, so no way to scale | Size partitions for peak throughput, with room to grow |
| Windowing by processing time, with no plan for late events | Delayed events land in the wrong window | Event time, a watermark, allowed lateness and a side output |
| State with no expiry | Grows for months, then the job runs out of memory | A TTL on all state; estimate its size; checkpoint it |
| Calling an API or database for every event | 10 ms a call caps a thread at 100 events a second | Async calls, or local state refreshed now and then |

## Revise in 60 seconds

- Streaming is unbounded data, seconds of latency and a cost that runs all day. Use it only when latency demands it.
- Events are immutable, timestamped (event time and processing time) and self-contained.
- Kafka: topics split into partitions (parallelism, order within one), offsets mark position. Same key means same partition and order kept.
- Log or queue: Kafka and Pub/Sub keep events and let many groups replay; RabbitMQ and SQS hand each message to one worker and delete it.
- Consumer groups: maximum consumers equals partitions, so size partitions for the peak. Low-cardinality keys make hot partitions.
- Delivery: at-most-once loses, at-least-once duplicates, exactly-once holds only inside Kafka. The default is at-least-once with idempotent writes.
- Windows: tumbling (periodic), sliding (rolling), session (visits). Window by event time. Watermark plus allowed lateness; side output for very late events.
- Schema registry with Avro; backward compatibility means adding fields with defaults.
- State lives locally, is checkpointed with offsets and always has a TTL.

## Practice

<details><summary>A topic has 4 partitions and your consumer group has 6 consumers. What happens, and how would you get more parallelism?</summary>

Only 4 consumers get a partition and 2 sit idle. To scale further you need more partitions, which is best planned when the topic is created.

</details>

<details><summary>Which window: (a) orders per minute on an operations screen, (b) a 10-minute rolling error count, (c) average time a user spends per app visit?</summary>

(a) tumbling, (b) sliding, (c) session.

</details>

<details><summary>You see duplicate rows in your streaming output. Walk through the diagnosis.</summary>

This is at-least-once delivery. A consumer processed events and crashed before committing offsets, or restored a checkpoint, so they were processed again. Confirm by finding the same event_id twice with close timestamps around a restart. Fix with an idempotent write (an upsert, or `ON CONFLICT DO NOTHING` on event_id) or a dedup step with a TTL.

</details>

<details><summary>What is a watermark, and what does allowed lateness add?</summary>

A watermark is the system's estimate that all events before time T have arrived. When it passes a window's end, the window is complete. Allowed lateness keeps the window open a bit longer to include stragglers, at the cost of later results and more memory.

</details>

<details><summary>A producer team wants to rename a field. What stops consumers from breaking?</summary>

A schema registry with a compatibility mode such as backward. The rename fails the check and is refused. The safe path is to add a new field with a default and retire the old one later.

</details>

## Next

We now have two engines: cheap, simple batch from Chapter 6 and fast, complex streaming from this chapter. QuickBite uses both, and choosing wrongly costs either money or customers. Chapter 8 gives the decision framework: latency tiers, micro-batch as the middle ground, and the Lambda and Kappa architectures that combine the two.
