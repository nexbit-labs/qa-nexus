# Architecture

QA Nexus = a Claude Code plugin (agents, commands, skills, hooks, MCP config) plus a stdlib-only Node engine. The engine does the deterministic work; Claude agents do judgment work. Per-target data never lives in the plugin.

Everything below is merged on `main`. Per-feature status and acceptance criteria: [STATUS.md](STATUS.md) (single source of truth; this table only maps components).

```
 /qa-nexus:qa-* command ──> qa-director (opus) ──> specialists (<=4 at once)
        │                          │                    │ use MCP (playwright, devtools, mobile) + Bash
        ▼                          ▼                    ▼
   bin/qa-nexus.mjs  ──>  orchestrator (engine, router, budget)  ──>  adapters/<area>/<name>.mjs
   (BUILT)                        │                                         │ (semgrep, trivy, gitleaks, k6, lighthouse, maestro, cspell, axe/playwright)
                                  ▼                                         ▼
                      <target>/.qa-nexus/runs/<runId>/  state.json inventory.json results/*.json
                      findings.json coverage.json gate.json evidence/ reports/
```

## Components

| Component | Path | Status | Role |
|---|---|---|---|
| State + resume | `orchestrator/state.mjs` | BUILT (main) | Atomic JSON state, run dirs, `latestRun` |
| Task engine | `orchestrator/engine.mjs` | BUILT | Dependency-aware pool (default 4), bounded retries, timeout via AbortSignal, failed/blocked deps cascade, resume re-runs only non-DONE |
| Router / profiles | `orchestrator/router.mjs` | BUILT | Profile → task graph (`quick, ui, api, security, perf, mobile, full`); adapters not applicable become SKIPPED with a reason |
| Budget | `orchestrator/budget.mjs` | BUILT | Token tally, warn %, optional hard limit |
| Redaction | `orchestrator/redact.mjs` | BUILT | Masks tokens, passwords, cookies, emails, JWTs, Bearer, API keys |
| Discovery | `orchestrator/discover.mjs` | BUILT | Static scan → `inventory.json` (stack, routes, APIs, entities, roles, integrations, forms) with confidence and an `unreachable` list |
| Findings | `orchestrator/defects.mjs` | BUILT | Fingerprint (sha1 of category+route+normalized title), dedupe keeping the most severe, stable `DEF-NNNN` ids |
| Coverage | `orchestrator/coverage.mjs` | BUILT | Inventory-item coverage from executed tests |
| Gate | `orchestrator/gate.mjs` | BUILT | Checks from `config.gate`; missing evidence fails, not passes |
| Adapters | `adapters/**` | BUILT | `web.crawl` (Playwright + axe + overflow + design consistency), `web.auth`, `content.spell`, `api.contract`, `security.static`, `perf.lighthouse`, `perf.k6`, `mobile.maestro` |
| Reports | `orchestrator/report/index.mjs` | BUILT | md, json, csv, junit.xml, html, pdf (Chrome), allure-results |
| Dashboard | `dashboard/` | BUILT | Local read-only server on 127.0.0.1:4600 |
| CI | `.github/workflows/` | BUILT | `qa-pr`, `qa-scheduled`, `qa-release-gate` |
| Plugin | `.claude-plugin/`, `agents/`, `commands/`, `skills/`, `hooks/`, `.mcp.json` | BUILT | 31 agents, 22 commands, 3 skills, Bash guard hook, 3 MCP servers |
| CLI | `bin/qa-nexus.mjs` | BUILT | `doctor, init, discover, plan, run, resume, verify, report, gate, dashboard, task, tools`; commands and CI call it |
| Web gap adapters | `adapters/web/{auth,visual,matrix,rbac,gen-regression}.mjs` | BUILT | Role login to Playwright storageState; visual baseline diff; browser × network matrix (incl. offline); role × route access matrix; generated Playwright regression specs in `.qa-nexus/regression/` |
| Fixture app | `tests/fixtures/app/` | BUILT | Tiny server with 10 known defects (`KNOWN_DEFECTS.md`) for end-to-end proof |

## Run flow

1. Preflight (tools, config). 2. Discover → `inventory.json`. 3. Plan: router builds the task graph for the profile. 4. Adapter wave: engine runs deterministic adapters, each writing `results/<adapter>.json` (BLOCKED with a precise blocker if a tool is missing). 5. Agent waves (max 4 concurrent) interpret results and explore. 6. `qa-30` verifies. 7. Consolidate → `findings.json`. 8. Coverage → `coverage.json`. 9. Gate → `gate.json`. 10. Reports. Resume loads `state.json`, resets RUNNING to PENDING, reruns only non-DONE tasks whose deps are DONE.

## Contracts

Task statuses `PENDING|RUNNING|DONE|FAILED|BLOCKED|SKIPPED`; test statuses `PASSED|FAILED|BLOCKED|SKIPPED|NOT_TESTED|NOT_APPLICABLE`; severity S0–S4, priority P0–P3. Full schemas are in `docs/CONTRACTS.md` (owned by the lead).

## Design choices

- Deterministic first: AI only where tools cannot decide (design, business logic, verification).
- Honest by construction: BLOCKED/SKIPPED/NOT_TESTED stay visible in coverage and the gate; no evidence means no pass.
- Isolation: plugin is read-only reusable code; each target gets its own `.qa-nexus/`.
- Lean: core uses Node stdlib only; heavy tools are optional and detected, never assumed.
