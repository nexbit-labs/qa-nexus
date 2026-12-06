# Changelog

All notable changes. Format: Keep a Changelog; versions follow `package.json`.

## [Unreleased] - 0.1.0

### Added (on `main`)
- Orchestrator: state with atomic writes and resume, dependency-aware task engine (pool, retries, timeout), profile router, token budget, redaction, static discovery to `inventory.json`, findings consolidation and dedupe, coverage, release gate.
- Unit tests for the above (`node --test`).

### In progress on feature branches (since merged to `main`)
- Adapters: web crawl (Playwright + axe), content spell, API contract, static security, Lighthouse, k6, Maestro; fixture app with 10 known defects.
- Plugin: manifest, local marketplace, 31 agents, 21 commands, 3 skills, AUDIT_ONLY Bash guard hook, `.mcp.json`.
- Reports (md, json, csv, junit, html, pdf, allure-results), local dashboard, three GitHub workflows.
- Docs, examples, Apache-2.0 license.

### Nivasto full run (branch `feat/nivasto-full-run`)
- Multi-app targets: `config.apps` + `qa-nexus run --app <name|all>`, `config.apiUrl`, per-app `dir` for route-based adapters.
- OpenAPI discovery (`orchestrator/openapi.mjs`): repo files and well-known URLs (NestJS `/docs-json`); `api.contract` derives checks from it when there is no `contracts.json`; `api.schemathesis` uses it and collapses app-wide repeats into one finding.
- Expo apps: `inventory.json -> mobileApps` (bundle ids, `.maestro` flows); `mobile.maestro` finds flows under `apps/*/.maestro`.
- Run identity: `run` prints what answers at each base URL and skips an app whose home page does not match `config.apps[].expect` (on the pilot, port 3000 served an unrelated app).
- i18n: locale folders anywhere in a monorepo, compared per folder; `<ns>.<lang>.json` grouped by language; `config.i18n.languages` reports a missing language; English-as-key dictionaries are not "raw keys"; the pseudo-locale probe skips visually hidden elements (sr-only skip links).
- Contracts derived from OpenAPI skip webhook receivers and report a 400/422 on a "no input" GET as a spec gap (S3); a configured spec (YAML included) is never overridden by discovery.
- `mobile.maestro`: flows in each app's `config.yaml` order, `config.mobile.{app,flows,env}`, stop after the first failure; refuses an iOS app whose embedded bundle calls a host outside `allowedHosts` (on the pilot, the installed resident build called production); failure messages keep whole lines and drop JVM warnings.
- `security.static`: semgrep and trivy skip build output (`.next`, `.expo`, `build-*`, ...). Pilot results: `docs/NIVASTO_PILOT.md`.
- Fixed: static discovery found 0 routes/APIs in monorepos whose native apps hold 80k+ build files (file cap hit before the sources); `security.static` read `node_modules` and build output with gitleaks (10+ min) and left tools running after a timeout; a timed-out adapter was retried (3x the wait); `web.visual` / `web.gen-regression` found no routes when only the crawl knew them.

### Requirements to test cases and RTM (branch `feat/requirements-rtm`, backlog #2)
- `qa-nexus requirements add <file|url>`: PDF (Flate streams, object streams, ToUnicode fonts; no OCR), DOCX, XLSX, HTML/Markdown (Confluence/Notion exports), ZIP of those, http(s) URL through the policy layer. Extracts ids, must/shall/should statements, user stories, Given/When/Then with source page/line; stable ids, re-adding is a no-op; vague requirements are marked unspecified.
- Manual test cases per requirement (positive, negative with synthetic data, boundaries from numbers such as "at most 10 minutes" and "6-digit"); exports CSV, XLSX, TestRail, Zephyr Scale, Xray (`requirements cases --format`).
- RTM (`requirements rtm --format md|csv|xlsx|json`): requirement -> linked screens/items -> cases and their results -> defects, status covered / partial / not implemented / unspecified; traceability now also matches pages the crawl reached; not-implemented requirements become MISSING_FEATURE findings.
- `/qa-requirements` command; qa-33 uses the CLI readers and refines cases. Sample PRD `examples/requirements/fixture-shop-prd.pdf` (regenerate with `scripts/make-sample-prd.mjs`).

### Manual testing mode (branch `feat/manual-mode`, backlog #3, on top of #2)
- `qa-nexus manual start [--filter]`, `next`, `record <case> pass|fail|blocked|skip [--note] [--screenshot] [--severity]`, `status`; `/qa-manual` walks a person through the checklist.
- Results go to `results/manual.json`: each case is a `case` coverage item, each failure a CONFIRMED_DEFECT finding (screenshot copied to `evidence/manual/`, note redacted), and the RTM shows each case's result. Screenshots are stored as they are: synthetic data only.

### Planned
- Result caching, AI step in CI. See docs/STATUS.md.
