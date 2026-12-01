---
description: Remediate verified findings - ONLY with explicit approval, in a git worktree
argument-hint: <finding ids>
disable-model-invocation: true
---

REMEDIATION command. Default QA mode is AUDIT_ONLY; this is the only command allowed to change code. Arguments: $ARGUMENTS

1. **Stop and ask for explicit approval first**: list the findings, the files likely touched and the tests to run; proceed only after a clear yes in this chat.
2. Create a new git worktree and branch (never the main checkout); set QA_NEXUS_MODE=REMEDIATION only for that session.
3. Fix one finding per commit with a regression test; run the test suite.
4. Re-check with `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs plan --profile <p> --agents`, `resume`, and the verifier agent; mark FIXED only if VERIFIED.
5. Never push, merge or force anything; hand the branch to the user.
