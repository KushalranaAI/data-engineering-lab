import { DataType, DateUnit, type Table } from "apache-arrow";

export type Cell = string | number | boolean | null;

export interface QueryResult {
  columns: string[];
  rows: Cell[][];
  /** rows the query returned, before the display cap */
  total: number;
}

export const MAX_ROWS = 500;
/** One connection config for the browser and the tests, so numbers come back as plain JS numbers. */
export const QUERY_CONFIG = { castBigIntToDouble: true, castDecimalToDouble: true, castTimestampToDate: true } as const;

const pad = (n: number) => String(n).padStart(2, "0");

/** Arrow table → plain rows a table component (and the answer checker) can use. */
export function toResult(table: Table): QueryResult {
  const fields = table.schema.fields;
  const convert = fields.map((f) => (v: unknown): Cell => {
    if (v === null || v === undefined) return null;
    if (DataType.isDate(f.type) || v instanceof Date) {
      const d = v instanceof Date ? v : new Date(Number(v));
      const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
      return DataType.isDate(f.type) && f.type.unit === DateUnit.DAY ? day : `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    }
    if (typeof v === "bigint") return Number(v);
    if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") return v;
    return String(v);
  });
  const rows: Cell[][] = [];
  const n = Math.min(table.numRows, MAX_ROWS);
  for (let i = 0; i < n; i++) {
    const row = table.get(i)!;
    rows.push(fields.map((f, c) => convert[c](row[f.name])));
  }
  return { columns: fields.map((f) => f.name), rows, total: table.numRows };
}

const norm = (v: Cell) => (v === null ? "∅" : typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v));

/**
 * Does the learner's result match the reference? Column names are ignored (aliases are a matter of taste); values,
 * column order and row count must match, and row order too when the exercise asks for a sort.
 */
export function sameResult(got: QueryResult, want: QueryResult, ordered: boolean): { ok: boolean; why?: string } {
  if (got.columns.length !== want.columns.length) return { ok: false, why: `Expected ${want.columns.length} column${want.columns.length === 1 ? "" : "s"} (${want.columns.join(", ")}), got ${got.columns.length}.` };
  if (got.total !== want.total) return { ok: false, why: `Expected ${want.total} row${want.total === 1 ? "" : "s"}, got ${got.total}.` };
  const key = (r: Cell[]) => r.map(norm).join("\u0001");
  const a = got.rows.map(key);
  const b = want.rows.map(key);
  if (!ordered) {
    a.sort();
    b.sort();
  }
  const at = a.findIndex((r, i) => r !== b[i]);
  if (at < 0) return { ok: true };
  return { ok: false, why: ordered && [...a].sort().join() === [...b].sort().join() ? "The rows are right but in the wrong order." : "The row count is right, but some values differ from the expected result." };
}
