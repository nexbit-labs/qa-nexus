# Integration candidates: evaluation

Licenses checked with `gh api repos/<owner>/<repo>` (SPDX) and `npm view <pkg> license` on 2026-12-02. Weight = install size / runtime needed. Rule: adopt only what runs without Docker or paid services, fits AUDIT_ONLY, and adds signal the existing adapters lack; otherwise document.

| Candidate | License | Weight | Security | Fit | Decision |
|---|---|---|---|---|---|
| promptfoo | MIT | npm 34 MB unpacked, fetched on demand via `npx promptfoo@0.126.0` | Sends the user's prompts/vars to the LLM provider they configure; telemetry on by default (adapter sets `PROMPTFOO_DISABLE_TELEMETRY=1`); never reads target source | Only tool here that tests LLM apps; no other adapter covers it | **ADOPT** `ai.promptfoo` |
| schemathesis | MIT | Python via `uvx` (no install, ~60 ms warm), uv already present | Sends generated (fuzz) requests to the API; adapter restricts to localhost or `allowedHosts`, and to GET/HEAD off localhost | Property-based OpenAPI checks (schema violations, 5xx, accepted invalid input) go far beyond `api.contract` | **ADOPT** `api.schemathesis` |
| faker-js | MIT per npm (GitHub API shows NOASSERTION because of an extra license file) | 2.9 MB npm, optional dev dependency | Offline, no network; adapter forces `@example.test` emails | Deterministic seeded data + cleanup manifest for agents and roles | **ADOPT** `data.faker` |
| lychee | Apache-2.0 | Rust binary, not installed (`brew install lychee`) | Makes outbound requests to every link | `web.crawl` already checks links of the live site; lychee's extra value is markdown/docs/offline-file link rot, which is a docs-repo concern | **DOCUMENT**: recommend `lychee --offline docs/` in CI; not worth an adapter |
| pact-js | MIT per npm (GitHub API: NOASSERTION) | 1 MB, native binaries for the Pact core | Local only | Consumer-driven contract tests live in the target's own suite and need both consumer and provider code changes; not an audit | **DOCUMENT** as recommended for multi-service targets (qa-18 can suggest) |
| stryker-js | Apache-2.0 | Heavy: re-runs the target's test suite per mutant (minutes to hours), needs target config | Executes target code, mutates a sandbox copy | Measures test-suite strength; valuable but costly and needs the target's runner | **DOCUMENT** as recommended for `/qa-fix` or deep profile; qa-31 can propose it |
| testcontainers-node | MIT | Requires Docker (not available here) | Starts containers | Belongs in the target's own tests | **SKIP** (Docker dependency) |
| msw | MIT | 3.5 MB, lives inside the target's test/dev setup | Local | In-app API mocking for the target's tests, not something QA Nexus runs | **DOCUMENT** as recommended for offline/network tests (qa-26) |
| wiremock | Apache-2.0 | JVM or Docker | Local | Needs a JVM; fixtures in this repo use tiny Node servers instead | **SKIP** |
| opentelemetry-js | Apache-2.0 | SDK packages (~0.5 MB each) linked into the app | Exports telemetry | Requires instrumenting the target app, which AUDIT_ONLY forbids | **SKIP** |

## Adopted adapters

| Adapter id | File | Config key | Missing tool behaviour | Proof (tests/unit/newadapters-adapters.test.mjs) |
|---|---|---|---|---|
| `api.schemathesis` | `adapters/api/schemathesis.mjs` | `schemathesis`: `spec`, `maxExamples` (20), `maxTimeSec` (120), `seed` (1), `headers`, `safeOnly` | BLOCKED "tool schemathesis not installed: install uv ..." | Tiny OpenAPI server whose `/items/{id}` omits a required field: finding "Response violates schema" |
| `ai.promptfoo` | `adapters/ai/promptfoo.mjs` | `ai`: `config` (promptfooconfig path), `version`, `keyless`, `providerKeyEnv`, `timeoutSec`, `cmd` | BLOCKED with no provider key env (before any process runs); BLOCKED "not installed: npm install -D promptfoo" | Fake promptfoo CLI: key-less block, failures to findings, secrets redacted |
| `data.faker` | `adapters/data/faker.mjs` | `data`: `seed` (1337), `entities` | BLOCKED "npm install -D @faker-js/faker" | Same seed yields identical file, other seed differs, cleanup manifest lists all ids |
| `content.i18n` | `adapters/content/i18n.mjs` | `i18n`: `dirs`, `base` (en), `pseudo` (true), `factor` (1.4), `viewport`, `maxRoutes`, `skipUnused` | pseudo-locale test BLOCKED with the playwright install command (static checks still run) | Locale fixture with missing/untranslated/unused keys; clipped button overflows at 1.4x |

Known limits: schemathesis `--max-time` hangs v4.34 after the Coverage phase, so the adapter relies on a hard process timeout; i18n "unused key" is a substring match and flags dynamically built keys (confidence 0.5).
