import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server } from '../fixtures/app/server.mjs';
import { run } from '../../adapters/web/location.mjs';

let base, runDir, r;
before(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  runDir = mkdtempSync(join(tmpdir(), 'qn-loc-'));
  r = await run({ runDir, baseUrl: base, config: { routes: ['/geo/stores', '/geo/stores-ok', '/about'], location: { waitMs: 800 } } });
});
after(() => { server.close(); rmSync(runDir, { recursive: true, force: true }); });

const st = (id) => r.tests.find((t) => t.id === `web.location.${id}`)?.status;

test('web.location: finds every planted defect on /geo/stores (KNOWN_DEFECTS 20-24)', () => {
  assert.equal(r.status, 'FAILED', r.blocker ?? '');
  const titles = r.findings.filter((f) => f.route === '/geo/stores').map((f) => f.title).sort();
  assert.deepEqual(titles, [
    'Address autocomplete needs a mouse', // 24
    'Denied geolocation leaves no fallback', // 21
    'Geolocation timeout leaves no fallback', // 22
    'Granted geolocation is not used', // 20
    'Map shows an empty box when tiles or the map SDK fail to load', // 23
  ]);
  for (const k of ['granted', 'denied', 'timeout', 'map', 'autocomplete']) assert.equal(st(`geo_stores.${k}`), 'FAILED', k);
  assert.ok(existsSync(join(runDir, 'results', 'web.location.json')));
});

test('web.location: good page and unrelated page give no false positive', () => {
  assert.deepEqual(r.findings.filter((f) => f.route !== '/geo/stores'), []);
  for (const k of ['granted', 'denied', 'timeout', 'map', 'autocomplete']) assert.equal(st(`geo_stores-ok.${k}`), 'PASSED', k);
  assert.equal(st('about'), 'NOT_APPLICABLE');
});
