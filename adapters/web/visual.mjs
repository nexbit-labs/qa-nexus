// Visual regression: screenshot routes x viewports, diff against <target>/.qa-nexus/baselines/.
// First run creates the baseline and reports SKIPPED (nothing was compared). config.visual: {viewports, mask[], threshold, maxDiffRatio, update}
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { loadPlaywright, PW_BLOCKER, routesOf, slug, targetOf, mkFinding, finish, cli, authFile, guardedContext } from './auth.mjs';

// Minimal PNG decoder: 8-bit, non-interlaced, color type 2 (RGB) or 6 (RGBA) -- what Playwright emits.
export function decodePng(buf) {
  let o = 8, w, h, ct; const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12] !== 0 || ![2, 6].includes(ct)) throw new Error('unsupported PNG'); }
    else if (type === 'IDAT') idat.push(d);
    o += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat)), px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0, b = y ? px[dst - stride + x] : 0, c = x >= bpp && y ? px[dst - stride + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      px[dst + x] = (raw[src + x] + pred) & 255;
    }
  }
  return { w, h, bpp, px };
}

/** Fraction of pixels whose max channel delta exceeds threshold (0..1). Size mismatch -> 1. */
export function diffRatio(aBuf, bBuf, threshold = 0.1) {
  const A = decodePng(aBuf), B = decodePng(bBuf);
  if (A.w !== B.w || A.h !== B.h) return 1;
  let bad = 0; const lim = threshold * 255;
  for (let i = 0; i < A.w * A.h; i++) {
    let m = 0; for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(A.px[i * A.bpp + c] - B.px[i * B.bpp + c]));
    if (m > lim) bad++;
  }
  return bad / (A.w * A.h);
}

export async function run({ runDir, baseUrl, target, config = {} }) {
  const t0 = Date.now(); const tests = []; const findings = []; const A = 'web.visual';
  const pw = await loadPlaywright();
  if (!pw) return finish(runDir, A, t0, tests, findings, { blocker: PW_BLOCKER });
  if (!baseUrl) return finish(runDir, A, t0, tests, findings, { blocker: 'no baseUrl: pass --base-url' });
  const v = { viewports: [375, 1280], mask: [], threshold: 0.1, maxDiffRatio: 0.001, ...config.visual };
  const routes = routesOf(runDir, config); const baseDir = join(targetOf(runDir, target), '.qa-nexus', 'baselines');
  if (!routes.length) return finish(runDir, A, t0, [{ id: A, itemId: null, category: 'visual', status: 'SKIPPED', durationMs: 0, message: 'no routes in inventory/config' }], findings);
  mkdirSync(baseDir, { recursive: true });
  const browser = await pw.chromium.launch();
  try {
    for (const vw of v.viewports) {
      const ctx = await guardedContext(browser, { viewport: { width: vw, height: 800 }, baseURL: baseUrl, reducedMotion: 'reduce',
        ...(v.role && existsSync(authFile(runDir, v.role)) ? { storageState: authFile(runDir, v.role) } : {}) }, { config, runDir, target });
      for (const route of routes) {
        const id = `web.visual.${slug(route)}.${vw}`; const s0 = Date.now(); const page = await ctx.newPage(), f0 = findings.length;
        const res = (status, message) => tests.push({ id, itemId: null, category: 'visual', status, durationMs: Date.now() - s0, message });
        try {
          const r = await page.goto(route, { timeout: config.timeouts?.pageMs ?? 30000, waitUntil: 'networkidle' });
          if (r && r.status() >= 400) { res('BLOCKED', `HTTP ${r.status()}, not comparable`); continue; }
          const shot = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', mask: v.mask.map((s) => page.locator(s)) });
          const bf = join(baseDir, `${slug(route)}@${vw}.png`);
          if (!existsSync(bf) || v.update) { writeFileSync(bf, shot); res('SKIPPED', 'baseline created; nothing compared yet'); continue; }
          const ratio = diffRatio(readFileSync(bf), shot, v.threshold);
          if (ratio <= v.maxDiffRatio) { res('PASSED', `diff ${(ratio * 100).toFixed(3)}%`); continue; }
          const ev = `evidence/${A}/${slug(route)}@${vw}.actual.png`; mkdirSync(join(runDir, 'evidence', A), { recursive: true }); writeFileSync(join(runDir, ev), shot);
          res('FAILED', `diff ${(ratio * 100).toFixed(2)}% > ${(v.maxDiffRatio * 100).toFixed(2)}%`);
          findings.push(mkFinding({ title: `Visual change on ${route} at ${vw}px`, description: `Screenshot differs from baseline by ${(ratio * 100).toFixed(2)}% of pixels (threshold ${v.threshold}).`, category: 'visual', route, expected: 'matches baseline', actual: `${(ratio * 100).toFixed(2)}% pixels differ`, evidence: [ev], reportedBy: A, confidence: 0.8, remediation: 'If intentional, re-run with config.visual.update=true to accept the new baseline.' }));
        } catch (e) { res('FAILED', String(e.message).split('\n')[0]); } finally {
          const t = tests.at(-1), ev = await ctx.qnCapture(page, `visual${route}@${vw}`, t?.status === 'FAILED');
          if (ev.length) for (const x of [t, ...findings.slice(f0)]) x.evidence = [...(x.evidence ?? []), ...ev];
        }
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
  return finish(runDir, A, t0, tests, findings);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(run);
