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
| Trace + video per browser failure (`config.evidence.trace|video`: off / on-failure / always; trace on-failure, video off by default) in crawl, interact, matrix, visual, rbac and run-regression; linked from the finding, HTML report and dashboard; pruned by retention | WORKING (backlog item 33, branch `claude/trace-video-09cbbc`) | `failure-capture.test.mjs`: fixture `/` (broken link + console error) keeps `trace.zip` + `.webm` referenced from both findings, `/about` keeps none, retention removes them; `webgaps-adapters.test.mjs`: matrix failing page has a trace and the passing page none, visual and rbac failures have traces; `interact-fixture.test.mjs`: failed interactions carry traces; `advanced-regression.test.mjs`: failed spec carries the runner's trace, none left in the target; `report-writer.test.mjs`: trace linked |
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
