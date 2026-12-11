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
- `web.location` (backlog item 6): pages that ask for location or show a map. Granted at a fixed synthetic coordinate (is it used?), denied and timeout stubbed in-page (fallback or spinner forever?), tile/SDK requests aborted (error state or empty box?), address autocomplete by keyboard only. Forms never submit; locate buttons clicked only when policy allows mutation. Runs in `visual`, `deep`, `enterprise`; read by qa-23. Fixture `/geo/stores` (KNOWN_DEFECTS 20-24) and `/geo/stores-ok`.
- Fixed: static discovery found 0 routes/APIs in monorepos whose native apps hold 80k+ build files (file cap hit before the sources); `security.static` read `node_modules` and build output with gitleaks (10+ min) and left tools running after a timeout; a timed-out adapter was retried (3x the wait); `web.visual` / `web.gen-regression` found no routes when only the crawl knew them.

### UX friction (branch `feat/ux-friction`, backlog #1)
- `ux.friction` adapter (`adapters/ux/friction.mjs`, profile `visual`/`ui`, feeds qa-08): per-form fields, required, clicks, keystrokes, screens and estimated seconds; per-journey totals from `config.ux.journeys`.
- Flags the same value asked twice (form or journey), city/state typed although the PIN code gives them, "use my current location" followed by a typed address (clicks the control with synthetic coordinates, local/allowed hosts only), a signed-in user re-asked for profile data (needs `web.auth` state), and input-assist gaps (autocomplete, tel/numeric keyboards, `one-time-code`, country default, saved addresses, current location).
- New finding category `friction` (schema, report area ui-ux, provider prompt); findings are PRODUCT_IMPROVEMENT and never fail the adapter on their own. Time estimates use fixed per-field constants, not measurements.
- Fixture app: `/address` and `/contact` with planted friction (KNOWN_DEFECTS 11-12).

### Verification (branch `feat/verify-existing`, backlog #5)
- Fixed: findings consolidation dropped the verifier's verdicts (qa-30 VERIFIED stayed UNVERIFIED, severity could only rise, classification upgrades lost); the verifier's copy now wins on verification, severity, priority, confidence and classification, keeps the original category and merges evidence.
- Fixed: qa-30 prompt filed every verified finding under category `regression`; it now keeps the original category and fingerprint.
- Fixed: the CLI start-hint test assumed nothing listens on port 3000.
- Recorded test, smoke, plugin-validate and live qa-30 results in docs/STATUS.md.

### Requirements to test cases and RTM (branch `feat/requirements-rtm`, backlog #2)
- `qa-nexus requirements add <file|url>`: PDF (Flate streams, object streams, ToUnicode fonts; no OCR), DOCX, XLSX, HTML/Markdown (Confluence/Notion exports), ZIP of those, http(s) URL through the policy layer. Extracts ids, must/shall/should statements, user stories, Given/When/Then with source page/line; stable ids, re-adding is a no-op; vague requirements are marked unspecified.
- Manual test cases per requirement (positive, negative with synthetic data, boundaries from numbers such as "at most 10 minutes" and "6-digit"); exports CSV, XLSX, TestRail, Zephyr Scale, Xray (`requirements cases --format`).
- RTM (`requirements rtm --format md|csv|xlsx|json`): requirement -> linked screens/items -> cases and their results -> defects, status covered / partial / not implemented / unspecified; traceability now also matches pages the crawl reached; not-implemented requirements become MISSING_FEATURE findings.
- `/qa-requirements` command; qa-33 uses the CLI readers and refines cases. Sample PRD `examples/requirements/fixture-shop-prd.pdf` (regenerate with `scripts/make-sample-prd.mjs`).

### Manual testing mode (branch `feat/manual-mode`, backlog #3, on top of #2)
- `qa-nexus manual start [--filter]`, `next`, `record <case> pass|fail|blocked|skip [--note] [--screenshot] [--severity]`, `status`; `/qa-manual` walks a person through the checklist.
- Results go to `results/manual.json`: each case is a `case` coverage item, each failure a CONFIRMED_DEFECT finding (screenshot copied to `evidence/manual/`, note redacted), and the RTM shows each case's result. Screenshots are stored as they are: synthetic data only.

### Form edge inputs (branch `claude/form-edge-inputs-d4bb64`)
- `web.forms` adapter (deps `web.crawl`, every-adapter profiles): per field empty, whitespace-only, maxlength+1, Unicode/emoji, RTL, leading zeros/negative/decimal, past/future dates, invalid email/mobile, malformed PIN code/PAN/GSTIN/IFSC, SQL/XSS-looking strings (local hosts only). Compares the client verdict with the server's (replaying the learned request), checks the error sits next to the field and typed input survives, and flags double submit and reload/back re-submission. Submits only on local or `config.allowMutations` hosts; elsewhere native validation only.
- Fixture app: `/details` and `/shipping` forms with planted defects 13-18 (`tests/fixtures/app/KNOWN_DEFECTS.md`); test `tests/unit/forms-adapter.test.mjs`.

