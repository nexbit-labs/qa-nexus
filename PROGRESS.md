# QA Nexus — progress (resume from here)

Spec: the "QA NEXUS — Enterprise Multi-Agent AI QA Platform" prompt (pasted 2 Dec 2026).

## Decisions made
- Location: ~/Projects/qa-nexus (git repo, no commits yet).
- Core: Node ESM, stdlib only (node:test for tests). Optional deps: playwright, @axe-core/playwright, cspell (installed).
- Plugin layout: flat `agents/` with team prefix in filenames (subfolders may not be discovered), `commands/` for the 21 /qa-* commands (namespaced /qa-nexus:qa-*), `skills/`, `hooks/hooks.json` with an AUDIT_ONLY guard.
- Deterministic engine (orchestrator/) runs tool adapters; AI agents run via Claude subagents and record status through the CLI.
- Install lean: semgrep + trivy via brew (installed). Skip ZAP/Appium/Docker (heavy); Browser Use/Stagehand/Midscene = BLOCKED (need paid LLM API keys + approval).
- Token budget: Sonnet default, no advisor, one session, lean tests.

## Environment (discovered)
macOS 27.2.1 arm64, 16 GB, 8 CPU, 92 GB free. Claude Code 2.1.235.
Present: node 24, npm, pnpm, bun, python 3.15, uv, java 17, git, brew, adb, Android Studio, Xcode + iOS 27 sim, maestro 2.11, gitleaks 8.30, k6 2.3, Chrome, Safari.
Missing: docker, emulator on PATH, appium, lighthouse (use npx), zap, allure, cspell (now npm), semgrep/trivy (installed).
Plugins already present: superpowers, gstack (skills), frontend-design, code-review, claude-security, skill-creator, context7, ponytail.

## Task graph
| ID | Task | Deps | Status |
|----|------|------|--------|
| T0 | Env discovery + repo init | – | DONE |
| T1 | orchestrator: state, engine (pool=4, retry, timeout, resume) | T0 | DONE |
| T2 | discover (stack, routes, APIs, entities, integrations, roles) | T0 | TODO |
| T3 | adapters: web crawl+axe+overflow, content, api, security, perf, mobile | T1 | TODO |
| T4 | defects, coverage, gate, redact, router, reports (md/json/csv/junit/html) | T1 | TODO |
| T5 | 31 agents, 21 commands, skills, hooks, .mcp.json, manifest | T0 | TODO |
| T6 | fixture app with known defects + unit/integration/smoke tests | T3,T4 | TODO |
| T7 | dashboard | T4 | TODO |
| T8 | CI workflows | T6 | TODO |
| T9 | docs (20 files) + tool registry | T5 | TODO |
| T10 | install plugin locally, validate, verification report | all | TODO |

## T1 notes
- `orchestrator/state.mjs`: one JSON file, atomic tmp+rename write. Default location `.qa-nexus/` (gitignored).
- `orchestrator/engine.mjs` `runTasks(tasks, {concurrency=4, retries=2, timeoutMs=60s, statePath})`: tasks `{id, deps, run(signal)}`; timeout aborts the signal; failed/skipped deps cascade to `skipped`; cycles marked skipped; resume reruns everything not `done`.
- Test: `node --test tests/unit/engine.test.mjs` (4/4).
- Next: T2 (discover) and T5 (agents/commands) only need T0; T3/T4 need T1.

## Status 2026-12-02 (lead)
DONE and merged on main: T1 core, T2 discovery, T3 adapters + fixture, T4 defects/coverage/gate/reports, T5 plugin (31 agents, 21 commands, 3 skills, guard hook, MCP), T6 tests (56 pass), T7 dashboard, T8 CI workflows (not yet run on GitHub), T9 docs, T10 plugin installed (user scope) + docs/VERIFICATION_REPORT.md.
IN PROGRESS: branch claude/web-gaps-* (web.auth, web.visual, web.matrix, web.rbac, web.gen-regression).
NOT VERIFIED: agents in a live session (`/qa-nexus:qa-doctor`), CI run on GitHub, first real target (Nivasto).
