import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTasks } from '../../orchestrator/engine.mjs';
import { loadState } from '../../orchestrator/state.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('pool caps concurrency and respects deps', async () => {
  let live = 0, peak = 0;
  const order = [];
  const job = (id, deps) => ({ id, deps, run: async () => { live++; peak = Math.max(peak, live); await sleep(10); live--; order.push(id); return id; } });
  const tasks = [...'abcdef'].map((id) => job(id)).concat(job('z', ['a', 'f']));
  const s = await runTasks(tasks, { concurrency: 4 });
  assert.equal(peak, 4);
  assert.equal(order.at(-1), 'z');
  assert.ok(Object.values(s.tasks).every((t) => t.status === 'done'));
});

test('retry, timeout, and dependent skip', async () => {
  let n = 0;
  const s = await runTasks([
    { id: 'flaky', run: async () => { if (++n < 3) throw new Error('boom'); return 'ok'; } },
    { id: 'slow', run: (signal) => sleep(200) },
    { id: 'after', deps: ['slow'], run: async () => 'never' },
    { id: 'after2', deps: ['after'], run: async () => 'never' },
  ], { retries: 2, timeoutMs: 30 });
  assert.deepEqual([s.tasks.flaky.status, s.tasks.flaky.attempts], ['done', 3]);
  assert.match(s.tasks.slow.error, /timeout/);
  assert.equal(s.tasks.after.status, 'skipped');
  assert.equal(s.tasks.after2.status, 'skipped');
});

test('resume skips done tasks and reruns the rest', async () => {
  const statePath = join(mkdtempSync(join(tmpdir(), 'qan-')), 'state.json');
  const ran = [];
  const mk = (fail) => [
    { id: 'a', run: async () => { ran.push('a'); } },
    { id: 'b', run: async () => { ran.push('b'); if (fail) throw new Error('x'); } },
  ];
  await runTasks(mk(true), { retries: 0, statePath });
  assert.equal(loadState(statePath).tasks.b.status, 'failed');
  ran.length = 0;
  const s = await runTasks(mk(false), { retries: 0, statePath });
  assert.deepEqual(ran, ['b']);
  assert.equal(s.tasks.b.status, 'done');
});

test('cycle and unknown dep', async () => {
  const s = await runTasks([{ id: 'x', deps: ['y'], run: async () => 1 }, { id: 'y', deps: ['x'], run: async () => 1 }]);
  assert.equal(s.tasks.x.error, 'dependency cycle');
  await assert.rejects(runTasks([{ id: 'x', deps: ['nope'], run: async () => 1 }]), /unknown dep/);
});
