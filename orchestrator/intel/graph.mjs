// Simple regex import graph over a target's source files. Not a parser: relative + '@/' imports only.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, relative, resolve, sep, posix } from 'node:path';

const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte'];
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.qa-nexus', 'coverage', '.nuxt', 'out']);
const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\n]+)['"]/g;

/** Target-relative paths are always '/'-separated so inventory, git and findings agree on every OS. */
export const toPosix = (p) => p.split(sep).join('/');

export function listSources(target, max = 5000) {
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (files.length >= max) return;
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(join(d, e.name)); }
      else if (EXTS.includes(extname(e.name))) files.push(toPosix(relative(target, join(d, e.name))));
    }
  };
  walk(resolve(target));
  return files.sort();
}

/** @returns {{files: string[], imports: Map<string, Set<string>>, importers: Map<string, Set<string>>}} paths are target-relative. */
export function importGraph(target) {
  target = resolve(target);
  const files = listSources(target), set = new Set(files);
  const imports = new Map(files.map((f) => [f, new Set()])), importers = new Map(files.map((f) => [f, new Set()]));
  const tryResolve = (base) => [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => posix.join(base, 'index' + e))].find((c) => set.has(c));
  for (const f of files) {
    let src; try { src = readFileSync(join(target, f), 'utf8'); } catch { continue; }
    for (const m of src.matchAll(IMPORT_RE)) {
      const spec = m[1];
      const bases = spec.startsWith('.') ? [posix.join(posix.dirname(f), spec)] : /^[@~]\//.test(spec) ? [posix.join('src', spec.slice(2)), spec.slice(2)] : [];
      const hit = bases.map(tryResolve).find(Boolean);
      if (hit && hit !== f) { imports.get(f).add(hit); importers.get(hit).add(f); }
    }
  }
  return { files, imports, importers };
}

export const sourceFile = (src) => (typeof src === 'string' && src !== 'runtime' ? src.replace(/:\d+(:\d+)?$/, '') : null);
export const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
