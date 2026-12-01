import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { authorize, policyFetch, resetRateLimits, readOnlySql, isPrivate, targetOfRunDir } from '../../orchestrator/policy.mjs';

const ws = () => { const t = mkdtempSync(join(tmpdir(), 'pol-')); mkdirSync(join(t, '.qa-nexus')); return t; };
const cfg = (o = {}) => ({ allowedHosts: ['localhost', '127.0.0.1', 'staging.example.com', '*.preview.example.com'], rateLimit: null, ...o });
const A = (o) => authorize({ config: cfg(), ...o });

test('URL: allowedHosts, wildcard, scheme', () => {
  assert.equal(A({ action: 'navigate', url: 'http://localhost:3000/' }).allow, true);
  assert.equal(A({ action: 'navigate', url: 'https://staging.example.com/a' }).allow, true);
  assert.equal(A({ action: 'navigate', url: 'https://pr-1.preview.example.com/' }).allow, true);
  assert.match(A({ action: 'navigate', url: 'https://evil.example/' }).reason, /not in allowedHosts/);
  assert.match(A({ action: 'navigate', url: 'file:///etc/passwd' }).reason, /scheme/);
  assert.match(A({ action: 'navigate', url: 'javascript:alert(1)' }).reason, /scheme/);
  assert.equal(A({ action: 'navigate', url: 'not a url' }).allow, false);
  assert.equal(A({ action: 'navigate' }).allow, false);
});

