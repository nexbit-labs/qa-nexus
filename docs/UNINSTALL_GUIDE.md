# Uninstall guide

## Remove the plugin

```bash
claude plugin uninstall qa-nexus@qa-nexus-local
claude plugin marketplace remove qa-nexus-local
```

## Remove per-target data

QA Nexus writes only to `<target>/.qa-nexus/` (config, runs, evidence, reports). Delete that folder in each audited repo when you no longer need the reports. Look inside first; it may hold evidence you want to keep.

## Remove the code and tools (optional)

- Source: delete `~/Projects/qa-nexus` (and any worktrees under `.claude/worktrees` with `git worktree remove`).
- Tools installed for QA Nexus only: `brew uninstall semgrep trivy gitleaks k6`, but other projects may use them.
- Playwright browsers: `~/Library/Caches/ms-playwright` (shared by other projects).
- Third-party plugins (superpowers, gstack, official plugins) were pre-existing and are not removed by this.

QA Nexus did not change your global Claude settings, MCP servers, or existing skills beyond adding the plugin and its marketplace.
