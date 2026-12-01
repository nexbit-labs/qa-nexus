import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../../orchestrator/redact.mjs';
import { budgetStatus } from '../../orchestrator/budget.mjs';
import { planTasks } from '../../orchestrator/router.mjs';

test('redact masks secrets in text and objects, keeps normal text', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123_-';
  const out = redact(`Authorization: Bearer abcdefgh12345 token=${jwt} mail bob@ex.com
password: "hunter22" https://u:pw123@db.local/x?api_key=XYZ123&page=2 Cookie: sid=1; a=2 AKIAABCDEFGHIJKLMNOP`);
  for (const leak of ['abcdefgh12345', jwt, 'bob@ex.com', 'hunter22', 'pw123', 'XYZ123', 'sid=1', 'AKIAABCDEFGHIJKLMNOP']) {
    assert.ok(!out.includes(leak), `leaked ${leak}: ${out}`);
  }
  assert.ok(out.includes('page=2'));
  assert.deepEqual(redact({ user: 'ok', password: 'x', nested: [{ apiKey: 'k', note: 'Login button misaligned' }], n: 3 }),
    { user: 'ok', password: '[REDACTED]', nested: [{ apiKey: '[REDACTED]', note: 'Login button misaligned' }], n: 3 });
});

test('budget warn/exhausted', () => {
  assert.equal(budgetStatus({ budget: { maxTokens: null, usedTokens: 5 } }).exhausted, false);
  const s = { budget: { maxTokens: 100, usedTokens: 85 } };
  assert.deepEqual(budgetStatus(s, { warnAtPct: 80 }), { usedTokens: 85, usedPct: 85, warn: true, exhausted: false });
  s.budget.usedTokens = 100;
  assert.equal(budgetStatus(s, { hardLimit: true }).exhausted, true);
});

test('router: ids, skips, auth deps, k6 guard, agents', () => {
  const ctx = { platforms: ['web', 'api'], baseUrl: 'http://localhost:3000', config: { roles: ['admin'], rbac: {}, allowLoadTest: true } };
  const by = Object.fromEntries(planTasks('full', ctx).map((x) => [x.id, x]));
  assert.deepEqual(by['content.spell'].deps, ['discover', 'web.crawl']);
  assert.deepEqual(by['web.crawl'].deps, ['discover', 'web.auth']);
  assert.equal(by['web.rbac'].status, 'PENDING');
  assert.equal(by['performance.k6'].status, 'PENDING');
  assert.match(by['mobile.maestro'].blocker, /not applicable/);
  assert.match(by['agent.qa-20-android-tester'].blocker, /not applicable/);
  assert.match(by['agent.qa-07-ui-design-auditor'].blocker, /need Claude/);
  assert.ok(by['agent.qa-director'].deps.includes('agent.qa-30-defect-verifier'));
  assert.equal(Object.values(by).filter((t) => t.kind === 'agent').length, 39); // 29 + qa-31..38 + verifier + director

  const remote = Object.fromEntries(planTasks('full', { ...ctx, baseUrl: 'https://staging.example.com', config: { allowLoadTest: true } }).map((x) => [x.id, x]));
  assert.match(remote['performance.k6'].blocker, /local host/);
  assert.match(remote['web.auth'].blocker, /no roles/);
  assert.deepEqual(remote['web.visual'].deps, ['discover', 'web.crawl']);

  const quick = Object.fromEntries(planTasks('quick', { platforms: ['api'], agents: true }).map((x) => [x.id, x]));
  assert.equal(quick['agent.qa-14-api-tester'].status, 'PENDING');
  assert.match(quick['agent.qa-09-accessibility-auditor'].blocker, /adapters were skipped \(web.crawl: not applicable/);
  assert.equal(quick['agent.qa-director'].status, 'PENDING');
  assert.equal(quick['agent.qa-11-visual-regression-tester'], undefined); // web.visual not in quick
  assert.throws(() => planTasks('nope'), /unknown profile/);
});
