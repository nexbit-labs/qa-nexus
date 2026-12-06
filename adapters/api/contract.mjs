import { define, finding, test, join, readFileSync, existsSync } from '../lib.mjs';
import { policyFetch } from '../../orchestrator/policy.mjs';
import { findOpenApi, contractsFromOpenApi } from '../../orchestrator/openapi.mjs';
export const run = define('api.contract', async ({ baseUrl, target, config }) => {
  const api = config.apiUrl || baseUrl; // multi-app targets: config.apiUrl is the API host, baseUrl the website
  if (!api) return { tool: 'fetch', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  const cands = [config.contractsFile, target && join(target, '.qa-nexus', 'contracts.json'), target && join(target, 'contracts.json')].filter(Boolean);
  const file = cands.find((c) => existsSync(c));
  // No hand-written contracts: derive safe GET checks from the API's OpenAPI document (repo file or well-known URL).
  const spec = file ? null : await findOpenApi({ target, config, baseUrl: api });
  if (!file && !spec) return { tool: 'fetch', status: 'SKIPPED', blocker: 'no contracts.json and no OpenAPI document found', tests: [], findings: [] };
  const j = file ? JSON.parse(readFileSync(file, 'utf8')) : null, eps = spec ? contractsFromOpenApi(spec.doc, { max: config.contract?.maxEndpoints }) : Array.isArray(j) ? j : j.endpoints || [];
  const tests = [], findings = [];
  for (const e of eps) {
    const method = (e.method || 'GET').toUpperCase(), id = `api.contract.${method}.${e.path}`;
    const t0 = Date.now(); let res, body, text = '';
    try {
      res = await policyFetch(new URL(e.path, api), { method, redirect: 'manual', headers: e.body ? { 'content-type': 'application/json' } : {}, body: e.body ? JSON.stringify(e.body) : undefined, signal: AbortSignal.timeout(config.timeouts?.pageMs ?? 30000) }, { config, target });
      text = method === 'HEAD' ? '' : await res.text();
    } catch (err) {
      if (err.policy) { tests.push(test(id, 'api', 'SKIPPED', err.message)); continue; }
      tests.push(test(id, 'api', 'FAILED', 'request failed: ' + err.message)); findings.push(finding({ title: `${method} ${e.path} unreachable`, category: 'api', classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity: 'S1', route: e.path, platform: 'api', actual: err.message })); continue; }
    const ms = Date.now() - t0, problems = [];
    const mk = (title, o) => findings.push(finding({ title: `${method} ${e.path}: ${title}`, category: 'api', classification: 'CONFIRMED_DEFECT', confidence: 0.9, route: e.path, platform: 'api', feature: 'contract', steps: [`${method} ${e.path}`], ...o }));
    if (e.derived && (res.status === 400 || res.status === 422) && e.status !== res.status) {
      // The spec lists no required input, the server wants some (e.g. "one of lat/lng, place or name"): the document is incomplete,
      // the handler may well be right. Reported for review, not as a broken endpoint; shape checks are moot without a 2xx body.
      problems.push('spec');
      mk('server requires input the OpenAPI document does not declare', { classification: 'SUSPECTED_DEFECT', confidence: 0.6, severity: 'S3', priority: 'P2', expected: `HTTP ${e.status} with no parameters (no parameter is marked required)`, actual: `HTTP ${res.status}: ${text.slice(0, 120)}`, remediation: 'Mark the parameters required, or describe the constraint (oneOf) in the spec, so clients and contract tests know.' });
      tests.push(test(id, 'api', 'FAILED', `spec: ${res.status} without input`, { durationMs: ms })); continue;
    }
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
  return { tool: 'fetch', toolVersion: process.version, tests, findings, ...(spec ? { meta: { openapi: spec.source, endpoints: eps.length } } : {}) };
}, import.meta.url);
