---
description: Web performance, load and network-resilience tests
argument-hint: [baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile performance`
2. Load tests run only if config.allowLoadTest is true and host is local/allowed
3. report

Agents: qa-24, qa-25, qa-26, qa-27.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
