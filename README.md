# QA Nexus

A Claude Code plugin plus a small Node engine for multi-agent QA of any app repo. A QA director agent and 30 specialist agents (teams A–F) interpret results from deterministic adapters (Playwright, axe, Semgrep, Trivy, Gitleaks, k6, Lighthouse, Maestro, cspell), write findings with evidence, compute coverage from a discovered inventory, and apply a configurable release gate. Default mode is **AUDIT_ONLY**: it never edits the target's code.

> **Status (2026-12-02): early, v0.1.0.** Engine, CLI (`bin/qa-nexus.mjs`), adapters, plugin, reports, dashboard, CI workflows and web-gap adapters are merged on `main`. Live agent runs and CI on GitHub are not yet verified. Feature-by-feature status: [docs/STATUS.md](docs/STATUS.md); open gaps: [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md). Nothing is claimed as verified until [docs/VERIFICATION_REPORT.md](docs/VERIFICATION_REPORT.md) says so.

## Install (global, local marketplace)

```bash
cd ~/Projects/qa-nexus && npm install
claude plugin marketplace add ~/Projects/qa-nexus
claude plugin install qa-nexus@qa-nexus-local
```

Details: [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Use

In any repo, inside Claude Code:

```text
/qa-nexus:qa-setup      # create .qa-nexus/config.json
/qa-nexus:qa-doctor     # check tools
/qa-nexus:qa-quick      # smoke run
/qa-nexus:qa-full       # full audit
/qa-nexus:qa-report     # reports
```

25 commands: setup, doctor, discover, plan, full, quick, functional, ui, ux, accessibility, content, api, security, performance, mobile, regression, write-test, record, verify, report, resume, fix, release, requirements, manual. See [docs/QUICK_START.md](docs/QUICK_START.md).

## How it works

Discover the app → inventory → plan → deterministic adapters → up to 4 agents at a time → independent verification → dedupe → coverage → gate → reports. Blocked, skipped and untested areas are always reported; missing evidence never passes. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Docs

| | |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) · [Installation](docs/INSTALLATION.md) · [Quick start](docs/QUICK_START.md) · [Configuration](docs/CONFIGURATION.md) | Setup and design |
| [Agents](docs/AGENT_REGISTRY.md) · [Skills](docs/SKILLS_REGISTRY.md) · [Tools](docs/TOOLS_REGISTRY.md) · [Tool selection](docs/TOOL_SELECTION_MATRIX.md) | What is in it |
| [Testing strategy](docs/TESTING_STRATEGY.md) · [Coverage](docs/COVERAGE_STANDARD.md) · [Security policy](docs/SECURITY_POLICY.md) · [Cost](docs/COST_OPTIMIZATION.md) | Standards |
| [CI/CD](docs/CI_CD_GUIDE.md) · [Reporting](docs/REPORTING_GUIDE.md) | Pipelines and output |
| [Troubleshooting](docs/TROUBLESHOOTING.md) · [Update](docs/UPDATE_GUIDE.md) · [Uninstall](docs/UNINSTALL_GUIDE.md) · [Limitations](docs/KNOWN_LIMITATIONS.md) · [Verification](docs/VERIFICATION_REPORT.md) | Operations |
| [examples/](examples/) | Config samples: web, Android, iOS, full-stack |

## Tools needing approval

Browser Use, Stagehand and Midscene are BLOCKED: they need a paid LLM API key (a Claude subscription does not cover it) and owner approval. ZAP and Appium are not installed (heavy; see registry).

## Develop

```bash
npm test      # node --test tests/unit tests/integration
```

Node ≥ 20, ESM, stdlib only in core. License: [Apache-2.0](LICENSE). Changes: [CHANGELOG.md](CHANGELOG.md).
