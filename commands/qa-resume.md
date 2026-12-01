---
description: Resume an interrupted run - only non-DONE tasks whose deps are DONE
argument-hint: [runId]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume`
2. Dispatch remaining agent tasks (at most 4 at a time)
3. verify, gate, report

Agents: qa-director.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
