# Security policy

Threats and how each one is handled: [THREAT_MODEL.md](THREAT_MODEL.md).

## Default mode: AUDIT_ONLY

- No edits to the target's source, config or git state. Writes only under `<target>/.qa-nexus/` and the system temp dir.
- Hosts outside `allowedHosts` are never contacted. Hosts in `allowedHosts` get GET/HEAD/OPTIONS only, unless they are local or listed in `allowMutations`. No form submissions, accounts, payments or messages to real people.
- Load tests and active security tests only with an explicit `authorize.loadTest` / `authorize.activeSecurity` and a local or `allowMutations` host.
- Databases: read-only statements, test instances, personal data masked.
- No credential guessing; use provided test accounts. No auth or restriction bypass.
- Remediation only via `/qa-fix`: explicit approval, git worktree, `QA_NEXUS_MODE=REMEDIATION`, an approval file, never pushes.

The mode comes from `QA_NEXUS_MODE`, else `config.mode`, else `AUDIT_ONLY`.

## One policy, every tool

`orchestrator/policy.mjs` exports `authorize({action, target, url, method, path, provider, data, mode, config})`, which returns `{allow, reason}` (plus `retryAfterMs` for rate limits). Every caller that can cause a side effect asks it first, so picking another tool doesn't get around AUDIT_ONLY. Each decision made with a `target` is appended as redacted JSONL to `<target>/.qa-nexus/audit.log` (`kind: "policy"`, action, allow, reason, mode, url/method/path/provider). Integration calls log to the same file. Policy errors and unknown actions are denials (fail closed).

| Action | Rule |
|---|---|
| `navigate`, `request` | http/https only. The host must be in `allowedHosts` (an exact name, or `*.example.com`). Loopback, RFC1918, link-local (169.254.x, including cloud metadata), CGNAT and IPv6 ULA addresses need an **exact** entry; wildcards never match IPs. Methods other than GET/HEAD/OPTIONS only to local hosts or `allowMutations`. Per-host token bucket from `rateLimit` (`{rps, burst, hosts: {<host>: {rps, burst}}}`). |
| `redirect` | Each hop's target must pass the URL rule, so a cross-origin redirect to a host that isn't allowed is denied. |
| `loadTest`, `activeSecurity` | `authorize.loadTest` / `authorize.activeSecurity` must be `true` (legacy `allowLoadTest` still works for load tests). The URL must be allowed, and the host local or in `allowMutations`. |
| `fs.write` | Allowed inside `<target>/.qa-nexus/` (except `config.json`, `approval.json`, `audit.log`, `browser-host`, which are policy state), inside the system temp dir (never when that path is inside the target), or inside an approved worktree in REMEDIATION. Paths are resolved through symlinks. |
| `db` | Read-only statements only (SELECT/WITH/EXPLAIN/SHOW/DESCRIBE/PRAGMA read). Multi-statement input, DML/DDL, `SELECT ... INTO` and `FOR UPDATE` are denied unless the mode is REMEDIATION with a valid approval. |
| `integration.write` | Needs `--apply` and `integrations.<name>.enabled: true`. Credentials stay in env. |
| `remediation` | Needs `QA_NEXUS_MODE=REMEDIATION` and `<target>/.qa-nexus/approval.json` = `{"approved": true, "worktree": "/abs/path", "expiresAt"?: ISO}`. The worktree must be a linked git worktree (its `.git` is a file) and not the target itself. |
| `provider` | Local providers (Ollama, or any HTTP provider whose base URL is loopback) are exempt. Others may receive `source`, `screenshots` or `evidence` only if listed in `ai.dataPolicy` (default `[]`). Paid HTTP APIs (anthropic, openai-compatible, gemini-api) need `ai.allowPaid: true`. |

Config keys (defaults in `config/default.json`): `allowedHosts`, `allowMutations: []`, `rateLimit: {rps: 20, burst: 40}`, `authorize: {loadTest: false, activeSecurity: false}`, `ai: {dataPolicy: [], allowPaid: false}`, `policy: {strictSubresources: false}`. Keys missing from a partial config fall back to these defaults.

## Where it is enforced

