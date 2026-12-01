# Quick start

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

The adapters branch includes a small fixture app with 10 known defects (`tests/fixtures/app/KNOWN_DEFECTS.md`); `npm run fixture` starts it. Use it to see real findings before auditing your own app.

## Examples

Sample configs for web, Android, iOS and full-stack targets: [../examples/](../examples/).
