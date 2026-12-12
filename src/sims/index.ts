/**
 * Focused simulators: one idea each, a few sliders, an instant result. Every simulator is a pure function from
 * parameters to numbers, so it can be tested and its arithmetic can be read. All numbers are teaching models.
 */
export interface Param {
  key: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  /** move the slider on a log scale (for ranges like 1 to 1,000,000) */
  log?: boolean;
  unit?: string;
  /** a choice instead of a number: the value is the index into this list */
  options?: string[];
  help?: string;
}

export type Tone = "good" | "warn" | "bad";

export interface SimOut {
  tiles: { label: string; value: string; tone?: Tone }[];
  barsTitle?: string;
  bars?: { label: string; value: number; text: string; tone?: Tone }[];
  /** what just happened, in a sentence or two */
  verdict: string;
}

export interface SimDef {
  id: string;
  title: string;
  /** the lesson it belongs to */
  chapter: number;
  blurb: string;
  params: Param[];
  defaults: Record<string, number>;
  run: (p: Record<string, number>) => SimOut;
  tradeoff: string;
}

const num = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v >= 100 ? Math.round(v).toLocaleString("en-US") : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const gb = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} TB` : v >= 1 ? `${v >= 10 ? Math.round(v) : v.toFixed(1)} GB` : `${Math.round(v * 1000)} MB`);
const usd = (v: number) => `$${v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2)}`;
const dur = (sec: number) => (sec < 90 ? `${Math.round(sec)} s` : sec < 5400 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`);
const times = (x: number) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}x`;

export const SIMS: SimDef[] = [
  {
    id: "row-vs-column",
    title: "Row store vs column store",
    chapter: 1,
    blurb: "One question, AVG(amount), on the same table laid out two ways on disk.",
    params: [
      { key: "rows", label: "Rows in the table", min: 1e5, max: 1e10, log: true },
      { key: "columns", label: "Columns in the table", min: 2, max: 200 },
      { key: "needed", label: "Columns the query needs", min: 1, max: 50 },
    ],
    defaults: { rows: 1e9, columns: 50, needed: 1 },
    run: ({ rows, columns, needed }) => {
      const need = Math.min(needed, columns);
      const rowGb = (rows * columns * 8) / 1e9; // 8 bytes per value
      const colGb = (rows * need * 8) / 1e9;
      const colCompressed = colGb / 3; // same-type values side by side compress well
      const scan = 1; // GB per second
      return {
        tiles: [
          { label: "Row store reads", value: gb(rowGb), tone: "bad" },
          { label: "Column store reads", value: gb(colCompressed), tone: "good" },
          { label: "Difference", value: times(rowGb / colCompressed) },
        ],
        barsTitle: "Time to scan at 1 GB per second",
        bars: [
          { label: "Row store (every full row)", value: rowGb / scan, text: dur(rowGb / scan), tone: "bad" },
          { label: `Column store (${need} of ${columns} columns)`, value: colGb / scan, text: dur(colGb / scan) },
          { label: "Column store, compressed", value: colCompressed / scan, text: dur(colCompressed / scan), tone: "good" },
        ],
        verdict: `The row store reads all ${columns} columns of every row to reach ${need === 1 ? "one" : need}. The column store reads only what the query names, and those values compress about 3x because they are all the same type. Ask for every column and the advantage disappears.`,
      };
    },
    tradeoff: "A column store is slow at what the app does all day: fetching or updating one whole row means touching every column's storage. That is why the app keeps a row store and analytics gets a copy.",
  },
  {
    id: "parquet-pruning",
    title: "How much of the data does a query really read?",
    chapter: 2,
    blurb: "A year of app events, stored four ways. The query wants a few columns for the last few days.",
    params: [
      { key: "dayGb", label: "One day of events as CSV", min: 1, max: 2000, log: true, unit: " GB" },
      { key: "columns", label: "Columns the query needs (of 30)", min: 1, max: 30 },
      { key: "days", label: "Days the query needs (of 365)", min: 1, max: 365 },
      { key: "match", label: "Row groups that can contain a match", min: 5, max: 100, unit: "%", help: "Each block of rows stores the min and max of every column. Sorted data lets most blocks be skipped; unsorted data lets almost none." },
    ],
    defaults: { dayGb: 250, columns: 3, days: 7, match: 100 },
    run: ({ dayGb, columns, days, match }) => {
      const csv = dayGb * 365;
      const parquet = csv * 0.22;
      const cols = parquet * (columns / 30);
      const parts = cols * (days / 365);
      const pushed = parts * (match / 100);
      return {
        tiles: [
          { label: "Stored as CSV", value: gb(csv) },
          { label: "Stored as Parquet", value: gb(parquet), tone: "good" },
          { label: "Query reads", value: gb(pushed), tone: "good" },
          { label: "Less than CSV by", value: times(csv / pushed) },
        ],
        barsTitle: "Data read by the query",
        bars: [
          { label: "CSV: everything, every time", value: csv, text: gb(csv), tone: "bad" },
          { label: `Parquet: only ${columns} of 30 columns`, value: cols, text: gb(cols) },
          { label: `+ date folders: only ${days} of 365 days`, value: parts, text: gb(parts) },
          { label: "+ predicate pushdown: skip blocks by min/max", value: pushed, text: gb(pushed), tone: "good" },
        ],
        verdict: `Three separate savings stack: column projection, partition pruning and predicate pushdown. Storage shrinks about 4.5x; what a query reads shrinks ${times(csv / pushed)}. The second number is the one that decides the query bill.`,
      };
    },
    tradeoff: "Parquet is built for big files read in batches. It is the wrong shape for single events in motion (Avro fits there), and nobody can open it in a text editor to check a row.",
  },
  {
    id: "retry-trap",
    title: "The retry trap",
    chapter: 4,
    blurb: "One night, a load task that crashes and is retried automatically. What ends up in the table depends only on how it writes.",
    params: [
      { key: "rows", label: "Rows in tonight's load", min: 1e4, max: 1e8, log: true },
      { key: "attempts", label: "Attempts the orchestrator makes", min: 1, max: 5 },
      { key: "crash", label: "First attempt crashes after", min: 10, max: 90, unit: "%" },
      { key: "mode", label: "How the task writes", min: 0, max: 2, options: ["Blind INSERT", "Overwrite the day's partition", "MERGE on order_id"] },
    ],
    defaults: { rows: 1e6, attempts: 3, crash: 50, mode: 0 },
    run: ({ rows, attempts, crash, mode }) => {
      const written = Array.from({ length: attempts }, (_, i) => (i === 0 && attempts > 1 ? (rows * crash) / 100 : rows));
      let total = 0;
      const bars = written.map((w, i) => {
        total = mode === 0 ? total + w : i === 0 && attempts > 1 ? (mode === 1 ? 0 : w) : rows;
        return { label: `After attempt ${i + 1}${i === 0 && attempts > 1 ? " (crashed)" : ""}`, value: total, text: `${num(total)} rows`, tone: (total > rows ? "bad" : total === rows ? "good" : "warn") as Tone };
      });
      const factor = total / rows;
      return {
        tiles: [
          { label: "Should be", value: `${num(rows)} rows` },
          { label: "Table holds", value: `${num(total)} rows`, tone: factor > 1 ? "bad" : "good" },
          { label: "Revenue on the dashboard", value: factor > 1 ? `${times(factor)} too high` : "correct", tone: factor > 1 ? "bad" : "good" },
        ],
        barsTitle: "Rows in the table",
        bars,
        verdict:
          mode === 0
            ? attempts > 1
              ? `Every attempt added its rows on top of the last. Nothing crashed in the end, the task is green, and the table is ${times(factor)} too big.`
              : "One clean attempt: correct. It only takes one retry to break it; raise the attempts."
            : `Each attempt ${mode === 1 ? "replaced the whole day" : "matched rows by key, updating what existed and inserting what did not"}. Run it once or five times, the table is the same. That is idempotent.`,
      };
    },
    tradeoff: "Overwrite replaces a whole partition, so it suits jobs that rebuild a full day. MERGE changes single rows but costs more per run and needs a reliable key.",
  },
  {
    id: "grain-fanout",
    title: "The wrong grain counts money twice",
    chapter: 5,
    blurb: "A fact table with one row per item, where someone stored the order's total on every item row.",
    params: [
      { key: "items", label: "Items per order", min: 1, max: 8 },
      { key: "orders", label: "Orders", min: 100, max: 1e7, log: true },
      { key: "amount", label: "Price of one item", min: 50, max: 1000, step: 10 },
    ],
    defaults: { items: 3, orders: 10000, amount: 250 },
    run: ({ items, orders, amount }) => {
      const real = orders * items * amount;
      const wrong = orders * items * (items * amount);
      return {
        tiles: [
          { label: "Real revenue", value: num(real), tone: "good" },
          { label: "SUM(order_total) reports", value: num(wrong), tone: items > 1 ? "bad" : "good" },
          { label: "Inflated by", value: times(wrong / real), tone: items > 1 ? "bad" : "good" },
        ],
        barsTitle: "Revenue",
        bars: [
          { label: "Item amount on item rows (grain matches)", value: real, text: num(real), tone: "good" },
          { label: "Order total copied onto item rows", value: wrong, text: num(wrong), tone: items > 1 ? "bad" : "good" },
        ],
        verdict: items > 1 ? `Each order's total appears on all ${items} of its rows, so the sum counts it ${items} times. No error is raised and the number looks believable.` : "With one item per order the two grains happen to coincide, which is how this bug survives testing on small samples.",
      };
    },
    tradeoff: "Storing at the finest grain means more rows and totals computed at query time. That is the cheap side of the trade: you can always add up from detail, never split a total back apart.",
  },
  {
    id: "shuffle-vs-broadcast",
    title: "Shuffle join vs broadcast join",
    chapter: 6,
    blurb: "Joining a big fact table to a lookup table. Either everything moves, or only the small table does.",
    params: [
      { key: "big", label: "Big table", min: 1, max: 5000, log: true, unit: " GB" },
      { key: "small", label: "Small table", min: 1, max: 5000, log: true, unit: " MB" },
      { key: "executors", label: "Executors", min: 4, max: 200 },
    ],
    defaults: { big: 500, small: 200, executors: 50 },
    run: ({ big, small, executors }) => {
      const smallGb = small / 1000;
      const net = 1.25; // GB per second on a 10 Gbps network
      const overhead = 3; // serialise, spill to disk, read back
      const process = (big / executors) * 60; // 1 GB per executor-minute
      const shuffle = ((big + smallGb) / net) * overhead + process;
      const broadcast = ((smallGb * executors) / net) * overhead + process;
      const fits = small <= 1000;
      return {
        tiles: [
          { label: "Shuffle join", value: dur(shuffle), tone: "warn" },
          { label: "Broadcast join", value: fits ? dur(broadcast) : "risky", tone: fits ? "good" : "bad" },
          { label: "Data crossing the network", value: `${gb(big + smallGb)} vs ${gb(smallGb * executors)}` },
        ],
        barsTitle: "Job time",
        bars: [
          { label: "Shuffle: both tables move by join key", value: shuffle, text: dur(shuffle), tone: "warn" },
          { label: `Broadcast: copy the small table to ${executors} executors`, value: broadcast, text: dur(broadcast), tone: fits ? "good" : "bad" },
        ],
        verdict: fits
          ? `Broadcasting sends ${gb(smallGb)} to each executor and the big table never moves. The shuffle sends all ${gb(big)} across the network first.`
          : `A ${gb(smallGb)} table copied into every executor's memory is asking for out-of-memory failures. Past about 1 GB, shuffle both sides or pre-partition them on the join key.`,
      };
    },
    tradeoff: "A broadcast table must fit in every executor's memory, and it is re-sent for every job. Between about 100 MB and 1 GB, test both.",
  },
  {
    id: "skew-salting",
    title: "One hot key holds the whole job hostage",
    chapter: 6,
    blurb: "A group-by where one key has far more rows than the rest. The job is only as fast as its slowest task.",
    params: [
      { key: "hot", label: "Share of rows with the hot key", min: 1, max: 90, unit: "%" },
      { key: "tasks", label: "Tasks (one per key group)", min: 10, max: 200 },
      { key: "salt", label: "Salt buckets for the hot key", min: 1, max: 50, help: "Append a random suffix 0..N-1 to the hot key, aggregate, then aggregate the N partial results." },
    ],
    defaults: { hot: 50, tasks: 100, salt: 1 },
    run: ({ hot, tasks, salt }) => {
      const work = 200; // task-minutes in total
      const normal = (work * (1 - hot / 100)) / Math.max(1, tasks - 1);
      const hotTask = (work * hot) / 100;
      const salted = hotTask / salt + (salt > 1 ? 0.2 : 0); // the second, tiny aggregation
      const before = Math.max(hotTask, normal);
      const after = Math.max(salted, normal);
      return {
        tiles: [
          { label: "A normal task", value: dur(normal * 60) },
          { label: "The hot key's task", value: dur(salted * 60), tone: salted > normal * 3 ? "bad" : "good" },
          { label: "Job finishes in", value: dur(after * 60), tone: after < before ? "good" : "warn" },
          { label: "Executors idle while it runs", value: `${Math.round((1 - normal / after) * 100)}%` },
        ],
        barsTitle: "Job time",
        bars: [
          { label: "No salting: one task gets the hot key", value: before, text: dur(before * 60), tone: "bad" },
          { label: `Hot key split into ${salt} salted keys`, value: after, text: dur(after * 60), tone: after < before ? "good" : "warn" },
        ],
        verdict: salt > 1 ? `The hot key's rows now spread over ${salt} tasks, then one small second pass combines ${salt} partial results. Same answer, ${times(before / after)} faster.` : `One task does ${hot}% of all the work while the other ${tasks - 1} finish in ${dur(normal * 60)} and wait. Adding executors changes nothing. Raise the salt.`,
      };
    },
    tradeoff: "Salting adds a second aggregation and only works for operations that can be combined in two steps (sums, counts). Find the skew first: in the Spark UI, one task far slower than the median.",
  },
  {
    id: "partitions-consumers",
    title: "Partitions cap your consumers",
    chapter: 7,
    blurb: "A topic, a consumer group, and a traffic level. Who keeps up?",
    params: [
      { key: "events", label: "Events per second", min: 100, max: 1e6, log: true },
      { key: "partitions", label: "Partitions", min: 1, max: 96 },
      { key: "consumers", label: "Consumers in the group", min: 1, max: 128 },
    ],
    defaults: { events: 50000, partitions: 12, consumers: 3 },
    run: ({ events, partitions, consumers }) => {
      const perConsumer = 8000;
      const working = Math.min(consumers, partitions);
      const capacity = working * perConsumer;
      const lag = Math.max(0, events - capacity);
      const partLoad = events / partitions;
      return {
        tiles: [
          { label: "Working consumers", value: `${working} of ${consumers}`, tone: consumers > partitions ? "warn" : undefined },
          { label: "Group can process", value: `${num(capacity)}/s`, tone: lag ? "bad" : "good" },
          { label: "Lag grows by", value: lag ? `${num(lag)}/s` : "0: keeping up", tone: lag ? "bad" : "good" },
          { label: "Each partition receives", value: `${num(partLoad)}/s`, tone: partLoad > 10000 ? "bad" : "good" },
        ],
        barsTitle: "Events per second",
        bars: [
          { label: "Arriving", value: events, text: num(events) },
          { label: "Group capacity", value: capacity, text: num(capacity), tone: lag ? "bad" : "good" },
          { label: "Ceiling with these partitions", value: partitions * perConsumer, text: num(partitions * perConsumer) },
        ],
        verdict:
          consumers > partitions
            ? `${consumers - partitions} consumers have no partition to read and sit idle: a partition is read by one consumer in a group at a time. To go faster you need more partitions.`
            : lag
              ? `The group processes ${num(capacity)}/s of ${num(events)}/s, so it falls ${num(lag)} events further behind every second. ${partitions * perConsumer >= events ? `Add consumers: up to ${partitions} can work.` : "Even one consumer per partition is not enough: the topic needs more partitions."}`
              : "The group keeps up. Now raise the traffic to four times this and see what gives first.",
      };
    },
    tradeoff: "Extra partitions cost little up front. Adding them later changes which partition a key lands on, which breaks per-key order for data in flight, so size for the peak when the topic is created.",
  },
  {
    id: "late-events",
    title: "Late events and the watermark",
    chapter: 7,
    blurb: "A 5-minute window. Some events arrive after the window's time has passed. How long do you wait?",
    params: [
      { key: "late", label: "Events that arrive late", min: 0, max: 40, unit: "%" },
      { key: "mean", label: "Typical lateness", min: 1, max: 1800, log: true, unit: " s" },
      { key: "allowed", label: "Allowed lateness", min: 0, max: 1800, step: 10, unit: " s" },
    ],
    defaults: { late: 8, mean: 60, allowed: 0 },
    run: ({ late, mean, allowed }) => {
      const missed = (late / 100) * Math.exp(-allowed / mean); // lateness modelled as exponential
      const counted = 1 - missed;
      const open = 1 + allowed / 300;
      return {
        tiles: [
          { label: "Events counted in their window", value: `${(counted * 100).toFixed(counted > 0.999 ? 2 : 1)}%`, tone: counted > 0.995 ? "good" : counted > 0.97 ? "warn" : "bad" },
          { label: "Result is ready", value: `${dur(300 + allowed)} after the window opens` },
          { label: "Sent to the side output", value: `${num(missed * 1e6)} per million`, tone: missed > 0.01 ? "bad" : "good" },
          { label: "Windows held in memory", value: times(open) },
        ],
        barsTitle: "The trade",
        bars: [
          { label: "Completeness", value: counted * 100, text: `${(counted * 100).toFixed(1)}%`, tone: counted > 0.995 ? "good" : "warn" },
          { label: "Delay added to every result", value: Math.min(100, (allowed / 1800) * 100), text: dur(allowed), tone: allowed > 300 ? "warn" : undefined },
        ],
        verdict: allowed === 0 ? `With no grace period the window closes the moment the watermark passes it, and ${(missed * 100).toFixed(1)}% of events miss their window.` : `Waiting ${dur(allowed)} catches most stragglers. The ${num(missed * 1e6)} per million that still miss go to a side output for a batch job to reconcile; they are not lost unless you drop them.`,
      };
    },
    tradeoff: "Every second of allowed lateness delays every result and keeps more windows open in memory. Pick it from how late your sources really are, and always window by event time, not arrival time.",
  },
  {
    id: "batch-vs-stream-cost",
    title: "What does freshness cost?",
    chapter: 8,
    blurb: "The same events and the same logic, run three ways. Only the age of the answer differs.",
    params: [
      { key: "events", label: "Events per hour", min: 1e4, max: 1e8, log: true },
      { key: "value", label: "What fresh data is worth to the business", min: 0, max: 100000, step: 500, unit: " $/month" },
    ],
    defaults: { events: 1e6, value: 0 },
    run: ({ events, value }) => {
      const s = Math.max(0.2, events / 1e6); // reference workload: 1M events an hour
      const fixed = 108; // event log + storage
      const batch = fixed + 30 * s; // spot machines, about 2 hours a day
      const flink = fixed + 904 * s; // always on, list price
      const micro = fixed + 1382 * s; // a cluster kept warm all day
      const premium = flink - batch;
      return {
        tiles: [
          { label: "Hourly batch", value: `${usd(batch)}/mo`, tone: "good" },
          { label: "Streaming", value: `${usd(flink)}/mo` },
          { label: "Streaming costs", value: `${times(flink / batch)} batch` },
          { label: "Premium for seconds", value: `${usd(premium)}/mo`, tone: value >= premium ? "good" : "warn" },
        ],
        barsTitle: "Monthly cost",
        bars: [
          { label: "Batch, every hour (fresh to 1 hour)", value: batch, text: usd(batch), tone: "good" },
          { label: "Streaming, always on (fresh to seconds)", value: flink, text: usd(flink) },
          { label: "Micro-batch, every minute (fresh to 1-2 min)", value: micro, text: usd(micro), tone: "warn" },
        ],
        verdict: value >= premium ? `Fresh data is worth ${usd(value)} a month and the premium is ${usd(premium)}: streaming pays for itself. Say that sentence in the interview.` : `Streaming costs ${usd(premium)} a month more than batch for identical numbers. Unless a delay costs the business more than that, batch is the right answer. Set what freshness is worth.`,
      };
    },
    tradeoff: "Batch can use cheap spot machines and shuts down between runs; anything always on cannot. Note that a one-minute micro-batch can cost more than true streaming, because the cluster stays warm all day.",
  },
  {
    id: "scan-cost",
    title: "Table layout is the cost model",
    chapter: 11,
    blurb: "A warehouse that bills by data scanned. The same queries, three ways to lay out the table.",
    params: [
      { key: "tb", label: "Table size", min: 0.01, max: 1000, log: true, unit: " TB" },
      { key: "queries", label: "Queries per day", min: 1, max: 1e6, log: true },
      { key: "days", label: "Days of data a query needs (of 365)", min: 1, max: 365 },
      { key: "cloud", label: "Priced like", min: 0, max: 2, options: ["BigQuery (about $6.25 per TiB)", "Athena (about $5 per TB)", "Synapse serverless (about $5 per TB)"] },
    ],
    defaults: { tb: 2, queries: 86400, days: 1, cloud: 0 },
    run: ({ tb, queries, days, cloud }) => {
      const price = [6.25, 5, 5][cloud];
      const month = (scanTb: number) => scanTb * queries * 30 * price;
      const star = month(tb);
      const cols = month(tb * 0.15);
      const parts = month(tb * 0.15 * (days / 365));
      return {
        tiles: [
          { label: "SELECT *, no partitions", value: `${usd(star)}/mo`, tone: "bad" },
          { label: "Partitioned, needed columns", value: `${usd(parts)}/mo`, tone: "good" },
          { label: "Saved", value: times(star / parts) },
        ],
        barsTitle: "Monthly query bill",
        bars: [
          { label: "SELECT * on an unpartitioned table", value: star, text: usd(star), tone: "bad" },
          { label: "Only the columns needed (about 15%)", value: cols, text: usd(cols), tone: "warn" },
          { label: `+ partitioned by date: ${days} of 365 days`, value: parts, text: usd(parts), tone: "good" },
        ],
        verdict: `Each query scans ${gb(tb * 1000)} when it could scan ${gb(tb * 1000 * 0.15 * (days / 365))}. The queries did not change; only where the data sits did. Estimate bytes per query times queries per day before anything launches.`,
      };
    },
    tradeoff: "Partitioning only helps queries that filter on the partition column, and too many partitions create tiny files. Scan pricing suits unpredictable load; steady heavy load is often cheaper on reserved capacity.",
  },
];

export const simById = (id: string) => SIMS.find((s) => s.id === id);
