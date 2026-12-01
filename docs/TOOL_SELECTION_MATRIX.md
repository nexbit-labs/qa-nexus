# Tool selection matrix

Rule: pick the cheapest reliable tool that answers the question. Deterministic before AI-driven. A tool is used only when its capability is needed; never run everything.

| Need | First choice (deterministic) | Escalate to | Do not use / blocked |
|---|---|---|---|
| Crawl routes, broken links, console errors, overflow | `web.crawl` adapter (Playwright) | Playwright MCP for interactive flows | Browser Use, Stagehand (BLOCKED) |
| Regression of known flows | Playwright scripts | – | AI-driven re-testing |
| Accessibility | axe-core via Playwright + manual checklist (qa-09) | gstack design-review for visual contrast context | claims of full WCAG compliance |
| Responsive / visual | Playwright viewports + screenshot diff | qa-07/qa-10 read screenshots | Midscene (BLOCKED) |
| Console, network, traces | Chrome DevTools MCP | Playwright traces | – |
| Web performance | `perf.lighthouse` (`npx lighthouse`) | Chrome DevTools MCP trace | – |
| Load | k6, only local/allowed host with `allowLoadTest` | – | k6 against production (hook blocks it) |
| Static security | Semgrep | qa-16 (opus) triage | ZAP (not installed) |
| Dependency vulns | Trivy | `npm audit` | – |
| Secrets | Gitleaks | – | printing secret values |
| Spelling | CSpell | qa-12 (haiku) for grammar | LanguageTool (not installed) |
| API contracts | `api.contract` adapter | qa-14 | mutating calls on non-allowed hosts |
| Android / iOS regression | Maestro (needs booted emulator/simulator) | Mobile MCP for exploration (qa-20/21) | Appium (not installed) |
| Discovery | `orchestrator/discover.mjs` static scan | director reads code/runtime | – |
| Reports | `orchestrator/report` | Allure CLI optional | – |

## Profile → adapters (router, BUILT)

`quick`: web.crawl, web.a11y, api.contract, security.gitleaks · `ui`: web.crawl, web.a11y, web.responsive, content.spell · `api`: api.contract · `security`: semgrep, trivy, gitleaks · `perf`: perf.lighthouse · `mobile`: mobile.android, mobile.ios · `full`: all of the above.

Adapters needing a URL are SKIPPED with a reason when `baseUrl` is unset; adapters for a platform the stack lacks are SKIPPED as not applicable. Router adapter ids (`security.semgrep`, …) and adapter files (`security/static.mjs`) are still being aligned; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