test('URL: private ranges denied unless listed exactly (wildcards never cover IPs)', () => {
  for (const h of ['10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '[fd00::1]', '127.0.0.2']) {
    assert.equal(A({ action: 'request', url: `http://${h}/` }).allow, false, h);
  }
  assert.equal(authorize({ action: 'request', url: 'http://10.0.0.5/', config: cfg({ allowedHosts: ['10.0.0.5'] }) }).allow, true);
  assert.equal(authorize({ action: 'request', url: 'http://[::1]:8080/', config: cfg({ allowedHosts: ['::1'] }) }).allow, true);
  assert.equal(isPrivate('8.8.8.8'), false);
  assert.equal(isPrivate('::ffff:10.1.2.3'), true);
});

test('defaults fill a partial config (localhost allowed, evil denied)', () => {
  assert.equal(authorize({ action: 'navigate', url: 'http://localhost:1/', config: {} }).allow, true);
  assert.equal(authorize({ action: 'navigate', url: 'https://evil.example/', config: {} }).allow, false);
});

test('redirect: cross-origin to non-allowed host denied, allowed host ok', () => {
  assert.equal(A({ action: 'redirect', from: 'http://localhost/a', url: 'http://localhost/b' }).allow, true);
  assert.equal(A({ action: 'redirect', from: 'http://localhost/a', url: 'https://staging.example.com/' }).allow, true);
  assert.match(A({ action: 'redirect', from: 'http://localhost/a', url: 'https://evil.example/' }).reason, /redirect localhost -> https:\/\/evil.example/);
});

test('methods: mutations only on local or allowMutations hosts', () => {
  assert.equal(A({ action: 'request', url: 'https://staging.example.com/x', method: 'GET' }).allow, true);
  assert.equal(A({ action: 'request', url: 'https://staging.example.com/x', method: 'HEAD' }).allow, true);
  assert.match(A({ action: 'request', url: 'https://staging.example.com/x', method: 'POST' }).reason, /allowMutations/);
  assert.equal(A({ action: 'request', url: 'http://localhost/x', method: 'DELETE' }).allow, true);
  assert.equal(authorize({ action: 'request', url: 'https://staging.example.com/x', method: 'PUT', config: cfg({ allowMutations: ['staging.example.com'] }) }).allow, true);
  assert.equal(authorize({ action: 'request', url: 'https://evil.example/x', method: 'POST', config: cfg({ allowMutations: ['evil.example'] }) }).allow, false, 'allowMutations does not bypass allowedHosts');
});

test('rate limit: per-host token bucket, retryAfterMs, per-host override', () => {
  resetRateLimits();
  const c = cfg({ rateLimit: { rps: 1, burst: 2, hosts: { 'staging.example.com': { rps: 100, burst: 100 } } } });
  const r = () => authorize({ action: 'request', url: 'http://localhost/', config: c });
  assert.equal(r().allow, true);
  assert.equal(r().allow, true);
  const third = r();
  assert.equal(third.allow, false);
  assert.ok(third.retryAfterMs > 0 && third.retryAfterMs <= 1000);
  for (let i = 0; i < 10; i++) assert.equal(authorize({ action: 'request', url: 'https://staging.example.com/', config: c }).allow, true);
  resetRateLimits();
});

test('filesystem writes: .qa-nexus, temp dir, never target source or policy files', () => {
  const t = ws();
  const W = (path, o = {}) => authorize({ action: 'fs.write', target: t, path, config: cfg(), ...o });
  assert.equal(W(join(t, '.qa-nexus/runs/r1/findings.json')).allow, true);
  assert.equal(W('.qa-nexus/notes.md').allow, true, 'relative to target');
  assert.equal(W(join(tmpdir(), 'scratch.txt')).allow, true);
  assert.match(W(join(t, 'src/app.js')).reason, /target source/, 'target in tmp: temp rule must not cover it');
  assert.equal(W('/etc/passwd').allow, false);
  assert.equal(W(join(t, '.qa-nexus/../src/x.js')).allow, false, 'no .. escape');
  for (const f of ['config.json', 'approval.json', 'audit.log', 'browser-host']) assert.match(W(join(t, '.qa-nexus', f)).reason, /policy state/);
  // symlink inside .qa-nexus pointing at the source tree
  mkdirSync(join(t, 'src'));
  symlinkSync(join(t, 'src'), join(t, '.qa-nexus', 'link'));
  assert.equal(W(join(t, '.qa-nexus/link/evil.js')).allow, false, 'symlink escape');
  assert.equal(W(join(t, 'src/app.js'), { mode: 'REMEDIATION' }).allow, false, 'REMEDIATION alone does not open the target');
});

function withWorktree(t, approvalExtra = {}) {
  const wt = join(t, '.claude', 'worktrees', 'fix'); // inside the target, so only the approval opens it
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(wt, '.git'), 'gitdir: /somewhere/.git/worktrees/x\n');
  writeFileSync(join(t, '.qa-nexus/approval.json'), JSON.stringify({ approved: true, worktree: wt, ...approvalExtra }));
  return realpathSync(wt);
}

test('remediation: needs REMEDIATION mode + approval file naming a git worktree; writes only there', () => {
  const t = ws();
  assert.match(authorize({ action: 'remediation', target: t, mode: 'REMEDIATION' }).reason, /approval/);
  const wt = withWorktree(t);
  assert.match(authorize({ action: 'remediation', target: t, mode: 'AUDIT_ONLY' }).reason, /REMEDIATION/);
  assert.equal(authorize({ action: 'remediation', target: t, mode: 'REMEDIATION' }).allow, true);
  assert.equal(authorize({ action: 'fs.write', target: t, mode: 'REMEDIATION', path: join(wt, 'src/fix.js') }).allow, true);
  assert.equal(authorize({ action: 'fs.write', target: t, mode: 'AUDIT_ONLY', path: join(wt, 'src/fix.js') }).allow, false);
  assert.equal(authorize({ action: 'fs.write', target: t, mode: 'REMEDIATION', path: join(t, 'src/fix.js') }).allow, false, 'main checkout stays closed');
  // expired approval, approval naming the target itself, approval for a non-worktree dir
  const t2 = ws(); withWorktree(t2, { expiresAt: '2000-01-01T00:00:00Z' });
  assert.equal(authorize({ action: 'remediation', target: t2, mode: 'REMEDIATION' }).allow, false);
  const t3 = ws(); writeFileSync(join(t3, '.git'), 'gitdir: x'); writeFileSync(join(t3, '.qa-nexus/approval.json'), JSON.stringify({ approved: true, worktree: t3 }));
  assert.equal(authorize({ action: 'remediation', target: t3, mode: 'REMEDIATION' }).allow, false);
  const t4 = ws(); const plain = mkdtempSync(join(tmpdir(), 'pol-plain-')); writeFileSync(join(t4, '.qa-nexus/approval.json'), JSON.stringify({ approved: true, worktree: plain }));
  assert.equal(authorize({ action: 'remediation', target: t4, mode: 'REMEDIATION' }).allow, false);
});

