import { define, finding, test, sh, join, mkdirSync, writeFileSync, readFileSync, blocked } from '../lib.mjs';
import { authorize, targetOfRunDir } from '../../orchestrator/policy.mjs';

export const run = define('performance.k6', async ({ runDir, baseUrl, config, target }) => {
  if (!baseUrl) return { tool: 'k6', status: 'SKIPPED', blocker: 'no baseUrl', tests: [], findings: [] };
  const d = authorize({ action: 'loadTest', url: baseUrl, config, target: target ?? targetOfRunDir(runDir) });
  if (!d.allow) return { tool: 'k6', status: 'SKIPPED', blocker: `policy: ${d.reason}`, tests: [], findings: [] };
  const v = await sh('k6', ['version']); if (v.missing) return blocked('k6', 'brew install k6');
  const dir = join(runDir, 'evidence', 'performance'); mkdirSync(dir, { recursive: true });
  const script = join(dir, 'k6-script.js'), sum = join(dir, 'k6-summary.json'), p95 = config.performance?.apiP95Ms ?? 800;
  writeFileSync(script, `import http from 'k6/http';export const options={vus:5,duration:'5s',thresholds:{http_req_duration:['p(95)<${p95}'],http_req_failed:['rate<0.05']}};export default()=>{http.get(${JSON.stringify(baseUrl)});};`);
  await sh('k6', ['run', '--quiet', `--summary-export=${sum}`, script]);
  const m = JSON.parse(readFileSync(sum, 'utf8')).metrics, got = m.http_req_duration['p(95)'], fail = m.http_req_failed.value ?? 0;
  const tests = [test('perf.k6.p95', 'load', got > p95 ? 'FAILED' : 'PASSED', `p95 ${got.toFixed(0)}ms (budget ${p95}ms)`), test('perf.k6.errors', 'load', fail > 0.05 ? 'FAILED' : 'PASSED', `error rate ${fail}`)];
  const findings = [];
  if (got > p95) findings.push(finding({ title: 'p95 latency over budget under load', category: 'load', classification: 'CONFIRMED_DEFECT', confidence: 0.8, route: '/', expected: `<= ${p95}ms`, actual: `${got.toFixed(0)}ms` }));
  if (fail > 0.05) findings.push(finding({ title: 'High error rate under load', category: 'load', classification: 'CONFIRMED_DEFECT', confidence: 0.8, route: '/', severity: 'S2', expected: '< 5%', actual: `${(fail * 100).toFixed(1)}%` }));
  return { tool: 'k6', toolVersion: v.stdout.split(' ')[1], tests, findings };
}, import.meta.url);
