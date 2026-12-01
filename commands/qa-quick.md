---
description: Fast smoke QA - crawl, a11y scan, security headers, spell check, build check and gate
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile quick`
2. Adapters only plus triage; no deep agent waves
3. gate and a short report

Agents: qa-director (triage), qa-01, qa-09, qa-16, qa-12, qa-29 only if adapters flag issues.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
