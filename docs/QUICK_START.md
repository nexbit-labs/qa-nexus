# Quick start

## Fastest path: the CLI (about 2 minutes plus a one-time browser download)

Needs only Node 20+. No repo, plugin or API key required.

```bash
npm i -g qa-nexus
qa-nexus doctor --fix --profile smoke     # downloads the Chromium build; checks what `smoke` needs
qa-nexus test http://localhost:3000 --profile smoke --yes
```

`qa-nexus test <target>` accepts a URL, a local repo path, a GitHub URL, an OpenAPI/contracts `.json`, an `.apk`/`.app` or a Maestro flows directory. It asks only for what is missing (remote hosts need `--authorize-host <host>`; `--yes`/`--ci` never prompt). It never starts your app unless you add `--start`. Details and every target type: [ONBOARDING.md](ONBOARDING.md). Pick depth with `--profile smoke|quick|standard|deep|...`: [PROFILES.md](PROFILES.md).

Reports are written to `<target>/.qa-nexus/runs/<id>/reports/` (for URL, API, mobile and GitHub targets the target is a temp directory; the run summary prints its path).

## With Claude Code (plugin)

Prerequisite: [installed plugin](INSTALLATION.md). Open Claude Code in the app repo you want to audit.

1. **Set up** (creates `<repo>/.qa-nexus/config.json`, git-ignored):
   `/qa-nexus:qa-setup`
2. **Point at the running app**: set `baseUrl` in `.qa-nexus/config.json` (for example `http://localhost:3000`). Start the app yourself; QA Nexus does not start it.
3. **Check tools**: `/qa-nexus:qa-doctor`
4. **Discover**: `/qa-nexus:qa-discover` → `.qa-nexus/runs/<id>/inventory.json` (routes, APIs, entities, roles, forms, confidence).
5. **Smoke test** (cheap, deterministic): `/qa-nexus:qa-quick` — crawl, accessibility scan, security headers, spell check, build check, gate.
6. **Full audit**: `/qa-nexus:qa-full` (director plus up to 4 agents at a time; costs tokens, see [COST_OPTIMIZATION.md](COST_OPTIMIZATION.md)).
7. **Report**: `/qa-nexus:qa-report` → `.qa-nexus/runs/<id>/reports/` (open `report.html`).
8. **Interrupted?** `/qa-nexus:qa-resume`.

## Targeted runs

`qa-functional`, `qa-ui`, `qa-ux`, `qa-accessibility`, `qa-content`, `qa-api`, `qa-security`, `qa-performance`, `qa-mobile`, `qa-regression`, `qa-verify`, `qa-release`. `qa-plan` shows the plan without running. `qa-fix` changes code only with your explicit approval, in a git worktree.

## Try it on the fixture

The repository (not the npm package) has a small fixture app with 10 known defects (`tests/fixtures/app/KNOWN_DEFECTS.md`); `PORT=4599 node tests/fixtures/app/server.mjs` starts it, then `qa-nexus test tests/fixtures/app --base-url http://localhost:4599 --profile smoke`. Use it to see real findings before auditing your own app.

## Examples

Sample configs for web, Android, iOS and full-stack targets: [../examples/](../examples/).
