// Benchmark: runs the fixture app and the 3 example apps N times each (profiles quick + ui) and writes MEASURED results.
// Usage: node scripts/benchmark.mjs [--runs 3] [--apps fixture,node-express-spa,python-fastapi,static-spa] [--out docs/benchmarks] [--install]
// Methodology and metric definitions: docs/BENCHMARKS.md. Nothing here is estimated; a missing measurement is null.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir, platform, arch, cpus } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateApp } from '../examples/apps/validate.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1]?.startsWith('--') || a[i + 1] === undefined ? true : a[i + 1]); };
const RUNS = Number(opt('runs', 3)), OUT = join(ROOT, opt('out', 'docs/benchmarks'));

// Known defects: regex over finding titles (written from each app's README / KNOWN_DEFECTS.md list).
const KNOWN = {
  fixture: [
    ['Broken link /missing (404)', /Broken link \/missing \(404\)/], ['signup accepts invalid email', /\/api\/signup/], ['overflow at 375px', /Horizontal overflow at 375px/],
    ['inconsistent button spacing', /Inconsistent button spacing/], ['img alt / input label (axe)', /axe: (image-alt|label)/], ['misspellings', /recieve|acount/i],
    ['/api/users key mismatch', /\/api\/users: missing keys name/], ['/api/admin without auth', /\/api\/admin: accessible without authentication|\/api\/admin: unexpected status/], ['/api/slow over budget', /\/api\/slow: slow response/], ['console error', /Console error/],
  ],
  'node-express-spa': [
    ['/api/products key mismatch', /GET \/api\/products: missing keys name/], ['broken link /old-deals', /Broken link \/old-deals \(404\)/], ['typos', /recieve|shiping/i], ['overflow at 375px', /Horizontal overflow at 375px/],
    ['axe image-alt/label', /axe: (image-alt|label)/], ['console error', /Console error/], ['negative price accepted', /POST \/api\/products: unexpected status/], ['admin API no auth', /\/api\/admin\/users: accessible without authentication/], ['/api/reports slow', /\/api\/reports: slow response/],
  ],
  'python-fastapi': [
    ['/api/tasks key mismatch', /\/api\/tasks: missing keys title/], ['empty title accepted', /POST \/api\/tasks: unexpected status/], ['missing id returns 200', /\/api\/tasks\/999: unexpected status/], ['admin stats no role check', /\/api\/admin\/stats/],
    ['/api/report slow', /\/api\/report: slow response/], ['broken link /help', /Broken link \/help \(404\)/], ['overflow at 375px', /Horizontal overflow at 375px/], ['img without alt', /axe: image-alt/], ['typos (README "+" row)', /Mannage|taks/],
  ],
  'static-spa': [
    ['typos', /recieve|relase/i], ['overflow at 375px', /Horizontal overflow at 375px/], ['console error', /Console error/], ['img without alt', /axe: image-alt/], ['soft 404', /\/no-such-page: unexpected status/], ['input without label', /axe: label/], ['/config.json key mismatch', /\/config\.json: missing keys apiBase/],
  ],
};

function fixtureApp() { // copy so the repo is not written; validateApp wants a path relative to examples/apps
  const d = mkdtempSync(join(tmpdir(), 'qa-bench-fixture-'));
  cpSync(join(ROOT, 'tests/fixtures/app'), d, { recursive: true });
  writeFileSync(join(d, '.qa-nexus.example.json'), JSON.stringify({ mode: 'AUDIT_ONLY', baseUrl: 'http://localhost:4604', start: 'PORT=4604 node server.mjs', crawl: { maxPages: 20, sameOriginOnly: true }, viewports: [375, 1280] }));
  return { dir: d, name: relative(join(ROOT, 'examples/apps'), d) };
}

const tokensUsed = (target, since) => { // sum state.budget.usedTokens of runs created during this benchmark
  const rd = join(target, '.qa-nexus', 'runs'); if (!existsSync(rd)) return null;
  return readdirSync(rd).map((r) => { try { return JSON.parse(readFileSync(join(rd, r, 'state.json'), 'utf8')); } catch { return null; } }).filter((s) => s && Date.parse(s.createdAt) >= since).reduce((n, s) => n + (s.budget?.usedTokens ?? 0), 0);
};

