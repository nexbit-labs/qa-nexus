import { define, finding, test, sh, join, mkdirSync, readFileSync } from '../lib.mjs';

export const run = define('performance.lighthouse', async ({ runDir, baseUrl, config }) => {
  if (!baseUrl) return { tool: 'lighthouse', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  mkdirSync(join(runDir, 'evidence', 'performance'), { recursive: true });
  const out = join(runDir, 'evidence', 'performance', 'lighthouse.json');
  const r = await sh('npx', ['--yes', `lighthouse@${config.lighthouseVersion || '12'}`, baseUrl, '--output=json', `--output-path=${out}`, '--quiet', '--only-categories=performance', '--chrome-flags=--headless=new --no-sandbox'], { timeout: 300000 });
  let j; try { j = JSON.parse(readFileSync(out, 'utf8')); } catch {
    return { tool: 'lighthouse', status: 'BLOCKED', blocker: `lighthouse failed (install: npm i -g lighthouse; needs Chrome): ${r.stderr.slice(-200)}`, tests: [], findings: [] };
  }
  const b = config.performance || {}, a = j.audits, v = (k) => a[k]?.numericValue;
  const checks = [['lcp', 'largest-contentful-paint', b.lcpMs, 'ms'], ['cls', 'cumulative-layout-shift', b.cls, ''], ['tbt', 'total-blocking-time', b.tbtMs, 'ms']];
  const tests = [], findings = [];
  for (const [n, k, budget, u] of checks) {
    const val = v(k); if (val == null || budget == null) continue;
    const bad = val > budget;
    tests.push(test(`perf.lighthouse.${n}`, 'performance', bad ? 'FAILED' : 'PASSED', `${val.toFixed(n === 'cls' ? 3 : 0)}${u} (budget ${budget}${u})`));
    if (bad) findings.push(finding({ title: `${n.toUpperCase()} over budget`, category: 'performance', classification: 'CONFIRMED_DEFECT', confidence: 0.85, severity: 'S3', route: new URL(baseUrl).pathname, expected: `<= ${budget}${u}`, actual: `${val.toFixed(2)}${u}`, evidence: ['evidence/performance/lighthouse.json'] }));
  }
  return { tool: 'lighthouse', toolVersion: j.lighthouseVersion, tests, findings, meta: { score: j.categories?.performance?.score } };
}, import.meta.url);
