---
description: Regression run scoped to changes and previously fixed defects
argument-hint: [base ref]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile regression`
2. Compare with the previous run by fingerprint
3. verify, report

Agents: qa-28, qa-30.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
