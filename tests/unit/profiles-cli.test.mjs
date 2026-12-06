import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../../bin/qa-nexus.mjs');
const cli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, CI: '1', ...env } });

test('doctor --profile smoke lists only playwright as required', () => {
  const r = cli(['doctor', '--profile', 'smoke', '--json']);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.required.map((t) => t.name), ['playwright']);
  assert.ok(j.optional.some((t) => t.name === 'k6' && t.install));
});
test('doctor --profile api needs nothing beyond node', () => {
  assert.deepEqual(JSON.parse(cli(['doctor', '--profile', 'api', '--json']).stdout).required, []);
});
test('plan with unknown profile fails with the list; custom profile from config works', () => {
  const t = mkdtempSync(join(tmpdir(), 'qan-pcli-'));
  assert.match(cli(['plan', '--target', t, '--profile', 'nope']).stderr, /unknown profile "nope".*smoke/);
  writeFileSync(join(t, 'package.json'), '{}');
  cli(['init', '--target', t]);
  const cfgFile = join(t, '.qa-nexus/config.json');
  writeFileSync(cfgFile, JSON.stringify({ profiles: { mine: { extends: 'smoke', adapters: ['security.static'] } } }));
  const p = cli(['plan', '--target', t, '--profile', 'mine']);
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /security\.static/);
  assert.doesNotMatch(p.stdout, /web\.crawl/);
});
test('diff profile needs --base', () => {
  const t = mkdtempSync(join(tmpdir(), 'qan-pcli-'));
  assert.match(cli(['plan', '--target', t, '--profile', 'diff']).stderr, /--base/);
});
test('test <remote url> without --authorize-host fails with the fix command, no prompt', () => {
  const r = cli(['test', 'https://example.org', '--yes']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /fix: qa-nexus test https:\/\/example\.org --authorize-host example\.org/);
});
test('test <repo> with no running app: static run completes, prints start hint', async () => {
  const t = mkdtempSync(join(tmpdir(), 'qan-pcli-'));
  // A port known to be closed: the framework default (3000) may be taken by another app on the machine.
  const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  writeFileSync(join(t, 'package.json'), JSON.stringify({ scripts: { start: `PORT=${port} node s.js` }, dependencies: { express: '4' } }));
  writeFileSync(join(t, 's.js'), "app.get('/x', h)");
  const r = cli(['test', t, '--yes', '--profile', 'smoke']);
  assert.match(r.stderr, /Start it yourself: npm run start/);
  assert.match(r.stdout, /tasks:/);
});
