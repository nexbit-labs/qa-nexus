# Verification report

Filled with real command output on 2026-12-02 (IST). Anything not run is marked so. Fixture results prove the tooling works; they say nothing about any real application.

| Item | Value |
|---|---|
| Date | 2026-12-02 |
| Commit (main) | 2bfe5e5 + this report |
| OS | macOS 27.2.1 arm64, 16 GB, 8 CPU |
| Claude Code | 2.1.235 |
| Node | v24.14.1 |

## Plugin

| Check | Command | Result | Evidence |
|---|---|---|---|
| Manifest valid | `claude plugin validate .` | PASS | "✔ Validation passed" |
| Marketplace added | `claude plugin marketplace add ~/Projects/qa-nexus` | PASS | added `qa-nexus-local` (user settings; backup at `~/.claude/settings.json.bak-qa-nexus`) |
| Plugin installed | `claude plugin install qa-nexus@qa-nexus-local` | PASS | `claude plugin list`: v0.1.0, scope user, enabled |
| 31 agents / 21 commands in installed copy | `ls ~/.claude/plugins/cache/qa-nexus-local/qa-nexus/*/{agents,commands}` | PASS | 31 and 21 files |
| Agents/commands visible in a live session | open a new session, type `/qa-nexus:qa-doctor` | NOT VERIFIED | headless `claude -p` check failed: CLI OAuth session expired |
| Plugin MCP servers | `claude mcp list` | PASS | playwright-mcp 0.0.86, chrome-devtools-mcp 1.14.0, mobile-mcp 1.0.21: Connected |
| Hook guard | `node --test tests/unit/hooks-guard.test.mjs` | PASS | 33 tests (blocks rm -rf, DROP/TRUNCATE, force push, hard reset, remote load tests, remote mutating curl) |

## Tools

| Tool | Version | Status |
|---|---|---|
| semgrep | 1.187.0 (brew) | installed, used by security.static |
| trivy | 0.76.2 (brew) | installed, used by security.static |
| gitleaks | 8.30.1 | installed |
| k6 | 2.3.0 | installed; adapter SKIPPED unless `allowLoadTest` and local host |
| maestro | 2.11.0 | installed; NOT_APPLICABLE on fixture (no `.maestro` flows) |
| playwright / @axe-core/playwright / cspell | 1.57.0 / 4.11.0 / 9.4.0 | installed (npm) |
| lighthouse | via npx | ran in full profile |
| Browser Use, Stagehand, Midscene | – | BLOCKED: need paid LLM API key + owner approval |
| ZAP, Appium | – | NOT INSTALLED (Docker absent; Maestro covers mobile) |

## Platform tests

| Check | Result | Evidence |
|---|---|---|
| `npm test` (unit + integration) | PASS | 56/56 |
| Fixture: known defects detected (full profile) | 10/10 (one via API only) | broken link 404, overflow at 320px, button spacing, img alt, input label, "Recieve"/"acount", `/api/users` missing key, `/api/admin` no auth (S1), `/api/slow` 1502 ms, console error. The invalid-email form is caught as `POST /api/signup: unexpected status`; the browser form itself is not submitted by any adapter |
| `run --profile quick` on fixture | PASS | 16 findings, coverage 8/32 (25%), gate NOT READY with reasons, 63 report files |
| `run --profile full` on fixture | PASS with expected BLOCKED | 18 findings; web.visual / web.matrix / web.gen-regression BLOCKED "adapter not built" at that commit (gaps stream pending) |
| Gate verdicts | PASS | `tests/unit/orchestrator-gate-status.test.mjs` (READY, CONDITIONALLY READY, NOT READY, INSUFFICIENT EVIDENCE) |
| Resume reruns only non-DONE tasks | PASS | engine + CLI e2e unit tests (stream A) |
| Reports present | PASS | md (full, executive, 8 area reports, register, traceability, coverage, readiness), json, csv, junit.xml, report.html, report.pdf, allure-results/ |
| Dashboard serves | PASS | HTTP 200 on 127.0.0.1:4611; path traversal → 404. UI not inspected visually |
| Secret redaction | PASS | redaction unit tests; gitleaks on repo: only 4 intentional fakes (in `.gitleaksignore`) |
| CI workflows run on GitHub | NOT RUN | workflows pushed; no PR opened yet |
| AI agent tasks executed by Claude | NOT RUN | headless runs mark them SKIPPED by design; needs a live `/qa-nexus:qa-full` |

## Readiness

The deterministic platform (discovery, adapters, findings, coverage, gate, reports, dashboard, plugin install) is working and tested on the fixture. Not yet proven: agents running live in Claude, CI on GitHub, and any run on a real application. See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
