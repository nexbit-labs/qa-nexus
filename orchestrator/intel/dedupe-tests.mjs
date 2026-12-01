// Duplicate generated tests: exact (normalized hash) and near (token Jaccard). Scans <target>/.qa-nexus/regression by default.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const BLOCK = /^[ \t]*(?:test|it)(?:\.\w+)?\s*\(/m;
const norm = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/\s+/g, ' ').trim();
const tokens = (s) => new Set(s.match(/[A-Za-z_]\w*|\d+|'[^']*'|"[^"]*"/g) ?? []);

// Split a spec file into test blocks, keeping the title (first string arg) so reports are readable.
export function testBlocks(src) {
  const parts = src.split(new RegExp(`(?=${BLOCK.source})`, 'm')).filter((p) => BLOCK.test(p));
  return parts.map((p) => ({ title: /\(\s*(['"`])(.*?)\1/.exec(p)?.[2] ?? '(untitled)', body: norm(p.replace(/^[^,]*,/, '')) }));
}

export function dedupeTests({ dir, target, threshold = 0.9 }) {
  dir = resolve(dir ?? join(target, '.qa-nexus', 'regression'));
  let names = []; try { names = readdirSync(dir).filter((f) => /\.(spec|test)\.[mc]?[jt]s$/.test(f)).sort(); } catch { /* none */ }
  const all = names.flatMap((f) => testBlocks(readFileSync(join(dir, f), 'utf8')).map((b) => ({ file: f, ...b, hash: createHash('sha1').update(b.body).digest('hex'), tok: tokens(b.body) })));
  const exact = new Map();
  for (const b of all) (exact.get(b.hash) ?? exact.set(b.hash, []).get(b.hash)).push(b);
  const exactGroups = [...exact.values()].filter((g) => g.length > 1).map((g) => g.map(({ file, title }) => ({ file, title })));
  const seen = new Set([...exact.values()].filter((g) => g.length > 1).flatMap((g) => g.slice(1)));
  const near = [];
  // ponytail: O(n^2) over unique blocks; fine for hundreds of generated tests, add MinHash if it ever hurts.
  const uniq = [...exact.values()].map((g) => g[0]);
  for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) {
    const [a, b] = [uniq[i], uniq[j]];
    const inter = [...a.tok].filter((t) => b.tok.has(t)).length, sim = inter / (a.tok.size + b.tok.size - inter || 1);
    if (sim >= threshold) near.push({ similarity: +sim.toFixed(2), a: { file: a.file, title: a.title }, b: { file: b.file, title: b.title } });
  }
  return { scanned: all.length, exact: exactGroups, near, removable: seen.size };
}
