# Security policy

QA Nexus runs tests against other people's apps and spawns external tools, so we take reports about the engine, the guard hook (`hooks/guard.mjs`), evidence redaction and the report/dashboard output seriously.

## Reporting a vulnerability

**Do not open a public issue.** Use GitHub's private reporting: **Security → Report a vulnerability** on https://github.com/nexbit-labs/qa-nexus. Include the version (`npm ls qa-nexus` or `qa-nexus doctor`), reproduction steps and impact.

- Acknowledgement within 3 working days, a first assessment within 10.
- We fix, release, then publish an advisory crediting you (unless you prefer otherwise). Please allow 90 days before public disclosure.

## In scope
- Bypass of the AUDIT_ONLY guard (a destructive command or write outside the target's `.qa-nexus/` getting through).
- Secrets or personal data leaking into reports, evidence, logs or the dashboard (redaction failures).
- Path traversal, command injection or unsafe deserialization in the CLI, engine, adapters or dashboard server.
- Supply chain: the published npm package or release workflow.

## Out of scope
- Vulnerabilities in third-party tools (semgrep, trivy, k6, Playwright and the rest): report them upstream.
- Findings QA Nexus reports about *your* app.
- Running load or intrusive tests against systems you do not own. Don't.

## Supported versions
Only the latest minor release gets fixes while we are on 0.x.

## Safe harbor
Good-faith research within this policy is welcome; we will not pursue legal action for it.
