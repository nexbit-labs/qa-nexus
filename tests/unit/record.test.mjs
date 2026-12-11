import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { server } from '../fixtures/app/server.mjs';
import { convert, save, record } from '../../adapters/web/record.mjs';
import { validate, writeTest } from '../../adapters/web/write-test.mjs';
import { run as runReg } from '../../adapters/web/run-regression.mjs';

const SAMPLE = readFileSync(new URL('../fixtures/recorder/signup.codegen.js', import.meta.url), 'utf8');
const REAL = 'priya.sharma1987@gmail.com';
let base;
const tgts = [];
const newTarget = () => { const d = mkdtempSync(join(process.cwd(), 'tests', 'fixtures', 'rec-tgt-')); tgts.push(d); return d; }; // under the repo so playwright resolves
before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); for (const d of tgts) rmSync(d, { recursive: true, force: true }); });
const pwReady = async () => { try { const pw = await import('playwright'); return existsSync(pw.chromium.executablePath()); } catch { return false; } };

test('record: codegen sample -> role/label step list, personal data replaced and warned', () => {
  const { spec, warnings, origin } = convert(SAMPLE, { name: 'recorded sign up' });
  assert.equal(origin, 'http://localhost:4599');
  assert.deepEqual(spec.steps, [
    { action: 'goto', url: '/' },
    { action: 'expect', role: 'heading', name: 'Welcome to Fixture Shop', state: 'visible' },
    { action: 'click', role: 'link', name: 'Sign up' },
    { action: 'expect', role: 'heading', name: 'Create account', state: 'visible' },
    { action: 'fill', role: 'textbox', name: 'Email', value: { synthetic: 'email' } }, // focus click before the fill dropped
    { action: 'click', role: 'button', name: 'Join' },
    { action: 'expect', text: '"ok":true', state: 'visible' },
  ]);
  assert.deepEqual(validate(spec), []);
  assert.equal(warnings.length, 1); assert.match(warnings[0], /step 5 \(fill\): typed value looked like a real email; replaced with \{"synthetic": "email"\}/);
  assert.ok(!JSON.stringify({ spec, warnings }).includes(REAL), 'the typed address never reaches the output');
});

test('record: typed personal data never comes back through an assertion, locator or unconverted line', () => {
  const card = '4242 4242 4242 4242', src = SAMPLE.replace("await page.getByRole('button', { name: 'Join' }).click();", [
    `await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue('${REAL}');`,
    `await page.getByText('${REAL}').click();`,
    `await page.locator('iframe[name="pay"]').contentFrame().getByLabel('Card number').fill('${card}');`,
    "await page.getByLabel('Card type').selectOption('Visa');",
    "await page.getByRole('button', { name: 'Join' }).click();",
  ].join('\n'));
  const { spec, warnings } = convert(src, { name: 'leaky' });
  assert.match(spec.steps[5].note, /assertion repeats typed personal data/); assert.match(spec.steps[6].note, /locator repeats typed personal data/);
  assert.match(spec.steps[7].note, /contentFrame\(\)\.getByLabel\('Card number'\)\.fill\('<redacted>'\)/);
  assert.deepEqual(spec.steps[8], { action: 'select', label: 'Card type', value: 'Visa' }, 'select is not a secret field');
  const tgt = newTarget(), r = save({ target: tgt, source: src, name: 'leaky' }), disk = readFileSync(r.stepsFile, 'utf8');
  assert.ok(!r.file, 'spec not written while steps need fixing');
  for (const v of [REAL, card]) assert.ok(!JSON.stringify({ spec, warnings, r }).includes(v) && !disk.includes(v), `${v} leaked`);
});

