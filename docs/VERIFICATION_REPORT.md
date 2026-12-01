# Verification report

Filled with real command output on 2026-12-02 (IST). Anything not run is marked so. Fixture results prove the tooling works; they say nothing about any real application.

| Item | Value |
|---|---|
| Date | 2026-12-02 |
| Commit (main) | 2bfe5e5 + this report |
| OS | macOS 27.2.1 arm64, 16 GB, 8 CPU |
| Claude Code | 2.1.235 |
| Node | v24.14.1 |

## Plugin

| Check | Command | Result | Evidence |
|---|---|---|---|
| Manifest valid | `claude plugin validate .` | PASS | "✔ Validation passed" |
| Marketplace added | `claude plugin marketplace add ~/Projects/qa-nexus` | PASS | added `qa-nexus-local` (user settings; backup at `~/.claude/settings.json.bak-qa-nexus`) |
| Plugin installed | `claude plugin install qa-nexus@qa-nexus-local` | PASS | `claude plugin list`: v0.1.0, scope user, enabled |
| 31 agents / 21 commands in installed copy | `ls ~/.claude/plugins/cache/qa-nexus-local/qa-nexus/*/{agents,commands}` | PASS | 31 and 21 files |
| Agents/commands visible in a live session | open a new session, type `/qa-nexus:qa-doctor` | NOT VERIFIED | headless `claude -p` check failed: CLI OAuth session expired |
| Plugin MCP servers | `claude mcp list` | PASS | playwright-mcp 0.0.86, chrome-devtools-mcp 1.14.0, mobile-mcp 1.0.21: Connected |
| Hook guard | `node --test tests/unit/hooks-guard.test.mjs` | PASS | 33 tests (blocks rm -rf, DROP/TRUNCATE, force push, hard reset, remote load tests, remote mutating curl) |

## Tools

| Tool | Version | Status |
|---|---|---|
| semgrep | 1.187.0 (brew) | installed, used by security.static |
| trivy | 0.76.2 (brew) | installed, used by security.static |
| gitleaks | 8.30.1 | installed |
| k6 | 2.3.0 | installed; adapter SKIPPED unless `allowLoadTest` and local host |
| maestro | 2.11.0 | installed; NOT_APPLICABLE on fixture (no `.maestro` flows) |
| playwright / @axe-core/playwright / cspell | 1.57.0 / 4.11.0 / 9.4.0 | installed (npm) |
| lighthouse | via npx | ran in full profile |
| Browser Use, Stagehand, Midscene | – | BLOCKED: need paid LLM API key + owner approval |
| ZAP, Appium | – | NOT INSTALLED (Docker absent; Maestro covers mobile) |

## Platform tests

| Check | Result | Evidence |
|---|---|---|
| `npm test` (unit + integration) | PASS | 56/56 |
| Fixture: known defects detected (full profile) | 10/10 (one via API only) | broken link 404, overflow at 320px, button spacing, img alt, input label, "Recieve"/"acount", `/api/users` missing key, `/api/admin` no auth (S1), `/api/slow` 1502 ms, console error. The invalid-email form is caught as `POST /api/signup: unexpected status`; the browser form itself is not submitted by any adapter |
| `run --profile quick` on fixture | PASS | 16 findings, coverage 8/32 (25%), gate NOT READY with reasons, 63 report files |
| `run --profile full` on fixture | PASS with expected BLOCKED | 18 findings; web.visual / web.matrix / web.gen-regression BLOCKED "adapter not built" at that commit (gaps stream pending) |
| Gate verdicts | PASS | `tests/unit/orchestrator-gate-status.test.mjs` (READY, CONDITIONALLY READY, NOT READY, INSUFFICIENT EVIDENCE) |
| Resume reruns only non-DONE tasks | PASS | engine + CLI e2e unit tests (stream A) |
| Reports present | PASS | md (full, executive, 8 area reports, register, traceability, coverage, readiness), json, csv, junit.xml, report.html, report.pdf, allure-results/ |
| Dashboard serves | PASS | HTTP 200 on 127.0.0.1:4611; path traversal → 404. UI not inspected visually |
| Secret redaction | PASS | redaction unit tests; gitleaks on repo: only 4 intentional fakes (in `.gitleaksignore`) |
| CI workflows run on GitHub | NOT RUN | workflows pushed; no PR opened yet |
| AI agent tasks executed by Claude | NOT RUN | headless runs mark them SKIPPED by design; needs a live `/qa-nexus:qa-full` |

## Readiness

The deterministic platform (discovery, adapters, findings, coverage, gate, reports, dashboard, plugin install) is working and tested on the fixture. Not yet proven: agents running live in Claude, CI on GitHub, and any run on a real application. See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Live multi-agent run (Priority 1) — 2026-12-02

