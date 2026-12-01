# Benchmark results (measured)

Generated 2026-12-01T21:24:35.915Z on darwin/arm64, Apple M3, node v24.14.1. 3 runs per app, profiles quick + ui. Method: [BENCHMARKS.md](../BENCHMARKS.md).

| App | Known defects | Detected every run | Per run | Reproducible findings | Unmatched findings (FP candidates) | Coverage % (quick / ui) | Mean wall time | AI tokens |
|---|---|---|---|---|---|---|---|---|
| fixture | 10 | 10/10 | 10/10, 10/10, 10/10 | 16/16 (100%) | 4 | 24 / 24 | 7.2 s | 0, 0, 0 |
| node-express-spa | 9 | 9/9 | 9/9, 9/9, 9/9 | 17/17 (100%) | 6 | 28 / 28 | 7.4 s | 0, 0, 0 |
| python-fastapi | 9 | 9/9 | 9/9, 9/9, 9/9 | 17/17 (100%) | 7 | 25 / 25 | 7.9 s | 0, 0, 0 |
| static-spa | 7 | 7/7 | 7/7, 7/7, 7/7 | 10/10 (100%) | 2 | 42 / 42 | 9.9 s | 0, 0, 0 |

## fixture

Unmatched findings (not on the known-defect list; triage in BENCHMARKS.md):
- axe: landmark-one-main - Document should have one main landmark
- axe: region - All page content should be contained by landmarks
- / fails smoke in chromium (slow-3g)
- / fails smoke in chromium (online)

Gate: {"quick":"NOT READY","ui":"INSUFFICIENT EVIDENCE"}. Blockers: none.

## node-express-spa

Unmatched findings (not on the known-defect list; triage in BENCHMARKS.md):
- CVE-2026-4867 in [EMAIL]
- CVE-2026-111181 in [EMAIL]
- Broken link /admin (403)
- CVE-2025-15284 in [EMAIL]
- axe: landmark-one-main - Document should have one main landmark
- axe: region - All page content should be contained by landmarks

Gate: {"quick":"NOT READY","ui":"INSUFFICIENT EVIDENCE"}. Blockers: none.

## python-fastapi

Unmatched findings (not on the known-defect list; triage in BENCHMARKS.md):
- axe: label - Form elements must have labels
- CVE-2025-62727 in [EMAIL]
- axe: html-has-lang - <html> element must have a lang attribute
- axe: document-title - Documents must have <title> element to aid in navigation
- axe: landmark-one-main - Document should have one main landmark
- axe: page-has-heading-one - Page should contain a level-one heading
- axe: region - All page content should be contained by landmarks

Gate: {"quick":"NOT READY","ui":"INSUFFICIENT EVIDENCE"}. Blockers: none.

## static-spa

Unmatched findings (not on the known-defect list; triage in BENCHMARKS.md):
- /pricing fails smoke in chromium (slow-3g)
- /pricing fails smoke in chromium (online)

Gate: {"quick":"INSUFFICIENT EVIDENCE","ui":"INSUFFICIENT EVIDENCE"}. Blockers: none.

## Install time

```json
{"packMs":262,"installMs":11867,"installOk":true,"tarballBytes":198107}
```
