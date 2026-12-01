---
description: Remediate verified findings - ONLY with explicit approval, in a git worktree
argument-hint: <finding ids>
disable-model-invocation: true
---

REMEDIATION command. Default QA mode is AUDIT_ONLY; this is the only command allowed to change code. Arguments: $ARGUMENTS

Steps:
1. **Stop and ask for explicit approval first**: list the findings, the files likely touched and the tests to run; proceed only after a clear yes in this chat
2. Create a new git worktree and branch (never the main checkout); set QA_NEXUS_MODE=REMEDIATION only for that session
3. Fix one finding per commit with a regression test; run the test suite
4. Re-run `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile regression` and `verify`; mark FIXED only if VERIFIED
5. Never push, merge or force anything; hand the branch to the user

Agents: qa-director for scope; use superpowers:test-driven-development and code-review if installed.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
