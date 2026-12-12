---
chapter: 2
title: Data formats
question: In what file shape should the order travel and be stored at each step?
oneLine: Avro for data that is moving, Parquet for data that is stored for analysis, and CSV or JSON only for small or human-facing jobs.
minutes: 13
---

Chapter 1 decided where Priya's order goes: out of Postgres, into the data lake, then into the warehouse. This chapter answers the next question: in what file shape should order 9137 travel and be stored at each step? The wrong answer can mean several times more storage cost, much slower queries, or both.

## In everyday life

Think of moving house. While boxes are in the truck, each one is sealed and labeled on its own, so anyone can carry one box without seeing the others. That is Avro: one record at a time, with a label saying what is inside. Once you arrive, you unpack into cupboards sorted by type, all plates together and all books together, so you grab only what you need. That is Parquet. A handwritten list of everything (CSV or JSON) is fine for a small move and useless for a warehouse.

## 2.1 Formats along the journey (Foundation)

```flow
title: The format changes as the order moves
Sources: JSON, CSV, table rows -> Kafka: Avro + schema registry -> Data lake: Parquet + Snappy, by date -> Warehouse: its own columnar format
```

1. **Sources** speak whatever suits them. APIs and app events send JSON. The finance team drops a CSV every morning. The orders database holds rows. You do not choose these; you receive them.
2. **Kafka** carries events one by one, so each event is turned into compact bytes (serialized) as Avro, with its schema kept in a schema registry. This is data in motion.
3. **The data lake** stores the events as Parquet, compressed with Snappy, in folders by date. This is data at rest, ready for analysis.
4. **The warehouse** loads the Parquet into its own internal columnar format, which you never touch directly.