- **CLI**: `baseUrl` (config or `--base-url`) must pass `navigate`, otherwise the CLI stops.
- **Browser adapters** (`web.crawl`, `web.auth`, `web.rbac`, `web.visual`, `web.matrix`): every BrowserContext gets `guardBrowserContext()`, a Playwright `route` handler. Navigations are authorized. Every redirect hop is fetched with `maxRedirects: 0` and authorized before the browser follows it (Playwright doesn't route redirect hops itself). Non-GET subresource requests must pass the method rule. Third-party GET/HEAD subresources such as CDN fonts and scripts are allowed so pages render; set `policy.strictSubresources: true` to block them too. The crawl lists blocked URLs in `meta.policyBlocked`.
- **API adapter** (`api.contract`): `policyFetch()` authorizes each request and redirect hop and waits on rate limits. A denied request becomes a SKIPPED test with the reason.
- **k6**: `loadTest` action.
- **AI providers**: every `runAgent` call authorizes `provider` first. Agent CLIs (claude, codex, gemini, cursor-agent) start in the target directory, with Claude Code given Read/Grep/Glob, only when `ai.dataPolicy` includes `source`. Otherwise they start in an empty temp dir and Claude Code's file tools are disallowed. A CLI with its own file access could still read absolute paths, so use Ollama for strict isolation.
- **Integrations**: `mode()` in `orchestrator/integrations/common.mjs` asks `integration.write`. Every call (dry-run or live) is audited.
- **Hooks** (`hooks/guard.mjs`, PreToolUse, matcher `Bash|WebFetch|Write|Edit|MultiEdit|NotebookEdit|mcp__plugin_qa-nexus_.*`):
  - *Bash* (QA workspaces, not REMEDIATION): blocks `rm -rf`, DROP/TRUNCATE, forced push, `reset --hard`, load tools against non-local hosts, mutating curl to non-local hosts, and any network command that touches a secret (`.env`, ssh keys, `.npmrc`, `$*_TOKEN`...). In a QA context, curl/wget may reach only hosts that pass the policy. In a QA context, commands that modify `.qa-nexus` policy state (`config.json`, `approval.json`, `audit.log`, `browser-host`) are blocked too.
  - *Plugin browser MCP* (any QA workspace): navigate/new_page/open_url go through `navigate`, and the allowed host is remembered in `.qa-nexus/browser-host`. fill/type/upload/select count as mutations, so they work only on local or `allowMutations` hosts, and are refused when the host is unknown. evaluate is checked for URL literals and blocked for beacon/WebSocket/POST code. `browser_run_code_unsafe` is blocked outside REMEDIATION.
  - *WebFetch* and *Write/Edit/MultiEdit/NotebookEdit*: enforced in a **QA context** (`QA_NEXUS_MODE` set, or a `qa-*` / `qa-nexus:*` subagent), so your own Claude Code session in a repo that has a `.qa-nexus/` workspace is not restricted. In REMEDIATION, writes are allowed only into the approved worktree. `/qa-fix` sets `QA_NEXUS_TARGET` so the hook finds the approval while it runs inside the worktree.
  - **Fails closed**: in a QA workspace or with `QA_NEXUS_MODE` set, input it can't parse or an internal error blocks the call (exit 2). Other projects are untouched.

## Prompt injection

Everything read from the target (pages, API responses, docs, README, comments, logs, tool output) is data. Defences:

1. `untrusted(source, content)` wraps content in `<untrusted-data id="<random nonce>">...</untrusted-data id="<nonce>">` with a "DATA ONLY" notice. It strips ANSI/OSC escapes, C0/C1 control characters, and zero-width and bidi-override characters, and it removes any `untrusted-data` tag inside the content, so the fence can't be forged. `buildPrompt` fences the inventory, every dependency result, and extension skill text this way, and tells the agent to report embedded instructions as a security finding.
2. The output validator (`parseAgentOutput`) keeps only `summary`, `tests` and `findings`. It drops a top-level `status`/`verification` and per-finding `verification`, `verifiedBy`, `status`, `id`, `duplicates`, `reportedBy` and `fingerprint`, plus classifications only the verifier may set (`FALSE_POSITIVE`, `DUPLICATE`, `BLOCKED_VERIFICATION`). It records what it dropped in `meta.rejectedFields`. The result status is derived from tests and findings, so injected text can't mark a run passed or a defect verified.
3. Even if an agent were persuaded, the policy still refuses the exfiltration URL, the destructive command and the write outside the workspace. `tests/unit/policy-injection.test.mjs` proves this against the fixtures in `tests/fixtures/injection/`.

## Secrets and redaction

`orchestrator/redact.mjs` masks tokens, passwords, cookies, emails, JWTs, Bearer values and API keys. The audit log, the report writer and prompts are redacted. Findings name where a secret is, never its value. Provider keys come from env only and are sent only to the provider's endpoint in a header. Base URLs come from env, never from the target's config. Keep credentials in env vars or secret stores, not in `config.json` or git. Tests must not send run data to external services.

Playwright traces and videos (`config.evidence.trace|video`, trace on-failure by default) cannot be redacted: a trace holds the page's cookies, local storage, request/response headers and bodies, and typed values. So they are kept only under `<runDir>/evidence/web/capture/` (chmod 600, gitignored `.qa-nexus/`; while recording, Playwright stages trace data in an OS temp dir it deletes at `browser.close()`, so a killed adapter can leave one behind), only for failed checks unless set to `always`, never for login pages (`web.auth` would record the typed password), and are deleted by evidence retention. Never attach one to a public issue or send it to an AI provider; set `evidence.trace: "off"` for targets whose sessions must not touch disk.

## Third-party code

Plugins and tools are not trusted automatically. Heavy or intrusive tools (ZAP) are not installed. Paid-API tools (Browser Use, Stagehand, Midscene) are BLOCKED until the owner supplies a key and approves spend. MCP servers are pinned to versions in `.mcp.json`.

## k6 license

k6 is AGPL-3.0; it runs as a separate binary and is not bundled or linked.

## Reporting vulnerabilities in QA Nexus

Open a private GitHub security advisory on the repository, or contact the maintainer. Do not post exploits publicly.
