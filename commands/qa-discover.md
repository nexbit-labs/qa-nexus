---
description: Discover routes, APIs, entities, roles, forms and journeys of the target app
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs discover`
2. Read inventory.json; report counts by type, confidence and the unreachable list

Agents: none (qa-director may be used to interpret low confidence).
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
