# Reporting guide

Reports are generated from a run directory by `writeReports(runDir)` (`orchestrator/report/index.mjs`, reports branch, committed with a unit test). Command: `/qa-nexus:qa-report`. Output: `<target>/.qa-nexus/runs/<runId>/reports/`. All text is redacted on write.

## Files

| File | Content |
|---|---|
| `executive-summary.md` | Gate status with reasons, test and defect counts, top 5 defects, dimensions not run |
| `full-report.md` | Coverage with formula, open defects, blocked/untested, area index |
| `functional.md`, `ui-ux.md`, `accessibility.md`, `content.md`, `api.md`, `security.md`, `performance.md`, `mobile.md` | Per-area reports from finding categories (see below); "NOT RUN" when no tests in that area |
| `defect-register.csv` / `.md` | Every finding: id, severity, priority, class, category, route, status, verification, remediation |
| `traceability.md` | Inventory item → tests → findings |
| `coverage-matrix.md` | Coverage by dimension and findings by platform |
| `production-readiness.md` | Criteria table and blocked areas |
| `report.html` | Single-file report with embedded evidence |
| `report.pdf` | Via headless Chrome when available; otherwise the JSON notes why it is missing |
| `junit.xml` | One testcase per test; FAILED as failure, BLOCKED/SKIPPED as skipped |
| `report.json` | Machine-readable summary |
| `allure-results/` | Input for the Allure CLI (not installed here) |

Area → categories: functional (functional, business-logic, regression, build, integration, code-quality); ui-ux (ui, ux, responsive, visual, design-consistency, cross-browser); accessibility; content; api (api, database); security (security, auth); performance (performance, load, network, reliability); mobile (android, ios, device).

## Release status

`READY`, `CONDITIONALLY READY` (open S2), `NOT READY` (open S0/S1), `INSUFFICIENT EVIDENCE` (no tests executed). Every status lists reasons. The report writer's status and the engine's configurable gate (`gate.json`, thresholds from `config.gate`) are separate calculations; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Scores

No opaque scores. Coverage = executed (PASSED+FAILED) ÷ tests in the dimension excluding NOT_APPLICABLE; the formula is printed in the report. See [COVERAGE_STANDARD.md](COVERAGE_STANDARD.md).

## Dashboard

`npm run dashboard` (starts `dashboard/server.mjs`, GET-only, 127.0.0.1, default port 4600; `--target <dir> --port <n>`). It reads `<target>/.qa-nexus/runs/*`: overview, gate, severity, filterable defect list, evidence images, run history. The `bin/qa-nexus.mjs dashboard` wrapper that `npm run dashboard` currently points to is planned; until then run `node dashboard/server.mjs --target <dir>`.
