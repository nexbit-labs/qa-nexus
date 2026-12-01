// Validation across architectures (python side): examples/apps/python-fastapi, run with `uv run`. Skipped (BLOCKED) when uv is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { validateApp } from '../../examples/apps/validate.mjs';

const hasUv = spawnSync('uv', ['--version']).status === 0;
const expectAll = (titles, res) => { for (const re of res) assert.ok(titles.some((t) => re.test(t)), `not found: ${re}\n${titles.join('\n')}`); };

test('python-fastapi: discovery + all 8 known defects', { timeout: 180_000, skip: hasUv ? false : 'BLOCKED: uv not installed' }, async (t) => {
  const r = await validateApp('python-fastapi');
  assert.ok(r.stack.frameworks.includes('fastapi') && r.stack.platforms.includes('api'), JSON.stringify(r.stack));
  const api = r.items.filter((i) => i.type === 'api').map((i) => i.name);
  for (const a of ['GET /api/health', 'POST /api/tasks', 'GET /api/tasks/{task_id}', 'GET /api/admin/stats']) assert.ok(api.includes(a), `${a} not in ${api}`); // router prefix applied
  assert.ok(r.items.some((i) => i.type === 'entity' && i.name === 'Task'));
  const titles = r.runs.flatMap((x) => x.titles);
  expectAll(titles, [/GET \/api\/tasks: missing keys title/, /POST \/api\/tasks: unexpected status/, /\/api\/tasks\/999: unexpected status/, /\/api\/admin\/stats: accessible without authentication/, /\/api\/report: slow response/]);
  if (r.runs.some((x) => x.blocked.some((b) => b.startsWith('web.crawl')))) return t.diagnostic('web.crawl BLOCKED, UI defects not asserted');
  expectAll(titles, [/Broken link \/help \(404\)/, /Horizontal overflow at 375px/, /axe: image-alt/, /mannage/i]);
});
