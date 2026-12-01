---
description: Defensive security review - dependencies, secrets, headers, code sinks, authz
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile security` (audit, secrets, headers adapters)
2. Agents triage and verify; non-destructive only
3. verify, report

Agents: qa-16, qa-17, qa-30.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
