# Tools registry

The repositories from the project spec (25 URLs; see count note). Versions were read from the machine on 2026-12-02 (`semgrep --version`, `trivy --version`, `gitleaks version`, `k6 version`, `maestro --version`, `npm ls`, `claude plugin` state). Licenses come from `gh api repos/<o>/<r>/license -q .license.spdx_id`. "Latest" is the newest GitHub release at that time.

**Install status**: `INSTALLED`, `CONFIGURED` (pinned in `.mcp.json`, fetched by `npx` on first use, not pre-installed), `ON_DEMAND` (run with `npx` when needed), `NOT_INSTALLED`, `BLOCKED` (needs a paid key and owner approval).
**Verification status**: `VERIFIED-VERSION` means only that the version command ran. Real smoke tests are recorded in [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md); until the lead fills it in, anything else is `PENDING`.

## Summary

| # | Tool | Repo | Version here (latest) | License | Install status | Verification |
|---|---|---|---|---|---|---|
| 1 | Superpowers | obra/superpowers | 7.0.2 (7.0.2) | MIT | INSTALLED | VERIFIED-VERSION |
| 2 | Anthropic Skills | anthropics/skills | n/a (built into the Claude app as `anthropic-skills:*`) | no repo-level LICENSE (API 404); per-skill terms | INSTALLED (built in, not separately) | PENDING |
| 3 | gstack | garrytan/gstack | 1.106.2.0 (1.106.1.0 release tag) | MIT | INSTALLED | VERIFIED-VERSION |
| 4 | Claude plugins (official) | anthropics/claude-plugins-official | marketplace added; plugins: frontend-design 1.1.1, code-review 1.0.1, claude-security 0.13.1, skill-creator, context7 | Apache-2.0 | INSTALLED | VERIFIED-VERSION |
| 5 | UI/UX Pro Max | nextlevelbuilder/ui-ux-pro-max-skill | – (v2.15.0) | MIT | NOT_INSTALLED | n/a |
| 6 | Browser Use | browser-use/browser-use | – (1.0.10) | MIT | BLOCKED | n/a |
| 7 | Playwright | microsoft/playwright | 1.57.0 pinned (v1.65.2) | Apache-2.0 | INSTALLED | PENDING |
| 8 | Playwright MCP | microsoft/playwright-mcp | 0.0.86 pinned (v0.0.86) | Apache-2.0 | CONFIGURED | PENDING |
| 9 | Chrome DevTools MCP | ChromeDevTools/chrome-devtools-mcp | 1.14.0 pinned (1.14.0) | Apache-2.0 | CONFIGURED | PENDING |
| 10 | Agent Browser | vercel-labs/agent-browser | – (v0.45.0) | Apache-2.0 | NOT_INSTALLED | n/a |
| 11 | Stagehand | browserbase/stagehand | – (3.7.4) | MIT | BLOCKED | n/a |
| 12 | Midscene | web-infra-dev/midscene | – (v1.18.3) | MIT | BLOCKED | n/a |
| 13 | Maestro | mobile-dev-inc/maestro | 2.11.0 (cli-2.13.0) | Apache-2.0 | INSTALLED | VERIFIED-VERSION |
| 14 | Mobile MCP | mobile-next/mobile-mcp | 1.0.21 pinned (1.0.21) | Apache-2.0 | CONFIGURED | PENDING |
| 15 | Appium | appium/appium | – (appium@4.0.2) | Apache-2.0 | NOT_INSTALLED | n/a |
| 16 | axe-core | dequelabs/axe-core | 4.11.4 (via @axe-core/playwright 4.11.0) (v4.14.1) | MPL-2.0 | INSTALLED | PENDING |
| 17 | Lighthouse | GoogleChrome/lighthouse | – (v13.6.0) | Apache-2.0 | ON_DEMAND (`npx lighthouse`) | PENDING |
| 18 | k6 | grafana/k6 | 2.3.0 (v2.4.0) | AGPL-3.0 | INSTALLED | VERIFIED-VERSION |
| 19 | OWASP ZAP | zaproxy/zaproxy | – (v2.17.1) | Apache-2.0 | NOT_INSTALLED | n/a |
| 20 | Semgrep | semgrep/semgrep | 1.187.0 (v1.187.0) | LGPL-2.1 | INSTALLED (brew) | VERIFIED-VERSION |
| 21 | Trivy | aquasecurity/trivy | 0.76.2 (v0.77.0) | Apache-2.0 | INSTALLED (brew) | VERIFIED-VERSION |
| 22 | Gitleaks | gitleaks/gitleaks | 8.30.1 (v8.30.1) | MIT | INSTALLED (brew) | VERIFIED-VERSION |
| 23 | CSpell | streetsidesoftware/cspell | 9.4.0 pinned (v10.6.0) | MIT | INSTALLED (npm, optional dep) | PENDING |
| 24 | LanguageTool | languagetool-org/languagetool | – (no GitHub release) | LGPL-2.1 | NOT_INSTALLED | n/a |
| 25 | Allure | allure-framework/allure2 | – (2.46.2) | Apache-2.0 | NOT_INSTALLED | n/a |

