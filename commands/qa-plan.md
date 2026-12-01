---
description: Plan a QA run for a profile without executing it
argument-hint: [quick|ui|api|security|perf|mobile|full]
---

Mode: AUDIT_ONLY. Arguments: $ARGUMENTS

1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs plan --profile <profile, default quick> --agents`
2. Show the tasks (adapters and `agent.*`), what is SKIPPED and why, and what is not covered. Do not run `resume`.
