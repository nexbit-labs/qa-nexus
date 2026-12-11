# Intelligence: history, impact, root cause

All data is local JSON under `<target>/.qa-nexus/`. Nothing leaves the machine. Status: each item below has a unit test (`tests/unit/history-*.test.mjs`, `intel-*.test.mjs`).

## Quality history (`orchestrator/history/index.mjs`)
`qa-nexus history record [--run ID]` (or `recordRun(runDir)`) appends a summary to `history/runs.json` and updates `history/ledger.json`. Idempotent per run id. `qa-nexus run`/`resume` call it automatically after the gate (`orchestrator/history/post.mjs`), and re-evaluate the gate if it finds a recurring defect.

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

## Advanced testing
- **Run generated tests** (`adapters/web/run-regression.mjs`, id `web.run-regression`, dep `web.gen-regression`): runs `.qa-nexus/regression/*.spec.mjs` with the Playwright test runner (JSON reporter, `--retries=1`). Pass-on-retry => test `flaky:true` (PASSED) plus an S3 SUSPECTED_DEFECT; a failure => FAILED test plus S2 finding. `playwright` must resolve from the target (generated specs import `playwright/test`), else BLOCKED.
- **Self-healing** (`heal.mjs`; `config.regression.heal.maxAttempts` default 3, `heal.enabled:false` disables): only when the failing line is `await expect(<locator>).<matcher>()` and the element was *not found*. Alternatives, ranked: role+name, label, test-id, text (name from the inventory item). Each is tried by running a temp copy of the spec where only the locator expression differs (checked: reversing the substitution must give the original byte-for-byte); accepted only if that run passes. Element found but hidden/wrong value, bad status, console errors => real defect, never healed. Every heal is a TECH_DEBT S3 finding with old/new locator. Specs are rewritten only with `--accept-heals` (or `config.regression.acceptHeals`). Limit: one locator per test; `web.gen-regression` regenerates (and wipes) specs each run, so accepted heals last until the next regeneration; fix the inventory selector for a durable change.
- **Cache** (`orchestrator/cache.mjs`, `<target>/.qa-nexus/cache/`): key = adapter id + plugin version + adapter file hash + config slice (run-control keys excluded) + input. Input: working-tree hash (git, excluding `.qa-nexus/`) for `security.static` and `content.spell`; for other adapters `baseUrl`, reused only within `config.cacheTtlMs` (unset = never). Only PASSED results are cached. Hits mark every test `cached:true`. `--no-cache` or `config.cache:false` disables. Not a git repo => static adapters are not cached.
- **Evidence** (`orchestrator/evidence.mjs`): after each run, identical files under `evidence/` become hardlinks (paths unchanged; `evidence-stats.json` has duplicates and savedBytes). `config.evidence {maxAgeDays, maxRuns}` deletes older runs' `evidence/` only (failure traces and videos included); the current run, `config.baselineRun` and `baselines/` are never touched.
- **Gate**: `recurring S0/S1 findings` check (off with `gate.noRecurringS0S1:false`), present once history exists.
- **Report hook**: `deltaSection(runDir)` from `orchestrator/history/post.mjs` returns a markdown "Trends and efficiency" section (coverage/finding/perf deltas, recurring, flaky, healed, cached, evidence saved).
