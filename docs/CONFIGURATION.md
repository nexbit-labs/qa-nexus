# Configuration

Per-target config lives at `<target>/.qa-nexus/config.json`, copied from the plugin's `config/default.json` by `/qa-nexus:qa-setup`. Nothing target-specific is ever stored inside the plugin. Edit the copy; missing keys fall back to defaults.

| Key | Default | Meaning |
|---|---|---|
| `mode` | `"AUDIT_ONLY"` | Safety mode. AUDIT_ONLY never edits target code. Remediation only through `/qa-fix` (`QA_NEXUS_MODE=REMEDIATION`). |
| `baseUrl` | `null` | URL of the running app. Needed by browser, a11y, responsive, Lighthouse adapters; without it they are BLOCKED/skipped. |
| `apps` | `[]` | Monorepo with several apps: `[{ "name": "website", "baseUrl": "http://localhost:3000", "dir": "apps/web" }, { "name": "console", "baseUrl": "http://localhost:5173", "dir": "apps/admin" }, { "name": "api", "baseUrl": "http://localhost:4000", "kind": "api" }]`. `qa-nexus run --app <name>` tests that app, `--app all` every web app in turn (one run each), no `--app` the first web app. The `kind: "api"` app becomes `apiUrl`. `dir` (repo-relative) keeps route-based adapters (visual, regression) to that app's own routes (`appDir`), so another app's `/login` is not requested from this host. Every host must be in `allowedHosts`. |
| `apiUrl` | `null` | API host for `api.contract` / `api.schemathesis` when it differs from `baseUrl` (set from `apps`, or directly). |
| `openapi` | `null` | OpenAPI document for the API adapters: a URL, or a path relative to the target. Without it QA Nexus uses `openapi.json`/`swagger.json` in the repo (root, `docs`, `api`, `contracts`, `packages/contracts`, `apps/*`, `packages/*`), then probes the API host (`/openapi.json`, `/docs-json` (NestJS), `/api-json`, `/swagger.json`, `/v3/api-docs`, `/swagger/v1/swagger.json`). |
| `contract.maxEndpoints` | `200` | Cap on the checks `api.contract` derives from an OpenAPI document (used when there is no `contracts.json`). |
| `spellAllow` | `[]` | Words content.spell never reports (brand and place names), case-insensitive. A misspelling that appears on many pages is reported once, listing the pages. |
| `spellLocale` | `null` | cspell locale, e.g. `en-GB` or `en-IN`; default US English. |
| `concurrency.maxAgents` | `4` | Max concurrent AI agents. |
| `concurrency.maxAdapters` | `4` | Max concurrent adapter tasks (engine pool). |
| `timeouts.adapterMs` | `600000` | Per-adapter timeout; the engine aborts the task. |
| `timeouts.pageMs` | `30000` | Per-page navigation timeout in browser adapters. |
| `retries.max` | `2` | Bounded retries per task. |
| `viewports` | `[320,360,375,390,414,768,1024,1280,1440,1920]` | Widths for responsive checks. Trim to save time. |
| `browsers` | `["chromium"]` | Browsers for cross-browser runs; add `firefox`, `webkit` (installed in the Playwright cache). |
| `crawl.maxPages` | `50` | Crawl page cap. |
| `crawl.sameOriginOnly` | `true` | Do not follow external links. |
| `roles` | `[]` | Roles to test, with test-account details (never real credentials in git). Empty means anonymous only. |
| `criticalJourneys` | `[]` | Named journeys the gate requires. Empty means the gate notes "none configured". |
| `allowLoadTest` | `false` | Legacy alias for `authorize.loadTest`. |
| `allowedHosts` | `["localhost","127.0.0.1"]` | The only hosts QA Nexus may contact (exact name or `*.domain`). Private and loopback IPs need an exact entry. |
| `allowMutations` | `[]` | Non-local hosts that may receive POST/PUT/PATCH/DELETE, form fills and load or active security tests. |
| `rateLimit` | `{"rps":20,"burst":40}` | Per-host token bucket; `hosts: {"<host>": {rps, burst}}` overrides per host. |
| `authorize` | `{"loadTest":false,"activeSecurity":false}` | Explicit opt-in for k6 load tests and active security tests. |
| `ai.dataPolicy` | `[]` | Sensitive data that may go to a non-local AI provider: any of `source`, `screenshots`, `evidence`. |
| `ai.allowPaid` | `false` | Allow paid HTTP providers (anthropic, openai-compatible, gemini-api) with a non-local base URL. |
| `evidence.trace` | `"on-failure"` | Playwright trace per browser page/test: `off`, `on-failure` (staged by Playwright in OS temp, saved to `evidence/web/capture/<name>.trace.zip` only when a check on that page fails, and added to the finding's `evidence`), `always`. Open with `npx playwright show-trace <file>`. Crawl captures on functional/responsive failures, not on axe or spacing findings; login pages are never captured. |
| `evidence.video` | `"off"` | Same modes, `.webm`. Off by default: ffmpeg encodes every page even when the file is thrown away, and the trace already has a screenshot filmstrip. |
| `policy.strictSubresources` | `false` | Also block third-party GET subresources in the browser. |

| `budgets.maxRunTokens` | `150000` | Whole-run token cap (null = none). |
| `budgets.perAgentTokens` | `20000` | Per-agent cap; also the amount reserved before an agent starts. |
| `budgets.warnAtPct` | `80` | Warn when usage reaches this percent of the cap. |
| `budgets.hardLimit` | `true` | When true, stop dispatching at the cap instead of warning. |
| `models.director` | `"opus"` | Model for the director. |
| `models.default` | `"sonnet"` | Default for specialists. |
| `models.light` | `"haiku"` | Light work such as content checks. |
| `performance.lcpMs` | `2500` | LCP budget. |
| `performance.cls` | `0.1` | CLS budget. |
| `performance.tbtMs` | `300` | Total blocking time budget. |
| `performance.apiP95Ms` | `800` | API p95 latency budget. |
| `gate.maxOpenS0` | `0` | Open S0 findings allowed. |
| `gate.maxOpenS1Security` | `0` | Open S1 security/auth findings allowed. |
| `gate.maxOpenS1CriticalFlow` | `0` | Open S1 findings on critical journeys allowed. |
| `gate.requireCriticalJourneys` | `true` | Every configured journey must have a passing test. |
| `gate.requireBuild` | `true` | A passing build result is required; no result means not verified. |
| `gate.requireApiContracts` | `true` | API contract tests must have run and passed. |
| `gate.maxCriticalVulns` | `0` | Critical vulnerabilities allowed. |
| `gate.minDiscoveryConfidence` | `0.6` | Minimum discovery confidence (0–1) before the gate can say READY. |

## Keys read by adapters (not in `default.json`)

| Key | Used by | Shape |
|---|---|---|
| `roles[]` | `web.auth` | `{name, loginUrl?, steps:[{goto}\|{selector, valueEnv}\|{click}], stayOnLoginUrl?}`. `valueEnv` names an env var holding the secret; the value never goes into config. |
| `rbac[]` | `web.rbac` | `{role, route, expect:"allow"\|"deny"}`; role `anonymous` = no login |
| `visual` | `web.visual` | `{viewports, mask[], threshold, maxDiffRatio, update}` |
| `matrix` | `web.matrix` | `{profiles:["online","offline","slow-3g"], maxRoutes, slowDelayMs}` |
| `authux` | `web.authux` | `{otpUrl?, privateUrl?, logoutUrl?, role?, expiredOtpEnv?, wrongOtp?, maxOtpAttempts? (6), maxPages? (30)}`. OTP and private URLs default to the first OTP page found and the page after login; `expiredOtpEnv` names an env var holding a known-expired code (else that check is NOT_TESTED). |
| `routes[]` | web adapters | Explicit routes overriding discovered static routes |

## Environment variables

See `.env.example`. `QA_NEXUS_MODE=REMEDIATION` lifts the Bash guard (set only by `/qa-fix`); `QA_NEXUS_ALLOWED_HOSTS` adds comma-separated hosts the hook treats as local.

## Notes

- Keep secrets out of `config.json`; use env vars or a git-ignored file. Evidence is redacted before writing, but config is not.
- The gate reads these keys in `orchestrator/gate.mjs`; unknown gate keys are ignored.
- Examples: [../examples/](../examples/).
