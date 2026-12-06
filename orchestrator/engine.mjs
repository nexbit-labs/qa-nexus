import { saveState } from './state.mjs';
import { addTokens, budgetStatus, reserve, reconcile } from './budget.mjs';

const now = () => new Date().toISOString();
const PASSED = new Set(['DONE']);
const DEAD = new Set(['FAILED', 'BLOCKED', 'SKIPPED']);

/**
 * Run state.tasks (contract task objects) with a worker pool, persisting state.json in `dir` after every change.
 * exec(task, signal) -> { status?: 'DONE'|'BLOCKED', output?, blocker?, tokens? }; throwing = crash -> retried.
 * Resume semantics: everything not DONE/SKIPPED (SKIPPED = plan decision) goes back to PENDING; only tasks whose deps are all DONE run.
 * Tasks with runnable(t) === false are never touched (agent tasks).
 * A task whose dep ended FAILED/BLOCKED/SKIPPED becomes BLOCKED with the reason.
 */
export async function runTasks(dir, state, exec, { concurrency = 4, retries = 2, timeoutMs = 600_000, budgets, runnable = () => true } = {}) {
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  for (const t of state.tasks) {
    for (const d of t.deps ?? []) if (!byId.has(d)) throw new Error(`task ${t.id}: unknown dep ${d}`);
    if (!runnable(t)) continue; // e.g. agent tasks: driven by Claude, left untouched
    if (t.status !== 'DONE' && t.status !== 'SKIPPED') Object.assign(t, { status: 'PENDING', blocker: null });
  }
  if (state.budget) state.budget.reservedTokens = 0; // stale reservations from an interrupted run
  const persist = () => dir && saveState(dir, state);
  persist();

  let active = 0;
  return new Promise((resolve, reject) => {
    const pump = () => {
      let changed = true;
      while (changed) {
        changed = false;
        for (const t of state.tasks) {
          if (t.status !== 'PENDING' || !runnable(t)) continue;
          const dead = (t.deps ?? []).find((d) => DEAD.has(byId.get(d).status));
          if (dead) {
            Object.assign(t, { status: 'BLOCKED', blocker: `dependency ${dead} is ${byId.get(dead).status}` });
            changed = true;
          } else if (budgetStatus(state, budgets).exhausted) {
            Object.assign(t, { status: 'BLOCKED', blocker: 'token budget exhausted (budgets.hardLimit)' });
            changed = true;
          } else if (active < concurrency && (t.deps ?? []).every((d) => PASSED.has(byId.get(d).status))) {
            const est = t.kind === 'agent' ? budgets?.perAgentTokens ?? 0 : 0;
            const rs = est ? reserve(state, budgets, est) : 'unlimited';
            if (rs === 'wait') continue; // room may free when a running agent reconciles
            if (rs === 'exhausted') { Object.assign(t, { status: 'BLOCKED', blocker: 'token budget exhausted (budgets.hardLimit)' }); changed = true; continue; }
            active++;
            execute(t, est).then(() => { active--; pump(); }, reject);
          }
        }
      }
      persist();
      if (active === 0) {
        for (const t of state.tasks) if (t.status === 'PENDING' && runnable(t)) Object.assign(t, { status: 'BLOCKED', blocker: 'dependency cycle' });
        persist();
        resolve(state);
      }
    };

    const execute = async (t, est = 0) => {
      Object.assign(t, { status: 'RUNNING', startedAt: now(), finishedAt: null, durationMs: null });
      persist();
      const t0 = Date.now();
      for (let attempt = 0; attempt <= retries; attempt++) {
        t.attempts = (t.attempts ?? 0) + 1;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs);
        try {
          const r = (await Promise.race([
            exec(t, ctl.signal),
            new Promise((_, rej) => ctl.signal.addEventListener('abort', () => rej(ctl.signal.reason))),
          ])) ?? {};
          if (r.tokens) t.tokens = (t.tokens ?? 0) + r.tokens;
          if (est) { reconcile(state, est, r.tokens); est = 0; } else if (r.tokens) addTokens(state, r.tokens);
          Object.assign(t, { status: r.status === 'BLOCKED' ? 'BLOCKED' : 'DONE', output: r.output ?? t.output ?? null, blocker: r.blocker ?? null });
          break;
        } catch (e) {
          Object.assign(t, { status: 'FAILED', blocker: String(e?.message ?? e) });
          if (ctl.signal.aborted) break; // a timeout is not transient: retrying would just burn the limit again (and 3x the wait)
        } finally {
          clearTimeout(timer);
        }
      }
      if (est) reconcile(state, est, 0); // failed/timed out: release the reservation
      Object.assign(t, { finishedAt: now(), durationMs: Date.now() - t0 });
    };

    pump();
  });
}
