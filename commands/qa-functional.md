---
description: Functional, feature-completeness, business-logic, e2e and exploratory testing (Team A)
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile functional`
2. Dispatch Team A agents at most 4 at a time
3. verify, report

Agents: qa-01, qa-02, qa-03, qa-04, qa-05 (qa-06 on request).
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
