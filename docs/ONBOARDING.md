# Onboarding: `qa-nexus test <target>`

One command from "I have a thing" to a report. It classifies the target, asks only for missing essentials, writes `.qa-nexus/config.json`, and runs a profile. Add `--profile` to choose depth, `--agents` for agent tasks, `--json` for machine output.

| You pass | What happens | Default profile |
|---|---|---|
| `http://localhost:3000` / `https://host` | no repo needed: crawl + security headers + API probe, read-only, in a temp workspace. A non-local host must be authorized: interactive y/N, or `--authorize-host <host>` (or `QA_NEXUS_AUTHORIZE_HOST`). `--yes`/`--ci` never authorize. | `url-probe` (smoke + api) |
| `./my-app` | static discovery, then detects the start command (package.json scripts, ports, Dockerfile/compose, `.env.example`) and prints it. The app is never started unless you pass `--start` (runs the printed command, waits up to 60 s for the URL, stops it after). | `standard` with a baseUrl, else `quick` (static only) |
| `https://github.com/o/r` | shallow clone to a temp dir (clean env, no hooks, no secrets), static discovery and static adapters only; the app is not built or started. Private repos: falls back to your own `gh auth login`. | `static-scan` |
| `openapi.json` / `contracts.json` | OpenAPI is converted to GET contracts (templated paths skipped, non-GET never sent). Pass `--base-url` to call it. YAML specs: convert to JSON first (the error prints the command). | `api` |
| `app.apk` / `App.app` / a Maestro flows dir | needs a booted emulator/simulator and Maestro. | `mobile` |
| repo with docker-compose or several `package.json` services | the inventory (`inventory.json -> services`) and `config.services` hold one entry per service: name, dir, baseUrl, startCommand. `baseUrl` is the web-looking service. | as repo |

## Prompts and CI

Interactive (TTY): it asks for the app URL if none is detected, and for host authorization. Non-interactive (`--yes`, `--ci`, `CI=1`, no TTY): never prompts; missing essentials come from `--base-url` / `QA_NEXUS_BASE_URL` / `--authorize-host` / `QA_NEXUS_AUTHORIZE_HOST`, otherwise the run continues static-only or stops with `fix: <command>`.

## Minimal install

Core needs only Node 20+. `qa-nexus doctor --profile smoke` lists what that profile needs (playwright's Chromium) as *required* and every other tool as *optional* with its install command; `doctor --fix` downloads Chromium. `doctor --profile api` needs nothing beyond Node. Exit code 1 when a required tool is missing.

`qa-nexus init` now fills `baseUrl` from what it detects and prints the next commands.

## First-run record

Fresh HOME, packed tarball, macOS arm64, Node 24, following [QUICK_START.md](QUICK_START.md) literally against `tests/fixtures/app` (10 planted defects):

```bash
npm pack                                        # 0 s
npm i -g --prefix $PREFIX qa-nexus-0.1.0.tgz    # 33 s (115 packages, includes playwright, axe, cspell)
qa-nexus doctor --profile smoke                 # 20 s; "MISSING playwright -> qa-nexus doctor --fix"
qa-nexus doctor --fix --profile smoke           # 63 s; downloads Chromium (90 MB), then reports ok
PORT=4599 node server.mjs &                     # fixture app
qa-nexus test . --base-url http://localhost:4599 --profile smoke --yes        # 34 s: 3 tasks DONE, 12 findings, 62 report files
qa-nexus test http://localhost:4599 --profile smoke --yes                     # 17 s: URL-only, same findings
```

Gate printed `INSUFFICIENT EVIDENCE` (no build result, discovery confidence 0.2 on a single-file app): honest for a smoke run.

Fixes this produced: the Chromium hint used to need a project-local `npx playwright install` (fails for global installs) -> `doctor --fix`; URL-only runs used to delete their workspace and with it the reports -> temp targets are kept and the run summary prints the path. Known slowness: `doctor` probes every optional tool (about 20 s with a cold npm cache because of the Lighthouse probe).