test('record: brittle CSS/XPath/nth and unknown lines are flagged and block the spec', () => {
  const src = [
    "await page.goto('http://localhost:4599/');",
    `await page.locator('input[name="q"]').fill('widgets');`,
    "await page.getByRole('button', { name: 'Save' }).nth(2).click();",
    "await page.locator('xpath=//nav/a').click();",
    "await page.getByLabel('Password').fill('hunter2');",
    "await page.getByLabel('Phone').fill('+1 (555) 010-0199');",
    "await page.mouse.wheel(0, 100);",
    "await expect(page).toHaveURL('http://localhost:4599/about');",
  ].join('\n');
  const { spec, warnings } = convert(src);
  assert.deepEqual(spec.steps[1], { action: 'fill', css: 'input[name="q"]', value: 'widgets', note: 'BRITTLE: recorded CSS "input[name="q"]"; replace with role+name, label, placeholder or testId' });
  assert.equal(spec.steps[2].nth, 'nth(2)'); assert.equal(spec.steps[3].xpath, 'xpath=//nav/a');
  assert.deepEqual(spec.steps[4].value, { synthetic: 'password' }); assert.deepEqual(spec.steps[5].value, { synthetic: 'phone' });
  assert.equal(spec.steps[6].action, 'unsupported'); assert.deepEqual(spec.steps[7], { action: 'expectUrl', path: '/about' });
  for (const re of [/step 2 \(fill\): BRITTLE/, /step 3 \(click\): BRITTLE: recorded position nth\(2\)/, /step 4 \(click\): BRITTLE: recorded XPath/, /step 7: not converted/]) assert.ok(warnings.some((w) => re.test(w)), re);
  const errs = validate(spec);
  for (const re of [/step 2 \(fill\): unknown or not allowed key "css"/, /step 3 \(click\): unknown or not allowed key "nth"/, /step 7 \(unsupported\): action must be one of/]) assert.ok(errs.some((e) => re.test(e)), `${re}\n${errs.join('\n')}`);
  const tgt = newTarget(), r = save({ target: tgt, source: src, name: 'brittle' });
  assert.ok(!r.file && r.errors.length && existsSync(r.stepsFile), 'steps saved for fixing, spec not written');
  assert.ok(!existsSync(join(tgt, '.qa-nexus', 'tests', 'brittle.spec.mjs')));
});

test('record: refuses a host outside allowedHosts, both live and from a saved recording', () => {
  const tgt = newTarget();
  let launched = false;
  const run = () => { launched = true; return { status: 0 }; };
  assert.throws(() => record({ target: tgt, baseUrl: 'https://prod.example.org', run }), /refusing to record https:\/\/prod\.example\.org: host prod\.example\.org not in allowedHosts/);
  assert.throws(() => record({ target: tgt, baseUrl: 'file:///etc/passwd', run }), /needs an http\(s\) base URL/);
  assert.throws(() => record({ target: tgt, baseUrl: undefined, run }), /needs an http\(s\) base URL/);
  assert.equal(launched, false, 'codegen never starts for a refused host');
  const r = save({ target: tgt, source: SAMPLE.replaceAll('http://localhost:4599', 'https://prod.example.org'), name: 'prod' });
  assert.match(r.errors[0], /recorded on https:\/\/prod\.example\.org: host prod\.example\.org not in allowedHosts/); assert.ok(!r.file);
  const off = save({ target: tgt, source: `${SAMPLE}\nawait page.goto('https://www.google.com/');`, name: 'offsite' });
  assert.ok(off.errors.some((e) => /https:\/\/www\.google\.com\/: host www\.google\.com not in allowedHosts/.test(e)));
});

test('record: launches the pinned playwright codegen and deletes the raw recording', async (t) => {
  if (!(await pwReady())) return t.skip('playwright or chromium not installed');
  const tgt = newTarget();
  let call;
  const run = (bin, args) => { call = { bin, args }; writeFileSync(args[args.indexOf('--output') + 1], SAMPLE); return { status: 0 }; }; // stands in for the person recording
  const r = record({ target: tgt, baseUrl: base, name: 'launched', run });
  assert.equal(call.bin, process.execPath);
  assert.match(call.args[0], /playwright[/\\]cli\.js$/); assert.deepEqual(call.args.slice(1, 4), ['codegen', '--target', 'playwright-test']); assert.equal(call.args.at(-1), base);
  assert.ok(r.file && r.file.endsWith(join('.qa-nexus', 'tests', 'launched.spec.mjs')), JSON.stringify(r));
  assert.ok(!existsSync(dirname(call.args[call.args.indexOf('--output') + 1])), 'temp recording removed');
  assert.throws(() => record({ target: tgt, baseUrl: base, run: () => ({ status: 0 }) }), /codegen closed without recording/);
});