**Count note:** the task brief said 28 repos, but the spec's list has 25 (5 skills/plugins, 7 browser, 3 mobile, 3 accessibility/performance, 4 security, 3 content/reporting). All 25 are covered; nothing was dropped.

All credentials: none of the INSTALLED/CONFIGURED tools needs an account or API key. AI model needs: none for the CLI tools (deterministic); Claude-based pieces use the Claude Code session.

## Details

### AI agent workflows and Claude skills

**1. Superpowers** — https://github.com/obra/superpowers · plugin `superpowers@claude-plugins-official` 7.0.2 · MIT · Install: `claude plugin install superpowers@claude-plugins-official` (done, user scope). Purpose: orchestration, systematic debugging, verification-before-completion skills. Platforms: any (Claude Code). Credentials: none. AI model: the Claude Code session. Cost: Claude tokens only. Limits: skills load into context (token cost); process-heavy for tiny tasks. Alternatives: plain agent prompts.

**2. Anthropic Skills** — https://github.com/anthropics/skills · exposed in this Claude app as `anthropic-skills:*` (docx, pdf, xlsx, pptx, …). License: the repo has no top-level LICENSE (API returned 404); individual skills carry their own terms, check each before redistributing. Install: none needed here. Purpose: document and file skills, not core to QA. Cost: tokens. Limits: not used by the engine. Alternatives: Node libraries.

**3. gstack** — https://github.com/garrytan/gstack · 1.106.2.0 in `~/.claude/skills` · MIT · Install: already present. Purpose: exploratory QA (`/qa`, `/qa-only`), `design-review`, browse. Platforms: macOS/Linux. Credentials: none. AI model: Claude session. Limits: skill names `qa` / `qa-only` are gstack's, distinct from this plugin's namespaced `/qa-nexus:qa-*` commands. Alternatives: QA Nexus agents `qa-01`, `qa-07`.

**4. Official Claude plugins** — https://github.com/anthropics/claude-plugins-official · Apache-2.0 · marketplace `claude-plugins-official` added; installed: frontend-design 1.1.1, code-review 1.0.1, claude-security 0.13.1, skill-creator, context7 (context7 MCP needs sign-in via `/mcp`). Purpose: design, review and security helpers. Limits: third-party plugins are not auto-trusted by QA Nexus. Alternatives: none needed.

**5. UI/UX Pro Max** — https://github.com/nextlevelbuilder/ui-ux-pro-max-skill · MIT · NOT_INSTALLED. Reason: its design/usability evaluation is covered by gstack `design-review` and `frontend-design`; installing a third skill pack for the same job adds context cost. Reinstall if a stack needs its design-system generator. Alternatives: gstack design-review, frontend-design.

### Browser automation and AI visual testing

**6. Browser Use** — https://github.com/browser-use/browser-use · MIT · **BLOCKED**: needs a paid LLM API key (separate from a Claude subscription) and owner approval. Platforms: Python, web. Cost: per-token API usage. Unblock: owner supplies a key and approves spend. Alternatives: Playwright (deterministic), Playwright MCP (interactive).

**7. Playwright** — https://github.com/microsoft/playwright · `playwright@1.57.0` (optionalDependency, lockfile pinned) · Apache-2.0 · Install: `npm install` in the plugin; browsers cached in `~/Library/Caches/ms-playwright` (chromium, firefox, webkit present). Purpose: deterministic browser regression, crawl, responsive, cross-browser. Platforms: macOS/Linux/Windows. Credentials/AI: none. Cost: none. Limits: pinned behind latest (1.65.2); pin bump needs a lockfile change; browser download ~hundreds of MB. Alternatives: Cypress, Selenium.

**8. Playwright MCP** — https://github.com/microsoft/playwright-mcp · `@playwright/mcp@0.0.86`, run as `npx -y @playwright/mcp@0.0.86 --headless` from `.mcp.json` · Apache-2.0 · CONFIGURED. Purpose: interactive exploration by agents. Credentials/AI: none beyond the Claude session. Limits: each tool call costs tokens (snapshots); fetched on first use (needs network). Alternatives: Playwright scripts, agent-browser.

**9. Chrome DevTools MCP** — https://github.com/ChromeDevTools/chrome-devtools-mcp · `chrome-devtools-mcp@1.14.0` via `npx` in `.mcp.json` · Apache-2.0 · CONFIGURED. Purpose: console, network, performance trace inspection. Needs Chrome (present). Limits: exposes browser content to the agent; run only on test targets. Alternatives: Playwright traces, Lighthouse.

**10. Agent Browser** — https://github.com/vercel-labs/agent-browser · Apache-2.0 · NOT_INSTALLED (`which agent-browser` finds nothing). Reason: overlaps Playwright MCP; not worth a second browser driver until a measured need. Install if wanted: see repo README. Alternatives: Playwright MCP.

