# Contributing to Data Engineering Lab

Thanks for helping. The project is small on purpose: a canvas, an engine that simulates data pipelines, and scenarios.

## Run it

```bash
npm install
npm start        # dev server with hot reload
npm run verify   # tests + production build (what CI runs)
```

## Where things live

| You want to change | Look in |
|---|---|
| A component's card (best for, alternatives, trade-offs, cloud names) | `src/engine/catalog.ts` |
| How a component behaves, what it costs, what it warns about | `src/engine/solve.ts` |
| Incidents and the guide's wording | `src/engine/explain.ts` |
| A starting scenario or case study | `src/scenarios.ts` |
| The canvas and panels | `src/workspace/` |

How the model works is in [docs/simulator.md](docs/simulator.md).

## Rules for content

- **Facts need a primary source.** A case study links to the company's own write-up or the official postmortem, and quotes only numbers that source states. `docs/RESEARCH.md` lists verified sources and well-known numbers that the sources do not support.
- **Every problem comes with a trade-off.** An issue in `solve.ts` has `why`, `fix` and `tradeoff`.
- **Prices are rounded teaching numbers.** If you update one, update `PRICE_NOTE` users see and say where it came from in the pull request.
- **Add a test** in `src/engine/engine.test.ts` for any new rule.

Code is MIT licensed (see `LICENSE`); only submit work you have the right to share.
