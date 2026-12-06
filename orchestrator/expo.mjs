// Expo / React Native apps of a target: app.json (or app.config.json) with an `expo` key. Reads names and bundle ids only; never runs a build.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

/** -> [{ dir, name, ios, android, flowsDir }] (dir/flowsDir posix, relative to target; flowsDir only if `<dir>/.maestro` exists). Root, apps/*, packages/*, mobile/*. */
export function findExpoApps(target) {
  const dirs = [''];
  for (const g of ['apps', 'packages', 'mobile']) {
    try { for (const e of readdirSync(join(target, g), { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') dirs.push(`${g}/${e.name}`); } catch { /* no such group */ }
  }
  const apps = [];
  for (const d of dirs) {
    const abs = join(target, d.split('/').join(sep));
    const cfg = ['app.json', 'app.config.json'].map((f) => json(join(abs, f))).find(Boolean);
    const x = cfg?.expo;
    if (!x) continue;
    apps.push({ dir: d || '.', name: x.name ?? x.slug ?? d, ios: x.ios?.bundleIdentifier ?? null, android: x.android?.package ?? null,
      flowsDir: existsSync(join(abs, '.maestro')) ? relative(target, join(abs, '.maestro')).split(sep).join('/') : null });
  }
  return apps;
}
