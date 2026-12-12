---
chapter: 5
title: Data modeling
question: How should the tables be organized so questions are easy and the answers are right?
oneLine: Apps store data normalized so every fact lives once, warehouses store it as a star schema of one fact table plus dimensions, and you state the grain first and keep history where reports need it.
minutes: 16
---

Chapter 4's pipeline now delivers Priya's order 9137 to the warehouse every morning. But in what shape? The same order can sit in one giant table or in several small linked ones, and that choice decides whether analysts get right answers in seconds or wrong answers slowly. This chapter answers: how should the tables be designed, in the app database and in the warehouse?

## In everyday life

A normalized database is a well-run office filing cabinet. Each customer has one file, and every invoice only says "see customer file C-1001". A star schema is the sales summary the manager reads: each sale written once in the middle, with labelled folders around it for who, what, where and when. One is built for filing without mistakes, the other for reading quickly.

## 5.1 What a data model is (Foundation)

A **data model** is the agreement between how data is stored and how it will be queried: the tables, the columns, the relationships, and the level of detail each row holds, called the **grain**.

A wrong model makes queries wrong, not just slow: a wrong grain breaks every `SUM` and `COUNT` without any error. A good model makes the right answer the easy one: a two-table join and a `GROUP BY`.

| | Operational model (OLTP) | Analytical model (OLAP) |
| --- | --- | --- |
| Purpose | Run the app | Serve analysts and reports |
| Style | Normalized (3NF) | Denormalized (star schema) |
| Optimized for | Fast, safe writes | Fast, simple reads |
| At QuickBite | Postgres behind the app | The warehouse |

