---
chapter: 3
title: SQL for data engineers
question: How do we ask questions of the stored data, and reshape it?
oneLine: Data engineering SQL is joins, totals, window functions, CTEs, removing duplicates, handling NULLs, and making big queries fast.
minutes: 16
---

Chapters 1 and 2 put Priya's order in the right places and the right file shapes: Parquet in the lake, tables in the warehouse. Stored data is useless until someone asks it questions. This chapter answers: how do we ask questions of the data, and reshape it? SQL does both jobs. It cleans and joins the data on the way in, and it answers "how much did we earn from wraps this week?" on the way out.

Every query with a Run button runs in your browser on the practice tables `customers`, `orders`, `order_items`, `products`, `user_logins` and `events`. Change them and run them again.

## In everyday life

SQL is like giving exact instructions to a librarian: "from the orders shelf, take only last week's orders, group them by city, add up the amounts, and give me the top 5." The librarian always works in the same fixed order, whatever order you say the words in. Most SQL surprises come from not knowing that order.

## 3.1 How a query actually runs (Foundation)

You write SELECT first, but it does not run first.

```flow
title: The logical order of a query
FROM / JOIN: pick and combine tables -> WHERE: drop single rows -> GROUP BY: fold rows into groups -> HAVING: drop whole groups -> SELECT: columns, aliases, windows -> ORDER BY then LIMIT
```

Each step only sees what the steps before it produced. That explains four rules:

- WHERE cannot use an alias from SELECT, because SELECT has not run yet.
- WHERE cannot filter on `SUM(...)`, because groups do not exist yet. That is HAVING's job.
- ORDER BY can use an alias, because SELECT already ran.

This query uses every step:

```sql run
SELECT c.city,
       COUNT(*) AS paid_orders,
       SUM(o.total_amount) AS revenue
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.total_amount IS NOT NULL
GROUP BY c.city
HAVING COUNT(*) >= 2
ORDER BY revenue DESC
LIMIT 5;
```

