import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { check } from '../../hooks/guard.mjs';

const A = {};
const blocked = [
  'rm -rf /tmp/x', 'rm -fr build', 'rm -r -f dist', 'rm --recursive --force x',
  'psql -c "DROP TABLE users"', 'psql -c "drop database app"', 'mysql -e "TRUNCATE orders"',
  'git push --force origin main', 'git push -f', 'git push origin main --force-with-lease',
  'git reset --hard HEAD~1',
  'k6 run script.js', 'k6 run -e BASE=https://prod.example.com script.js',
  'curl -X DELETE https://api.example.com/users/1', 'curl -X POST https://api.example.com/x',
  'curl -XPUT https://api.example.com/x', 'curl -d a=1 https://api.example.com/x', 'curl --data @f.json api.example.com/x',
];
const allowed = [
  'ls -la', 'rm file.txt', 'rm -r dir', 'git push origin feature', 'git reset --soft HEAD~1',
  'curl https://example.com', 'curl -X GET https://api.example.com/x', 'curl -X POST http://localhost:3000/api',
  'curl -X DELETE http://127.0.0.1:8080/x', 'k6 run -e BASE=http://localhost:3000 script.js',
  'node bin/qa-nexus.mjs run --profile quick', 'echo "drop in replacement"',
];
for (const c of blocked) test(`blocks: ${c}`, () => assert.ok(check(c, A), c));
for (const c of allowed) test(`allows: ${c}`, () => assert.equal(check(c, A), null, c));
test('REMEDIATION mode disables guard', () => assert.equal(check('rm -rf x', { QA_NEXUS_MODE: 'REMEDIATION' }), null));
test('QA_NEXUS_ALLOWED_HOSTS extends local', () =>
  assert.equal(check('curl -X POST https://staging.x.io/a', { QA_NEXUS_ALLOWED_HOSTS: 'staging.x.io' }), null));
test('CLI exits 2 on block, 0 on allow, 0 on garbage', () => {
  const env = { ...process.env, QA_NEXUS_MODE: 'AUDIT_ONLY' };
  const run = (input) => spawnSync('node', ['hooks/guard.mjs'], { input, env });
  assert.equal(run(JSON.stringify({ tool_input: { command: 'git reset --hard' } })).status, 2);
  assert.equal(run(JSON.stringify({ tool_input: { command: 'ls' } })).status, 0);
  assert.equal(run('not json').status, 2); // fails closed when QA_NEXUS_MODE is set
});

import { active } from '../../hooks/guard.mjs';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
test('guard only active for QA work', () => {
  const plain = mkdtempSync(pjoin(tmpdir(), 'g-'));
  const qa = mkdtempSync(pjoin(tmpdir(), 'g-')); mkdirSync(pjoin(qa, '.qa-nexus'));
  assert.equal(active({ cwd: plain }, {}), false);
  assert.equal(active({ cwd: qa }, {}), true);
  assert.equal(active({ cwd: plain }, { QA_NEXUS_MODE: 'AUDIT_ONLY' }), true);
  assert.equal(active({ cwd: qa }, { QA_NEXUS_MODE: 'REMEDIATION' }), false);
});
