# Third-party licenses

QA Nexus itself is Apache-2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)). **It bundles no third-party code.** Every tool below is either installed separately by the user and run as a child process, an optional npm dependency fetched by npm, or an MCP server fetched by `npx` on first use. None is linked into or redistributed in the `qa-nexus` npm tarball.

Licenses were read on 2026-12-02 with `gh api repos/<owner>/<repo>/license -q .license.spdx_id`. This is an engineering review, not legal advice.

The task brief said 28 tools; the project's tool list ([docs/TOOLS_REGISTRY.md](docs/TOOLS_REGISTRY.md)) has 25. All 25 are reviewed, plus `release-please-action` (CI only) at the end.

**Usage kinds**
- **binary**: external executable the user installs; QA Nexus spawns it and reads its output files.
- **npm-optional**: listed in `optionalDependencies`; adapters degrade to SKIPPED if absent.
- **mcp-npx**: pinned in `.mcp.json`, run by the user's Claude Code through `npx`; not executed by the engine.
- **reference**: named in docs or agent prompts as a suggestion or a plugin the user may install; not invoked by the engine.
- **not used**: reviewed and deliberately not integrated.

| # | Tool | License (SPDX) | Usage | Compatibility note |
|---|---|---|---|---|
| 1 | obra/superpowers | MIT | reference | Separate Claude Code plugin; not redistributed. |
| 2 | anthropics/skills | none at repo level (API 404) | reference | Per-skill terms. Nothing is copied into QA Nexus; check each skill before redistributing. |
| 3 | garrytan/gstack | MIT | reference | Separate skill pack; not redistributed. |
| 4 | anthropics/claude-plugins-official | Apache-2.0 | reference | Marketplace of other plugins; not redistributed. |
| 5 | nextlevelbuilder/ui-ux-pro-max-skill | MIT | not used | Overlaps existing design review. |
| 6 | browser-use/browser-use | MIT | not used | Needs a paid LLM API key. |
| 7 | microsoft/playwright | Apache-2.0 | npm-optional (`playwright@1.57.0`) | Apache-2.0 compatible. Browsers are downloaded by `npx playwright install`, under their own licenses (Chromium BSD-style and others). |
| 8 | microsoft/playwright-mcp | Apache-2.0 | mcp-npx | Compatible. |
| 9 | ChromeDevTools/chrome-devtools-mcp | Apache-2.0 | mcp-npx | Compatible. Drives the user's Chrome, which has its own terms. |
| 10 | vercel-labs/agent-browser | Apache-2.0 | not used | Overlaps Playwright MCP. |
| 11 | browserbase/stagehand | MIT | not used | Needs a paid API key. |
| 12 | web-infra-dev/midscene | MIT | not used | Needs a paid API key. |
| 13 | mobile-dev-inc/maestro | Apache-2.0 | binary | Compatible. Maestro Cloud is a separate paid service, unused. |
| 14 | mobile-next/mobile-mcp | Apache-2.0 | mcp-npx | Compatible. |
| 15 | appium/appium | Apache-2.0 | not used | Maestro covers the need. |
| 16 | dequelabs/axe-core (via `@axe-core/playwright`, also MPL-2.0) | **MPL-2.0** | npm-optional (`@axe-core/playwright@4.11.0`) | File-level weak copyleft. We do not copy or modify its files, so no MPL obligation attaches to QA Nexus code. If you ever vendor or patch axe-core files, those files stay MPL-2.0. |
| 17 | GoogleChrome/lighthouse | Apache-2.0 | binary (`npx --no-install lighthouse`) | Compatible. User installs it. |
| 18 | grafana/k6 | **AGPL-3.0** | binary | Strong network copyleft. QA Nexus only spawns `k6` as a separate process and reads its JSON summary; it never links, embeds, vendors or modifies k6, and k6 scripts we generate are our own data files. That is "mere aggregation" at arm's length. Do **not** bundle the k6 binary in any QA Nexus distribution or hosted offering without a separate AGPL review. A future SaaS that runs k6 on its servers is still only running unmodified k6; modifying k6 is the line to avoid. |
| 19 | zaproxy/zaproxy | Apache-2.0 | not used | Active scanning is out of the default AUDIT_ONLY scope. |
| 20 | semgrep/semgrep | **LGPL-2.1** | binary | Spawned as a separate process, not linked. No obligation on QA Nexus. Note: Semgrep *rules* have their own licenses (the registry's `--config auto` rules are under the Semgrep Rules License, not OSS for redistribution); we do not ship rules. Use `--metrics off`. |
| 21 | aquasecurity/trivy | Apache-2.0 | binary | Compatible. Its vulnerability DB is downloaded at runtime. |
| 22 | gitleaks/gitleaks | MIT | binary | Compatible. |
| 23 | streetsidesoftware/cspell | MIT | npm-optional (`cspell@9.4.0`) | Compatible. Dictionaries inside carry their own permissive licenses. |
| 24 | languagetool-org/languagetool | LGPL-2.1 | not used | Would be a separate server process if added. |
| 25 | allure-framework/allure2 | Apache-2.0 | reference | We emit `allure-results/` files; the Allure CLI is the user's to install. |
| – | googleapis/release-please-action | Apache-2.0 | CI only | Pinned in `.github/workflows/release.yml`; not shipped. |

## Summary of the copyleft items

| Tool | License | Why it is safe for an Apache-2.0 project |
|---|---|---|
| k6 | AGPL-3.0 | Separate process, user-installed, not bundled. |
| semgrep | LGPL-2.1 | Separate process, user-installed, not bundled. |
| axe-core | MPL-2.0 | Optional npm dependency, unmodified, not vendored. |

## Rules for contributors

1. Do not copy source from any tool above into this repo.
2. Do not add a new runtime `dependencies` entry without a license review here. The core stays stdlib-only.
3. New external binaries go in this table in the same PR.
4. Never add the AGPL/LGPL tools to the `files` whitelist, a Dockerfile layer we publish, or a vendored directory.
