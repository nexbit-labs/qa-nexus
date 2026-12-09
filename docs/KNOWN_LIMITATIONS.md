# Known limitations

Honest list as of 2026-12-02. Streams were still merging when this was written; re-check against `main`.

Feature status lives in [STATUS.md](STATUS.md); this file lists only real gaps.

## Open
- Live agent runs (director and specialists in a real session) are not yet verified end to end; only the deterministic path is tested.
- CI workflows have not yet been run on GitHub.
- Firefox headless crashes on this Mac; cross-browser runs should use chromium and webkit here.
- TypeScript modular monorepo is planned (a later single migration); core is JavaScript ESM today.
- Result caching, screenshot deduplication and automatic per-agent token measurement are not built; the `ai-review` CI step is a placeholder.
- Visual baselines: the first run only creates the baseline (SKIPPED); regressions appear from the second run.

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
- `web.authux`: the split-box paste check fires a synthetic paste event (no OS clipboard); wrong-OTP attempts stop at 6 or the first lockout signal, so a limit above 6 reads as "no limit"; the cacheable-private-page check reads `Cache-Control`, not a real Back press (headless bfcache is unreliable). After `feat/ux-friction` merges, `ux.friction` may also flag a missing `one-time-code` on single-field OTPs.
- Windows is untested (macOS arm64 only).
