---
chapter: 1
title: Where data lives
question: Where is the order saved, and where should we copy it for analysis?
oneLine: The app's database is built to run the business, a separate store is built to analyze it, and data engineering is the bridge between the two.
minutes: 13
---

At 8:14 PM Priya taps "Order" on a paneer wrap, and QuickBite saves order 9137 as one row in its Postgres database. That row is where our story starts. Before we copy it anywhere, we need to know the kinds of places data can live and what each one is good at. This chapter answers: where is the order saved, and where should we copy it for analysis?

## In everyday life

Think of a restaurant kitchen and its accounts office. The kitchen handles one order at a time, quickly, while a customer waits. The accounts office looks at a whole month of bills at once to see what sold. Nobody does the monthly accounts on the kitchen counter during the dinner rush. Data works the same way: one place serves the customer, another place studies the business.

## 1.1 Three kinds of data (Foundation)

Before choosing where to store something, ask what shape it has. The shape tells you which storage fits.

| Property | Structured | Semi-structured | Unstructured |
|---|---|---|---|
| Schema (the list of fields) | Fixed, decided first | Inside each record, flexible | None |
| QuickBite example | The `orders` table | An app click event in JSON | A food photo |
| Other examples | CSV, SQL tables | JSON, XML, Avro, logs | Images, video, PDFs, audio |
| How easy to query | Direct SQL | Needs parsing first | Needs special tools |
| Changing the fields | A planned change (a migration) | Just add a field | Not applicable |
| Where it lives | Databases, warehouses | Lakes, document databases | Object storage |

Structured data is the easiest to total up. Semi-structured data carries its field names inside every record, so one click event can have a `coupon` field and the next one not. Unstructured data is raw bytes; usually only its metadata (file name, restaurant id, upload date) goes in a table.

## 1.2 Running the business vs analyzing it: OLTP and OLAP (Foundation)

These two words describe two different kinds of work.

**OLTP** (Online Transaction Processing) is the app's own database. It does thousands of tiny jobs: save order 9137, change its status, read it back. Each job touches one or a few rows and must finish in a few milliseconds, because a real customer is waiting.

**OLAP** (Online Analytical Processing) is where the big questions are asked, such as "revenue by city last quarter". One question may scan millions of rows but only a few columns, and taking seconds is fine.

```flow
title: OLTP creates the data, OLAP analyzes it, data engineering moves it across
Postgres (OLTP): save order 9137 -> Data engineering: copy and reshape -> Warehouse (OLAP): revenue by city
```

| | OLTP | OLAP |
|---|---|---|
| Purpose | Run the business | Analyze the business |
| Query pattern | Read or write single rows | Scan millions of rows |
| Speed target | Milliseconds per query | Seconds to minutes is fine |
| Who uses it | The app, end users | Analysts, data scientists |
| Table design | Normalized (each fact stored once) | Denormalized (fewer, wider tables) |
| Products | PostgreSQL, MySQL, MongoDB | Snowflake, BigQuery, Redshift |

