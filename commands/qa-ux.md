---
description: UX usability review of main journeys
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile ux`
2. Dispatch the agents below, reusing journey evidence
3. verify, report

Agents: qa-08 (uses qa-04 evidence).
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
