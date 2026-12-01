# Installation

## Prerequisites

- Claude Code 2.1+ (tested on 2.1.235), Node 20+ (24 present), git.
- Optional tools (the engine reports each missing one as BLOCKED, never fails the run): semgrep, trivy, gitleaks, k6, maestro, Java 17 (for Maestro), Chrome, Android SDK/adb, Xcode with an iOS simulator. See [TOOLS_REGISTRY.md](TOOLS_REGISTRY.md).
- Docker, Appium, ZAP, Allure and LanguageTool are not required.

## 1. Get the code

The plugin lives at `~/Projects/qa-nexus`.

```bash
cd ~/Projects/qa-nexus && npm install
```

`npm install` fetches the optional deps (playwright 1.57.0, @axe-core/playwright 4.11.0, cspell 9.4.0). For browsers: `npx playwright install chromium` (firefox and webkit for cross-browser runs).

## 2. Install the plugin globally (local marketplace)

The repo ships a local marketplace file `.claude-plugin/marketplace.json` (marketplace name `qa-nexus-local`, plugin `qa-nexus`).

```bash
claude plugin marketplace add ~/Projects/qa-nexus
claude plugin install qa-nexus@qa-nexus-local
```

Default scope is user, so the plugin is available in every project. Restart Claude Code (or start a new session) to load it.

## 3. Install the lean tool set

```bash
brew install semgrep trivy gitleaks k6      # maestro: see its docs
```

Not needed to start: the matching adapters simply report BLOCKED until installed.

## 4. Verify

Inside Claude Code in any repo: `/qa-nexus:qa-doctor`. It checks Node, Playwright, axe, cspell, adb, Xcode, k6 and the MCP servers and reports what is missing. Fill in [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md) with the real results.

## Notes

- Commands are namespaced: `/qa-nexus:qa-full`, and so on. Typing `/qa-` autocompletes.
- The three MCP servers in `.mcp.json` (playwright, chrome-devtools, mobile) are fetched by `npx` on first use and need network at that moment.
- Third-party plugins are not installed or trusted automatically; the plugin only requires Claude Code.
- Not everything described in these docs is merged yet; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) for the planned parts (notably `bin/qa-nexus.mjs`).
