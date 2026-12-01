# Coverage standard

Coverage is computed from the discovered inventory (`inventory.json`), never from "all generated tests passed".

## Definitions (`orchestrator/coverage.mjs`, BUILT)

- **Discovered scope**: inventory items (routes, pages, APIs, entities, roles, forms, …).
- **Executed**: a test with status `PASSED` or `FAILED` linked to an item (`itemId`).
- **Item coverage** = items with at least one executed test ÷ items discovered. Reported per type and overall.
- **Untested**: items with no executed test, listed by id in `coverage.json.untested`.
- **Blocked**: adapters that returned BLOCKED, with their blocker.
- Test counts per status: `PASSED, FAILED, BLOCKED, SKIPPED, NOT_TESTED, NOT_APPLICABLE`, per category.

BLOCKED, SKIPPED and NOT_TESTED are never counted as passed and never dropped from the report.

## Discovery completeness

`inventory.json.confidence` (0–1) plus an `unreachable` list (dynamic or inaccessible areas that cannot be enumerated). The gate fails below `gate.minDiscoveryConfidence` (default 0.6). Low confidence means coverage percentages are over a possibly incomplete denominator; reports say so.

## Rules

1. A percentage always names its denominator.
2. 100% item coverage is not a quality claim; severity, verification and blocked areas matter beside it.
3. Accessibility: automated results are reported as "automated checks", never as WCAG compliance.
4. Requirement and business coverage need explicit requirements; without them the matrix shows NOT_TESTED, not assumed.
5. Report writer coverage (per dimension "ran / not run") is separate from item coverage; both appear in `coverage-matrix.md`.

## Status of dimensions

Item and per-category coverage: BUILT. Per-platform, per-browser, per-device and per-role matrices: derived from test metadata by the report writer where adapters provide it (IN PROGRESS); otherwise shown as not run.
