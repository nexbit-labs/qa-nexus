import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const sh = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' }); assert.equal(r.status, 0, `${cmd} ${args.join(' ')}\n${r.stdout}\n${r.stderr}`); return r.stdout; };

test('npm pack -> install in temp project -> every exported subpath imports (ESM)', { timeout: 180_000 }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'qan-sdk-'));
  const tgz = JSON.parse(sh('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', tmp], ROOT))[0].filename;
  const proj = join(tmp, 'proj');
  mkdirSync(proj);
  writeFileSync(join(proj, 'package.json'), '{"name":"t","type":"module","private":true}');
  sh('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--omit=optional', join(tmp, tgz)], proj);
  const adapters = readdirSync(join(ROOT, 'adapters'), { recursive: true }).filter((f) => f.endsWith('.mjs')).map((f) => f.replace(/\\/g, '/').replace(/\.mjs$/, ''));
  assert.ok(adapters.length > 10);
  writeFileSync(join(proj, 'check.mjs'), `
const adapters = ${JSON.stringify(adapters)};
const out = {};
out.root = Object.keys(await import('qa-nexus'));
out.sdk = Object.keys(await import('qa-nexus/sdk'));
out.providers = Object.keys(await import('qa-nexus/providers'));
for (const a of adapters) await import('qa-nexus/adapters/' + a);
out.finding = (await import('qa-nexus/schemas/finding', { with: { type: 'json' } })).default;
out.result = (await import('qa-nexus/schemas/result', { with: { type: 'json' } })).default;
out.pkg = (await import('qa-nexus/package.json', { with: { type: 'json' } })).default.name;
console.log(JSON.stringify({ ...out, finding: out.finding.type, result: out.result.type, adapters: adapters.length }));
`);
  const o = JSON.parse(sh(process.execPath, ['check.mjs'], proj));
  assert.deepEqual(o.root, o.sdk);
  assert.ok(o.sdk.includes('runProfile') && o.providers.includes('runAgents') && o.providers.includes('listProviders'));
  assert.equal(o.finding, 'object'); assert.equal(o.result, 'object'); assert.equal(o.pkg, 'qa-nexus');
  assert.equal(o.adapters, adapters.length);
});
