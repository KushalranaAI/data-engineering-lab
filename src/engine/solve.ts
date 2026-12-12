import {
  CDC_CAP, CHECKPOINT_SEC, CLOUDS, EXECUTOR_GB_PER_MIN, EXTRACT_ROWS_PER_SEC, FORMAT_READ, FORMAT_SIZE, HISTORY_DAYS, HOT_KEY_SHARE,
  KINDS, PARTITION_CAP, QUERY_COLUMN_SHARE, REDIS_CAP, SPARK_STARTUP_MIN, SPOT_DISCOUNT, SUBTASK_CAP,
  fmtAge, fmtGb, fmtNum, fmtUsd, intervalSec,
} from "./catalog";
import type { Cloud, Graph, Incident, Issue, NodeResult, SimNode, SimResult, Workload } from "./types";

const HOURS_PER_MONTH = 730;
const DISK_GB_MONTH = 0.08; // broker disk, USD per GB-month (teaching number)
const REDIS_USD = 60;
const AIRFLOW_USD = 300; // a small managed orchestrator environment, always on
const QUALITY_USD = 20; // a few check queries per run
const TABLE_FORMAT_OVERHEAD = 1.05; // compaction and snapshot upkeep
const PARTIAL_SHARE = 0.1; // the partial-load incident delivers a tenth of the rows
const BEHIND_SEC = 3600; // shown when a stage cannot keep up: its delay grows without bound, an hour is the floor

export const DEFAULT_WORKLOAD: Workload = { rowsPerDay: 10_000_000, eventsPerSec: 800, peakX: 4, rowBytes: 500, deletesPct: 0, queriesPerDay: 200 };

/** Data on one wire. */
interface Bundle {
  /** rows per second, averaged over the day */
  rows: number;
  stream: boolean;
  lagSec: number;
  /** a retry upstream could have written these rows twice */
  dupRisk: boolean;
  /** rows deleted in the source are still in here */
  noDeletes: boolean;
  /** an always-on stream processor sits upstream */
  viaFlink: boolean;
  /** rows that started in the app database (deletes only apply to those) */
  dbRows: number;
  partitions?: number;
  /** interval of the scheduled step upstream: with an orchestrator, a job on the same schedule runs right after it */
  sched?: number;
  /** defects an incident put into the data: rows written twice, most rows missing, a column that is now empty */
  dupRows: number;
  partial: boolean;
  broken: boolean;
  /** a quality gate stopped today's run: what flows on is the last good data */
  halted: boolean;
}

const EMPTY: Bundle = { rows: 0, stream: false, lagSec: 0, dupRisk: false, noDeletes: false, viaFlink: false, dbRows: 0, dupRows: 0, partial: false, broken: false, halted: false };

function merge(ins: Bundle[]): Bundle {
  return ins.reduce<Bundle>(
    (a, b) => ({
      rows: a.rows + b.rows,
      stream: a.stream || b.stream,
      lagSec: Math.max(a.lagSec, b.lagSec),
      dupRisk: a.dupRisk || b.dupRisk,
      noDeletes: a.noDeletes || b.noDeletes,
      viaFlink: a.viaFlink || b.viaFlink,
      dbRows: a.dbRows + b.dbRows,
      partitions: b.partitions ?? a.partitions,
      sched: b.sched ?? a.sched,
      dupRows: a.dupRows + b.dupRows,
      partial: a.partial || b.partial,
      broken: a.broken || b.broken,
      halted: a.halted || b.halted,
    }),
    EMPTY,
  );
}

function topo(g: Graph): SimNode[] {
  const deg = new Map(g.nodes.map((n) => [n.id, 0]));
  for (const e of g.edges) deg.set(e.to, (deg.get(e.to) ?? 0) + 1);
  const queue = g.nodes.filter((n) => !deg.get(n.id));
  const out: SimNode[] = [];
  while (queue.length) {
    const n = queue.shift()!;
    out.push(n);
    for (const e of g.edges) {
      if (e.from !== n.id) continue;
      deg.set(e.to, deg.get(e.to)! - 1);
      if (deg.get(e.to) === 0) queue.push(g.nodes.find((m) => m.id === e.to)!);
    }
  }
  return out;
}

export interface SimOptions {
  cloud?: Cloud;
  incident?: Incident;
}

/**
 * A steady-state flow model: data moves along the wires as rows per second, and each component adds delay,
 * storage and cost, and reports what would go wrong. Instant and deterministic, so every number can be explained.
 */
