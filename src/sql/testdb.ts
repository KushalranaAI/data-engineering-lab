import { createRequire } from "node:module";
import path from "node:path";
import { QUERY_CONFIG, toResult, type QueryResult } from "./result";
import { SEED_SQL } from "./seed";

/** Test-only: the same DuckDB engine and seed data as the browser, running in Node, so tests can execute real SQL. */
export async function openTestDb(): Promise<(sql: string) => QueryResult> {
  const require = createRequire(import.meta.url);
  const duckdb = require("@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs");
  const dist = path.dirname(require.resolve("@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs"));
  const bundles = {
    mvp: { mainModule: path.join(dist, "duckdb-mvp.wasm"), mainWorker: path.join(dist, "duckdb-node-mvp.worker.cjs") },
    eh: { mainModule: path.join(dist, "duckdb-eh.wasm"), mainWorker: path.join(dist, "duckdb-node-eh.worker.cjs") },
  };
  const db = await duckdb.createDuckDB(bundles, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate(() => {});
  db.open({ query: QUERY_CONFIG });
  const conn = db.connect();
  conn.query(SEED_SQL);
  return (sql: string) => toResult(conn.query(sql));
}
