import * as duckdb from "@duckdb/duckdb-wasm";
import wasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import workerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import { QUERY_CONFIG, toResult, type QueryResult } from "./result";
import { SEED_SQL } from "./seed";

let conn: Promise<duckdb.AsyncDuckDBConnection> | null = null;

/** One in-browser DuckDB for the whole app, started the first time a query runs (the engine is a ~36 MB download). */
function connect(): Promise<duckdb.AsyncDuckDBConnection> {
  conn ??= (async () => {
    const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(workerUrl));
    await db.instantiate(wasmUrl);
    await db.open({ query: QUERY_CONFIG });
    const c = await db.connect();
    await c.query(SEED_SQL);
    return c;
  })();
  conn.catch(() => (conn = null)); // let the next query retry after a failed start (offline, blocked worker)
  return conn;
}

export async function runSql(sql: string): Promise<QueryResult> {
  const c = await connect();
  return toResult(await c.query(sql));
}

/** Throw away everything the learner changed (DROP, UPDATE...) and rebuild the practice tables. */
export async function resetDb(): Promise<void> {
  const c = await connect();
  await c.query("DROP TABLE IF EXISTS customers; DROP TABLE IF EXISTS orders; DROP TABLE IF EXISTS order_items; DROP TABLE IF EXISTS products; DROP TABLE IF EXISTS user_logins; DROP TABLE IF EXISTS events;");
  await c.query(SEED_SQL);
}