test('DB: read-only statements unless REMEDIATION with approval', () => {
  for (const s of ['SELECT * FROM users', 'select id from t where name = \'drop table x\'', 'WITH a AS (SELECT 1) SELECT * FROM a', 'EXPLAIN SELECT 1', 'SHOW TABLES', 'PRAGMA table_info(users)'])
    assert.equal(readOnlySql(s), true, s);
  for (const s of ['DELETE FROM users', 'UPDATE t SET a=1', 'DROP TABLE users', 'SELECT 1; DROP TABLE users', 'WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d',
    'SELECT * FROM t FOR UPDATE', 'INSERT INTO t VALUES (1)', 'SELECT * INTO new_t FROM t', 'TRUNCATE t', 'PRAGMA journal_mode = DELETE', ''])
    assert.equal(readOnlySql(s), false, s);
  const t = ws();
  assert.equal(authorize({ action: 'db', data: 'DELETE FROM t', target: t, mode: 'AUDIT_ONLY' }).allow, false);
  assert.equal(authorize({ action: 'db', data: 'DELETE FROM t', target: t, mode: 'REMEDIATION' }).allow, false, 'no approval');
  withWorktree(t);
  assert.equal(authorize({ action: 'db', data: 'DELETE FROM t', target: t, mode: 'REMEDIATION' }).allow, true);
});

test('load tests and active security need explicit authorize flags and a local/allowMutations host', () => {
  assert.match(A({ action: 'loadTest', url: 'http://localhost:3000' }).reason, /authorize.loadTest/);
  assert.match(A({ action: 'activeSecurity', url: 'http://localhost:3000' }).reason, /authorize.activeSecurity/);
  const on = cfg({ authorize: { loadTest: true, activeSecurity: true } });
  assert.equal(authorize({ action: 'loadTest', url: 'http://localhost:3000', config: on }).allow, true);
  assert.equal(authorize({ action: 'activeSecurity', url: 'http://localhost:3000', config: on }).allow, true);
  assert.equal(authorize({ action: 'loadTest', url: 'https://staging.example.com', config: on }).allow, false, 'allowed host but not mutation host');
  assert.equal(authorize({ action: 'loadTest', url: 'https://evil.example', config: { ...on, allowMutations: ['evil.example'] } }).allow, false);
  assert.equal(authorize({ action: 'loadTest', url: 'http://localhost:3000', config: cfg({ allowLoadTest: true }) }).allow, true, 'legacy allowLoadTest');
});

test('integration writes need --apply and integrations.<name>.enabled', () => {
  const W = (apply, enabled) => authorize({ action: 'integration.write', data: { apply, name: 'jira' }, config: { integrations: { jira: { enabled } } } });
  assert.match(W(false, true).reason, /dry-run/);
  assert.match(W(true, false).reason, /not enabled/);
  assert.equal(W(true, true).allow, true);
});

