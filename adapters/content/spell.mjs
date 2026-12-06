import { define, blocked, finding, test, join, readFileSync, existsSync, sh, writeFileSync, mkdirSync } from '../lib.mjs';
import { tmpdir } from 'node:os';

export const run = define('content.spell', async ({ runDir, config }) => {
  const f = join(runDir, 'evidence', 'web', 'strings.json');
  if (!existsSync(f)) return { tool: 'cspell', status: 'SKIPPED', blocker: 'no crawled strings (run web.crawl first)', tests: [], findings: [] };
  const bin = new URL('../../node_modules/.bin/cspell', import.meta.url).pathname;
  if (!existsSync(bin)) return blocked('cspell', 'npm i cspell');
  const strings = JSON.parse(readFileSync(f, 'utf8'));
  const dir = join(tmpdir(), 'qa-nexus-spell-' + process.pid); mkdirSync(dir, { recursive: true });
  const tests = [], findings = [], allow = new Set((config.spellAllow || []).map((w) => w.toLowerCase())), seen = new Map(); // seen: word -> its finding (one per word, not per page)
  // Text items from the crawl inventory: one test per text item, carrying its itemId.
  const cf = join(runDir, 'results', 'web.crawl.json');
  const textItems = existsSync(cf) ? (JSON.parse(readFileSync(cf, 'utf8')).meta?.inventory ?? []).filter((i) => i.type === 'text') : [];
  const pageItems = existsSync(cf) ? (JSON.parse(readFileSync(cf, 'utf8')).meta?.inventory ?? []).filter((i) => i.type === 'page') : [];
  for (const [route, list] of Object.entries(strings)) {
    const tf = join(dir, 'page.txt'); writeFileSync(tf, list.join('\n'));
    const r = await sh(bin, ['--no-progress', '--no-summary', '--no-color', '--words-only', '--unique', '--no-gitignore', ...(config.spellLocale ? ['--locale', config.spellLocale] : []), '--root', '/', tf]);
    const bad = r.stdout.split('\n').map((s) => s.trim()).filter((w) => w && !allow.has(w.toLowerCase()));
    tests.push(test(`content.spell.${route}`, 'content', bad.length ? 'FAILED' : 'PASSED', bad.join(', '), { itemId: pageItems.find((p) => p.name === route)?.id ?? null }));
    for (const it of textItems.filter((x) => x.source === route)) {
      const hit = bad.filter((w) => it.name.toLowerCase().includes(w.toLowerCase()));
      tests.push(test(`content.spell.${it.id}`, 'content', hit.length ? 'FAILED' : 'PASSED', hit.join(', '), { itemId: it.id, interaction: true }));
    }
    for (const w of bad) {
      const ctx = list.find((s) => s.toLowerCase().includes(w.toLowerCase())) || '';
      // A name (brand, place) is "misspelled" on every page it appears: one finding per word, listing the pages.
      if (seen.has(w)) { const f = seen.get(w); f.pages.push(route); f.description = `Also on ${f.pages.length - 1} more page(s): ${f.pages.slice(1, 6).join(', ')}${f.pages.length > 6 ? ', ...' : ''}. If it is a name, add it to config.spellAllow.`; continue; }
      const f = finding({ title: `Possible misspelling "${w}"`, category: 'content', route, confidence: 0.75, severity: 'S4', priority: 'P3', expected: 'correctly spelled text', actual: `"${w}" in: ${ctx.slice(0, 120)}`, remediation: 'Correct the spelling, or add a real name to config.spellAllow.' });
      f.pages = [route]; seen.set(w, f); findings.push(f);
    }
  }
  for (const f of findings) delete f.pages;
  return { tool: 'cspell', toolVersion: (await sh(bin, ['--version'])).stdout.trim(), tests, findings };
}, import.meta.url);
