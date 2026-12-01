// Validation across architectures (node side): runs the real CLI against examples/apps/{node-express-spa,static-spa}.
// Static discovery is always asserted; runtime defects are asserted when the crawl adapter is not BLOCKED.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateApp } from '../../examples/apps/validate.mjs';

const app = (n) => fileURLToPath(new URL(`../../examples/apps/${n}/`, import.meta.url));
const expectAll = (titles, res) => { for (const re of res) assert.ok(titles.some((t) => re.test(t)), `not found: ${re}\n${titles.join('\n')}`); };
const blocked = (runs, id) => runs.some((r) => r.blocked.some((b) => b.startsWith(id)));

test('node-express-spa: discovery + all 9 known defects', { timeout: 120_000 }, async (t) => {
  if (!existsSync(app('node-express-spa') + 'node_modules') && spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: app('node-express-spa') }).status !== 0) return t.skip('npm install failed (offline?)');
  const r = await validateApp('node-express-spa');
  assert.ok(r.stack.frameworks.includes('express') && r.stack.platforms.includes('web') && r.stack.platforms.includes('api'), JSON.stringify(r.stack));
  const names = (type) => r.items.filter((i) => i.type === type).map((i) => i.name);
  assert.ok(names('api').includes('GET /api/products') && names('api').includes('POST /api/products'));
  assert.deepEqual(names('role').sort(), ['admin', 'customer']);
  const titles = r.runs.flatMap((x) => x.titles);
  expectAll(titles, [/GET \/api\/products: missing keys name/, /POST \/api\/products: unexpected status/, /\/api\/admin\/users: accessible without authentication/, /\/api\/reports: slow response/]);
  if (blocked(r.runs, 'web.crawl')) return t.diagnostic('web.crawl BLOCKED, UI defects not asserted');
  expectAll(titles, [/Broken link \/old-deals \(404\)/, /Horizontal overflow at 375px/, /Console error/, /axe: image-alt/, /axe: label/, /recieve/i, /shiping/i]);
});

test('static-spa: client routes discovered + all 7 known defects', { timeout: 120_000 }, async (t) => {
  const r = await validateApp('static-spa');
  assert.deepEqual(r.stack.platforms, ['web']);
  assert.deepEqual(r.items.filter((i) => i.type === 'route').map((i) => i.name).sort(), ['/', '/contact', '/pricing', '/team/:id']);
  const titles = r.runs.flatMap((x) => x.titles);
  expectAll(titles, [/\/config\.json: missing keys apiBase/, /\/no-such-page: unexpected status/]);
  if (blocked(r.runs, 'web.crawl')) return t.diagnostic('web.crawl BLOCKED, UI defects not asserted');
  expectAll(titles, [/Horizontal overflow at 375px/, /Console error/, /axe: image-alt/, /axe: label/, /recieve/i, /relase/i]);
});
