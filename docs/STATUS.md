# Feature status and acceptance criteria

Single source of truth for what works. Status values: **WORKING** (code + passing test), **IN PROGRESS** (a session/branch is building it), **PLANNED** (not started), **BLOCKED** (needs something outside the repo). Nothing is WORKING without a test or recorded command output (see [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md)).

Delivery order follows the spec: vertical slice first, then platform breadth, then intelligence and enterprise features.

## Phase 1 — vertical slice (discovery → browser test → evidence → verification → coverage → CLI)

| Feature | Status | Acceptance criteria |
|---|---|---|
| Static discovery (stack, routes, APIs, entities, roles, integrations) | WORKING | `qa-nexus discover` emits inventory.json with stable ids; unit tests; 265 APIs / 93 routes on a real NestJS repo |
| Browser crawl + axe + overflow + broken links + console | WORKING | fixture planted defects detected (integration test) |
| Evidence per run (screenshots, strings, results JSON, redaction) | WORKING | per-run dirs; redaction unit tests |
| Consolidation, dedupe, stable DEF ids | WORKING | unit tests |
| Coverage from explicit inventory denominators | WORKING | static + runtime items; untested and blocked listed |
| Quality gate (READY / CONDITIONALLY READY / NOT READY / INSUFFICIENT EVIDENCE) | WORKING | `orchestrator-gate-status.test.mjs` |
| Reports (md, json, csv, junit, html, pdf, allure) + dashboard | WORKING | report-writer test; dashboard served |
| Task engine (pool, retry, timeout, resume) | WORKING | engine unit + CLI e2e tests |
| Claude Code plugin (31 agents, commands, skills, guard hook, MCP) | WORKING | installed at user scope; agents and skills load in a live session |
| Independent defect verification by agent (qa-30) | PLANNED to verify live | a live `/qa-nexus:qa-verify` run marks findings VERIFIED / NOT_REPRODUCED |

## Phase 2 — breadth and open-source product

| Feature | Status | Acceptance criteria |
|---|---|---|
| Role auth, RBAC matrix, visual diff, browser/network matrix, regression test generation | WORKING (Firefox headless crashes on this Mac) | `webgaps-adapters.test.mjs` 6/6 |
| Provider-independent agent runner (Claude Code, Codex, Gemini, Cursor, Ollama, BYO-key HTTP) | IN PROGRESS (core-extensibility) | fake CLI + fake HTTP tests; missing key → BLOCKED |
| Custom agents, skills, third-party adapters, SDK | IN PROGRESS (core-extensibility) | sample extension appears in `plan` |
| npm package, global CLI, Apache-2.0, notices, release-please, community files | IN PROGRESS (packaging-release) | `npm pack` + temp-prefix install runs `doctor` and `init` |
| Example apps on 3 architectures + Nivasto discovery | IN PROGRESS (examples-validation) | docs/VALIDATION.md with measured numbers |
| TypeScript modular monorepo (cli, core, orchestrator, agents, adapters, providers, dashboard, reporting, config, schemas, sdk) | PLANNED (after the in-flight branches merge, as one migration) | `npm run build` + all tests green; each package builds and has its own tests |
| Onboarding modes: URL-only, local repo, GitHub repo, Android, iOS, full-stack, API-only, multi-service | PARTIAL (local repo, URL, API, mobile via Maestro) | `qa-nexus test <url|path|github-url>` picks the mode and asks only for missing essentials |
| Profiles smoke, quick, standard, deep, enterprise, diff, security, visual, mobile, custom (agents, tools, time, concurrency, coverage, safety, budget each) | PARTIAL (quick, ui, api, security, perf, mobile, full) | profile schema + one test per profile |
| Mobile (Android emulator / iOS simulator) | PARTIAL | Maestro adapter BLOCKED without device; mobile-mcp connected |

## Phase 3 — intelligence and enterprise

| Feature | Status | Acceptance criteria |
|---|---|---|
| 8 optional agents (test intelligence, change impact, requirements, test data, root cause, AI/LLM QA, localization, flaky) | PLANNED | selected only by capability/profile; plugin validates |
| Candidate tools (promptfoo, schemathesis, pact, stryker, faker, testcontainers, msw, wiremock, lychee, otel) | PLANNED | evaluation doc; adopted ones are optional adapters with tests |
| Quality history: runs, defects fixed/recurring, flaky tests, versions, baselines, coverage/perf deltas, readiness history | PLANNED | history store local; recurrence + flaky detection tests |
| Change impact + diff regression + risk prioritization + dependency map | PLANNED | git diff → affected inventory items → ordered tasks (test) |
| Root cause analysis, synthetic test data, i18n testing, LLM app evaluation | PLANNED | adapter/agent per item with fixture test |
| Bounded self-healing selectors (never weakens assertions) | PLANNED | heal only locator, keep assertion; every heal logged as finding |
| External integrations: GitHub Issues/Actions, Jira, Azure DevOps, Sentry, OpenTelemetry, notifications | PLANNED | dry-run default; writes need explicit config; audit log entry per call |
| Prompt-injection defence, audit log, evidence retention, test-data cleanup, provider data policy | PARTIAL (central policy, audit log, untrusted() fencing, output validator, provider data policy WORKING: `policy-*.test.mjs`; evidence retention and test-data cleanup PLANNED) | untrusted content fenced in prompts; source/screenshots never sent to unapproved provider (test) |
| SBOM, reproducible build, dependency scanning in CI | PLANNED | CycloneDX SBOM in release; lockfile build reproducible |
| Benchmarking methodology | PLANNED | doc + script measuring detection rate on fixtures (no invented numbers) |
| Plain-English test authoring: step list → Playwright spec (`qa-nexus write-test`, `adapters/web/write-test.mjs`) | WORKING | `write-test.test.mjs` 6/6: fixture sign-up steps → spec in `.qa-nexus/tests/` run green by `web.run-regression` (`regression.dir: tests`); `write-test --check` exits 0 (non-zero when only a heal made it pass); bad lists rejected per step; non-allowed hosts (steps and base URL), CSS/XPath, weakened assertions, real emails/secrets/card numbers refused; target-source output refused in AUDIT_ONLY |
| Recorder: codegen recording → step list → spec (`qa-nexus record`, `adapters/web/record.mjs`) | WORKING | `record.test.mjs` 7/7: committed codegen sample for the fixture app converts to role/label steps, runs green through `web.run-regression`; a broken recorded locator (heading recorded as link) is healed by `heal.mjs` (locator only, assertion unchanged, spec not rewritten) and logged as a `Selector healed` finding; CSS/XPath/nth and unknown lines flagged and block the spec; typed email/phone/name/password/card replaced by synthetic placeholders with a warning, and never kept when an assertion, locator or unconverted line repeats it; non-allowed hosts refused (live, saved recording, offsite goto) before codegen starts; launch arguments checked with a stand-in runner |
| `qa-nexus record` interactive codegen launch + `/qa-record` | PARTIAL (not yet run by a person: the codegen UI is never opened in tests) | a person records a flow on a local app, closes the window, and the saved spec passes `write-test --check` |
| `/qa-write-test` scenario → step list via Playwright MCP exploration | PARTIAL (command written, not yet run live in a Claude Code session) | a live run on a local app turns an English scenario into a steps.json whose spec passes `write-test --check` |
