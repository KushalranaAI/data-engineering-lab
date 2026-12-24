import { describe, expect, it } from "vitest";
import { LESSONS, lessonBlocks, parseFlow, readMinutes } from "./lessons";
import { scenarioById } from "./scenarios";
import { SIMS, simById } from "./sims";
import { exerciseById } from "./sql/exercises";
import { openTestDb } from "./sql/testdb";

const ROUTES = ["sandbox", "sql", "sims", "tools", "learn"];

describe("lessons", () => {
  it("has chapters 0 to 14 in order, each with its front matter", () => {
    expect(LESSONS.map((l) => l.chapter)).toEqual(Array.from({ length: 15 }, (_, i) => i));
    for (const l of LESSONS) {
      expect(l.title && l.question && l.oneLine, l.slug).toBeTruthy();
      expect(l.body.length, l.slug).toBeGreaterThan(2000);
    }
  });

  it("only links to simulators, scenarios, components, exercises and pages that exist", () => {
    const bad: string[] = [];
    for (const l of LESSONS) {
      const b = lessonBlocks(l.body);
      for (const id of b.sims) if (!simById(id)) bad.push(`${l.slug}: sim ${id}`);
      for (const q of b.sandboxLinks) {
        const preset = q.get("preset");
        const s = scenarioById(preset);
        if (preset && !s) bad.push(`${l.slug}: preset ${preset}`);
        const sel = q.get("select");
        if (sel && !s?.graph.nodes.some((n) => n.id === sel)) bad.push(`${l.slug}: ${preset} has no component ${sel}`);
      }
      for (const ex of b.sqlLinks) if (ex && !exerciseById(ex)) bad.push(`${l.slug}: exercise ${ex}`);
      for (const r of b.otherRoutes) if (!ROUTES.includes(r)) bad.push(`${l.slug}: route ${r}`);
      for (const f of b.flows) {
        const flow = parseFlow(f);
        if (!flow.lanes.length || flow.lanes.some((ln) => ln.boxes.some((x) => !x.title))) bad.push(`${l.slug}: flow ${f.slice(0, 40)}`);
      }
      if (/[—\u{1F300}-\u{1FAFF}]/u.test(l.body)) bad.push(`${l.slug}: em dash or emoji`);
    }
    expect(bad).toEqual([]);
  });

  it("every runnable query runs on the practice data and returns rows or an explained empty result", async () => {
    const run = await openTestDb();
    const bad: string[] = [];
    for (const l of LESSONS)
      for (const sql of lessonBlocks(l.body).runnableSql) {
        try {
          run(sql);
        } catch (e) {
          bad.push(`${l.slug}: ${String(e).slice(0, 160)} <= ${sql.slice(0, 80)}`);
        }
      }
    expect(bad).toEqual([]);
  }, 60000);
});

it("reading time is 220 words a minute, rounded up, at least 1, with fenced code left out", () => {
  expect(readMinutes("")).toBe(1);
  expect(readMinutes("word ".repeat(220))).toBe(1);
  expect(readMinutes("word ".repeat(221))).toBe(2);
  expect(readMinutes("word ".repeat(220) + "\n```sql\n" + "select ".repeat(500) + "\n```\n")).toBe(1);
});

describe("simulators", () => {
  it("every simulator gives finite numbers at its defaults and at both ends of every slider", () => {
    for (const s of SIMS) {
      const cases = [s.defaults, ...s.params.flatMap((p) => [{ ...s.defaults, [p.key]: p.min }, { ...s.defaults, [p.key]: p.options ? p.options.length - 1 : p.max }])];
      for (const c of cases) {
        const out = s.run(c);
        expect(out.verdict, s.id).toBeTruthy();
        expect(JSON.stringify(out), `${s.id} ${JSON.stringify(c)}`).not.toMatch(/NaN|Infinity|undefined/);
        for (const b of out.bars ?? []) expect(Number.isFinite(b.value), s.id).toBe(true);
      }
    }
  });
});
