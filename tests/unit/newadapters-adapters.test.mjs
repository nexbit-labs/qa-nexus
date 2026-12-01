import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { start as startApi } from '../fixtures/newadapters/api-server.mjs';
import { start as startUi } from '../fixtures/newadapters/ui-server.mjs';
import { run as schemathesis } from '../../adapters/api/schemathesis.mjs';
import { run as promptfoo } from '../../adapters/ai/promptfoo.mjs';
import { run as faker } from '../../adapters/data/faker.mjs';
import { run as i18n } from '../../adapters/content/i18n.mjs';

const fx = resolve('tests/fixtures/newadapters');
let tmp, runDir, api, ui, hasFaker = true, hasPw = true, hasUv = true;
const saved = {};
before(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'qa-newad-')); runDir = join(tmp, 'run'); mkdirSync(runDir, { recursive: true });
  api = await startApi(); ui = await startUi();
  try { await import('@faker-js/faker'); } catch { hasFaker = false; }
  try { await import('playwright'); } catch { hasPw = false; }
  for (const k of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY', 'AZURE_OPENAI_API_KEY', 'MISTRAL_API_KEY', 'COHERE_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'AWS_ACCESS_KEY_ID']) { saved[k] = process.env[k]; delete process.env[k]; }
});
after(() => { api?.close(); ui?.close(); rmSync(tmp, { recursive: true, force: true }); for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v; });

test('schemathesis: detects schema violation; non-local host skipped', async (t) => {
  const r = await schemathesis({ runDir, baseUrl: api.url, config: { allowedHosts: [] } });
  if (r.status === 'BLOCKED') { assert.match(r.blocker, /uv/); return t.skip('uv not installed'); }
  assert.equal(r.status, 'FAILED');
  const f = r.findings.find((x) => /items/.test(x.route) && /schema/i.test(x.title));
  assert.ok(f, JSON.stringify(r.findings.map((x) => x.title)));
  assert.equal(f.classification, 'CONFIRMED_DEFECT'); assert.match(f.actual, /name/);
  assert.ok(r.tests.some((x) => x.id.includes('/ok')));
  const away = await schemathesis({ runDir, baseUrl: 'http://example.com', config: { allowedHosts: [] } });
  assert.equal(away.status, 'SKIPPED');
});

test('promptfoo: BLOCKED without provider key, runs only the user config; failures become findings', async () => {
  const cfg = join(fx, 'promptfooconfig.yaml');
  const blocked = await promptfoo({ runDir, target: fx, config: { ai: { config: cfg, cmd: ['node', join(fx, 'fake-promptfoo.mjs')] } } });
  assert.equal(blocked.status, 'BLOCKED'); assert.match(blocked.blocker, /provider key/);
  const none = await promptfoo({ runDir, target: tmp, config: {} });
  assert.equal(none.status, 'SKIPPED');
  process.env.OPENAI_API_KEY = 'test-key-not-real';
  try {
    const r = await promptfoo({ runDir, target: fx, config: { ai: { cmd: ['node', join(fx, 'fake-promptfoo.mjs')] } } });
    assert.equal(r.status, 'FAILED'); assert.equal(r.tests.length, 3);
    assert.equal(r.findings.length, 2);
    assert.equal(r.findings.find((f) => /injection/.test(f.title)).category, 'security');
    assert.ok(!JSON.stringify(r).includes('sk-abcdefghijklmnop'), 'secret redacted');
    const miss = await promptfoo({ runDir, target: fx, config: { ai: { cmd: ['definitely-not-a-binary-xyz'] } } });
    assert.equal(miss.status, 'BLOCKED'); assert.match(miss.blocker, /not installed: npm install/);
  } finally { delete process.env.OPENAI_API_KEY; }
});

test('faker: seeded output is deterministic, has cleanup manifest; seed changes output', async (t) => {
  const mk = () => { const d = mkdtempSync(join(tmp, 'f-')); return d; };
  const [a, b, c] = [mk(), mk(), mk()];
  const ra = await faker({ runDir: a, config: { data: { seed: 7 } } });
  if (!hasFaker) { assert.equal(ra.status, 'BLOCKED'); assert.match(ra.blocker, /npm install -D @faker-js\/faker/); return t.skip('faker not installed'); }
  await faker({ runDir: b, config: { data: { seed: 7 } } }); await faker({ runDir: c, config: { data: { seed: 8 } } });
  const rd = (d, f) => readFileSync(join(d, 'data', f), 'utf8');
  assert.equal(ra.status, 'PASSED');
  assert.equal(rd(a, 'synthetic.json'), rd(b, 'synthetic.json'));
  assert.notEqual(rd(a, 'synthetic.json'), rd(c, 'synthetic.json'));
  const man = JSON.parse(rd(a, 'cleanup.json')), data = JSON.parse(rd(a, 'synthetic.json')).data;
  assert.equal(man.records.length, data.user.length + data.address.length);
  assert.ok(data.user.every((u) => u.email.endsWith('@example.test')));
});

test('i18n: missing, untranslated and unused keys; raw keys in crawled text', async () => {
  const run1 = join(tmp, 'i18n-run'); mkdirSync(join(run1, 'evidence', 'web'), { recursive: true });
  writeFileSync(join(run1, 'evidence', 'web', 'strings.json'), JSON.stringify({ '/cart': ['Your cart', 'cart.empty'] }));
  const r = await i18n({ runDir: run1, target: join(fx, 'i18n-app'), config: { i18n: { pseudo: false } } });
  assert.equal(r.status, 'FAILED');
  const by = (re) => r.findings.find((f) => re.test(f.title));
  assert.match(by(/missing 2 translation/).actual, /cart\.empty.*legacy\.banner/);
  assert.match(by(/identical/).actual, /nav\.about/);
  assert.match(by(/never referenced/).actual, /legacy\.banner/);
  assert.match(by(/Raw translation key/).actual, /cart\.empty/);
});

test('i18n: pseudo-locale 1.4x overflow found on clipped label, not on flowing text', async (t) => {
  if (!hasPw) return t.skip('playwright not installed');
  const r = await i18n({ runDir, baseUrl: ui.url, target: tmp, config: { routes: ['/', '/ok'], i18n: {} } });
  const ps = r.tests.filter((x) => x.id.startsWith('i18n.pseudo'));
  if (ps.some((x) => x.status === 'BLOCKED')) return t.skip('chromium unavailable');
  assert.equal(ps.find((x) => x.id.endsWith('.index')).status, 'FAILED');
  assert.equal(ps.find((x) => x.id.endsWith('.ok')).status, 'PASSED');
  assert.ok(r.findings.some((f) => f.route === '/' && /1\.4x/.test(f.title)));
});
