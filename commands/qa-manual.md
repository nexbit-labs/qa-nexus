---
description: Manual testing mode - walk the user through the test-case checklist and record pass/fail/blocked with notes and screenshots
argument-hint: [filter: requirement id, case id, type or priority]
---

Mode: AUDIT_ONLY. Follow skill qa-nexus:safe-testing. Arguments: $ARGUMENTS

You guide a person through manual test cases; they run the steps, you record what they report. Do not mark a case passed or failed yourself.

1. Cases come from `/qa-nexus:qa-requirements` (`.qa-nexus/requirements/cases.json`). If there are none, say so and stop.
2. Use the latest run, or create one with `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs plan --profile smoke`. Then `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs manual start [--filter <arg>]` (keeps results already recorded in this run).
3. Loop: `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs manual next` prints the next case (preconditions, steps, synthetic test data, expected). Show it to the user, then ask for the outcome with AskUserQuestion: Pass, Fail, Blocked, Skip. For Fail ask what happened (and severity S0-S4 if they know it); for Blocked ask what stops them; offer to attach a screenshot path. Record it:
   `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs manual record <case-id> pass|fail|blocked|skip [--note "..."] [--screenshot /path/to/file.png] [--severity S2]`
   Stop when the user wants to pause; `manual status` shows progress and the session resumes later with `manual start`.
4. Remind the user to use synthetic data only and to keep real personal data out of screenshots: images are stored as evidence as they are (notes are redacted, images are not).
5. When done: `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs resume` (or `report`) so failures become findings, cases count in coverage, the gate re-runs, and `requirements rtm` shows the results per requirement.

Finish with pass/fail/blocked/skip/not-run counts, the failed cases with their finding ids, and the report path.
