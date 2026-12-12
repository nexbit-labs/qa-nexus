// Item 27: visual diff regions + deterministic pre-triage, evidence triplet, qa-11 AI verdict cap (mock provider, no paid calls).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodePng, decodePng, diffRegions, writeVisualEvidence, crc32, run as visual } from '../../adapters/web/visual.mjs';
import { runAgents } from '../../orchestrator/providers/index.mjs';
import { consolidate } from '../../orchestrator/defects.mjs';
import { loadPlaywright } from '../../adapters/web/auth.mjs';

// Synthetic 200x100 white canvas with filled rects [x, y, w, h, [r, g, b]].
const canvas = (rects, w = 200, h = 100) => {
  const px = Buffer.alloc(w * h * 4, 255);
  for (const [x, y, rw, rh, c] of rects) for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) px.set([...c, 255], (j * w + i) * 4);
  return encodePng(w, h, px);
};
const BLUE = [0, 100, 200], RED = [200, 30, 30], BLACK = [0, 0, 0];
const labels = (a, b) => diffRegions(canvas(a), canvas(b)).regions.map((r) => r.label).sort();

test('regions: identical images have none; one changed rect gives one box with its page share', () => {
  assert.deepEqual(diffRegions(canvas([[10, 10, 20, 10, BLUE]]), canvas([[10, 10, 20, 10, BLUE]])).regions, []);
  const d = diffRegions(canvas([[10, 10, 20, 10, BLUE]]), canvas([[10, 10, 20, 10, RED]]));
  assert.equal(d.regions.length, 1);
  assert.deepEqual([d.regions[0].x, d.regions[0].y, d.regions[0].w, d.regions[0].h, d.regions[0].share], [10, 10, 20, 10, 0.01]);
  assert.equal(d.ratio, 0.01);
});

test('pre-triage labels: color/style, missing/added, layout shift (moved), dynamic content, page-size change', () => {
  assert.deepEqual(labels([[10, 10, 40, 20, BLUE]], [[10, 10, 40, 20, RED]]), ['color/style']);
  assert.deepEqual(labels([[10, 10, 40, 20, BLUE], [100, 60, 30, 20, BLUE]], [[10, 10, 40, 20, BLUE]]), ['missing/added element']);
  assert.deepEqual(labels([], [[100, 60, 30, 20, BLUE]]), ['missing/added element']);
  assert.deepEqual(labels([[10, 10, 40, 20, BLUE]], [[140, 60, 40, 20, BLUE]]), ['layout shift', 'layout shift']); // moved far
  // "text" in the same place with a different shape (two glyph-like bars vs three)
  assert.deepEqual(labels([[150, 5, 2, 6, BLACK], [154, 5, 2, 6, BLACK]], [[150, 5, 2, 6, BLACK], [153, 5, 1, 6, BLACK], [155, 5, 2, 3, BLACK]]), ['dynamic content']);
  const grown = diffRegions(canvas([]), canvas([], 200, 120));
  assert.equal(grown.ratio, 1);
  assert.deepEqual(grown.regions.map((r) => [r.label, r.y, r.h]), [['layout shift', 100, 20]]);
});

test('evidence triplet: baseline + actual + valid diff PNG + summary, baselines untouched', () => {
  const runDir = mkdtempSync(join(tmpdir(), 'qan-vai-')), base = canvas([[10, 10, 40, 20, BLUE]]), shot = canvas([[10, 10, 40, 20, RED]]);
  const ev = writeVisualEvidence(runDir, 'home-375', base, shot, diffRegions(base, shot));
  assert.deepEqual(ev, ['baseline', 'actual', 'diff'].map((s) => `evidence/web.visual/home-375.${s}.png`).concat('evidence/web.visual/home-375.summary.json'));
  assert.deepEqual(readFileSync(join(runDir, ev[0])), base);
  assert.deepEqual(readFileSync(join(runDir, ev[1])), shot);
  const png = readFileSync(join(runDir, ev[2]));
  for (let o = 8; o < png.length;) { // every chunk CRC is real, so ordinary viewers (and the model) can open it
    const len = png.readUInt32BE(o);
    assert.equal(png.readUInt32BE(o + 8 + len), crc32(png.subarray(o + 4, o + 8 + len)));
    o += 12 + len;
  }
  const img = decodePng(png), red = (x, y) => [...img.px.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 3)];
  assert.deepEqual(red(20, 15), [255, 0, 0]);
  assert.notDeepEqual(red(100, 80), [255, 0, 0]);
  const s = JSON.parse(readFileSync(join(runDir, ev[3]), 'utf8'));
  assert.deepEqual(s.labels, ['color/style']);
  assert.equal(s.triplet.length, 3);
  assert.ok(!existsSync(join(runDir, 'baselines')));
});

