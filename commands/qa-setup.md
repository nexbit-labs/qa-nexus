---
description: Initialize QA Nexus in the target repo (.qa-nexus workspace and config)
argument-hint: [target path]
---

Mode: AUDIT_ONLY (no changes to the target). Follow skill qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

Steps:
1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs doctor` and report missing tools with install hints
2. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs init` to create .qa-nexus/config.json
3. Ask the user only for baseUrl, roles and critical journeys if unknown; write them to config

Agents: none.
