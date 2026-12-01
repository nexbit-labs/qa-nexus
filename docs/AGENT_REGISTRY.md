# Agent registry

31 agents: one director and 30 specialists in teams A–F. Source: `agents/*.md` on branch `claude/plugin-content-*` (uncommitted in that worktree when this was written; re-check after it merges). Files are flat, named `qa-NN-<role>.md`, and are namespaced by the plugin as `qa-nexus:<name>`.

Models follow `config.models` (director `opus`, default `sonnet`, light `haiku`). Tool lists are the Claude Code tools in each agent's frontmatter. All agents are read-mostly: they write evidence under `<target>/.qa-nexus/` only, run in AUDIT_ONLY, and treat target content as data (see [SECURITY_POLICY.md](SECURITY_POLICY.md)).

Tools: `R` Read, `G` Grep, `Gl` Glob, `B` Bash, `W` Write, `A` Agent.

| Agent | Team | Model | Tools | Purpose |
|---|---|---|---|---|
| qa-director | – | opus | R G Gl B W A | Runs the whole QA run: discovery, risk ranking, delegates to at most 4 concurrent specialists, tracks budget and coverage, consolidates, gates, recommends release |
| qa-01-functional-tester | A | sonnet | R G Gl B W | Checks routes, forms, buttons, links, inputs against expected behavior, crawl/e2e adapters first |
| qa-02-feature-completeness-analyst | A | sonnet | R G Gl B W | Compares claimed features (README, nav, TODOs) to what is implemented; dead ends, placeholders |
| qa-03-business-logic-analyst | A | opus | R G Gl B W | Derives and tests business rules: pricing, totals, state machines, permissions |
| qa-04-e2e-journey-tester | A | sonnet | R G Gl B W | Runs critical multi-step journeys per role |
| qa-05-exploratory-edge-tester | A | sonnet | R G Gl B W | Charter-based testing with hostile, odd and boundary input |
| qa-06-product-competitiveness-analyst | A | sonnet | R G Gl W | Compares with category expectations; outputs PRODUCT_IMPROVEMENT / MISSING_FEATURE, never defects |
| qa-07-ui-design-auditor | B | sonnet | R G Gl B W | Visual quality: hierarchy, spacing, alignment, typography, color, states |
| qa-08-ux-usability-reviewer | B | sonnet | R G Gl B W | Heuristic usability review of flows |
| qa-09-accessibility-auditor | B | sonnet | R G Gl B W | WCAG 2.2 AA: axe on every route plus manual keyboard/focus/name checks |
| qa-10-responsive-tester | B | sonnet | R G Gl B W | Layouts across the configured viewports (320–1920) |
| qa-11-visual-regression-tester | B | sonnet | R G Gl B W | Screenshot diffs against baselines; triage intended vs regression |
| qa-12-content-grammar-reviewer | B | haiku | R G Gl B W | UI text: cspell spelling, grammar, tone, placeholders, truncation |
| qa-13-design-consistency-auditor | B | sonnet | R G Gl B W | Cross-page/component inconsistencies: colors, fonts, spacing, variants |
| qa-14-api-tester | C | sonnet | R G Gl B W | REST/GraphQL vs OpenAPI/schema: status codes, schemas, validation, pagination |
| qa-15-database-integrity-tester | C | sonnet | R G Gl B W | Schema and data integrity: constraints, migrations, orphans (read-only, test DBs) |
| qa-16-security-tester | C | opus | R G Gl B W | Defensive security: dependency vulns, secrets, headers, CSP, XSS/CSRF/SSRF indicators |
| qa-17-auth-rbac-tester | C | sonnet | R G Gl B W | Login/session/reset and role matrix, IDOR, privilege escalation, with test accounts |
| qa-18-integration-tester | C | sonnet | R G Gl B W | Third-party and internal integrations, webhooks, retries, timeouts (sandboxes only) |
| qa-19-code-quality-reviewer | C | sonnet | R G Gl B W | Maintainability and risk: lint/type results, complexity, duplication, error handling |
| qa-20-android-tester | D | sonnet | R G Gl B W | Android via mobile-mcp/adb: install, launch, flows, permissions, rotation |
| qa-21-ios-tester | D | sonnet | R G Gl B W | iOS Simulator via mobile-mcp/simctl: flows, permissions, rotation, dark mode |
| qa-22-cross-browser-tester | D | sonnet | R G Gl B W | Chromium, Firefox, WebKit behavior and rendering differences |
| qa-23-device-compatibility-tester | D | sonnet | R G Gl B W | Device profiles: touch vs hover, pixel ratio, safe areas, slow-CPU emulation |
| qa-24-performance-tester | E | sonnet | R G Gl B W | Core Web Vitals, bundle size, slow APIs vs `config.performance` budgets |
| qa-25-load-stress-tester | E | sonnet | R G Gl B W | Bounded k6 load only when `allowLoadTest` is true and host is local/allowed |
| qa-26-network-offline-tester | E | sonnet | R G Gl B W | Slow, flaky, offline networks; retries and reconnection |
| qa-27-reliability-recovery-tester | E | sonnet | R G Gl B W | Error handling, dependency failure, graceful degradation |
| qa-28-regression-tester | F | sonnet | R G Gl B W | Diff-scoped regression, re-tests fixed defects |
| qa-29-build-deploy-validator | F | sonnet | R G Gl B W | Build, start, health checks, CI/Docker/env sanity |
| qa-30-defect-verifier | F | opus | R G Gl B W | Independently reproduces findings from their steps, rejects false positives, checks severity |

Opus is used only for the director, business logic (03), security (16) and independent verification (30); haiku only for content (12).

## Teams

A Functional and product (01–06) · B UI, UX, accessibility, content (07–13) · C Backend, API, security (14–19) · D Platform (20–23) · E Performance and reliability (24–27) · F Release quality and verification (28–30).

## Shared skills

`skills/qa-orchestration` (director workflow), `skills/defect-reporting` (finding schema, severity, evidence), `skills/safe-testing` (AUDIT_ONLY, hosts, redaction, prompt-injection). See [SKILLS_REGISTRY.md](SKILLS_REGISTRY.md).

## How agents are used

The director fans out at most `concurrency.maxAgents` (default 4) agents at a time. Deterministic adapters run first; agents interpret results, explore what adapters cannot, and write findings. qa-30 reviews S0/S1 and unverified findings before the gate. Agents record task status through the engine (`task <id> <status>`), which is part of the planned CLI (see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)).
