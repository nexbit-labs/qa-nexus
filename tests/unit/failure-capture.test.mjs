// Failure evidence (config.evidence.trace / .video): a failing page keeps trace.zip (+ video) referenced from its findings,
// a passing page keeps nothing. Runs web.crawl through its CLI like the engine does (a recording browser's ffmpeg child
// can outlive browser.close() and would keep this test process alive).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { server } from '../fixtures/app/server.mjs';
import { captureMode } from '../../adapters/web/auth.mjs';
import { retainEvidence } from '../../orchestrator/evidence.mjs';

let chromium = null;
try { chromium = (await import('playwright')).chromium; await (await chromium.launch()).close(); } catch { chromium = null; }
const skip = chromium ? false : 'playwright/chromium not installed';
const crawl = fileURLToPath(new URL('../../adapters/web/crawl.mjs', import.meta.url));
let url, tgt;
before(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${server.address().port}`;
  tgt = mkdtempSync(join(tmpdir(), 'qn-capture-'));
});
after(() => { server.close(); rmSync(tgt, { recursive: true, force: true }); });

async function runCrawl(id, evidence) {
  const runDir = join(tgt, '.qa-nexus', 'runs', id); mkdirSync(runDir, { recursive: true });
  const cfg = join(runDir, 'cfg.json'); writeFileSync(cfg, JSON.stringify({ evidence, viewports: [1280], crawl: { maxPages: 10 } }));
  await promisify(execFile)(process.execPath, [crawl, '--run-dir', runDir, '--base-url', url, '--target', tgt, '--config', cfg], { timeout: 120000 });
  const r = JSON.parse(readFileSync(join(runDir, 'results', 'web.crawl.json'), 'utf8'));
  const dir = join(runDir, 'evidence', 'web', 'capture');
  return { runDir, r, files: existsSync(dir) ? readdirSync(dir) : [] };
}

test('captureMode: defaults trace on-failure, video off; unknown values fall back', () => {
  assert.equal(captureMode({}, 'trace'), 'on-failure');
  assert.equal(captureMode({}, 'video'), 'off');
  assert.equal(captureMode({ evidence: { trace: 'always', video: 'on-failure' } }, 'video'), 'on-failure');
  assert.equal(captureMode({ evidence: { trace: 'bogus' } }, 'trace'), 'on-failure');
});

test('failing page keeps trace + video referenced from its findings; passing pages keep nothing', { skip, timeout: 180000 }, async () => {
  const { runDir, r, files } = await runCrawl('r-video', { trace: 'on-failure', video: 'on-failure' });
  // "/" has a broken link and a console error
  for (const title of [/^Broken link \/missing/, /^Console error/]) {
    const f = r.findings.find((x) => title.test(x.title));
    assert.ok(f, `finding ${title}`);
    const trace = f.evidence.find((e) => e.endsWith('.trace.zip')), video = f.evidence.find((e) => e.endsWith('.webm'));
    assert.ok(trace && video, JSON.stringify(f.evidence));
    for (const e of [trace, video]) assert.ok(readFileSync(join(runDir, e)).length > 0, e);
    assert.equal(readFileSync(join(runDir, trace)).subarray(0, 2).toString(), 'PK'); // a zip
  }
  // /about: loads, links, console and overflow pass (its only findings are static axe ones) -> nothing kept
  const about = r.tests.filter((t) => t.page === '/about');
  assert.ok(about.length && about.every((t) => t.status !== 'FAILED' || t.category === 'accessibility'));
  assert.ok(r.findings.filter((f) => f.route === '/about').every((f) => f.category === 'accessibility' && !f.evidence.length));
  assert.deepEqual(files.filter((f) => /about/.test(f)), []);
  assert.deepEqual(files.filter((f) => f.startsWith('.tmp-')), []);
  assert.ok(files.every((f) => r.findings.some((x) => x.evidence.some((e) => e.endsWith(f)))), `orphan capture files: ${files}`);
  // retention prunes them with the rest of evidence/
  retainEvidence(tgt, { maxRuns: 0 }, { keep: [] });
  assert.ok(!existsSync(join(runDir, 'evidence')));
});

test('default config: trace only, no video', { skip, timeout: 180000 }, async () => {
  const { r, files } = await runCrawl('r-default', undefined);
  const f = r.findings.find((x) => /^Console error/.test(x.title));
  assert.ok(f.evidence.some((e) => e.endsWith('.trace.zip')));
  assert.deepEqual(files.filter((x) => !x.endsWith('.trace.zip')), []);
});
