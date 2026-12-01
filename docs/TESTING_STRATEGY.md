# Testing strategy

## Principles

1. Discover before testing: the inventory is the denominator for every coverage claim.
2. Deterministic first, AI second: adapters give repeatable results; agents add judgment (design, business rules, exploration) and independent verification.
3. Risk first: critical journeys and S0/S1-prone areas (auth, payments, data) are tested before cosmetic areas.
4. Evidence or it did not happen: every confirmed finding links evidence (screenshot, log, HTTP exchange, tool output). Never fabricated, always redacted.
5. Classify honestly: confirmed defect vs suspected vs product improvement vs missing feature vs design recommendation. Subjective design preferences are never S0/S1 functional defects.
6. Nothing hidden: blocked, skipped and untested areas are reported next to passes.

## Layers

| Layer | Who | Examples |
|---|---|---|
| Static | engine + Semgrep, Trivy, Gitleaks, cspell | secrets, SAST, dependency vulns, source spelling |
| Deterministic runtime | adapters | crawl, axe, overflow/responsive, API contract, Lighthouse, k6, Maestro |
| Agent-driven | specialists A–F | business logic, UX, exploratory, integration, device behavior |
| Verification | qa-30 | reproduces S0/S1 and unverified findings; drops false positives |
| Gate | engine | thresholds in `config.gate` → release status |

## Dimensions (from the spec)

Functional, business logic, UI/visual, UX, content, responsive (10 viewports), accessibility (WCAG 2.2 AA, automated plus manual checklist), API, database, security, auth/RBAC, integrations, Android, iOS, cross-browser, device, performance, load, network/offline, reliability, regression, build. Each maps to a finding `category` and a report area.

## Run order

Environment check → discover → inventory → risk assessment → plan → test generation → parallel testing (max 4 agents) → evidence → verification → dedupe → coverage → reports → gate → recommendation.

## Regression and incremental runs

`qa-regression` / qa-28 scope the run to the git diff and previously fixed defects. Findings carry a stable fingerprint, so repeat runs keep their `DEF-NNNN` ids and status.

## Safety

Default AUDIT_ONLY. See [SECURITY_POLICY.md](SECURITY_POLICY.md).
