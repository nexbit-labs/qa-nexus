# Intelligence: history, impact, root cause

All data is local JSON under `<target>/.qa-nexus/`. Nothing leaves the machine. Status: each item below has a unit test (`tests/unit/history-*.test.mjs`, `intel-*.test.mjs`).

## Quality history (`orchestrator/history/index.mjs`)
`qa-nexus history record [--run ID]` (or `recordRun(runDir)`) appends a summary to `history/runs.json` and updates `history/ledger.json`. Call it after the gate; it is idempotent per run id. It is not yet wired into `qa-nexus run` automatically.

| Recorded | Notes |
|---|---|
| app version (package.json) + git commit, dirty flag | |
| gate status, coverage %, severity counts, open findings | |
| perf metrics | `performance` tests whose message starts with a number, and `result.meta.metrics` |
| baselines used | perf budgets in force, `config.baselineRun`, adapter `meta.baseline(s)` |
| `delta` vs previous run | coverage pct, open findings, severity, perf per metric, gate change |

**Defect ledger** (per fingerprint): `firstSeen`, `lastSeen`, `fixedIn`, `recurrences`. A finding counts as *fixed* when it is absent from a run in which every adapter that reported it actually ran (a `quick` run proves nothing about security), or when its status is `FIXED`. If a fixed fingerprint reappears, the ledger records a recurrence and a `REGRESSION` finding (category `regression`, same severity, `CONFIRMED_DEFECT`) is written to `results/history.regression.json` and consolidated into `findings.json`, so it counts toward the gate on re-evaluation (the CLI re-evaluates it).

**Flaky tests** (`qa-nexus history flaky`): same test id both PASSED and FAILED within the last N runs (default 10) at the same commit, or PASSED only after a retry (`retries>0`, `attempt>1` or `flaky` on the test).

**Retention** (`config.history`): `retainRuns` (default 50) trims `runs.json`; `evidenceMaxAgeDays` (default 30) deletes `runs/<id>/evidence` only. Never touched: `.qa-nexus/baselines/`, findings/results/state, and any run named by a `baselineRun` config.

Other commands: `history ledger`, `history readiness`, `history` (readiness list).

## Impact (`intel/impact.mjs`) - `qa-nexus impact --base <ref> [--head <ref>]`
`git diff --name-only base...head` -> inventory items whose `source` file changed (`direct`), or that import a changed file (`importer`, 1 hop, regex import graph: relative and `@/` imports of js/ts/vue/svelte). Risk 0-100 = 40 change (1 direct / .5 importer) + 25 historical failure rate of the item + 20 criticality (`config.criticalJourneys` or type weight) + 15 S0/S1 (S2) history for the item's route/file. Output also has a prioritized adapter task order for a `diff` profile. Limits: inventory items with `source: runtime` cannot be mapped; no tsconfig path aliases beyond `@/`; 1 hop only.

## Others (`qa-nexus intel <name>`)
- `depmap`: modules (workspace packages or `src/<dir>`) and weighted edges, JSON + mermaid.
- `rootcause`: per finding, ranked candidate files from declared `sourceFiles`, the inventory source for the route, and stack frames in evidence (only files inside the run dir) plus the last 3 commits touching each. Confidence is a heuristic (noisy-or of signals, max 0.95). Writes `rootcause.json`.
- `dedupe-tests`: exact (normalized hash) and near (token Jaccard >= 0.9) duplicates in `.qa-nexus/regression/`.
- `traceability`: requirements (`config.requirements` strings/`{id,title,items,keywords}` or `docs/requirements*.md` headings) -> items, tests, open findings; status COVERED / AT_RISK / UNTESTED / NO_IMPLEMENTATION_FOUND. Keyword matching is a lead, not proof; list `items` explicitly for certainty. Writes `traceability.json`.
