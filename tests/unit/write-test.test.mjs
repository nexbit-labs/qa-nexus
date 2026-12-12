import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { server } from '../fixtures/app/server.mjs';
import { validate, compile, writeTest } from '../../adapters/web/write-test.mjs';
import { run as runReg } from '../../adapters/web/run-regression.mjs';

let base, tgt;
const signup = () => ({
  name: 'sign up from home',
  steps: [
    { action: 'goto', url: '/' },
    { action: 'click', role: 'link', name: 'Sign up' },
    { action: 'expect', role: 'heading', name: 'Create account' },
    { action: 'fill', label: 'Email', value: { synthetic: 'email' } },
    { action: 'expect', label: 'Email', state: 'enabled' },
    { action: 'click', role: 'button', name: 'Join' },
    { action: 'expectUrl', path: '/api/signup' },
    { action: 'expect', text: '"ok":true' },
  ],
});
before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  tgt = mkdtempSync(join(process.cwd(), 'tests', 'fixtures', 'wt-tgt-')); // under the repo so `playwright/test` resolves
});
after(() => { server.close(); rmSync(tgt, { recursive: true, force: true }); });

const errsOf = (steps, extra = {}) => validate({ name: 'x', steps, ...extra });
const has = (errs, re) => assert.ok(errs.some((e) => re.test(e)), `expected ${re} in:\n${errs.join('\n')}`);

test('write-test: a bad step list is rejected with a clear, per-step message', () => {
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'click', css: '#join' }, { action: 'expect', role: 'heading', name: 'Hi' }]), /step 2 \(click\): unknown or not allowed key "css"/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'click', css: '#join' }, { action: 'expect', role: 'heading', name: 'Hi' }]), /step 2 \(click\): needs exactly one locator/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'click', role: 'button', name: 'Go' }]), /last step must be an assertion/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'click', role: 'button', name: 'Go' }]), /no assertion/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'expect', role: 'heading', name: 'Hi', not: 'true' }]), /assertions cannot be weakened/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'expect', role: 'heading', name: 'Hi', timeout: '1' }]), /assertions cannot be weakened/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'expect', role: 'buton', name: 'Hi' }]), /unknown ARIA role "buton"/);
  has(errsOf([{ action: 'goto', url: '/' }, { action: 'expect', role: 'button' }]), /needs an accessible "name"/);
  has(errsOf([{ action: 'drag' }]), /step 1 \(drag\): action must be one of/);
  has(errsOf([{ action: 'click', text: 'a' }, { action: 'expect', text: 'b' }]), /first step must be goto/);
  has(validate({ steps: [] }), /"name"/);
  assert.throws(() => compile({ name: 'x', steps: [{ action: 'goto', url: '/' }] }), /invalid step list:\n- /);
});

test('write-test: refuses hosts outside allowedHosts and keeps data synthetic', () => {
  const ok = { action: 'expect', role: 'heading', name: 'Hi' };
  has(errsOf([{ action: 'goto', url: 'https://www.google.com/' }, ok]), /step 1 \(goto\): https:\/\/www\.google\.com\/: /);
  has(errsOf([{ action: 'goto', url: '/' }, ok], { baseUrl: 'https://prod.example.org' }), /baseUrl https:\/\/prod\.example\.org: /);
  has(errsOf([{ action: 'goto', url: 'javascript:alert(1)' }, ok]), /must be a path starting with \/ or an http\(s\) URL/);
  assert.deepEqual(errsOf([{ action: 'goto', url: 'http://localhost:4599/' }, ok]), []);
  const fill = (o) => errsOf([{ action: 'goto', url: '/' }, { action: 'fill', ...o }, ok]);
  has(fill({ label: 'Email', value: 'jane.doe@gmail.com' }), /not synthetic/);
  assert.deepEqual(fill({ label: 'Email', value: 'someone@example.com' }), []);
  has(fill({ label: 'Password', value: 'hunter2' }), /secret-looking field/);
  assert.deepEqual(fill({ label: 'Password', value: { env: 'QA_ADMIN_PASSWORD' } }), []);
  has(fill({ label: 'Card', value: { synthetic: 'card' } }), /value object must be/);
  has(fill({ label: 'Notes', value: '4111 1111 1111 1111' }), /card or account number/);
  has(fill({ label: 'To', value: 'bob@example.com, jane@gmail.com' }), /not synthetic/);
  const noted = compile({ name: 'x', steps: [{ action: 'goto', url: '/', note: 'x\u2028process.exit(1)' }, ok] });
  assert.ok(!noted.split(/[\n\u2028\u2029]/).some((l) => l.trim().startsWith('process.exit')), noted);
  // strings can never escape into code
  const src = compile({ name: 'x', steps: [{ action: 'goto', url: '/' }, { action: 'expect', text: '"); process.exit(1); ("' }] });
  assert.match(src, /getByText\("\\"\); process\.exit\(1\); \(\\""\)/);
  const env = compile({ name: 'x', steps: [{ action: 'goto', url: '/' }, { action: 'fill', label: 'Password', value: { env: 'QA_PW' } }, ok] });
  assert.match(env, /process\.env\["QA_PW"\]/);
});