Run `20261201T203851Z-8ca3` on the fixture app (`tests/fixtures/app`, localhost:4599), profile `quick --agents`. Evidence copied to [docs/evidence/live-agent-run-2026-12-02/](evidence/live-agent-run-2026-12-02/) (state, findings, gate, coverage, each agent's results file).

| Check | Result | Evidence |
|---|---|---|
| Plugin agents discoverable in a live session | PASS | all 31 `qa-nexus:*` agent types and 23 skills listed in the Claude Code desktop session after install |
| Adapter wave (`plan --agents` then `resume`) | PASS | web.crawl 2.4 s, api.contract 1.6 s, security.static 2.6 s; 16 findings |
| Parallel specialists | PASS | qa-05, qa-09, qa-14 and qa-16 ran concurrently (4 = default max) as real subagents; each recorded RUNNING→DONE through `qa-nexus task` and wrote `results/agent.<name>.json` |
| New value from agents | PASS | +12 findings not found by tools: signup accepts anything (qa-14, qa-05), missing CSP/XFO/nosniff and no CSRF (qa-16), 21 px touch targets WCAG 2.5.8 (qa-09), DELETE allowed on /api/health, HTML 404s on /api |
| Independent verification (qa-30) | PASS | reproduced 11/11 S1+S2 from steps alone; 5 duplicates merged into one root cause; 0 false positives among S1/S2 |
| Consolidation of agent output | PASS after fixes | 28 findings → 5 DUPLICATE, 13 VERIFIED; decisions survive re-consolidation (`orchestrator-reclass.test.mjs`) |
| Tools used | PASS | qa-09 used Playwright (screenshot evidence), others curl + file reads; MCP servers connected but agents chose cheaper tools as instructed |
| Measured AI cost | 104,992 subagent tokens total (harness-measured): qa-05 18.2k, qa-09 19.1k, qa-14 18.6k, qa-16 23.4k, qa-30 25.7k. Agent self-reported `--tokens` were estimates (9k each) and undercount ~2× |

Bugs found by this run and fixed on main: resume lost `baseUrl` (plan now snapshots config), report writer crashed on agent results without test ids (`normalizeResult`), verifier DUPLICATE decisions were not applied and invalid agent enums were accepted (consolidate now validates and applies reclassifications), user-wide guard hook blocked `rm -rf` in unrelated projects (now active only in QA workspaces).

Not verified: the `qa-director` agent itself orchestrating subagents. In this run the lead session followed the `qa-orchestration` skill (plan → adapters → ≤4 specialists → verifier → re-consolidate). Claude Code subagents cannot reliably spawn their own subagents, so the director workflow is designed to run in the main session via `/qa-nexus:qa-full`; that command path still needs one recorded live run.

## `/qa-nexus:qa-full` through a live Claude Code session — 2026-12-02

Invoked as the `qa-nexus:qa-full` skill in the Claude Code desktop app against the fixture (localhost:4599), run `20261201T205338Z-39e9`, budget "≤ 8 specialists + verifier, ~200k tokens". Evidence: [docs/evidence/qa-full-run-2026-12-02/](evidence/qa-full-run-2026-12-02/).

| Step | Result |
|---|---|
| `plan --profile full --agents` | 45 tasks: 14 adapters + 31 agent tasks |
| Adapter wave (`resume`) | 11 adapters DONE, 3 SKIPPED with reasons (no roles, no rbac, load test not authorized); 20 findings |
| Director selection | 8 specialists chosen by risk for a web+API app (qa-01, 04, 07, 12, 16, 24, 27, 29); 20 recorded SKIPPED with reason; android/ios SKIPPED "platform not detected" |
| Parallel execution | two waves of 4 concurrent subagents; every task went RUNNING → DONE via `qa-nexus task` and wrote its results file |
| Independent verification (qa-30) | 12/12 S1+S2 reproduced; 25 findings VERIFIED; 10 duplicates merged; 0 false positives |
| Consolidation + reports | 42 findings → 32 open (S1 3, S2 6, S3 16, S4 7); 148 report files |
| Gate / recommendation | **NOT READY**: unauthenticated `/api/admin` (S1, verified); discovery confidence 0.2 (fixture has no source repo). Build check PASSED from qa-29 evidence |
| Measured cost | 185,567 subagent tokens (harness-measured; within the 200k cap): qa-01 20.1k, qa-04 16.4k, qa-07 21.7k, qa-12 21.3k, qa-16 24.3k, qa-24 18.2k, qa-27 19.0k, qa-29 15.6k, qa-30 29.0k. Wall time ≈ 6 min |

Defects in QA Nexus found by this run and fixed on main: plugin agents had no MCP tool access (frontmatter `tools` listed only built-ins; now browser/devtools/mobile tools are granted); gate build check failed on NOT_TESTED build tests (now counts executed tests only); trivy silently produced no output when a host Docker credential helper is configured without Docker (adapter now uses an empty `DOCKER_CONFIG`).

Still open from this run: planner marks android/ios agents PENDING on a web-only stack (director had to skip them; capability-based selection is being built in the profiles branch); the director role is performed by the main session following the skill, not by the `qa-director` subagent.
