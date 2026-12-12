# How the simulator works

The engine (`src/engine/`) is plain TypeScript with no UI dependencies. It is a **steady-state flow model**, not a
record-level simulation: instant, deterministic, and every number can be explained on screen.

## Model

1. Sources emit rows per second: the app database (`rowsPerDay / 86,400`) and app events (`eventsPerSec`).
2. Data moves along the wires in topological order as a bundle: a rate, whether it is a stream or a batch, how old it
   is, and flags (could hold duplicates, misses deletes, passed through an always-on stream processor).
3. Each component adds delay, storage and cost, and reports issues. An issue carries why it happens, a fix, the
   trade-off of that fix and, where possible, a one-click change.
4. Streaming components are sized against the **peak** (`average × peakX`); batch jobs against their **schedule**
   (`run time ÷ interval`).

| Component | Rule |
|---|---|
| Scheduled extract | Full load reads the whole table (`rowsPerDay × 365`); incremental reads what changed and cannot see deletes. Reads 50k rows/s. |
| CDC | One log reader handles 20k changes/s; data is about 2 s old. Sees deletes. |
| Event log | `partitions × 10k` events/s; three brokers run all day; disk grows with retention. |
| Stream processor | `min(subtasks, partitions) × 8k` events/s; every subtask is a machine running all month. Append sink = duplicates on restart. |
| Batch job | Reads the interval's data from a date-partitioned lake, or all retained history from an unpartitioned one. Parquet reads 30% of the bytes (column pruning). One executor processes 1 GB/min, plus 2 min start-up. Pays only while running; spot executors cost 30%. A job on the same schedule as the step before it runs right after it (one orchestrated chain). |
| Data lake | Size on disk by format, relative to CSV: JSON 1.4, CSV 1, Parquet 0.22. Billed per GB-month. |
| Warehouse | A query scans 15% of the columns of one day (partitioned) or of all 365 days (not). Billed per TB scanned. |
| Data lake with a table format | Row-level deletes, no small-files problem (compaction is routine upkeep), 5% more storage cost. A dashboard can read it directly (a lakehouse), billed per TB scanned like the warehouse. |
| Schema registry (on the event log) | Refuses an incompatible change at the producer, so a renamed field never reaches a consumer. |
| Quality gate | Three checks: unique keys, normal volume, expected columns. A failed check stops the run: defects do not pass, and readers keep the last good data, one schedule interval older. |
| Orchestrator | No data flows through it. With it, a job on the same schedule as the step before it starts when that step finishes. Without it, each scheduled job adds a full interval of waiting, and the design gets a warning. |
| Dashboard | Compares the data's age with what it needs; flags streaming paid for data that may be hours old. |

## Incidents

An incident is a modifier on the steady state, not a timeline: a retried task (non-idempotent writes duplicate one
run or one checkpoint interval), 4x traffic, a hot key (40% of events on one partition and one subtask), a
stalled CDC connector (the source database keeps log for it), a half-empty load (the extract delivers a tenth of
the rows with no error), a renamed source column (every downstream reader sees it empty), and a deletion request
(plain lake files cannot delete a row; an event log can only let events age out).

Defects travel with the data. A duplicate, a partial load or an empty column is only a failure if it reaches a store
people read, which is why a quality gate downstream turns the same incident into a stopped run.

## Challenges

A challenge is a scenario with goals (`checkGoals` in `explain.ts`): freshness, monthly cost, no open problems, and
surviving named incidents. Goals are checked by re-running the simulator, never by which components are on the
canvas. Each challenge ships one solution, and the tests require that it meets every goal on all three clouds and
that the starting design fails at least one.

## Numbers

Capacities are round teaching numbers and prices are rounded list prices (`CLOUDS` in `catalog.ts`). Storage and
scan prices differ per cloud; compute uses one general-purpose 4 vCPU machine per cloud. They show why a design fails
and where the money goes. They are not benchmarks or quotes.
