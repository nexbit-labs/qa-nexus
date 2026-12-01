---
description: Release readiness - regression, build, gate and a GO / NO-GO recommendation
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile release`
2. verify, gate, report
3. State GO, NO-GO or GO-WITH-RISKS with gate failures and top risks

Agents: qa-director, qa-28, qa-29, qa-30.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
