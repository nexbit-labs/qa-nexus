import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readJson, latestRun } from '../../orchestrator/state.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../../bin/qa-nexus.mjs');
const cli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

test('run -> fake adapter -> consolidate/coverage/gate; agent task update; resume', () => {
  const target = mkdtempSync(join(tmpdir(), 'qan-cli-'));
  mkdirSync(join(target, 'src'));
  writeFileSync(join(target, 'package.json'), '{"dependencies":{"express":"4"}}');
  writeFileSync(join(target, 'src/s.js'), "app.get('/ping', h)");

  // Fake adapters (outside the plugin's adapters/, which stream B owns): one passes with a finding, one crashes.
  const ad = mkdtempSync(join(tmpdir(), 'qan-ad-'));
  mkdirSync(join(ad, 'api')); mkdirSync(join(ad, 'security'));
  writeFileSync(join(ad, 'api/contract.mjs'), `
    import { writeFileSync, mkdirSync } from 'node:fs';
    const dir = process.argv[process.argv.indexOf('--run-dir') + 1];
    mkdirSync(dir + '/results', { recursive: true });
    writeFileSync(dir + '/results/api.contract.json', JSON.stringify({ adapter: 'api.contract', status: 'FAILED', tests: [
      { id: 't1', itemId: 'API-001', category: 'api', status: 'FAILED' }],
      findings: [{ title: 'GET /ping returns 500', category: 'api', severity: 'S1', route: '/ping', description: 'Bearer abcdefghijkl' }] }));`);
  writeFileSync(join(ad, 'security/static.mjs'), 'process.exit(3)');

  const r = cli(['run', '--profile', 'quick', '--target', target], { QA_NEXUS_ADAPTERS_DIR: ad });
  assert.equal(r.status, 1, r.stderr); // gate fails (no build result, api test failed)
  const dir = latestRun(target);
  const by = Object.fromEntries(readJson(join(dir, 'state.json')).tasks.map((t) => [t.id, t]));
  assert.equal(by['api.contract'].status, 'DONE');
  assert.match(by['web.crawl'].blocker, /not applicable/);
  assert.deepEqual([by['security.static'].status, by['security.static'].attempts], ['FAILED', 3]); // crash -> retried
  assert.match(by['security.static'].blocker, /exit 3/);
  assert.equal(by['agent.qa-14-api-tester'].status, 'SKIPPED'); // headless
  const f = readJson(join(dir, 'findings.json'));
  assert.equal(f[0].id, 'DEF-0001');
  assert.ok(!f[0].description.includes('abcdefghijkl'));
  assert.equal(readJson(join(dir, 'coverage.json')).items.tested, 1);
  assert.equal(readJson(join(dir, 'gate.json')).pass, false);

  // agent-facing status update
  const t = cli(['task', 'agent.qa-14-api-tester', 'DONE', '--tokens', '40', '--target', target, '--json']);
  assert.equal(t.status, 0, t.stderr);
  assert.equal(readJson(join(dir, 'state.json')).budget.usedTokens, 40);
  assert.equal(cli(['task', 'nope', 'DONE', '--target', target]).status, 1);

  // resume reruns only non-DONE engine tasks; agent task untouched
  cli(['resume', '--target', target], { QA_NEXUS_ADAPTERS_DIR: ad });
  const s3 = Object.fromEntries(readJson(join(dir, 'state.json')).tasks.map((t) => [t.id, t]));
  assert.equal(s3['agent.qa-14-api-tester'].status, 'DONE');
  assert.equal(s3['api.contract'].attempts, 1);
  assert.equal(s3['security.static'].attempts, 6);

  // scope guard
  const bad = cli(['run', '--target', target, '--base-url', 'https://prod.example.com']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /not in allowedHosts/);
  assert.ok(existsSync(join(dir, 'config.json')));
});
