---
chapter: 10
title: Data quality and testing
question: The scheduler shows green, so how do we know the numbers are right, on time, and safe to show the CEO?
oneLine: Data quality means checking automatically, after every run, that the data is complete, correct, consistent, on time and free of duplicates, and stopping the pipeline loudly when it is not.
minutes: 14
---

Chapter 9 built QuickBite's whole platform. Data comes in, the warehouse stores it, dbt shapes it, Airflow runs it at 3 AM, and a dashboard shows it. Order 9137 arrives in the revenue table and Airflow turns green. Green means the code did not crash. This chapter answers a different question: is the number on the dashboard right?

## In everyday life

A restaurant kitchen tastes every dish before it leaves the pass. The kitchen did not burn down, but is the dish right? A dish that never arrives makes the customer wait. A dish made with salt instead of sugar makes them ill. Quality checks are the tasting spoon.

## 10.1 Why wrong data is worse than no data (Foundation)

```flow
title: A loud failure wastes a morning, a silent one misleads for weeks
Loud | Job crashes -> Dashboard says not updated -> People wait -> Engineer fixes it
Silent | Job succeeds -> A retry loaded every row twice -> Revenue shows double -> Budgets set on it
```

A pipeline that delivers wrong data on time is worse than one that delivers nothing. The job of data quality is to turn silent failures into loud ones.

Real organisations have paid for silent failures:

