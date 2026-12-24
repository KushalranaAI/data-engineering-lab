# Writing a lesson

A lesson is one Markdown file in `content/`, named `NN-slug.md`. The file name sets the order. Each lesson is one
chapter of the story of a single QuickBite food order, from the app database to a dashboard.

## Front matter

```
---
chapter: 4
title: Data pipelines
question: How does data move from the app to the warehouse every day, safely?
oneLine: A pipeline moves data in five stages (ingest, store, transform, serve, monitor), run by an orchestrator, and it must be safe to re-run.
minutes: 14
---
```

All five fields are required. `oneLine` is one sentence a learner can say out loud.

## Sections, in this order

1. An opening paragraph with no heading: where the order is now, and the question this chapter answers.
2. Three to seven `## N.M Title` sections that teach the ideas. End each heading with its level in brackets:
   `(Foundation)`, `(Core)` or `(Advanced)`. Each section opens with at least two full paragraphs of explanation
   before any table, diagram or code. Use tables for comparisons. Put at least one interactive block (see below)
   in most sections.
3. `## In production`: one real case in 80 to 160 words (a named system, a published number with its source, a
   failure and its cause), ending with what the reader should do differently. No household comparison and no
   ```scene block: the voice and the analogy rule are in `src/design/WRITING.md`.
4. `## Wrong vs right`: a table with the columns `Wrong`, `Why it's wrong`, `Say this instead`.
5. `## Revise in 60 seconds`: 5 to 9 bullets, facts only.
6. `## Practice`: 4 to 8 questions, each as
   `<details><summary>The question?</summary>\n\nThe answer.\n\n</details>` (blank lines inside, so Markdown renders).
7. `## Next`: two or three sentences handing the order to the next chapter.

## Interactive blocks

**A link into the sandbox.** An ordinary Markdown link whose target starts with `#/sandbox`:

```
[Open the broken first attempt](#/sandbox?preset=naive)
[See the Kafka card in the live design](#/sandbox?preset=live&select=log)
```

Scenario ids: `naive`, `nightly`, `live`, `overkill`, `hybrid`, `ch-morning`, `ch-live`, `ch-forget`, `ch-bill`,
`cs-shopify-cdc`, `cs-shopify-query`, `cs-robinhood`, `cs-phe`, `cs-cloudflare`, `cs-deutsche-wohnen`.
Component ids for `select` (only those present in the scenario): `db` app database, `ex` scheduled extract,
`cdc`, `log` event log (Kafka), `flink`, `job` batch job (Spark), `lake`, `wh` warehouse, `redis`, `dash` or `app`
dashboard, `gps` app events, `af` orchestrator. Other pages: `#/tools` (tool library), `#/sql` (SQL practice),
`#/sql?ex=<exercise id>`.

**A focused simulator**, on its own line as a fenced block whose language is `sim` and whose body is the id:

````
```sim
retry-trap
```
````

Simulator ids: `row-vs-column`, `parquet-pruning`, `retry-trap`, `grain-fanout`, `shuffle-vs-broadcast`,
`skew-salting`, `partitions-consumers`, `late-events`, `batch-vs-stream-cost`, `scan-cost`.

**Runnable SQL.** A fenced block with the info string `sql run` gets a Run button and executes in the browser
(DuckDB). Plain ` ```sql ` is shown but not runnable. Runnable queries may only use these tables:

| Table | Columns |
|---|---|
| `customers` | `customer_id`, `name`, `email` (sometimes NULL), `city`, `signup_date` |
| `orders` | `order_id`, `customer_id`, `order_date`, `total_amount` (sometimes NULL), `status` |
| `order_items` | `item_id`, `order_id`, `product_id`, `quantity`, `unit_price` |
| `products` | `product_id`, `name`, `category`, `price` |
| `user_logins` | `user_id`, `login_date` |
| `events` | `event_id`, `user_id`, `event_type`, `event_time` (contains duplicates on purpose) |

Dates run from 2026-08-01 to 2026-10-31. Write standard SQL that DuckDB accepts, and keep results small
(`LIMIT 20` or an aggregate).

SQL exercise ids for `#/sql?ex=`: `left-join-zero`, `having-filter`, `top-categories`, `rank-per-city`,
`running-total`, `day-over-day`, `moving-average`, `dedup-latest`, `avg-null-trap`, `never-ordered`,
`cte-big-days`, `retention-7d`.

**A flow diagram.** A fenced block with the language `flow`. One lane per line. Boxes are separated by ` -> `. A box
is `Title` or `Title: note`. A lane may start with a label and a bar: `Label | box -> box`. An optional first line
`title: ...` captions the diagram.

````
```flow
title: ETL transforms before loading; ELT loads raw first
ETL | Postgres -> Transform outside: Spark job -> Warehouse: only the final form
ELT | Postgres -> Load raw: lake or warehouse -> Transform inside: dbt + SQL -> Clean tables
```
````

Keep a lane to six boxes or fewer and titles short, so it fits a phone screen.

## Style

- Plain, direct English for someone new to the field. Define a term the first time it appears.
- No emoji, no exclamation marks, no hype words, no em dashes.
- Keep every example inside QuickBite (Priya's paneer wrap, order 9137) unless a real company is being cited.
- 1,200 to 2,200 words per lesson. Tables and blocks do the heavy lifting; prose stays short.
- Write original sentences. Do not mention any video, lecturer or course.

## Facts

- A number about a real company needs a primary source; `docs/RESEARCH.md` lists the verified ones and the famous
  numbers the sources do not support. If you cannot source it, leave it out.
- Prices are approximate list prices. Say "about" and never present one as a quote.
- Current names (checked December 2026): Google's catalog is **Knowledge Catalog** (formerly Dataplex Universal
  Catalog; the old Data Catalog is shut down). Iceberg tables on Google Cloud are **Lakehouse for Apache Iceberg**
  (formerly BigLake). AWS's managed Flink is **Amazon Managed Service for Apache Flink**. Google Cloud has
  **Managed Service for Apache Kafka**. BigQuery on-demand is about $6.25 per TiB scanned.
