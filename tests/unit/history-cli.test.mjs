import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { tmpRepo, fakeRun, commit, writeFile, sh } from './history-fixture.test.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../../bin/qa-nexus.mjs');
const cli = (t, args) => spawnSync(process.execPath, [CLI, ...args, '--target', t], { encoding: 'utf8', env: { ...process.env, JIRA_EMAIL: '', JIRA_API_TOKEN: '' } });
const F = { title: 'Checkout 500', category: 'functional', severity: 'S1', route: '/checkout', classification: 'CONFIRMED_DEFECT' };

test('cli: history record/ledger/readiness, regression finding, publish dry-run, impact', () => {
  const t = tmpRepo({ 'src/checkout.js': 'export const a = 1;' });
  const inventory = { items: [{ id: 'ROUTE-001', type: 'route', name: '/checkout', source: 'src/checkout.js:1' }] };
  fakeRun(t, '20260101T000000Z-aaaa', { findings: [F], tests: [{ id: 't', itemId: 'ROUTE-001', category: 'functional', status: 'FAILED' }], inventory });
  let r = cli(t, ['history', 'record']);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /recorded 20260101T000000Z-aaaa/);

  fakeRun(t, '20260102T000000Z-bbbb', { findings: [], tests: [{ id: 't', itemId: 'ROUTE-001', category: 'functional', status: 'PASSED' }], inventory, status: 'PASSED', gate: 'READY' });
  cli(t, ['history', 'record']);
  fakeRun(t, '20260103T000000Z-cccc', { findings: [F], tests: [{ id: 't', itemId: 'ROUTE-001', category: 'functional', status: 'FAILED' }], inventory });
  r = cli(t, ['history', 'record']);
  assert.match(r.stdout, /REGRESSIONS: DEF-0001/);
  assert.match(cli(t, ['history', 'ledger']).stdout, /recurred x1/);
  assert.equal(JSON.parse(cli(t, ['history', 'readiness', '--json']).stdout).length, 3);
  assert.match(cli(t, ['history', 'flaky']).stdout, /flaky|t /); // t flipped at same commit

  // publish: dry-run prints payload, never sends; --apply without enabled stays dry-run
  r = cli(t, ['publish', '--to', 'jira']);
  assert.match(r.stdout, /jira: dry-run/); assert.match(r.stdout, /would-create/); assert.match(r.stdout, /\[S1\] Checkout 500/);
  r = cli(t, ['publish', '--to', 'jira', '--apply']);
  assert.match(r.stdout, /not enabled/);
  assert.ok(existsSync(join(t, '.qa-nexus/audit.log')));
  assert.notEqual(cli(t, ['publish', '--to', 'bogus']).status, 0);

  // impact
  sh(t, 'checkout', '-q', '-b', 'feat'); writeFile(t, { 'src/checkout.js': 'export const a = 2;' }); commit(t);
  r = cli(t, ['impact', '--base', 'main']);
  assert.match(r.stdout, /1 affected item/); assert.match(r.stdout, /ROUTE-001 \/checkout \(direct/); assert.match(r.stdout, /web\.crawl/);
  assert.notEqual(cli(t, ['impact']).status, 0);
  assert.match(cli(t, ['intel', 'depmap']).stdout, /^graph LR/);
});
