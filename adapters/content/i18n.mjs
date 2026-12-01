import { define, finding, test, join, readFileSync, existsSync } from '../lib.mjs';
import { readdirSync, statSync } from 'node:fs';
import { basename, extname, relative, resolve } from 'node:path';
import { loadPlaywright, PW_BLOCKER, routesOf, slug } from '../web/auth.mjs';

const LOCALE_DIRS = ['locales', 'src/locales', 'public/locales', 'i18n', 'src/i18n', 'messages', 'src/messages', 'lang', 'translations'];
const SRC_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.html', '.mjs', '.py', '.rb', '.php']);
const SKIP = new Set(['node_modules', '.git', '.qa-nexus', 'dist', 'build', '.next', 'coverage']);

const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o || {})) typeof v === 'object' && v ? flat(v, p + k + '.', out) : (out[p + k] = String(v)); return out; };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
function walk(dir, out = [], depth = 0) {
  if (depth > 8) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    e.isDirectory() ? walk(p, out, depth + 1) : out.push(p);
  }
  return out;
}

// locale -> {key: value}. Supports <dir>/<lang>.json and <dir>/<lang>/<ns>.json (keys prefixed with ns).
export function loadLocales(target, dirs) {
  const locales = {}, used = [];
  for (const d of dirs) {
    const root = resolve(target, d); if (!existsSync(root) || !statSync(root).isDirectory()) continue;
    for (const e of readdirSync(root, { withFileTypes: true })) {
      const p = join(root, e.name);
      if (e.isFile() && extname(e.name) === '.json') { const j = readJson(p); if (j) { Object.assign(locales[basename(e.name, '.json')] ??= {}, flat(j)); used.push(root); } }
      else if (e.isDirectory() && !SKIP.has(e.name)) for (const f of readdirSync(p).filter((x) => x.endsWith('.json'))) { const j = readJson(join(p, f)); if (j) { Object.assign(locales[e.name] ??= {}, flat(j, basename(f, '.json') + '.')); used.push(root); } }
    }
  }
  return { locales, dirs: [...new Set(used)] };
}

const list = (a, n = 15) => a.slice(0, n).join(', ') + (a.length > n ? ` (+${a.length - n} more)` : '');
const f = (title, o) => finding({ category: 'content', feature: 'i18n', severity: 'S3', priority: 'P2', ...o, title });

