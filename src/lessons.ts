const files = import.meta.glob("../content/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export interface Lesson {
  slug: string;
  chapter: number;
  title: string;
  question: string;
  oneLine: string;
  minutes: number;
  body: string;
}

/** Reading time at 220 words a minute, counted on the prose only (fenced code blocks are left out). */
export const readMinutes = (body: string) => Math.max(1, Math.ceil(body.replace(/^```[\s\S]*?^```/gm, "").split(/\s+/).filter(Boolean).length / 220));

/** Front matter is a flat `key: value` block between two `---` lines; values may contain colons. */
export function parseLesson(path: string, raw: string): Lesson {
  const text = raw.replace(/\r\n/g, "\n");
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  const meta: Record<string, string> = {};
  for (const line of m?.[1].split("\n") ?? []) {
    const at = line.indexOf(":");
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  const body = m ? text.slice(m[0].length) : text;
  return {
    slug: path.split("/").pop()!.replace(/\.md$/, ""),
    chapter: Number(meta.chapter),
    title: meta.title ?? "",
    question: meta.question ?? "",
    oneLine: meta.oneLine ?? "",
    minutes: readMinutes(body), // computed, so the typed `minutes:` in the front matter is no longer read
    body,
  };
}

/** Every lesson, in file-name order (the file name starts with the chapter number). */
export const LESSONS: Lesson[] = Object.keys(files)
  .sort()
  .map((p) => parseLesson(p, files[p]));

export const lessonBySlug = (slug?: string) => LESSONS.find((l) => l.slug === slug);

export interface Flow {
  title?: string;
  lanes: { label?: string; boxes: { title: string; note?: string }[] }[];
}

/** Parses a ```flow block: `title: ...`, then one lane per line, `Label | Box: note -> Box -> Box`. */
export function parseFlow(src: string): Flow {
  const flow: Flow = { lanes: [] };
  for (const line of src.split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (/^title:/i.test(line) && !line.includes("->")) {
      flow.title = line.slice(6).trim();
      continue;
    }
    const bar = line.indexOf(" | ");
    const label = bar > 0 && !line.slice(0, bar).includes("->") ? line.slice(0, bar).trim() : undefined;
    const boxes = (label ? line.slice(bar + 3) : line).split("->").map((b) => {
      const at = b.indexOf(":");
      return at > 0 ? { title: b.slice(0, at).trim(), note: b.slice(at + 1).trim() } : { title: b.trim() };
    });
    flow.lanes.push({ label, boxes });
  }
  return flow;
}

/** The interactive blocks a lesson uses, pulled out so tests can check every id and run every query. */
export function lessonBlocks(body: string) {
  const fenced = [...body.matchAll(/^```([^\n]*)\n([\s\S]*?)^```/gm)].map((m) => ({ info: m[1].trim(), code: m[2] }));
  return {
    sims: fenced.filter((f) => f.info === "sim").map((f) => f.code.trim()),
    flows: fenced.filter((f) => f.info === "flow").map((f) => f.code),
    runnableSql: fenced.filter((f) => f.info === "sql run").map((f) => f.code),
    sandboxLinks: [...body.matchAll(/\]\(#\/sandbox\??([^)]*)\)/g)].map((m) => new URLSearchParams(m[1])),
    sqlLinks: [...body.matchAll(/\]\(#\/sql\??([^)]*)\)/g)].map((m) => new URLSearchParams(m[1]).get("ex")),
    otherRoutes: [...body.matchAll(/\]\(#\/([a-z]+)[^)]*\)/g)].map((m) => m[1]),
  };
}
