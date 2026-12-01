# SDK

`sdk/index.mjs` is the stable public API (Node >= 20, ESM, stdlib only, JSDoc-typed). It never imports anything Claude-specific; Claude Code is just one provider.

```js
import { defineAdapter, defineAgent, defineProvider, runProfile, discover, consolidate,
         computeCoverage, evaluateGate, writeReports, findingSchema, resultSchema } from 'qa-nexus/sdk';
```
(Inside this repo: `../sdk/index.mjs`.) Subpath exports: `qa-nexus` and `qa-nexus/sdk` (the SDK), `qa-nexus/adapters/<area>/<name>` (e.g. `qa-nexus/adapters/security/static`), `qa-nexus/providers` (`runAgents`, `listProviders`, `registerProvider`), `qa-nexus/schemas/finding` and `qa-nexus/schemas/result` (JSON Schema, import with `with { type: 'json' }`), `qa-nexus/package.json`. Verified by `tests/smoke/sdk-imports.test.mjs` (npm pack, install, import each).

## Run a profile
```js
const r = await runProfile({ target: '/path/to/app', profile: 'quick', baseUrl: 'http://localhost:3000', provider: 'auto' });
console.log(r.gate.status, r.findings.length, r.runDir);
```
`runProfile({target, profile = 'quick', baseUrl, provider, max})` plans and runs the adapters (same engine as `qa-nexus run`), then, only when `provider` is given, runs the agent tasks through it (`"auto"`, a provider id, or a `defineProvider()` object), consolidates, and writes reports. Returns `{runDir, state, findings, coverage, gate, reports}`. `baseUrl`'s host must be in the target's `allowedHosts`.

## Pipeline functions
| Function | Does |
|---|---|
| `discover(target)` | Static scan -> inventory `{stack, confidence, items[], unreachable[]}` |
| `consolidate(runDir)` | Merge `results/*.json` findings into `findings.json` (dedupe, stable `DEF-NNNN`, redaction) |
| `computeCoverage(runDir)` | Writes/returns `coverage.json` |
| `evaluateGate(runDir, config)` | Writes/returns the gate verdict `{status, pass, checks, reasons}` |
| `writeReports(runDir)` | Writes md/json/csv/junit/html/allure reports, returns paths |
| `registerProvider(p)`, `listProviders()` | Add a provider to the registry / list availability |
| `loadExtensions(target, config)` | Load custom agents, skills, adapters, providers (+ `problems`) |
| `toResult(id, raw, opts)` | Coerce a raw result into the contract; invalid findings land in `meta.dropped` |

## Builders
### `defineAdapter({id, area, requires?, profiles?, run})`
`id` is `<area>.<name>` and is the task id and the `results/<id>.json` name. `run({runDir, baseUrl, target, config})` returns a (partial) result: `{status?, blocker?, tool?, tests?, findings?, meta?}`. `requires`: `{platforms?: string[], needsUrl?: boolean, deps?: string[], tools?: string[]}`; unmet platform/URL -> SKIPPED with a reason, a missing `tools` binary -> BLOCKED. The adapter joins the `full` profile plus any in `profiles`.

### `defineAgent({name, description, prompt, adapters?, model?, tools?})`
Returns the spec plus `markdown` (frontmatter + prompt) to save as `<target>/.qa-nexus/agents/<name>.md`. `adapters` are the results the agent builds on (its task dependencies).

### `defineProvider({id, available, runAgent})`
```js
export default defineProvider({
  id: 'my-llm',
  async available() { return { ok: !!process.env.MY_KEY, reason: 'MY_KEY not set' }; },
  async runAgent({ prompt, task, runDir, budget, model, signal }) {
    const text = await callMyModel(prompt, { signal, maxTokens: budget.maxTokens });
    return { status: 'DONE', tokens: 1234, output: text };   // or { status: 'BLOCKED'|'FAILED', blocker: '...', tokens: 0, output: '' }
  },
});
```
`output` must be the model's reply: one JSON object `{summary?, tests?, findings: [...]}` (the prompt already asks for it). The runner extracts it, validates every finding against `findingSchema`, forces `verification: UNVERIFIED`, drops invalid findings (listed in `meta.dropped`) and writes `results/agent.<name>.json`. A reply with no parseable object fails the task (one retry).

## Schemas
`findingSchema` and `resultSchema` are JSON Schema (draft-07) objects; `validate(schema, value)` returns an array of error strings. Field meanings: `docs/CONTRACTS.md`. Required finding fields: `title`, `category`, `severity`; everything else is defaulted.

## Providers and config
```json
{ "ai": { "provider": "auto", "model": null }, "extensions": { "agents": [], "adapters": [], "providers": [] } }
```
CLI: `qa-nexus providers`, `qa-nexus agents run [--provider X] [--max N]`, `qa-nexus extensions`.

| id | Backend | Needs |
|---|---|---|
| `claude-code` | `claude -p` | `claude` on PATH |
| `codex` | `codex exec` | `codex` on PATH |
| `gemini` | `gemini -p` | `gemini` on PATH |
| `cursor` | `cursor-agent -p` | `cursor-agent` on PATH |
| `ollama` | `localhost:11434` (`OLLAMA_HOST`, `OLLAMA_MODEL`) | running Ollama with a model |
| `openai-compatible` | `OPENAI_BASE_URL` (default OpenAI) | `OPENAI_API_KEY` (optional with a custom base URL) |
| `anthropic` | `ANTHROPIC_BASE_URL` (default api.anthropic.com) | `ANTHROPIC_API_KEY` |
| `gemini-api` | `GEMINI_BASE_URL` (default Google) | `GEMINI_API_KEY` |

`"auto"` picks the first available of claude-code, codex, gemini, cursor, ollama (they run on your own CLI login and spend your plan's quota; only a local Ollama costs nothing). It never selects a paid HTTP API: name it explicitly. A missing CLI or key makes the task BLOCKED with the reason.

Key handling: keys come from env only, are sent only as a request header to that provider's endpoint, and are never logged or written to state/results. Base URLs come from env, never from the target's config, so a cloned repo cannot redirect your key. A key is never sent over plain `http` to a non-local host.

Budget: see [COST_OPTIMIZATION.md](COST_OPTIMIZATION.md). Every agent reserves `budgets.perAgentTokens` before it starts and is reconciled with measured usage afterwards, so parallel agents cannot overshoot `budgets.maxRunTokens`. Provider setup status: [PROVIDERS.md](PROVIDERS.md).

Limits: HTTP providers see only the prompt (inventory summary + dependency results), not the repo. CLI providers run read-only in the target dir. `qa-30-defect-verifier` and `qa-director` expect to drive files and other agents, so their headless output is not meaningful; run them from Claude Code.
