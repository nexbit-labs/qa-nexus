// Module/service dependency map from the import graph. Module = workspace package (packages|apps|services|libs/<x>) or src/<dir>.
import { importGraph } from './graph.mjs';

export const moduleOf = (f) => {
  const p = f.split('/');
  if (/^(packages|apps|services|libs)$/.test(p[0]) && p.length > 2) return `${p[0]}/${p[1]}`;
  return p[0] === 'src' && p.length > 2 ? `src/${p[1]}` : p.length > 1 ? p[0] : '(root)';
};

export function buildDepMap(target) {
  const { files, imports } = importGraph(target);
  const edges = new Map();
  for (const [f, deps] of imports) for (const d of deps) {
    const [a, b] = [moduleOf(f), moduleOf(d)];
    if (a !== b) { const k = `${a}->${b}`; const e = edges.get(k) ?? { from: a, to: b, count: 0 }; e.count++; edges.set(k, e); }
  }
  const modules = {};
  for (const f of files) (modules[moduleOf(f)] ??= []).push(f);
  const list = [...edges.values()].sort((x, y) => `${x.from}${x.to}`.localeCompare(`${y.from}${y.to}`));
  const id = (m) => m.replace(/[^\w]/g, '_');
  const mermaid = ['graph LR', ...Object.keys(modules).sort().map((m) => `  ${id(m)}["${m} (${modules[m].length})"]`), ...list.map((e) => `  ${id(e.from)} -->|${e.count}| ${id(e.to)}`)].join('\n');
  return { modules: Object.fromEntries(Object.entries(modules).map(([m, fs]) => [m, fs.length])), edges: list, mermaid };
}
