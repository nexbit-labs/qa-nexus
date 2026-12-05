# Changelog

All notable changes. Format: Keep a Changelog; versions follow `package.json`.

## 1.0.0 (2026-12-05)


### Features

* **hooks:** route plugin browser MCP, WebFetch and Write/Edit through policy; exfiltration check on Bash; fail closed in QA workspaces ([c4e13ce](https://github.com/nexbit-labs/qa-nexus/commit/c4e13ceca2c0251cbef04d6f95cc4d8fd610d5ab))
* **onboarding:** qa-nexus test &lt;target&gt; (url, repo, github, api, mobile, multi-service), doctor --profile, init hints ([f512d89](https://github.com/nexbit-labs/qa-nexus/commit/f512d89f2e13b329af9176564bd5350d60a5e966))
* packaging and release: Apache-2.0, npm package, CI/release workflows, community files, smoke test ([2723919](https://github.com/nexbit-labs/qa-nexus/commit/2723919c0ba307f4d864e0ebeebafb558d4ca520))
* **policy:** central authorize() with audit log, browser guard, policyFetch, untrusted() ([2c6e2de](https://github.com/nexbit-labs/qa-nexus/commit/2c6e2def42e2f823c3fcb2c6eacc8ab4aba60140))
* **policy:** enforce at choke points (browser contexts, crawl, api contract, k6, providers, integrations, CLI baseUrl); fence untrusted prompt data; drop engine-only fields from agent output ([b43b6d4](https://github.com/nexbit-labs/qa-nexus/commit/b43b6d488c5a23747e5b5192423da493db22f5e5))
* **profiles:** profiles as data (smoke..enterprise, diff, custom), capability-gated agents, gate coverage check ([b955f7b](https://github.com/nexbit-labs/qa-nexus/commit/b955f7b1927f53c9ed3d8a2e52729f28f0c179bf))
* provider-independent agent runner, extensions loader, SDK, docs ([6334518](https://github.com/nexbit-labs/qa-nexus/commit/63345184e6e2f0c12a6f77507d6b6c7d1dd5ae28))
* run generated regression tests, bounded selector healing, result cache, evidence dedup, history wiring + recurring S0/S1 gate check ([9d51b4d](https://github.com/nexbit-labs/qa-nexus/commit/9d51b4d00f8172468dfa063a20e93a86a368aaeb))


### Bug Fixes

* Apache-2.0 in plugin manifest; ship only example configs in npm package (157 files, was 1242) ([f3cf329](https://github.com/nexbit-labs/qa-nexus/commit/f3cf329988de2e89cf2461adc885e1872c4eb3cd))
* fit for pnpm monorepos (first run on Nivasto) ([04c6268](https://github.com/nexbit-labs/qa-nexus/commit/04c6268e2de7459fccd74314dcb8729b293d0484))
* fit for pnpm monorepos (first run on Nivasto) ([b22dcc4](https://github.com/nexbit-labs/qa-nexus/commit/b22dcc478c68d9b199fbb98f906eb9b2b403c5fc))
* gate counts executed build tests only; trivy uses empty DOCKER_CONFIG; docs: live /qa-full run evidence ([893a44f](https://github.com/nexbit-labs/qa-nexus/commit/893a44fefe26bbefd9187ad14d89f1119c0e68c5))
* gate gives READY/CONDITIONALLY/NOT READY/INSUFFICIENT EVIDENCE; coverage counts crawl inventory; crawl tests link to items ([8807988](https://github.com/nexbit-labs/qa-nexus/commit/8807988098e0545b7f3f095d7dc14a4680e556e2))
* **hooks:** guard only active in QA workspaces or with QA_NEXUS_MODE (plugin is user-wide) ([c3ae5a9](https://github.com/nexbit-labs/qa-nexus/commit/c3ae5a9cb5e7ba288cd751a0d4f6c2b922420a15))
* last 2 Windows failures + semgrep bidi finding ([164558f](https://github.com/nexbit-labs/qa-nexus/commit/164558f03e169b0042f79c22de87350c39996e37))
* normalize untrusted agent results in readResults; report uses it (allure crash on missing test ids) ([043617f](https://github.com/nexbit-labs/qa-nexus/commit/043617f4f1190a7e34a60c251895bdadf3f056b4))
* npm test uses file globs ([4e7495a](https://github.com/nexbit-labs/qa-nexus/commit/4e7495a2b545f44889150633273b4fbb74980e6a))
* plan snapshots config so resume keeps baseUrl ([5e102d6](https://github.com/nexbit-labs/qa-nexus/commit/5e102d6ea58101315ee846938046ba36f5a0f4e7))
* **policy:** escape bidi/zero-width chars in CONTROL regex (semgrep contains-bidirectional-characters) ([123b59d](https://github.com/nexbit-labs/qa-nexus/commit/123b59d1bf36aaaa0149cac96afd1b31252bc930))
* rootcause frame regex accepts ~ (Windows 8.3 temp paths like RUNNER~1) ([496a839](https://github.com/nexbit-labs/qa-nexus/commit/496a839ec64ccd021717eb6604dcf5ac493277ee))
* **security:** git check-ignore with repo-relative paths (Windows short names) ([e81d72b](https://github.com/nexbit-labs/qa-nexus/commit/e81d72b8cd8f1fe353cc1756115e83aee4532d8d))
* **security:** match git check-ignore output on Windows (slash style) ([935ce13](https://github.com/nexbit-labs/qa-nexus/commit/935ce132e1b467420b2b25a277af5b45c7bc5563))
* verifier DUPLICATE/FALSE_POSITIVE reclassifications apply on consolidation; untrusted enums downgraded ([0047c93](https://github.com/nexbit-labs/qa-nexus/commit/0047c930f7db35fa61729ee8412a08c937596e02))
* Windows CI failures (posix paths, PATHEXT/.cmd spawning, owner-only ACLs, fake CLIs) ([e958173](https://github.com/nexbit-labs/qa-nexus/commit/e95817346a3bcb4e12d5d34a39cf757fc884fda9))
* **windows:** onboarding prints posix service dirs; targetOfRunDir test uses resolve() ([906a921](https://github.com/nexbit-labs/qa-nexus/commit/906a9213e62427d50e57ab61b06f9d3bd7e27013))

## [Unreleased] - 0.1.0

### Added (on `main`)
- Orchestrator: state with atomic writes and resume, dependency-aware task engine (pool, retries, timeout), profile router, token budget, redaction, static discovery to `inventory.json`, findings consolidation and dedupe, coverage, release gate.
- Unit tests for the above (`node --test`).

### In progress on feature branches (since merged to `main`)
- Adapters: web crawl (Playwright + axe), content spell, API contract, static security, Lighthouse, k6, Maestro; fixture app with 10 known defects.
- Plugin: manifest, local marketplace, 31 agents, 21 commands, 3 skills, AUDIT_ONLY Bash guard hook, `.mcp.json`.
- Reports (md, json, csv, junit, html, pdf, allure-results), local dashboard, three GitHub workflows.
- Docs, examples, Apache-2.0 license.

### Planned
- Result caching, AI step in CI. See docs/STATUS.md.
