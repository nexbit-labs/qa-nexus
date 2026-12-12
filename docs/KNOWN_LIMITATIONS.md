# Known limitations

Honest list as of 2026-12-02. Streams were still merging when this was written; re-check against `main`.

Feature status lives in [STATUS.md](STATUS.md); this file lists only real gaps.

## Open
- Live agent runs: qa-30 (verifier) ran live on the fixture app (2026-12-06); the director with specialists has not yet run end to end.
- CI: the `ci` workflow is green on Linux, macOS and Windows (2026-12-06); `qa-pr`, `qa-release-gate`, `qa-scheduled` and `release` have not run.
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
- The fixture app proves the adapters on the planted defects in `tests/fixtures/app/KNOWN_DEFECTS.md`; it is not a benchmark for real apps.
- `web.forms` reads the server verdict from the HTTP status only: an app that answers 200 with an error in the body counts as "accepted". It replays only JSON and urlencoded bodies (multipart and GET forms get client checks only), skips password, file, checkbox and radio fields, and treats any new text within ~150px (or linked by `aria-describedby`) as the field's error. "Refresh" is a reload after the response arrives, plus back; a reload while the request is still in flight is not tested.
- `web.forms` fills every other field with synthetic values (mobile `9876543210`, PAN `ABCDE1234F`, ...). That mobile number has a valid Indian format and may belong to someone: before a run against a backend wired to SMS/OTP or email, set `config.forms.values` (by field name or kind, e.g. `{"phone": "<a number you own or the gateway's test number>"}`).
- `web.location` is fixture-verified only (a fake local map SDK), not run against Google Maps, Mapbox or Leaflet. "Location used" means any text, field, src or style change after the position arrives (a ticking clock would pass); maps are found by request URL pattern (`config.location.block`); one autocomplete field per route; a page that asks for geolocation more than 500ms after load, with no map or address field, reads as not applicable. On a non-local target whose map host is not in the policy allowlist, the guard already blocks the SDK in the baseline run, so the map check sees a broken map.
- `web.authux`: the split-box paste check fires a synthetic paste event (no OS clipboard); wrong-OTP attempts stop at 6 or the first lockout signal, so a limit above 6 reads as "no limit"; the cacheable-private-page check reads `Cache-Control`, not a real Back press (headless bfcache is unreliable). After `feat/ux-friction` merges, `ux.friction` may also flag a missing `one-time-code` on single-field OTPs.
- `web.states` only sees JSON GETs made by `fetch`/XHR while the page loads (not server-rendered data, GraphQL POSTs or calls made after a click). Empty, error and loading are judged by English wording and common spinner/skeleton selectors; it uses one empty shape (arrays emptied) and does not measure layout shift.
- Windows: unit and smoke tests pass in CI; adapters and integration tests have not run on Windows.