- **Public Health England, 2020.** 15,841 positive COVID-19 cases were left out of England's daily figures. The official statement says some files "exceeded the maximum file size" in an automated transfer; it does not name a file format ([PHE statement](https://www.gov.uk/government/news/phe-statement-on-delayed-reporting-of-covid-19-cases)). [Open the model](#/sandbox?preset=cs-phe): did any job fail?
- **Cloudflare, 18 November 2025.** A metadata query began returning duplicate rows, the feature file built from it doubled in size and passed a hard limit, and the proxy loading it failed ([Cloudflare's write-up](https://blog.cloudflare.com/18-november-2025-outage/)). [Open the model](#/sandbox?preset=cs-cloudflare) and count the rows written twice.
- **Unity, 2022.** Unity estimated an impact of approximately $110 million from two issues together: a platform fault, and training data that lost value partly because of bad data ingested from a large customer. The source does not split the figure ([prepared remarks](https://s205.q4cdn.com/200788659/files/doc_events/2022/05/Q1-2022-Prepared-Remarks.pdf)).

When quality is poor, people go back to their own spreadsheets. Trust is the product.

## 10.2 The five dimensions of quality (Foundation)

"Is the data good?" is too vague to check. Break it into five questions.

| Dimension | Question | Check | If QuickBite skips it |
|---|---|---|---|
| Completeness | Is everything here? | Source row count against destination | Source 5,200,000 orders, warehouse 5,000,000 |
| Accuracy | Does it match reality? | An aggregate against the source total | Revenue 12.4 crore at source, 24.8 crore here |
| Consistency | Do tables agree? | Compare a field across tables | The fact says Priya is in Delhi, the dimension says Pune |
| Timeliness | Did it arrive when promised? | `MAX(order_date)` against the deadline | Yesterday's numbers read as today's |
| Uniqueness | Any duplicates? | `COUNT(*)` against `COUNT(DISTINCT key)` | Order 9137 counted twice |

Run the uniqueness check on the practice `events` table, where some events were sent twice on purpose:

```sql run
SELECT COUNT(*)                 AS total_rows,
       COUNT(DISTINCT event_id) AS distinct_ids,
       (SELECT COUNT(*) FROM (SELECT DISTINCT user_id, event_type, event_time FROM events)) AS distinct_events
FROM events;
```

Every `event_id` is distinct, so a `unique` test on the id passes. But each resend was given a new id, and the count of real events is lower. A uniqueness check is only as good as the key you choose. The fix is the `ROW_NUMBER` dedup from chapter 3: [practise it here](#/sql?ex=dedup-latest).

Completeness of one column works the same way. `COUNT(column)` skips NULLs, so its gap from `COUNT(*)` is the number of missing values:

```sql run
SELECT COUNT(*)                       AS total_rows,
       COUNT(*) - COUNT(total_amount) AS null_amounts,
       ROUND(100.0 * (COUNT(*) - COUNT(total_amount)) / COUNT(*), 2) AS null_pct
FROM orders;
```

A NULL rate that jumps overnight is an alarm even when no single row looks wrong. NULLs also bend averages quietly, as [this exercise shows](#/sql?ex=avg-null-trap).

## 10.3 Validation checks and dbt tests (Core)

Validation means the rules run automatically after every run, and a failure stops the pipeline before bad data reaches a dashboard.

**Row count validation.** Count in the source, count in the destination, compare. Slightly fewer rows: find the missing ones. Twice as many: everything loaded twice.

**Schema validation.** Check the expected columns and types are still there. This catches schema drift: the source renames `user_id` to `customer_id`, extraction still "succeeds", and `user_id` is NULL in every row for days.

**dbt tests.** Attach tests to columns in a YAML file:

```yaml
models:
  - name: fct_orders
    columns:
      - name: order_id
        tests: [unique, not_null]
      - name: customer_key
        tests:
          - not_null
          - relationships: { to: ref('dim_customer'), field: customer_key }
      - name: order_status
        tests:
          - accepted_values: { values: ['placed', 'preparing', 'delivered', 'cancelled'] }
```

| Test | What it catches |
|---|---|
| `unique` | Retry duplicates, join fan-out |
| `not_null` | Broken joins, extraction gaps |
| `relationships` | Facts whose key is missing from the dimension |
| `accepted_values` | A new status the source added without warning |
| Custom SQL (zero rows means pass) | Business rules, such as no negative amounts |

`not_null` on a join key is the most valuable test you can write. `NULL = NULL` is not true in SQL, so a NULL key silently drops the row from every join and revenue undercounts.

A `relationships` test is just a query for orphans. No rows returned means it passes:

```sql run
SELECT o.order_id, o.customer_id
FROM orders o
LEFT JOIN customers c ON c.customer_id = o.customer_id
WHERE c.customer_id IS NULL
LIMIT 20;
```

## 10.4 Freshness and the SLA (Core)

The most common complaint from analysts is not "the data is wrong" but "the data is not there yet". An SLA (service level agreement) is your promise about when: "the daily revenue table is ready by 7 AM".

```flow
title: One night, and the check that runs at the deadline
Source lands: by 2 AM -> DAG runs: 3 AM to 6.30 AM -> SLA check: 7 AM -> Finance forecast: 8 AM -> Dashboards open: 9 AM
```

The 7 AM check is separate from the pipeline. It asks two things: is `MAX(order_date)` yesterday, and does that day have enough rows? If it fails, the on-call engineer is alerted at 7:00 with the exact reason, two hours before anyone sees an old number.

## 10.5 No single check is enough (Core)

A pipeline can deliver exactly the right number of rows with every value wrong. Each check is blind to something, so you stack them.

| Check | Lost rows | Duplicates | Renamed column | Late data | Wrong values |
|---|---|---|---|---|---|
| Row count | Yes | Yes | No | No | No |
| Schema check | No | No | Yes | No | No |
| Freshness | No | No | No | Yes | No |
| `unique`, `not_null` | No | Yes | Yes, as NULLs | No | No |
| Business rules | No | No | No | No | Only errors you foresaw |
| Distribution monitoring | No | No | No | No | Yes |

Distribution monitoring watches a column's statistics over time. Average order value has been 450 to 550 rupees for 90 days; today it is 4.80. Row count normal, schema unchanged, no NULLs. It is a rupees-to-paise bug, and only this check sees it.

## 10.6 Observability and data contracts (Advanced)

At 10 tables you can check by hand. At 1,000 you need **data observability**: watching every table's health without writing each check.

It tracks five things per table: freshness (`MAX(timestamp)`), volume (daily row counts), schema (column names and types), distribution (averages, NULL rates, ranges) and lineage (what feeds a table and what it feeds).

The strongest technique is anomaly detection: learn what normal looks like and alert when today differs. A table normally loads 5.0 to 5.5 million rows on weekdays. One Tuesday it loads 1.2 million. A fixed rule of "alert below 1 million" stays silent; a check against history fires at once. Tools: Great Expectations, elementary and Soda (open source), Monte Carlo (managed).

Many incidents begin outside your pipeline, when the team producing the data changes something without telling its consumers. A **data contract** is a written, versioned agreement on column names and types, required columns, valid values, delivery time, notice before breaking changes, and an owner. For streams a schema registry enforces it by refusing events that do not match. For batch an ingestion check rejects the file and stops.

## 10.7 QuickBite's quality gates (Advanced)

```flow
title: Nothing passes a gate unless its checks pass
Extract to lake -> Gate: row count, schema -> dbt run -> Gate: dbt test -> Gate: freshness, volume -> Publish
```

1. **Ingestion gate.** Rows in Postgres against rows in the lake files (halt above a 0.1% difference), plus a schema check.
2. **Transform gate.** `dbt run`, then `dbt test`.
3. **Freshness and volume gate.** The newest date must be yesterday, and the row count at least 70% of the 7-day average.
4. **On failure.** The DAG stops, nothing is published, and the alert carries the check, table, date and actual numbers. The dashboard keeps yesterday's correct data.

The volume gate as a query, comparing each day with the seven before it:

```sql run
WITH daily AS (
  SELECT order_date, COUNT(*) AS order_count
  FROM orders GROUP BY order_date
), scored AS (
  SELECT *, AVG(order_count) OVER (ORDER BY order_date ROWS BETWEEN 7 PRECEDING AND 1 PRECEDING) AS avg_7d
  FROM daily
)
SELECT order_date, order_count, ROUND(avg_7d, 1) AS avg_7d,
       CASE WHEN order_count < 0.7 * avg_7d THEN 'FAIL' ELSE 'PASS' END AS volume_check
FROM scored
ORDER BY order_date DESC
LIMIT 14;
```

[Take the morning revenue challenge](#/sandbox?preset=ch-morning): the report must survive a retry, a partial load and a renamed column, so add a Quality gate before the warehouse.

Stale but correct beats fresh but wrong. Every incident ends with one question: what check would have caught this? That check gets added.

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| "The pipeline succeeded" as the only check | Success means the code did not crash | "Ran, counts match, schema valid, tests pass, fresh, volume normal" |
| "Row counts match, so the data is correct" | A unit bug keeps the count and ruins every value | "Row counts plus distribution monitoring plus business rules" |
| Checks fail but the pipeline continues | Bad data still ships | "Failures halt the pipeline and alert with details" |
| No `not_null` on join keys | NULL keys silently drop rows | "`not_null` on every foreign key" |
| Hard-coded thresholds | Miss partial loads, misfire on holidays | "Compare with a rolling average" |

## Revise in 60 seconds

- Wrong on time is worse than nothing; quality work makes silent failures loud.
- Five dimensions: completeness, accuracy, consistency, timeliness, uniqueness.
- dbt tests: `unique`, `not_null`, `accepted_values`, `relationships`, custom SQL where zero rows means pass.
- `not_null` on join keys is the most valuable test.
- An SLA is a promise about when; check it at the deadline.
- Observability: freshness, volume, schema, distribution, lineage. History beats fixed thresholds.
- A data contract is a producer-consumer agreement, enforced by a schema registry or ingestion check.
- Gates halt the pipeline; the dashboard keeps yesterday's correct data.

## Practice

<details><summary>Airflow is green, but the CEO says revenue looks doubled. Which dimension failed, and which test would have caught it?</summary>

Uniqueness, and accuracy as a result. A `unique` test on `order_id`, or `COUNT(*)` against `COUNT(DISTINCT order_id)`, would have failed and stopped the pipeline.

</details>

<details><summary>Row counts match the source exactly, yet average order value dropped from 500 to 5. What kind of check catches this?</summary>

Distribution monitoring: tracking column statistics such as the average over time. Row count, schema and `not_null` checks all pass.

</details>

<details><summary>Why is not_null on a foreign key such a valuable test?</summary>

A NULL join key matches nothing, because `NULL = NULL` is not true. The row silently disappears from every join, and totals undercount without any error.

</details>

<details><summary>Why compare today's row count with a 7-day average instead of a fixed number?</summary>

Volumes change with weekdays, holidays and growth. A fixed number either misses real partial loads (1.2M is above a 1M rule) or fires false alarms. A relative check adapts.

</details>

## Next

Order 9137 now sits in a table that is fast, modeled and checked. But where does all of this physically run? Every tool so far lives on someone's cloud, and the names and the bill differ between Google Cloud, AWS and Azure. Chapter 11 maps the platform onto the cloud.