// Missing/unused/untranslated keys across locale files, raw keys in crawled text, pseudo-locale (1.4x) overflow via Playwright.
export const run = define('content.i18n', async ({ runDir, baseUrl, target, config }) => {
  const c = { base: 'en', pseudo: true, factor: 1.4, ...config.i18n };
  const tests = [], findings = [], tgt = target ? resolve(target) : null;
  const { locales, dirs } = tgt ? loadLocales(tgt, c.dirs || LOCALE_DIRS) : { locales: {}, dirs: [] };
  const names = Object.keys(locales), base = locales[c.base] ? c.base : names[0], bk = base ? Object.keys(locales[base]) : [];
  if (names.length >= 2) {
    for (const l of names.filter((n) => n !== base)) {
      const miss = bk.filter((k) => !(k in locales[l])), extra = Object.keys(locales[l]).filter((k) => !(k in locales[base]));
      const same = bk.filter((k) => k in locales[l] && locales[l][k] === locales[base][k] && /[a-z]{4,}/i.test(locales[base][k]) && !/^[{[]/.test(locales[base][k]));
      tests.push(test(`i18n.missing.${l}`, 'content', miss.length || extra.length ? 'FAILED' : 'PASSED', miss.length ? `${miss.length} missing vs ${base}` : ''));
      if (miss.length) findings.push(f(`Locale "${l}" is missing ${miss.length} translation key(s) present in "${base}"`, { classification: 'CONFIRMED_DEFECT', confidence: 0.95, route: l, steps: [`Compare keys of ${l} and ${base} locale files`], expected: `every ${base} key exists in ${l}`, actual: `missing: ${list(miss)}`, sourceFiles: dirs.map((d) => relative(tgt, d)), remediation: 'Add the missing keys (users see the raw key or the fallback language).' }));
      if (extra.length) findings.push(f(`Locale "${l}" has ${extra.length} key(s) not in "${base}"`, { severity: 'S4', priority: 'P3', confidence: 0.8, route: l, expected: 'locales share one key set', actual: `extra: ${list(extra)}`, remediation: 'Remove stale keys or add them to the base locale.' }));
      tests.push(test(`i18n.untranslated.${l}`, 'content', same.length ? 'FAILED' : 'PASSED', same.length ? `${same.length} values identical to ${base}` : ''));
      if (same.length) findings.push(f(`Locale "${l}" has ${same.length} value(s) identical to "${base}" (likely untranslated)`, { severity: 'S4', priority: 'P3', confidence: 0.5, route: l, expected: `translated text in ${l}`, actual: list(same.map((k) => `${k}="${locales[l][k].slice(0, 30)}"`)), remediation: 'Translate, or ignore if brand names / loanwords.' }));
    }
  } else tests.push(test('i18n.missing', 'content', 'SKIPPED', names.length ? 'only one locale file' : 'no locale files found'));

  if (base && tgt && !c.skipUnused) {
    const src = walk(tgt).filter((p) => SRC_EXT.has(extname(p)) && !dirs.some((d) => p.startsWith(d)) && statSync(p).size < 1e6);
    const text = src.map((p) => readFileSync(p, 'utf8')).join('\n');
    const unused = bk.filter((k) => { const bare = k.split('.').slice(1).join('.'); return !text.includes(k) && !(bare && text.includes(bare)); });
    tests.push(test('i18n.unused', 'content', unused.length ? 'FAILED' : 'PASSED', unused.length ? `${unused.length}/${bk.length} keys unreferenced` : ''));
    // ponytail: substring match, so dynamic keys (t(`a.${x}`)) show as unused; confidence kept low
    if (unused.length) findings.push(f(`${unused.length} translation key(s) never referenced in source`, { classification: 'TECH_DEBT', severity: 'S4', priority: 'P3', confidence: 0.5, route: base, expected: 'every key is used', actual: list(unused), remediation: 'Delete unused keys (check for dynamically built keys first).' }));
  }

  const sf = join(runDir || '.', 'evidence', 'web', 'strings.json');
  if (existsSync(sf)) {
    const all = new Set(names.flatMap((n) => Object.keys(locales[n])));
    for (const [route, strs] of Object.entries(readJson(sf) || {})) {
      const raw = strs.map((s) => s.trim()).filter((s) => all.has(s));
      tests.push(test(`i18n.rawkeys.${slug(route)}`, 'content', raw.length ? 'FAILED' : 'PASSED', raw.join(', ')));
      if (raw.length) findings.push(f(`Raw translation key(s) shown on ${route}`, { classification: 'CONFIRMED_DEFECT', confidence: 0.9, route, expected: 'translated text', actual: list(raw), remediation: 'Provide the key in the active locale or fix the lookup.' }));
    }
  }

  if (c.pseudo && baseUrl) {
    const pw = await loadPlaywright();
    if (!pw) tests.push(test('i18n.pseudo', 'content', 'BLOCKED', PW_BLOCKER));
    else {
      let browser; try { browser = await pw.chromium.launch({ timeout: 15000 }); } catch { tests.push(test('i18n.pseudo', 'content', 'BLOCKED', 'chromium unavailable: npx playwright install chromium')); }
      if (browser) try {
        for (const route of (routesOf(runDir || '.', config).length ? routesOf(runDir || '.', config) : ['/']).slice(0, c.maxRoutes ?? 5)) {
          const page = await (await browser.newContext({ baseURL: baseUrl, viewport: { width: c.viewport ?? 1024, height: 768 } })).newPage();
          try {
            await page.goto(route, { timeout: config.timeouts?.pageMs ?? 30000 });
            const probe = (factor) => page.evaluate((fac) => {
              if (fac) { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n = []; while (w.nextNode()) n.push(w.currentNode);
                for (const t of n) { const s = t.nodeValue.trim(); if (s.length >= 3 && !['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(t.parentElement?.tagName)) t.nodeValue = t.nodeValue + s.slice(0, Math.ceil(s.length * (fac - 1))); } }
              const d = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : '');
              const out = [];
              for (const e of document.body.querySelectorAll('*')) { const cs = getComputedStyle(e), r = e.getBoundingClientRect(); if (!r.width || cs.display === 'none') continue;
                if ((e.scrollWidth > e.clientWidth + 1 && cs.overflowX !== 'visible' && e.clientWidth > 0) || (e.scrollHeight > e.clientHeight + 1 && cs.overflowY === 'hidden' && e.clientHeight > 0)) out.push(d(e) + ' clipped: ' + e.textContent.trim().slice(0, 40));
                else if (r.right > innerWidth + 1 && e.children.length === 0) out.push(d(e) + ' beyond viewport: ' + e.textContent.trim().slice(0, 40)); }
              return { out, page: document.documentElement.scrollWidth - innerWidth };
            }, factor);
            const before = await probe(0), after = await probe(c.factor), isNew = after.out.filter((x) => !before.out.includes(x)), pageNew = after.page > Math.max(before.page, 0) + 1;
            const bad = isNew.length || pageNew;
            tests.push(test(`i18n.pseudo.${slug(route)}`, 'content', bad ? 'FAILED' : 'PASSED', bad ? `${isNew.length} element(s) overflow at ${c.factor}x` : ''));
            if (bad) findings.push(f(`Text overflows when strings grow ${c.factor}x on ${route}`, { category: 'responsive', classification: 'SUSPECTED_DEFECT', confidence: 0.7, route, steps: [`Open ${route} at ${c.viewport ?? 1024}px`, `Lengthen every text node to ${c.factor}x`], expected: 'layout absorbs longer translations (German, Finnish, ...)', actual: [...isNew.slice(0, 5), pageNew ? `page scrolls horizontally by ${after.page}px` : ''].filter(Boolean).join('; '), remediation: 'Allow wrapping, remove fixed widths, avoid clipping on text containers.' }));
          } catch (e) { tests.push(test(`i18n.pseudo.${slug(route)}`, 'content', 'FAILED', 'load failed: ' + e.message.slice(0, 100))); }
          await page.context().close();
        }
      } finally { await browser.close(); }
    }
  } else if (c.pseudo) tests.push(test('i18n.pseudo', 'content', 'SKIPPED', 'no baseUrl'));

  if (!tests.some((t) => ['PASSED', 'FAILED'].includes(t.status))) return { tool: 'i18n', status: 'SKIPPED', blocker: tests.find((t) => t.status === 'BLOCKED')?.message || 'no locale files and no baseUrl', tests, findings };
  return { tool: 'i18n', toolVersion: '1', tests, findings };
}, import.meta.url);
