// Validation harness: starts an example app (config.start), runs qa-nexus init/discover/run per profile, prints JSON.
// Usage: node examples/apps/validate.mjs <app-dir-name> [quick,ui]     (app dirs: node-express-spa, python-fastapi, static-spa)
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLI = join(ROOT, 'bin/qa-nexus.mjs');
const cli = (target, args) => JSON.parse(spawnSync(process.execPath, [CLI, ...args, '--target', target, '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout || 'null');

export async function validateApp(name, profiles = ['quick', 'ui']) {
  const target = join(ROOT, 'examples/apps', name);
  const example = JSON.parse(readFileSync(join(target, '.qa-nexus.example.json'), 'utf8'));
  cli(target, ['init']);
  const cfgFile = join(target, '.qa-nexus', 'config.json');
  writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(readFileSync(cfgFile, 'utf8')), ...example }, null, 2));
  const inv = cli(target, ['discover']);
  const counts = inv.items.reduce((a, i) => ({ ...a, [i.type]: (a[i.type] ?? 0) + 1 }), {});
  const app = spawn('sh', ['-c', example.start], { cwd: target, stdio: 'ignore', detached: true });
  try {
    for (let i = 0; ; i++) {
      if (await fetch(example.baseUrl).then(() => true, () => false)) break;
      if (i > 120) throw new Error('app did not start: ' + example.start);
      await new Promise((r) => setTimeout(r, 500));
    }
    const runs = [];
    for (const profile of profiles) {
      const t0 = Date.now();
      const r = cli(target, ['run', '--profile', profile]);
      const findings = JSON.parse(readFileSync(join(r.runDir, 'findings.json'), 'utf8'));
      runs.push({ profile, ms: Date.now() - t0, titles: findings.map((f) => f.title), coverage: r.coverage, gate: r.gate.status, blocked: r.tasks.filter((t) => t.blocker).map((t) => `${t.id}: ${t.blocker}`) });
    }
    return { name, stack: inv.stack, counts, confidence: inv.confidence, items: inv.items, runs };
  } finally { try { process.kill(-app.pid); } catch {} }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await validateApp(process.argv[2], process.argv[3]?.split(','));
  console.log(JSON.stringify(r, null, 2));
}