export function simulate(g: Graph, w: Workload, opts: SimOptions = {}): SimResult {
  const cloud = CLOUDS[opts.cloud ?? "gcp"];
  const incident = opts.incident ?? "none";
  const peak = w.peakX * (incident === "peak" ? 4 : 1);
  const vmMonth = cloud.vmHour * HOURS_PER_MONTH;
  const hasOrch = g.nodes.some((n) => n.kind === "airflow");
  const nodes: Record<string, NodeResult> = {};
  const out: Record<string, Bundle> = {};
  const issues: Issue[] = [];
  let dupRowsPerDay = 0;
  let dupCaught = false;
  let missedDeletesPerDay = 0;
  let rowsPerDay = 0;
  const freshness: number[] = [];
  const byId = (id: string) => g.nodes.find((n) => n.id === id)!;
  const feeds = (id: string, kind: string) => g.edges.some((e) => e.from === id && byId(e.to).kind === kind);

  for (const n of topo(g)) {
    const c = n.config;
    const inEdges = g.edges.filter((e) => e.to === n.id && out[e.from]).map((e) => ({ src: byId(e.from), b: out[e.from] }));
    const inb = merge(inEdges.map((e) => e.b));
    const standalone = n.kind === "oltp" || n.kind === "events" || n.kind === "airflow";
    const add = (i: Omit<Issue, "nodeId">) => issues.push({ ...i, nodeId: n.id });
    let r: NodeResult = { load: inb.rows * (inb.stream ? peak : 1), util: 0, lagSec: inb.lagSec, usd: 0 };
    let o: Bundle = inb;

    if (!standalone && inEdges.length === 0) {
      add({ severity: "info", text: `${KINDS[n.kind].label} has no input yet. Wire something into it.` });
      nodes[n.id] = r;
      out[n.id] = EMPTY;
      continue;
    }

    switch (n.kind) {
      case "oltp": {
        const rows = w.rowsPerDay / 86400;
        o = { ...EMPTY, rows, stream: true, dbRows: rows, broken: incident === "schemaChange" };
        r = { load: rows * peak, util: 0, lagSec: 0, usd: 0, note: `${fmtNum(w.rowsPerDay * HISTORY_DAYS)} rows in the table` };
        break;
      }
      case "events": {
        o = { ...EMPTY, rows: w.eventsPerSec, stream: true, broken: incident === "schemaChange" };
        r = { load: w.eventsPerSec * peak, util: 0, lagSec: 0, usd: 0 };
        break;
      }
      case "airflow": {
        const jobs = g.nodes.filter((m) => m.kind === "extract" || m.kind === "spark" || m.kind === "quality").length;
        r = { load: 0, util: 0, lagSec: 0, usd: AIRFLOW_USD, note: `runs ${jobs} job${jobs === 1 ? "" : "s"} in order` };
        o = EMPTY;
        if (!jobs) add({ severity: "info", text: "The orchestrator has no scheduled jobs to run yet. It earns its cost once a second job depends on the first." });
        break;
      }
      case "cdc": {
        const util = r.load / CDC_CAP;
        const stalled = incident === "cdcStall";
        const lagSec = stalled || util > 1 ? BEHIND_SEC : 2;
        r = { ...r, util, lagSec, usd: vmMonth, note: stalled ? "stalled for an hour" : undefined };
        o = { ...inb, stream: true, lagSec, noDeletes: false };
        if (stalled)
          add({
            severity: "bad",
            text: `The connector is stalled: the source database is holding ${fmtGb((inb.rows * 3600 * w.rowBytes) / 1e9)} of log for it, and growing.`,
            why: "A replication slot keeps every log segment until its reader confirms it. A stalled reader makes the app database's disk fill up.",
            fix: "Alert on connector lag, and give the most important tables their own slot. If the disk is at risk, drop the slot and re-snapshot.",
            tradeoff: "Dropping the slot protects the app but leaves a gap that a fresh snapshot has to fill.",
          });
        if (util > 1)
          add({ severity: "bad", text: `CDC can't keep up: ${fmtNum(r.load)} changes/s at peak, one reader handles ${fmtNum(CDC_CAP)}.`, why: "One log reader is single-threaded per database.", fix: "Split the source into shards with one connector each.", tradeoff: "More connectors to run and monitor." });
        break;
      }
      case "extract": {
        const iv = intervalSec(c.every);
        const tableRows = w.rowsPerDay * HISTORY_DAYS;
        const newRows = inb.rows * iv;
        const full = c.mode === "full";
        const rowsRead = full ? tableRows : newRows;
        const runSec = rowsRead / EXTRACT_ROWS_PER_SEC;
        const util = runSec / iv;
        const lagSec = inb.lagSec + iv + runSec;
        const runs = (30 * 86400) / iv;
        const partial = incident === "partialLoad";
        r = { load: rowsRead / Math.max(1, runSec), util, lagSec, usd: (cloud.vmHour * runSec * runs) / 3600, note: partial ? `delivered ${Math.round(PARTIAL_SHARE * 100)}% of the rows, no error` : `reads ${fmtNum(rowsRead)} rows per run · ${fmtAge(runSec)}` };
        o = { ...inb, stream: false, lagSec, noDeletes: !full, sched: iv, partial: inb.partial || partial };
        if (util > 1)
          add({ severity: "bad", text: `Each run takes ${fmtAge(runSec)} but starts every ${fmtAge(iv)}: runs pile up.`, why: `It reads ${fmtNum(rowsRead)} rows from the app database every run.`, fix: full ? "Switch to incremental, so a run reads only what changed." : "Run less often, or move to CDC.", tradeoff: "Incremental cannot see deleted rows.", action: full ? { nodeId: n.id, patch: { mode: "incremental" }, label: "Switch to incremental" } : undefined });
        else if (full && tableRows > 1_000_000)
          add({ severity: "warn", text: `Full load reads ${fmtNum(tableRows)} rows every run to deliver ${fmtNum(newRows)} new ones.`, why: `That is ${fmtAge(runSec)} of heavy queries on the database that serves live customers, every run.`, fix: "Use incremental on an indexed updated_at column.", tradeoff: "Incremental never sees a deleted row, and misses an update if the app forgets to touch updated_at.", action: { nodeId: n.id, patch: { mode: "incremental" }, label: "Switch to incremental" } });
        if (!full && w.deletesPct > 0) {
          const missed = (w.rowsPerDay * w.deletesPct) / 100;
          missedDeletesPerDay += missed;
          add({ severity: "bad", text: `${fmtNum(missed)} rows a day are deleted in the app but stay in the analytics copy forever.`, why: "An incremental query asks for rows changed since last time. A deleted row is gone, so it has no timestamp to find.", fix: "Replace the extract with CDC, which reads deletes from the database log. A full load also works for small tables.", tradeoff: "CDC needs log access on the source and an event log to run." });
        }
        break;
      }
      case "kafka": {
        const parts = Math.max(1, c.partitions ?? 1);
        const cap = parts * PARTITION_CAP;
        let util = r.load / cap;
        const hot = incident === "hotKey" ? (HOT_KEY_SHARE * r.load) / PARTITION_CAP : 0;
        const lagSec = inb.lagSec + (Math.max(util, hot) > 1 ? BEHIND_SEC : 0.05);
        const days = c.retentionDays ?? 7;
        const storedGb = (inb.rows * 86400 * w.rowBytes * days) / 1e9;
        if (util > 1) {
          const need = Math.ceil((r.load / PARTITION_CAP) * 1.5);
          add({ severity: "bad", text: `The log takes ${fmtNum(cap)} events/s but the peak is ${fmtNum(r.load)}: producers are throttled.`, why: `Each partition accepts about ${fmtNum(PARTITION_CAP)} events/s, and there are ${parts}.`, fix: `Use at least ${need} partitions, sized for the peak, not the average.`, tradeoff: "Adding partitions later changes which partition a key lands on, so per-key order breaks for data in flight. Size them up front.", action: { nodeId: n.id, patch: { partitions: need }, label: `Use ${need} partitions` } });
        } else if (hot > 1)
          add({ severity: "bad", text: `One key carries ${Math.round(HOT_KEY_SHARE * 100)}% of events: its partition gets ${fmtNum(HOT_KEY_SHARE * r.load)} events/s and can take ${fmtNum(PARTITION_CAP)}.`, why: "All events with the same key go to the same partition, so adding partitions does not help a single hot key.", fix: "Choose a key with more distinct values (user or order id, not country), or split the hot key with a suffix.", tradeoff: "A finer key keeps order only within that smaller unit." });
        util = Math.max(util, hot);
        let broken = inb.broken;
        if (c.schemaRegistry) {
          if (broken) add({ severity: "info", text: "The schema registry rejected the renamed field at the producer. No consumer ever saw it." });
          broken = false;
        } else
          add({ severity: "warn", text: "Nothing checks the shape of events: a renamed field would break every consumer.", why: "Many teams write to and read from the same topic. Without a shared contract, the first sign of a change is a consumer reading empty values.", fix: "Use a schema registry with a compatibility rule. A producer then cannot publish an incompatible change; it adds a new field with a default instead.", tradeoff: "Producers must register schemas and plan changes, and the registry is one more service to keep running.", action: { nodeId: n.id, patch: { schemaRegistry: true }, label: "Add a schema registry" } });
        if (incident === "deleteRequest" && days > 30)
          add({ severity: "bad", text: `The person's events stay in the log for ${days} days: longer than the 30 days allowed to delete them.`, why: "A log is append-only: you cannot remove one person's events, you can only let them age out.", fix: "Keep retention at 30 days or less, and put long-term history in a lake table that can delete rows.", tradeoff: "Shorter retention means a shorter window to replay after a bug.", action: { nodeId: n.id, patch: { retentionDays: 30 }, label: "Keep 30 days" } });
        r = { ...r, util, lagSec, storedGb, usd: 3 * vmMonth + storedGb * 3 * DISK_GB_MONTH };
        o = { ...inb, stream: true, lagSec, partitions: parts, broken };
        break;
      }
      case "flink": {
        const par = Math.max(1, c.parallelism ?? 1);
        const eff = Math.min(par, inb.partitions ?? par);
        const cap = eff * SUBTASK_CAP;
        let util = r.load / cap;
        const hot = incident === "hotKey" ? (HOT_KEY_SHARE * r.load) / SUBTASK_CAP : 0;
        if (util > 1) {
          const need = Math.ceil((r.load / SUBTASK_CAP) * 1.3);
          const capped = need > (inb.partitions ?? need);
          add({ severity: "bad", text: `The stream processor falls behind by ${fmtNum(r.load - cap)} events/s at peak.`, why: `${eff} working subtasks handle ${fmtNum(cap)} events/s; the peak is ${fmtNum(r.load)}.`, fix: capped ? `It needs ${need} subtasks, but a subtask needs its own partition: add partitions to the log first.` : `Run ${need} subtasks.`, tradeoff: "Every subtask is a machine that runs all day at list price.", action: capped ? undefined : { nodeId: n.id, patch: { parallelism: need }, label: `Run ${need} subtasks` } });
        } else if (hot > 1) add({ severity: "bad", text: "The subtask that owns the hot key is overloaded while the others sit idle.", why: "Events with one key always go to one subtask, so more subtasks do not spread a hot key.", fix: "Change the key, or pre-aggregate the hot key in two steps (salt it, then combine).", tradeoff: "Two-step aggregation adds a little delay and code." });
        if (par > eff) add({ severity: "info", text: `${par - eff} of ${par} subtasks have no partition to read and sit idle.`, why: "One partition is read by one subtask. Extra subtasks add cost, not speed.", fix: "Match subtasks to partitions.", tradeoff: "Fewer subtasks means less headroom for a spike.", action: { nodeId: n.id, patch: { parallelism: eff }, label: `Use ${eff} subtasks` } });
        util = Math.max(util, hot);
        const lagSec = inb.lagSec + (util > 1 ? BEHIND_SEC : 1);
        let dupRows = inb.dupRows;
        if (!c.idempotentSink) {
          if (incident === "retry") {
            const dup = inb.rows * CHECKPOINT_SEC;
            dupRows += dup;
            add({ severity: "bad", defect: "dup", text: `The job restarted and replayed ${fmtNum(dup)} events: the sink now holds them twice.`, why: `After a crash the job resumes from its last checkpoint (${CHECKPOINT_SEC} s ago) and processes those events again. An append-only sink adds them again.`, fix: "Make the sink an upsert keyed by event id.", tradeoff: "The sink must support upserts and every event needs a stable id.", action: { nodeId: n.id, patch: { idempotentSink: true }, label: "Upsert by event id" } });
          } else add({ severity: "warn", text: "A restart would write some events twice (at-least-once with an append sink).", why: "Delivery is at-least-once: after a crash, events since the last checkpoint are processed again.", fix: "Make the write idempotent: upsert by event id. That gives effectively exactly-once without transactions.", tradeoff: "The sink must support upserts and every event needs a stable id.", action: { nodeId: n.id, patch: { idempotentSink: true }, label: "Upsert by event id" } });
        }
        if (inb.broken)
          add({ severity: "bad", text: "A producer renamed a field and the stream job now reads it as empty.", why: "The job was written against the old field name. Nothing rejected the change, so it flowed straight through.", fix: "Put a schema registry on the event log so incompatible changes are refused at the producer.", tradeoff: "Producers have to register and evolve schemas deliberately." });
        r = { ...r, util, lagSec, usd: par * vmMonth };
        o = { ...inb, stream: true, lagSec, viaFlink: true, dupRisk: inb.dupRisk || !c.idempotentSink, dupRows };
        break;
      }
      case "spark": {
        const iv = intervalSec(c.every);
        const ex = Math.max(1, c.executors ?? 1);
        let bytes = 0;
        for (const { src, b } of inEdges) {
          if (src.kind === "lake") {
            const fmt = src.config.format ?? "json";
            const dayBytes = b.rows * 86400 * w.rowBytes * FORMAT_SIZE[fmt];
            bytes += (src.config.partitioned ? (dayBytes * iv) / 86400 : dayBytes * (src.config.retentionDays ?? 365)) * FORMAT_READ[fmt];
            if (!src.config.partitioned)
              add({ severity: "bad", text: `Every run re-reads all ${src.config.retentionDays ?? 365} days in the lake to process one ${c.every === "hourly" ? "hour" : "day"}.`, why: "The lake keeps everything in one folder, so the job cannot tell which files hold the new data.", fix: "Partition the lake by date. The job then opens only the folders it needs (partition pruning).", tradeoff: "Partition by a column with few values, like date. Partitioning by user id makes millions of tiny files, which is worse than none.", action: { nodeId: src.id, patch: { partitioned: true }, label: "Partition the lake by date" } });
          } else bytes += b.rows * iv * w.rowBytes;
        }
        const gb = bytes / 1e9;
        const runMin = gb / (ex * EXECUTOR_GB_PER_MIN) + SPARK_STARTUP_MIN;
        const util = (runMin * 60) / iv;
        // an orchestrator starts this job as soon as the step before it finishes; separate timers each add a full wait
        const chained = hasOrch && inb.sched === iv;
        const lagSec = inb.lagSec + (chained ? 0 : iv) + runMin * 60;
        const runs = (30 * 86400) / iv;
        r = { load: inb.rows, util, lagSec, usd: (ex * (c.spot ? SPOT_DISCOUNT : 1) + 1) * cloud.vmHour * (runMin / 60) * runs, note: `reads ${fmtGb(gb)} · ${fmtAge(runMin * 60)} per run` };
        if (util > 1) {
          const need = Math.ceil(gb / EXECUTOR_GB_PER_MIN / Math.max(1, iv / 120 - SPARK_STARTUP_MIN));
          add({ severity: "bad", text: `A run takes ${fmtAge(runMin * 60)} but starts every ${fmtAge(iv)}: it never catches up.`, why: `It reads ${fmtGb(gb)} per run on ${ex} executors.`, fix: "Read less first (partition the lake, use Parquet). Only then add executors.", tradeoff: "More executors cost more per run; reading less is free.", action: need > ex ? { nodeId: n.id, patch: { executors: need }, label: `Use ${need} executors` } : undefined });
        }
        const append = (c.write ?? "append") === "append";
        let dupRows = inb.dupRows;
        if (append) {
          if (incident === "retry") {
            const dup = inb.rows * iv;
            dupRows += dup;
            add({ severity: "bad", defect: "dup", text: `The run was retried and appended ${fmtNum(dup)} rows a second time: totals for that period are doubled.`, why: "The orchestrator retries failed tasks automatically. A plain append adds the same rows again.", fix: "Overwrite the run's own date partition, so running twice gives the same table as running once.", tradeoff: "Overwrite replaces a whole partition; use MERGE on a key when single rows change later.", action: { nodeId: n.id, patch: { write: "overwrite" }, label: "Overwrite the partition" } });
          } else add({ severity: "warn", text: "A retried run would append the same rows twice.", why: "Pipelines fail and orchestrators retry automatically, usually at night. A blind append is not safe to run twice.", fix: "Write with partition overwrite (or MERGE on a key), so the job is idempotent.", tradeoff: "Overwrite replaces a whole partition; MERGE costs more per run.", action: { nodeId: n.id, patch: { write: "overwrite" }, label: "Overwrite the partition" } });
        } else if (!c.spot && r.usd > 5)
          add({ severity: "info", text: `This job could run on spot machines for about ${fmtUsd(r.usd * 0.6)} less a month.`, why: "The write is idempotent, so if a machine is taken back the tasks simply run again.", fix: "Run the executors on spot machines and keep the driver on a regular one.", tradeoff: "A reclaimed machine costs a few minutes of re-work.", action: { nodeId: n.id, patch: { spot: true }, label: "Use spot executors" } });
        o = { ...inb, stream: false, lagSec, dupRisk: inb.dupRisk || append, sched: iv, dupRows };
        break;
      }
      case "quality": {
        const iv = inb.sched ?? 86400;
        const caught = [
          inb.dupRows > 0 && c.checkUnique && "duplicate keys",
          inb.partial && c.checkVolume && "far fewer rows than usual",
          inb.broken && c.checkSchema && "an expected column is missing",
        ].filter(Boolean) as string[];
        const on = [c.checkUnique, c.checkVolume, c.checkSchema].filter(Boolean).length;
        const lagSec = inb.lagSec + 60 + (caught.length ? iv : 0);
        r = { load: inb.rows, util: 0, lagSec, usd: QUALITY_USD, note: caught.length ? "stopped today's run" : `${on} of 3 checks pass` };
        o = { ...inb, lagSec };
        if (caught.length) {
          if (inb.dupRows > 0 && c.checkUnique) dupCaught = true;
          o = { ...o, dupRows: c.checkUnique ? 0 : inb.dupRows, partial: c.checkVolume ? false : inb.partial, broken: c.checkSchema ? false : inb.broken, halted: true };
          add({ severity: "info", text: `The quality gate stopped today's run (${caught.join(", ")}). Readers keep the last good data and the team is alerted.` });
        }
        if (on < 3)
          add({ severity: "warn", text: `Only ${on} of 3 checks are on: ${[!c.checkUnique && "duplicates", !c.checkVolume && "a partial load", !c.checkSchema && "a missing column"].filter(Boolean).join(" and ")} would pass straight through.`, why: "Each check is blind to the other failures. Row counts can match while every key is doubled; the schema can be right while half the rows are missing.", fix: "Run all three: uniqueness on the key, volume against the recent average, and the expected columns.", tradeoff: "More checks mean more false alarms to tune, especially the volume check on holidays.", action: { nodeId: n.id, patch: { checkUnique: true, checkVolume: true, checkSchema: true }, label: "Turn on all checks" } });
        break;
      }
      case "lake": {
        const fmt = c.format ?? "json";
        const days = c.retentionDays ?? 365;
        const rawDayGb = (inb.rows * 86400 * w.rowBytes) / 1e9;
        const dayGb = rawDayGb * FORMAT_SIZE[fmt];
        const storedGb = dayGb * days;
        const lagSec = inb.lagSec + (inb.stream ? 60 : 0);
        let usd = storedGb * cloud.storageGb * (c.tableFormat ? TABLE_FORMAT_OVERHEAD : 1);
        let note = `${fmtGb(dayGb)} a day`;
        if (fmt !== "parquet" && dayGb > 1) {
          const saved = (storedGb - rawDayGb * FORMAT_SIZE.parquet * days) * cloud.storageGb;
          add({ severity: "warn", text: `The lake stores ${fmtGb(dayGb)} a day as ${fmt.toUpperCase()}; Parquet would be ${fmtGb(rawDayGb * FORMAT_SIZE.parquet)}.`, why: `${fmt === "json" ? "JSON repeats every field name in every record" : "CSV has no compression or types"}, and a job must read whole rows to use one column.`, fix: `Convert to Parquet on landing: columnar and compressed. Saves about ${fmtUsd(saved)} a month here, and jobs read far less.`, tradeoff: "Parquet is not human-readable and suits big files read in batches, not single events in motion (use Avro there).", action: { nodeId: n.id, patch: { format: "parquet" }, label: "Store as Parquet" } });
        }
        const direct = inEdges.find((e) => e.src.kind === "kafka");
        if (direct && !c.tableFormat) add({ severity: "info", text: `Streaming into the lake writes about ${fmtNum(1440 * (direct.b.partitions ?? 1))} small files a day.`, why: "A file per partition per minute. Thousands of tiny files make every later job slow: listing and opening them dominates.", fix: "Compact them on a schedule into files of 128 MB to 1 GB. A table format does this as routine maintenance.", tradeoff: "Compaction is another job to run and pay for.", action: { nodeId: n.id, patch: { tableFormat: true }, label: "Use a table format" } });
        if (feeds(n.id, "bi")) {
          // dashboards query the lake directly (a lakehouse): scans are billed like a warehouse's
          const scanGb = (c.partitioned ? dayGb : storedGb) * (fmt === "parquet" ? QUERY_COLUMN_SHARE : 1);
          const queryUsd = (w.queriesPerDay * 30 * scanGb * cloud.scanTb) / 1000;
          usd += queryUsd;
          note = `each query scans ${fmtGb(scanGb)}`;
          rowsPerDay += inb.rows * 86400;
          dupRowsPerDay += inb.dupRows;
          if (!c.tableFormat)
            add({ severity: "warn", text: "Dashboards read raw files: no transactions and no schema checks.", why: "A reader can see a half-written file or a run that failed midway, and nothing stops a file with the wrong columns from landing.", fix: "Put a table format (Iceberg, Delta or Hudi) on the files. It makes the lake a lakehouse: atomic commits, schema enforcement, time travel.", tradeoff: "Table maintenance (compaction, expiring old snapshots) becomes your job; a warehouse does that for you at a higher price.", action: { nodeId: n.id, patch: { tableFormat: true }, label: "Use a table format" } });
          if (queryUsd > 50 && (!c.partitioned || fmt !== "parquet"))
            add({ severity: "warn", text: `Each query on the lake scans ${fmtGb(scanGb)}: ${fmtUsd(queryUsd)} a month.`, why: "Query engines on a lake bill by bytes scanned. Without date partitions and a columnar format, every query reads everything.", fix: "Store as Parquet and partition by date.", tradeoff: "Only queries that filter on the date benefit.", action: { nodeId: n.id, patch: { format: "parquet", partitioned: true }, label: "Parquet, partitioned by date" } });
        }
        if (incident === "deleteRequest" && !c.tableFormat)
          add({ severity: "bad", text: `To delete one person from the lake you must find and rewrite every file that holds their rows, across ${fmtGb(storedGb)}.`, why: "Plain files cannot delete a row. Each file with one of their rows has to be read, filtered and written again, and nothing tracks which files those are.", fix: "Use a table format with row-level deletes, so a deletion is one statement and the old files expire on a schedule.", tradeoff: "The row is only physically gone once old snapshots expire, so snapshot expiry has to run within the legal deadline.", action: { nodeId: n.id, patch: { tableFormat: true }, label: "Use a table format" } });
        r = { load: inb.rows, util: 0, lagSec, storedGb, usd, note };
        o = { ...inb, stream: false, lagSec };
        break;
      }
      case "warehouse": {
        const tableGb = (inb.rows * 86400 * w.rowBytes * FORMAT_SIZE.parquet * HISTORY_DAYS) / 1e9;
        const scanGb = (c.partitioned ? tableGb / HISTORY_DAYS : tableGb) * QUERY_COLUMN_SHARE;
        const queryUsd = (w.queriesPerDay * 30 * scanGb * cloud.scanTb) / 1000;
        const lagSec = inb.lagSec + (inb.stream ? 5 : 0);
        r = { load: inb.rows, util: 0, lagSec, storedGb: tableGb, usd: tableGb * cloud.storageGb + queryUsd, note: `each query scans ${fmtGb(scanGb)}` };
        rowsPerDay += inb.rows * 86400;
        dupRowsPerDay += inb.dupRows;
        if (!c.partitioned && queryUsd > 50)
          add({ severity: "warn", text: `Every query scans the whole table (${fmtGb(scanGb)}): ${fmtUsd(queryUsd)} a month for ${fmtNum(w.queriesPerDay)} queries a day.`, why: "This warehouse bills by data scanned. Without partitions, a query for yesterday still reads every day ever stored.", fix: `Partition by date (and cluster by the columns you filter on). The same queries would cost about ${fmtUsd(queryUsd / HISTORY_DAYS)}.`, tradeoff: "It only helps queries that filter on the partition column, and tiny tables gain nothing.", action: { nodeId: n.id, patch: { partitioned: true }, label: "Partition by date" } });
        o = { ...inb, lagSec };
        break;
      }
      case "redis": {
        const util = r.load / REDIS_CAP;
        r = { ...r, util, usd: REDIS_USD };
        rowsPerDay += inb.rows * 86400;
        dupRowsPerDay += inb.dupRows;
        if (util > 1) add({ severity: "bad", text: `The serving store gets ${fmtNum(r.load)} writes/s and handles ${fmtNum(REDIS_CAP)}.`, why: "One in-memory node has a ceiling.", fix: "Write only the latest state per key, or shard the store.", tradeoff: "A cluster is more to operate." });
        break;
      }
      case "bi": {
        const need = c.needSec ?? 108000;
        const direct = inEdges.find((e) => e.src.kind === "oltp");
        if (direct)
          add({ severity: "bad", text: "The dashboard queries the app database directly.", why: "Analytical queries scan millions of rows on the machine serving live customers, and a row store reads every full row to reach one column.", fix: "Copy the data out (extract or CDC) into a warehouse and point the dashboard there.", tradeoff: "The copy is a pipeline to run, and its data is slightly old." });
        const lagSec = inb.lagSec;
        r = { load: 0, util: 0, lagSec, usd: 0, note: `data is ${fmtAge(lagSec)} old` };
        freshness.push(lagSec);
        const gate = "Add a quality gate";
        if (inb.partial)
          add({ severity: "bad", text: `The dashboard shows about ${Math.round(PARTIAL_SHARE * 100)}% of the real numbers, and no job failed.`, why: "The load delivered a fraction of the rows without an error. 'The pipeline succeeded' only means the code did not crash.", fix: "Check the row count against the recent average before publishing, and stop the run when it is far off.", tradeoff: "A stopped run means the dashboard is a day old until someone fixes it. Stale but correct beats fresh but wrong.", action: { label: gate, add: "quality" } });
        if (inb.broken && !inb.viaFlink)
          add({ severity: "bad", text: "A source column was renamed: the dashboard's numbers for it are empty or zero, silently.", why: "The extract still ran. The old column simply came back empty in every row, and totals built on it are wrong.", fix: "Check that the expected columns are present and filled before publishing.", tradeoff: "Every schema change in the source now needs the checks updated too.", action: { label: gate, add: "quality" } });
        if (inb.halted)
          add({ severity: "info", text: `The dashboard shows the last good data (${fmtAge(lagSec)} old) until the stopped run is fixed.` });
        else if (lagSec > need)
          add({ severity: "bad", text: `Data reaches the dashboard ${fmtAge(lagSec)} old; it needs to be at most ${fmtAge(need)}.`, why: "Freshness is the sum of every wait on the way: schedules, run times and lag.", fix: need < 600 ? "Seconds need a streaming path: CDC or app events → event log → stream processor → serving store." : "Run the scheduled steps more often, and let an orchestrator start each job as soon as the one before it finishes.", tradeoff: need < 600 ? "Streaming runs all day and costs several times more than batch." : "More runs cost more and leave less time to finish each one." });
        else if (inb.viaFlink && need >= 3600)
          add({ severity: "warn", text: `Streaming is paying for data ${fmtAge(lagSec)} fresh, but this dashboard only needs ${fmtAge(need)}.`, why: "A stream processor and an event log run 24 hours a day. A scheduled batch job gives the same numbers for a fraction of the cost.", fix: "Use a scheduled extract and a batch job for this dashboard, and keep streaming for needs measured in seconds.", tradeoff: "Batch data is as old as its schedule." });
        break;
      }
    }
    nodes[n.id] = r;
    out[n.id] = o;
  }

  if (g.nodes.length > 1 && !g.nodes.some((n) => n.kind === "bi"))
    issues.push({ severity: "info", text: "Nothing reads the result yet. Add a dashboard and set how fresh its data must be." });

  const scheduled = g.nodes.filter((n) => n.kind === "extract" || n.kind === "spark");
  if (scheduled.length && !hasOrch)
    issues.push({
      severity: "warn",
      nodeId: scheduled[scheduled.length - 1].id,
      text: `Nothing orchestrates the ${scheduled.length} scheduled job${scheduled.length > 1 ? "s" : ""}: each runs on its own timer.`,
      why: "On separate timers a job can start before the one it depends on has finished, each step adds a full wait, and a failure at 3 AM tells nobody.",
      fix: "Add an orchestrator. It runs the jobs as one chain, retries a failed task and alerts with the task's name.",
      tradeoff: "An orchestrator is an always-on service to pay for and run, whatever the data volume.",
      action: { label: "Add an orchestrator", add: "airflow" },
    });

  // a duplicate that a quality gate stopped never reached a reader: the flaw is still worth fixing, but nothing broke
  if (dupCaught && dupRowsPerDay === 0)
    for (const i of issues) if (i.defect === "dup") Object.assign(i, { severity: "warn", text: `Stopped by the quality gate: ${i.text[0].toLowerCase()}${i.text.slice(1)}` });

  const edges: SimResult["edges"] = {};
  for (const e of g.edges) {
    const util = nodes[e.to]?.util ?? 0;
    edges[e.id] = { rps: out[e.from]?.rows ?? 0, dropShare: util > 1 ? 1 - 1 / util : 0 };
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const all = Object.values(nodes);
  return {
    freshnessSec: freshness.length ? Math.max(...freshness) : null,
    rowsPerDay,
    storedGb: all.reduce((s, r) => s + (r.storedGb ?? 0), 0),
    monthlyUsd: Math.round(all.reduce((s, r) => s + r.usd, 0)),
    dupRowsPerDay,
    missedDeletesPerDay,
    nodes,
    edges,
    issues,
  };
}
