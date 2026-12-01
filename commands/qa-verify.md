---
description: Independently verify unverified findings and drop false positives
argument-hint: [min severity, default S2]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs verify`
2. Reproduce each finding from its steps
3. report

Agents: qa-30.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
