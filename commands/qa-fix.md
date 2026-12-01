---
description: Remediate verified findings - ONLY with explicit approval, in a git worktree
argument-hint: <finding ids>
disable-model-invocation: true
---

REMEDIATION command. Default QA mode is AUDIT_ONLY; this is the only command allowed to change code. Arguments: $ARGUMENTS

1. **Stop and ask for explicit approval first**: list the findings, the files likely touched and the tests to run; proceed only after a clear yes in this chat.
2. Create a new git worktree and branch (never the main checkout). Record the approval in `<target>/.qa-nexus/approval.json` as `{"approved": true, "worktree": "<abs worktree path>", "expiresAt": "<ISO, a few hours out>"}` (write it with Bash; the policy refuses agent writes to it), then set QA_NEXUS_MODE=REMEDIATION and QA_NEXUS_TARGET=<target> only for that session. The policy allows writes only inside that worktree.
3. Fix one finding per commit with a regression test; run the test suite.
4. Re-check with `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs plan --profile <p> --agents`, `resume`, and the verifier agent; mark FIXED only if VERIFIED.
5. Never push, merge or force anything; hand the branch to the user.
