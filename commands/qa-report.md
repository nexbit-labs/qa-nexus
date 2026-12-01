---
description: Generate md, json, csv, junit, html and allure reports for the latest run
argument-hint: [runId]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs report` and `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs gate`
2. Optionally `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs dashboard`
3. Print the report paths and the gate verdict

Agents: none.