### OTP/auth/session UX (backlog item 7)
- `web.authux` adapter (standard profile, feeds qa-17): static OTP/password field checks always; live wrong/expired/throttled OTP and logout/return-URL/remember-me checks only with `config.roles` on a local or `allowMutations` host, else NOT_TESTED. `config.authux` keys in CONFIGURATION.md; fixture defects 30-39 under `/ax` (good twin `/ax-ok`). `web.auth` exports its login steps as `login()`.

### UI states (branch `claude/ui-states-6e6b4d`)
- `web.states` adapter (deps `web.crawl`; `visual` profile and every-adapter profiles; read by qa-07): finds each page's JSON GET calls, then answers them via `page.route` with no items, a delay, HTTP 500, a network failure and very long data, and reports blank/`undefined` empty states, missing loading feedback (ms to first indicator), missing error message or retry, raw stack/JSON, uncaught errors and overflow. Read-only: only GET responses are replaced; other requests go through the policy guard.
- Fixture app: `/items` (planted defects 40-44) and `/items-ok` (handles every state) on `/api/items`; test `tests/unit/web-states.test.mjs`.

### Plain-English test authoring (backlog item 25)
- `/qa-write-test "<scenario>"`: Claude explores the live app with the Playwright MCP and writes a step list (role/label locators); `qa-nexus write-test --steps <file> [--check]` validates it and emits a Playwright spec into `<target>/.qa-nexus/tests/`. Deterministic, stdlib only, no LLM call in the engine.
- Validation: allowed actions and ARIA roles only, no CSS/XPath, first step `goto`, last step an assertion, no `not`/`soft`/`timeout` options, hosts checked against `allowedHosts`, synthetic data or `{env}` for credentials (real emails, secret literals and card-like numbers refused), output outside `.qa-nexus/` only where the policy allows writes.
- `web.run-regression` takes `config.regression.dir` (default `regression`), so authored specs run through the same runner, retry and locator healing.

### Recorder (backlog item 26)
- `/qa-record` and `qa-nexus record [--base-url URL] [--name NAME] [--from FILE]`: launches the pinned `playwright codegen` on an allowed host, converts the recording into the `write-test` step list and spec in `<target>/.qa-nexus/tests/`, so recorded tests use the same runner and bounded healing.
- Conversion keeps role/label/placeholder/test-id locators, drops codegen's focus click before a fill, flags CSS/XPath/nth locators and unconvertible lines (spec not written until fixed), and replaces typed values that look like personal data with synthetic placeholders (warning names the step, never the value). The raw recording is deleted.
- `heal.mjs`: with no inventory item, a locator's own role name / label / placeholder text seeds the alternatives, so recorded and authored specs can heal too.

### Failure evidence: trace + video (branch `claude/trace-video-09cbbc`, backlog item 33)
- `config.evidence.trace` / `config.evidence.video` (`off` | `on-failure` | `always`; defaults trace `on-failure`, video `off`), applied in `guardedContext` so every browser adapter gets it. A page whose checks fail keeps `evidence/web/capture/<name>.trace.zip` (+ `.webm`), listed in its findings' and failed tests' `evidence`; passing pages keep nothing (recorded, then dropped). Crawl captures on functional/responsive failures only (axe and spacing findings already carry the HTML); login pages are never captured (the trace would hold the typed password).
- `web.crawl` and `web.interact` now use `guardedContext`. Interact gains the safety policy's route guard: its own GET-only route now calls `fallback()` instead of `continue()`, so a host outside `allowedHosts` is no longer loaded (it was before). `web.gen-regression` writes `trace`/`video` into the generated Playwright config; `web.run-regression` copies the runner's trace/video of failed and flaky specs into the run and deletes the runner's `regression/.results` copies.
- HTML report links traces/videos; dashboard has a "Failure traces and video" panel (inline video, trace download) and serves `.zip`/`.webm`. Traces are unredacted: chmod 600, run dir only, pruned with `evidence/` by retention (docs/SECURITY_POLICY.md).

### AI visual comparison (item 27, branch `claude/ai-visual-be2f2c`)
- `web.visual`: a failed compare writes `evidence/web.visual/<route>-<vw>.{baseline,actual,diff}.png` + `.summary.json` (changed regions as boxes with page share). Regions come from 8px dirty cells, 8-connected; a page-size change adds a strip region.
- Deterministic pre-triage per region: missing/added element, layout shift (incl. a moved element's gone/new pair), color/style (same shape), dynamic content (small, changed in place). Labels go into the finding title/description.
- qa-11 gets a "Visual diffs to judge" block in its prompt (`prompt.mjs`); every `agent.qa-11` result is capped to SUSPECTED_DEFECT, confidence <= 0.6, UNVERIFIED in `consolidate()` (provider and subagent runs alike); only qa-30's decision lifts it.
- `config.visual.update` keeps the replaced baseline as `<name>.previous.png` in evidence. Evidence names no longer contain `@` (the redactor blanked `x@375.png` as an email).
- Fixture `/visual?regress=1` (unlinked) plants KNOWN_DEFECTS 50-52: moved button, banner colour, missing element.

### Planned
- Result caching, AI step in CI. See docs/STATUS.md.
