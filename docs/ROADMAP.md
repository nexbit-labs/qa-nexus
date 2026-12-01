# Roadmap

Direction, not promises. Status is tracked in issues and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## 0.1 (now): usable core
Engine + CLI (`doctor, init, discover, plan, run, resume, verify, report, gate, dashboard, task, runs`), deterministic adapters (web, API, security, performance, content, mobile), 31 agents and 21 commands, reports (md, json, csv, junit, html, allure), local dashboard, guard hook.

## 0.2: onboarding and trust
- `init` auto-detects stack and baseUrl and prints next commands (helper: `bin/qa-nexus-init.mjs`).
- Public SDK (`import 'qa-nexus'`) and pluggable model providers.
- Verified smoke results per adapter in [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md).
- GitHub Action wrapper and SARIF output for code scanning.

## 0.3–0.5: breadth
- More adapters: OWASP ZAP baseline (passive), Pa11y, schema fuzzing for APIs, LanguageTool.
- Cross-run history: trends, flaky detection, baseline management.
- Result caching and automatic token measurement per agent.
- Windows support for all adapters.

## 1.0: stability
- Frozen JSON contracts with a versioned schema and compatibility tests.
- Documented extension API for third-party adapters and agents.
- Security review of the guard, redaction and dashboard server.

## Beyond: hosted editions
See [EDITIONS.md](EDITIONS.md). A hosted/enterprise offering is a possibility, not a commitment; the OSS core stays Apache-2.0.

## How to influence this
Open a `proposal` issue ([GOVERNANCE.md](../GOVERNANCE.md)).
