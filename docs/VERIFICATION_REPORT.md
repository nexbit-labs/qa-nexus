# Verification report

**Status of every row: PENDING.** The lead fills this in with real command output after merging all streams. Do not mark PASS without evidence (command run, output, date).

| Field | Value |
|---|---|
| Date | PENDING |
| Commit SHA (main) | PENDING |
| Machine | macOS arm64 (fill from `uname -a`) |
| Claude Code version | PENDING (`claude --version`) |
| Node | PENDING |

## 1. Plugin installation

| Check | Command | Result | Evidence |
|---|---|---|---|
| Marketplace added | `claude plugin marketplace add ~/Projects/qa-nexus` | PENDING | |
| Plugin installed | `claude plugin install qa-nexus@qa-nexus-local` | PENDING | |
| 31 agents discoverable | list agents in a new session | PENDING | |
| 21 commands discoverable | type `/qa-nexus:qa-` | PENDING | |
| 3 skills discoverable | | PENDING | |
| Hook guard blocks `rm -rf` | | PENDING | |

## 2. Tool installation (version command run)

| Tool | Command | Version | Result |
|---|---|---|---|
| semgrep | `semgrep --version` | PENDING | PENDING |
| trivy | `trivy --version` | PENDING | PENDING |
| gitleaks | `gitleaks version` | PENDING | PENDING |
| k6 | `k6 version` | PENDING | PENDING |
| maestro | `maestro --version` | PENDING | PENDING |
| playwright / axe / cspell | `npm ls` | PENDING | PENDING |
| MCP: playwright, chrome-devtools, mobile | `claude mcp list` | PENDING | PENDING |

## 3. Smoke tests

| Check | Result | Evidence |
|---|---|---|
| `npm test` (unit + integration) | PENDING | |
| Fixture app: all 10 known defects detected | PENDING | |
| `qa-quick` on fixture produces findings, coverage, gate, reports | PENDING | |
| Resume after kill reruns only non-DONE tasks | PENDING | |
| Reports: md, json, csv, junit, html (pdf, allure-results) present | PENDING | |
| Dashboard starts and shows the run | PENDING | |
| Mobile adapter reports BLOCKED without a device | PENDING | |
| CI workflows run on GitHub | PENDING | |

## 4. Tool verification statuses

Copy final statuses into the Verification column of [TOOLS_REGISTRY.md](TOOLS_REGISTRY.md).

## 5. Deviations and open issues

PENDING (see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)).
