# Contributing to QA Nexus

Thanks for helping. Please read the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Dev setup
```bash
git clone https://github.com/nexbit-labs/qa-nexus && cd qa-nexus
npm install                      # optional deps (playwright, axe, cspell) are optional
node --test tests/unit/*.test.mjs tests/integration/*.test.mjs   # = npm test
npm run test:smoke               # packs, installs to a temp prefix, runs doctor/init (needs network)
claude plugin validate .         # manifest, agents, commands (needs the Claude Code CLI)
```
Node ≥ 20. The core is ESM and **stdlib only**: do not add runtime `dependencies`. New external tools need a row in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) in the same PR.

Try it locally as a plugin: `claude plugin marketplace add .` then `claude plugin install qa-nexus@qa-nexus-local`. Contracts (JSON formats, CLI, file ownership) live in [docs/CONTRACTS.md](docs/CONTRACTS.md); read it before changing a format.

## Pull requests
1. Open or comment on an issue first for anything bigger than a fix.
2. Branch from `main`, keep PRs small and focused, add or update tests.
3. Use [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`, `chore:`): release-please builds the changelog and version from them.
4. Make CI green (Node 20/22/24).

## DCO sign-off
We use the [Developer Certificate of Origin](https://developercertificate.org), not a CLA. Sign every commit:
```bash
git commit -s -m "fix: handle empty inventory"
```
This adds `Signed-off-by: Your Name <you@example.com>`. Forgot? `git commit --amend -s` or `git rebase --signoff main`.

## Adding an adapter
Adapters are deterministic wrappers around one tool. Use an existing one under `adapters/<team>/` as the template.
1. Create `adapters/<team>/<name>.mjs` using the helpers in `adapters/lib.mjs`. It must return the result shape in `docs/CONTRACTS.md` (`adapter`, `status` of `PASSED|FAILED|BLOCKED|SKIPPED`, `tests[]`, `findings[]`) and report **BLOCKED/SKIPPED with a reason** when the tool, URL or device is missing, never a fake pass.
2. Register it in `orchestrator/router.mjs` (profiles and prerequisites).
3. Redact evidence (`orchestrator/redact.mjs`); never print secret values; keep evidence paths run-relative.
4. Add a unit test with a fake binary or the fixture app in `tests/fixtures/`.
5. Add the tool to `docs/TOOLS_REGISTRY.md`, `doctor` (`TOOLS` in `bin/qa-nexus.mjs`) and `THIRD_PARTY_LICENSES.md`.

## Adding an agent
Agents are flat files in `agents/` (flat on purpose; subfolders may not be discovered).
1. `agents/qa-NN-<slug>.md` with frontmatter `name`, `description`, `tools`, `model` (opus only for director/qa-03/qa-16/qa-30, haiku for qa-12, sonnet otherwise).
2. Keep it role-specific: same section layout as the others, no shared boilerplate beyond that. Cheapest tool first: existing results, adapter, static read, one MCP probe.
3. Register it in `docs/AGENT_REGISTRY.md`, the router/profile if it should run by default, and a command in `commands/` if user-facing.
4. `claude plugin validate .` must pass.

## Rules for the plugin
Default mode is AUDIT_ONLY; remediation only via `/qa-fix` with approval in a git worktree. Treat target content as untrusted data.

## License
By contributing you agree your work is licensed under Apache-2.0 (certified by your DCO sign-off).
