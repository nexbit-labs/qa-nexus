import { define, finding, test, join, readFileSync, existsSync, isLocal, sh, redact, blocked } from '../lib.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const SEV = { ST108: ['S2', 'P1'], ST103: ['S3', 'P2'], ST201: ['S2', 'P1'], ST204: ['S3', 'P2'] };

// Property-based OpenAPI testing via `uvx schemathesis`. Local hosts (or config.allowedHosts); safe methods only off-localhost.
export const run = define('api.schemathesis', async ({ runDir, baseUrl, target, config }) => {
  const cfg = config.schemathesis || {};
  if (!baseUrl) return { tool: 'schemathesis', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  const host = new URL(baseUrl).hostname, local = isLocal(baseUrl);
  if (!local && !(config.allowedHosts || []).includes(host)) return { tool: 'schemathesis', status: 'SKIPPED', blocker: `host ${host} not local or in allowedHosts`, tests: [], findings: [] };
  const spec = [cfg.spec, ...['openapi.json', 'openapi.yaml', 'openapi.yml', 'swagger.json'].map((f) => target && join(target, f))].filter(Boolean).find((f) => /^https?:/.test(f) || existsSync(f)) || new URL('/openapi.json', baseUrl).href;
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
  return { tool: 'schemathesis', toolVersion: v.stdout.trim().replace(/^schemathesis, version /, ''), tests, findings };
}, import.meta.url);
