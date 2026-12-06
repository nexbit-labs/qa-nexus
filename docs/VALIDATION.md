# Validation across architectures

QA Nexus must work on any repo, so it was run against three purpose-built example apps in different architectures (each with known, documented defects) plus one real project (Nivasto) as the first real-world target. Everything below was measured on one macOS machine with Node 24, uv 0.x and Playwright chromium; timings are wall-clock for the whole `qa-nexus run`.

Reproduce: `node examples/apps/validate.mjs <node-express-spa|python-fastapi|static-spa>` (starts the app from its `.qa-nexus.example.json` `start` command, runs `init`, `discover`, `run --profile quick`, `run --profile ui`, prints JSON). Assertions: `node --test tests/integration/stacks-node.test.mjs tests/integration/stacks-python.test.mjs`.

## Results per architecture

| | node-express-spa | python-fastapi | static-spa | Nivasto (static only) |
|---|---|---|---|---|
| Architecture | Express SSR pages + vanilla JS + REST, cookie role check | FastAPI JSON API + OpenAPI + static HTML | Frontend-only History-API SPA, no build, SPA-fallback server | NestJS + Postgres, Next.js web, Vite admin, Expo apps (pnpm monorepo) |
| Stack detected | javascript; express; platforms api, web; npm | python; fastapi; platforms api, web | javascript; no framework; platform web | js/ts/swift; nestjs, next, react, vite, expo, react-native, drizzle; api, web, android, ios; pnpm |
| Items discovered (static) | 14: 11 api, 2 role, 1 form | 9: 8 api, 1 entity | 5: 4 route, 1 form | 392: 264 api, 82 entity, 31 route, 7 role, 6 integration, 2 form |
| Discovery confidence | 0.7 | 0.8 | 0.4 | 1.0 (saturated, see below) |
| Known defects found / total | 9 / 9 | 8 / 8 (+ 2 typos) | 7 / 7 | n/a |
| Coverage after `quick` (items exercised) | 16/57 (28%) | 8/32 (25%) | 30/71 (42%) | n/a |
| Gate `quick` | NOT READY (S1 unauthenticated admin API, 4 of 5 contracts failed) | NOT READY (same causes, 5 of 6) | INSUFFICIENT EVIDENCE (confidence 0.4 < 0.6, no build result) | n/a |
| Gate `ui` | INSUFFICIENT EVIDENCE | INSUFFICIENT EVIDENCE | INSUFFICIENT EVIDENCE | n/a |
| Time `quick` / `ui` | 4.8 s / 3.9 s | 4.1 s / 4.3 s | 4.4 s / 5.3 s | static discover 0.2 s |
| Blockers | `web.visual`, `web.matrix` adapters not built (ui); `security.trivy` result parse error; no build task result | same as node | same as node | runtime BLOCKED (below) |

"Found" = a finding whose title matches the defect, asserted in the integration tests. Defect lists are in each app's README. Findings come from `web.crawl` (broken links, overflow, console errors, axe), `content.spell`, and `api.contract` (driven by each app's `contracts.json`).

### What was found vs known

- node-express-spa: all 9 (API key mismatch, negative price accepted, unauthenticated admin API, slow endpoint, broken link, typos, overflow at 375 px, missing alt/label, console error). One false positive: `/admin` reported as "Broken link (403)" even though the 403 is the intended access control for anonymous users.
- python-fastapi: all 8. Contract expectations (422 on empty title, 404 on missing id, 403 on admin) caught the three API behaviour defects and the missing role check.
- static-spa: all 7. Not detectable by the deterministic profiles: the nav link `/careers` has no client route and renders "Page not found" with HTTP 200 (client-side soft 404). It needs an agent (qa-01/qa-04) or a rendered-text check; recorded in the README, not counted in the 7.

## Nivasto (first real-world target)

Static `discover` on `~/Projects/Projects/nestify-platform` (read-only; nothing was written to that repo, no `.qa-nexus` created):

