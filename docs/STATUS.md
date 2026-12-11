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
| Independent defect verification by agent (qa-30) | WORKING | live qa-30 run on the fixture app (2026-12-06) reproduced 18/18 findings; `resume` keeps its verdicts (VERIFIED, severity down as well as up, original category) - `orchestrator-reclass.test.mjs` |

## Phase 2 — breadth and open-source product

| Feature | Status | Acceptance criteria |
|---|---|---|
| Role auth, RBAC matrix, visual diff, browser/network matrix, regression test generation | WORKING (Firefox headless crashes on this Mac) | `webgaps-adapters.test.mjs` 6/6 |
| Location/maps flows (`web.location`): geolocation granted/denied/timeout, map tile/SDK failure, keyboard address autocomplete | WORKING (fixture-verified; not run against a real Google/Mapbox/Leaflet SDK) | `web-location.test.mjs` 2/2: KNOWN_DEFECTS 20-24 found on `/geo/stores`, zero findings on `/geo/stores-ok` |
| OTP/auth/session UX (`web.authux`): OTP autofill/keyboard, split-box paste + auto-advance, resend cooldown, wrong/expired/throttled OTP, password paste/toggle/autocomplete, logout, return URL, remember me | WORKING (fixture only; live checks need `config.roles` + a mutation-allowed host) | `web-authux.test.mjs` 4/4: KNOWN_DEFECTS 30-39 found on `/ax`, none on `/ax-ok`, live checks NOT_TESTED without roles, BLOCKED (static kept) when a live block throws |
| Trace + video per browser failure (`config.evidence.trace|video`: off / on-failure / always; trace on-failure, video off by default) in crawl, interact, matrix, visual, rbac and run-regression; linked from the finding, HTML report and dashboard; pruned by retention | WORKING (backlog item 33, branch `claude/trace-video-09cbbc`) | `failure-capture.test.mjs`: fixture `/` (broken link + console error) keeps `trace.zip` + `.webm` referenced from both findings, `/about` keeps none, retention removes them; `webgaps-adapters.test.mjs`: matrix failing page has a trace and the passing page none, visual and rbac failures have traces; `interact-fixture.test.mjs`: failed interactions carry traces; `advanced-regression.test.mjs`: failed spec carries the runner's trace, none left in the target; `report-writer.test.mjs`: trace linked |
| Provider-independent agent runner (Claude Code, Codex, Gemini, Cursor, Ollama, BYO-key HTTP) | IN PROGRESS (core-extensibility) | fake CLI + fake HTTP tests; missing key → BLOCKED |
| Custom agents, skills, third-party adapters, SDK | IN PROGRESS (core-extensibility) | sample extension appears in `plan` |
| npm package, global CLI, Apache-2.0, notices, release-please, community files | IN PROGRESS (packaging-release) | `npm pack` + temp-prefix install runs `doctor` and `init` |
| Example apps on 3 architectures + Nivasto discovery | IN PROGRESS (examples-validation) | docs/VALIDATION.md with measured numbers |
| TypeScript modular monorepo (cli, core, orchestrator, agents, adapters, providers, dashboard, reporting, config, schemas, sdk) | PLANNED (after the in-flight branches merge, as one migration) | `npm run build` + all tests green; each package builds and has its own tests |
| Onboarding modes: URL-only, local repo, GitHub repo, Android, iOS, full-stack, API-only, multi-service | PARTIAL (local repo, URL, API, mobile via Maestro) | `qa-nexus test <url|path|github-url>` picks the mode and asks only for missing essentials |
| Profiles smoke, quick, standard, deep, enterprise, diff, security, visual, mobile, custom (agents, tools, time, concurrency, coverage, safety, budget each) | PARTIAL (quick, ui, api, security, perf, mobile, full) | profile schema + one test per profile |
| Form validation / edge inputs (`web.forms`): empty, whitespace, maxlength+1, Unicode, RTL, numbers, dates, email/phone, PIN code/PAN/GSTIN/IFSC, SQL/XSS-looking (local only); client vs server verdict, error next to field, input kept, double submit, reload/back after submit | WORKING (branch `claude/form-edge-inputs-d4bb64`) | `node --test tests/unit/forms-adapter.test.mjs` 3/3: fixture defects 13-18 detected; non-local host submits nothing |
| UI states (`web.states`): per data-driven page, intercept its JSON GETs and force empty (no items), loading (delayed), error (500 and network failure) and long data (300-char strings, 200 items); checks empty message, time to loading feedback, error message + retry, raw stack/JSON, uncaught errors, overflow at 375px | WORKING (branch `claude/ui-states-6e6b4d`) | `node --test tests/unit/web-states.test.mjs` 1/1: fixture defects 40-44 on `/items` found, 0 findings on `/items-ok`, `/` NOT_APPLICABLE |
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

## Feature backlog (2026-12 build)

| Feature | Status | Acceptance criteria |
|---|---|---|
| #1 UX friction + redundant-input detection (`ux.friction`) | WORKING (anonymous checks); signed-in re-ask / saved-address PARTIAL (logic unit-tested, not yet run against a real signed-in session) | `ux-friction.test.mjs`: fixture `/address` (location then typed address, city/state not derived from PIN code, no autocomplete) and `/contact` (phone asked twice) detected as `friction` PRODUCT_IMPROVEMENT findings with "removes N fields / ~S s" estimates; per-form and per-journey metrics in `meta` |

## Backlog #5 verification (2026-12-06, branch `feat/verify-existing`)

