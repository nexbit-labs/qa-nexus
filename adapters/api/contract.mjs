import { define, finding, test, join, readFileSync, existsSync, isLocal } from '../lib.mjs';

const SAFE = ['GET', 'HEAD'];
export const run = define('api.contract', async ({ baseUrl, target, config }) => {
  if (!baseUrl) return { tool: 'fetch', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  const cands = [config.contractsFile, target && join(target, '.qa-nexus', 'contracts.json'), target && join(target, 'contracts.json')].filter(Boolean);
  const file = cands.find((c) => existsSync(c));
  if (!file) return { tool: 'fetch', status: 'SKIPPED', blocker: 'no contracts.json found', tests: [], findings: [] };
  const j = JSON.parse(readFileSync(file, 'utf8')), eps = Array.isArray(j) ? j : j.endpoints || [];
  const local = isLocal(baseUrl), tests = [], findings = [];
  for (const e of eps) {
    const method = (e.method || 'GET').toUpperCase(), id = `api.contract.${method}.${e.path}`;
    if (!SAFE.includes(method) && !local) { tests.push(test(id, 'api', 'SKIPPED', `${method} not allowed on non-local host`)); continue; }
    const t0 = Date.now(); let res, body, text = '';
    try {
      res = await fetch(new URL(e.path, baseUrl), { method, redirect: 'manual', headers: e.body ? { 'content-type': 'application/json' } : {}, body: e.body ? JSON.stringify(e.body) : undefined, signal: AbortSignal.timeout(config.timeouts?.pageMs ?? 30000) });
      text = method === 'HEAD' ? '' : await res.text();
    } catch (err) { tests.push(test(id, 'api', 'FAILED', 'request failed: ' + err.message)); findings.push(finding({ title: `${method} ${e.path} unreachable`, category: 'api', classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity: 'S1', route: e.path, platform: 'api', actual: err.message })); continue; }
    const ms = Date.now() - t0, problems = [];
    const mk = (title, o) => findings.push(finding({ title: `${method} ${e.path}: ${title}`, category: 'api', classification: 'CONFIRMED_DEFECT', confidence: 0.9, route: e.path, platform: 'api', feature: 'contract', steps: [`${method} ${e.path}`], ...o }));
    if (e.status && res.status !== e.status) {
      problems.push('status');
      const auth = e.status === 401 || e.status === 403;
      mk(auth ? 'accessible without authentication' : 'unexpected status', { category: auth ? 'security' : 'api', severity: auth ? 'S1' : 'S2', priority: auth ? 'P0' : 'P1', expected: `HTTP ${e.status}`, actual: `HTTP ${res.status}` });
    }
    if (e.keys?.length) {
      try { body = JSON.parse(text); } catch { body = undefined; }
      const sample = Array.isArray(body) ? body[0] : body;
      const miss = body === undefined ? e.keys : e.keys.filter((k) => !sample || typeof sample !== 'object' || !(k in sample));
      if (miss.length) { problems.push('shape'); mk(body === undefined ? 'response is not JSON' : `missing keys ${miss.join(', ')}`, { severity: 'S2', priority: 'P1', expected: `keys: ${e.keys.join(', ')}`, actual: body === undefined ? text.slice(0, 100) : `keys: ${Object.keys(sample || {}).join(', ')}` }); }
    }
    if (e.maxMs && ms > e.maxMs) { problems.push('latency'); mk(`slow response (${ms}ms)`, { category: 'performance', severity: 'S3', priority: 'P2', expected: `<= ${e.maxMs}ms`, actual: `${ms}ms` }); }
    tests.push(test(id, 'api', problems.length ? 'FAILED' : 'PASSED', problems.join(',') || `${res.status} in ${ms}ms`, { durationMs: ms }));
  }
  return { tool: 'fetch', toolVersion: process.version, tests, findings };
}, import.meta.url);
