import { loadState, saveState } from './state.mjs';

/**
 * Run tasks [{ id, deps?: [id], run: async (signal) => result }] with a worker pool.
 * Each attempt gets an AbortSignal that fires on timeout. Failed attempts retry up to `retries`.
 * With `statePath`, progress is persisted after every change and tasks already `done` are skipped (resume).
 * A task whose dependency failed or was skipped is marked `skipped`.
 */
export async function runTasks(tasks, { concurrency = 4, retries = 2, timeoutMs = 60_000, statePath } = {}) {
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) {
    for (const d of t.deps ?? []) if (!ids.has(d)) throw new Error(`task ${t.id}: unknown dep ${d}`);
  }

  const state = statePath ? loadState(statePath) : { tasks: {} };
  const rec = (id) => (state.tasks[id] ??= { status: 'pending', attempts: 0 });
  const persist = () => statePath && saveState(statePath, state);
  // Anything left "running" by a crashed run starts over.
  for (const t of tasks) if (rec(t.id).status !== 'done') rec(t.id).status = 'pending';
  persist();

  const pending = new Set(tasks.filter((t) => rec(t.id).status === 'pending'));
  let active = 0;

  return new Promise((resolve) => {
    const pump = () => {
      for (const t of [...pending]) {
        const depStatus = (t.deps ?? []).map((d) => rec(d).status);
        if (depStatus.some((s) => s === 'failed' || s === 'skipped')) {
          pending.delete(t);
          Object.assign(rec(t.id), { status: 'skipped', error: 'dependency did not pass' });
          persist();
          continue;
        }
        if (active >= concurrency || !depStatus.every((s) => s === 'done')) continue;
        pending.delete(t);
        active++;
        execute(t).finally(() => {
          active--;
          pump();
        });
      }
      // Skips can unblock nothing but may cascade; loop until stable, then finish when idle.
      if (active === 0) {
        if ([...pending].some((t) => (t.deps ?? []).some((d) => ['failed', 'skipped'].includes(rec(d).status)))) return pump();
        for (const t of pending) Object.assign(rec(t.id), { status: 'skipped', error: 'dependency cycle' });
        persist();
        resolve(state);
      }
    };

    const execute = async (t) => {
      const r = rec(t.id);
      r.status = 'running';
      persist();
      for (let attempt = 0; attempt <= retries; attempt++) {
        r.attempts++;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs);
        try {
          const result = await Promise.race([
            t.run(ctl.signal),
            new Promise((_, rej) => ctl.signal.addEventListener('abort', () => rej(ctl.signal.reason))),
          ]);
          Object.assign(r, { status: 'done', result, error: undefined });
          break;
        } catch (e) {
          Object.assign(r, { status: 'failed', error: String(e?.message ?? e) });
        } finally {
          clearTimeout(timer);
        }
      }
      persist();
    };

    pump();
  });
}
