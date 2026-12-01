---
description: Resume an interrupted run: only non-DONE tasks whose deps are DONE
argument-hint: [runId]
---

Mode: AUDIT_ONLY. Follow skill qa-nexus:qa-orchestration. Arguments: $ARGUMENTS

1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume` (add --run <id> if given) reruns pending adapters; DONE tasks are kept.
2. As director, run remaining PENDING `agent.*` tasks (at most 4 at once, dependency order, qa-30 after the others, `agent.qa-director` last) and report each with `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs task agent.<name> RUNNING|DONE|FAILED|BLOCKED --tokens N`.
3. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume` again to reconsolidate, rebuild reports and re-run the gate.
