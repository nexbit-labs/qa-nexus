// Visual regression: screenshot routes x viewports, diff against <target>/.qa-nexus/baselines/.
// First run creates the baseline and reports SKIPPED (nothing was compared). config.visual: {viewports, mask[], threshold, maxDiffRatio, update}
// A failed compare writes the evidence triplet (baseline/actual/diff PNG) + a .summary.json of changed regions with a deterministic pre-triage label;
// qa-11 judges intended vs regression from those (see prompt.mjs), and its AI-only verdicts are capped in providers/index.mjs.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';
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

// CRC32 table (zlib.crc32 needs Node >= 20.15; engines allows 20.0).
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export const crc32 = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

/** Encode 8-bit RGBA pixels (w*h*4) as a valid PNG (real CRCs, so any viewer opens it). */
export function encodePng(w, h, px) {
  const ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'ascii'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(w, 0); hdr.writeUInt32BE(h, 4); hdr[8] = 8; hdr[9] = 6;
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hdr), ch('IDAT', deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}

const delta = (I, i, J, j) => Math.max(Math.abs(I.px[i] - J.px[j]), Math.abs(I.px[i + 1] - J.px[j + 1]), Math.abs(I.px[i + 2] - J.px[j + 2]));
const at = (I, x, y) => (y * I.w + x) * I.bpp;
// Content mask of a region: pixels that differ from the background colour, sampled 1px outside the region's top-left corner.
function content(I, r, lim) {
  const m = new Uint8Array(r.w * r.h), o = at(I, Math.max(0, r.x - 1), Math.max(0, r.y - 1)); let n = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (delta(I, at(I, r.x + x, r.y + y), I, o) > lim) { m[y * r.w + x] = 1; n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { m, n, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const near = (a, b, t = 2) => Math.abs(a - b) <= t;

/**
 * Changed regions between two PNGs. Compares the overlapping area; a height/width change adds a "layout shift" region for the extra strip.
 * Dirty pixels are bucketed into cell x cell squares; 8-connected cells form one region (so a line of text is one region, not one per glyph).
 * label: "missing/added element" | "layout shift" | "color/style" | "dynamic content" (deterministic pre-triage, not a verdict).
 * @returns {{ratio: number, w: number, h: number, size: {baseline: number[], actual: number[]}, regions: {x: number, y: number, w: number, h: number, share: number, label: string, why: string}[], mask: Uint8Array, B: object}}
 */
export function diffRegions(aBuf, bBuf, threshold = 0.1, cell = 8) {
  const A = decodePng(aBuf), B = decodePng(bBuf), W = Math.min(A.w, B.w), H = Math.min(A.h, B.h), lim = threshold * 255;
  const mask = new Uint8Array(W * H), cw = Math.ceil(W / cell), comp = new Int32Array(cw * Math.ceil(H / cell)); let bad = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (delta(A, at(A, x, y), B, at(B, x, y)) > lim) { mask[y * W + x] = 1; bad++; comp[((y / cell) | 0) * cw + ((x / cell) | 0)] = -1; }
  const boxes = [];
  for (let c = 0; c < comp.length; c++) {
    if (comp[c] !== -1) continue;
    const id = boxes.push({ x0: Infinity, y0: Infinity, x1: -1, y1: -1 }), st = [c]; comp[c] = id;
    while (st.length) {
      const k = st.pop(), cx = k % cw, cy = (k / cw) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy, n = ny * cw + nx;
        if (nx >= 0 && nx < cw && ny >= 0 && n < comp.length && comp[n] === -1) { comp[n] = id; st.push(n); }
      }
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) {
    const b = boxes[comp[((y / cell) | 0) * cw + ((x / cell) | 0)] - 1]; b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y);
  }
  const page = Math.max(A.w, B.w) * Math.max(A.h, B.h), share = (w, h) => Math.round((w * h / page) * 1e4) / 1e4;
  const regions = boxes.map((b) => {
    const r = { x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, ca = content(A, r, lim), cb = content(B, r, lim);
    r.share = share(r.w, r.h);
    let both = 0; for (let i = 0; i < ca.m.length; i++) both += ca.m[i] & cb.m[i];
    const iou = ca.n + cb.n ? both / (ca.n + cb.n - both) : 1;
    if (!ca.n !== !cb.n) Object.assign(r, { label: 'missing/added element', why: ca.n ? 'element present in baseline, gone now' : 'element new in current', _gone: !cb.n, _c: ca.n ? ca : cb });
    else if (iou >= 0.9) Object.assign(r, { label: 'color/style', why: `same shape (IoU ${iou.toFixed(2)}), different pixels` });
    else if (near(ca.w, cb.w) && near(ca.h, cb.h) && r.share >= 0.01) Object.assign(r, { label: 'layout shift', why: 'same-size content at a different position' });
    // ponytail: "keeps changing" is inferred from one pair (small, same place, different shape); a 2nd capture on failure would ground it.
    else if (r.share < 0.03) Object.assign(r, { label: 'dynamic content', why: 'small region, content changed in place' });
    else Object.assign(r, { label: 'layout shift', why: 'large area changed' });
    return r;
  });
  // A far move shows as one "gone" + one "new" region of the same content size: relabel the pair as a layout shift.
  for (const g of regions.filter((r) => r._gone)) {
    const n = regions.find((r) => r._c && !r._gone && r.label === 'missing/added element' && near(r._c.w, g._c.w) && near(r._c.h, g._c.h));
    if (n) for (const [r, o] of [[g, n], [n, g]]) Object.assign(r, { label: 'layout shift', why: `element moved (${g.x},${g.y}) -> (${n.x},${n.y})` }), (r._pair = o);
  }
  for (const r of regions) delete r._gone, delete r._c, delete r._pair;
  if (A.w !== B.w || A.h !== B.h) {
    const r = A.h !== B.h ? { x: 0, y: H, w: Math.max(A.w, B.w), h: Math.abs(A.h - B.h) } : { x: W, y: 0, w: Math.abs(A.w - B.w), h: H };
    regions.push({ ...r, share: share(r.w, r.h), label: 'layout shift', why: `page size ${A.w}x${A.h} -> ${B.w}x${B.h}` });
  }
  return { ratio: A.w !== B.w || A.h !== B.h ? 1 : bad / (W * H), w: W, h: H, size: { baseline: [A.w, A.h], actual: [B.w, B.h] }, regions, mask, B };
}

/** Fraction of pixels whose max channel delta exceeds threshold (0..1). Size mismatch -> 1. */
export const diffRatio = (aBuf, bBuf, threshold = 0.1) => diffRegions(aBuf, bBuf, threshold).ratio;

/**
 * Write the evidence triplet for one failed compare: <name>.baseline.png (copy), .actual.png, .diff.png (changed pixels red over a faded current
 * image) and .summary.json (ratio + regions). Never touches baselines/. @returns {string[]} run-dir-relative paths
 */
export function writeVisualEvidence(runDir, name, base, shot, d) {
  const rel = (s) => `evidence/web.visual/${name}.${s}`, out = ['baseline.png', 'actual.png', 'diff.png', 'summary.json'].map(rel);
  mkdirSync(join(runDir, 'evidence', 'web.visual'), { recursive: true });
  const px = Buffer.alloc(d.w * d.h * 4);
  for (let i = 0; i < d.w * d.h; i++) {
    const s = at(d.B, i % d.w, (i / d.w) | 0), g = 190 + (((d.B.px[s] + d.B.px[s + 1] + d.B.px[s + 2]) / 12) | 0);
    px.set(d.mask[i] ? [255, 0, 0, 255] : [g, g, g, 255], i * 4);
  }
  const summary = { ratio: d.ratio, size: d.size, regions: d.regions, labels: [...new Set(d.regions.map((r) => r.label))], triplet: out.slice(0, 3) };
  [base, shot, encodePng(d.w, d.h, px), JSON.stringify(summary, null, 2)].forEach((b, i) => writeFileSync(join(runDir, out[i]), b));
  return out;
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
          const bf = join(baseDir, `${slug(route)}@${vw}.png`), name = `${slug(route)}-${vw}`; // no "@" in evidence names: the redactor reads x@375.png as an email
          if (!existsSync(bf)) { writeFileSync(bf, shot); res('SKIPPED', 'baseline created; nothing compared yet'); continue; }
          const base = readFileSync(bf);
          if (v.update) { // explicit opt-in only; the old baseline is kept in evidence so the replace is never silent
            mkdirSync(join(runDir, 'evidence', A), { recursive: true }); writeFileSync(join(runDir, 'evidence', A, `${name}.previous.png`), base);
            writeFileSync(bf, shot); res('SKIPPED', `baseline replaced (config.visual.update); previous copy in evidence/${A}/${name}.previous.png`); continue;
          }
          const d = diffRegions(base, shot, v.threshold), ratio = d.ratio;
          if (ratio <= v.maxDiffRatio) { res('PASSED', `diff ${(ratio * 100).toFixed(3)}%`); continue; }
          const ev = writeVisualEvidence(runDir, name, base, shot, d);
          const tri = d.regions.map((r) => `${r.label} ${(r.share * 100).toFixed(1)}% at ${r.x},${r.y} ${r.w}x${r.h}`).join('; ');
          res('FAILED', `diff ${(ratio * 100).toFixed(2)}% > ${(v.maxDiffRatio * 100).toFixed(2)}%`);
          findings.push(mkFinding({ title: `Visual change on ${route} at ${vw}px: ${[...new Set(d.regions.map((r) => r.label))].join(', ')}`, description: `Screenshot differs from baseline by ${(ratio * 100).toFixed(2)}% of pixels (threshold ${v.threshold}). Pre-triage (deterministic, not a verdict): ${tri}. qa-11 decides intended change vs regression.`, category: 'visual', route, expected: 'matches baseline', actual: `${(ratio * 100).toFixed(2)}% pixels differ`, evidence: ev, reportedBy: A, confidence: 0.8, remediation: 'If intentional, re-run with config.visual.update=true to accept the new baseline (the old one is kept in evidence).' }));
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
