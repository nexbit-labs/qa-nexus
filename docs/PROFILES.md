# Profiles

A profile decides which adapters and agents a run schedules, how long and how wide it may go, and what the gate expects. Profiles are data (`orchestrator/profiles.mjs`, shape in `schemas/profile.schema.json`). Pick one with `--profile <name>`.

| Profile | Adapters | Agents | Limit | Concurrency | Min coverage | Token budget |
|---|---|---|---|---|---|---|
| `smoke` | crawl, static security | none | 5 min | 2 | - | 0 |
| `quick` (default) | crawl, API contract, static security | adapter-backed | 10 min | 4 | - | 150k |
| `standard` | quick + spelling + Lighthouse | adapter-backed | 30 min | 4 | 40% | 250k |
| `deep` (alias `full`) | all | all 29 + qa-31..38 | 90 min | 4 | 60% | 600k |
| `enterprise` | all | all 29 + qa-31..38 | 180 min | 4 | 80% + stricter gate | 1.5M |
| `diff` | only what `git diff --base` affects (via `orchestrator/intel/impact.mjs`), plus static security | adapter-backed | 15 min | 4 | - | 150k |
| `security` | static security | qa-16, qa-19 | 15 min | 4 | - | 150k |
| `visual` (alias `ui`) | crawl, spelling, visual, matrix | adapter-backed | 30 min | 4 | - | 150k |
| `mobile` | Maestro | adapter-backed | 30 min | 4 | - | 150k |
| `api` | API contract | qa-14 | 10 min | 4 | - | 150k |
| `perf` | Lighthouse, k6 | qa-24, qa-25 | 30 min | 4 | - | 150k |

"Limit" caps each adapter's timeout (`timeouts.adapterMs` becomes the smaller value). "Min coverage" becomes the gate check `item coverage %` (`gate.minCoveragePct`). The token budget fills `budgets.maxRunTokens` only if you did not set one. A profile can tighten what your config says; it never loosens it.

Agent tasks stay SKIPPED in headless runs unless `--agents` (see CONTRACTS.md).

## Capability-selected agents

- `qa-20-android-tester` / `qa-21-ios-tester`: only when discovery finds android / ios.
- qa-31..38 run in `deep` and `enterprise`. Everywhere except `smoke` they also run when their capability is present: `qa-36` (LLM SDK in package.json/requirements: openai, @anthropic-ai/sdk, langchain...), `qa-37` (locale files or an i18n library), `qa-32` and `qa-38` (a git repo with history). `qa-31`, `qa-33`, `qa-34`, `qa-35` need `deep`/`enterprise`.

## Safety

Every profile has `safety: { mutations, loadTest, activeSecurity }`, all `false`. Only `perf` sets `loadTest: true`, which merely lifts the ceiling: k6 still needs `config.allowLoadTest` and a local host. In any other profile `allowLoadTest` is forced off for the run.

## diff

```bash
qa-nexus run --profile diff --base origin/main
```

Tasks are ordered by risk and each carries `items` (the affected inventory ids). Without `--base` it stops with the fix.

## Custom profiles

In `.qa-nexus/config.json`:

```json
{ "profiles": { "nightly": { "extends": "standard", "adapters": ["web.crawl", "web.visual"], "coverage": { "minItemsPct": 25 }, "timeLimitMin": 45 } } }
```

`extends` takes any built-in; omitted fields come from it (or from safe defaults). Invalid profiles fail with the reason; adapter ids must exist (or come from an extension).

## Old names

`ui` -> `visual`, `full` -> `deep`. `api` and `perf` are unchanged.
