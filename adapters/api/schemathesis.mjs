import { define, finding, fp, test, join, readFileSync, existsSync, isLocal, sh, redact, blocked } from '../lib.mjs';
import { mkdtempSync } from 'node:fs';
import { findOpenApi } from '../../orchestrator/openapi.mjs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const SEV = { ST108: ['S2', 'P1'], ST103: ['S3', 'P2'], ST201: ['S2', 'P1'], ST204: ['S3', 'P2'] };

/** One finding per kind when the same failure hits many operations (an app-wide gap, e.g. 401 never documented): 114 identical findings bury the rest. */
export function collapseFindings(findings, min = 6) {
  const groups = new Map();
  for (const f of findings) { const k = `${f.title.replace(/^\S+ \S+: /, '')}|${f.actual}`; groups.set(k, [...(groups.get(k) ?? []), f]); }
  return [...groups.values()].flatMap((g) => g.length < min ? g : [{ ...g[0], title: `${g[0].title.replace(/^(\S+ \S+): /, '')} (${g.length} operations)`, route: null, fingerprint: fp(g[0].category, null, g[0].title.replace(/^\S+ \S+: /, '')),
    description: `Same failure on ${g.length} operations: ${g.slice(0, 10).map((f) => f.title.match(/^(\S+ \S+):/)[1]).join(', ')}${g.length > 10 ? ', ...' : ''}`, steps: g[0].steps.slice(0, 1).concat(`e.g. ${g[0].title.match(/^(\S+ \S+):/)[1]}`) }]);
}

/** Spec for schemathesis: a configured one as given (schemathesis reads YAML and fetches URLs itself), else discovered JSON, repo YAML, then the FastAPI default. */
export async function specFor({ target, config, baseUrl }) {
  const want = config.openapi || config.schemathesis?.spec;
  if (want) return /^https?:/.test(want) ? want : resolve(target ?? '.', want);
  return (await findOpenApi({ target, config, baseUrl }))?.source
    ?? ['openapi.yaml', 'openapi.yml'].map((f) => target && join(target, f)).find((f) => f && existsSync(f))
    ?? new URL('/openapi.json', baseUrl).href;
}

// Property-based OpenAPI testing via `uvx schemathesis`. Local hosts (or config.allowedHosts); safe methods only off-localhost.
export const run = define('api.schemathesis', async ({ runDir, baseUrl, target, config }) => {
  const cfg = config.schemathesis || {};
  baseUrl = config.apiUrl || baseUrl; // multi-app targets: the API host, not the website
  if (!baseUrl) return { tool: 'schemathesis', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  const host = new URL(baseUrl).hostname, local = isLocal(baseUrl);
  if (!local && !(config.allowedHosts || []).includes(host)) return { tool: 'schemathesis', status: 'SKIPPED', blocker: `host ${host} not local or in allowedHosts`, tests: [], findings: [] };
  const spec = await specFor({ target, config, baseUrl });
  const v = await sh('uvx', ['schemathesis', '--version']);
  if (v.missing || v.code) return blocked('schemathesis', 'install uv (https://docs.astral.sh/uv/) then run: uvx schemathesis --version');
  const dir = mkdtempSync(join(tmpdir(), 'qa-st-')), xml = join(dir, 'junit.xml');
  const a = ['schemathesis', 'run', spec, '--url', baseUrl, '--checks', 'all', '--max-examples', String(cfg.maxExamples ?? 20), '--no-color', '--report', 'junit', '--report-junit-path', xml, '--seed', String(cfg.seed ?? 1)];
  if (!local || cfg.safeOnly) a.push('--include-method', 'GET', '--include-method', 'HEAD');
  for (const h of cfg.headers || []) a.push('-H', h);
  const r = await sh('uvx', a, { cwd: dir, timeout: (cfg.maxTimeSec ?? 120) * 1000 });  // ponytail: --max-time hangs schemathesis 4.34 after Coverage; hard process timeout instead
  if (!existsSync(xml)) return { tool: 'schemathesis', status: 'BLOCKED', blocker: 'schemathesis produced no report: ' + redact(r.stderr + r.stdout).slice(-300), tests: [], findings: [] };
  const tests = [], findings = [];
  for (const m of readFileSync(xml, 'utf8').matchAll(/<testcase name="([^"]*)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const name = unxml(m[1]), [method, path] = name.split(' '), id = `api.schemathesis.${method}.${path}`;
    const fails = [...(m[2] || '').matchAll(/<failure[^>]*message="([^"]*)"[^>]*>([\s\S]*?)<\/failure>/g)];
    tests.push(test(id, 'api', fails.length ? 'FAILED' : 'PASSED', fails.map((f) => f[1]).join(',')));
    for (const f of fails) {
      const body = unxml(f[2]), code = f[1], line = body.split('\n').find((l) => /^- ST\d+/.test(l)) || code, detail = (body.split('\n').map((s) => s.trim()).filter(Boolean)[2] || '').slice(0, 200);
      const [severity, priority] = SEV[code] || ['S2', 'P1'];
      findings.push(finding({ title: `${method} ${path}: ${line.replace(/^- ST\d+ /, '')}`, category: 'api', classification: 'CONFIRMED_DEFECT', confidence: 0.9, severity, priority, route: path, platform: 'api', feature: 'schemathesis',
        steps: [`Send generated request (schemathesis seed ${cfg.seed ?? 1})`, `${method} ${path}`], expected: 'response conforms to the OpenAPI spec', actual: redact(`${code}: ${detail}`), evidence: [], remediation: 'Fix the handler or the OpenAPI spec so they agree.' }));
    }
  }
  return { tool: 'schemathesis', toolVersion: v.stdout.trim().replace(/^schemathesis, version /, ''), tests, findings: collapseFindings(findings) };
}, import.meta.url);
