# Data Engineering Lab

Learn data engineering by building the pipeline. Wire an app database, CDC, Kafka, Flink, Spark, a data lake and a
warehouse on a canvas, push millions of rows a day through them, and see what it costs and what breaks.

Part of [Learn in Public](https://kushalranaai.github.io/) by Kushal Rana. Runs entirely in your browser: no account,
no cloud bill.

## What you can do

- **Build on a canvas.** Drag components, wire them in the direction the data flows. Wrong wires explain why.
- **Click any component** to see what it is best for, when it is the wrong tool, its alternatives and the trade-off
  of each, what it is called on Google Cloud, AWS and Azure, how it is priced, and a real company's write-up.
- **Set the workload**: database changes per day, events per second, peak, row size, deletes, queries per day.
- **Read the consequences**: freshness at the dashboard, storage, and the monthly bill per cloud.
- **Break it**: retry a task, send four times the traffic, make one key hot, stall the CDC connector.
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

1. **Sandbox core** (this release): 11 components, 7 scenarios, 4 incidents, 3 clouds, AI review.
2. More components (table formats, orchestrator, quality gates, schema registry), more incidents and case studies,
   and design labs with targets.
3. Lessons that follow one food order from the app database to the dashboard, small focused simulators, and a SQL
   practice sandbox.

MIT licensed.
