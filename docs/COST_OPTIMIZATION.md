# Cost optimization

Goal: keep Claude token use and external spend low without hiding gaps.

## What costs money

| Item | Cost | Default |
|---|---|---|
| Agents via a subscription CLI (Claude Code, Codex, Gemini CLI, Cursor) | **Not free**: uses your paid plan's quota or rate limit | bounded by budgets below |
| Agents via a paid HTTP API (`anthropic`, `openai-compatible`, `gemini-api`) | Billed per token on your API account | explicit opt-in, never auto-selected, bounded by budgets |
| Agents via local Ollama / a local OpenAI-compatible server | No fees (your CPU/GPU and electricity) | auto-selected only after the CLIs |
| Deterministic adapters, local CLI tools | No token cost, local CPU | used first |
| Browser Use, Stagehand, Midscene | Paid LLM API key (separate from a Claude subscription) | BLOCKED, owner approval needed |
| Maestro Cloud, Grafana Cloud, Browserbase | Paid services | not used |

A Claude subscription does not provide API credits for the third-party AI browser tools.

## Levers (all in `config.json`)

- **Model routing**: `models.director` opus, `models.default` sonnet, `models.light` haiku. Opus only for director, business logic (03), security (16) and verification (30); haiku for content (12).
- **Budgets**: `budgets.maxRunTokens` (150 000), `perAgentTokens` (20 000), `warnAtPct` (80), `hardLimit` (true). Before an agent starts the engine atomically reserves `perAgentTokens`, then replaces the reservation with measured usage (provider-reported when available, else characters/4 x 1.3). An agent that does not fit waits for running agents to reconcile; one that can never fit becomes BLOCKED. Overshoot is bounded by what admitted agents exceed their reservation by (`tests/unit/budget-concurrency.test.mjs`: 8 parallel agents, budget for 3). Token counts are tallied in `state.json` (`orchestrator/budget.mjs`).
- **Measured usage**: self-reported or estimated tokens undercounted by about 2x in a live run. `claude-code` now runs with `--output-format json` and books the CLI's reported usage; HTTP APIs report usage themselves.
- **Shared context**: `orchestrator/context.mjs` builds one compact, fenced run context (inventory summary, adapter results digest, top findings; at most about 7 000 chars) once per run, cached by content hash, and every agent prompt embeds it instead of its own inventory and dependency dumps. On a synthetic run (180 inventory items, 6 adapter results with 25 findings each, 8 agents) total prompt text fell from 210 017 to 67 561 characters (-68%), 26 252 to 8 445 per agent.
- **Concurrency**: `concurrency.maxAgents` 4. Lower it on small machines; parallel agents multiply token use as well as CPU.
- **Profiles**: use `qa-quick` (adapters only, no agents) for every change; `qa-full` for releases.
- **Narrow runs**: `qa-ui`, `qa-api`, `qa-security` instead of full when only one area changed.
- **Viewports/browsers/crawl**: trim `viewports`, keep `browsers: ["chromium"]`, lower `crawl.maxPages`.
- **Bounded retries and timeouts**: `retries.max` 2, `timeouts.adapterMs`.
- **Diff-based regression**: `qa-regression` re-tests changed areas and fixed defects (agent behavior; the git-diff selection is done by qa-28, not by an engine feature).
- **Resume**: `qa-resume` never repeats DONE tasks.
- **Redaction and summaries**: agents summarize adapter JSON rather than pasting raw output.

## Not implemented

Result caching across runs and screenshot deduplication are described in the spec but not built. Token measurement is exact only where the provider reports usage (Claude Code CLI JSON mode, HTTP APIs, Ollama); other CLIs fall back to the characters/4 x 1.3 estimate. See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