Data starts normalized in the source, and the pipeline reshapes it. [Open the nightly pipeline and click the warehouse](#/sandbox?preset=nightly&select=wh): everything in this chapter is about the shape of the tables inside that one card.

## 5.2 Normalization: every fact in one place (Foundation)

**Normalization** splits data into tables so each fact is stored exactly once. If one wide table copies Priya's city onto every order row, every row must change when she moves, and a missed row leaves the table saying two different things. That is an **update anomaly**. In the normalized design her city lives in one `customers` row and each order stores only `customer_id`, a **foreign key** that points to her.

```flow
title: The same move, two designs
One wide table | Priya moves -> Update every order row -> Miss one: two cities for one person
Normalized | Priya moves -> Update one customers row -> Orders still point to customer_id
```

The rules for getting there are the three normal forms.

| Form | Rule | Broken example | Fix |
| --- | --- | --- | --- |
| 1NF | One value per cell | Two phone numbers in one cell | A `phones` table, one row per number |
| 2NF | Depend on the whole key | In a table keyed by (order_id, item_id), `customer_name` depends only on order_id | Move it to `orders` |
| 3NF | Depend on nothing but the key | `dept_name` depends on `dept_id`, not on the employee | Move it to `departments` |

Normalize when integrity and write speed matter more than analytical read speed, which means app databases.

## 5.3 Denormalization: built for reading (Core)

Normalization is right for the app and wrong for analytics. To answer "revenue by menu category last quarter" on normalized tables, an analyst joins orders, order items, menu items, categories and dates. **Denormalization** joins related data ahead of time into fewer, wider tables. It trades storage and update effort for simple, fast reads.

| | Normalized (OLTP) | Denormalized (OLAP) |
| --- | --- | --- |
| Joins per question | 3 to 5 | 1 to 2 |
| Storage | Little repetition | More repetition |
| Writes | Fast, one row changes | Slower, may touch many rows |
| Analytical reads | Slow, many joins on big tables | Fast |
| Staleness risk | None, it is the source of truth | The copy can lag |

The pipeline's transform step does this, moving cost from query time, paid on every query, to pipeline time, paid once. Three shortcuts build on it:

| Shortcut | What it is | QuickBite example |
| --- | --- | --- |
| Rollup table | Totals added up once after each load | About 150 million item rows a day become about 50,000 daily rows (category, city, day), then about 1,500 monthly rows |
| Materialized view | A saved query result the warehouse keeps and refreshes for you | `mv_daily_revenue`; BigQuery refreshes these in the background |
| Wide table | The fact with dimension columns already joined in | `fact_orders_wide` for drag-and-drop BI tools |

A monthly dashboard then reads 1,500 rows instead of about 4.5 billion. Keep the detail too: you can add up from detail but never split a total apart. Normalize where you write, denormalize where you read.

## 5.4 The star schema: facts and dimensions (Core)

The **star schema** is the most common analytical model. A **fact table** in the middle holds events or measurements. **Dimension tables** around it hold the context.

```flow
title: fact_order_items in the middle, one dimension per question word
Who | dim_customer: name, city, segment -> fact_order_items: keys + quantity, item_amount
What | dim_menu_item: name, category -> fact_order_items
When | dim_date: weekday, quarter, holiday -> fact_order_items
Where | dim_restaurant: name, city, format -> fact_order_items
```

| | Fact table | Dimension table |
| --- | --- | --- |
| Rows | Millions to billions | Thousands to millions |
| Width | Narrow: keys and numeric measures | Wide: many descriptive columns |
| Changes | Append-only, new events | Slowly, attribute updates |
| Example | `fact_order_items`, 1 billion rows, 10 columns | `dim_customer`, 5 million rows, 20 columns |

Every analytical question then has one shape: join the fact to the dimensions you need, group by a dimension column, aggregate a measure. The practice tables work the same way. Here `order_items` plays the fact and `products` a dimension:

```sql run
SELECT p.category,
       SUM(i.quantity * i.unit_price) AS revenue,
       COUNT(DISTINCT i.order_id) AS orders
FROM order_items i
JOIN products p ON p.product_id = i.product_id
JOIN orders o ON o.order_id = i.order_id
WHERE CAST(o.order_date AS DATE) >= DATE '2026-09-01'
  AND CAST(o.order_date AS DATE) < DATE '2026-10-01'
GROUP BY p.category
ORDER BY revenue DESC;
```

More of the same pattern: [top categories exercise](#/sql?ex=top-categories).

One row per event is the most common kind of fact table, not the only one. The question decides the type.

| Type | One row per | Updated? | QuickBite example |
| --- | --- | --- | --- |
| Transaction | Event | No, insert only | `fact_order_items` |
| Periodic snapshot | Thing per day, week or month | No, new rows each period | `fact_daily_restaurant_stock` |
| Accumulating snapshot | Thing, for its whole life | Yes, at each milestone | `fact_order_lifecycle` with ordered, picked up and delivered times |

"What is the average time from order to delivery?" is a subtraction on an accumulating snapshot and a messy self-join on a transaction fact.

## 5.5 Grain: the most important sentence (Core)

**Grain** is what one row of the fact table represents: "one row per ___". Order 9142 has three items worth 320 + 280 + 150 = 750. If the table has one row per item but stores the order total on each, `SUM(order_total)` returns 2,250, three times the truth. This is a **fan-out**, and it inflates every revenue report without an error.

```sim
grain-fanout
```

The same thing happens when a join multiplies rows. Run it on the practice tables:

```sql run
SELECT (SELECT SUM(total_amount) FROM orders) AS true_revenue,
       SUM(o.total_amount) AS revenue_after_join,
       (SELECT COUNT(*) FROM orders) AS rows_before_join,
       COUNT(*) AS rows_after_join
FROM orders o
JOIN order_items i ON i.order_id = o.order_id;
```

Every order is counted once per item, so the second number is too big. Pick measures that belong to the grain: sum `quantity * unit_price` at item grain, or sum `total_amount` before joining. To check a table's grain, compare its row count with the distinct count of its key:

```sql run
SELECT COUNT(*) AS row_count,
       COUNT(DISTINCT item_id) AS distinct_items,
       COUNT(DISTINCT order_id) AS distinct_orders
FROM order_items;
```

Never mix grains in one table. If two item rows (1,200 and 2,400) share a table with a daily total row (3,600), true revenue is 3,600 and `SUM(amount)` returns 7,200. Keep one fact table per grain and put totals in a separate rollup. A retried load that appends twice doubles numbers the same way: [see it in the first attempt](#/sandbox?preset=naive&select=job), and in the [Cloudflare case study](#/sandbox?preset=cs-cloudflare), where duplicate rows from a query doubled a generated file ([Cloudflare's write-up](https://blog.cloudflare.com/18-november-2025-outage/)).

## 5.6 Slowly changing dimensions: keeping history (Advanced)

Dimension values change. Priya orders in Pune in January (400), moves on 1 March, and orders in Delhi on 10 March (300). Do you overwrite her city or keep both?

| | SCD Type 1 | SCD Type 2 |
| --- | --- | --- |
| How | `UPDATE` in place | Close the old row, `INSERT` a new one |
| History kept | No | Yes |
| Q1 report | Pune earned 0, both orders show Delhi | Pune 400, Delhi 300 |
| Use for | Typos, corrections | Any attribute reports group by |

Type 2 depends on two keys. The **natural key** is the id the app uses (`C-1001`). The **surrogate key** is a number the warehouse makes up for each version of the row.

| customer_key | natural_key | city | tier | effective_from | effective_to | is_current |
| --- | --- | --- | --- | --- | --- | --- |
| 4521 | C-1001 | Pune | Standard | 2025-01-10 | 2026-02-28 | false |
| 8903 | C-1001 | Delhi | Standard | 2026-03-01 | 2026-08-31 | false |
| 9310 | C-1001 | Delhi | Gold | 2026-09-01 | 9999-12-31 | true |

```sql
-- One transaction, so nobody sees two current rows or none
UPDATE dim_customer
SET effective_to = '2026-08-31', is_current = false
WHERE natural_key = 'C-1001' AND is_current = true;

INSERT INTO dim_customer
  (customer_key, natural_key, name, city, tier, effective_from, effective_to, is_current)
VALUES (9310, 'C-1001', 'Priya', 'Delhi', 'Gold', '2026-09-01', '9999-12-31', true);
```

When the pipeline loads an order, it looks up the version current at the order's time and stores that `customer_key` in the fact. That gives three kinds of query:

- **Current state**: filter `WHERE is_current = true`.
- **History as it happened**: join fact to dimension on `customer_key`. Pune orders stay in Pune.
- **Point in time**: `WHERE natural_key = 'C-1001' AND DATE '2026-06-15' BETWEEN effective_from AND effective_to` returns row 8903, Standard.

If the fact stored only `C-1001`, the join would match all three versions and every order would appear three times. That is fan-out again. Type 3, a `previous_city` column, keeps only one step of history and is rarely used.

## 5.7 Star, snowflake, Data Vault and JSON (Advanced)

A **snowflake schema** normalizes the dimensions themselves: `dim_menu_item` keeps a `category_key` and `dim_category` stores each category once.

| | Star | Snowflake |
| --- | --- | --- |
| Dimension shape | Flat, one table | Split into sub-tables |
| Joins per query | 2 to 3 | 3 to 5 |
| Repetition | Some | Minimal |
| Use | The default | A very large dimension whose sub-parts change on their own |

With 10 million items and 500 categories, renaming a category touches 1 row instead of 10 million. Otherwise star wins on simplicity.

**Data Vault** suits an organization with 20 or more source systems, frequent schema changes and strict audit. It splits the model into hubs (one business key each), links (relationships between hubs) and satellites (descriptive details with dates, Type 2 built in). You publish star schemas on top for analysts.

**Semi-structured data**: flatten the JSON fields people filter or group by (`event_type`, `amount`) into real columns and leave the rest in a JSON column. Keep the raw JSON in the lake so a field can be flattened and backfilled later.

To model a new business, such as QuickBite Mart's grocery delivery, work in this order: business questions, one fact table per process with a stated grain, dimensions, Type 1 or Type 2 per column, partitioning for the size, rollups last. Then say what you rejected. The finished tables sit in the warehouse of [the full platform](#/sandbox?preset=hybrid&select=wh).

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
| --- | --- | --- |
| One giant flat table with 100 columns | Massive repetition, and nothing is reusable | A star schema: one fact table plus reusable dimensions |
| Order total stored on item rows | `SUM` returns 3 times revenue for a 3-item order and looks believable | Grain is one row per item; order totals come from aggregation |
| Type 1 overwrite on a column reports group by | Priya's January orders move to Delhi and Q1 regional revenue is wrong | SCD Type 2 for any attribute used in grouping |
| Daily summaries and transactions in one table | Summing counts the same money twice | One fact table per grain |
| Natural keys (`C-1001`) in the fact table | The join matches every Type 2 version, so orders repeat | Facts store the surrogate key current at event time |
| Summary-only tables | They cannot answer next quarter's new question | Keep the finest grain and add rollups on top |
| A transaction fact for delivery times | Each milestone is a separate row, so the query needs a self-join | An accumulating snapshot: one row per order, a time per milestone |

## Revise in 60 seconds

- OLTP is normalized: each fact once, fast and safe writes. OLAP is a denormalized star: fast, simple reads. The pipeline converts one into the other.
- Normal forms: one value per cell (1NF), depend on the whole key (2NF), depend on nothing but the key (3NF).
- Star schema: a fact table of keys and numeric measures, append-only, with dimensions for who, what, where and when.
- Grain first: "one row per ___". Wrong grain means fan-out and inflated totals. Never mix grains.
- Three fact types: transaction (insert only), periodic snapshot (one row per thing per period), accumulating snapshot (one row per thing, updated at each milestone).
- SCD Type 1 overwrites. Type 2 adds a row with dates and `is_current`, and facts hold the surrogate key, never the natural key.
- Type 2 queries: current uses `is_current`, history joins on the surrogate key, point in time uses `BETWEEN effective_from AND effective_to`.
- Speed shortcuts sit on top of the star: rollup tables, materialized views, wide tables.
- Star by default; snowflake for a huge dimension with independent sub-parts; Data Vault for many sources and strict audit.

## Practice

<details><summary>A table stores a customer's city on every order row. What goes wrong when the customer moves, and how do you fix the design?</summary>

Every row must be updated, and missing any leaves contradictory data, an update anomaly. Normalize: keep the city once in a `customers` table and store only `customer_id` on orders.

</details>

<details><summary>A table has key (order_id, menu_item_id) and also stores restaurant_name, which depends only on order_id. Which normal form is broken?</summary>

2NF. `restaurant_name` depends on part of the composite key. Move it to a table keyed by order_id, or better, store `restaurant_id` there and keep the name in a restaurants table.

</details>

<details><summary>Revenue on the dashboard is exactly 3 times what finance reports for some days. What do you suspect first?</summary>

A grain problem. Either an order-level amount is stored on item-level rows, or a join reaches a table with several rows per key, so the same money is summed several times. Compare `COUNT(*)` before and after each join.

</details>

<details><summary>A restaurant changes from dine-in to cloud kitchen. Analysts compare revenue by format over time. Type 1 or Type 2?</summary>

Type 2. Format is used for grouping, so past orders must stay attributed to dine-in. Close the old row and add a new one with a new surrogate key.

</details>

<details><summary>The dashboard says revenue was 12 crore yesterday, but the orders database says 8 crore. How do you investigate?</summary>

Check in order. Fan-out: is an order amount on item rows, or does a join on a natural key hit several Type 2 versions? Duplicates: did a retried load insert the day twice? Definitions: does one side include cancelled orders, tax or fees? Time zone: is "yesterday" UTC on one side and IST on the other? Reconcile one day, then one city, then one order.

</details>

## Next

We know the target shape: `fact_order_items` surrounded by dimensions. Building it means reading a very large number of raw rows from the lake every night, then deduplicating, joining and aggregating them, and one machine cannot finish that before 7 AM. Chapter 6 shows how batch processing with Spark splits the work across many machines.
