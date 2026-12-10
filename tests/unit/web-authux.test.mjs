import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { server, resetAuthux } from '../fixtures/app/server.mjs';
import { run } from '../../adapters/web/authux.mjs';

let base, tgt, runDir;
Object.assign(process.env, { FX_AX_USER: 'ann', FX_AX_PASS: 'fx-pass', FX_AX_EXPIRED: '111111' });
const cfg = (P, roles = true) => ({
  routes: [`${P}/login`, `${P}/otp`],
  roles: roles ? [{ name: 'ann', loginUrl: `${P}/login`, steps: [{ fill: '#u', valueEnv: 'FX_AX_USER' }, { fill: '#pw', valueEnv: 'FX_AX_PASS' }, { click: '#go' }] }] : [],
  authux: { privateUrl: `${P}/account`, expiredOtpEnv: 'FX_AX_EXPIRED' },
});

before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  tgt = mkdtempSync(join(tmpdir(), 'authux-')); runDir = join(tgt, '.qa-nexus', 'runs', 'r1'); mkdirSync(runDir, { recursive: true });
});
after(() => { server.close(); rmSync(tgt, { recursive: true, force: true }); });

test('web.authux finds KNOWN_DEFECTS 30-39 on /ax', async () => {
  resetAuthux();
  const r = await run({ runDir, baseUrl: base, config: cfg('/ax') });
  const has = (route, re) => assert.ok(r.findings.some((f) => f.route === route && re.test(f.title)), `${route} ${re}\n${r.findings.map((f) => `${f.route} ${f.title}`).join('\n')}`);
  has('/ax/otp', /one-time-code/); // 30
  has('/ax/otp', /pasted code or auto-advance/); // 31
  has('/ax/otp', /resend has no cooldown/); // 32
  has('/ax/otp', /Wrong OTP shows no clear error/); // 33
  has('/ax/otp', /No limit on wrong OTP/); // 34
  has('/ax/otp', /Expired OTP is accepted/); // 35
  has('/ax/login', /blocks paste/); has('/ax/login', /show\/hide/); has('/ax/login', /current-password/); // 36
  has('/ax/account', /cacheable/); // 37
  has('/ax/account', /loses the return URL/); // 38
  has('/ax/login', /Remember me/); // 39
  assert.ok(!r.findings.some((f) => /Logout does not end|without a session|Wrong OTP is accepted/.test(f.title)), 'no false S1s');
  assert.equal(r.status, 'FAILED');
});

test('web.authux: the good flow (/ax-ok) has no findings and passes every live check', async () => {
  resetAuthux();
  const r = await run({ runDir, baseUrl: base, config: cfg('/ax-ok') });
  assert.deepEqual(r.findings.map((f) => `${f.route} ${f.title}`), []);
  const st = Object.fromEntries(r.tests.map((t) => [t.id, t.status]));
  for (const id of ['otp.expired', 'otp.wrong', 'otp.limit', 'session.remember', 'session.logout', 'session.expiry']) assert.equal(st[`web.authux.${id}`], 'PASSED', id);
});

test('web.authux without roles: static checks only, live checks NOT_TESTED with a reason', async () => {
  resetAuthux();
  const r = await run({ runDir, baseUrl: base, config: cfg('/ax', false) });
  const live = r.tests.filter((t) => /\.(otp|session)\./.test(t.id));
  assert.equal(live.length, 6);
  for (const t of live) { assert.equal(t.status, 'NOT_TESTED'); assert.match(t.message, /config\.roles/); }
  assert.ok(r.findings.some((f) => /blocks paste/.test(f.title)));
  assert.ok(!r.findings.some((f) => /Expired|No limit|Remember|return URL|cacheable/.test(f.title)));
});

test('web.authux: a live block that throws is BLOCKED and keeps the static findings; redirects are not re-reported', async () => {
  resetAuthux();
  const c = cfg('/ax'); c.authux.otpUrl = '/ax/account'; c.routes.push('/ax/account'); // no session -> login page, no OTP input
  const r = await run({ runDir, baseUrl: base, config: c });
  for (const id of ['otp.expired', 'otp.wrong', 'otp.limit']) assert.equal(r.tests.find((t) => t.id === `web.authux.${id}`)?.status, 'BLOCKED', id);
  assert.equal(r.findings.filter((f) => /blocks paste/.test(f.title)).length, 1);
  assert.ok(r.findings.every((f) => f.route !== '/ax/account' || /cacheable|return URL/.test(f.title)));
});
