# Known limitations

Honest list as of 2026-12-02. Streams were still merging when this was written; re-check against `main`.

## Not built yet (PLANNED)
- `bin/qa-nexus.mjs` CLI (`doctor, init, discover, plan, run, resume, verify, report, gate, dashboard, task, tools`). Defined in `docs/CONTRACTS.md`; CI workflows, `npm run dashboard` and the plugin commands depend on it. Until it exists, the engine is usable only as modules.
- Result caching, screenshot deduplication, automatic per-agent token measurement.
- Real AI step in CI (`ai-review` is a placeholder).
- Visual baselines: first run only creates the baseline (reports SKIPPED); regressions appear from the second run.
- `web.responsive` adapter and `web.a11y` as separate adapters: the router lists them, the adapters branch folds viewport and axe checks into `web.crawl`.

## Mismatches to resolve
- Router adapter ids (`security.semgrep`, `security.trivy`, `security.gitleaks`, `perf.lighthouse`, `mobile.android`, `mobile.ios`) vs adapter files (`security/static.mjs`, `performance/lighthouse.mjs`, `mobile/maestro.mjs`). A missing adapter file is recorded BLOCKED, not faked.
- `gate.json` written by `gate.mjs` is `{pass, checks}`; `qa-release-gate.yml` reads `.status`; the READY/NOT READY status is computed separately by the report writer.

## Tools
- BLOCKED (paid LLM key + owner approval): Browser Use, Stagehand, Midscene.
- NOT_INSTALLED: OWASP ZAP (needs Docker or heavy install; no active scanning), Appium, LanguageTool, Allure CLI, Agent Browser, UI/UX Pro Max.
- iOS testing only on Simulator; no physical devices. Android needs a running emulator (none was running).
- Lighthouse runs through `npx` and needs Chrome and network on first use.
- Several pinned versions trail upstream (Playwright 1.57.0 vs 1.65.2, cspell 9.4.0 vs 10.6.0, trivy 0.76.2 vs 0.77.0, k6 2.3.0 vs 2.4.0, maestro 2.11.0 vs 2.13.0).

## Testing limits
- Automated accessibility checks cover only part of WCAG 2.2 AA; manual items are checklists for agents, not proof.
- Discovery is static and runtime-crawl based; dynamic routes, role-gated screens and states behind data may be listed under `unreachable`.
- Agent findings are model judgments; only verified (qa-30) S0/S1 should be treated as confirmed.
- Bash guard hook covers Bash only, not MCP browser tools or file writes.
- The fixture app proves the adapters on 10 planted defects; it is not a benchmark for real apps.
- CI workflows have not been run on GitHub.
- Windows is untested (macOS arm64 only).
