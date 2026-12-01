# External integrations

`qa-nexus publish --to github|jira|azure|notify|otel|sentry [--apply]`. Code: `orchestrator/integrations/`. Tests: `tests/unit/integrations-*.test.mjs` (fake HTTP servers, no network).

## Safety model
- **Dry-run by default.** Without `--apply` the payload is printed (redacted) and nothing is sent.
- Live only when **all** hold: `--apply`, `integrations.<name>.enabled: true` in `.qa-nexus/config.json`, and credentials in env. Otherwise it stays dry-run and says why.
- Credentials come from env only, never config. Webhook URLs count as credentials.
- Every call (dry-run, live, skipped duplicate) appends a redacted JSON line to `<target>/.qa-nexus/audit.log`.
- Issue creation dedupes by finding fingerprint (`.qa-nexus/integrations/published.json`, per tracker, persisted after each issue). Only open findings that are CONFIRMED_DEFECT or VERIFIED, at or above `minSeverity` (default `S2`), are filed.

| `--to` | Config key | Config | Env |
|---|---|---|---|
| `github` | `github-issues` | `repo`, `labels`, `ghBin` (uses the `gh` CLI) | `GH_TOKEN` or `GITHUB_TOKEN` |
| `jira` | `jira` | `baseUrl`, `project`, `issueType` | `JIRA_EMAIL`, `JIRA_API_TOKEN` |
| `azure` | `azure-devops` | `orgUrl`, `project`, `type` (Bug) | `AZURE_DEVOPS_TOKEN` (PAT) |
| `notify` | `notify` | `format`: `slack` (default, `{text}`) or `json` | `NOTIFY_WEBHOOK_URL` |
| `otel` | `otel` | `endpoint` (optional) | optional `OTEL_EXPORTER_OTLP_HEADERS` |
| `sentry` | `sentry` | `baseUrl`, `org`, `project` | `SENTRY_AUTH_TOKEN` |

- `otel` always writes `runs/<id>/otel.json` (OTLP/JSON: root span per run, child span per task/adapter). It POSTs to `<endpoint>/v1/traces` only with `endpoint` set, enabled, and `--apply`.
- `sentry` is read-only: fetches unresolved issues and correlates them with open findings by route or source filename, writing `sentry.json`. It needs `enabled` + token but not `--apply`; otherwise it shows the request it would make.
- Defect dedupe is local: an issue deleted in the tracker is not re-filed; delete its entry in `published.json` to force it.

Example config:
```json
{ "integrations": { "jira": { "enabled": true, "baseUrl": "https://acme.atlassian.net", "project": "QA" } } }
```
