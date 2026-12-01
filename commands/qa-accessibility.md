---
description: WCAG 2.2 AA accessibility audit
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile accessibility` (axe adapter on all routes)
2. Manual keyboard and focus pass by the agent
3. verify, report

Agents: qa-09.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