"The source is a Postgres database of user transactions" is the OLTP side. "Build daily revenue reporting" is the OLAP side. A data engineer builds the bridge. [Click the app database in the first attempt](#/sandbox?preset=naive&select=db) and read what it is best for, then [click the warehouse in the nightly design](#/sandbox?preset=nightly&select=wh) and compare.

## 1.3 Why columns matter: row stores vs column stores (Core)

This is the physical reason OLTP is fast for single orders and OLAP is fast for totals. It is about how bytes are laid out on disk.

A **row store** keeps all of one order's values next to each other. Reading "everything about order 9137" is one quick read, which is what the app needs. A **column store** keeps all values of one column together: all ids, then all cities, then all amounts.

For `SELECT AVG(amount) FROM orders`, the column store reads only the `amount` column. The row store must read every full row just to reach the amounts. On a table with 50 columns, that is about 50 times more data. Try it:

```sim
row-vs-column
```

There is a second benefit. Values of the same type sitting together compress well. A `city` column with 200 distinct cities across a billion rows shrinks to almost nothing with a small lookup list (dictionary encoding). A row store cannot do this, because neighbouring bytes are different kinds of values.

This one idea explains why Parquet beats CSV for analytics (Chapter 2) and why heavy analytics never runs on the production Postgres database.

## 1.4 Databases: relational and NoSQL (Core)

Databases are where data is born, so they are the source of almost every pipeline.

**Relational databases** (PostgreSQL, MySQL) store rows in tables, use SQL and guarantee ACID. Here is ACID with Priya's payment:

- **Atomicity:** charging her card and creating order 9137 happen together or not at all.
- **Consistency:** the rules always hold, for example an order amount is never negative.
- **Isolation:** two people buying the last biryani at the same moment do not both get it.
- **Durability:** once the order is confirmed, it survives a server crash.

**NoSQL** is not one thing. There are four types, each built for one access pattern (the way the app reads and writes).

| Access pattern | Database type | Why |
|---|---|---|
| Orders and payments with ACID guarantees | Relational (PostgreSQL) | Transactions, joins, constraints |
| Look up a cart by session id | Key-value (Redis, DynamoDB) | One key in, one value out, very fast |
| User profiles with varying fields | Document (MongoDB) | Fields differ per user, nested data |
| A huge stream of messages, read by channel | Wide column (Cassandra, HBase) | High write rate, partitioned by a key |
| Friends of friends, fraud rings | Graph (Neo4j, Neptune) | Following links is the main query |

Discord is a public example of the wide-column row: it stored chat messages in Cassandra, partitioned by channel, and later moved them to ScyllaDB, cutting 177 Cassandra nodes to 72.

QuickBite uses a key-value store for the live rider position. [See the Redis card in the live tracking design](#/sandbox?preset=live&select=redis).

## 1.5 The analytics side: warehouse, lake and lakehouse (Core)

Now we leave the app and look at where the copy of the order goes.

```flow
title: From the orders database to the dashboard
Good | Orders DB: runs the app -> Data lake: raw files, cheap -> Warehouse: clean tables, fast SQL -> Dashboard
Mistake | Orders DB: runs the app -> Dashboard: analytics on the live database
```

**Data lake** (S3, ADLS, GCS). Cheap object storage that keeps everything raw, in any format, at about $23 per TB per month. Nothing checks the format when data is written; you apply a schema when you read it (schema-on-read). Files sit in folders, often by date:

```
s3://quickbite-lake/
   raw/orders/date=2026-12-08/
   raw/app_events/date=2026-12-08/
   raw/images/food_photos/
   processed/clean_orders/date=2026-12-08/
```

Good: stores any type, with no upfront schema, and many engines can read it. Bad: no transactions, no format checks, no indexes. Without care it becomes a data swamp nobody trusts.

**Warehouse** (Snowflake, BigQuery, Redshift). Holds only the cleaned, structured subset. It is columnar, speaks SQL, and checks the schema when data is loaded (schema-on-write). Modern warehouses separate compute from storage: the data sits in one place and you rent query power only when you need it. Storage costs more than in the lake, but queries are fast.

| Warehouse | Cloud | How you pay | Known for |
|---|---|---|---|
| Snowflake | AWS, Azure, Google Cloud | Compute credits | Clean compute and storage split, data sharing |
| BigQuery | Google Cloud | On demand, about $6.25 per TiB scanned | Serverless, nothing to manage |
| Redshift | AWS | Cluster or serverless | Deep AWS integration |

**Lakehouse.** A table format (Delta Lake, Apache Iceberg or Apache Hudi) on top of the lake files. The format stores no data itself. It keeps a record of which files make up the table, what the schema is, and a log of every change. That gives the lake five warehouse powers: ACID transactions, schema enforcement (bad writes are rejected), schema evolution (add or rename columns without rewriting files), time travel (query the table as it was last Tuesday), and efficient updates and deletes.

| Table format | Came from | Best at |
|---|---|---|
| Delta Lake | Databricks | Deepest Spark integration |
| Apache Iceberg | Netflix | Works with many engines; open standard |
| Apache Hudi | Uber | Upserts and change data capture (Chapter 4) |

The clouds sell these as managed services too, for example Amazon S3 Tables and Google's Lakehouse for Apache Iceberg. [Open the lake in the hybrid design](#/sandbox?preset=hybrid&select=lake), where the table format is switched on, and turn it off to see what is lost.

The lower lane in the flow above is the classic mistake: analytics straight on the orders database slows the live app.

## 1.6 Choosing storage: the decision path (Advanced)

Put the sections together and every storage question becomes two questions.

```flow
title: Two questions decide the storage
Live app | Needs transactions? -> Yes: relational -> No: the NoSQL type that fits the access pattern
Analysis | What state is the data in? -> Raw and mixed: lake -> Clean tables, SQL team: warehouse -> Both on one copy: lakehouse
```

Real platforms combine them. The usual path is source database, then the lake as Parquet, then a warehouse or lakehouse. Uber's public history shows why each layer appeared: a warehouse alone grew too costly, a Hadoop lake with Parquet fixed that but rewrote whole datasets on every load, and Hudi tables then added incremental updates.

**Worked example: QuickBite's three sources.**

| Source | Shape | Where it goes | Why |
|---|---|---|---|
| Orders (Postgres, 10M a day) | Structured, transactional | Stays in Postgres for the app; copied daily to S3 as Parquet; loaded into the warehouse | ACID at the source, fast SQL for reports |
| App click events (500M a day) | Semi-structured JSON | S3 as Parquet; then the warehouse, or queried in place as an Iceberg lakehouse | Huge volume, fields change, cost matters |
| Food photos (50K a day) | Unstructured | S3 object storage; file name, restaurant id and upload date in a table | Only the metadata can be queried |

```flow
title: Three sources, three homes
Orders | Postgres rows -> Lake: raw Parquet -> Warehouse: star schema
Clicks | JSON events -> Lake: raw Parquet -> Iceberg lakehouse
Photos | Image files -> Lake: object storage -> Metadata table only
```

Everything lands raw in the lake first: it is cheap, and if a later step breaks, the raw copy is still there to reprocess.

The three-step answer for any "where would you store this?" question:

1. **Classify:** "10M orders a day, structured, from Postgres; 500M click events, semi-structured JSON. Orders need ACID at the source; analysts need daily revenue across both."
2. **Recommend:** "Keep orders in Postgres for the app. Land both datasets in S3 as Parquet, partitioned by date, and load the cleaned data into the warehouse."
3. **Trade-off:** "An Iceberg lakehouse would save the warehouse cost, but the team is SQL-first and knows the warehouse, so the simplicity is worth it."

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| "Use a data lake because it's cheaper." | Analysts cannot get fast SQL from raw files; you save on storage and lose more in analyst time | "Raw data in the lake for cost, cleaned data in a warehouse for fast queries." |
| "Put all data in the warehouse." | Raw logs, images and JSON cost more there than in object storage, and most is never queried | "Raw lands in S3 at about $23 per TB; only the query-ready subset goes to the warehouse." |
| Running `AVG(total_amount)` over 500M rows on the live Postgres | Slows real customers, and a row store reads every column of every row | "Extract nightly to a columnar warehouse; analysts query that." |
| "A data lake with ACID transactions." | A plain lake has no ACID; a table format adds it, and that makes it a lakehouse | "A lakehouse: Iceberg on S3 for ACID, schema checks and time travel." |
| "MongoDB, because it's NoSQL." | No reason tied to the data | "MongoDB, because the data is document-shaped with varying fields." |

## Revise in 60 seconds

- Three shapes: structured (fixed columns), semi-structured (fields inside each record: JSON, XML, Avro), unstructured (bytes: images, video, PDFs).
- OLTP runs the business: tiny one-row jobs, milliseconds, normalized. OLAP analyzes it: huge scans, seconds are fine, denormalized.
- Row store: fast single record. Column store: fast totals, reads only the needed columns, compresses well.
- ACID: all-or-nothing, rules always hold, no interference, survives crashes.
- NoSQL by access pattern: key-value (Redis), document (MongoDB), wide column (Cassandra), graph (Neo4j).
- Lake: cheap raw storage, schema-on-read, about $23 per TB per month.
- Warehouse: clean, columnar, schema-on-write, compute separate from storage.
- Lakehouse: lake files plus Delta Lake, Iceberg or Hudi for ACID, schema checks, time travel and upserts.

## Practice

<details><summary>A ride app writes 50,000 trip updates a second and must show one trip's status instantly. OLTP or OLAP?</summary>

OLTP. Many small single-row reads and writes with a user waiting. Analyzing all trips later is OLAP, in a separate system.

</details>

<details><summary>Why is SELECT AVG(amount) faster in a warehouse than in Postgres on the same billion rows?</summary>

The warehouse is a column store, so it reads only the `amount` column, which is also highly compressed. Postgres is a row store and has to read every full row. With 50 columns that is roughly 50 times more data.

</details>

<details><summary>Classify each: a PDF invoice, a CSV of payments, a JSON app event.</summary>

PDF: unstructured. CSV: structured. JSON event: semi-structured.

</details>

<details><summary>Someone says: "Store it in a data lake with ACID transactions." What do you correct?</summary>

A plain lake has no ACID. You need a table format such as Iceberg, Delta Lake or Hudi on top of the lake files, which makes it a lakehouse.

</details>

<details><summary>Which database fits a shopping cart looked up by session id, very fast?</summary>

A key-value store such as Redis: one key in, one value out.

</details>

## Next

We decided that order 9137 is copied out of Postgres into a lake, and then into a warehouse. But copied as what: a CSV file, JSON, something smarter? The column idea from 1.3 is about to matter a lot. Chapter 2 picks the file format for every step of the journey.
