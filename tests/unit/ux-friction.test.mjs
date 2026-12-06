import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server } from '../fixtures/app/server.mjs';
import { run, kindOf, analyzeForm, duplicates, metrics } from '../../adapters/ux/friction.mjs';

const F = (o) => ({ tag: 'input', type: 'text', name: '', label: '', placeholder: '', autocomplete: null, inputmode: null, required: true, readonly: false, value: '', sel: o.name, ...o });

test('kindOf: autocomplete first, then text; pincode is not an OTP, username is not a name, line 2 is not a second address', () => {
  assert.equal(kindOf(F({ name: 'x', autocomplete: 'shipping postal-code' })), 'pincode');
  assert.equal(kindOf(F({ label: 'PIN code' })), 'pincode');
  assert.equal(kindOf(F({ label: 'Enter OTP' })), 'otp');
  assert.equal(kindOf(F({ name: 'deliveryPhone' })), 'phone');
  assert.equal(kindOf(F({ label: 'Email address' })), 'email');
  assert.equal(kindOf(F({ label: 'Username' })), null);
  assert.equal(kindOf(F({ label: 'Full name' })), 'name');
  assert.equal(kindOf(F({ label: 'Address line 2' })), 'address2');
});

test('duplicates: same phone twice is flagged; first + last name and two password fields are not', () => {
  assert.deepEqual(duplicates([F({ label: 'Mobile number' }), F({ label: 'Phone for updates' })]).map((d) => d.kind), ['phone']);
  assert.equal(duplicates([F({ label: 'First name' }), F({ label: 'Last name' }), F({ label: 'Password', type: 'password' }), F({ label: 'Confirm password', type: 'password' })]).length, 0);
});

test('analyzeForm: derivable city/state, input-assist gaps with estimates, logged-in re-ask; a clean form has none', () => {
  const addr = [F({ label: 'Address line 1' }), F({ label: 'PIN code' }), F({ label: 'City' }), F({ label: 'State' })];
  const i = analyzeForm(addr, {});
  const der = i.find((x) => x.type === 'derivable');
  assert.ok(der && /city and state/.test(der.title) && /removes 2 fields \/ ~\d+ s/.test(der.title), der?.title);
  const gaps = i.find((x) => x.type === 'assist');
  assert.equal(gaps.severity, 'S4');
  assert.match(gaps.actual, /no autocomplete/); assert.match(gaps.actual, /no inputmode="numeric"/); assert.match(gaps.actual, /current location/);
  const otp = analyzeForm([F({ label: 'OTP', autocomplete: 'off' })], {}).find((x) => x.type === 'assist');
  assert.match(otp.actual, /one-time-code/);
  const prof = [F({ label: 'Full name', autocomplete: 'name' }), F({ label: 'Email', type: 'email', autocomplete: 'email' })];
  assert.equal(analyzeForm(prof, {}).length, 0);
  assert.match(analyzeForm(prof, { loggedIn: true }).find((x) => x.type === 'reask').title, /name, email/);
  assert.equal(analyzeForm(prof.map((f) => ({ ...f, value: 'prefilled' })), { loggedIn: true }).length, 0);
  const m = metrics(addr);
  assert.deepEqual([m.fields, m.required, m.screens], [4, 4, 1]);
  assert.ok(m.keystrokes > 0 && m.seconds > 0);
});

let tmp, base;
before(async () => { tmp = mkdtempSync(join(tmpdir(), 'qa-friction-')); await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); rmSync(tmp, { recursive: true, force: true }); });

test('fixture: location-then-typed address and duplicate phone are detected as friction enhancements', async (t) => {
  const runDir = join(tmp, 'run'); mkdirSync(runDir, { recursive: true });
  const r = await run({ runDir, baseUrl: base, config: { ux: { routes: ['/address', '/contact'], journeys: [{ name: 'checkout', routes: ['/contact', '/address'] }] } } });
  if (r.status === 'BLOCKED') return t.skip(r.blocker);
  const titles = r.findings.map((f) => f.title);
  assert.ok(titles.some((x) => /^\/address: Location captured but the address is still typed by hand \(removes 4 fields/.test(x)), JSON.stringify(titles));
  assert.ok(titles.some((x) => /^\/address: city and state typed by hand/.test(x)));
  assert.ok(titles.some((x) => /^\/contact: Same phone asked 2 times \(removes 1 field \/ ~\d+ s\)/.test(x)));
  assert.ok(!titles.some((x) => /^\/contact: .*input-assist/.test(x)), 'contact form has full autocomplete');
  for (const f of r.findings) { assert.equal(f.category, 'friction'); assert.equal(f.classification, 'PRODUCT_IMPROVEMENT'); assert.equal(f.reportedBy, 'ux.friction'); }
  assert.equal(r.status, 'PASSED', 'enhancements alone do not fail the adapter');
  assert.equal(r.tests.find((x) => x.id === 'ux.friction.signed-in').status, 'NOT_TESTED');
  assert.equal(r.meta.journeys[0].screens, 2); assert.ok(r.meta.journeys[0].fields >= 8);
  assert.ok(JSON.parse(readFileSync(join(runDir, 'results', 'ux.friction.json'), 'utf8')).findings.length === r.findings.length);
});
