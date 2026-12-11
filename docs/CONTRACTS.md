# QA Nexus internal contracts (all parallel workstreams MUST follow)

Runtime: Node >= 20, ESM (`.mjs`), stdlib only in core. Optional deps (already in package.json): `playwright`, `@axe-core/playwright`, `cspell`. Tests: `node:test` + `node:assert`.

## Directories and ownership
| Path | Owner stream |
|---|---|
| `orchestrator/*.mjs`, `bin/`, `tests/unit/orchestrator-*.test.mjs` | A core |
| `adapters/**`, `tests/fixtures/**`, `tests/integration/**` | B adapters |
| `.claude-plugin/`, `agents/`, `commands/`, `skills/`, `hooks/`, `.mcp.json`, `CLAUDE.md`, `tests/unit/hooks-*.test.mjs` | C plugin |
| `orchestrator/report/**`, `dashboard/**`, `.github/**`, `tests/unit/report-*.test.mjs` | D reports |
| `docs/`, `config/`, `schemas/`, README, PROGRESS.md | lead (main session) |
Never edit another stream's paths. If you need a change there, note it in your final report.

## Per-target workspace (never inside the plugin)
`<target>/.qa-nexus/config.json` (copied from `config/default.json`), `<target>/.qa-nexus/runs/<runId>/`:
- `state.json` — run state (below)
- `inventory.json` — discovery output (below)
- `results/<adapter>.json` — one file per adapter execution (below)
- `findings.json` — consolidated, deduped findings array
- `coverage.json`, `gate.json`
- `evidence/<adapter>/...` — screenshots, logs, traces (paths stored relative to run dir)
- `evidence/web/capture/<name>.trace.zip|.webm` — Playwright trace/video of a failed browser check (`config.evidence.trace|video`); listed in that finding's (and failed test's) `evidence`. Not redactable: holds cookies, headers and request bodies; chmod 600, never leaves the run dir, pruned with `evidence/` by retention
- `reports/` — md, json, csv, junit.xml, html, allure-results/

## state.json
```json
{ "runId": "...", "target": "/abs/path", "mode": "AUDIT_ONLY", "profile": "full|quick|ui|...",
  "baseUrl": "http://localhost:3000|null", "createdAt": "ISO", "updatedAt": "ISO",
  "tasks": [ { "id": "web.crawl", "kind": "adapter|agent|engine", "deps": ["discover"],
     "agent": "qa-07-ui-design-auditor|null", "status": "PENDING|RUNNING|DONE|FAILED|BLOCKED|SKIPPED",
     "attempts": 0, "startedAt": null, "finishedAt": null, "durationMs": null,
     "blocker": null, "output": "results/web.json|null", "tokens": null } ],
  "budget": { "maxTokens": null, "usedTokens": 0 } }
```
Resume = load state, reset RUNNING->PENDING, run only non-DONE tasks whose deps are DONE.

## inventory.json
```json
{ "stack": { "languages": [], "frameworks": [], "platforms": ["web","android","ios","api"], "packageManagers": [] },
  "confidence": 0.0,
  "items": [ { "id": "ROUTE-001", "type": "route|page|api|entity|integration|role|form|button|link|input|text|state|device|browser|journey",
               "name": "/login", "source": "src/app/login/page.tsx:1|runtime", "meta": {} } ],
  "unreachable": [ { "what": "...", "reason": "..." } ] }
```
IDs: `<TYPE>-<NNN>` zero padded, stable ordering (sorted by source then name).

## results/<adapter>.json (every adapter writes exactly this)
```json
{ "adapter": "web.crawl", "tool": "playwright", "toolVersion": "1.57.0", "status": "PASSED|FAILED|BLOCKED|SKIPPED",
  "blocker": null, "startedAt": "ISO", "durationMs": 0,
  "tests": [ { "id": "web.a11y.ROUTE-001.1280", "itemId": "ROUTE-001", "category": "accessibility", "status": "PASSED|FAILED|BLOCKED|SKIPPED|NOT_TESTED|NOT_APPLICABLE", "durationMs": 0, "message": "" } ],
  "findings": [ /* Finding objects */ ] }
```
Adapter CLI: `node adapters/<area>/<name>.mjs --run-dir <dir> [--base-url URL] [--target DIR] [--config FILE]`. Exit 0 even on FAILED tests; nonzero only on adapter crash. If a tool is missing -> status BLOCKED with blocker "tool X not installed: <install cmd>". Adapters must also export `async function run({runDir, baseUrl, target, config})` returning the result object (and writing it).