test('AI providers: data policy and paid gate; local providers exempt', () => {
  const P = (provider, data, ai) => authorize({ action: 'provider', provider, data, config: { ai } });
  assert.equal(P({ id: 'claude-code', paid: false }, ['prompt']).allow, true);
  for (const k of ['source', 'screenshots', 'evidence']) assert.match(P({ id: 'claude-code', paid: false }, [k]).reason, new RegExp(`dataPolicy does not allow sending ${k}`));
  assert.equal(P({ id: 'claude-code', paid: false }, ['source'], { dataPolicy: ['source'] }).allow, true);
  assert.equal(P({ id: 'claude-code', paid: false }, ['source', 'screenshots'], { dataPolicy: ['source'] }).allow, false);
  assert.match(P({ id: 'anthropic' }, ['prompt']).reason, /allowPaid/);
  assert.equal(P({ id: 'anthropic' }, ['prompt'], { allowPaid: true }).allow, true);
  assert.equal(P({ id: 'anthropic' }, ['source'], { allowPaid: true }).allow, false, 'paying does not open the data policy');
  assert.equal(P({ id: 'ollama', local: true }, ['source', 'screenshots']).allow, true);
});

test('unknown action and policy errors fail closed', () => {
  assert.match(authorize({ action: 'teleport' }).reason, /unknown action/);
  assert.equal(authorize({ action: 'navigate', url: 'http://localhost/', config: { get allowedHosts() { throw new Error('boom'); } } }).allow, false);
});

test('audit log: every decision appended as redacted JSONL under the target', () => {
  const t = ws();
  authorize({ action: 'navigate', target: t, url: 'https://evil.example/?token=supersecretvalue123&x=1', config: cfg() });
  authorize({ action: 'db', target: t, data: "SELECT * FROM users WHERE password = 'hunter2hunter2'", config: cfg() });
  authorize({ action: 'request', target: t, url: 'http://user:pa55w0rd@localhost/', method: 'GET', config: cfg(), log: false });
  const lines = readFileSync(join(t, '.qa-nexus/audit.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map((l) => [l.kind, l.action, l.allow]), [['policy', 'navigate', false], ['policy', 'db', true]]);
  const raw = readFileSync(join(t, '.qa-nexus/audit.log'), 'utf8');
  assert.ok(!raw.includes('supersecretvalue123') && !raw.includes('hunter2hunter2'), raw);
  assert.ok(lines.every((l) => l.ts && l.mode === 'AUDIT_ONLY'));
});

test('policyFetch: blocks disallowed hosts/methods and redirects to them', async () => {
  const calls = [];
  const fake = (routes) => async (url, init) => { calls.push([init.method ?? 'GET', url]); const r = routes[url] ?? { status: 200 }; return new Response(r.body ?? 'ok', { status: r.status, headers: r.headers }); };
  const c = cfg();
  await assert.rejects(policyFetch('https://evil.example/', {}, { config: c, fetchImpl: fake({}) }), /policy: host evil.example/);
  await assert.rejects(policyFetch('https://staging.example.com/x', { method: 'POST' }, { config: c, fetchImpl: fake({}) }), /allowMutations/);
  const routes = { 'http://localhost/a': { status: 302, headers: { location: '/b' } }, 'http://localhost/b': { status: 301, headers: { location: 'https://evil.example/steal' } } };
  await assert.rejects(policyFetch('http://localhost/a', {}, { config: c, fetchImpl: fake(routes) }), /redirect .*evil\.example/);
  assert.ok(!calls.some(([, u]) => u.includes('evil')), 'evil host never contacted');
  const ok = await policyFetch('http://localhost/a', {}, { config: c, fetchImpl: fake({ 'http://localhost/a': { status: 302, headers: { location: '/c' } } }) });
  assert.equal(ok.status, 200);
  const manual = await policyFetch('http://localhost/a', { redirect: 'manual' }, { config: c, fetchImpl: fake(routes) });
  assert.equal(manual.status, 302, 'redirect: manual returns the 3xx untouched');
});

test('targetOfRunDir only maps real workspace run dirs', () => {
  assert.equal(targetOfRunDir('/repo/.qa-nexus/runs/20260101T000000Z-ab12'), resolve('/repo')); // D:\\repo on Windows
  assert.equal(targetOfRunDir('/tmp/qa-int-x'), undefined);
  assert.equal(targetOfRunDir(undefined), undefined);
});
