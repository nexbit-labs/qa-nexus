import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyTarget, analyzeRepo, onboard, openapiToContracts, doctorFor, OnboardError, makeAsker } from '../../orchestrator/onboard.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'qan-onb-'));
const cfgOf = (r) => JSON.parse(readFileSync(join(r.target, '.qa-nexus/config.json'), 'utf8'));
const asker = (answers = []) => ({ interactive: true, ask: async () => answers.shift() ?? '' });
const NO = { yes: true, env: {} };

test('classify: url, github, repo, openapi, contracts, apk, flows', () => {
  const d = tmp();
  writeFileSync(join(d, 'oa.json'), '{"openapi":"3.0.0","paths":{}}');
  writeFileSync(join(d, 'c.json'), '{"endpoints":[]}');
  writeFileSync(join(d, 'a.apk'), 'x');
  mkdirSync(join(d, 'flows')); writeFileSync(join(d, 'flows/l.yaml'), 'appId: com.x\n---\n- launchApp');
  assert.equal(classifyTarget('http://localhost:3000').kind, 'url');
  assert.deepEqual(classifyTarget('https://github.com/acme/shop.git'), { kind: 'github', owner: 'acme', repo: 'shop', url: 'https://github.com/acme/shop.git' });
  assert.equal(classifyTarget(d).kind, 'repo');
  assert.equal(classifyTarget(join(d, 'oa.json')).kind, 'api');
  assert.equal(classifyTarget(join(d, 'c.json')).openapi, false);
  assert.equal(classifyTarget(join(d, 'a.apk')).kind, 'mobile');
  assert.equal(classifyTarget(join(d, 'flows')).kind, 'mobile');
  assert.throws(() => classifyTarget('/nope/nothing'), (e) => e instanceof OnboardError && /check the path/.test(e.fix));
  assert.throws(() => classifyTarget(''), OnboardError);
});

test('URL-only: remote host needs --authorize-host; --yes/--ci never authorize', async () => {
  await assert.rejects(onboard('https://staging.example.com', NO), (e) => /--authorize-host staging\.example\.com/.test(e.fix));
  await assert.rejects(onboard('https://staging.example.com', { ci: true, env: {} }), OnboardError);
  await assert.rejects(onboard('https://staging.example.com', { ...NO, authorizeHost: 'other.com' }), /does not match/);
  const r = await onboard('https://staging.example.com/app', { ...NO, authorizeHost: 'staging.example.com' });
  assert.equal(r.baseUrl, 'https://staging.example.com');
  assert.deepEqual(cfgOf(r).allowedHosts, ['staging.example.com']);
  assert.equal(r.profile, 'url-probe');
  r.cleanup();
  const env = await onboard('https://staging.example.com', { yes: true, env: { QA_NEXUS_AUTHORIZE_HOST: 'staging.example.com' } });
  env.cleanup();
});

test('URL-only: interactive confirm yes/no; localhost needs no confirm', async () => {
  const yes = await onboard('https://x.example.org', { asker: asker(['y']) });
  yes.cleanup();
  await assert.rejects(onboard('https://x.example.org', { asker: asker(['n']) }), /not authorized/);
  const local = await onboard('http://localhost:3000', NO);
  assert.equal(local.baseUrl, 'http://localhost:3000');
  local.cleanup();
});

test('repo: detects start command + baseUrl, never starts, reports app down', async () => {
  const d = tmp();
  writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '5' } }));
  const r = await onboard(d, { ...NO, probe: async () => false });
  assert.equal(r.baseUrl, 'http://localhost:5173');
  assert.equal(r.startCommand, 'npm run dev');
  assert.equal(r.appDown, true);
  assert.match(r.notes.join('\n'), /npm run dev/);
  assert.equal(r.profile, 'standard');
  assert.equal(cfgOf({ target: d }).baseUrl, 'http://localhost:5173');
});

test('repo without a detectable app: static only, non-interactive never prompts', async () => {
  const d = tmp();
  writeFileSync(join(d, 'main.py'), 'print(1)');
  const r = await onboard(d, NO);
  assert.equal(r.baseUrl, null);
  assert.equal(r.profile, 'quick');
  assert.match(r.notes.join('\n'), /static checks only/);
  const asked = await onboard(d, { asker: asker(['http://localhost:9000']), probe: async () => true });
  assert.equal(asked.baseUrl, 'http://localhost:9000');
});

