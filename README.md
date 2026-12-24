# Kuna Learn · Data Engineering

Learn data engineering by building the pipeline. Wire an app database, CDC, Kafka, Flink, Spark, a data lake and a
warehouse on a canvas, push millions of rows a day through them, and see what it costs and what breaks.

Part of [Kuna Learn](https://kushalranaai.github.io/) by Kushal Rana. Runs entirely in your browser: no account,
no cloud bill.

## What you can do

- **Follow the path**: 15 short lessons that follow one food order from the app database to a dashboard. Each
  answers one question and links into the sandbox, a simulator or a query you can run.
- **Write real SQL**: 12 exercises and a playground on QuickBite's tables, run by DuckDB compiled to WebAssembly in
  your browser. Answers are checked against the result, not the text.
- **Move one slider**: 10 small simulators (row vs column, Parquet pruning, the retry trap, join fan-out, shuffle vs
  broadcast, skew, partitions and consumers, late events, the cost of freshness, scan cost).
- **Build on a canvas.** Drag components, wire them in the direction the data flows. Wrong wires explain why.
- **Click any component** to see what it is best for, when it is the wrong tool, its alternatives and the trade-off
  of each, what it is called on Google Cloud, AWS and Azure, how it is priced, and a real company's write-up.
- **Set the workload**: database changes per day, events per second, peak, row size, deletes, queries per day.
- **Read the consequences**: freshness at the dashboard, storage, and the monthly bill per cloud.
- **Break it**: retry a task, send four times the traffic, make one key hot, stall the CDC connector, deliver a
  half-empty load, rename a source column, or ask for a customer's data to be deleted.
- **Take a challenge**: a requirement and a budget, with targets the simulator checks as you build.
- **Look a tool up**: the tool library explains 34 tools (Cassandra, Hadoop, Snowflake, Iceberg and more) by best
  use, limit and nearest alternative.
- **Get a review**: built-in advice gives the why, a fix (often one click) and its trade-off. Add your own AI key
  (stored encrypted in your browser) for a written review and a chat that sees your design.

## Scenarios

| Scenario | What it teaches |
|---|---|
| The first attempt (broken on purpose) | Full loads, JSON in one folder, blind appends, an unpartitioned warehouse |
| Nightly revenue pipeline | The standard batch design, safe to re-run |
| Where is my order? (live tracking) | CDC, an event log, a stream processor, a serving store |
| Streaming for a daily report | Over-engineering, priced |
| Both speeds from one log | Streaming only where it earns its cost |
| Polling misses deletes | Shopify's move from polling to log-based CDC |
| The million-dollar query | Table layout is the cost model on a scan-priced warehouse |
| A stalled connector fills the source disk | Robinhood: what log-based CDC couples you to |
| 15,841 cases missing from the daily count | Public Health England: a silent partial load, and the check that catches it |
| A file that doubled in size | Cloudflare: generated data is untrusted until checked |
| An archive that could not delete | Deutsche Wohnen: deletion is a design requirement |

Plus four challenges: the morning revenue report, a rider map that survives festival night, deleted means deleted,
and cut the bill.

## Run it

```bash
npm install
npm start
```

`npm run verify` runs the tests and a production build.

## What it is not

It is a model, not real infrastructure. Capacities are round teaching numbers and prices are rounded list prices
that need checking against the vendor's page before you quote them. See [docs/simulator.md](docs/simulator.md) for
every rule. Case-study sources and their caveats are in [docs/RESEARCH.md](docs/RESEARCH.md).

## Roadmap

1. **Sandbox core** (done): the canvas, the pipeline engine, component cards, 3 clouds, AI review.
2. **Reliability and governance** (done): quality gate, orchestrator, lakehouse table format, schema registry,
   7 incidents, challenges with targets, 6 case studies, the tool library.
3. **The path** (done): 15 lessons, 10 focused simulators, and a SQL practice sandbox on DuckDB-WASM.

The first SQL query downloads the database engine (about 8 MB compressed), once. Lesson format and fact rules are
in [CONTENT_GUIDE.md](CONTENT_GUIDE.md).

MIT licensed.
