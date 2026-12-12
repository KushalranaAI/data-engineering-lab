import { beforeAll, describe, expect, it } from "vitest";
import { EXERCISES } from "./exercises";
import { sameResult, type QueryResult } from "./result";
import { TABLES } from "./seed";
import { openTestDb } from "./testdb";

let run: (sql: string) => QueryResult;
beforeAll(async () => {
  run = await openTestDb();
}, 60_000);

describe("practice data", () => {
  it("has every documented table and column", () => {
    for (const t of TABLES) expect(run(`SELECT * FROM ${t.name} LIMIT 1`).columns, t.name).toEqual(t.columns);
  });

  it("has the quirks the exercises rely on", () => {
    const one = (sql: string) => run(sql).rows[0][0] as number;
    expect(one("SELECT COUNT(*) FROM customers c WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.customer_id)")).toBeGreaterThan(5);
    expect(one("SELECT COUNT(*) FROM orders WHERE total_amount IS NULL")).toBeGreaterThan(50);
    expect(one("SELECT COUNT(*) - COUNT(DISTINCT (user_id, event_type, event_time)) FROM events")).toBeGreaterThan(100);
    expect(one("SELECT COUNT(*) FROM customers WHERE email IS NULL")).toBeGreaterThan(5);
    expect(run("SELECT c.name, c.city FROM orders o JOIN customers c USING (customer_id) WHERE o.order_id = 9137").rows[0]).toEqual(["Priya Sharma", "Pune"]);
    expect(run("SELECT MIN(order_date), MAX(order_date) FROM orders").rows[0]).toEqual(["2026-08-01", "2026-10-31"]);
  });
});

describe("exercises", () => {
  it("every solution runs and returns rows", () => {
    for (const e of EXERCISES) expect(run(e.solution).total, e.id).toBeGreaterThan(0);
  });

  it("a solution passes its own check, and a wrong answer does not", () => {
    for (const e of EXERCISES) expect(sameResult(run(e.solution), run(e.solution), !!e.ordered).ok, e.id).toBe(true);
    const ex = (id: string) => EXERCISES.find((e) => e.id === id)!;
    // COUNT(*) counts the NULL-filled row of a customer with no orders as 1
    const wrongCount = run("SELECT c.customer_id, COUNT(*) FROM customers c LEFT JOIN orders o ON o.customer_id = c.customer_id GROUP BY c.customer_id");
    expect(sameResult(wrongCount, run(ex("left-join-zero").solution), false).ok).toBe(false);
    // the right rows in the wrong order fail an ordered exercise, with a message that says so
    const reversed = run(ex("top-categories").solution.replace("DESC", "ASC").replace("LIMIT 3", "LIMIT 100"));
    expect(sameResult(reversed, run(ex("top-categories").solution), true).ok).toBe(false);
    // aliases are free: different column names still pass
    expect(sameResult(run("SELECT AVG(total_amount) a, AVG(COALESCE(total_amount, 0)) b FROM orders"), run(ex("avg-null-trap").solution), false).ok).toBe(true);
  });

  it("the interesting ones have interesting answers", () => {
    const ex = (id: string) => run(EXERCISES.find((e) => e.id === id)!.solution);
    expect(ex("having-filter").total).toBeGreaterThan(0);
    expect(ex("having-filter").total).toBeLessThan(200);
    expect(ex("cte-big-days").total).toBeLessThan(40);
    const [known, zeros] = ex("avg-null-trap").rows[0] as number[];
    expect(known).toBeGreaterThan(zeros);
  });
});