[See the event log in the hybrid design](#/sandbox?preset=hybrid&select=log), where the schema registry is switched on.

## 2.2 Text formats: CSV and JSON (Foundation)

CSV is rows of text separated by commas:

```
order_id,customer_id,item,amount,order_date
9137,501,paneer wrap,249,2026-12-08
9138,502,biryani,320,2026-12-08
```

Every tool reads it, and so can a person. But it has no types (is 249 a number or text?), no nesting, no built-in compression, and it breaks when the data itself contains a comma unless every field is quoted.

JSON is key-value pairs, with nesting and lists:

```
{
  "order_id": 9137,
  "item": "paneer wrap",
  "amount": 249,
  "delivery": { "method": "express", "rider_id": "R-552" }
}
```

It describes itself, because the field names are inside every record. That is also its weakness: every record repeats every key. At 500 million events a day with 30 fields, the repeated names alone add tens of gigabytes, and text is slower to read than binary because every value must be converted to its real type.

| Situation | Format | Why |
|---|---|---|
| Small export to another team | CSV | Opens in a spreadsheet, easy to check |
| API requests and responses | JSON | Self-describing, flexible, nested |
| Production analytics at scale | Neither | Too slow, too big, no column access |

QuickBite's first attempt kept JSON in the lake. [Open that lake](#/sandbox?preset=naive&select=lake), switch JSON to Parquet, and watch the stored size per day.

## 2.3 Binary formats: Parquet, ORC and Avro (Core)

Remember the row layout and column layout from Chapter 1. CSV and Avro are row formats. Parquet and ORC are column formats. Everything below follows from that.

**Apache Parquet** is columnar, compressed and binary, with the schema stored inside the file. It is the default for analytics: Spark, Trino, Athena, BigQuery, Snowflake and Databricks all read it.

Inside, a Parquet file is split into **row groups** (blocks of rows). Within each row group, every column is stored as its own **column chunk**. At the end of the file, the **footer** holds the schema and the minimum and maximum value of each column in each row group. The engine reads the footer first, and that enables two savings:

- **Predicate pushdown.** The query wants `amount > 1000`. If a row group's largest amount is 900, nothing in it can match, so the engine skips the whole group without opening it.
- **Column projection.** The query needs only `amount`, so the other column chunks are never read.

With two row groups of four columns each, a query can end up reading one chunk out of eight. Try different filters and column lists:

```sim
parquet-pruning
```

**Apache ORC** is also columnar and compressed. Use it on Hive or older Hadoop systems; elsewhere Parquet has wider support.

**Apache Avro** is a row format, built for writing and moving data, not for analysis. Its schema is kept separately in a schema registry, and it handles schema changes between senders and receivers well. It is the usual format on Kafka.

| Feature | Parquet | ORC | Avro |
|---|---|---|---|
| Layout | Columnar | Columnar | Row |
| Best for | Analytics, lake, warehouse | Hive and Hadoop analytics | Streaming, messaging, ingestion |
| Schema | Inside the file | Inside the file | Separate (schema registry) |
| Compression | Excellent | Excellent, sometimes slightly better | Good |
| Read only needed columns | Yes | Yes | No, reads the whole record |
| Skip non-matching blocks | Yes | Yes | No |
| Schema changes | Add columns (old files return NULL) | Add columns | Full reader and writer compatibility rules |

## 2.4 Compression and encoding (Core)

Why compress? A 1 TB dataset compressed to 200 GB costs 80% less to store (on S3, about $4.60 a month instead of about $23) and moves five times faster over the network. It usually makes queries faster too, because disk and network reads tend to be the slow part.

| Algorithm | Shrinks by | Compress | Decompress | Use it for |
|---|---|---|---|---|
| Snappy | 3 to 4x | Very fast | Very fast | The common Parquet default; data read often |
| Gzip | 5 to 7x | Slow | Moderate | Archives where space matters most |
| Zstd | 4 to 7x | Fast | Fast | Best balance; increasingly used in place of Snappy |
| LZ4 | 2 to 3x | Fastest | Fastest | Latency-critical reads |

These ratios are typical ranges, not guarantees; they depend on the data.

Before compression, Parquet first **encodes** each column using patterns in its values:

| Encoding | What it does | Good for |
|---|---|---|
| Dictionary | Gives each distinct value a small number and stores the numbers. Seven city names become a three-entry dictionary plus seven tiny codes | Few distinct values: status, city, category |
| Run-length | Stores a value once, with how many times it repeats in a row | Sorted data with long runs |
| Delta | Stores the first number, then only the small differences | Timestamps and increasing ids |

Block compression (Snappy, Gzip or Zstd) then runs on top. Together these layers are why Parquet files are usually 5 to 10 times smaller than the same data as CSV, and faster to query.

## 2.5 When to check the data: schema-on-write vs schema-on-read (Core)

Suppose one broken row arrives: an amount that is not a number.

```flow
title: The same bad row, two outcomes
Schema-on-write | Bad row arrives -> Table says amount is DECIMAL -> Insert fails now: you find out at once
Schema-on-read | Bad row arrives -> File stored as it is -> Found later: a NULL, an error or a wrong total
```

**Schema-on-write** (warehouses, relational databases) checks every row as it is written:

```sql
CREATE TABLE orders (order_id BIGINT NOT NULL, amount DECIMAL(10,2), order_date DATE NOT NULL);
INSERT INTO orders VALUES (9140, 'not_a_number', '2026-12-08'); -- fails now
```

**Schema-on-read** (data lakes) stores files as they are. You describe the columns only when you query, for example with an external table pointing at `s3://quickbite-lake/raw/orders/`. The bad row is accepted silently and only shows up later.

| | Schema-on-write | Schema-on-read |
|---|---|---|
| When it checks | At write time | At query time |
| Quality guarantee | High, rejects bad data | Low, accepts everything |
| Flexibility | Low, define the schema first | High, store now, decide later |
| When you find problems | Immediately | Later, as wrong results |

Use both on purpose: accept everything in the raw landing zone so ingestion never blocks, and enforce the schema on the curated tables people read.

**Schema evolution (Advanced).** Sources change: a new field appears, an old one goes, a type changes. How painful that is depends on the format.

- **Avro** handles it natively. Reader and writer schemas can differ. Adding a field with a default keeps old and new readers working, and the schema registry refuses changes that would break consumers.
- **Parquet** can add columns (old files return NULL for them). Removing or renaming means rewriting files.
- **Delta Lake and Iceberg** add full evolution on top of Parquet (add, rename, drop, reorder) as cheap metadata changes, with no file rewrites.

Slack described a real version of this. Its warehouse was Parquet read by Hive, Presto and Spark. After fields were added or removed, Presto matched Parquet columns by position while Hive matched them by name, so Presto returned values in the wrong columns without failing. [Open the live design](#/sandbox?preset=live), run the incident "A column is renamed", and see what would have refused the change.

## 2.6 Choosing a format (Core)

Start from how the data will be used, not from which format is "best".

```flow
title: Pick the format from the use
Moving | One record at a time: Kafka, services -> Avro + schema registry
Stored | Kept for analytics -> Parquet + Snappy: Zstd or Gzip for archives
Legacy | Hive or older Hadoop -> ORC
Small | One-off export, API payload, config -> CSV or JSON
```

**Worked example: QuickBite's app events.** 500 million events a day, 30 fields each, about 500 bytes per event. Analysts query 3 to 5 fields at a time, for example "events by type and device for the last 7 days". The storage budget is tight and volume is growing.

1. Queries read 3 to 5 of 30 columns, so use a columnar format. That rules out CSV, JSON and Avro.
2. The budget is tight, so compress: Parquet with Snappy.
3. Queries filter by date, so partition by date.
4. New fields will appear, and Parquet can add columns without rewriting old files.

| Stored as | Per day | One year kept | S3 cost per month for that year |
|---|---|---|---|
| CSV | 250 GB | about 91 TB | about $2,100 |
| JSON (repeated keys, about 40% more) | about 350 GB | more than CSV | more than CSV |
| Parquet + Snappy | about 50 to 60 GB | about 20 TB | about $460 |

That is about $19,700 a year saved on storage alone, once a year of data is kept. The bigger saving is in reading: a 3-column query for one day reads about 5.5 GB (3 of 30 columns of about 55 GB) instead of the whole 250 GB, about 45 times less. On an engine that charges by data scanned, such as BigQuery on demand at about $6.25 per TiB, that is the difference between about $1.40 and about 3 cents for every run of the query.

Answer: Parquet with Snappy, partitioned by date, in S3. Keep the raw JSON for 7 days in a raw zone for debugging, then delete it.

[Open the million-dollar query case](#/sandbox?preset=cs-shopify-query) to see scan pricing at work, or [cut the bill of a lake that still keeps JSON](#/sandbox?preset=ch-bill&select=lake).

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| "We keep analytics data as JSON because our APIs produce it." | Repeated keys, no column access, text parsing on every query | "Land raw JSON in a raw zone, convert to Parquet on ingestion, keep raw for 7 days." |
| "Our daily pipeline uses CSV because it's simple." | No types, no compression, silent breakage on commas | "CSV only for small one-off transfers; Parquet for storage, Avro for streaming." |
| "Store it as Parquet." (nothing more) | Leaves out compression, which shows you know the trade-off | "Parquet with Snappy, since it is read far more than written; Zstd for archives." |
| "Parquet for Kafka messages." | Parquet is for big files read in batches; Kafka sends single records | "Avro with a schema registry on Kafka; convert to Parquet when it lands in the lake." |

## Revise in 60 seconds

- Row formats: CSV (text), Avro (binary). Column formats: Parquet, ORC.
- Avro is for data in motion (Kafka, schema registry, strongest schema evolution). Parquet is for data at rest (the analytics default).
- Parquet's two savings: column projection, and predicate pushdown using the min and max per row group in the footer.
- Typical compression: Snappy 3 to 4x and fast, Gzip 5 to 7x and slow, Zstd 4 to 7x and fast, LZ4 2 to 3x and fastest.
- Encodings: dictionary (few distinct values), run-length (repeats), delta (sorted numbers). Parquet is usually 5 to 10 times smaller than CSV.
- Schema-on-write checks at write time (warehouse). Schema-on-read checks at query time (lake). Raw zone on-read, curated tables on-write.

## Practice

<details><summary>Why is Avro, not Parquet, used for Kafka messages?</summary>

Kafka sends individual records that are written and read one at a time. Avro is a compact row format built for that, and it works with a schema registry to manage schema changes between producers and consumers. Parquet is built for large files read in batches, where skipping columns pays off.

</details>

<details><summary>A query asks for SUM(amount) WHERE amount > 1000. Which two Parquet features cut what is read?</summary>

Column projection (read only the `amount` column) and predicate pushdown (skip row groups whose maximum amount is 1000 or less, using the footer statistics).

</details>

<details><summary>Which encoding fits a sorted timestamp column, and which fits a status column with 5 values?</summary>

Delta encoding for sorted timestamps. Dictionary encoding for the status column, which has few distinct values. Run-length also helps if the data is sorted by status.

</details>

<details><summary>Raw zone or curated layer: where do you use schema-on-read, and why?</summary>

The raw zone, so ingestion never blocks on unexpected data. The curated layer uses schema-on-write so analysts only see validated data.

</details>

<details><summary>A source adds a new field to its Avro events. How do you keep old consumers working?</summary>

Add the field with a default value. Old readers ignore it, new readers reading old records use the default, and the schema registry checks the change against its compatibility rules before accepting it.

</details>

## Next

Order 9137 now sits as Parquet in the lake and as a row in warehouse tables. Data that just sits there is useless until someone asks it questions. Chapter 3 teaches the language for asking: SQL, and the specific SQL patterns data engineers use every day.