test('multi-service: docker-compose services each get a baseUrl; packages too', () => {
  const d = tmp();
  writeFileSync(join(d, 'docker-compose.yml'), 'services:\n  web:\n    build: ./web\n    ports:\n      - "3000:3000"\n  api:\n    image: x\n    ports:\n      - "8080:80"\n  db:\n    image: postgres\n');
  const a = analyzeRepo(d);
  assert.deepEqual(a.services.map((s) => [s.name, s.baseUrl]), [['web', 'http://localhost:3000'], ['api', 'http://localhost:8080'], ['db', null]]);
  assert.equal(a.baseUrl, 'http://localhost:3000');
  assert.equal(a.startCommand, 'docker compose up');

  const m = tmp();
  for (const [n, dep] of [['web', 'next'], ['server', 'express']]) {
    mkdirSync(join(m, 'apps', n), { recursive: true });
    writeFileSync(join(m, 'apps', n, 'package.json'), JSON.stringify({ scripts: { dev: 'x' }, dependencies: { [dep]: '1' } }));
  }
  mkdirSync(join(m, 'packages/lib'), { recursive: true }); writeFileSync(join(m, 'packages/lib/package.json'), '{}');
  const b = analyzeRepo(m);
  assert.deepEqual(b.services.map((s) => s.name).sort(), ['server', 'web']);
  assert.equal(b.startCommand, 'cd apps/web && npm run dev');
});

test('multi-service repo: config gets the service list', async () => {
  const d = tmp();
  writeFileSync(join(d, 'docker-compose.yml'), 'services:\n  web:\n    ports:\n      - "3000:3000"\n  api:\n    ports:\n      - "4000:4000"\n');
  const r = await onboard(d, { ...NO, probe: async () => true });
  assert.deepEqual(cfgOf(r).services.map((s) => s.baseUrl), ['http://localhost:3000', 'http://localhost:4000']);
  assert.match(r.notes[0], /2 services/);
});

test('GitHub URL: clones via injected cloner, static profile, no baseUrl', async () => {
  let cloned;
  const r = await onboard('https://github.com/acme/shop', { ...NO, clone: async (c, dest) => { cloned = [c.owner, c.repo]; mkdirSync(dest, { recursive: true }); } });
  assert.deepEqual(cloned, ['acme', 'shop']);
  assert.equal(r.profile, 'static-scan');
  assert.equal(r.baseUrl, null);
  assert.deepEqual(cfgOf(r).profiles['static-scan'].adapters, ['security.static']);
  r.cleanup();
});

test('API-only: OpenAPI -> GET contracts, templated paths skipped; YAML gives a fix', async () => {
  const d = tmp();
  const spec = { openapi: '3.0.0', paths: { '/users': { get: { responses: { 200: {} } }, post: {} }, '/users/{id}': { get: { responses: { 200: {} } } } } };
  assert.deepEqual(openapiToContracts(spec).endpoints, [{ method: 'GET', path: '/users', status: 200, maxMs: 800 }]);
  writeFileSync(join(d, 'oa.json'), JSON.stringify(spec));
  const r = await onboard(join(d, 'oa.json'), { ...NO, baseUrl: 'http://localhost:4599' });
  assert.equal(r.profile, 'api');
  assert.equal(JSON.parse(readFileSync(join(r.target, '.qa-nexus/contracts.json'), 'utf8')).endpoints.length, 1);
  assert.match(r.notes[0], /1 templated/);
  writeFileSync(join(d, 'oa.yaml'), 'openapi: 3.0.0\n');
  await assert.rejects(onboard(join(d, 'oa.yaml'), NO), (e) => /swagger-cli/.test(e.fix));
});

test('mobile: apk and flows dir', async () => {
  const d = tmp();
  writeFileSync(join(d, 'a.apk'), 'x');
  const a = await onboard(join(d, 'a.apk'), NO);
  assert.equal(a.profile, 'mobile'); assert.equal(cfgOf(a).mobile.app, join(d, 'a.apk'));
  mkdirSync(join(d, 'flows')); writeFileSync(join(d, 'flows/l.yaml'), 'appId: com.x');
  const f = await onboard(join(d, 'flows'), NO);
  assert.ok(readFileSync(join(f.target, '.maestro/l.yaml'), 'utf8').includes('appId'));
});

test('makeAsker never prompts with --yes, --ci, CI env or no TTY', async () => {
  for (const o of [{ yes: true }, { ci: true }, { env: { CI: '1' } }, { input: { isTTY: false } }]) {
    const a = makeAsker({ input: { isTTY: true }, ...o });
    assert.equal(a.interactive, false);
    assert.equal(await a.ask('q?', 'dflt'), 'dflt');
  }
});

test('doctorFor: smoke needs playwright only; k6 only when a profile uses it', () => {
  const tools = [{ name: 'node', ok: true }, { name: 'playwright', ok: false, install: 'x' }, { name: 'k6', ok: false, install: 'brew install k6' }, { name: 'semgrep', ok: false, install: 'brew install semgrep' }];
  const s = doctorFor(['web.crawl', 'security.static'], tools);
  assert.deepEqual(s.required.map((t) => t.name), ['playwright']);
  assert.deepEqual(s.optional.map((t) => t.name), ['k6', 'semgrep']);
  assert.equal(s.ok, false);
  assert.equal(doctorFor(['api.contract'], tools).required.length, 0);
  assert.deepEqual(doctorFor(['performance.k6'], tools).required.map((t) => t.name), ['k6']);
});
