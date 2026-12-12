import { define, finding, test, join, readFileSync, existsSync } from '../lib.mjs';
import { readdirSync, statSync } from 'node:fs';
import { basename, extname, relative, resolve } from 'node:path';
import { loadPlaywright, PW_BLOCKER, routesOf, slug } from '../web/auth.mjs';
import { findLocaleDirs } from '../../orchestrator/locales.mjs';

const LOCALE_DIRS = ['locales', 'src/locales', 'public/locales', 'i18n', 'src/i18n', 'messages', 'src/messages', 'lang', 'translations'];
const SRC_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.html', '.mjs', '.py', '.rb', '.php']);
const SKIP = new Set(['node_modules', '.git', '.qa-nexus', 'dist', 'build', '.next', 'coverage', '.expo', '.turbo', 'Pods', 'ios', 'android']);
const SKIP_RE = /^(build[-_].+|.+\.(app|xcarchive|framework|xcframework|dSYM))$/; // native/build output (Expo monorepos: 80k+ files)

const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o || {})) typeof v === 'object' && v ? flat(v, p + k + '.', out) : (out[p + k] = String(v)); return out; };
const nsLang = (n) => { const m = n.match(/^(.+)\.([a-z]{2,3}(?:[-_][A-Za-z]{2,4})?)$/); return m ? [m[1], m[2]] : ['', n]; };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
function walk(dir, out = [], depth = 0) {
  if (depth > 8) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || (e.isDirectory() && SKIP_RE.test(e.name))) continue;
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
      // <lang>.json, or <ns>.<lang>.json (email-ui.hi.json): the namespace prefixes its keys inside <lang>.
      if (e.isFile() && extname(e.name) === '.json') { const j = readJson(p), [ns, lang] = nsLang(basename(e.name, '.json')); if (j) { Object.assign(locales[lang] ??= {}, flat(j, ns ? ns + '.' : '')); used.push(root); } }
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
  // One translation set per locale folder (monorepos: one per app); config.i18n.dirs forces a single merged set as before.
  const sets = !tgt ? [] : c.dirs ? [{ name: '', ...loadLocales(tgt, c.dirs) }] : (() => {
    const found = findLocaleDirs(tgt);
    return found.length ? found.map((d) => ({ name: found.length > 1 ? d : '', ...loadLocales(tgt, [d]) })) : [{ name: '', ...loadLocales(tgt, LOCALE_DIRS) }];
  })();
  const locales = {}, dirs = sets.flatMap((s) => s.dirs);
  for (const s of sets) for (const [l, kv] of Object.entries(s.locales)) Object.assign(locales[l] ??= {}, kv); // union per language, for the source and raw-key checks
  const names = Object.keys(locales), base = locales[c.base] ? c.base : names[0], bk = base ? Object.keys(locales[base]) : [];
  for (const set of sets) {
    const L = set.locales, ns = Object.keys(L), b = L[c.base] ? c.base : ns[0], at = (l) => (set.name ? `${set.name}:${l}` : l), src = set.dirs.map((d) => relative(tgt, d));
    // Languages the product must offer (config.i18n.languages): a set without one of them is reported, not assumed fine.
    for (const l of (c.languages ?? []).filter((x) => x !== c.base && ns.length && !L[x])) {
      tests.push(test(`i18n.language.${at(l)}`, 'content', 'FAILED', `no ${l} locale file`));
      findings.push(f(`No "${l}" translation in ${set.name || 'the locale files'}`, { classification: 'MISSING_FEATURE', confidence: 0.9, route: at(l), expected: `a ${l} locale (config.i18n.languages)`, actual: `locales present: ${ns.join(', ')}`, sourceFiles: src, remediation: 'Add the language, or remove it from config.i18n.languages if this app is not meant to offer it (confirm with the product owner).' }));
    }
    if (ns.length < 2) { tests.push(test(`i18n.missing${set.name ? '.' + set.name : ''}`, 'content', 'SKIPPED', ns.length ? 'only one locale file' : 'no locale files found')); continue; }
    const bkeys = Object.keys(L[b]);
    for (const l of ns.filter((n) => n !== b)) {
      const miss = bkeys.filter((k) => !(k in L[l])), extra = Object.keys(L[l]).filter((k) => !(k in L[b]));
      const same = bkeys.filter((k) => k in L[l] && L[l][k] === L[b][k] && /[a-z]{4,}/i.test(L[b][k]) && !/^[{[]/.test(L[b][k]));
      tests.push(test(`i18n.missing.${at(l)}`, 'content', miss.length || extra.length ? 'FAILED' : 'PASSED', miss.length ? `${miss.length} missing vs ${b}` : ''));
      if (miss.length) findings.push(f(`Locale "${at(l)}" is missing ${miss.length} translation key(s) present in "${b}"`, { classification: 'CONFIRMED_DEFECT', confidence: 0.95, route: at(l), steps: [`Compare keys of ${l} and ${b} locale files`], expected: `every ${b} key exists in ${l}`, actual: `missing: ${list(miss)}`, sourceFiles: src, remediation: 'Add the missing keys (users see the raw key or the fallback language).' }));
      if (extra.length) findings.push(f(`Locale "${at(l)}" has ${extra.length} key(s) not in "${b}"`, { severity: 'S4', priority: 'P3', confidence: 0.8, route: at(l), expected: 'locales share one key set', actual: `extra: ${list(extra)}`, sourceFiles: src, remediation: 'Remove stale keys or add them to the base locale.' }));
      tests.push(test(`i18n.untranslated.${at(l)}`, 'content', same.length ? 'FAILED' : 'PASSED', same.length ? `${same.length} values identical to ${b}` : ''));
      if (same.length) findings.push(f(`Locale "${at(l)}" has ${same.length} value(s) identical to "${b}" (likely untranslated)`, { severity: 'S4', priority: 'P3', confidence: 0.5, route: at(l), expected: `translated text in ${l}`, actual: list(same.map((k) => `${k}="${L[l][k].slice(0, 30)}"`)), sourceFiles: src, remediation: 'Translate, or ignore if brand names / loanwords.' }));
    }
  }
  if (!sets.some((s) => Object.keys(s.locales).length) && !tests.length) tests.push(test('i18n.missing', 'content', 'SKIPPED', 'no locale files found'));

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
    const all = new Set(names.flatMap((n) => Object.keys(locales[n])).filter((k) => /^[\w-]+(\.[\w-]+)+$/.test(k))); // dotted ids only: English-as-key texts are meant to show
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
                // Visually hidden on purpose (sr-only skip links, a11y labels): 1px boxes or clipped by design are not overflow.
                if (r.width <= 1 || r.height <= 1 || (cs.clip && cs.clip !== 'auto') || (cs.clipPath && cs.clipPath !== 'none')) continue;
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