const sum = (xs) => xs.reduce((n, x) => n + x, 0);
async function bench(key) {
  const fx = key === 'fixture' ? fixtureApp() : null, name = fx ? fx.name : key, target = fx ? fx.dir : join(ROOT, 'examples/apps', key);
  const known = KNOWN[key], runs = [];
  for (let i = 0; i < RUNS; i++) {
    const since = Date.now(), t0 = since, r = await validateApp(name);
    const titles = [...new Set(r.runs.flatMap((x) => x.titles).map((t) => t.replace(/\(\d+ms\)/, '(Nms)')))]; // timings vary run to run
    const hit = known.map(([d, re]) => ({ defect: d, found: titles.some((t) => re.test(t)) }));
    runs.push({ wallMs: Date.now() - t0, profileMs: Object.fromEntries(r.runs.map((x) => [x.profile, x.ms])), titles, hit,
      unmatched: titles.filter((t) => !known.some(([, re]) => re.test(t))), coverage: Object.fromEntries(r.runs.map((x) => [x.profile, x.coverage?.pct ?? null])),
      gate: Object.fromEntries(r.runs.map((x) => [x.profile, x.gate])), blocked: [...new Set(r.runs.flatMap((x) => x.blocked).filter((b) => !b.startsWith('agent.')))], tokens: tokensUsed(target, since), itemsDiscovered: r.items.length });
  }
  const all = runs.map((r) => new Set(r.titles)), union = new Set(all.flatMap((s) => [...s])), inter = [...union].filter((t) => all.every((s) => s.has(t)));
  const detected = known.map(([d], j) => ({ defect: d, runsFound: runs.filter((r) => r.hit[j].found).length }));
  if (fx) rmSync(fx.dir, { recursive: true, force: true });
  return { app: key, runs: RUNS, knownDefects: known.length,
    detectionRate: { perRun: runs.map((r) => `${r.hit.filter((h) => h.found).length}/${known.length}`), everyRun: detected.filter((d) => d.runsFound === RUNS).length, missed: detected.filter((d) => d.runsFound < RUNS) },
    reproducibility: { unionFindings: union.size, inEveryRun: inter.length, pct: union.size ? Math.round((inter.length / union.size) * 100) : null, unstable: [...union].filter((t) => !inter.includes(t)) },
    unmatchedFindings: [...new Set(runs.flatMap((r) => r.unmatched))], // candidates for false positives: triage by qa-30 or by hand, see docs/BENCHMARKS.md
    coverageItemsPct: runs.map((r) => r.coverage), itemsDiscovered: runs[0].itemsDiscovered, gate: runs[0].gate, blocked: runs[0].blocked,
    runTimeMs: { perRun: runs.map((r) => r.wallMs), mean: Math.round(sum(runs.map((r) => r.wallMs)) / RUNS), profiles: runs.map((r) => r.profileMs) }, aiTokens: runs.map((r) => r.tokens) };
}

function installTime() { // npm pack + install of the tarball into a throwaway prefix
  const d = mkdtempSync(join(tmpdir(), 'qa-bench-install-')), t0 = Date.now();
  const p = spawnSync('npm', ['pack', '--silent', '--pack-destination', d], { cwd: ROOT, encoding: 'utf8' }), packMs = Date.now() - t0;
  if (p.status !== 0) return { error: 'npm pack failed', packMs };
  const tgz = join(d, p.stdout.trim().split('\n').pop()), t1 = Date.now();
  const i = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--prefix', join(d, 'prefix'), tgz], { encoding: 'utf8' });
  const r = { packMs, installMs: Date.now() - t1, installOk: i.status === 0, tarballBytes: readFileSync(tgz).length };
  rmSync(d, { recursive: true, force: true }); return r;
}

const wanted = String(opt('apps', Object.keys(KNOWN).join(','))).split(',');
const result = { generatedAt: new Date().toISOString(), host: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, node: process.version }, runsPerApp: RUNS, profiles: ['quick', 'ui'],
  install: opt('install', false) ? installTime() : null, apps: [] };
for (const k of wanted) { process.stderr.write(`benchmark ${k} x${RUNS}\n`); result.apps.push(await bench(k)); }

const md = ['# Benchmark results (measured)', '', `Generated ${result.generatedAt} on ${result.host.platform}/${result.host.arch}, ${result.host.cpu}, node ${result.host.node}. ${RUNS} runs per app, profiles quick + ui. Method: [BENCHMARKS.md](../BENCHMARKS.md).`, '',
  '| App | Known defects | Detected every run | Per run | Reproducible findings | Unmatched findings (FP candidates) | Coverage % (quick / ui) | Mean wall time | AI tokens |', '|---|---|---|---|---|---|---|---|---|',
  ...result.apps.map((x) => `| ${x.app} | ${x.knownDefects} | ${x.detectionRate.everyRun}/${x.knownDefects} | ${x.detectionRate.perRun.join(', ')} | ${x.reproducibility.inEveryRun}/${x.reproducibility.unionFindings} (${x.reproducibility.pct}%) | ${x.unmatchedFindings.length} | ${x.coverageItemsPct[0].quick} / ${x.coverageItemsPct[0].ui} | ${(x.runTimeMs.mean / 1000).toFixed(1)} s | ${x.aiTokens.join(', ')} |`), ''];
for (const x of result.apps) {
  md.push(`## ${x.app}`, '');
  if (x.detectionRate.missed.length) md.push(`Not found in every run: ${x.detectionRate.missed.map((m) => `${m.defect} (${m.runsFound}/${x.runs})`).join('; ')}`, '');
  if (x.reproducibility.unstable.length) md.push(`Unstable findings: ${x.reproducibility.unstable.join('; ')}`, '');
  md.push('Unmatched findings (not on the known-defect list; triage in BENCHMARKS.md):', ...(x.unmatchedFindings.length ? x.unmatchedFindings.map((t) => `- ${t}`) : ['- none']), '', `Gate: ${JSON.stringify(x.gate)}. Blockers: ${x.blocked.join('; ') || 'none'}.`, '');
}
if (result.install) md.push('## Install time', '', '```json', JSON.stringify(result.install), '```', '');
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'benchmark.json'), JSON.stringify(result, null, 2));
writeFileSync(join(OUT, 'benchmark.md'), md.join('\n'));
console.log(`wrote ${join(OUT, 'benchmark.json')} and benchmark.md`);
