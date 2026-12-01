---
name: defect-reporting
description: Finding schema, severity S0-S4, priority, classifications and evidence rules for every QA Nexus finding. Use whenever writing, verifying or triaging a finding.
---

# Defect reporting

Format: schemas/finding.schema.json (summary in docs/CONTRACTS.md). Leave `id` null; the director assigns `DEF-NNNN`.

## Required fields
`title` (symptom, not guess), `category`, `classification`, `severity`, `priority`, `confidence` 0..1, `verification`, `route`/`feature`, `platform`, `role`, `preconditions`, `steps[]` (numbered, reproducible by a stranger), `expected`, `actual`, `evidence[]` (run-relative paths), `sourceFiles[]`, `reportedBy`, `status`. Add `rootCause`, `impact`, `remediation` only when evidenced.

## Tests carry the item they exercised
Every test result you write (adapters and agents) must set `itemId` to the inventory id of the element it exercised (ids come from `inventory.json` and `results/web.crawl.json` `meta.inventory`; runtime ids look like `BUTTON-R3fa91c2e`, a hash of route + role + accessible name + selector, each item also stores its `selector`). A test without `itemId` is invisible to `coverage.json`. Set `interaction: true` only when the element itself was exercised (focus, hover, click, fill, spell-check), not for page-level scans. Findings should name the same element in `steps`.

## Severity
| S | Meaning | Examples |
|---|---|---|
| S0 | Blocker: data loss, security breach, app unusable, core flow impossible for everyone | auth bypass, checkout 500, secret leak |
| S1 | Major: core feature broken or serious violation with no workaround | critical a11y blocker on login, wrong totals |
| S2 | Moderate: feature impaired, workaround exists | form error not shown, serious axe rule |
| S3 | Minor: small defect, cosmetic with function intact | misalignment, moderate axe rule |
| S4 | Trivial: polish, typos | spelling |
Priority P0-P3 = urgency to fix (business context), independent of severity.

## Classification
CONFIRMED_DEFECT (reproduced or tool output is proof, confidence >= 0.9), SUSPECTED_DEFECT, PRODUCT_IMPROVEMENT, MISSING_FEATURE, DESIGN_RECOMMENDATION, TECH_DEBT, FALSE_POSITIVE, DUPLICATE, BLOCKED_VERIFICATION. Opinions are never CONFIRMED_DEFECT. Improvements and tech debt are S3-S4.

## Verification
UNVERIFIED -> VERIFIED (independent reproduction by qa-30, never the reporter) or NOT_REPRODUCED. Reporters never set VERIFIED themselves.

## Evidence rules
- Minimum: steps, expected vs actual, and one artifact (screenshot, response body, log, trace, file:line).
- Paths relative to the run dir under `evidence/<adapter>/`.
- Redact secrets, tokens, cookies, emails, personal data before saving (engine `redact`). Report the location of a secret, never its value.
- One finding per root cause; group repeated instances (list selectors/routes) instead of filing 40 copies.
- Do not claim what you did not observe; mark gaps as BLOCKED or NOT_TESTED.
