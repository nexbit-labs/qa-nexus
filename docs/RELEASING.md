# Releasing

Nothing here publishes by itself without approval. Versioning is [SemVer](https://semver.org); while on 0.x, breaking changes bump the minor.

## How a release happens
1. Merge PRs to `main` using Conventional Commits (`feat:` → minor, `fix:` → patch, `feat!:`/`BREAKING CHANGE:` → major, `docs:`/`chore:` → no release).
2. The `release` workflow runs `release-please` (pinned by commit SHA) and opens or updates a **release PR** that bumps `package.json` and writes `CHANGELOG.md`. Note: PRs opened with `GITHUB_TOKEN` do not trigger CI; close and reopen the release PR (or push an empty commit) so `ci` runs, or switch the action to a PAT/GitHub App token.
3. A maintainer reviews and merges the release PR. release-please creates the `vX.Y.Z` tag and GitHub release.
4. The `publish` job starts and **pauses on the `npm-publish` environment** until a required reviewer approves. It then runs tests + smoke and `npm publish --provenance --access public`.

## One-time setup (repo owner)
- Settings → Environments → create `npm-publish`, add required reviewers (and restrict to `main`/tags).
- Create an npm **granular automation token** limited to the `qa-nexus` package, store it as the `NPM_TOKEN` secret (environment secret on `npm-publish` is best). Without it, the job only does a dry run.
- Actions → General → allow GitHub Actions to create pull requests.
- Claim the name first (`npm view qa-nexus` was 404 on 2026-12-02). If it is lost, use the scope `@nexbit-labs/qa-nexus`: change `name` in `package.json` and the install commands in the docs.
- Provenance requires the repository to be public and the publish to run on GitHub-hosted runners.

## Manual run / dry run
Actions → release → Run workflow. `dry-run` defaults to true (`npm publish --dry-run`). Untick it, approve the environment, and the current ref is published.

## Local checks before approving
```bash
npm test && npm run test:smoke
npm pack --dry-run          # confirm files and size; no tests/fixtures/.qa-nexus
claude plugin validate .
```
Also bump the plugin manifest version in `.claude-plugin/` to match (release-please only edits `package.json` and the changelog; add an `extra-files` entry if you want it automated).

## Rolling back
`npm deprecate qa-nexus@X.Y.Z "reason"` for a bad release (unpublish only within 72 hours), then ship a patch.
