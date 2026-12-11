// Stream D: report writer. Reads a run dir, writes reports/. Stdlib only.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { readResults } from '../defects.mjs';
import { computeCoverage } from '../coverage.mjs';
import { deltaSection } from '../history/post.mjs';

// redaction: use stream A's helper when present, else a small local fallback
let redact = (s) => String(s)
  .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{8,}/g, 'Bearer [REDACTED]')
  .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED_JWT]')
  .replace(/\b(sk|pk|ghp|gho|xox[bap]|AKIA)[-_A-Za-z0-9]{12,}/g, '[REDACTED_KEY]')
  .replace(/((?:password|passwd|secret|token|api[_-]?key|cookie|authorization)["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, '$1[REDACTED]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[REDACTED_EMAIL]');
try {
  const m = await import('../redact.mjs');
  if (typeof m.redact === 'function') { const r = m.redact; redact = (s) => { const o = r(String(s)); return typeof o === 'string' ? o : JSON.stringify(o); }; }
} catch { /* fallback */ }

const readJson = (p, d = null) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const write = (p, s) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, s); };

export const AREAS = {
  functional: ['functional', 'business-logic', 'regression', 'build', 'integration', 'code-quality'],
  'ui-ux': ['ui', 'ux', 'responsive', 'visual', 'design-consistency', 'cross-browser', 'friction'],
  accessibility: ['accessibility'],
  content: ['content'],
  api: ['api', 'database'],
  security: ['security', 'auth'],
  performance: ['performance', 'load', 'network', 'reliability'],
  mobile: ['android', 'ios', 'device'],
};
const areaOf = (cat) => Object.keys(AREAS).find((a) => AREAS[a].includes(cat)) || 'functional';
const EXEC = ['PASSED', 'FAILED'];
const SEP = ['BLOCKED', 'SKIPPED', 'NOT_TESTED'];
const ALL_ST = [...EXEC, ...SEP, 'NOT_APPLICABLE'];
const isOpen = (f) => (f.status || 'OPEN') === 'OPEN' && !['FALSE_POSITIVE', 'DUPLICATE'].includes(f.classification);
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);
const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const table = (h, rows) => rows.length ? `| ${h.join(' | ')} |\n|${h.map(() => '---').join('|')}|\n${rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}\n` : '_none_\n';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xml = (s) => esc(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export function load(runDir) {
  const rd = (n, d) => readJson(join(runDir, n), d);
  const resDir = join(runDir, 'results');
  const results = existsSync(resDir) ? readResults(runDir) : [];
  let findings = rd('findings.json');
  if (!Array.isArray(findings)) findings = results.flatMap((r) => r.findings || []);
  findings = findings.map((f, i) => ({ ...f, id: f.id || `DEF-${String(i + 1).padStart(4, '0')}` }));
  return { state: rd('state.json', {}), inventory: rd('inventory.json', { items: [] }), results, findings, gate: rd('gate.json'), cov: computeCoverage(runDir) }; // coverage.json is the single source of item-coverage numbers
}

export function analyze(d) {
  const tests = d.results.flatMap((r) => (r.tests || []).map((t) => ({ ...t, adapter: r.adapter, area: areaOf(t.category) })));
  const items = d.inventory.items || [];
  const dims = {};
  for (const a of Object.keys(AREAS)) dims[a] = Object.fromEntries(ALL_ST.map((s) => [s, 0]));
  for (const t of tests) dims[t.area][t.status] = (dims[t.area][t.status] || 0) + 1;
  const coverage = Object.entries(dims).map(([area, c]) => {
    const total = ALL_ST.reduce((n, s) => n + (c[s] || 0), 0) - (c.NOT_APPLICABLE || 0);
    const executed = EXEC.reduce((n, s) => n + c[s], 0);
    return { area, discovered: total, executed, ...c, coverage: pct(executed, total), ran: total > 0 };
  });
  const c = d.cov;
  const itemCov = c?.items
    ? { discovered: c.items.total, executed: c.items.tested, coverage: c.items.pct, interacted: c.interaction?.interacted ?? 0, interaction: c.interaction?.pct ?? 0, byType: c.byType ?? {}, gaps: c.gaps ?? [] }
    : { discovered: items.length, executed: 0, coverage: 0, interacted: 0, interaction: 0, byType: {}, gaps: [] };
  const open = d.findings.filter(isOpen);
  const sev = {}; for (const f of open) sev[f.severity || 'S4'] = (sev[f.severity || 'S4'] || 0) + 1;
  const blocked = [
    ...d.results.filter((r) => r.status === 'BLOCKED').map((r) => ({ what: r.adapter, why: r.blocker || 'blocked' })),
    ...(Array.isArray(d.state.tasks) ? d.state.tasks : []).filter((t) => t.status === 'BLOCKED').map((t) => ({ what: t.id, why: t.blocker || 'blocked' })),
    ...(d.inventory.unreachable || []).map((u) => ({ what: u.what, why: u.reason })),
  ];
  const executed = tests.filter((t) => EXEC.includes(t.status)).length;
  const crit = open.filter((f) => ['S0', 'S1'].includes(f.severity) && f.classification !== 'SUSPECTED_DEFECT');
  const reasons = [];
  let status;
  if (d.gate?.status) { status = d.gate.status; reasons.push(...(d.gate.reasons || [])); }
  else if (!executed) { status = 'INSUFFICIENT EVIDENCE'; reasons.push('no tests executed'); }
  else if (crit.length) { status = 'NOT READY'; reasons.push(`${crit.length} open S0/S1 defect(s)`); }
  else if (open.some((f) => f.severity === 'S2')) { status = 'CONDITIONALLY READY'; reasons.push('open S2 defect(s)'); }
  else { status = 'READY'; reasons.push('no open S0/S1/S2 defects'); }
  return { tests, items, coverage, itemCov, open, sev, blocked, gate: { status, reasons }, executed };
}

const itemCovMd = (c) => `Discovery coverage = ${c.executed} items with any executed test / ${c.discovered} discovered = ${c.coverage}%  \nInteraction coverage = ${c.interacted} items actually exercised (focus, hover, click, fill, spell) / ${c.discovered} discovered = ${c.interaction}%  \n_Source: coverage.json._\n\n${table(['Type', 'Discovered', 'Interacted', 'Interaction %', 'Passed', 'Failed', 'Not tested'], Object.entries(c.byType).map(([t, b]) => [t, b.discovered, b.interacted, b.interactionPct + '%', b.passed, b.failed, b.not_tested]))}\n${c.gaps.length ? `Gaps (not interacted):\n\n${table(['Item', 'Type', 'Name', 'Reason'], c.gaps.slice(0, 50).map((g) => [g.id, g.type, g.name, g.reason]))}` : ''}\n`;
const FORMULA = 'coverage = executed (PASSED+FAILED) / discovered (all tests in the dimension except NOT_APPLICABLE); BLOCKED, SKIPPED and NOT_TESTED are shown separately and never count as executed.';
const covTable = (a) => table(['Dimension', 'Discovered', 'Executed', 'Coverage %', 'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_TESTED'],
  a.coverage.map((c) => [c.area, c.discovered, c.executed, c.ran ? c.coverage : 'NOT RUN', c.PASSED, c.FAILED, c.BLOCKED, c.SKIPPED, c.NOT_TESTED]));
const defTable = (fs) => table(['ID', 'Sev', 'Pri', 'Class', 'Title', 'Route', 'Status'], fs.map((f) => [f.id, f.severity, f.priority, f.classification, f.title, f.route, f.status || 'OPEN']));

function areaReport(area, d, a) {
  const tests = a.tests.filter((t) => t.area === area);
  const fs = d.findings.filter((f) => areaOf(f.category) === area);
  let s = `# ${area} report\n\n`;
  if (!tests.length && !fs.length) return s + '**NOT RUN** — no test results or findings for this area. This is not a pass.\n';
  const c = a.coverage.find((x) => x.area === area);
  s += `Coverage: ${c.executed} executed / ${c.discovered} discovered = ${c.coverage}%  \n_${FORMULA}_\n\n`;
  s += `## Tests\n${table(['Test', 'Item', 'Status', 'Message'], tests.map((t) => [t.id, t.itemId, t.status, t.message]))}\n## Findings\n${defTable(fs)}`;
  return s;
}

const csvCell = (v) => { let s = Array.isArray(v) ? v.join(';') : String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function junit(a) {
  const by = {}; for (const t of a.tests) (by[t.adapter] ||= []).push(t);
  const body = Object.entries(by).map(([ad, ts]) => {
    const f = ts.filter((t) => t.status === 'FAILED').length, sk = ts.filter((t) => SEP.includes(t.status) || t.status === 'NOT_APPLICABLE').length;
    return `  <testsuite name="${xml(ad)}" tests="${ts.length}" failures="${f}" errors="0" skipped="${sk}">\n${ts.map((t) => {
      const inner = t.status === 'FAILED' ? `<failure message="${xml(t.message)}"/>` : (SEP.includes(t.status) || t.status === 'NOT_APPLICABLE') ? `<skipped message="${xml(t.status + (t.message ? ': ' + t.message : ''))}"/>` : '';
      return `    <testcase classname="${xml(t.category || ad)}" name="${xml(t.id)}" time="${((t.durationMs || 0) / 1000).toFixed(3)}">${inner}</testcase>`;
    }).join('\n')}\n  </testsuite>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites tests="${a.tests.length}" failures="${a.tests.filter((t) => t.status === 'FAILED').length}">\n${body}\n</testsuites>\n`;
}

const ALLURE = { PASSED: 'passed', FAILED: 'failed', BLOCKED: 'broken' };
function allure(dir, a, d) {
  const out = [];
  for (const t of a.tests) {
    const uuid = randomUUID(), start = Date.parse(d.state.createdAt) || Date.now();
    const p = join(dir, `${uuid}-result.json`);
    write(p, redact(JSON.stringify({
      uuid, historyId: createHash('md5').update(t.id).digest('hex'), name: t.id, fullName: `${t.adapter}.${t.id}`,
      status: ALLURE[t.status] || 'skipped', statusDetails: { message: t.message || t.status }, stage: 'finished',
      start, stop: start + (t.durationMs || 0),
      labels: [{ name: 'suite', value: t.adapter }, { name: 'feature', value: t.area }, { name: 'tag', value: t.category || '' }],
    })));
    out.push(p);
  }
  return out;
}

const THUMB_MAX = 200 * 1024, THUMB_CAP = 40;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
function thumb(runDir, rel) {
  const p = resolve(runDir, rel);
  if (!p.startsWith(resolve(runDir) + sep) || !MIME[extname(p).toLowerCase()]) return null;
  try { if (statSync(p).size > THUMB_MAX) return null; return `data:${MIME[extname(p).toLowerCase()]};base64,${readFileSync(p).toString('base64')}`; } catch { return null; }
}

function html(d, a, runDir) {
  const imgs = []; let n = 0;
  const cards = a.open.map((f) => {
    const th = (f.evidence || []).map((e) => (n < THUMB_CAP ? thumb(runDir, e) : null)).filter(Boolean).map((u) => { n++; imgs.push(u); return `<img src="\u0000IMG${imgs.length - 1}\u0000" alt="evidence" style="max-width:160px;margin:2px;border:1px solid #ccc">`; }).join('')
      + (f.evidence || []).filter((e) => /\.(trace\.zip|webm)$/.test(e) && resolve(runDir, e).startsWith(resolve(runDir) + sep)).map((e) => `<br><a href="../${esc(e)}" title="${/zip$/.test(e) ? 'npx playwright show-trace <file>' : 'video'}">${e.endsWith('.webm') ? 'video' : 'trace'}</a>`).join('');
    return `<tr><td>${esc(f.id)}</td><td>${esc(f.severity)}</td><td>${esc(f.classification)}</td><td>${esc(f.title)}<br><small>${esc(f.route || '')}</small></td><td>${th}</td></tr>`;
  }).join('');
  const cov = a.coverage.map((c) => `<tr><td>${c.area}</td><td>${c.discovered}</td><td>${c.executed}</td><td>${c.ran ? c.coverage + '%' : 'NOT RUN'}</td><td>${c.BLOCKED}/${c.SKIPPED}/${c.NOT_TESTED}</td></tr>`).join('');
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>QA Nexus report</title><style>body{font:14px system-ui;margin:2em;max-width:1000px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left}</style></head><body>
<h1>QA Nexus report</h1><p>Run <code>${esc(d.state.runId || '')}</code> · target ${esc(d.state.target || '')}</p>
<h2>Gate: ${esc(a.gate.status)}</h2><ul>${a.gate.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
<h2>Coverage</h2><p><small>${esc(FORMULA)}</small></p><table><tr><th>Dimension</th><th>Discovered</th><th>Executed</th><th>Coverage</th><th>Blocked/Skipped/Not tested</th></tr>${cov}</table>
<h2>Open defects (${a.open.length})</h2><table><tr><th>ID</th><th>Sev</th><th>Class</th><th>Title</th><th>Evidence</th></tr>${cards}</table>
<h2>Blocked / untested</h2><ul>${a.blocked.map((b) => `<li>${esc(b.what)}: ${esc(b.why)}</li>`).join('') || '<li>none</li>'}</ul></body></html>`;
  return { page: redact(page), imgs };
}

function chromePdf(htmlPath, pdfPath) {
  const cands = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'google-chrome', 'chromium', 'chromium-browser'].filter(Boolean);
  for (const c of cands) {
    try {
      const r = spawnSync(c, ['--headless=new', '--disable-gpu', '--no-sandbox', `--print-to-pdf=${pdfPath}`, '--no-pdf-header-footer', pathToFileURL(htmlPath).href], { timeout: 30000, stdio: 'ignore' });
      if (r.status === 0 && existsSync(pdfPath)) return null;
    } catch { /* next */ }
  }
  return 'PDF skipped: no working local headless Chrome (set CHROME_BIN to enable)';
}

export async function writeReports(runDir) {
  runDir = resolve(runDir);
  const d = load(runDir), a = analyze(d), R = join(runDir, 'reports'), paths = [];
  const put = (name, s) => { const p = join(R, name); write(p, redact(s)); paths.push(p); };
  const head = `Run: ${d.state.runId || '?'} · Target: ${d.state.target || '?'} · Mode: ${d.state.mode || '?'}\n\n`;
  const gateMd = `**Gate: ${a.gate.status}**\n\n${a.gate.reasons.map((r) => `- ${r}`).join('\n')}\n`;
  const blockedMd = `## Blocked / untested\n${table(['What', 'Why'], a.blocked.map((b) => [b.what, b.why]))}`;

  put('executive-summary.md', `# Executive summary\n\n${head}${gateMd}\n- Tests executed: ${a.executed} of ${a.tests.length}\n- Open defects: ${a.open.length} (${Object.entries(a.sev).map(([k, v]) => `${k}:${v}`).join(', ') || 'none'})\n- Dimensions not run: ${a.coverage.filter((c) => !c.ran).map((c) => c.area).join(', ') || 'none'}\n\n## Top defects\n${defTable(a.open.slice().sort((x, y) => String(x.severity).localeCompare(String(y.severity))).slice(0, 5))}`);
  put('full-report.md', `# QA full report\n\n${head}${gateMd}\n## Coverage\n_${FORMULA}_\n\n${covTable(a)}\n${itemCovMd(a.itemCov)}\n## Open defects\n${defTable(a.open)}\n${blockedMd}\n## Areas\n${Object.keys(AREAS).map((x) => `- ${x}: ${a.coverage.find((c) => c.area === x).ran ? 'see ' + x + '.md' : 'NOT RUN'}`).join('\n')}\n${(() => { const h = deltaSection(runDir); return h ? `\n## History\n${h}\n` : ''; })()}`);
  for (const area of Object.keys(AREAS)) put(`${area}.md`, areaReport(area, d, a));

  const cols = ['id', 'title', 'severity', 'priority', 'classification', 'category', 'status', 'verification', 'confidence', 'route', 'platform', 'evidence', 'remediation'];
  put('defect-register.csv', [cols.join(','), ...d.findings.map((f) => cols.map((c) => csvCell(f[c])).join(','))].join('\n') + '\n');
  put('defect-register.md', `# Defect register\n\n${table(['ID', 'Sev', 'Pri', 'Class', 'Category', 'Title', 'Route', 'Status', 'Verification', 'Remediation'], d.findings.map((f) => [f.id, f.severity, f.priority, f.classification, f.category, f.title, f.route, f.status || 'OPEN', f.verification, f.remediation]))}`);
  put('traceability.md', `# Traceability (inventory item → tests → findings)\n\n${table(['Item', 'Name', 'Tests', 'Findings'], a.items.map((i) => [i.id, i.name,
    a.tests.filter((t) => t.itemId === i.id).map((t) => `${t.id}:${t.status}`).join('; ') || 'NOT_TESTED',
    d.findings.filter((f) => f.itemId === i.id || f.feature === i.id || (f.route && f.route === i.name)).map((f) => f.id).join(', ')]))}`);
  put('coverage-matrix.md', `# Coverage matrix\n\n_${FORMULA}_\n\n${covTable(a)}\n## Item coverage\n${itemCovMd(a.itemCov)}\n## By platform\n${table(['Platform', 'Findings (open)'], [...new Set(d.findings.map((f) => f.platform || 'unspecified'))].map((p) => [p, a.open.filter((f) => (f.platform || 'unspecified') === p).length]))}`);
  put('production-readiness.md', `# Production readiness\n\n${gateMd}\n## Criteria\n${table(['Criterion', 'Result'], [
    ['No open confirmed S0/S1', a.open.some((f) => ['S0', 'S1'].includes(f.severity) && f.classification !== 'SUSPECTED_DEFECT') ? 'FAIL' : 'PASS'],
    ['No open S2', a.open.some((f) => f.severity === 'S2') ? 'FAIL' : 'PASS'],
    ['All dimensions run', a.coverage.every((c) => c.ran) ? 'PASS' : `NOT RUN: ${a.coverage.filter((c) => !c.ran).map((c) => c.area).join(', ')}`],
    ['No blocked areas', a.blocked.length ? `${a.blocked.length} blocked` : 'PASS']])}\n${blockedMd}`);

  const report = { runId: d.state.runId, target: d.state.target, gate: a.gate, formula: FORMULA, coverage: a.coverage, itemCoverage: a.itemCov, severity: a.sev, openDefects: a.open.length, blocked: a.blocked, tests: a.tests.length, findings: d.findings };
  put('junit.xml', junit(a));
  const { page, imgs } = html(d, a, runDir);
  const htmlPath = join(R, 'report.html');
  write(htmlPath, page.replace(/\u0000IMG(\d+)\u0000/g, (_, i) => imgs[i])); paths.push(htmlPath);
  const note = chromePdf(htmlPath, join(R, 'report.pdf'));
  if (note) report.pdf = note; else { report.pdf = 'report.pdf'; paths.push(join(R, 'report.pdf')); }
  put('report.json', JSON.stringify(report, null, 2));
  paths.push(...allure(join(R, 'allure-results'), a, d));
  return paths;
}