test('qa-11 via provider path: prompt carries the triage, AI-only verdict capped to SUSPECTED_DEFECT <= 0.6', async () => {
  const runDir = mkdtempSync(join(tmpdir(), 'qan-vai-run-')), target = mkdtempSync(join(tmpdir(), 'qan-vai-t-'));
  const base = canvas([[10, 10, 40, 20, BLUE]]), shot = canvas([[140, 60, 40, 20, BLUE]]);
  const ev = writeVisualEvidence(runDir, 'index-375', base, shot, diffRegions(base, shot));
  writeFileSync(join(runDir, 'state.json'), JSON.stringify({ runId: 'r1', mode: 'AUDIT_ONLY', target,
    tasks: [{ id: 'agent.qa-11-visual-regression-tester', kind: 'agent', agent: 'qa-11-visual-regression-tester', status: 'PENDING', deps: [] }] }));
  let prompt = '';
  const mock = { id: 'mock-visual', available: async () => ({ ok: true, reason: '' }), runAgent: async (o) => {
    prompt = o.prompt;
    return { status: 'DONE', tokens: 10, output: JSON.stringify({ summary: 'button moved', tests: [], findings: [
      { title: 'Buy button moved off its column', category: 'visual', classification: 'CONFIRMED_DEFECT', severity: 'S2', confidence: 0.95, route: '/', evidence: ev, verification: 'VERIFIED' }] }) };
  } };
  const r = await runAgents(runDir, {}, { provider: mock, target, extensions: { agents: [], skills: [], adapters: [], providers: [], problems: [] } });
  assert.equal(r.provider, 'mock-visual');
  assert.match(prompt, /Visual diffs to judge/);
  assert.match(prompt, /index-375: diff .*evidence\/web\.visual\/index-375\.diff\.png.*layout shift .*element moved/);
  const [f] = consolidate(runDir);
  assert.deepEqual([f.classification, f.confidence, f.verification], ['SUSPECTED_DEFECT', 0.6, 'UNVERIFIED']);
});

test('qa-11 as a Claude Code subagent (writes its own results file): same cap at consolidation; qa-30 decision survives', () => {
  const runDir = mkdtempSync(join(tmpdir(), 'qan-vai-sub-'));
  mkdirSync(join(runDir, 'results'));
  writeFileSync(join(runDir, 'results', 'agent.qa-11-visual-regression-tester.json'), JSON.stringify({ adapter: 'agent.qa-11', status: 'FAILED', tests: [], findings: [
    { title: 'Banner colour regressed', category: 'visual', classification: 'CONFIRMED_DEFECT', severity: 'S3', confidence: 0.9, verification: 'VERIFIED', route: '/' }] }));
  const [f] = consolidate(runDir);
  assert.deepEqual([f.classification, f.confidence, f.verification], ['SUSPECTED_DEFECT', 0.6, 'UNVERIFIED']); // self-claimed VERIFIED ignored
  writeFileSync(join(runDir, 'findings.json'), JSON.stringify([{ ...f, classification: 'CONFIRMED_DEFECT', verification: 'VERIFIED', verifiedBy: 'qa-30' }]));
  const [g] = consolidate(runDir);
  assert.deepEqual([g.classification, g.verification], ['CONFIRMED_DEFECT', 'VERIFIED']);
});

test('fixture /visual?regress=1 end to end (defects 50-52): adapter labels move, colour, missing', async (t) => {
  if (!(await loadPlaywright())) return t.skip('playwright not installed');
  const { server } = await import('../fixtures/app/server.mjs');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`, runDir = mkdtempSync(join(tmpdir(), 'qan-vai-fx-')), target = mkdtempSync(join(tmpdir(), 'qan-vai-ft-'));
  try {
    const cfg = (route) => ({ routes: [route], visual: { viewports: [800] } });
    assert.equal((await visual({ runDir, baseUrl, target, config: cfg('/visual') })).status, 'SKIPPED');
    const bl = join(target, '.qa-nexus', 'baselines');
    copyFileSync(join(bl, 'visual@800.png'), join(bl, 'visual_regress_1@800.png')); // same page, clean baseline under the flagged route's name
    const r = await visual({ runDir, baseUrl, target, config: cfg('/visual?regress=1') });
    assert.equal(r.status, 'FAILED', JSON.stringify(r.tests));
    const s = JSON.parse(readFileSync(join(runDir, 'evidence/web.visual/visual_regress_1-800.summary.json'), 'utf8'));
    assert.deepEqual(s.regions.map((x) => x.label).sort(), ['color/style', 'layout shift', 'layout shift', 'missing/added element'], JSON.stringify(s.regions));
    assert.deepEqual(r.findings[0].evidence.slice(0, 4), ["baseline.png", "actual.png", "diff.png", "summary.json"].map((s) => `evidence/web.visual/visual_regress_1-800.${s}`)); // survives redaction
    assert.match(r.findings[0].evidence[4], /^evidence\/web\/capture\/.*\.trace\.zip$/); // item 33: the failed check's Playwright trace follows
    assert.deepEqual(readFileSync(join(bl, 'visual@800.png')), readFileSync(join(bl, 'visual_regress_1@800.png'))); // baseline not overwritten
  } finally { server.close(); }
});