test('record: converted recording runs green through the regression runner; a broken locator is healed and logged', async (t) => {
  if (!(await pwReady())) return t.skip('playwright or chromium not installed');
  const tgt = newTarget(), cfg = { regression: { dir: 'tests' } };
  const r = save({ target: tgt, source: SAMPLE, name: 'recorded sign up', baseUrl: base });
  assert.deepEqual(r.errors, []);
  const src = readFileSync(r.file, 'utf8');
  assert.match(src, /getByRole\("textbox", \{ name: "Email" \}\)\.first\(\)\.fill\(data\.email\)/); assert.ok(!src.includes(REAL));
  const ok = await runReg({ runDir: join(tgt, '.qa-nexus', 'tests', '.run'), baseUrl: base, target: tgt, config: cfg });
  assert.equal(ok.status, 'PASSED', `${ok.blocker ?? ''} ${JSON.stringify(ok.tests)}`); assert.ok(!ok.tests[0].healed);

  // The app's "Create account" heading is no longer what was recorded (role changed): only the locator may change.
  const tgt2 = newTarget(), spec = convert(SAMPLE, { name: 'recorded sign up' }).spec;
  spec.steps[3] = { action: 'expect', role: 'link', name: 'Create account', state: 'visible' };
  const w = writeTest({ target: tgt2, spec, baseUrl: base }), orig = readFileSync(w.file, 'utf8');
  const h = await runReg({ runDir: join(w.dir, '.run'), baseUrl: base, target: tgt2, config: cfg });
  assert.equal(h.tests[0].healed, true, JSON.stringify(h.tests));
  const f = h.findings.find((x) => x.title.startsWith('Selector healed'));
  assert.ok(f, JSON.stringify(h.findings));
  assert.equal(f.expected, 'page.getByRole("link", { name: "Create account" }).first()');
  assert.match(f.actual, /"Create account"/); assert.match(f.description, /passes the unchanged assertion .*Spec NOT rewritten/);
  assert.equal(readFileSync(w.file, 'utf8'), orig, 'spec untouched without --accept-heals');
  const logged = JSON.parse(readFileSync(join(w.dir, '.run', 'results', 'web.run-regression.json'), 'utf8'));
  assert.ok(logged.findings.some((x) => x.title.startsWith('Selector healed') && x.expected === f.expected), 'heal logged in the run results');
});

test('record CLI --from: saves a recording; brittle steps exit non-zero with the reasons', () => {
  const tgt = newTarget(), f = join(tgt, 'rec.js');
  writeFileSync(f, SAMPLE);
  const ok = spawnSync(process.execPath, ['bin/qa-nexus.mjs', 'record', '--from', f, '--name', 'cli sign up', '--target', tgt], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /warning: step 5 \(fill\): typed value looked like a real email/); assert.match(ok.stdout, /wrote .*cli-sign-up\.spec\.mjs\nnext: qa-nexus write-test --steps .*cli-sign-up\.steps\.json --check/);
  writeFileSync(f, `${SAMPLE.replace("page.getByRole('button', { name: 'Join' })", `page.locator('form > button')`)}`);
  const bad = spawnSync(process.execPath, ['bin/qa-nexus.mjs', 'record', '--from', f, '--name', 'cli brittle', '--target', tgt], { encoding: 'utf8' });
  assert.equal(bad.status, 1); assert.match(bad.stdout, /spec NOT written; fix these steps[\s\S]*step 6 \(click\): unknown or not allowed key "css"/);
});