**11. Stagehand** — https://github.com/browserbase/stagehand · MIT · **BLOCKED**: needs an LLM API key (paid) and owner approval; Browserbase cloud is a separate paid service. Alternatives: Playwright + Claude agents.

**12. Midscene** — https://github.com/web-infra-dev/midscene · MIT · **BLOCKED**: vision models via paid API key and owner approval. Alternatives: Playwright screenshots + pixel diff (qa-11), Claude reading screenshots.

### Mobile

**13. Maestro** — https://github.com/mobile-dev-inc/maestro · CLI 2.11.0 (latest cli-2.13.0) · Apache-2.0 · Install: already on the machine; upstream docs use the install script, Homebrew tap, or release zip (not re-run here). Purpose: Android/iOS flow regression (YAML flows). Needs Java (17 present) and a booted emulator/simulator. Credentials: none (Maestro Cloud is optional and paid, unused). Limits: iOS runs on Simulator only here; no emulator was running when checked; adapter reports BLOCKED if no device. Alternatives: Appium, Detox.

**14. Mobile MCP** — https://github.com/mobile-next/mobile-mcp · `@mobilenext/mobile-mcp@1.0.21` via `npx` in `.mcp.json` · Apache-2.0 · CONFIGURED. Purpose: interactive device inspection for agents qa-20/qa-21. Needs adb / Xcode simctl (present). Limits: needs a running device; screenshots cost tokens. Alternatives: Maestro, Appium.

**15. Appium** — https://github.com/appium/appium · Apache-2.0 · NOT_INSTALLED. Reason: heavy (server plus per-platform drivers, WebDriverAgent signing for iOS) and Maestro covers the regression need. Install later: `npm i -g appium` plus drivers. Alternatives: Maestro.

### Accessibility and performance

**16. axe-core** — https://github.com/dequelabs/axe-core · axe-core 4.11.4 inside `@axe-core/playwright@4.11.0` · MPL-2.0 · INSTALLED. Purpose: automated WCAG checks. Limits: finds roughly a third of issues; never claim WCAG compliance from it alone. Alternatives: Pa11y, Lighthouse a11y.

**17. Lighthouse** — https://github.com/GoogleChrome/lighthouse · not installed globally; `npx lighthouse` on demand (latest 13.6.0) · Apache-2.0. Purpose: LCP/CLS/TBT and quality scores; needs Chrome. Limits: lab data only; results vary run to run. Alternatives: Chrome DevTools MCP traces, WebPageTest.

**18. k6** — https://github.com/grafana/k6 · 2.3.0 (latest v2.4.0) · **AGPL-3.0** · INSTALLED via brew. Purpose: authorized load tests. Run as a separate binary only; do not link or embed it (AGPL). Credentials: none (Grafana Cloud unused). Limits: guard hook and config allow load tests only against local/allowed hosts. Alternatives: Artillery, Locust.

### Security

**19. OWASP ZAP** — https://github.com/zaproxy/zaproxy · Apache-2.0 · NOT_INSTALLED. Reason: needs Docker (not installed) or a full desktop/daemon install, and active scanning is intrusive; the default AUDIT_ONLY mode avoids it. Passive checks (headers, secrets, dependencies, SAST) cover the baseline. Alternatives: Semgrep, nuclei.

**20. Semgrep** — https://github.com/semgrep/semgrep · 1.187.0 · LGPL-2.1 (rules have their own licenses) · `brew install semgrep`. Purpose: static code security. Credentials: none for local rules; `--config auto` contacts semgrep.dev (use `--metrics off`). Limits: pro rules need an account. Alternatives: CodeQL, Bandit.

**21. Trivy** — https://github.com/aquasecurity/trivy · 0.76.2 (latest v0.77.0) · Apache-2.0 · `brew install trivy`. Purpose: dependency/IaC/container vulnerability scan; downloads its DB on first run (needs network). Alternatives: Grype, `npm audit`.

**22. Gitleaks** — https://github.com/gitleaks/gitleaks · 8.30.1 · MIT · `brew install gitleaks`. Purpose: secret detection in files and git history. Limits: regex-based, false positives. Findings must never print the secret value. Alternatives: trufflehog.

### Content and reporting

**23. CSpell** — https://github.com/streetsidesoftware/cspell · `cspell@9.4.0` (optionalDependency; latest v10.6.0) · MIT · INSTALLED. Purpose: spelling. Limits: no grammar; needs custom dictionaries for product terms. Alternatives: LanguageTool, Vale.

**24. LanguageTool** — https://github.com/languagetool-org/languagetool · LGPL-2.1 · NOT_INSTALLED. Reason: Java server plus ~GB of n-gram data for full quality; the haiku-based `qa-12` agent covers grammar. Alternatives: Vale, Claude review.

**25. Allure** — https://github.com/allure-framework/allure2 · Apache-2.0 · NOT_INSTALLED. The report writer emits `allure-results/` (see `orchestrator/report/index.mjs` on the reports branch) so the Allure CLI can render it later; QA Nexus does not need it for its own HTML report. Install: `brew install allure`.
