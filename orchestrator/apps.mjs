// Multi-app targets (a monorepo with a website, an admin console and an API): config.apps = [{ name, baseUrl, kind?: 'web' | 'api' }].
// `dir` (repo-relative, optional) lets route-based adapters (visual, regression) keep to that app's own routes (config.appDir).
// A run tests one web app at a time; an `api` app supplies config.apiUrl for api.contract / api.schemathesis.

/** -> [{ name, cfg }]: one config per run. which: undefined (the first web app), an app name, or 'all' (every web app, in order). No apps: the config as is. */
export function appRuns(cfg, which) {
  const apps = cfg.apps ?? [];
  if (!apps.length) {
    if (which) throw new Error(`--app ${which}: config.apps is empty (add apps: [{ "name": "web", "baseUrl": "..." }])`);
    return [{ name: null, cfg }];
  }
  const api = apps.find((a) => a.kind === 'api');
  const web = apps.filter((a) => a.kind !== 'api');
  const pick = which === 'all' ? web : which ? apps.filter((a) => a.name === which) : web.slice(0, 1);
  if (!pick.length) throw new Error(`--app ${which}: no such app (have: ${apps.map((a) => a.name).join(', ')})`);
  return pick.map((a) => ({ name: a.name, cfg: { ...cfg, baseUrl: a.baseUrl, appDir: a.dir ?? null, ...(api && api !== a ? { apiUrl: cfg.apiUrl ?? api.baseUrl } : a.kind === 'api' ? { apiUrl: a.baseUrl } : {}) } }));
}
