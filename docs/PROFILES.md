# Profiles

A profile decides which adapters and agents a run schedules, how long and how wide it may go, and what the gate expects. Profiles are data (`orchestrator/profiles.mjs`, shape in `schemas/profile.schema.json`). Pick one with `--profile <name>`.

| Profile | Adapters | Agents | Limit | Concurrency | Min coverage | Token budget |
|---|---|---|---|---|---|---|
| `smoke` | crawl, static security | none | 5 min | 2 | - | 0 |
| `quick` (default) | crawl, API contract, static security | adapter-backed | 10 min | 4 | - | 150k |
| `standard` | quick + spelling + Lighthouse + OTP/auth UX | adapter-backed | 30 min | 4 | 40% | 250k |
| `deep` (alias `full`) | all | all 29 + qa-31..38 | 90 min | 4 | 60% | 600k |
| `enterprise` | all | all 29 + qa-31..38 | 180 min | 4 | 80% + stricter gate | 1.5M |
| `diff` | only what `git diff --base` affects (via `orchestrator/intel/impact.mjs`), plus static security | adapter-backed | 15 min | 4 | - | 150k |
| `security` | static security | qa-16, qa-19 | 15 min | 4 | - | 150k |
| `visual` (alias `ui`) | crawl, spelling, visual, matrix, states | adapter-backed | 30 min | 4 | - | 150k |
| `mobile` | Maestro | adapter-backed | 30 min | 4 | - | 150k |
| `api` | API contract | qa-14 | 10 min | 4 | - | 150k |
| `perf` | Lighthouse, k6 | qa-24, qa-25 | 30 min | 4 | - | 150k |

"Limit" caps each adapter's timeout (`timeouts.adapterMs` becomes the smaller value). "Min coverage" becomes the gate check `item coverage %` (`gate.minCoveragePct`). The token budget fills `budgets.maxRunTokens` only if you did not set one. A profile can tighten what your config says; it never loosens it.

Agent tasks stay SKIPPED in headless runs unless `--agents` (see CONTRACTS.md).

## Capability-routed adapters

Skipped with a reason when the target lacks the input.

- `api.schemathesis` (standard, security, deep, enterprise): needs an OpenAPI document: a repo file, `config.openapi` / `config.schemathesis.spec`, or one found on the API host (`/docs-json` for NestJS and the other well-known paths, see CONFIGURATION.md). The same failure on 6+ operations is reported once (for example "Undocumented status code 401" on every secured route).
- `api.contract` without a `contracts.json` derives its checks from that OpenAPI document: every GET without path or required query parameters; secured operations must answer 401 without credentials, public ones their 2xx and the `required` keys of the response schema.
- `ai.promptfoo` (deep, enterprise): needs a `promptfooconfig.*` or an LLM SDK dependency (or `config.ai.config`).
- `content.i18n` (standard and above): needs locale files or an i18n library.
- `data.faker` (deep, enterprise, or any profile when `config.testData` is set).

## Capability-selected agents

- `qa-20-android-tester` / `qa-21-ios-tester`: only when discovery finds android / ios.
- qa-31..38 always run in `deep`/`enterprise` (except `smoke`, which never runs them). Elsewhere each follows its description: `qa-31` an existing test suite, `qa-32` the `diff` profile, `qa-33` an OpenAPI spec or specs/PRD directory, `qa-34` `config.roles`, `qa-36` an LLM SDK or promptfooconfig, `qa-37` locale files or an i18n library, `qa-38` at least 3 earlier runs. `qa-35` (root cause) needs `deep`/`enterprise`.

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
