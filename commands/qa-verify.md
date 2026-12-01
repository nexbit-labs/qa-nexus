---
description: Independently verify unverified findings and drop false positives
argument-hint: [min severity, default S2]
---

Mode: AUDIT_ONLY. Arguments: $ARGUMENTS

1. Run agent `agent.qa-30-defect-verifier` (report with `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs task agent.qa-30-defect-verifier RUNNING|DONE|FAILED|BLOCKED --tokens N`) to reproduce each finding from its steps, highest severity first.
2. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs verify` and then `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume` to reconsolidate and re-run the gate.
