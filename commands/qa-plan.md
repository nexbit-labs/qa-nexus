---
description: Plan a QA run for a profile without executing it
argument-hint: [profile]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs plan --profile $ARGUMENTS` (default full)
2. Show tasks, agents, estimated cost and what is not covered

Agents: qa-director (planning only).
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
