import { define, blocked, finding, test, join, readFileSync, existsSync, sh, writeFileSync, mkdirSync } from '../lib.mjs';
import { tmpdir } from 'node:os';

export const run = define('content.spell', async ({ runDir, config }) => {
  const f = join(runDir, 'evidence', 'web', 'strings.json');
  if (!existsSync(f)) return { tool: 'cspell', status: 'SKIPPED', blocker: 'no crawled strings (run web.crawl first)', tests: [], findings: [] };
  const bin = new URL('../../node_modules/.bin/cspell', import.meta.url).pathname;
  if (!existsSync(bin)) return blocked('cspell', 'npm i cspell');
  const strings = JSON.parse(readFileSync(f, 'utf8'));
  const dir = join(tmpdir(), 'qa-nexus-spell-' + process.pid); mkdirSync(dir, { recursive: true });
  const tests = [], findings = [], words = config.spellAllow || [];
  // Text items from the crawl inventory: one test per text item, carrying its itemId.
  const cf = join(runDir, 'results', 'web.crawl.json');
  const textItems = existsSync(cf) ? (JSON.parse(readFileSync(cf, 'utf8')).meta?.inventory ?? []).filter((i) => i.type === 'text') : [];
  const pageItems = existsSync(cf) ? (JSON.parse(readFileSync(cf, 'utf8')).meta?.inventory ?? []).filter((i) => i.type === 'page') : [];
  for (const [route, list] of Object.entries(strings)) {
    const tf = join(dir, 'page.txt'); writeFileSync(tf, list.join('\n'));
    const r = await sh(bin, ['--no-progress', '--no-summary', '--no-color', '--words-only', '--unique', '--no-gitignore', '--root', '/', tf]);
    const bad = r.stdout.split('\n').map((s) => s.trim()).filter((w) => w && !words.includes(w));
    tests.push(test(`content.spell.${route}`, 'content', bad.length ? 'FAILED' : 'PASSED', bad.join(', '), { itemId: pageItems.find((p) => p.name === route)?.id ?? null }));
    for (const it of textItems.filter((x) => x.source === route)) {
      const hit = bad.filter((w) => it.name.toLowerCase().includes(w.toLowerCase()));
      tests.push(test(`content.spell.${it.id}`, 'content', hit.length ? 'FAILED' : 'PASSED', hit.join(', '), { itemId: it.id, interaction: true }));
    }
    for (const w of bad) {
      const ctx = list.find((s) => s.toLowerCase().includes(w.toLowerCase())) || '';
      findings.push(finding({ title: `Possible misspelling "${w}"`, category: 'content', route, confidence: 0.75, severity: 'S4', priority: 'P3', expected: 'correctly spelled text', actual: `"${w}" in: ${ctx.slice(0, 120)}`, remediation: 'Correct the spelling (or add to spellAllow if a brand/technical term).' }));
    }
  }
  return { tool: 'cspell', toolVersion: (await sh(bin, ['--version'])).stdout.trim(), tests, findings };
}, import.meta.url);
