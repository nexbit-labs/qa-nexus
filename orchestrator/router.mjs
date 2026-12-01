// Profile -> task graph. Adapter ids are `<area>.<name>` and run as `node adapters/<area>/<name>.mjs`.
// Adapter files belong to stream B; a missing file is recorded as BLOCKED at run time, never faked.
const ADAPTERS = {
  'web.crawl': { platforms: ['web'], needsUrl: true },
  'web.a11y': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'web.responsive': { platforms: ['web'], needsUrl: true, deps: ['web.crawl'] },
  'content.spell': { platforms: ['web'], deps: ['web.crawl'] },
  'api.contract': { platforms: ['api', 'web'] },
  'security.semgrep': {},
  'security.trivy': {},
  'security.gitleaks': {},
  'perf.lighthouse': { platforms: ['web'], needsUrl: true },
  'mobile.android': { platforms: ['android'] },
  'mobile.ios': { platforms: ['ios'] },
};

export const PROFILES = {
  quick: ['web.crawl', 'web.a11y', 'api.contract', 'security.gitleaks'],
  ui: ['web.crawl', 'web.a11y', 'web.responsive', 'content.spell'],
  api: ['api.contract'],
  security: ['security.semgrep', 'security.trivy', 'security.gitleaks'],
  perf: ['perf.lighthouse'],
  mobile: ['mobile.android', 'mobile.ios'],
  full: Object.keys(ADAPTERS),
};

const task = (id, kind, deps = [], extra = {}) => ({
  id, kind, deps, agent: null, status: 'PENDING', attempts: 0, startedAt: null, finishedAt: null,
  durationMs: null, blocker: null, output: null, tokens: null, ...extra,
});

/** Build the task list for a run. Adapters not applicable to the discovered stack become SKIPPED with a reason. */
export function planTasks(profile, { platforms = [], baseUrl = null } = {}) {
  const ids = PROFILES[profile];
  if (!ids) throw new Error(`unknown profile "${profile}" (have: ${Object.keys(PROFILES).join(', ')})`);
  const tasks = [task('discover', 'engine')];
  for (const id of ids) {
    const a = ADAPTERS[id];
    const deps = ['discover', ...(a.deps ?? []).filter((d) => ids.includes(d))];
    let skip = null;
    if (a.platforms && platforms.length && !a.platforms.some((p) => platforms.includes(p))) skip = `not applicable: stack has no ${a.platforms.join('/')}`;
    else if (a.needsUrl && !baseUrl) skip = 'no baseUrl configured (pass --base-url)';
    tasks.push(task(id, 'adapter', deps, skip ? { status: 'SKIPPED', blocker: skip } : { output: `results/${id}.json` }));
  }
  // consolidate/report run after the pool (CLI), so a blocked adapter never blocks the report.
  return tasks;
}
