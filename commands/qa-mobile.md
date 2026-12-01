---
description: Android and iOS testing via the mobile adapter
argument-hint: [app path]
---

Mode: AUDIT_ONLY. Follow skills qa-nexus:qa-orchestration and qa-nexus:safe-testing. Arguments: $ARGUMENTS

1. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs plan --profile mobile --agents` (without --agents the agent tasks are SKIPPED). Pass baseUrl from the arguments if given.
2. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume` runs the deterministic adapters.
3. You are the director (agent qa-director). Run these agent tasks: **qa-20, qa-21**, task id `agent.<agent-file-name>`, at most 4 at once, in dependency order. Mark every other agent task and any out-of-scope adapter task `task <id> SKIPPED --blocker "out of scope for /qa-mobile"`. Each agent reports with `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs task agent.<name> RUNNING|DONE|FAILED|BLOCKED --tokens N [--blocker "..."] [--output results/agent.<name>.json]` and writes findings in the results format.
4. Run `agent.qa-30-defect-verifier` after the other agents, then do `agent.qa-director` yourself last (consolidation and recommendation).
5. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume` again to reconsolidate findings, rebuild reports and re-run the gate. DONE tasks are kept.

Note: Cross-browser and device checks (qa-22, qa-23) use profile ui; run /qa-ui for them.

Finish with severity counts, blocked areas, the gate verdict and the report path.
