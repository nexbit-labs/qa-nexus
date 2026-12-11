---
description: Record a test by clicking through the app (Playwright codegen) and save it as a self-healing QA Nexus spec
argument-hint: [baseUrl] [--name NAME] [--from RECORDING.js]
---

Mode: AUDIT_ONLY. Follow skill qa-nexus:safe-testing. Arguments: $ARGUMENTS

The engine records and converts; you explain and fix. Never write spec code yourself.

1. Base URL: from the arguments, else `baseUrl` in `.qa-nexus/config.json`. If its host is not in `allowedHosts`, stop and say so (the engine refuses it too). Run `/qa-setup` first if there is no `.qa-nexus/`.
2. Tell the user, before starting, how to record:
   - a Chromium window and the Playwright Inspector open on the base URL; click through the flow as a user would;
   - use the Inspector's **assert** buttons (visibility, text, value) for every outcome that matters, and end on an assertion: a recording without one is not saved as a spec;
   - type only test data; anything that looks like a real email, phone, name, card number or password is replaced with a synthetic placeholder anyway;
   - close the browser window when done.
3. Run `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs record --base-url URL --name "<short title>"` (or `--from FILE` to convert a recording the user already made). It is interactive: the command returns when the user closes the window. The raw recording is deleted after conversion.
4. Read the output:
   - `warning: ... replaced with {"synthetic": ...}`: say which steps had their typed data replaced. For a real login, change that step's value to `{"env": "NAME"}` and tell the user to set the variable.
   - `BRITTLE` (CSS, XPath, nth position) or `not converted`: the spec was NOT written. Take a Playwright MCP snapshot of that page (`mcp__plugin_qa-nexus_playwright__browser_snapshot`), replace each flagged step in `.qa-nexus/tests/<name>.steps.json` with a `role`+`name`, `label`, `placeholder` or `testId` locator (delete the `css`/`xpath`/`nth` and `note` keys), and rerun step 5. Do not drop an assertion to get past an error.
5. `node ${CLAUDE_PLUGIN_ROOT}/bin/qa-nexus.mjs write-test --steps .qa-nexus/tests/<name>.steps.json --check [--base-url URL]`. Exit non-zero after a heal means a recorded locator no longer matches: a `Selector healed` finding names the old and new locator; update the step list. Healing changes only the locator of an `expect`, never the assertion.

Finish with what was saved: the steps file, the spec path (`.qa-nexus/tests/<name>.spec.mjs`), the replaced data, flagged steps, and the `--check` result. To rerun later, repeat the `--check` command (full `/qa-regression` runs do not yet include `.qa-nexus/tests/`).
