import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server } from '../fixtures/app/server.mjs';
import { run } from '../../adapters/web/states.mjs';

let baseUrl;
before(() => new Promise((r) => server.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); })));
after(() => server.close());

test('web.states: planted defects 40-44 on /items found, /items-ok clean, / not data-driven', async (t) => {
  const runDir = mkdtempSync(join(tmpdir(), 'qa-states-'));
  const r = await run({ runDir, baseUrl, config: { routes: ['/items', '/items-ok', '/'], states: { delayMs: 1500, errorWaitMs: 1500 } } });
  if (r.status === 'BLOCKED' && /playwright/.test(r.blocker)) return t.skip(r.blocker);
  const on = (route) => r.findings.filter((f) => f.route === route);
  const titles = on('/items').map((f) => f.title).join('\n');
  assert.match(titles, /Empty state on \/items renders "undefined"/); // 40
  assert.match(titles, /No loading indicator on \/items/); // 41
  assert.match(titles, /No error state on \/items when the API returns 500/); // 42
  assert.match(titles, /No error state on \/items when the API is unreachable/); // 43
  assert.match(titles, /Long data overflows the layout on \/items/); // 44
  assert.equal(on('/items').length, 5, titles);
  assert.deepEqual(on('/items-ok'), [], 'no false positive on a page that handles every state');
  assert.ok(r.tests.filter((x) => x.id.endsWith('/items-ok')).every((x) => x.status === 'PASSED'));
  assert.equal(r.tests.find((x) => x.id === 'web.states./').status, 'NOT_APPLICABLE');
  assert.ok(r.findings.every((f) => ['functional', 'ux', 'ui', 'reliability'].includes(f.category) && f.steps.length === 3 && !('how' in f)));
});
