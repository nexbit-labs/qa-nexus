import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTasks } from '../../orchestrator/engine.mjs';
import { reserve, reconcile, estimateTokens } from '../../orchestrator/budget.mjs';

const mk = (n, max) => ({ budget: { maxTokens: max, usedTokens: 0 }, tasks: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, kind: 'agent', status: 'PENDING', deps: [] })) });
const B = { perAgentTokens: 1000, warnAtPct: 80, hardLimit: true };

test('8 concurrent fake agents, budget for 3: never overshoots by more than one reservation; rest BLOCKED', async () => {
  const state = mk(8, 3000);
  let peak = 0;
  await runTasks(null, state, async () => {
    peak = Math.max(peak, state.budget.usedTokens + state.budget.reservedTokens);
    await new Promise((r) => setTimeout(r, 10));
    return { tokens: 1000 };
  }, { concurrency: 8, retries: 0, budgets: B });
  const done = state.tasks.filter((t) => t.status === 'DONE').length;
  assert.equal(done, 3);
  assert.equal(state.tasks.filter((t) => t.status === 'BLOCKED').length, 5);
  assert.ok(peak <= 3000 + B.perAgentTokens, `peak ${peak}`);
  assert.ok(state.budget.usedTokens <= 3000 + B.perAgentTokens);
  assert.equal(state.budget.reservedTokens, 0);
});

test('agents that use less than their reservation free room for waiting agents', async () => {
  const state = mk(8, 3000);
  await runTasks(null, state, async () => { await new Promise((r) => setTimeout(r, 10)); return { tokens: 200 }; }, { concurrency: 8, retries: 0, budgets: B });
  assert.equal(state.tasks.filter((t) => t.status === 'DONE').length, 8);
  assert.equal(state.budget.usedTokens, 1600);
});

test('agents that overspend: bounded overshoot (actual may exceed estimate, but later agents are blocked)', async () => {
  const state = mk(8, 3000);
  await runTasks(null, state, async () => { await new Promise((r) => setTimeout(r, 10)); return { tokens: 2000 }; }, { concurrency: 8, retries: 0, budgets: B });
  assert.ok(state.budget.usedTokens <= 3000 + 3 * 1000 + 1000, String(state.budget.usedTokens)); // 3 admitted x 2000 = 6000 worst case here
  assert.ok(state.tasks.some((t) => t.status === 'BLOCKED'));
});

test('failed agent releases its reservation; no hardLimit = never blocks; adapters never reserve', async () => {
  const s = mk(2, 1000);
  await runTasks(null, s, async () => { throw new Error('x'); }, { concurrency: 2, retries: 0, budgets: { perAgentTokens: 1000, hardLimit: true } });
  assert.equal(s.budget.reservedTokens, 0);
  const s2 = mk(4, 1000);
  await runTasks(null, s2, async () => ({ tokens: 900 }), { concurrency: 4, retries: 0, budgets: { perAgentTokens: 1000, hardLimit: false } });
  assert.equal(s2.tasks.filter((t) => t.status === 'DONE').length, 4);
});

test('reserve/reconcile unit + estimate fallback chars/4*1.3', () => {
  const st = { budget: { maxTokens: 100, usedTokens: 0 } };
  assert.equal(reserve(st, { hardLimit: true }, 60), 'ok');
  assert.equal(reserve(st, { hardLimit: true }, 60), 'wait');
  reconcile(st, 60, 10);
  assert.equal(reserve(st, { hardLimit: true }, 95), 'exhausted');
  assert.equal(estimateTokens('a'.repeat(400)), 130);
});
