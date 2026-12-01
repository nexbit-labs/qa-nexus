// Smoke: pack the real tarball, install it into a temp prefix, run the installed CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', ...opts });

const tmp = mkdtempSync(join(tmpdir(), 'qa-nexus-smoke-'));
const prefix = join(tmp, 'prefix');
let bin;

test('npm pack produces a clean tarball', () => {
  const r = sh(npm, ['pack', '--json', '--pack-destination', tmp], { cwd: ROOT });
  assert.equal(r.status, 0, r.stderr);
  const [info] = JSON.parse(r.stdout);
  const paths = info.files.map((f) => f.path);
  assert.ok(paths.includes('bin/qa-nexus.mjs'));
  assert.ok(paths.includes('LICENSE'));
  assert.ok(!paths.some((p) => /^tests\/|fixtures\/|\.qa-nexus\/|^\.github\/|^\.env/.test(p)), 'tests/fixtures/state leaked into tarball');
  assert.ok(info.size < 2_000_000, `tarball unexpectedly large: ${info.size}`);
});

test('global install into a temp prefix', () => {
  const tgz = readdirSync(tmp).find((f) => /^qa-nexus-.*\.tgz$/.test(f));
  assert.ok(tgz, 'tarball missing');
  const r = sh(npm, ['install', '-g', '--prefix', prefix, '--omit=optional', '--ignore-scripts', '--no-audit', '--no-fund', join(tmp, tgz)]);
  assert.equal(r.status, 0, r.stderr);
  bin = join(prefix, process.platform === 'win32' ? 'qa-nexus.cmd' : 'bin/qa-nexus');
  assert.ok(existsSync(bin), `bin not found at ${bin}`);
});

test('installed `qa-nexus doctor` runs', () => {
  const r = sh(bin, ['doctor', '--target', tmp]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /node \d+/);
});

test('installed `qa-nexus init` creates config in a fresh repo', () => {
  const app = join(tmp, 'app');
  mkdirSync(app);
  writeFileSync(join(app, 'package.json'), JSON.stringify({ scripts: { dev: 'vite --port 5199' }, devDependencies: { vite: '5.0.0' } }));
  const r = sh(bin, ['init', '--target', app]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(app, '.qa-nexus', 'config.json')));
});

test('init hint detector (shipped in the package) finds the port and prints three commands', async () => {
  const mod = join(prefix, process.platform === 'win32' ? '' : 'lib', 'node_modules', 'qa-nexus', 'bin', 'qa-nexus-init.mjs');
  const { detectHints, nextSteps } = await import(`file://${mod}`);
  const det = detectHints(join(tmp, 'app'));
  assert.equal(det.baseUrl, 'http://localhost:5199');
  assert.equal(det.startCommand, 'npm run dev');
  assert.equal(nextSteps(join(tmp, 'app'), det).match(/^\s+\d\. /gm).length, 3);
});

test('cleanup', () => rmSync(tmp, { recursive: true, force: true }));