In the pipeline, this kind of SQL runs inside the warehouse. [See the warehouse in the nightly design](#/sandbox?preset=nightly&select=wh).

## 3.2 JOINs: combining tables (Foundation)

A JOIN matches rows from two tables using a shared column. Data engineers join all day: orders with customers, events with profiles. The join type decides which rows survive.

Take three customers (Aarav, Priya, Rahul) and three orders. Aarav has two orders. The third order belongs to customer 4, who does not exist. Priya and Rahul have no orders.

| Join | Keeps | Result here | Use it for |
|---|---|---|---|
| INNER JOIN | Only matches on both sides | Aarav's two orders | Rows that must exist in both tables |
| LEFT JOIN | Every left row, NULL where there is no match | Aarav twice, Priya and Rahul with NULL orders | "All customers, including those with no orders" |
| RIGHT JOIN | Every right row | All three orders, NULL customer for the third | Rarely; swap the tables and write a LEFT JOIN |
| FULL OUTER JOIN | Everything from both sides | All of the above | Reconciling two systems, such as source vs warehouse |

```sql run
SELECT c.customer_id, c.name, c.city,
       COUNT(o.order_id) AS order_count
FROM customers c
LEFT JOIN orders o ON c.customer_id = o.customer_id
GROUP BY c.customer_id, c.name, c.city
ORDER BY order_count, c.customer_id
LIMIT 20;
```

Note `COUNT(o.order_id)`, not `COUNT(*)`: a customer with no orders still has one row after the LEFT JOIN, so `COUNT(*)` would say 1 instead of 0. Practise it: [count orders including zero](#/sql?ex=left-join-zero) and [find customers who never ordered](#/sql?ex=never-ordered).

## 3.3 Totals: GROUP BY, HAVING and aggregates (Foundation)

GROUP BY folds many rows into one row per group, and aggregate functions compute one value per group.

| Function | What it does | QuickBite example |
|---|---|---|
| `COUNT(*)` | Counts all rows, NULLs included | Orders per customer |
| `COUNT(column)` | Counts non-NULL values | Customers who gave an email |
| `SUM(column)` | Adds values | Revenue per category |
| `AVG(column)` | Averages non-NULL values | Average order value per city |
| `MIN` / `MAX` | Smallest / largest | First order date, latest login |

WHERE filters rows before grouping; HAVING filters groups after. The top-N pattern is GROUP BY, an aggregate, ORDER BY ... DESC, then LIMIT:

```sql run
SELECT p.category,
       SUM(oi.quantity * oi.unit_price) AS total_revenue
FROM order_items oi
JOIN products p ON oi.product_id = p.product_id
WHERE oi.quantity > 0                         -- row filter, before grouping
GROUP BY p.category
HAVING SUM(oi.quantity * oi.unit_price) > 0   -- group filter, after grouping
ORDER BY total_revenue DESC
LIMIT 5;
```

Practise both halves: [filter groups with HAVING](#/sql?ex=having-filter) and [find the top categories](#/sql?ex=top-categories).

## 3.4 Window functions (Core)

A window function calculates across a set of related rows without folding them together. GROUP BY city turns five orders into two city rows. `OVER (PARTITION BY city)` keeps all five rows and adds the city total to each. PARTITION BY is GROUP BY without the folding; ORDER BY inside OVER sets the order within each group.

The three ranking functions differ only on ties:

| Function | On a tie | Example ranks | Use it for |
|---|---|---|---|
| `ROW_NUMBER()` | Never ties | 1, 2, 3, 4 | Picking exactly one row (dedup) |
| `RANK()` | Ties, then skips | 1, 2, 2, 4 | Competition-style ranking |
| `DENSE_RANK()` | Ties, no gaps | 1, 2, 2, 3 | "Top 3", so a tie does not swallow a place |

```sql run
WITH spend AS (
  SELECT c.customer_id, c.city, c.name, SUM(o.total_amount) AS total_spent
  FROM customers c
  JOIN orders o ON o.customer_id = c.customer_id
  GROUP BY c.customer_id, c.city, c.name
)
SELECT city, name, total_spent,
       ROW_NUMBER() OVER (PARTITION BY city ORDER BY total_spent DESC) AS row_num,
       RANK()       OVER (PARTITION BY city ORDER BY total_spent DESC) AS rnk,
       DENSE_RANK() OVER (PARTITION BY city ORDER BY total_spent DESC) AS dense_rnk
FROM spend
ORDER BY city, total_spent DESC
LIMIT 20;
```

**Comparing rows over time.** Each of these looks at a different set of rows (its frame) around the day being calculated:

| Calculation | Looks at | Written as |
|---|---|---|
| Running total | The first day up to today | `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` |
| 7-day moving average | Today plus the 6 days before | `ROWS BETWEEN 6 PRECEDING AND CURRENT ROW` |
| LAG | The previous row | `LAG(x, 1) OVER (ORDER BY day)` |
| LEAD | The next row | `LEAD(x, 1) OVER (ORDER BY day)` |

```sql run
SELECT order_date,
       SUM(total_amount) AS daily_revenue,
       SUM(total_amount) - LAG(SUM(total_amount), 1) OVER (ORDER BY order_date) AS day_over_day_change,
       SUM(SUM(total_amount)) OVER (ORDER BY order_date
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total,
       ROUND(AVG(SUM(total_amount)) OVER (ORDER BY order_date
           ROWS BETWEEN 6 PRECEDING AND CURRENT ROW), 2) AS moving_avg_7d
FROM orders
GROUP BY order_date
ORDER BY order_date
LIMIT 20;
```

`SUM(SUM(total_amount))` is not a typo: the inner SUM is the daily total from GROUP BY, and the outer SUM is the window running across those daily totals. When someone says "trends over time", this is the pattern. Practise: [rank per city](#/sql?ex=rank-per-city), [running total](#/sql?ex=running-total), [day over day](#/sql?ex=day-over-day) and [moving average](#/sql?ex=moving-average).

## 3.5 CTEs and removing duplicates (Core)

A CTE (Common Table Expression) is a named temporary result, written with WITH. Think of each CTE as one step of a small pipeline that the next step can use by name.

```sql run
WITH daily_revenue AS (
  SELECT order_date, SUM(total_amount) AS revenue
  FROM orders
  GROUP BY order_date
),
average_day AS (
  SELECT AVG(revenue) AS avg_revenue FROM daily_revenue
)
SELECT d.order_date, d.revenue, ROUND(a.avg_revenue, 2) AS avg_revenue
FROM daily_revenue d
CROSS JOIN average_day a
WHERE d.revenue > a.avg_revenue
ORDER BY d.revenue DESC
LIMIT 20;
```

Compared with a nested subquery, a CTE reads top to bottom, can be referred to many times, and can be run on its own while debugging. The query plan is usually the same.

Give CTEs names that explain themselves: `retained_users`, not `t2`. Practise: [find the big days with a CTE](#/sql?ex=cte-big-days).

### Removing duplicates

Real data always has duplicates: consumers retry and reprocess events, pipeline re-runs insert rows twice, and sources send the same event twice. Segment measured about 0.6% duplicates among events arriving within a four-week window. The practice `events` table contains duplicates on purpose.

The pattern has two decisions:

1. **PARTITION BY** decides what "duplicate" means. Here: same user and same event type.
2. **ORDER BY** decides which copy gets number 1. `event_time DESC` keeps the latest.

Then `WHERE rn = 1` keeps exactly one row per group. DISTINCT would not help, because the copies have different times, so they are not identical rows.

```sql run
WITH ranked AS (
  SELECT *,
         ROW_NUMBER() OVER (PARTITION BY user_id, event_type ORDER BY event_time DESC) AS rn
  FROM events
)
SELECT event_id, user_id, event_type, event_time
FROM ranked
WHERE rn = 1
ORDER BY user_id, event_type
LIMIT 20;
```

| Goal | ORDER BY | Keeps |
|---|---|---|
| Latest | `event_time DESC` | Most recent copy |
| Earliest | `event_time ASC` | First copy |

Adding DISTINCT to hide extra rows from a bad JOIN is a classic anti-pattern: the rows disappear but the wrong join is still there. Practise: [keep the latest copy](#/sql?ex=dedup-latest). To see where duplicates come from in a pipeline, [open the case of a file that doubled in size](#/sandbox?preset=cs-cloudflare) and read how many rows were written twice.

## 3.6 NULL: the value that means "unknown" (Core)

NULL is not zero, not an empty string, not false. It means unknown.

- Any comparison with NULL gives NULL, not true or false: `NULL = NULL`, `NULL <> NULL` and `NULL > 5` are all NULL. Use `IS NULL` and `IS NOT NULL`.
- `COALESCE` returns the first non-NULL value: `COALESCE(city, 'Unknown')`.

| Function | With NULLs | So you get |
|---|---|---|
| `COUNT(*)` | Counts them | Total rows |
| `COUNT(column)` | Skips them | Rows that have a value |
| `SUM(column)` | Ignores them | Sum of known values |
| `AVG(column)` | Ignores them, in the divisor too | Average of known values only |

**The AVG trap.** Values 100, 200 and eight NULLs give an AVG of 150, not 30. If NULL should count as zero, write `AVG(COALESCE(total_amount, 0))`. Some orders in the practice data have no amount:

```sql run
SELECT COUNT(*) AS all_orders,
       COUNT(total_amount) AS orders_with_amount,
       ROUND(AVG(total_amount), 2) AS avg_of_known,
       ROUND(AVG(COALESCE(total_amount, 0)), 2) AS avg_null_as_zero
FROM orders;
```

**The JOIN trap.** NULL keys never match, even NULL to NULL. If rows go missing after a join and the join type does not explain it, check the join column for NULLs first. Practise: [the AVG NULL trap](#/sql?ex=avg-null-trap).

## 3.7 Fast queries and worked examples (Advanced)

A query that takes 2 seconds on 10,000 rows can take 20 minutes on 100 million.

```flow
title: Filter early, then join
Slow | 100M orders -> Join to customers: huge middle result -> Filter to last 7 days
Fast | 100M orders -> Filter to last 7 days: 2M rows -> Join to customers
```

- **Filter early.** Optimizers often push filters down for you, but writing it this way makes your intent clear and works everywhere.
- **Index** the columns used in WHERE and JOIN. An index (usually a B-tree) lets the database jump to matching rows, like a book's index. It speeds up reads and slows down every write, so be careful on busy OLTP tables.
- **Read the plan** with EXPLAIN. In Postgres, a Seq Scan reads every row, and an Index Scan jumps straight to matches.
- **Never `SELECT *` in production,** and use LIMIT while exploring. In a column store, every extra column is extra data read.

| EXPLAIN shows | Fix |
|---|---|
| Seq Scan on a big table | Index the WHERE or JOIN column |
| Full read when one partition is needed | Add a partition filter |
| Same expensive subquery repeated | Use a CTE, or a materialized view for daily queries |

In a warehouse that charges by data scanned, a slow query is also an expensive one. [Open the million-dollar query case](#/sandbox?preset=cs-shopify-query): Shopify projected about $949,000 a month for a query that scanned about 75 GB on every call, and clustering the table on the two filter columns cut the bytes scanned about 150 times. It was caught before launch, not paid.

### Worked examples

**A. 7-day retention.** Of the users who first logged in on a given day, what share came back within the next 7 days? Build it in three named steps.

```flow
title: Retention as a chain of CTEs
first_login: each user's first day -> retention_check: back within 7 days? 1 or 0 -> Final SELECT: rate per first day
```

```sql run
WITH logins AS (                   -- make sure the date is a DATE
  SELECT user_id, CAST(login_date AS DATE) AS login_date
  FROM user_logins
),
first_login AS (                   -- step 1: each user's cohort day
  SELECT user_id, MIN(login_date) AS cohort_date
  FROM logins
  GROUP BY user_id
),
retention_check AS (               -- step 2: did they return within 7 days?
  SELECT f.user_id, f.cohort_date,
         CASE WHEN EXISTS (
           SELECT 1 FROM logins ul
           WHERE ul.user_id = f.user_id
             AND ul.login_date > f.cohort_date
             AND ul.login_date <= f.cohort_date + INTERVAL 7 DAY
         ) THEN 1 ELSE 0 END AS retained
  FROM first_login f
)
SELECT cohort_date,                -- step 3: rate per cohort
       COUNT(*) AS cohort_size,
       SUM(retained) AS retained_users,
       ROUND(100.0 * SUM(retained) / COUNT(*), 1) AS retention_rate_pct
FROM retention_check
GROUP BY cohort_date
ORDER BY cohort_date
LIMIT 20;
```

`MIN(login_date)` is deduplication by aggregation: one row per user. EXISTS answers a yes/no question per user, and CASE turns the answer into 1 or 0 so it can be added up. Do not stop at the number; say what it means for the product. Practise: [7-day retention](#/sql?ex=retention-7d).

**B. Revenue report with windows.** Daily revenue per product, its 7-day moving average and its monthly rank are four CTEs: daily totals, moving average, monthly totals, then DENSE_RANK per month.

**Explaining a query out loud.** Restate the goal, name the CTE steps, write them one at a time, say how NULLs, duplicates and ties are handled, then say what you would check in EXPLAIN. The results end up on a dashboard, [the last box of the nightly design](#/sandbox?preset=nightly&select=dash).

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| `SELECT *` in analytical queries | Reads every column; 50 columns when you need 4 is 12.5 times more data | Name only the columns you need |
| `SELECT customer_id, SUM(total_amount) FROM orders` with no GROUP BY | Fails, or in some databases silently returns an arbitrary customer_id | Add `GROUP BY customer_id` |
| `WHERE revenue > 100000` on a grouped total | WHERE runs before grouping, and the alias does not exist yet | `HAVING SUM(total_amount) > 100000` |
| DISTINCT to hide extra rows | The join condition is wrong and stays wrong | Fix the join condition |
| Ignoring NULLs in join keys | NULL never equals NULL; rows vanish silently | Check join columns for NULLs and handle them explicitly |

## Revise in 60 seconds

- Run order: FROM/JOIN, WHERE, GROUP BY, HAVING, SELECT, ORDER BY, LIMIT.
- Joins: INNER keeps matches only; LEFT keeps all left rows with NULLs; FULL OUTER reconciles two systems; avoid RIGHT.
- WHERE filters rows before grouping; HAVING filters groups after.
- Windows keep every row. ROW_NUMBER (no ties, dedup), RANK (gaps), DENSE_RANK (no gaps, top N). LAG and LEAD look back and forward.
- Frames: UNBOUNDED PRECEDING for a running total, 6 PRECEDING for a 7-day average.
- Dedup: ROW_NUMBER OVER (PARTITION BY what defines a duplicate ORDER BY which to keep), then `rn = 1`.
- NULL: comparisons give NULL; use IS NULL and COALESCE; AVG ignores NULLs; NULL keys never join.
- Speed: filter early, index WHERE and JOIN columns, read EXPLAIN, never `SELECT *`.

## Practice

<details><summary>Why does SELECT total_amount * 2 AS doubled FROM orders WHERE doubled > 500 fail?</summary>

WHERE runs before SELECT, so the alias `doubled` does not exist yet. Repeat the expression (`WHERE total_amount * 2 > 500`) or wrap the query in a CTE and filter outside.

</details>

<details><summary>How do you list every customer with their number of orders, including customers with zero orders?</summary>

LEFT JOIN from `customers` to `orders`, group by the customer, and use `COUNT(o.order_id)`. `COUNT(*)` would give 1 for a customer with no orders, because the LEFT JOIN still produces one row for them.

</details>

<details><summary>How do you keep only the latest status row per order from order_status_log(order_id, status, updated_at)?</summary>

Number the rows with `ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY updated_at DESC) AS rn` inside a CTE, then select from it `WHERE rn = 1`.

</details>

<details><summary>Ten orders: two have amounts 100 and 200, eight are NULL. What do AVG(amount) and AVG(COALESCE(amount, 0)) return?</summary>

150 and 30. AVG ignores NULLs in both the sum and the count; COALESCE turns them into zeros first.

</details>

<details><summary>Top 3 menu categories by revenue each month, where ties share a place. Which ranking function?</summary>

`DENSE_RANK() OVER (PARTITION BY month ORDER BY revenue DESC)`, then keep rank 3 or lower. Ties share a rank and the next rank is not skipped.

</details>

## Next

We can now answer questions about order 9137 by hand. But nobody should run these queries manually every morning. The data has to be pulled out of Postgres, landed, transformed and loaded automatically, every day, without losing or doubling anything. Chapter 4 builds that machine: the data pipeline.
