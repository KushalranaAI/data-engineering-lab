VERIFIED CASE-STUDY CATALOGUE FOR A DATA-ENGINEERING LEARNING APP
Research date: 2026-12-12.

How to read this: 35 items whose primary source I opened, then a short "lightly read" list, a "could not verify" list, the product-fact checks, and folklore contradictions.

Verification caveats:
- Most pages were read through a fetch tool that returns a model-written extraction of the page, so quoted numbers are as that extraction reported them.
- For four PDFs I read the extracted text myself: Knight (SEC order), Unity (prepared remarks), CrowdStrike (RCA) and Deutsche Wohnen (Berlin DPA release).
- Spot-check any number before you print it in a lesson.
- "Not stated" means the source I read did not give it.

==================================================
PART 1. VERIFIED ITEMS (35)
==================================================

--- Topic 1: Storage choices ---

1. How Discord Stores Trillions of Messages (Cassandra to ScyllaDB)
- Org / dates: Discord. Cutover May 2022; write-up 6 March 2023 (Bo Ingram).
- Source: https://discord.com/blog/how-discord-stores-trillions-of-messages
- Summary: Messages lived in a Cassandra cluster partitioned by channel and time bucket. Hot partitions from busy channels, compaction backlog and JVM GC pauses caused cascading latency and heavy on-call toil. Discord moved to ScyllaDB (C++, no GC) and put Rust "data services" in front that coalesce identical concurrent requests and route by channel ID. Migration used dual writes plus a Rust migrator after a Spark-based estimate proved too slow; a final stuck range caused by uncompacted tombstones was fixed by compaction.
- Numbers: "12 Cassandra nodes" in 2017; "177 nodes with trillions of messages" by early 2022; "177 Cassandra nodes to just 72 ScyllaDB nodes"; "9 TB" disk per ScyllaDB node vs "average of 4 TB" per Cassandra node; migration estimate "three months" (Spark) vs "nine days" (Rust); "up to 3.2 million per second"; historical fetch p99 "between 40-125ms" to "15ms"; insert p99 "5-70ms" to "5ms". Cost: not stated.
- Lesson: A partition key that follows a skewed real-world entity creates hot partitions that no node count fixes; fix the access pattern as well as the engine.
- Exercise: Give the learner a channel-size distribution and let them pick partition key and bucket size, then replay a "big server" traffic spike and watch p99 on co-located partitions.

2. Why Uber Engineering Switched from Postgres to MySQL
- Org / dates: Uber. Write-up 26 July 2016.
- Source: https://www.uber.com/blog/postgres-to-mysql-migration/
- Summary: Uber's early backend ran on Postgres; newer systems (the Schemaless sharding layer) were built on MySQL/InnoDB. The stated reasons were write amplification (every index points at the physical row location, so a one-field update touches all indexes), a WAL-based physical replication stream that saturated cross-datacentre bandwidth, a 9.2 replication bug that produced duplicate rows on replicas, replica queries killed by MVCC conflicts, painful major-version upgrades, and process-per-connection limits.
- Numbers: a one-field change needs "at least four physical updates"; trouble scaling past "a few hundred active connections"; MySQL handling roughly 10,000 concurrent connections on some instances; largest Postgres replicas had 768 GB of memory; legacy stuck on 9.2 while 9.5 was GA. Cost: not stated.
- Lesson: OLTP engine choice is about storage-engine and replication mechanics under your write pattern, not SQL features.
- Exercise: Simulator where the learner sets number of indexes and update rate and sees WAL volume and replication bandwidth for "physical-pointer index" vs "primary-key-pointer index" designs.

3. Uber's Big Data Platform: 100+ Petabytes with Minute Latency
- Org / dates: Uber. Covers 2014 to 2018; write-up 17 October 2018 (Reza Shiftehfar).
- Source: https://www.uber.com/blog/uber-big-data-platform/
- Summary: Generation 1 was a Vertica warehouse fed by ad hoc ETL with no schema contract; JSON ingestion broke when producers changed and cost forced deletion of old data. Generation 2 was a Hadoop lake with Parquet and a schema service, but it suffered small files pressuring HDFS NameNodes, 24-hour freshness, and snapshot ingestion that rewrote whole datasets. Generation 3 added Hudi upserts and incremental pulls, with Kafka changelogs and Marmaray mini-batches.
- Numbers: Gen 2 snapshot ingestion "over twenty hours" with "over 1,000 Spark executors", re-converting a dataset over 100 TB to absorb roughly 100 GB of new daily data; Gen 3 "over 100 petabytes", 100,000 vcores, 100,000 Presto queries, 10,000 Spark jobs and 20,000 Hive queries per day; latency from 24+ hours to under one hour; ingestion mini-batches every 10 to 15 minutes; over 3,000 raw Hadoop tables as of 2017; target Parquet file size over 1 GB, up from 128 MB.
- Lesson: Warehouse, then lake, then lakehouse-style incremental tables is a sequence of specific pain points (schema contracts, small files, full rewrites), not fashion.
- Exercise: A three-stage architecture game where each stage's failure (schema break, NameNode pressure, 20-hour snapshot) must be diagnosed before the next component unlocks.

4. Hudi: Uber Engineering's Incremental Processing Framework on Hadoop
- Org / dates: Uber. Write-up 11 March 2017 (Prasanna Rajaperumal, Vinoth Chandar).
- Source: https://www.uber.com/blog/hoodie/
- Summary: Uber needed mutations (late-arriving data, compliance deletes) applied to HDFS datasets within minutes, which neither Lambda nor Kappa solved because serving stores had short retention. Hudi adds a commit timeline, Bloom-filter or HBase indexing, a Spark ingest library writing mini-batches, and read-optimised vs real-time views over Parquet plus Avro logs. At publication copy-on-write was in production "for several months" and merge-on-read was still in development.
- Numbers: speed-serving retention "30 to 90 days" or "a few TBs of data"; workloads with "latencies of about 10 minutes"; ingest mini-batches "one to two minutes"; Spark "2GB limit" on shuffle blocks. Cost: not stated.
- Lesson: Copy-on-write buys fast reads at the price of write amplification; merge-on-read reverses that trade.
- Exercise: Slider for update-to-insert ratio that shows files rewritten per commit under CoW vs MoR and the resulting read latency.

5. Building and Scaling Notion's Data Lake
- Org / dates: Notion. Work from 2022; write-up 1 July 2024.
- Source: https://www.notion.com/blog/building-and-scaling-notions-data-lake
- Summary: In 2021 Notion used Fivetran to copy Postgres WAL changes into Snowflake through 480 hourly connectors merged into one table. An update-heavy workload made that slow and expensive, and permission tree traversals timed out. They moved to Debezium, Kafka, Hudi on S3 and Spark, sending only cleaned data on to Snowflake. Hudi was chosen in 2022 for update-heavy performance and native Debezium integration.
- Numbers: data grew "tenfold over three years"; over 90% of upserts are updates; from more than 20 billion block rows in early 2021 to "more than two hundred billion blocks"; 32 instances with 15 logical shards each became 96 instances with five each (480 logical shards); "net savings of over a million dollars in 2022"; ingestion from more than a day to a few minutes for small tables and up to a couple of hours for large ones.
- Lesson: An insert-optimised warehouse is the wrong sink for a 90%-update CDC stream; put a mutable lake table in front.
- Exercise: Cost calculator where the learner routes a 90%-update stream to "warehouse merge" vs "lake upsert, then curated warehouse" and compares cost and freshness.

