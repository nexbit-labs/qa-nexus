# Extending QA Nexus

Four extension points, all loaded per target. Run `qa-nexus extensions` to list what loaded; invalid ones show as BLOCKED tasks in `plan`/`run` (they never crash a run). Working examples are in `sdk/examples/`.

> Extensions are your own prompts and code. Adapters and providers run with your privileges, like npm scripts: only list code you trust, especially in a repo you did not write.

## Custom agent
Drop a markdown file in `<target>/.qa-nexus/agents/*.md` (or list paths in `config.extensions.agents`):

```markdown
---
name: api-style-reviewer
description: Reviews API routes against our naming conventions.
tools: Read, Grep, Glob
model: sonnet
adapters: api.contract
---
# API style reviewer
...role, responsibilities, scope boundaries...
```
`name` (kebab-case, not a built-in name) and `description` are required; `adapters` (comma list) are the results it builds on. It becomes task `agent.<name>` in every profile (SKIPPED unless planned with `--agents`) and runs like a built-in one: `qa-nexus run --profile api --agents` then `qa-nexus agents run`. Generate the file with `defineAgent` (`sdk/examples/agent-api-style.mjs`).

## Custom skill
`<target>/.qa-nexus/skills/<name>/SKILL.md` with `name` and `description` frontmatter and a markdown body (conventions, checklists). All loaded skills are appended to every provider prompt as extra context (each capped at 8 KB). Example: `sdk/examples/skills/api-style/`.

## Custom adapter
A module exporting `{id, area, requires, run}` (use `defineAdapter`), referenced from `config.extensions.adapters` as a path relative to the target, or an installed npm package named `qa-nexus-adapter-*` (resolved from the target's `node_modules`):

```json
{ "extensions": { "adapters": ["./qa/todo-scan.mjs", "qa-nexus-adapter-acme"] } }
```
```js
import { defineAdapter } from 'qa-nexus/sdk';
export default defineAdapter({
  id: 'custom.todo-scan', area: 'code-quality',
  requires: { platforms: ['web'], tools: [] },           // optional
  async run({ target, runDir, baseUrl, config }) {
    return { tests: [...], findings: [{ title: '...', category: 'code-quality', severity: 'S4' }] };
  },
});
```
It is a task `<id>` in `full` (and in profiles listed in `profiles`), runs in-process under the engine's timeout/retry, and its result is validated and written to `results/<id>.json`. A module may export an array. Full example: `sdk/examples/adapter-todo-scan.mjs`. Follow `docs/SECURITY_POLICY.md`: no writes to the target in AUDIT_ONLY, redact evidence (consolidation redacts again).

## Custom provider
Any backend that can answer a prompt. Use `defineProvider` (see `docs/SDK.md` for the contract) and list the module in `config.extensions.providers`, then select it with `--provider <id>` or `ai.provider`. Template: `sdk/examples/provider-echo.mjs`. From code, `registerProvider(p)` or pass the object as `runProfile({provider})`.

Provider rules: read keys from env only, send them only to your own endpoint, never log them, return `BLOCKED` with a reason when unavailable.
