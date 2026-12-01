# Cost optimization

Goal: keep Claude token use and external spend low without hiding gaps.

## What costs money

| Item | Cost | Default |
|---|---|---|
| Claude tokens (agents) | Subscription/session usage | bounded by budgets below |
| Deterministic adapters, CLI tools | Free, local CPU | used first |
| Browser Use, Stagehand, Midscene | Paid LLM API key (separate from a Claude subscription) | BLOCKED, owner approval needed |
| Maestro Cloud, Grafana Cloud, Browserbase | Paid services | not used |

A Claude subscription does not provide API credits for the third-party AI browser tools.

## Levers (all in `config.json`)

- **Model routing**: `models.director` opus, `models.default` sonnet, `models.light` haiku. Opus only for director, business logic (03), security (16) and verification (30); haiku for content (12).
- **Budgets**: `budgets.maxRunTokens`, `perAgentTokens` (60 000), `warnAtPct` (80), `hardLimit` (false). The engine tallies tokens in `state.json` (`orchestrator/budget.mjs`, BUILT); with `hardLimit` true dispatch stops at the cap.
- **Concurrency**: `concurrency.maxAgents` 4. Lower it on small machines; parallel agents multiply token use as well as CPU.
- **Profiles**: use `qa-quick` (adapters only, no agents) for every change; `qa-full` for releases.
- **Narrow runs**: `qa-ui`, `qa-api`, `qa-security` instead of full when only one area changed.
- **Viewports/browsers/crawl**: trim `viewports`, keep `browsers: ["chromium"]`, lower `crawl.maxPages`.
- **Bounded retries and timeouts**: `retries.max` 2, `timeouts.adapterMs`.
- **Diff-based regression**: `qa-regression` re-tests changed areas and fixed defects (agent behavior; the git-diff selection is done by qa-28, not by an engine feature).
- **Resume**: `qa-resume` never repeats DONE tasks.
- **Redaction and summaries**: agents summarize adapter JSON rather than pasting raw output.

## Not implemented (planned)

Result caching across runs, screenshot deduplication and automatic token measurement per agent are described in the spec but not built; the token counter currently depends on agents/CLI reporting usage (`task` subcommand, planned). See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
