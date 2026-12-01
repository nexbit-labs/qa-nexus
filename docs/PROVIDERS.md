# Providers

Eight runners execute PENDING agent tasks: `qa-nexus agents run --provider <id>`. Details and key handling: [SDK.md](SDK.md).

## What each one costs

| Kind | Providers | Cost |
|---|---|---|
| Subscription CLI | `claude-code`, `codex`, `gemini`, `cursor` | **Not free.** Runs on your own paid plan or quota; heavy runs can exhaust it. |
| Paid HTTP API | `anthropic`, `openai-compatible`, `gemini-api` | Billed per token to your API account. Never auto-selected; needs the key in env and `ai.allowPaid`. |
| Local | `ollama`, `openai-compatible` with a local `OPENAI_BASE_URL` | No fees; your hardware only. |

## Verification results

Date: 2026-12-02. Host: macOS arm64, Node 24. Test: `node orchestrator/providers/probe.mjs` classifies one fixture finding (a 500 with stack trace) as JSON, output capped at 500 tokens, then checks the JSON against the finding classification and severity enums.

| Provider | Status | Version | Tokens | Latency | Output valid | Reason / fix |
|---|---|---|---|---|---|---|
| claude-code | BLOCKED | claude 2.1.235 | 0 | 6.5 s to the auth error | n/a | `Failed to authenticate: OAuth session expired and could not be refreshed`. Run `claude /login`. |
| codex | BLOCKED | not installed | | | | `codex` not on PATH. `npm i -g @openai/codex`, then `codex login`. |
| gemini | BLOCKED | not installed | | | | `gemini` not on PATH. `npm i -g @google/gemini-cli`, then run `gemini` once to sign in. |
| cursor | BLOCKED | not installed | | | | `cursor-agent` not on PATH. `curl https://cursor.com/install -fsS \| bash`, then `cursor-agent login`. |
| ollama | BLOCKED | not installed | | | | Nothing at `localhost:11434`. Install from ollama.com, `ollama pull qwen2.5-coder:7b`. |
| openai-compatible | BLOCKED | n/a | | | | `OPENAI_API_KEY` not set (or point `OPENAI_BASE_URL` at a local server). |
| anthropic | BLOCKED | n/a | | | | `ANTHROPIC_API_KEY` not set. Paid per token, so left unrun. |
| gemini-api | BLOCKED | n/a | | | | `GEMINI_API_KEY` not set. Paid per token, so left unrun. |

No provider could run a live task on this machine, so no token, latency or validity numbers were measured. What is verified: every blocked provider reports its exact reason instead of failing, and the claude-code path recognises the real expired-session JSON and returns BLOCKED with `claude /login` (before this change it was a generic FAILED). Mock-backed tests in `tests/unit/providers-runner.test.mjs` cover the happy path of each runner. Re-run the probe after signing in or exporting a key and replace the row.

## Usage accounting

`claude-code` books the CLI's reported usage (input + output + cache tokens). `anthropic`, `openai-compatible`, `gemini-api` and `ollama` book API-reported usage. `codex`, `gemini` and `cursor` do not report usage in the mode we call, so they use characters/4 x 1.3. See [COST_OPTIMIZATION.md](COST_OPTIMIZATION.md) for reservation and limits.
