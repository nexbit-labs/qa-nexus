# Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `/qa-nexus:qa-*` commands missing | Plugin not installed or session not restarted | `claude plugin marketplace add ~/Projects/qa-nexus`, `claude plugin install qa-nexus@qa-nexus-local`, new session |
| Marketplace add fails | Path wrong, or no `.claude-plugin/marketplace.json` (plugin branch not merged) | Check the file exists in the checkout you point at |
| Adapter status BLOCKED "tool X not installed" | Optional tool missing | Install it (`brew install semgrep trivy gitleaks k6`, `npm i`), rerun; this is intended behavior |
| Browser adapters skipped "no baseUrl configured" | `baseUrl` unset | Set it in `.qa-nexus/config.json` or pass `--base-url`; start the app first |
| Playwright "browser not found" | Browsers not downloaded | `npx playwright install chromium` |
| `mobile.maestro` BLOCKED "no booted Android emulator/iOS simulator" | No device running | `xcrun simctl boot <udid>` or start an Android emulator; Maestro needs Java |
| Lighthouse BLOCKED | Not installed globally | `npx lighthouse` works on demand, or `npm i -g lighthouse`; Chrome required |
| Bash command blocked "AUDIT_ONLY guard blocked" | Hook doing its job | Use a local target, or `/qa-fix` for approved remediation; do not disable the hook |
| Load test refused | `allowLoadTest` false, or non-local host | Set `allowLoadTest: true` and use a local/staging host listed in `allowedHosts` |
| MCP server fails to start | `npx` needs network on first use; Node too old | Check network, Node ≥ 20, `claude mcp list` |
| Trivy slow or fails first run | Downloads vulnerability DB | Allow network once |
| Gate says INSUFFICIENT EVIDENCE / NOT verified | No results for a required check (build, API) | Run the relevant profile or set the `gate.require*` key to false deliberately; it never passes silently |
| Run interrupted | – | `/qa-nexus:qa-resume`; only non-DONE tasks rerun |
| CI job fails | CI has not yet run on GitHub | Check the job log; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) |
| Firefox headless crashes | Known on this Mac | Use `browsers: ["chromium"]` (+ webkit) |
| PDF missing from reports | No headless Chrome found | Install Chrome; other formats are unaffected |
| `npm test` fails | Run from repo root; Node ≥ 20 | `node --test tests/unit` |

Logs and evidence: `<target>/.qa-nexus/runs/<runId>/` (`state.json` shows each task's status and blocker).
