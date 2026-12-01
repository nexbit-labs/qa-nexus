# Editions and the open-core boundary

**Status: planning only. Nothing in this document is built.** It exists so contributors know what will stay open and so the code keeps clean seams.

## Promise
The CLI, engine, adapters, agents, commands, reports, local dashboard and SDK stay **Apache-2.0 and fully functional offline for a single user or team**. We will not remove or cripple an existing OSS feature to sell it.

## What stays open source
| Area | Includes |
|---|---|
| Engine | planner, router, task state, budget, gate, coverage, defect consolidation |
| Adapters & agents | all test adapters, all `qa-*` agents/commands/skills, guard hook |
| Outputs | all report formats, local dashboard, CI templates |
| Extensibility | SDK, provider interface, adapter contract |
| Local storage | file-based runs under `<target>/.qa-nexus/` |

## What a hosted SaaS / enterprise edition could add
Things that only make sense with a server, an organization or a service obligation:
- Hosted multi-tenant dashboard with org/projects, history and trends across repos.
- SSO (SAML/OIDC), SCIM, role-based access to runs and findings, audit log.
- Managed remote runners (browsers, devices, load generators) with quotas and isolation.
- Cross-run analytics, flaky-test and regression intelligence over time.
- Policy packs, approval workflows, retention and compliance exports; support SLAs.

## Architecture seams (describe, do not build)
These are the interfaces a hosted edition would implement, kept narrow so the OSS code never depends on a closed one.

1. **Run storage.** Today `orchestrator/state.mjs` reads/writes files under `.qa-nexus/runs/<id>/` (`state.json`, `findings.json`, evidence). Seam: a `RunStore` interface (`createRun, readState, writeState, appendResult, putEvidence, listRuns`) with the file implementation as default. A hosted store (object storage + database) would be a second implementation. Evidence paths stay run-relative so they are store-agnostic.
2. **Auth and identity.** The local dashboard has no users. Seam: a request-context (`principal`, `org`, `project`) passed to the dashboard handlers and store calls; local mode supplies a single implicit principal. Auth providers plug in at the HTTP edge, not in the engine.
3. **Multi-tenancy.** Everything addressed by `(org, project, runId)` instead of a filesystem path; the file store maps that to a directory. No global singletons.
4. **Remote runner.** Adapters are functions that spawn tools on the local machine. Seam: an `Executor` (`spawn(cmd, args, opts) → {code, stdout, files}`) that adapters use instead of `child_process` directly; a remote executor ships the command to an isolated worker and streams back results and evidence. The AUDIT_ONLY guard policy is enforced on the executor side as well.
5. **Model provider.** Agent execution goes through the provider interface (`orchestrator/providers/`), so a hosted edition can meter and route model calls.
6. **Events.** Task and finding changes emitted as events (already implied by `task <id> <status>`), letting a hosted layer drive webhooks, notifications and billing without touching adapters.

## Licensing mechanics
- Hosted/enterprise code lives in a **separate repository** under a commercial license; this repo never imports it.
- Contributions here are DCO-signed Apache-2.0, with no CLA, so we cannot relicense outside contributions. Anything enterprise-only is written in the separate repo.
- Third-party obligations for a hosted service (notably k6 under AGPL-3.0, see [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md)) need a review before any server-side use.
