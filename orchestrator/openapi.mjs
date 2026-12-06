// Find an API's OpenAPI/Swagger document (file in the repo, config, or a well-known URL) and derive contract entries from it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { policyFetch } from './policy.mjs';

const FILES = ['openapi.json', 'swagger.json'];
const DIRS = ['', '.', 'docs', 'api', 'packages/contracts', 'contracts'];
// NestJS: /docs-json (SwaggerModule.setup('docs')) or /api-json; FastAPI /openapi.json; Spring /v3/api-docs; Swashbuckle /swagger/v1/swagger.json.
export const URL_PATHS = ['/openapi.json', '/docs-json', '/api-json', '/swagger.json', '/api/docs-json', '/api/openapi.json', '/v3/api-docs', '/swagger/v1/swagger.json'];
const isDoc = (j) => j && typeof j === 'object' && (j.openapi || j.swagger) && j.paths && typeof j.paths === 'object';
const readDoc = (f) => { try { const j = JSON.parse(readFileSync(f, 'utf8')); return isDoc(j) ? j : null; } catch { return null; } };

/** Repo file candidates: <target>/{,docs,api,packages/contracts,contracts,apps/*,packages/*}/{openapi,swagger}.json. */
export function openApiFiles(target) {
  if (!target) return [];
  const sub = ['apps', 'packages'].flatMap((g) => { try { return readdirSync(join(target, g), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${g}/${e.name}`); } catch { return []; } });
  return [...DIRS, ...sub].flatMap((d) => FILES.map((f) => join(target, d, f))).filter((f) => existsSync(f));
}

/** -> { doc, source } | null. Order: config.openapi (URL or repo-relative file), repo files, then URLs on the API host (config.apiUrl, else baseUrl). */
export async function findOpenApi({ target, config = {}, baseUrl, fetchImpl }) {
  const want = config.openapi || config.schemathesis?.spec;
  const apiUrl = config.apiUrl || baseUrl;
  // A configured file is the answer even when we cannot read it (YAML): discovery must not override it.
  if (want && !/^https?:/.test(want)) { const f = resolve(target ?? '.', want), doc = readDoc(f); return doc ? { doc, source: f } : null; }
  const urls = want && /^https?:/.test(want) ? [want] : [];
  if (!urls.length) {
    for (const f of openApiFiles(target)) { const doc = readDoc(f); if (doc) return { doc, source: f }; }
    if (apiUrl) urls.push(...URL_PATHS.map((p) => new URL(p, apiUrl).href));
  }
  for (const u of urls) {
    try {
      const res = await policyFetch(u, { signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } }, { config, target, ...(fetchImpl ? { fetchImpl } : {}) });
      if (res.status !== 200) continue;
      const doc = JSON.parse(await res.text());
      if (isDoc(doc)) return { doc, source: u };
    } catch { /* not there / policy refused / not JSON: try the next */ }
  }
  return null;
}

const deref = (doc, s, depth = 0) => (s?.$ref && depth < 5 ? deref(doc, s.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o?.[k], doc), depth + 1) : s);

/**
 * Contract entries for the safe subset of a spec: GET operations without path parameters or required query/header parameters.
 * Secured operations (op.security, else doc.security) expect 401 without credentials; public ones expect their lowest 2xx and, when the
 * JSON schema lists `required` properties, those keys (items of an array response).
 */
export function contractsFromOpenApi(doc, { max = 200 } = {}) {
  const out = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    const op = item?.get;
    // Operations that need input (required query/header params) cannot be probed bare: the 400 they return is the spec working.
    const needs = !!op && [...(item.parameters ?? []), ...(op.parameters ?? [])].some((p) => deref(doc, p)?.required);
    // Webhook receivers answer providers (signed calls, verify tokens), not a bare GET: probing them only measures local config.
    if (!op || /[{:]/.test(path) || op.deprecated || needs || /webhook/i.test(path)) continue;
    const secured = (op.security ?? doc.security ?? []).some((s) => Object.keys(s).length);
    if (secured) { out.push({ method: 'GET', path, status: 401, derived: true }); continue; }
    const ok = Object.keys(op.responses ?? {}).filter((c) => /^2\d\d$/.test(c)).sort()[0];
    if (!ok) continue;
    let s = deref(doc, op.responses[ok]?.content?.['application/json']?.schema);
    if (s?.type === 'array') s = deref(doc, s.items);
    const keys = Array.isArray(s?.required) ? s.required.slice(0, 8) : [];
    out.push({ method: 'GET', path, status: Number(ok), derived: true, ...(keys.length ? { keys } : {}) });
  }
  return out.slice(0, max);
}