- 392 items: 264 API endpoints (NestJS controllers, `apps/backend`), 82 entities, 31 routes (27 Next.js file routes in the guest web app, 4 react-router routes in the admin app), 7 roles, 6 integrations (Redis, Socket.IO, Firebase messaging, nodemailer, mobile ads), 2 forms. Takes 0.2 s.
- Confidence reports 1.0, but that formula only checks whether each category was found at all. Known recall gaps: the admin app declares most routes in a way the regex does not match (4 found), mobile (Expo) screens are not routes in the inventory, and roles are partly string constants (`app_admin`, `owner`, ...) found through role checks, not a role enum.
- Runtime `quick` against localhost: **BLOCKED**. The backend needs PostgreSQL plus `apps/backend/.env` (`DATABASE_URL` and other secrets), and none was available without using real configuration. The web frontends (`next dev` in guest-web, Vite for admin) write caches into the target repo (`.next`, `node_modules/.vite`) and need the API; running them would modify the target, which this task forbids. To unblock: run Nivasto's own `pnpm db:migrate && pnpm dev:seed && pnpm backend` on a throwaway database, then `qa-nexus run --profile quick --target <repo> --base-url http://localhost:4000` (guest web 3000, admin 5174).
- Finding categories expected from the other Nivasto QA sessions are not reproduced here; this document contains counts only.

## Discovery changes made during validation

All generic, in `orchestrator/discover.mjs` (diff ~35 lines; unit suite still 50/50). Before these changes the three apps came out as: express app `platforms: [api]` (so the crawl was skipped: 0% coverage and no UI findings), FastAPI app with no framework and route paths missing the `/api` prefix, no roles in any app, and Nivasto's Next.js file-route rule produced 93 routes of which ~62 were false (Vite `pages/` folders).

1. Python manifests (`requirements*.txt`, `pyproject.toml`): detect fastapi, flask, django, starlette, sanic, sqlalchemy, sqlmodel.
2. Python routes: `@router.get(...)` and `@app.route(...)`; `APIRouter(prefix=...)` is prepended; the Express regex no longer double-matches decorators. Entities from `class X(BaseModel|Model|SQLModel|Base)`.
3. Roles from checks and literals: `requireRole('x')`, `hasRole`, `require_role`, `@Roles('x')`, `role === 'x'`, `role: 'x'` (ARIA role values filtered out; skipped in `.html`).
4. Web platform for servers that render HTML: `res.render`, `sendFile`, `express.static`, `FileResponse`, `HTMLResponse`, `render_template`, `StaticFiles`, or an HTML document in a string literal.
5. Next.js file routes only inside a package that depends on `next` or has a `next.config.*` in an ancestor (nearest `package.json` wins, because monorepo roots list every dependency).

## What generalizes

- Stack, framework and platform detection for Node (Express, Nest, Next, Vite, Expo), and now Python (FastAPI/Flask). Runtime `web.crawl` + axe + spell + `api.contract` found every deterministic defect in three unrelated architectures with no per-app code. Setup cost per app: one `contracts.json` and `baseUrl`.
- Workflow: `init` → `discover` → `run` works the same everywhere; the engine degrades honestly (BLOCKED, SKIPPED, INSUFFICIENT EVIDENCE) instead of faking results.
- Speed: 4-5 s per profile on small apps.

## What does not generalize (yet)

- Static discovery is regex-based: it will miss routes registered dynamically or through unusual syntax (Nivasto admin: 4 routes found), and Django `urls.py`, Rails, Go, Spring routes are not covered at all (Python decorators, Express-style, Nest, Next and react-router/vue-router only). Unverified: Flask (`@app.route` is implemented but not exercised by an example app).
- Express pages are typed `api` (`GET /products`), not `route`; there is no static way to tell an HTML page from a JSON handler.
- `contracts.json` is optional: without it `api.contract` derives GET checks from the OpenAPI document (repo file or well-known URL such as `/openapi.json`, `/docs-json`).
- Gate and coverage issues found (owners: core/adapters, not changed here):
  - Coverage reports API items as untested (0 of 11 on the Express app) although `api.contract` ran, because contract test ids do not carry an `itemId`. Coverage is therefore understated for API-only architectures.
  - The gate uses static confidence only. A frontend-only SPA with four routes scores 0.4 and is stuck on INSUFFICIENT EVIDENCE even after a successful crawl. Confidence should include runtime crawl results.
  - `web.crawl` reports an intended 403 on a protected route as a broken link (false positive).
  - Every profile ends INSUFFICIENT EVIDENCE or NOT READY for apps without a build result: `qa-29` (agent) provides it, so deterministic-only runs can never pass the build check.
  - `web.visual` and `web.matrix` are not built on this branch, so the `ui` profile has two BLOCKED tasks; `security.trivy` hit a result-parse error on all apps (tool missing or empty report).
- Mobile (Android/iOS), authenticated flows (`web.auth`/`web.rbac` are not built) and agent-driven checks were not exercised: no example app covers them. Role-based access was only checked at API level via contracts.
