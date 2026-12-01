// Example adapter: flags TODO/FIXME markers in source. Register with config.extensions.adapters: ["./path/to/adapter-todo-scan.mjs"]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineAdapter } from '../index.mjs';

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.qa-nexus'].includes(e.name)) continue;
    if (e.isDirectory()) yield* walk(join(dir, e.name));
    else if (/\.(m?js|ts|tsx|jsx|py)$/.test(e.name)) yield join(dir, e.name);
  }
}

export default defineAdapter({
  id: 'custom.todo-scan',
  area: 'code-quality',
  async run({ target }) {
    const findings = [];
    for (const file of walk(target)) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (!/\b(TODO|FIXME)\b/.test(line)) return;
        const rel = file.slice(target.length + 1);
        findings.push({ title: `Unresolved marker in ${rel}`, category: 'code-quality', classification: 'TECH_DEBT', severity: 'S4', confidence: 0.9,
          description: line.trim().slice(0, 200), sourceFiles: [`${rel}:${i + 1}`] });
      });
    }
    return { tool: 'todo-scan', tests: [{ id: 'custom.todo-scan.1', category: 'code-quality', status: findings.length ? 'FAILED' : 'PASSED' }], findings };
  },
});
