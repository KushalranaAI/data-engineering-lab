export interface Exercise {
  id: string;
  title: string;
  /** the idea it practises */
  topic: string;
  level: "Foundation" | "Core" | "Advanced";
  /** what to return: say the columns in order, because the checker compares values by position */
  task: string;
  hint: string;
  solution: string;
  /** row order is part of the answer */
  ordered?: boolean;
  /** what to say about it in an interview */
  why: string;
}

export const EXERCISES: Exercise[] = [
  {
    id: "left-join-zero",
    title: "Every customer, even with no orders",
    topic: "LEFT JOIN and COUNT",
    level: "Foundation",
    task: "Return every customer and how many orders they have placed, including customers with none. Columns: customer_id, order_count.",
    hint: "Start from customers and LEFT JOIN orders. Count a column from orders, not COUNT(*): a customer with no orders still has one row after the join.",
    solution: `SELECT c.customer_id, COUNT(o.order_id) AS order_count
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
GROUP BY c.customer_id;`,
    why: "LEFT JOIN because we want every customer. COUNT(o.order_id) skips the NULLs the join fills in, so a customer with no orders gets 0, not 1.",
  },
  {
    id: "having-filter",
    title: "Only the frequent customers",
    topic: "WHERE vs HAVING",
    level: "Foundation",
    task: "Return customers with at least 30 delivered orders. Columns: customer_id, delivered_orders.",
    hint: "Two filters, two places: the status filter is about single rows (WHERE), the count is about groups (HAVING).",
    solution: `SELECT customer_id, COUNT(*) AS delivered_orders
FROM orders
WHERE status = 'delivered'
GROUP BY customer_id
HAVING COUNT(*) >= 30;`,
    why: "WHERE runs before grouping and filters rows; HAVING runs after and filters groups. An aggregate can only be filtered in HAVING.",
  },
  {
    id: "top-categories",
    title: "Top 3 categories by revenue",
    topic: "GROUP BY, ORDER BY, LIMIT",
    level: "Foundation",
    task: "Return the three menu categories with the highest revenue (quantity × unit_price), highest first. Columns: category, revenue.",
    hint: "Join order_items to products, group by category, sort by the total descending, keep three.",
    solution: `SELECT p.category, SUM(oi.quantity * oi.unit_price) AS revenue
FROM order_items oi
JOIN products p ON p.product_id = oi.product_id
GROUP BY p.category
ORDER BY revenue DESC
LIMIT 3;`,
    ordered: true,
    why: "The top-N pattern: aggregate, sort descending, limit. ORDER BY can use the alias because it runs after SELECT.",
  },
  {
    id: "rank-per-city",
    title: "Top 3 spenders in each city",
    topic: "DENSE_RANK with PARTITION BY",
    level: "Core",
    task: "For each city, return the three customers who spent the most (sum of total_amount). Ties share a place. Columns: city, customer_id, spend, place.",
    hint: "First total the spend per customer in a CTE. Then rank inside each city with DENSE_RANK() OVER (PARTITION BY city ORDER BY spend DESC), and filter on the rank in an outer query.",
    solution: `WITH spend AS (
  SELECT c.city, c.customer_id, SUM(o.total_amount) AS spend
  FROM customers c
  JOIN orders o ON o.customer_id = c.customer_id
  GROUP BY c.city, c.customer_id
),
ranked AS (
  SELECT *, DENSE_RANK() OVER (PARTITION BY city ORDER BY spend DESC) AS place
  FROM spend
)
SELECT city, customer_id, spend, place
FROM ranked
WHERE place <= 3;`,
    why: "A window function is computed in SELECT, so its result is filtered in an outer query. DENSE_RANK leaves no gaps, so a tie does not swallow a place in the top 3.",
  },
  {
    id: "running-total",
    title: "Running revenue through October",
    topic: "Window frame: running total",
    level: "Core",
    task: "For each day of October 2026, return the day's revenue (sum of total_amount) and the running total since 1 October, in date order. Columns: order_date, daily_revenue, running_total.",
    hint: "Group by day first. Then SUM(SUM(total_amount)) OVER (ORDER BY order_date): the inner SUM is the day, the outer one runs across days.",
    solution: `SELECT order_date,
  SUM(total_amount) AS daily_revenue,
  SUM(SUM(total_amount)) OVER (ORDER BY order_date ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total
FROM orders
WHERE order_date >= DATE '2026-10-01' AND order_date <= DATE '2026-10-31'
GROUP BY order_date
ORDER BY order_date;`,
    ordered: true,
    why: "SUM(SUM(x)) is not a typo: GROUP BY produces the daily total, and the window sums those totals from the first row to the current one.",
  },
  {
    id: "day-over-day",
    title: "Change from the day before",
    topic: "LAG",
    level: "Core",
    task: "For each day of October 2026, return the revenue and its change from the previous day (NULL for the first day), in date order. Columns: order_date, daily_revenue, change.",
    hint: "LAG(value, 1) OVER (ORDER BY order_date) copies the previous row's value onto this row.",
    solution: `SELECT order_date,
  SUM(total_amount) AS daily_revenue,
  SUM(total_amount) - LAG(SUM(total_amount), 1) OVER (ORDER BY order_date) AS change
FROM orders
WHERE order_date >= DATE '2026-10-01' AND order_date <= DATE '2026-10-31'
GROUP BY order_date
ORDER BY order_date;`,
    ordered: true,
    why: "LAG brings the previous row's value onto the current row, so 'today minus yesterday' needs no self-join.",
  },
  {
    id: "moving-average",
    title: "7-day moving average",
    topic: "Window frame: 6 PRECEDING",
    level: "Core",
    task: "For every day in the data, return the revenue and the average revenue of that day and the six days before it, in date order. Columns: order_date, daily_revenue, moving_avg_7d.",
    hint: "AVG(SUM(total_amount)) OVER (ORDER BY order_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW).",
    solution: `SELECT order_date,
  SUM(total_amount) AS daily_revenue,
  AVG(SUM(total_amount)) OVER (ORDER BY order_date ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS moving_avg_7d
FROM orders
GROUP BY order_date
ORDER BY order_date;`,
    ordered: true,
    why: "Six rows back plus the current row is seven days. The frame says which rows each calculation looks at; the first six days average fewer rows.",
  },
  {
    id: "dedup-latest",
    title: "Keep the latest event per user and type",
    topic: "ROW_NUMBER dedup",
    level: "Core",
    task: "The events table has repeats. Keep exactly one row per user and event type: the most recent one. Columns: user_id, event_type, event_time.",
    hint: "Number the copies inside each group with ROW_NUMBER() OVER (PARTITION BY user_id, event_type ORDER BY event_time DESC), then keep number 1.",
    solution: `WITH ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id, event_type ORDER BY event_time DESC, event_id DESC) AS rn
  FROM events
)
SELECT user_id, event_type, event_time
FROM ranked
WHERE rn = 1;`,
    why: "PARTITION BY says what counts as a duplicate, ORDER BY says which copy wins, rn = 1 keeps one. DISTINCT would not help, because the copies differ in other columns.",
  },
  {
    id: "avg-null-trap",
    title: "The AVG trap",
    topic: "NULL in aggregates",
    level: "Core",
    task: "Some orders have no total_amount. Return two numbers in one row: the average order value as AVG computes it, and the average if a missing amount counted as zero. Columns: avg_known, avg_with_zeros.",
    hint: "AVG ignores NULLs in both the sum and the count. COALESCE(total_amount, 0) turns them into zeros first.",
    solution: `SELECT AVG(total_amount) AS avg_known,
  AVG(COALESCE(total_amount, 0)) AS avg_with_zeros
FROM orders;`,
    why: "AVG skips NULLs, so it is the average of known values only. Which number is right depends on what NULL means for the business, and saying so is the point.",
  },
  {
    id: "never-ordered",
    title: "Customers who never ordered",
    topic: "Anti-join",
    level: "Core",
    task: "Return the customers who have never placed an order. Columns: customer_id, name.",
    hint: "LEFT JOIN orders and keep the rows where the order side is NULL, or use NOT EXISTS.",
    solution: `SELECT c.customer_id, c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;`,
    why: "A LEFT JOIN fills the right side with NULL where nothing matched; filtering on that NULL keeps exactly the unmatched rows. Use IS NULL, never = NULL.",
  },
  {
    id: "cte-big-days",
    title: "Unusually big days",
    topic: "Chained CTEs",
    level: "Advanced",
    task: "Return the days whose revenue was more than 30% above the average daily revenue, in date order. Columns: order_date, revenue.",
    hint: "Step 1: revenue per day. Step 2: the average of those. Step 3: compare each day with it. Name each step as a CTE.",
    solution: `WITH daily_revenue AS (
  SELECT order_date, SUM(total_amount) AS revenue
  FROM orders
  GROUP BY order_date
),
average AS (
  SELECT AVG(revenue) AS avg_revenue FROM daily_revenue
)
SELECT d.order_date, d.revenue
FROM daily_revenue d, average a
WHERE d.revenue > 1.3 * a.avg_revenue
ORDER BY d.order_date;`,
    ordered: true,
    why: "Each CTE is one named step that the next can use, so the query reads top to bottom like a small pipeline and each step can be run on its own.",
  },
  {
    id: "retention-7d",
    title: "7-day retention by cohort",
    topic: "Cohorts with EXISTS",
    level: "Advanced",
    task: "A user's cohort is the day of their first login. For each cohort day, return how many users started that day and how many of them logged in again within the next 7 days, in date order. Columns: cohort_date, cohort_size, retained_users.",
    hint: "Three steps: MIN(login_date) per user; then for each user, does another login exist after the cohort day and within 7 days (EXISTS inside a CASE gives 1 or 0); then count and sum per cohort day.",
    solution: `WITH first_login AS (
  SELECT user_id, MIN(login_date) AS cohort_date
  FROM user_logins
  GROUP BY user_id
),
retention_check AS (
  SELECT f.user_id, f.cohort_date,
    CASE WHEN EXISTS (
      SELECT 1 FROM user_logins ul
      WHERE ul.user_id = f.user_id
        AND ul.login_date > f.cohort_date
        AND ul.login_date <= f.cohort_date + INTERVAL '7 days'
    ) THEN 1 ELSE 0 END AS retained
  FROM first_login f
)
SELECT cohort_date, COUNT(*) AS cohort_size, SUM(retained) AS retained_users
FROM retention_check
GROUP BY cohort_date
ORDER BY cohort_date;`,
    ordered: true,
    why: "MIN(login_date) is deduplication by aggregation: one row per user. EXISTS answers a yes/no question per user, and the CASE turns it into a number that can be summed.",
  },
];

export const exerciseById = (id: string | null) => EXERCISES.find((e) => e.id === id);
