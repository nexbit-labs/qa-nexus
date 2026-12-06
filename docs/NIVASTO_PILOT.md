# Nivasto pilot: current state, evidence, backlog

First real-world target for QA Nexus. This file holds only measured results; anything not run is marked as such.
Date: 2026-12-06. QA Nexus branch `feat/nivasto-full-run`. Mode: AUDIT_ONLY, read-only against a local stack.

## 1. What was tested, and at which commit

| Item | Value |
|---|---|
| Nivasto repo | `easy-PG-management/easy-PG-management` (private; owner has admin) |
| Commit under test | `f21e4d9` (branch `build/test-builds`), the commit the running local stack was built from |
| Static scans | Scratch clone checked out at `f21e4d9` (the developer's own checkout, `feat/room-chat` with uncommitted work, was not touched) |
| Runtime targets | API `http://localhost:4000`, admin console `http://localhost:5174`, guest website `http://localhost:3100` (started from the clone with `next dev --webpack`) |
| Not tested | Staging and production (`nivasto.com`). Exception: see §4 "Mobile: production requests" |

Port 3000, where `init` guessed the guest website, served an unrelated app ("CCTV Hub"). The first runtime results came from that app and were discarded. QA Nexus now prints what answers at each base URL and refuses an app whose home page does not match `config.apps[].expect`.

## 2. Environment (Step 0)

| Capability | Status |
|---|---|
| Apple M3, 8 cores, 16 GB RAM, macOS 27.2, ~34 GB free disk | AVAILABLE |
| Node 24.14, Python 3.15, Java 17, uv | AVAILABLE |
| Playwright Chromium, Chrome, Safari | AVAILABLE (Firefox headless crashes on this host) |
| semgrep 1.187, trivy 0.76.2, gitleaks 8.30.1, k6 2.3, Maestro 2.11, adb, Xcode | AVAILABLE |
| iOS Simulator (iPhone 17, iOS 27) with `com.nivasto.partner` and `com.nivasto.resident` installed | AVAILABLE |
| Android emulator `Medium_Phone_API_35` | AVAILABLE, not started |
| Physical iOS / Android device | UNAVAILABLE → MANUAL_VERIFICATION_REQUIRED |
| Docker, Kubernetes, Appium, OWASP ZAP, Nuclei, OSV-Scanner, Syft, Pa11y, cspell, Newman, psql | UNAVAILABLE (not installed) |
| Local Postgres, Redis, Nivasto API/admin/Expo dev servers | AVAILABLE |
| Paid services | None used (₹0) |
| AI token measurement | Not measured: every run was deterministic (0 agent tokens) |

The host was I/O-saturated during the last rerun (`diskimagesiod` ~180% CPU, load average 42). Four adapters timed out at 2% CPU, so that run (`20261206T061736Z-89a9`) is not evidence.

## 3. Architecture (from source)

- pnpm monorepo: NestJS + Fastify backend on Postgres 16 with row-level security (`apps/backend`); Next.js 16 guest website (`apps/guest-web`); Vite admin console (`apps/admin`); Expo SDK 57 apps `apps/owner` ("Nivasto Partner") and `apps/resident` ("Nivasto").
- Integrations in code: Razorpay (orders, capture, refunds, Route payouts), MSG91 SMS, WhatsApp Cloud API, Firebase Cloud Messaging, Amazon SES, Google and Apple sign-in.
- Static discovery (0.2 s): 265 API endpoints, 31 web routes, 82 entities, 7 roles, 6 integrations, 2 Expo apps with 23 Maestro flows.
- Known product gaps, per Nivasto's own `docs/PRODUCT-STATUS.md`: no way to add co-owners or workers; PG transfer missing end to end; Razorpay Route onboarding is a stub outside production; owners cannot change their phone number or close their account.

## 4. Results

### Booking and payment invariants (Milestone 3)

Nivasto's backend suite run at `f21e4d9` in the scratch clone: **504 / 504 passed** (compiles clean; ~2 min; throwaway database per run). These tests cover the invariants this pilot requires:

| Invariant | Test (Nivasto `apps/backend/src/test`) | Result |
|---|---|---|
| No double allocation of a bed | `holds-load`: 1,000 concurrent holds on one bed give exactly one winner | PASS |
| No partial or deadlocked multi-bed booking | `holds-load`: 500 + 500 overlapping two-bed requests | PASS |
| Idempotent webhook processing | `payments`: duplicate and out-of-order webhooks apply one payment once | PASS |
| Webhook signatures | `payments`: a wrong signature is refused and nothing is stored | PASS |
| No duplicate capture | `payments`: a second captured payment is refunded in full as a duplicate | PASS |
| Refund never exceeds payment | `payments`: owner reject racing guest cancel refunds once; the DB refuses more | PASS |
| Hold expiry runs once | `booking`: two sweepers never sweep the same hold twice | PASS |
| Tenant isolation | `rls`: owner A sees only its own PGs, rooms and beds and cannot write owner B's | PASS |

**Limit:** these are the developers' own tests, so they are not independent verification. Independent black-box checks of the same invariants (QA Nexus driving the API with synthetic fixtures) are not built yet; see the backlog.

### Read-only runtime audit (`pilot` profile: crawl, spelling, i18n, OpenAPI contracts, static security, Lighthouse)

| App | Run | Result |
|---|---|---|
| Guest website | `20261206T051107Z-9652` | 2,098 crawl checks (2,082 passed); 3,863 of 4,638 inventory items exercised; gate NOT READY |
| Admin console | `20261206T051322Z-4a66` | Login page only: 1 of 411 items. Needs role sign-in (`config.roles` with seeded test accounts) |
| API | Both runs | 79 GET contract checks derived from `packages/contracts/openapi.json`: 78 passed, 1 spec gap |

### Triage of the guest-website findings (manual, against source)

| Finding | Verdict |
|---|---|
| `GET /v1/public/search` answers 422 "Give a location, a place or a name"; the OpenAPI document marks no parameter required | Real, low: the spec does not describe the one-of constraint. S3 |
| `PinPicker.web.tsx` accepts `{lat,lng}` postMessages from any origin | Real, low: another window can move the search pin. Check `e.source` against the iframe. S3 |
| 16 console errors on `/pg/*`: CSP blocks photos from `http://192.168.0.105:4000` | Environment: the running backend's file URL is a LAN address and the website's CSP allows only `localhost:4000`. Not a product defect |
| 25 "misspellings" | False positives: Bengaluru place names and British spellings. With `spellLocale: en-GB` and an allow-list, the run is expected to be clean (not re-measured, see §2) |
| Text overflow at 1.4x on 5 account pages | QA Nexus false positive (the `sr-only` skip link). Fixed |
| Guest app has Hindi and Kannada but no Telugu | Matches Nivasto's BRD (only the owner app is specified in four languages). Needs product-owner confirmation |
| Partner `kn`/`te` identical to `hi` for "IFSC", "Nivasto", "UPI ID" | Not a defect (names and acronyms) |
| `dangerouslySetInnerHTML` in `pg/[slug]/page.tsx:74` | False positive: JSON-LD with `<` escaped |
| Terraform misconfigurations (unrestricted egress rated S0, public load balancer, unencrypted SNS, missing VPC flow logs and so on) | Infrastructure review items; the S0 rating comes from trivy's CRITICAL label. Needs human review before it is allowed to block a release |
| TBT and LCP over budget on `/` | Measured on a dev server; needs a production build before it counts |

### Mobile: production requests (incident)

The resident Maestro flows (`sign-in`, then `book`) were run on the iOS Simulator with QA Nexus. Every `sign-in` attempt failed and `book` never ran (BLOCKED). Cause: the installed `com.nivasto.resident` build, reinstalled on the simulator by another session at 12:50, embeds `https://api.nivasto.com` and `https://rt.nivasto.com`; it does not use the local API. So these sign-in attempts asked **production** to send an OTP to synthetic addresses: `maestro.guest@example.com` (several) and `qa.nexus.mobile1@example.com` (one). No booking, payment or account change was made. The installed `com.nivasto.partner` build uses only `localhost` hosts.

QA Nexus now reads the hosts an iOS app's embedded bundle calls before running its flows, and blocks every flow of an app that calls a host outside `allowedHosts` (and loopback/LAN).

**Rerun on a local build.** A Release simulator build of the resident app was made from the same commit with `EXPO_PUBLIC_API_URL=http://localhost:4000` (bundle checked: `localhost` hosts only) and installed in place of the production-wired one. Runs `20261206T082209Z-e855`, `…084347Z-4707`, `…084617Z-d973`:

| Check | Result |
|---|---|
| App reaches the local API | PASS: Explore lists the seeded PGs; the API logged the sign-in code to its console (no email sent) |
| Sign-in end to end (email, code, first questions) | PASS by observation (`…d973`): the app returns to Explore signed in, gents filter applied |
| Nivasto's `sign-in.yaml` | FAILED: stale test. Since `a7c7091` (2026-11-28, "browse without signing in") the app opens on Explore, and the Explore screen no longer shows "Find a PG", "Where" or "Search by PG name" |
| Nivasto's `book.yaml` | NOT RUN: blocked by `sign-in`; it uses the same 18 old Explore anchors |

Finding (TEST_DEFECT, S3): the resident Maestro flows do not match the app at `f21e4d9`.

**Booking with rewritten flows** (QA Nexus-owned copy in the scratch clone's `.qa-nexus/maestro-resident/`: sign-in starts from the Account tab and ends by opening Explore; `book` searches with the one search box and closes the number pad by tapping the room heading, since `hideKeyboard` fails on iOS). Run `20261206T122056Z-af9e`:

| Step | Result |
|---|---|
| Sign-in (existing guest) | PASSED (43 s) |
| Search, PG page, bed map, 10-minute hold, occupant card, "Pay advance and first month", amounts (rent ₹9,000 + deposit ₹5,000 = ₹14,000 payable now) | Reached, as expected |
| Tap "Pay ₹14,000" → Razorpay test Checkout | FAILED: the sheet never opened |

Cause, from the local database: both payment orders this stack has ever made are stuck in `creating` with no Razorpay order id, and no payment exists. The local API sends orders to Razorpay's test API (`api.razorpay.com`, `rzp_test` key) and never got an order back; the API log has no line about it. Likely an invalid or expired test key pair, or no route to Razorpay; not confirmed, because QA Nexus did not call Razorpay itself. Two follow-ups for Nivasto: (1) S3 observability: a failed gateway call leaves no log line; (2) environment: valid Razorpay test keys are needed, or the app pointed at `scripts/ios-stack.mjs` (fake gateway on :4100), before payment can be tested on mobile.

Booking holds made by these runs: four 10-minute holds on "Lake View Residency" for `qa.nexus.mobile1@example.com`; three ended as `abandoned`, the last is `pending_payment` and is released by the API's own reconcile job.

Also during this pilot: a probe guest `qa.nexus.probe@example.com` was created in the local dev database `nestify_qa`.

**Release verdict for this pilot: INSUFFICIENT_EVIDENCE.** The gate printed NOT READY, but its blockers are unreviewed infrastructure items and "no build result". Mobile, authenticated web flows and independent invariant checks were not run.

## 5. QA Nexus changes made from this pilot

All are covered by unit tests: 194 of 196 pass. The remaining failure (`profiles-cli` start hint) also fails on `main`.

- Run identity: print what answers at each base URL; refuse an app whose home page does not match `config.apps[].expect`.
- i18n: locale folders found anywhere in a monorepo and compared per folder; `<ns>.<lang>.json` files grouped by language; `config.i18n.languages` reports missing languages; English-as-key dictionaries no longer flagged as raw keys; the pseudo-locale probe skips visually hidden elements.
- OpenAPI contracts: webhook receivers are not probed; a 400 or 422 on a derived "no input needed" GET is reported as a spec gap (S3), not a broken endpoint; a configured spec is never overridden by discovery.
- Mobile: Maestro runs flows in `config.yaml` order with `-e` env and stops at the first failure when the app's config says so; an app build that calls a host outside `allowedHosts` is not run.
- Security scan: semgrep and trivy skip build output (`.next`, `.expo`, `build-*` and others); a 229 MB `.next` had pushed semgrep past the timeout.

## 6. Backlog (Nivasto vertical slice first)

1. **Mobile:** booking runs to the Pay button on a local-API build (flows rewritten in a QA Nexus copy); payment needs working Razorpay test keys or the fake-gateway stack. Then run the read-only Maestro flows (`sign-in`, `explore-filters`, `compare`, `language`, `persona-tour`) on the iOS Simulator, then the Android emulator. The owner confirmed the local backend uses Razorpay test mode and dummy SMS, WhatsApp and email, so booking and payment flows may run against the local API only.
2. **Authenticated web:** `config.roles` with Nivasto's seeded dev accounts → `web.auth` and `web.rbac` on admin and guest. Prerequisite for tenant-isolation checks from the outside.
3. **Independent invariant checks:** QA Nexus-owned API tests (concurrent holds, duplicate webhooks with a test signature, refund caps, cross-tenant reads) against a throwaway Nivasto database, so verification does not rest on the developers' tests alone.
4. **Test-suite adapter:** run the target's own suites (`node --test`, Jest, Vitest, Playwright) and map JUnit results to inventory items (stages 13, 14, 21).
5. **Build verification:** run `tsc` and `next build` as the gate's build result, instead of "no build result".
6. **Severity policy:** decide whether infrastructure misconfiguration may block a release at S0 without human review.
7. Re-measure the guest website once the host is idle (after the fixes in §5).
8. Lifecycle documents (`QUALITY_LIFECYCLE`, `TOOL_REGISTRY`, `RELEASE_GOVERNANCE` and the rest) and the competitor matrix: after items 1-5. They must describe working code.

## 7. Reproduce

```bash
qa-nexus init --target <clone> --yes
# .qa-nexus/config.json: apps (with expect), profiles.pilot, spellLocale "en-GB", i18n.languages ["en","hi","te","kn"]
qa-nexus run --target <clone> --profile pilot --app all
```
Backend invariants: in `apps/backend` of the clone, `tsc -p tsconfig.json && node --test --test-concurrency=1 'dist/**/*.test.js'` (needs local Postgres 16).
