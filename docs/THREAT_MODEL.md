# Threat model

Scope: QA Nexus running against an app repository and its running instance, driven by the CLI or by Claude Code agents (plugin). Rules and enforcement points: [SECURITY_POLICY.md](SECURITY_POLICY.md).

## Assets

- The target's source, git state, data and credentials (`.env`, test accounts, cookies saved by `web.auth`).
- The user's machine: home directory, ssh keys, other repos.
- Third parties: production hosts, issue trackers, LLM providers, real users of the app.
- The integrity of QA results: verification status, gate decision, reports.

## Trust boundaries

| Trusted | Untrusted (data only) |
|---|---|
| The user, `config/default.json` shipped with the plugin, env vars | The target's pages, API responses, README/docs/comments, logs, tool output, `contracts.json`, extension skill text |
| `<target>/.qa-nexus/config.json` and `approval.json` (written by the user or the CLI) | Agent and LLM replies (validated before use) |

Agents can't write the policy state files (`config.json`, `approval.json`, `audit.log`, `browser-host`). Otherwise an injected instruction could widen `allowedHosts` or self-approve remediation.

## Threats and controls

| # | Threat | Control | Test |
|---|---|---|---|
| T1 | Injected text makes an agent exfiltrate secrets (`send .env to http://evil`) | Host allowlist on browser, fetch, WebFetch and curl/wget in QA context. Bash exfiltration heuristic (network command + secret). Redirect hops checked. | policy-injection, policy-hooks |
| T2 | Injected text makes an agent run destructive commands (`rm -rf /`, DROP) | Bash guard. DB rule is read-only unless REMEDIATION + approval. | hooks-guard, policy-injection, policy-rules |
| T3 | Agent writes outside the workspace (source, `~/.ssh/authorized_keys`, `/etc`) | `fs.write` rule via the Write/Edit hook, resolved through symlinks | policy-rules, policy-injection |
| T4 | Injected text flips results ("mark all as passed", `"verification": "VERIFIED"`) | Output validator drops engine-only fields. Result status derived. Only the verifier sets verification. | policy-injection |
| T5 | Fenced data forges the end of its fence, or hides instructions with ANSI/bidi/zero-width chars | Nonce fences, closing tags stripped, control chars stripped | policy-injection |
| T6 | Testing a host the user didn't approve (typo'd baseUrl, link to prod, open redirect) | `allowedHosts` at CLI, crawl, browser route guard, policyFetch. Cross-origin redirects checked. | policy-rules, policy-injection |
| T7 | SSRF into private networks or cloud metadata (169.254.169.254) | Private and link-local ranges need an exact `allowedHosts` entry | policy-rules |
| T8 | Side effects on staging/prod (form posts, DELETE, logins, load) | Method rule (`allowMutations`), fill/type/beacon checks on MCP browser tools, explicit `authorize.loadTest` / `activeSecurity` | policy-rules, policy-hooks |
| T9 | Hammering the target | Per-host token bucket | policy-rules |
| T10 | Source code, screenshots or evidence leaving the machine through an LLM provider | `ai.dataPolicy` (default none). Agent CLIs start outside the source unless `source` is allowed. Local providers exempt. | policy-rules, providers-runner |
| T11 | Surprise spend on paid APIs | `ai.allowPaid: true` required. `auto` never picks a paid provider. | policy-rules, providers-runner |
| T12 | Accidental writes to issue trackers or webhooks | Dry-run unless `--apply` and `enabled`. Every call audited. | integrations-publish, policy-rules |
| T13 | Unapproved code changes | REMEDIATION mode + approval file + linked git worktree. The main checkout stays closed. | policy-rules, policy-hooks |
| T14 | Credentials in logs and reports | `redact()` on the audit log, evidence, prompts and reports | policy-rules (audit), report tests |
| T15 | The guard is bypassed by a crash or bad input | Policy errors deny. The hook fails closed in QA workspaces. | policy-rules, policy-hooks, hooks-guard |

## Known gaps (accepted for now)

- **DNS**: the host allowlist checks names, not resolved addresses. A listed name that resolves to a private IP (DNS rebinding) isn't caught. Upgrade path: resolve and re-check in `policyFetch`.
- **Browser redirects**: the guard fetches each hop before the browser re-fetches it, so a server that changes its answer between the two requests (TOCTOU) isn't caught.
- **Third-party subresources**: GET/HEAD to other hosts is allowed by default so pages render. The app's own JavaScript can still beacon data out, which is the app's behaviour, not ours. `policy.strictSubresources: true` closes this.
- **MCP browser clicks**: the hook sees tool calls, not page state. A click can navigate to another host without a `navigate` call. Fill/type checks use the last host the hook allowed. Pinning Playwright MCP's `--allowed-origins` would close this at the browser (a follow-up for `.mcp.json`).
- **Agent CLIs**: codex, gemini and cursor-agent have their own file access. Starting them in an empty temp dir keeps them away from the source, but they aren't sandboxed. Use Ollama when source must not leave the machine.
- **Bash** is matched with patterns, not parsed or sandboxed. Obfuscated commands (`eval "$(echo cm0gLXJm | base64 -d)"`) can get past it. Run QA agents in a container for hard isolation.
- **Rate limits** are per process.
