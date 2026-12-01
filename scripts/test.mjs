// Cross-platform test runner: expands globs itself (cmd.exe does not) and runs `node --test`.
// usage: node scripts/test.mjs unit|integration|smoke [...]  (default: unit integration)
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const suites = process.argv.slice(2);
const files = (suites.length ? suites : ['unit', 'integration']).flatMap((s) =>
  readdirSync(`tests/${s}`).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `tests/${s}/${f}`));
process.exitCode = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1;
