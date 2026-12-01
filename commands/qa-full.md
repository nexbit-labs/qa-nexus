---
description: Full QA run across all teams with consolidation, verification, gate and report
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. doctor, init if needed, discover
2. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile full`
3. Dispatch specialists in waves of at most 4
4. verify, gate, report

Agents: qa-director, then qa-01..qa-30 as planned.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
