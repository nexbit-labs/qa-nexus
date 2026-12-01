# Update guide

## Update the plugin

```bash
cd ~/Projects/qa-nexus && git pull && npm install
claude plugin marketplace update qa-nexus-local
claude plugin update qa-nexus@qa-nexus-local
```

Restart Claude Code. Your per-target `.qa-nexus/` data is untouched. After an update compare your `config.json` with `config/default.json` for new keys ([CONFIGURATION.md](CONFIGURATION.md)); missing keys fall back to defaults.

The version is in `package.json` and `.claude-plugin/plugin.json`; changes are listed in [../CHANGELOG.md](../CHANGELOG.md). Bump the version when you change plugin content, otherwise Claude Code may keep the cached copy.

## Update tools

| Tool | How |
|---|---|
| semgrep, trivy, gitleaks, k6 | `brew upgrade <name>` |
| Playwright, axe, cspell | Edit the pinned versions in `package.json`, `npm install`, run `npm test`; browsers: `npx playwright install` |
| MCP servers | Change the pinned version in `.mcp.json` (playwright 0.0.86, chrome-devtools 1.14.0, mobile 1.0.21) |
| Maestro | See its docs |

Pins are deliberate (reproducible runs). Newer upstream versions exist for several tools (see [TOOLS_REGISTRY.md](TOOLS_REGISTRY.md)); upgrade one at a time and rerun the fixture and tests.

## Update docs' facts

Re-run `semgrep --version`, `trivy --version`, `gitleaks version`, `k6 version`, `maestro --version`, `npm ls` and refresh the registry.
