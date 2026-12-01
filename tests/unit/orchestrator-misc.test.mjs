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

test('router plans profile; skips by stack and missing url', () => {
  const t = planTasks('full', { platforms: ['web', 'api'], baseUrl: null });
  const by = Object.fromEntries(t.map((x) => [x.id, x]));
  assert.equal(by.discover.status, 'PENDING');
  assert.match(by['web.crawl'].blocker, /baseUrl/);
  assert.match(by['mobile.ios'].blocker, /not applicable/);
  assert.equal(by['security.semgrep'].status, 'PENDING');
  assert.deepEqual(by['web.a11y'].deps, ['discover', 'web.crawl']);
  assert.throws(() => planTasks('nope'), /unknown profile/);
});
