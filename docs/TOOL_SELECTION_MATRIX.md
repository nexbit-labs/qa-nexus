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

## Profile → adapters (router, `orchestrator/router.mjs`)

`quick`: web.crawl, api.contract, security.static · `ui`: web.crawl, content.spell, web.visual, web.matrix · `api`: api.contract · `security`: security.static · `perf`: performance.lighthouse, performance.k6 (k6 only with allowLoadTest on a local host) · `mobile`: mobile.maestro · `full`: all adapters (web.auth, web.rbac and web.gen-regression need roles/rbac config). Check `qa-nexus plan --profile <p>` for the exact graph; profile details change, see [STATUS.md](STATUS.md).

Adapters needing a URL are SKIPPED with a reason when `baseUrl` is unset; adapters for a platform the stack lacks are SKIPPED as not applicable.
