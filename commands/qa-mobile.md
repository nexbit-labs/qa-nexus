---
description: Android, iOS, device and cross-browser testing
argument-hint: [app path or baseUrl]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs run --profile mobile`
2. Missing emulator/Xcode/browsers are recorded as BLOCKED with install hints
3. report

Agents: qa-20, qa-21, qa-22, qa-23.
Use the least costly tool first, dispatch at most 4 agents concurrently, and finish with severity counts, blocked areas and the report path.