## Finding (schemas/finding.schema.json)
Fields: `id` (DEF-NNNN assigned at consolidation; adapters may leave null), `fingerprint` (sha1 of category+route+title-normalized), `title`, `description`, `category` (functional|business-logic|ui|ux|accessibility|responsive|visual|content|design-consistency|friction|api|database|security|auth|integration|code-quality|android|ios|cross-browser|device|performance|load|network|reliability|regression|build), `classification` (CONFIRMED_DEFECT|SUSPECTED_DEFECT|PRODUCT_IMPROVEMENT|MISSING_FEATURE|DESIGN_RECOMMENDATION|TECH_DEBT|FALSE_POSITIVE|DUPLICATE|BLOCKED_VERIFICATION), `severity` (S0..S4), `priority` (P0..P3), `confidence` (0..1), `verification` (UNVERIFIED|VERIFIED|NOT_REPRODUCED), `route`, `feature`, `platform`, `role`, `preconditions`, `steps` [], `expected`, `actual`, `evidence` [relative paths], `sourceFiles` [], `rootCause`, `impact`, `remediation`, `reportedBy`, `verifiedBy`, `duplicates` [], `status` (OPEN|FIXED|WONTFIX).
Deterministic tool findings start as SUSPECTED_DEFECT/UNVERIFIED unless the tool result is itself proof (e.g. HTTP 404 on a link, axe violation) -> CONFIRMED_DEFECT with confidence >= 0.9.

## Module exports (stream A provides; D and C call)
- `orchestrator/state.mjs`: `qaDir, runDir, newRunId, readJson, writeJson, loadState, saveState, latestRun, listRuns`
- `orchestrator/redact.mjs`: `redact(text|object)` masks tokens, passwords, cookies, emails, JWTs, Bearer, API keys.
- `orchestrator/report/index.mjs` (stream D): `export async function writeReports(runDir)` -> writes all formats, returns list of paths.
- CLI `bin/qa-nexus.mjs` subcommands: `doctor, init, discover, plan, run --profile <p>, resume, verify, report, gate, dashboard, task <id> <status>, tools, write-test --steps <file> [--check] [--output PATH], record [--base-url URL] [--name NAME] [--from FILE]`.
- `write-test` step list (`<target>/.qa-nexus/tests/<name>.steps.json`): `{ name, baseUrl?, steps: [{ action: goto|click|fill|select|check|press|expect|expectUrl, role+name | label | placeholder | testId | text, url?, value?, key?, state?|contains?|value?, path?, note? }] }`. First step `goto`, last an assertion; values are strings, `{synthetic: email|name|phone|password|text|uuid}` or `{env: NAME}`. Output `<target>/.qa-nexus/tests/<name>.spec.mjs` + `playwright.config.mjs`; run with `web.run-regression` and `config.regression.dir = "tests"`.
- `record`: `playwright codegen --target playwright-test` output (or `--from FILE`) -> the `write-test` step list `<target>/.qa-nexus/tests/<name>.steps.json`, always written; the spec only when the list validates (exit 1 otherwise). Brittle locators are kept as `css`/`xpath`/`nth` keys with a `BRITTLE:` note and unconvertible lines as `action: "unsupported"`, both rejected by `write-test` until replaced. Personal-looking typed values become `{synthetic: ...}`; the raw recording is deleted.

## Safety (all streams)
Mode AUDIT_ONLY by default: no writes to target source, no destructive HTTP methods against non-local hosts, load tests only when `config.allowLoadTest` and host is local/staging, redact all evidence text before writing.