test('write-test: output only under .qa-nexus/tests unless policy allows; deterministic spec', () => {
  const spec = signup();
  assert.equal(compile(spec), compile(structuredClone(spec)), 'same steps -> byte-identical spec');
  assert.throws(() => writeTest({ target: tgt, spec, out: 'src/signup.spec.mjs' }), /refusing to write .*target source in AUDIT_ONLY/);
  assert.ok(!existsSync(join(tgt, 'src')));
  assert.throws(() => writeTest({ target: tgt, spec, baseUrl: 'https://prod.example.org' }), /refusing base URL https:\/\/prod\.example\.org/);
});

test('write-test: fixture sign-up steps -> spec that the regression runner runs green', async (t) => {
  let pw;
  try { pw = await import('playwright'); } catch { /* missing */ }
  if (!pw || !existsSync(pw.chromium.executablePath())) return t.skip('playwright or chromium not installed');
  const w = writeTest({ target: tgt, spec: signup(), baseUrl: base });
  assert.equal(w.file, join(tgt, '.qa-nexus', 'tests', 'sign-up-from-home.spec.mjs'));
  const src = readFileSync(w.file, 'utf8');
  assert.match(src, /getByRole\("link", \{ name: "Sign up" \}\)/);
  assert.match(src, /data\.email/); assert.match(src, /@example\.test/);
  assert.ok(existsSync(join(w.dir, 'sign-up-from-home.steps.json')));
  const runDir = join(w.dir, '.run');
  const r = await runReg({ runDir, baseUrl: base, target: tgt, config: { regression: { dir: 'tests' } } });
  assert.equal(r.status, 'PASSED', `${r.blocker ?? ''} ${JSON.stringify(r.tests)}`);
  assert.equal(r.tests.length, 1); assert.ok(!r.tests[0].healed && !r.tests[0].flaky);

  // A real behaviour change fails (not healed, assertion untouched): expect the wrong heading text.
  const bad = signup(); bad.steps[2] = { action: 'expect', role: 'heading', name: 'Create account', contains: 'Delete account' };
  writeTest({ target: tgt, spec: bad, baseUrl: base });
  const r2 = await runReg({ runDir, baseUrl: base, target: tgt, config: { regression: { dir: 'tests' } } });
  assert.equal(r2.status, 'FAILED');
  assert.ok(r2.findings.some((f) => f.title.startsWith('Regression test failed') && f.route === '/'));
});

test('write-test CLI: --steps writes the spec; a bad list exits non-zero with the reasons', () => {
  const f = join(tgt, 'bad.steps.json');
  writeFileSync(f, JSON.stringify({ name: 'bad', steps: [{ action: 'goto', url: '/' }, { action: 'click', role: 'button', name: 'Go' }] }));
  const bad = spawnSync(process.execPath, ['bin/qa-nexus.mjs', 'write-test', '--steps', f, '--target', tgt], { encoding: 'utf8' });
  assert.equal(bad.status, 1); assert.match(bad.stderr, /invalid step list:[\s\S]*last step must be an assertion/);
  writeFileSync(f, JSON.stringify(signup()));
  const ok = spawnSync(process.execPath, ['bin/qa-nexus.mjs', 'write-test', '--steps', f, '--target', tgt], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /wrote .*\.qa-nexus\/tests\/sign-up-from-home\.spec\.mjs/);
});

test('write-test CLI --check: writes and runs the spec through the regression runner', async (t) => {
  let pw;
  try { pw = await import('playwright'); } catch { /* missing */ }
  if (!pw || !existsSync(pw.chromium.executablePath())) return t.skip('playwright or chromium not installed');
  rmSync(join(tgt, '.qa-nexus', 'tests'), { recursive: true, force: true }); // --check runs every spec in the folder
  const f = join(tgt, 'ok.steps.json'); writeFileSync(f, JSON.stringify(signup()));
  const r = await new Promise((res) => { // async: the fixture server lives in this process
    const p = spawn(process.execPath, ['bin/qa-nexus.mjs', 'write-test', '--steps', f, '--check', '--base-url', base, '--target', tgt]);
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => res({ code, out }));
  });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /\nPASSED\n  PASSED \/ sign up from home/);
});