--- Topic 2: File formats, schema evolution, schema breakage ---

6. Data Wrangling at Slack (Parquet across Hive, Presto, Spark)
- Org / dates: Slack. Write-up 8 December 2016, updated 29 June 2020 (Ronnie Chen, Diana Pojar).
- Source: https://slack.engineering/data-wrangling-at-slack/
- Summary: Slack's S3 warehouse used Thrift schemas and Parquet, queried by Hive, Presto and Spark. Adding or removing fields shifted column offsets between old and new partitions. Presto resolved Parquet columns by position and Hive by name, so reordered columns made Presto return values in the wrong columns without failing. Fixes: append-only flattened columns, pinned Parquet writer versions through in-house Input/OutputFormats, and compatibility checks before EMR upgrades.
- Numbers: none of scale; names Hive 0.13 (PARQUET-136) and Presto 0.147 (HIVE-11625) bugs. Cost: not stated.
- Lesson: A file format is only as portable as the intersection of what every reader implements; silent wrong answers are worse than failures.
- Exercise: Show the same Parquet file read "by name" and "by position" after a column reorder and ask the learner to spot the silently swapped column.

7. CrowdStrike Channel File 291 (content/schema field-count mismatch)
- Org / dates: CrowdStrike. Event 19 July 2024; root cause analysis dated 6 August 2024.
- Source: https://www.crowdstrike.com/wp-content/uploads/2024/08/Channel-File-291-Incident-Root-Cause-Analysis-08.06.2024.pdf
- Summary: A new IPC Template Type defined 21 input parameter fields, but the sensor integration code supplied only 20 values to the Content Interpreter. Testing and early template instances used wildcard matching on the 21st field, so the mismatch stayed latent. On 19 July 2024 a template instance with a non-wildcard criterion on the 21st input was deployed, causing an out-of-bounds read. Mitigations: compile-time field-count validation, a runtime bounds check, a Content Validator logic fix, wider test criteria, and staged deployment of template instances.
- Numbers: "21 input parameter fields" vs "20 values". Number of machines affected and cost: not stated in the parts I read.
- Lesson: A producer/consumer contract checked by a validator that itself has the wrong arity is not checked; validate at the consumer and roll out data like code.
- Exercise: Learner writes the compatibility rule for a registry given producer schema v2 (21 fields) and consumer v1 (20 fields), then picks a canary plan.
- Note: not a data platform, but the cleanest public primary source on schema-arity mismatch. I found no public schema-registry outage postmortem I could verify.

(Also relevant to this topic: item 9, Robinhood, on Postgres vs Avro compatibility rules; item 23, Public Health England, on file size limits.)

--- Topic 3: Ingestion and CDC ---

8. Capturing Every Change From Shopify's Sharded Monolith
- Org / dates: Shopify. Write-up 12 March 2021 (John Martin, Adam Bellemare).
- Source: https://shopify.engineering/capturing-every-change-shopify-sharded-monolith
- Summary: The old query-based extractor (Longboat) polled `updated_at` on read replicas at most hourly; it missed hard deletes, intermediate states and updates that skipped the timestamp. Shopify moved to Debezium on the MySQL binlog, one connector per shard, into compacted Kafka topics with Avro and Confluent Schema Registry. Oversized records go to GCS with a pointer in Kafka. Pain points: locking initial snapshots that take hours, tables added later getting no snapshot, and schema changes coupled to the internal model.
- Numbers: "100+ independent (sharded) databases"; "p99 latency is less than 10 seconds"; "~65,000 records/second on average" during BFCM 2020 with spikes to 100,000; "400TB+ of CDC data"; "~150 Debezium connectors across 12 Kubernetes pods"; records of tens of MB vs Kafka's default "1 MB".
- Lesson: Query-based CDC is cheap but structurally cannot see deletes or intermediate states; log-based CDC sees everything and moves the pain to snapshots and schema coupling.
- Exercise: Replay a row's life (insert, update, update, delete) and show what a poll-every-hour extractor vs a binlog reader captures.

9. Fresher Data Lake on AWS S3
- Org / dates: Robinhood. Write-up 18 February 2022.
- Source: https://robinhood.com/us/en/newsroom/fresher-data-lake-on-aws-s3/
- Summary: Daily snapshot ingestion from Postgres was replaced by Debezium, Kafka (Avro and Schema Registry) and Hudi DeltaStreamer writing copy-on-write tables on S3. They built a custom snapshotter against read replicas for bootstrapping, with Kafka offset watermarks for the snapshot-to-stream handover. Postgres replication slots retain WAL until Debezium consumes it, so lag can fill the primary's disk; they alert on lag and isolate tier-0 tables in their own slot. Postgres and Avro compatibility rules differ, so they froze column sets and re-bootstrap on schema change.
- Numbers: freshness goal "from one day to under 15 minutes"; "around 5 minutes for the new ingestion system"; tier-0 tables "fresh between 5 -15 minutes". Table count given only as "thousands". Cost: not stated.
- Lesson: Log-based CDC couples the consumer's health to the source database's disk.
- Exercise: Incident sim where the connector stalls and WAL grows; the learner chooses between dropping the slot (data gap, re-bootstrap) and waiting (primary disk full).

--- Topic 4: Idempotency, retries, duplicates, backfills ---

10. Designing robust and predictable APIs with idempotency
- Org / dates: Stripe. Write-up 22 February 2017 (Brandur Leach).
- Source: https://stripe.com/blog/idempotency
- Summary: Networks fail in ways the client cannot distinguish (request lost, response lost), so clients must retry and servers must make retries safe. For non-idempotent operations such as charges, the client generates a unique key and sends it in the `Idempotency-Key` header; the server returns the stored result on a repeat. Clients should use exponential backoff with jitter to avoid a thundering herd.
- Numbers: backoff "proportionally to 2^n". No scale, key-retention or cost numbers in this post.
- Lesson: Exactly-once effects come from at-least-once delivery plus an idempotency key that the client owns.
- Exercise: Learner toggles "response lost" on a payment call and sees double charges disappear once a key is added; then removes jitter and watches synchronized retries.

