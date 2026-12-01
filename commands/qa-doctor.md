---
description: Check the QA environment - Node, Playwright, axe, adb, Xcode, k6, cspell, MCP servers
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs doctor`
2. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs tools` to list adapters and availability
3. Summarize what is BLOCKED and the one-line fix for each

Agents: none.
