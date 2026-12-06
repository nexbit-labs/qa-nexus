import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server, records } from '../fixtures/app/server.mjs';
import { run, kindOf, probesFor } from '../../adapters/web/forms.mjs';

let port;
const routes = ['/details', '/shipping'];
const config = { routes, timeouts: { pageMs: 15000 } };
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'qa-forms-')); writeFileSync(join(d, 'inventory.json'), '{"items":[]}'); return d; };
before(() => new Promise((r) => server.listen(0, () => { port = server.address().port; r(); }))); // ephemeral: parallel sessions use the fixed ports
after(() => server.close());

test('field kinds and probes: Indian formats, SQL/XSS only on local hosts', () => {
  const k = (o) => kindOf({ name: '', id: '', label: '', type: 'text', ...o });
  assert.equal(k({ name: 'pincode' }), 'pincode');
  assert.equal(k({ label: 'PIN code' }), 'pincode');
  assert.equal(k({ name: 'pan' }), 'pan');
  assert.equal(k({ name: 'gstin' }), 'gst');
  assert.equal(k({ name: 'ifsc_code' }), 'ifsc');
  assert.equal(k({ type: 'tel' }), 'phone');
  assert.equal(k({ name: 'company' }), 'text'); // "pan" must be a whole word
  const f = { required: true, maxLength: 10 };
  const local = probesFor(f, 'text', true).map((p) => p[0]), remote = probesFor(f, 'text', false).map((p) => p[0]);
  for (const l of ['empty', 'whitespace-only', 'maxlength+1', 'Unicode/emoji', 'RTL text', 'SQL-looking', 'XSS-looking']) assert.ok(local.includes(l), l);
  assert.ok(!remote.includes('SQL-looking') && !remote.includes('XSS-looking'));
  assert.deepEqual(probesFor({}, 'number', true).map((p) => p[1]).slice(-3), ['007', '-1', '1.5']);
  assert.ok(probesFor({}, 'date', true).some((p) => p[1] === '1900-01-01'));
});

test('fixture: every planted form defect is detected', async (t) => {
  const runDir = dir();
  const r = await run({ runDir, baseUrl: `http://localhost:${port}`, config });
  if (/not installed/.test(r.blocker ?? '')) return t.skip(r.blocker); // only a missing Playwright skips; a crash fails
  assert.notEqual(r.status, 'BLOCKED', r.blocker);
  assert.ok(existsSync(join(runDir, 'results', 'web.forms.json')));
  assert.equal(r.meta.mutationsAllowed, true);
  const has = (re) => assert.ok(r.findings.some((f) => re.test(f.title)), `${re} in:\n${r.findings.map((f) => f.title).join('\n')}`);
  has(/\/details form 1: server accepts "pincode" values the client rejects/); // defect 13
  has(/\/details form 1: error for "mobile" is not next to the field/); // 18
  has(/\/details form 1: double submit accepted twice/); // 17
  has(/\/details form 1: malformed pan accepted in "pan"/); // 18
  has(/\/shipping form 1: input cleared after a validation error/); // 17
  has(/\/shipping form 1: reload after submit re-sends the form/); // 18
  assert.ok(!r.findings.some((f) => /back after submit/.test(f.title)), 'back is a GET here');
  assert.ok(!r.findings.some((f) => /"mobile" values the client rejects/.test(f.title)), 'server and client agree on mobile');
  assert.ok(r.findings.every((f) => f.route && f.fingerprint && f.reportedBy === 'web.forms'));
  assert.equal(new Set(r.findings.map((f) => f.fingerprint)).size, r.findings.length, 'distinct fingerprints');
  assert.ok(r.tests.some((x) => /SQL-looking/.test(x.id)), 'SQL/XSS probes run on localhost');
});

test('non-local host: probes checked without any submission', async (t) => {
  const before = records.details.length + records.shipping.length;
  const r = await run({ runDir: dir(), baseUrl: `http://[::ffff:7f00:1]:${port}`, config: { ...config, allowedHosts: ['::ffff:7f00:1'] } });
  if (/not installed/.test(r.blocker ?? '')) return t.skip(r.blocker); // only a missing Playwright skips; a crash fails
  assert.notEqual(r.status, 'BLOCKED', r.blocker);
  assert.equal(r.meta.mutationsAllowed, false);
  assert.equal(records.details.length + records.shipping.length, before, 'no record created');
  assert.ok(r.tests.length > 5 && r.tests.every((x) => /without submitting|allowMutations/.test(x.message)), JSON.stringify(r.tests.slice(0, 3)));
  assert.ok(!r.tests.some((x) => /SQL-looking|XSS-looking/.test(x.id)), 'no SQL/XSS probes off localhost');
  assert.ok(r.findings.some((f) => /"pan" has no client check for malformed pan/.test(f.title)));
});