11. Delivering billions of messages exactly once
- Org / dates: Segment (now Twilio Segment). Write-up 29 June 2017 (Amir Abu Shareb).
- Source: https://www.twilio.com/en-us/blog/insights/exactly-once-delivery/ (segment.com/blog/exactly-once-delivery redirects here)
- Summary: Mobile clients resend events after connectivity loss, so the ingest API receives duplicates. Segment partitions Kafka by `messageId`, and a Go dedup worker per partition checks an embedded RocksDB store before publishing to an output topic. The output topic is the source of truth and workers reconcile RocksDB against it on restart. Retention is bounded by size, nominally a four-week window that can shrink under load.
- Numbers: "approximately 0.6% of events that are ingested within a 4-week window" are duplicates; "1.5 TB worth of keys"; "approximately 60B keys"; "200B messages passed through the dedupe system"; "100x the number of messages of the old system"; three months in production at time of writing.
- Lesson: "Exactly once" in practice is deduplication within a bounded window, so the window size is a product decision.
- Exercise: Slider for dedup window vs storage; replay a client that retries after 5 weeks and show the duplicate leaking through.

(Backfills: see item 20, Uber's Kappa backfill.)

--- Topic 5: Data modeling / metrics consistency ---

12. The Journey Towards Metric Standardization (uMetric)
- Org / dates: Uber. Write-up 12 January 2021.
- Source: https://www.uber.com/blog/umetric/
- Summary: Teams built separate pipelines and near-duplicate metric instances for the same business logic, and the numbers disagreed. uMetric centralises definition (separating views, metric logic and dimensions/filters so filters are supplied at query time), deduplicates by canonicalising SQL, and adds governance tiers, quality checks and access control.
- Numbers: study of "30+ teams and 10K+ metrics"; popular metrics spawn "10X or 100X instances"; concrete discrepancy: Shopping Sessions for the same city and period was 6.53M in one tool and 6.20M in another, because one "used stale filters in their static query".
- Lesson: Metric drift comes from copies of logic; define once and parameterise.
- Exercise: Give two SQL definitions of "sessions" that differ by one stale filter and ask the learner to reconcile 6.53M vs 6.20M.
- Note: Airbnb Minerva is the better-known case but I could not open it (see Part 3). I found no verifiable public wrong-grain or double-counting postmortem beyond this discrepancy.

--- Topic 6: Batch processing at scale ---

13. Apache Spark @Scale: A 60 TB+ production use case
- Org / dates: Facebook. Write-up 31 August 2016 (Avery Ching, Sital Kedia, Shuojie Wang).
- Source: https://engineering.fb.com/2016/08/31/core-infra/apache-spark-scale-a-60-tb-production-use-case/
- Summary: An entity-ranking pipeline of hundreds of sharded Hive jobs over three stages was rebuilt as a single Spark job. Getting there required reliability fixes (fetch-failure tolerance, configurable max fetch failures raised from 4 to 20, a TimSort overflow, an executor OOM, shuffle-service thread tuning) and performance fixes (sorter memory leak, Snappy JNI calls, shuffle file reuse, cached shuffle index files). Data skew is not discussed in this post.
- Numbers: "reads 60 TB of compressed data and performs a 90 TB shuffle and sort"; 250,000+ tasks; input split size raised to 2 GB, cutting task count roughly 8x; about 4.5 to 6x lower CPU time, 3 to 4x lower resource reservation, roughly 5x lower latency vs the Hive pipeline; the Hive version took roughly three days.
- Lesson: At large shuffle sizes the bottleneck is the shuffle machinery and failure handling, not the transformation code.
- Exercise: Tuning puzzle where the learner adjusts split size, fetch-failure tolerance and tasks per host to get a 90 TB shuffle through a cluster with periodic node reboots.

14. Uber's Highly Scalable and Distributed Shuffle as a Service (Zeus)
- Org / dates: Uber. Write-up 7 July 2022.
- Source: https://www.uber.com/blog/ubers-highly-scalable-and-distributed-shuffle-as-a-service/
- Summary: Spark's external shuffle service wrote to local SSDs that wore out far ahead of their rated life, shared disks let one job's shuffle crash others, and local disk size capped shuffle size. Zeus streams map output to remote shuffle servers, with all mappers of a partition writing to the same server so each reducer reads from one place. It plugs in as a shuffle manager, uses ZooKeeper for server registry, and supports optional replication.
- Numbers: 1 TB SSDs rated 1 DWPD, intended to last three years but failing in about six months; RSS offloads roughly 9 to 10 PB of disk writes; about 220k applications and 80k shuffles daily; 400-node cluster with 4x4 TB NVMe per node; single shuffles around 40 TB; reliability "above 99.99%".
- Source inconsistency: the post also gives a baseline of about 3 months to wear-out (extended to about 36 months), which conflicts with its own "six months". The phrase "reduced to almost 95%" for failures is ambiguous in the original.
- Lesson: Shuffle is a storage workload; co-locating it with compute ties job reliability to disk wear and noisy neighbours.
- Exercise: Compare fetch fan-in (M mappers by R reducers vs R reads) and failure blast radius for local vs remote shuffle in a small animation.

(Small files: item 3 covers NameNode pressure and the move from 128 MB to over 1 GB Parquet files.)

--- Topic 7: Streaming / event-driven ---

15. The Log: What every software engineer should know about real-time data's unifying abstraction
- Org / dates: LinkedIn. Write-up 16 December 2013 (Jay Kreps).
- Source: https://www.linkedin.com/blog/engineering/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying (the old engineering.linkedin.com URL returns 404)
- Summary: Argues the append-only, ordered log is the common abstraction behind database replication, data integration and stream processing. A central log turns N-by-M point-to-point pipelines into N+M, and stream processing generalises batch.
- Numbers: over 60 billion unique message writes per day (several hundred billion counting mirroring); over 75 TB per datacentre on production Kafka servers (2013 figures).
- Lesson: Decouple producers from consumers through an ordered, replayable log, and data integration becomes a subscription problem.
- Exercise: Learner wires 5 sources to 5 sinks point-to-point (25 pipelines), then through a log (10), then adds a sixth sink.

16. Real-Time Exactly-Once Ad Event Processing with Flink, Kafka and Pinot
- Org / dates: Uber. Write-up 23 September 2021 (Jacob Tsafatinos, Yuriy Bondaruk, Yupeng Fu).
- Source: https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/
- Summary: Uber Eats ads needed aggregation without over- or under-counting. Three Flink jobs read and write Kafka with transactional writes and `read_committed` consumers; aggregates commit by two-phase commit at each checkpoint. Each aggregated record carries a UUID used as an idempotency key downstream, a dedup key in Hive and an upsert key in Pinot. Flink keyed state deduplicates raw events. The system runs in two regions.
- Numbers: "hundreds of millions of ad events per week"; checkpoint interval 2 minutes (vs a Flink default the post gives as 10 minutes); Kafka retention 3 days. Cost: not stated.
- Lesson: End-to-end exactly-once costs latency equal to the checkpoint interval, and still needs idempotent sinks.
- Exercise: Slider for checkpoint interval showing latency vs replay volume; kill the job mid-window and show uncommitted output being discarded.

17. The Dataflow Model (event time, windows, triggers, late data)
- Org / dates: Google. VLDB 2015 (Akidau et al.).
- Source: https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf
- Summary: Argues that unbounded, out-of-order data should never be assumed to become complete. The paper separates what is computed, where in event time (windowing), when in processing time (triggers and watermarks), and how refinements relate (accumulate, discard, retract). It criticises Lambda for requiring two systems.
- Numbers: none relevant to scale in the parts I read (abstract, introduction, and section openings).
- Lesson: Correctness, latency and cost form an explicit three-way trade; the watermark is a heuristic and late data is normal.
- Exercise: Drag events along event-time vs processing-time axes and choose allowed lateness and trigger; score the result on correctness, latency and cost.

--- Topic 8: Lambda vs Kappa in practice ---

18. Questioning the Lambda Architecture
- Org / dates: Jay Kreps (then at LinkedIn), O'Reilly Radar, 2 July 2014.
- Source: https://www.oreilly.com/radar/questioning-the-lambda-architecture/
- Summary: The cost of Lambda is maintaining the same logic in two distributed systems. The alternative: keep a replayable log, and to reprocess start a second instance of the streaming job from the beginning writing to a new table, switch readers when it catches up, and delete the old one. He notes the idea may be too simple to merit the name "Kappa".
- Numbers: to reprocess up to 30 days, set Kafka retention to 30 days; output needs temporarily 2x storage; LinkedIn kept "more than a petabyte of Kafka storage online".
- Lesson: Reprocessing is a deployment pattern, not a second codebase, provided the log retains enough history.
- Exercise: Learner performs the four-step swap in a sandbox and must size retention and temporary storage first.

19. Hudi post as the "serving layer" critique of both. See item 4, which states that Lambda and Kappa both leave a serving-layer problem because speed stores retain only "30 to 90 days".

20. Designing a Production-Ready Kappa Architecture for Timely Data Stream Processing
- Org / dates: Uber. Write-up 23 January 2020 (Amey Chaugule).
- Source: https://www.uber.com/blog/kappa-architecture-data-stream-processing/
- Summary: Uber's rider sessionisation job needed backfills. Replaying Hive data into Kafka was hard to make idempotent and lagged Kafka; running the streaming code in batch mode over Hive overwhelmed resources and sinks. They modelled a Hive table as an unbounded Spark Structured Streaming source read incrementally, so a backfill only swaps the source and relaxes the watermark.
- Numbers: watermark relaxed from "ten seconds" to "two hours"; backfill of "nine days' worth of data", "roughly 10 terabytes"; production job on "75 cores" and "1.2 terabytes of memory"; can "take one day to backfill a few day's worth of data".
- Lesson: Pure Kappa breaks when the log's retention is shorter than the backfill; a practical Kappa reads history from the lake with the same code.
- Exercise: Backfill planner where the learner picks among replay-to-Kafka, batch-mode and lake-as-stream, and sees broker lag, cluster cost and sink load.

--- Topic 9: Data quality incidents with a business cost ---

21. Unity Software: Audience Pinpointer fault and bad-data ingestion
- Org / dates: Unity. Disclosed with Q1 2022 results, 10 May 2022 (prepared remarks).
- Source: https://s205.q4cdn.com/200788659/files/doc_events/2022/05/Q1-2022-Prepared-Remarks.pdf (text read directly)
- Summary: Unity's monetisation business was "hit hard by two issues". "The first was a fault in our platform that resulted in reduced accuracy for our Audience PinPointer tool". The second: "we lost the value of a portion of our data training due, in part, to us ingesting bad data from a large customer." Recovery was described as sequential: data rebuilding, model training, then revenue recovery. Remediation: "monitoring, alerting and recovery systems and processes to promptly mitigate future complex data issues."
- Numbers: "We estimate the impact to our business at approximately $110 million in 2022, with no carry-over impact to 2023"; "roughly 60% impacting the second quarter, 30% third quarter and 10% the fourth quarter". The identity of the customer, the nature of the bad data and the detection time: not stated.
- Lesson: Training data is a production dependency; one unvalidated upstream source can degrade a model for quarters.
- Exercise: Learner places validation gates (schema, distribution drift, per-source quarantine) in an ML ingestion DAG, then a poisoned customer feed arrives.

22. Cloudflare outage of 18 November 2025 (duplicate rows in a generated feature file)
- Org / dates: Cloudflare. Event and write-up 18 November 2025.
- Source: https://blog.cloudflare.com/18-november-2025-outage/
- Summary: A ClickHouse permissions change made access to underlying `r0` tables explicit. The query that builds the Bot Management feature file did not filter by database name, so it returned duplicate column rows and the file doubled in size. The proxy module had a hard limit on features and the Rust code panicked on an unwrapped error. The file was regenerated every five minutes from a cluster being updated in batches, so good and bad files alternated, and the team first suspected a DDoS. Fix: stop propagation, restore a known-good file, restart the proxy.
- Numbers: limit "set to 200" vs "~60 features" in use; change deployed 11:05 UTC; impact from 11:28 (the post also gives 11:20); main impact resolved 14:30; all services resolved 17:06. Cost: not stated.
- Lesson: Internally generated data files are untrusted input; a metadata query without a database filter is a latent grain bug.
- Exercise: Show the metadata query and its result before and after the grant change; the learner finds the missing predicate and adds a row-count/uniqueness check to the publish step.

23. Public Health England delayed COVID-19 case reporting
- Org / dates: PHE (UK). Cases from 25 September to 2 October 2020; statement 4 October 2020, updated 5 October.
- Source: https://www.gov.uk/government/news/phe-statement-on-delayed-reporting-of-covid-19-cases
- Summary: Positive cases were left out of daily figures and delayed from reaching contact tracing. PHE attributes it to "A technical issue, now resolved" in the automated transfer of lab results into reporting dashboards; the background says "some files containing positive test results exceeded the maximum file size". The official statement does not mention Excel or any file format.
- Numbers: 15,841 cases. Cost and health impact: not stated in the source.
- Lesson: Silent truncation at a format or size limit is a completeness failure that only a source-to-target row-count reconciliation catches.
- Exercise: Pipeline with a hidden row cap; the learner must add the control that would have caught the gap on day one.

--- Topic 10: Cloud outages that hit data pipelines ---

24. Amazon Kinesis event, us-east-1, 25 November 2020
- Org / dates: AWS. Event 25 November 2020; publication date of the summary not stated on the page.
- Source: https://aws.amazon.com/message/11201/
- Summary: A small capacity addition to the Kinesis front-end fleet pushed every front-end server over the OS thread limit, because each server keeps a thread per peer server. Shard-map cache construction failed and servers could not route requests. Recovery needed a slow, staged fleet restart. Cognito, CloudWatch, Lambda, EventBridge, ECS/EKS and reactive AutoScaling degraded, and the Service Health Dashboard posting tool depended on Cognito.
- Numbers (PST): capacity added 2:44 to 3:47 AM; first alarms 5:15 AM; root cause confirmed 9:39 AM; first restarted servers taking traffic 10:07 AM; "fully returned to normal" 10:23 PM; servers added at only "a few hundred per hour"; CloudWatch to keep 3 hours of metrics locally. The thread limit value and cost: not stated.
- Lesson: A scaling action can be the outage when per-node resources grow with fleet size; your monitoring should not depend on what it monitors.
- Exercise: Dependency-graph replay where the learner predicts which downstream services fail when the stream ingest tier goes dark, then redesigns one with a local buffer.

25. Amazon S3 disruption, us-east-1, 28 February 2017
- Org / dates: AWS. Event 28 February 2017; publication date not stated on the page.
- Source: https://aws.amazon.com/message/41926/
- Summary: While debugging slow S3 billing, an engineer ran a command to remove a few servers, with an incorrect input that removed far more. The index and placement subsystems lost capacity and needed full restarts, which were slow because they had not been restarted in years at that scale. EC2 launches, EBS from snapshots and Lambda were affected; the status dashboard depended on S3. Fixes: slower removal with minimum-capacity floors, a tool audit, and more cell partitioning.
- Numbers (PST): command at 9:37 AM; GET/LIST/DELETE recovering 12:26 PM; index recovered 1:18 PM; placement recovered 1:54 PM; dashboard updatable from 11:37 AM. Total duration and dollar cost: not stated.
- Lesson: Operational tools need blast-radius limits; a system never restarted has an unknown restart time.
- Exercise: Learner designs guardrails for a "remove capacity" command (rate limit, floor, dry run) and then is handed the fat-fingered input.

26. UniSuper / Google Cloud VMware Engine private cloud deletion
- Org / dates: Google Cloud and UniSuper. Event early May 2024; write-up 25 May 2024.
- Source: https://cloud.google.com/blog/products/infrastructure/details-of-google-cloud-gcve-incident
- Summary: Google operators deployed one of UniSuper's GCVE Private Clouds using an internal tool with a parameter left blank, which defaulted to a fixed one-year term. At term end the private cloud was deleted automatically, without the notification that customer-initiated deletions get. Scope per Google: one customer, one region, one service, one of the customer's several GCVE Private Clouds. Backups in Google Cloud Storage in the same region were not deleted and, with third-party backup software, were "instrumental" to restoration. The tool was deprecated.
- Numbers: "fixed 1 year term"; recovery worked "24x7 over several days". Exact outage duration, data volume and cost: not stated.
- Lesson: Default values on lifecycle parameters are destructive operations in disguise; keep backups in a system independent of what they protect.
- Exercise: Learner reviews a provisioning form with blank fields and must flag the one whose default deletes production in a year.

27. Google Cloud multi-product outage, 12 June 2025 (Service Control)
- Org / dates: Google Cloud. Event 12 June 2025; incident report on the status page.
- Source: https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW
- Summary: A quota-policy feature added to Service Control on 29 May 2025 "did not have appropriate error handling nor was it feature flag protected". On 12 June a policy with blank fields was written to globally replicated Spanner tables, hit the untested path, and a null pointer crash-looped Service Control in every region. Restarting tasks in us-central1 overloaded Spanner because there was no randomised exponential backoff. BigQuery, Pub/Sub, Dataflow, Cloud Storage and many others returned errors; Dataflow had residual backlog in us-central1.
- Numbers: start 10:51 PDT; root cause and mitigation about 12:41; most products recovered 13:45; all recovered 18:18. Cost: not stated.
- Source inconsistency: the page gives both an end of 18:18 (about 7.5 hours) and a mini-report figure of "3 hours" / 13:49.
- Lesson: Globally replicated config data is a global deploy with no canary; data needs staged rollout and consumers need backoff.
- Exercise: Learner chooses a propagation strategy (instant global, regional waves, flag-gated) for a policy table, then a null field is injected.

--- Topic 11: Security and governance ---

28. Capital One 2019 cyber incident
- Org / dates: Capital One. Intrusion 22 to 23 March 2019; reported by an outside researcher 17 July 2019; confirmed 19 July 2019; OCC penalty 6 August 2020.
- Sources: https://www.capitalone.com/digital/facts2019/ and https://www.occ.gov/news-issuances/news-releases/2020/nr-occ-2020-101.html
- Summary: An outside individual exploited what Capital One calls a "configuration vulnerability" and obtained customer and applicant data. Capital One's page gives no further technical detail. The OCC cited the bank's "failure to establish effective risk assessment processes" before migrating significant IT operations to the public cloud and "failure to correct the deficiencies in a timely manner".
- Numbers: approximately 100 million individuals in the US and approximately 6 million in Canada; about 140,000 SSNs; about 80,000 linked bank account numbers; approximately 1 million Canadian SINs; about 4,700 additional SSNs (January 2021 update); OCC civil money penalty $80 million. Breach cost: not stated in these sources.
- Technical mechanism: the WAF/SSRF, instance-role credentials and S3 detail is NOT in either source I could open; see Part 3.
- Lesson: Over-broad role permissions turn one misconfiguration into a full data-lake exfiltration.
- Exercise: IAM policy editor where the learner trims a role's access to the minimum bucket prefixes, then a compromised-credential replay shows what leaks.

29. UNC5537 campaign against Snowflake customer instances (2024)
- Org / dates: Mandiant (Google Cloud). Investigation from April 2024; write-up 10 June 2024.
- Source: https://cloud.google.com/blog/topics/threat-intelligence/unc5537-snowflake-data-theft-extortion
- Summary: A financially motivated actor logged in to Snowflake customer instances with credentials stolen by infostealer malware, exfiltrated data and extorted victims. Mandiant found no evidence of a breach of Snowflake's own environment. The enabling factors were no MFA on the affected accounts, credentials that stayed valid for years without rotation, and no network allow lists. Several infections began on contractor laptops also used for personal activity.
- Numbers: "approximately 165" potentially exposed organisations notified; at least 79.7% of the accounts used had prior credential exposure; earliest associated infostealer infection dated November 2020. Cost: not stated.
- Lesson: In the shared-responsibility model the warehouse's weakest control is the customer's authentication configuration.
- Exercise: Audit a mock account list (service users with passwords, no MFA, no network policy, key age) and prioritise fixes before a credential-stuffing replay.

30. Deutsche Wohnen GDPR fine (archive system that could not delete)
- Org / dates: Berlin Commissioner for Data Protection. Fine issued 30 October 2019; press release 5 November 2019.
- Source: https://www.datenschutz-berlin.de/fileadmin/user_upload/pdf/pressemitteilungen/2019/20191105-PR-Translation-Fine_DW.pdf (text read directly)
- Summary: Inspections in June 2017 and March 2019 found the company "used an archive system for the storage of personal data of tenants that did not provide the possibility of removing data that was no longer required." Years-old salary statements, bank statements and health-insurance data were retained. The fine was for infringing Article 25(1) and Article 5 GDPR between May 2018 and March 2019. The release says the decision was not yet final.
- Numbers: "around 14.5 million Euros"; legal limit "around 28 million Euros" based on turnover exceeding 1.4 billion Euros; additional fines "between 6,000 and 17,000 Euros" in 15 individual cases.
- Later outcome: secondary reports describe later court proceedings that changed the result; I did not verify it, so do not teach the 14.5 million as the final amount paid.
- Lesson: Deletion is a design-time requirement (privacy by design); an append-only archive with no delete path is itself the violation.
- Exercise: Learner designs retention and delete propagation across raw, curated and backup zones of a lake, then a deletion request must be traced to every copy.

--- Topic 12: Operational disasters ---

31. GitLab.com database outage, 31 January 2017
- Org / dates: GitLab. Event 31 January to 1 February 2017; postmortem 10 February 2017.
- Source: https://about.gitlab.com/blog/2017/02/10/postmortem-of-database-outage-of-january-31/
- Summary: Load (likely spam, plus a background deletion job) made replication lag until the primary had removed WAL segments the secondary needed. While re-syncing, an engineer ran a directory removal on the primary instead of the secondary. pg_dump backups had been failing silently because the job ran pg_dump 9.2 against PostgreSQL 9.6, and failure emails were rejected over DMARC. Azure disk snapshots were not enabled for database servers. Recovery used an LVM snapshot taken about 6 hours earlier for staging.
- Numbers: "around 300 GB of data had already been removed"; "GitLab.com was down for about 18 hours"; copying from staging "took around 18 hours"; lost "roughly 5,000 projects, 5,000 comments and 700 new user accounts".
- Source inconsistency: the loss window is given as 17:20 to 00:00 UTC in one place and 17:20 to 23:30 UTC in another.
- Lesson: A backup you have not restored is a hope; alert on backup absence, not just backup failure.
- Exercise: Incident replay with a terminal on two near-identical hostnames, followed by a "which of five recovery options actually works" audit.

32. Knight Capital, 1 August 2012
- Org / dates: Knight Capital Americas LLC. Event 1 August 2012; SEC order 16 October 2013 (Release 34-70694).
- Source: https://www.sec.gov/files/litigation/admin/2013/34-70694.pdf (text read directly)
- Summary: For NYSE's Retail Liquidity Program, Knight repurposed a flag that had formerly activated "Power Peg", dead code unused since 2003 but still present. New code was deployed to seven of the eight SMARS servers; no second technician reviewed the deployment. On the eighth server the flag triggered Power Peg, whose cumulative-quantity check had been moved in 2005 without retesting, so it kept sending child orders. 97 automated "BNET reject" emails referencing "Power Peg disabled" were sent before the 9:30 open, but were not designed as alerts and nobody acted on them.
- Numbers: "212" parent orders; "4 million executions in 154 stocks for more than 397 million shares in approximately 45 minutes"; "approximately $3.5 billion net long position in 80 stocks" and "approximately $3.15 billion net short position in 74 stocks"; "Knight lost over $460 million"; penalty "$12,000,000".
- Lesson: Reusing a flag over dead code plus a partial deploy is a schema-evolution bug in operational form; remove dead code and verify deploy uniformity.
- Exercise: Deployment checker game: 8 hosts, one stale; the learner must find it from version hashes before market open, with reject emails arriving in the inbox.

33. Datadog multi-region outage, 8 March 2023
- Org / dates: Datadog. Event 8 to 10 March 2023; write-up at the URL below.
- Source: https://www.datadoghq.com/blog/2023-03-08-multiregion-infrastructure-connectivity-issue/
- Summary: A systemd security update was applied automatically across VMs in a default 06:00 to 07:00 UTC window. On Ubuntu 22.04, restarting `systemd-networkd` removed the container routes managed by Cilium, taking nodes offline in five regions on different cloud providers at once. Recovery restored compute first, then regional control planes, prioritising live data over historical backfill. Fixes: disable the legacy update channel and change networkd so it leaves routes alone on restart.
- Numbers: "affected tens of thousands of nodes in our fleet between 06:00 and 07:00"; outage began 06:03 UTC 8 March; web access restored 09:13; all services operational 08:58 on 9 March; fully resolved after backfill 06:25 on 10 March; 450 to 750 responders. Percentage of fleet and dollar cost: not stated.
- Lesson: Regions are not independent if they share an automated change clock; live-first, backfill-later is a recovery decision to make in advance.
- Exercise: Recovery prioritisation exercise with limited capacity split between live ingestion and historical backfill, and a growing customer-visible gap for each.

34. Roblox outage, 28 to 31 October 2021
- Org / dates: Roblox (with HashiCorp). Write-up 20 January 2022.
- Source: https://about.roblox.com/newsroom/2022/01/roblox-return-to-service-10-28-10-31-2021/ (blog.roblox.com redirects here)
- Summary: Enabling Consul's new streaming feature under very high read/write load caused contention on a single Go channel. Separately, BoltDB's freelist handling made Raft log writes slow. A single Consul cluster backed all workloads, and monitoring depended on Consul, so diagnosis was slow. Hardware swaps and a snapshot reset did not help; disabling streaming did, followed by a careful cache redeploy and staged traffic return.
- Numbers: "73-hour outage"; "Fifty million players"; "over 18,000 servers and 170,000 containers"; KV write latency from about 300 ms to 2 seconds; BoltDB file 4.2 GB holding 489 MB of data; caching layer about "1B requests-per-second".
- Lesson: A single shared coordination store is a single failure domain, and telemetry must not sit behind it.
- Exercise: Learner gets the same misleading signals in sequence (hardware, then load, then contention) and chooses the next diagnostic, with the clock running.

35. Atlassian cloud outage, April 2022 (wrong ID type in a deletion script)
- Org / dates: Atlassian. Deletion 5 April 2022; all sites restored 18 April 2022; post-incident review at the URL below.
- Source: https://www.atlassian.com/engineering/post-incident-review-april-2022-outage
- Summary: To retire a legacy app, one team gave another a list of IDs, but they were site IDs instead of app IDs. The deletion API accepted both types without warning, so whole customer sites were permanently deleted. Review checked the endpoint, not the IDs, and staging could not catch it because those IDs did not exist there. Restoration was slow because there was no tooling for bulk multi-product restores, and the deletion removed the contact data needed to notify customers.
- Numbers: "883 sites", "775 customers"; deletion ran 07:38 to 08:01 UTC; up to 14 days of outage; first approach about 48 hours per batch; RPO stated as no more than five minutes, though 57 customers had some databases restored to an earlier point.
- Lesson: An untyped identifier plus a hard-delete API is a data-loss path; soft deletes and typed keys are cheap by comparison.
- Exercise: Learner reviews a delete request with a list of opaque IDs and must design the check (type prefix, dry-run count, soft delete) that stops it.

--- Topic 13: Cost blow-ups / over-engineering reversals ---

36. Reducing BigQuery Costs: How We Fixed A $1 Million Query
- Org / dates: Shopify. Write-up 3 November 2022 (Calvin Zhou).
- Source: https://shopify.engineering/reducing-bigquery-costs
- Summary: Before launch, a team checked the bytes billed by the query its service would run against BigQuery. The unclustered table made each call scan the whole table, and at expected request rates the projected bill was close to a million dollars a month. Clustering the table on the two columns in the WHERE clause cut bytes scanned by about 150 times. This was a projected cost caught before launch, not a bill paid.
- Numbers: "total bytes billed: 75462868992" (about 75 GB per query); 60 requests per minute, 2,592,000 queries per month; "$949,218.75 USD per month"; after clustering "508.1 MB" billed in the test and an estimated 108.3 MB per query, about $1,370.67 per month.
- Lesson: With scan-priced engines, table layout is the cost model; estimate bytes multiplied by QPS before launch.
- Exercise: Learner is given the query and table and must choose partition and cluster columns; the bill updates live.

(Count: 35 distinct sources; item 19 is a cross-reference to item 4, not a separate item. Item 5, Notion, also belongs in topic 13 for the "over a million dollars" saving.)

==================================================
PART 2. LIGHTLY READ (primary source opened, only partly read)
==================================================

- DBLog: A Watermark Based Change-Data-Capture Framework (Netflix; Andreakis and Papapanagiotou; arXiv 23 October 2020). https://arxiv.org/abs/2010.12597
  I read the abstract page only. It interleaves transaction-log events with chunked table selects using watermarks, is lock-free, pausable and resumable, and is used by "tens of microservices at Netflix". Good anchor for a "snapshot without locking" exercise; read the full paper before quoting details. Shopify (item 8) cites DBLog as the model for its planned incremental snapshots.

- Lakehouse: A New Generation of Open Platforms that Unify Data Warehousing and Advanced Analytics (Armbrust, Ghodsi, Xin, Zaharia; CIDR 2021). https://www.cidrdb.org/cidr2021/papers/cidr2021_paper17.pdf
  I read the first pages and searched the rest. It names four problems of the two-tier lake-plus-warehouse design (reliability, data staleness, limited advanced-analytics support, total cost of ownership) and cites a Fivetran survey that "86% of analysts use out-of-date data". It is a vendor position paper from Databricks authors; treat it as an argument, not a neutral case study.

==================================================
PART 3. COULD NOT VERIFY (primary source not opened; do not cite from me)
==================================================

- Airbnb Minerva, "How Airbnb Achieved Metric Consistency at Scale" (medium.com/airbnb-engineering): HTTP 403 to the fetch tool.
- Netflix DBLog blog post and all Netflix TechBlog posts, including anything on Netflix and Apache Iceberg: 403 (Medium-hosted). Searches found only slide decks and third-party write-ups.
- Amazon Prime Video, "Scaling up the Prime Video audio/video monitoring service and reducing costs by 90%" (2023): primevideotech.com now redirects to a generic aboutamazon.com page, and I could not reach an archive copy. Secondary reports (InfoQ and others) say it was by Marcin Kolny, dated 22 March 2023, and concerned one audio/video quality monitoring tool moved from Step Functions/Lambda/S3 to a single process on ECS. The primary is effectively gone from its original URL.
- Capital One technical mechanism (WAF misconfiguration, SSRF, instance role, S3 sync): both justice.gov pages returned empty content. Only Capital One's own statement and the OCC release are verified.
- LinkedIn's later Kafka scale posts ("trillions of messages per day"): not attempted; the 2013 figures in item 15 are what I verified.
- Pinterest and Netflix Spark skew/small-file write-ups: Medium-hosted, not reachable.
- Snowflake's own statements on the 2024 incidents and its MFA enforcement blog: 403.
- Unity's SEC-filed copy of the remarks: the EDGAR URL I tried returned 404; the investor-site PDF is verified.
- EDPB page for Deutsche Wohnen: the URL resolved to a listing page; the Berlin DPA's own release is verified instead.
- Public postmortems for a schema-registry outage, a wrong-grain/double-counting incident, or a Snowflake/BigQuery bill actually paid: none found with a primary source.

==================================================
PART 4. CURRENT-STATE PRODUCT FACTS (checked 2026-12-12)
==================================================

Your source material is stale on Google Cloud naming in particular.

a. Google Cloud
- Data Catalog: deprecated and now being shut down. The Data Catalog release notes carry a 5 June 2026 entry: "Starting June 1, 2026, the Data Catalog service begins a phased shutdown", with possible loss of API access. Earlier documentation (seen in search results only, not opened) gave deprecation on 3 February 2025 and a discontinuation date of 30 January 2026, later moved to 1 June 2026. Doc: https://docs.cloud.google.com/data-catalog/docs/release-notes
- The successor has itself been renamed: "Knowledge Catalog (formerly Dataplex Universal Catalog)". API endpoints (`dataplex.googleapis.com`), client libraries, `gcloud dataplex` commands and IAM roles keep the `dataplex` name. The page gives no rename date. Doc: https://docs.cloud.google.com/knowledge-catalog/docs/transition-dataplex-universal-catalog
- Managed Service for Apache Kafka: exists and is GA. Release note of 12 November 2024: "Google Cloud Managed Service for Apache Kafka is now in General Availability (GA)." Its schema registry was still labelled Preview on the overview page. Docs: https://docs.cloud.google.com/managed-service-for-apache-kafka/docs/release-notes and https://docs.cloud.google.com/managed-service-for-apache-kafka/docs/overview
- BigLake: no longer the current name. Release note: "As of April 20, 2026, BigLake is now called Lakehouse." and "BigLake metastore is now called the Lakehouse runtime catalog." APIs, CLI and IAM names "still reference BigLake". The product page title is "Lakehouse for Apache Iceberg (formerly BigLake)". In BigQuery docs the tables are now "Apache Iceberg managed tables", alongside "Iceberg external tables"; I found no doc line explicitly mapping the old "BigLake tables for Apache Iceberg in BigQuery" name to it, so that mapping is my inference. Docs: https://docs.cloud.google.com/lakehouse/docs/release-notes and https://docs.cloud.google.com/bigquery/docs/iceberg-tables
- Also seen in passing: the Lakehouse intro page refers to "Managed Service for Apache Airflow", formerly Cloud Composer. I did not verify this further.

b. AWS
- Managed Flink: "Amazon Managed Service for Apache Flink". AWS announcement of 30 August 2023: "Today, AWS is renaming Amazon Kinesis Data Analytics to Amazon Managed Service for Apache Flink." It supports Flink 2.2 as of 31 March 2026. Docs: https://docs.aws.amazon.com/managed-flink/latest/java/what-is.html and https://aws.amazon.com/about-aws/whats-new/2023/08/amazon-managed-service-apache-flink/
- S3 Tables: yes. "Amazon S3 Tables provide S3 storage that's optimized for analytics workloads"; data lives in a "table bucket", and "Table buckets support storing tables in the Apache Iceberg format", including Iceberg V3 and automatic compaction, snapshot management and unreferenced file removal. Doc: https://docs.aws.amazon.com/AmazonS3/latest/userguide/s3-tables.html

c. Prices: weakly verified. All three official pricing pages render their tables with JavaScript and the fetch tool got no table content. The figures below come from search-result extracts of the official domains, not from a page I read in full. Re-check by hand before publishing.
- S3 Standard, us-east-1, first 50 TB: $0.023 per GB-month (extract from an aws.amazon.com page; older AWS blog posts give the same figure). Page: https://aws.amazon.com/s3/pricing/ . The one number I read on that page directly was for a different product: "S3 Tables - Standard storage price is $0.0265 per GB for the first 50 TB per month" (Oregon example).
- GCS Standard: us-central1 (Iowa) $0.020 per GB-month was consistent across extracts. US multi-region $0.026 per GB-month appears only on older Google pages and was NOT confirmed on the current page; treat it as uncertain. Page: https://cloud.google.com/storage/pricing
- BigQuery on-demand: $6.25 per TiB, first 1 TiB per month free (extract from cloud.google.com/bigquery/pricing, and repeated in another Google doc). Page: https://cloud.google.com/bigquery/pricing
- Note for item 36: Shopify's 2022 arithmetic implies about $5 per TB, the price at that time, so the lesson's numbers will not reproduce at today's rate.

d. Table formats
- Apache Iceberg: latest library release 1.12.0, "released on September 29, 2026" (1.11.0 on 19 May 2026). Spec: "Versions 1, 2 and 3 of the Iceberg spec are complete and adopted by the community"; "Version 4 is under active development and has not been formally adopted." Row-level deletes: yes, since format v2. Position delete files "may be created in v2 tables only", equality deletes "in v2 and v3 tables only", and "The current representation is deletion vectors (v3 or above)". Docs: https://iceberg.apache.org/releases/ and https://iceberg.apache.org/spec/
- Delta Lake: latest release 4.5.0, shown as "12 Dec" on the GitHub releases page with no year displayed; I assume 2026 (4.4.1 on 05 Oct, 4.4.0 on 20 Aug). Major version 4. Row-level deletes: yes; DELETE/UPDATE/MERGE are supported, and deletion vectors avoid file rewrites (introduced 2.3.0; DELETE from 2.4.0, UPDATE from 3.0.0, MERGE from 3.1.0). The docs page still words the feature as "in experimental support mode", which may be stale doc text. Docs: https://github.com/delta-io/delta/releases and https://docs.delta.io/latest/delta-deletion-vectors.html
- Apache Hudi: latest release 1.2.1 (docs labelled "Version: 1.2.1"); release date not shown on the pages I could read. Major version 1. Row-level deletes: yes, "efficient upserts/deletes" with COPY_ON_WRITE and MERGE_ON_READ table types. Docs: https://hudi.apache.org/releases/download/ and https://hudi.apache.org/docs/overview

==================================================
PART 5. WHERE THE PRIMARY SOURCE CONTRADICTS OR DOES NOT SUPPORT FOLKLORE
==================================================

1. S3 2017: the AWS summary never says "typo", never gives a total duration, and gives no dollar cost. It says an input "was entered incorrectly" and gives clock times only. Widely quoted loss figures come from third parties.
2. PHE 2020: the official statement does not mention Excel, XLS, or a row limit. It says files "exceeded the maximum file size". The Excel explanation is from press reporting.
3. Knight Capital: the SEC order says the loss was "over $460 million", not the often-quoted $440 million. The fine was $12 million. Seven of eight servers were updated correctly; the order names no individual.
4. GitLab 2017: not all data was lost and it was not a failed restore. They restored from a roughly 6-hour-old LVM snapshot that existed by luck. "300 GB" is what was deleted, not what was lost; git repositories were unaffected.
5. Unity 2022: the $110 million is an estimated 2022 business impact covering two issues together (a platform fault in Audience Pinpointer and bad data from one large customer), plus delayed feature launches. The source does not attribute the whole amount to bad data and says nothing about share price or market capitalisation.
6. UniSuper 2024: Google's account says one GCVE Private Cloud was deleted, not the customer's Google Cloud account or organisation, and that backups in GCS in the same region survived. The cause was a blank parameter defaulting to a one-year term, not a "misconfiguration by the customer".
7. Snowflake 2024: Mandiant found no breach of Snowflake's own environment. It was customer credentials without MFA; the notified count is "approximately 165" organisations.
8. Capital One 2019: Capital One's own page says only "configuration vulnerability"; the 106 million is two "approximately" figures summed (100 million US, 6 million Canada). Card numbers and login credentials were not compromised per that page.
9. Kinesis 2020: the capacity addition was the trigger, not the root cause; the root cause was a per-server thread count that scales with fleet size. AWS does not state the thread limit.
10. Datadog 2023: the postmortem gives no cost and, in what I read, no percentage of nodes affected, only "tens of thousands of nodes". It blames a "legacy security update channel", not a bad deploy by Datadog.
11. Segment "exactly once": the post describes deduplication over a size-bounded window of about four weeks, with a measured duplicate rate of about 0.6%. It is not a transactional exactly-once guarantee.
12. Kappa: Kreps himself says the idea may be too simple to merit a Greek letter, and his recipe needs 2x output storage and log retention as long as the reprocessing horizon. Uber's "Kappa" post actually backfills from Hive, not from Kafka.
13. Stripe idempotency post: contains no figures such as key retention periods; those are in the API docs, not this post.
14. Shopify "$1 million query": it was a projected monthly cost caught before launch, not money spent.
15. Prime Video "90%": the original post is no longer at its URL. By secondary accounts the saving applied to one monitoring service, not to Prime Video as a whole. I could not check the primary.
16. Deutsche Wohnen: the 14.5 million euro figure is the fine as issued, and the release itself says it was not final.
17. Internal inconsistencies inside primary sources that you should not paper over: Uber Zeus (SSD life "six months" vs "3 months"), GitLab (loss window ending 23:30 vs 00:00 UTC), Google 12 June 2025 (duration "3 hours" vs end at 18:18), Cloudflare (impact start 11:20 vs 11:28).
18. Product naming: "Dataplex Universal Catalog" and "BigLake" are both already superseded names (Knowledge Catalog; Lakehouse for Apache Iceberg), while the APIs keep the old names.

Files: nothing was written to the project. Scratch PDF text extractions are in C:\Users\kusha\AppData\Local\Temp\claude\s\184088955002\scratchpad\dl (knight.txt, unity.txt, cs.txt, dw.txt, lakehouse.txt, df.txt) and can be deleted.