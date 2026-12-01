# Benchmarks

Measured, reproducible, no estimates. `node scripts/benchmark.mjs [--runs 3] [--apps fixture,node-express-spa,python-fastapi,static-spa] [--install]` writes `docs/benchmarks/benchmark.json` and `benchmark.md`. Latest committed output: [benchmarks/benchmark.md](benchmarks/benchmark.md).

## Procedure
For each app (the test fixture `tests/fixtures/app` and the three `examples/apps/*`), start it, then run `qa-nexus run --profile quick` and `--profile ui` against it, 3 times in a row (same machine, nothing else heavy running). Findings are matched to the app's documented known-defect list by title regex (defined in the script; each regex is traceable to a row of the app's README or `KNOWN_DEFECTS.md`).

## Metrics
| Metric | Definition |
|---|---|
| Detection rate | known defects found / known defects, per run; "every run" counts defects found in all 3 |
| False positives | findings not on the known list are "unmatched"; each is then triaged by qa-30 or by hand into real-but-unplanted, duplicate, or false positive. The script cannot decide this; the table below is a manual triage |
| Reproducibility | findings present in every run / findings in any run (timing digits in titles normalised) |
| Coverage | `coverage.json` items exercised / inventory items, per profile |
| Install time | `npm pack` + `npm install` of the tarball into a temp prefix (`--install`) |
| Run time | wall time of the quick + ui runs per app (includes starting the app and `init`/`discover`) |
| AI tokens | `state.budget.usedTokens` of the runs; 0 for deterministic profiles. Agent runs record tokens via `qa-nexus task <id> DONE --tokens N`, so compare those only on runs that include agents |

## Results (2026-12-02, Apple M3, node 24.14.1; full detail in benchmarks/benchmark.md)
Detection 10/10 (fixture), 9/9 (express), 9/9 (fastapi, includes its 2 documented typos), 7/7 (static-spa), in all 3 runs; reproducibility 100% for every app; no AI tokens; run time 7-10 s per app; install: `npm pack` 0.3 s, install 0.9 s, 195 KB tarball.

Caveats: the defect lists were written by the same project, so this measures regression against planted defects, not real-world recall. The `quick` and `ui` coverage figures came out identical per app; coverage is computed over the target's accumulated results, so treat it as an upper bound and not per-profile. Gate results and blockers are in the JSON.

## Manual triage of unmatched findings (done by the author, not by qa-30)
- **False positive (1):** express `Broken link /admin (403)`: the 403 is the intended access control (already noted in VALIDATION.md).
- **Duplicates (4):** fixture `/` and static-spa `/pricing` "fails smoke in chromium (online / slow-3g)": same root cause as the planted console error.
- **Real, not planted (rest):** axe `region` / `landmark-one-main` / `html-has-lang` / `document-title` / `page-has-heading-one` / extra `label` on pages with minimal HTML; trivy CVEs in the express and fastapi dependency trees.
- Defect found while benchmarking, not fixed here (outside my files): CVE finding titles read `CVE-... in [EMAIL]` because redaction treats `package@version` as an email.
Precision, counting only the 1 false positive among all unmatched findings, is not a meaningful number on planted-defect apps; do not quote it.

## Not benchmarked
Agent-driven findings (qa-01.. and qa-30 verification) are not run; token cost of those is unmeasured. Mobile timings are in [MOBILE.md](MOBILE.md).
