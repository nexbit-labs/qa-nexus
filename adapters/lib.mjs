// Shared adapter helpers (stream B). Stdlib only.
import { writeFileSync, mkdirSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { execBin } from '../orchestrator/bin.mjs';
import { pathToFileURL } from 'node:url';

export const args = (argv = process.argv.slice(2)) => {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
  return o;
};

export const loadConfig = (file, runDir) => {
  const def = JSON.parse(readFileSync(new URL('../config/default.json', import.meta.url), 'utf8'));
  const f = file || (runDir && join(runDir, '..', '..', 'config.json'));
  let c = {};
  try { c = JSON.parse(readFileSync(f, 'utf8')); } catch {}
  return { ...def, ...c };
};

export const redact = (s) => String(s)
  .replace(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, '[REDACTED_JWT]')
  .replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1[REDACTED]')
  .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',;]{4,}/gi, '$1[REDACTED]')
  .replace(/\b(AKIA[0-9A-Z]{16}|gh[pousr]_\w{20,}|sk-[\w-]{20,})\b/g, '[REDACTED_KEY]');

/** Make a secret-bearing file private to the current user: chmod 0600 on POSIX, an owner-only ACL (icacls) on Windows. */
export function lockDown(file) {
  chmodSync(file, 0o600);
  if (process.platform === 'win32') execFileSync('icacls', [file, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`], { stdio: 'ignore' });
}

export const isLocal = (url) => { try { return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; } };

// Children still running: an adapter killed on timeout (SIGTERM from the engine) must not orphan semgrep/gitleaks/trivy.
const kids = new Set();
process.once('SIGTERM', () => { for (const k of kids) k.kill('SIGKILL'); process.exit(143); });
export const sh = (cmd, a, opt = {}) => new Promise((res) => {
  const k = execBin(cmd, a, { maxBuffer: 1 << 28, timeout: 600000, ...opt }, (err, stdout, stderr) => {
    kids.delete(k);
    res({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, missing: err?.code === 'ENOENT', stdout, stderr: stderr || '' });
  });
  kids.add(k);
});

export const fp = (category, route, title) =>
  createHash('sha1').update([category, route || '', String(title).toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()].join('|')).digest('hex');

export const finding = (o) => ({
  id: null, classification: 'SUSPECTED_DEFECT', severity: 'S3', priority: 'P2', confidence: 0.6, verification: 'UNVERIFIED',
  route: null, feature: null, platform: 'web', role: null, preconditions: null, steps: [], expected: null, actual: null,
  evidence: [], sourceFiles: [], rootCause: null, impact: null, remediation: null, verifiedBy: null, duplicates: [], status: 'OPEN',
  description: '', ...o, fingerprint: fp(o.category, o.route, o.title),
});

export const test = (id, category, status, message = '', extra = {}) => ({ id, itemId: null, category, status, durationMs: 0, message, ...extra });

// Wrap an adapter body. body(ctx) -> {tool,toolVersion,status?,blocker?,tests,findings,meta?}
export function define(adapter, body, metaUrl) {
  const run = async (ctx = {}) => {
    const t0 = Date.now(), startedAt = new Date().toISOString();
    ctx.config = ctx.config && typeof ctx.config === 'object' ? ctx.config : loadConfig(ctx.config, ctx.runDir);
    let r;
    try { r = await body(ctx); }
    catch (e) { r = { tool: null, status: 'BLOCKED', blocker: `adapter error: ${redact(e.message)}`, tests: [], findings: [] }; }
    const tests = r.tests || [], findings = r.findings || [];
    const out = {
      adapter, tool: r.tool ?? null, toolVersion: r.toolVersion ?? null,
      status: r.status || (findings.some((f) => f.classification !== 'FALSE_POSITIVE') || tests.some((x) => x.status === 'FAILED') ? 'FAILED' : 'PASSED'),
      blocker: r.blocker ?? null, startedAt, durationMs: Date.now() - t0, tests, findings: findings.map((f) => ({ ...f, reportedBy: adapter })),
      ...(r.meta ? { meta: r.meta } : {}),
    };
    if (ctx.runDir) { const f = join(ctx.runDir, 'results', adapter + '.json'); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(out, null, 2)); }
    return out;
  };
  const self = process.argv[1] && metaUrl === pathToFileURL(process.argv[1]).href;
  if (self) {
    const a = args();
    run({ runDir: a.runDir, baseUrl: a.baseUrl, target: a.target, config: a.config }).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
  }
  return run;
}

export const blocked = (tool, cmd) => ({ tool, status: 'BLOCKED', blocker: `tool ${tool} not installed: ${cmd}`, tests: [], findings: [] });
export const skipped = (tool, why, status = 'SKIPPED') => ({ tool, status, blocker: why, tests: [], findings: [] });
export { existsSync, readFileSync, writeFileSync, mkdirSync, join };
