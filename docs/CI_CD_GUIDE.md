# CI/CD guide

Workflows are in `.github/workflows/` on the reports branch (committed there). They use pinned action versions and `permissions: contents: read`. They never merge, deploy or publish findings.

| Workflow | Trigger | What it does |
|---|---|---|
| `qa-pr` | pull_request, manual | `npm test` + build check (if a `build` script exists); Gitleaks; Semgrep (container, `--config auto --error --metrics off`); Trivy fs (HIGH,CRITICAL); optional `regression` job; optional `ai-review` |
| `qa-scheduled` | Monday 03:00 UTC, manual | Full deterministic profile, report, artifact upload (30 days) |
| `qa-release-gate` | `workflow_call` (inputs: `profile`, `base-url`, `start-cmd`) | Runs the profile, builds reports, uploads artifacts, fails unless the gate status is READY or CONDITIONALLY READY |

## Configure for your app

Repository **variables**: `QA_START_CMD` (command that starts the app) and `QA_BASE_URL`. If unset, the `regression` job is skipped. Repository **secret** `ANTHROPIC_API_KEY` is optional: without it AI steps are skipped, and the AI step is currently a placeholder.

Call the gate from a release workflow:

```yaml
jobs:
  qa:
    uses: ./.github/workflows/qa-release-gate.yml
    with: { profile: full, base-url: "http://localhost:3000", start-cmd: "npm start" }
```

## Important caveats (verify before relying on CI)

- The regression, scheduled and gate jobs call `node bin/qa-nexus.mjs ...`, which is **PLANNED** and not on any branch yet. Until it lands those jobs will fail. The unit, Gitleaks, Semgrep and Trivy jobs do not need it.
- `qa-release-gate` reads `.status` from `gate.json`, while the engine's `gate.mjs` writes `{pass, checks}`; the READY/NOT READY status is computed by the report writer. The CLI must write a compatible `gate.json`. Tracked in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
- Semgrep `--config auto` contacts semgrep.dev for rules.
- The workflows have not been run on GitHub yet; see [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md).

## Using QA Nexus on another repo's CI

Install the engine (`npm ci`) in the job, start the app, run the profile with `--base-url`, upload `.qa-nexus/runs/*/reports/`. Keep secrets in GitHub Actions secrets; never in `config.json`.