| Check | Result |
|---|---|
| `npm ci` then `node --test tests/unit/*.test.mjs` | 199 pass, 0 fail, 1 skipped (faker: optional `@faker-js/faker` not in package.json). web.auth, web.rbac, run-regression heal and providers pass once dependencies are installed |
| Smoke (`tests/smoke`) | 7/7 (npm pack, temp-prefix install, doctor, init, subpath imports) |
| Integration (excluding `mobile-*`) | 11/11 after the maestro no-flows fix (923a359). `mobile-maestro.test.mjs` NOT RUN locally (simulator busy with the pilot); skipped in CI (maestro not installed) |
| `claude plugin validate .` | passed |
| CLI `run --profile standard` on the fixture app | all 10 planted defects found; gate NOT READY |
| Live agent run | qa-30 only (one agent, local fixture). Full director run with specialists: NOT RUN yet |
| CI workflows on GitHub | `ci` run 47655400433 (workflow_dispatch, 2026-12-06): all 7 jobs green - unit and smoke on ubuntu (node 20/22/24), macOS and Windows; integration on ubuntu; package; gate-enforcement. (First run 47653604833 was red on the mobile.maestro no-flows regression, fixed by 923a359.) `qa-pr`, `qa-release-gate`, `qa-scheduled`, `release` not run |
| Windows | unit + smoke pass on `windows-latest` (node 22) in CI; integration is Linux-only by design; no live Windows run of adapters |
| #2 Requirements doc -> test cases -> RTM (`qa-nexus requirements add|list|cases|rtm`, `/qa-requirements`, qa-33) | WORKING for PDF (text layer), DOCX, HTML/Markdown, ZIP exports, URL (GET), case generation, CSV/XLSX export and the RTM; PARTIAL: TestRail/Zephyr Scale/Xray CSV layouts not yet imported into a live instance (headers not checked against vendor docs), XLSX read/write only checked by our own reader and zip parser (not opened in Excel/LibreOffice), scanned PDFs (no OCR), Confluence/Notion pages behind sign-in (use their exports) | `requirements.test.mjs` 6/6: `examples/requirements/fixture-shop-prd.pdf` (Chromium-written) yields 6 requirements and 15 cases; against the fixture app the RTM marks FR-3 (password reset) and the order-history story *not implemented*, NFR-1 *unspecified*, FR-1/2/4 linked to real screens; `requirements rtm` writes MISSING_FEATURE findings; a manual result on a case id shows in the RTM |
| #3 Manual testing mode (`qa-nexus manual start|next|record|status`, `/qa-manual`) | WORKING (CLI + results flow); the guided `/qa-manual` conversation is PARTIAL until a person runs it live | `manual.test.mjs`: checklist from the sample PRD's 15 cases; pass / fail (note + screenshot + severity) / blocked (note required); failure becomes a CONFIRMED_DEFECT finding with steps, expected, actual and the screenshot as evidence; notes redacted; cases are `case` coverage items (not-run cases hold coverage down and fail a `minCoveragePct` gate); the RTM shows each case's result |

| Plain-English test authoring: step list → Playwright spec (`qa-nexus write-test`, `adapters/web/write-test.mjs`) | WORKING | `write-test.test.mjs` 6/6: fixture sign-up steps → spec in `.qa-nexus/tests/` run green by `web.run-regression` (`regression.dir: tests`); `write-test --check` exits 0 (non-zero when only a heal made it pass); bad lists rejected per step; non-allowed hosts (steps and base URL), CSS/XPath, weakened assertions, real emails/secrets/card numbers refused; target-source output refused in AUDIT_ONLY |
| Recorder: codegen recording → step list → spec (`qa-nexus record`, `adapters/web/record.mjs`) | WORKING | `record.test.mjs` 7/7: committed codegen sample for the fixture app converts to role/label steps, runs green through `web.run-regression`; a broken recorded locator (heading recorded as link) is healed by `heal.mjs` (locator only, assertion unchanged, spec not rewritten) and logged as a `Selector healed` finding; CSS/XPath/nth and unknown lines flagged and block the spec; typed email/phone/name/password/card replaced by synthetic placeholders with a warning, and never kept when an assertion, locator or unconverted line repeats it; non-allowed hosts refused (live, saved recording, offsite goto) before codegen starts; launch arguments checked with a stand-in runner |
| `qa-nexus record` interactive codegen launch + `/qa-record` | PARTIAL (not yet run by a person: the codegen UI is never opened in tests) | a person records a flow on a local app, closes the window, and the saved spec passes `write-test --check` |
| `/qa-write-test` scenario → step list via Playwright MCP exploration | PARTIAL (command written, not yet run live in a Claude Code session) | a live run on a local app turns an English scenario into a steps.json whose spec passes `write-test --check` |
| AI visual comparison (item 27): diff regions, deterministic pre-triage, evidence triplet, qa-11 verdict | PARTIAL (regions + labels + triplet WORKING: `web-visual-ai.test.mjs` 5/5, incl. fixture `/visual?regress=1` defects 50-52 labelled layout shift / color/style / missing/added by a real Playwright run; qa-11 prompt handoff tested with a mock provider; confidence cap enforced in consolidation for provider and subagent runs; through `agents run` the claude-code provider gets text summaries only (no Read unless ai.dataPolicy allows source), so image viewing needs qa-11 as a subagent; live AI triage not yet run) | failed compare writes baseline/actual/diff PNG + `.summary.json`; qa-11 findings SUSPECTED_DEFECT, confidence <= 0.6, UNVERIFIED |
