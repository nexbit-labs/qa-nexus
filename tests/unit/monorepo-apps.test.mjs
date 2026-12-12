import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createServer } from 'node:http';
import { discover } from '../../orchestrator/discover.mjs';
import { findExpoApps } from '../../orchestrator/expo.mjs';
import { appRuns } from '../../orchestrator/apps.mjs';
import { findOpenApi, contractsFromOpenApi } from '../../orchestrator/openapi.mjs';
import { routesOf } from '../../adapters/web/auth.mjs';
import { run as contract } from '../../adapters/api/contract.mjs';
import { SKIP_PATH } from '../../adapters/security/static.mjs';
import { collapseFindings, specFor } from '../../adapters/api/schemathesis.mjs';
import { finding } from '../../adapters/lib.mjs';
import { planTasks } from '../../orchestrator/router.mjs';
import { findLocaleDirs } from '../../orchestrator/locales.mjs';
import { detectCapabilities } from '../../orchestrator/profiles.mjs';
import { run as i18n } from '../../adapters/content/i18n.mjs';
import { flowPlan, bundleHosts, failText } from '../../adapters/mobile/maestro.mjs';

const repo = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'qan-m-'));
  for (const [p, c] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), c); }
  return root;
};

test('discover: generated build output and assets do not exhaust the file cap', () => {
  const files = { 'package.json': JSON.stringify({ dependencies: { next: '15' } }), 'apps/web/app/page.tsx': 'export default () => null', 'apps/web/next.config.ts': '' };
  files['apps/mobile/build-sim/server.js'] = "app.get('/hidden', h)";
  for (let i = 0; i < 20; i++) files[`apps/web/public/img${i}.png`] = 'x';
  const inv = discover(repo(files));
  assert.ok(inv.items.some((i) => i.type === 'route' && i.name === '/'));
  assert.ok(!inv.items.some((i) => i.name.includes('hidden')));
});

test('findExpoApps reads names, bundle ids and .maestro flows; discover reports them', () => {
  const root = repo({
    'package.json': '{}',
    'apps/resident/app.json': JSON.stringify({ expo: { name: 'Res', ios: { bundleIdentifier: 'com.x.res' }, android: { package: 'com.x.res' } } }),
    'apps/resident/.maestro/sign-in.yaml': 'appId: com.x.res',
    'apps/owner/app.json': JSON.stringify({ expo: { slug: 'own' } }),
    'apps/web/app.json': JSON.stringify({ name: 'not expo' }),
  });
  const apps = findExpoApps(root);
  assert.deepEqual(apps.map((a) => [a.dir, a.name, a.ios, a.flowsDir]), [['apps/owner', 'own', null, null], ['apps/resident', 'Res', 'com.x.res', 'apps/resident/.maestro']]);
  assert.equal(discover(root).mobileApps.length, 2);
});

test('appRuns: first web app by default, named app, all, api app becomes apiUrl', () => {
  const cfg = { baseUrl: 'http://old', apps: [{ name: 'site', baseUrl: 'http://a' }, { name: 'console', baseUrl: 'http://b' }, { name: 'api', baseUrl: 'http://c', kind: 'api' }] };
  assert.deepEqual(appRuns(cfg).map((r) => [r.name, r.cfg.baseUrl, r.cfg.apiUrl]), [['site', 'http://a', 'http://c']]);
  assert.deepEqual(appRuns(cfg, 'all').map((r) => r.name), ['site', 'console']);
  assert.equal(appRuns({ apps: [{ name: 'a', baseUrl: 'http://a', dir: 'apps/a' }] })[0].cfg.appDir, 'apps/a');
  assert.deepEqual(appRuns(cfg, 'api').map((r) => [r.cfg.baseUrl, r.cfg.apiUrl]), [['http://c', 'http://c']]);
  assert.throws(() => appRuns(cfg, 'nope'), /no such app \(have: site, console, api\)/);
  assert.deepEqual(appRuns({ baseUrl: 'http://x' })[0], { name: null, cfg: { baseUrl: 'http://x' } });
  assert.throws(() => appRuns({}, 'x'), /config\.apps is empty/);
});

const doc = {
  openapi: '3.0.0', security: [],
  paths: {
    '/v1/public/ads': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Ad' } } } } } } } },
    '/v1/me': { get: { security: [{ bearer: [] }], responses: { 200: {} } } },
    '/v1/receipt': { get: { parameters: [{ name: 't', in: 'query', required: true }], responses: { 200: {} } } },
    '/v1/pgs/{id}': { get: { responses: { 200: {} } } },
    '/v1/pgs': { post: { responses: { 201: {} } } },
    '/v1/old': { get: { deprecated: true, responses: { 200: {} } } },
    '/v1/webhooks/whatsapp': { get: { responses: { 200: {} } } },
    '/v1/public/search': { get: { parameters: [{ name: 'lat', in: 'query' }], responses: { 200: {} } } },
  },
  components: { schemas: { Ad: { required: ['id', 'title'] } } },
};

test('contractsFromOpenApi: safe GETs only; secured -> 401; public -> 2xx + required keys', () => {
  assert.deepEqual(contractsFromOpenApi(doc), [
    { method: 'GET', path: '/v1/public/ads', status: 200, derived: true, keys: ['id', 'title'] },
    { method: 'GET', path: '/v1/me', status: 401, derived: true },
    { method: 'GET', path: '/v1/public/search', status: 200, derived: true },
  ]);
});

const api = () => new Promise((res) => {
  const s = createServer((q, r) => {
    const j = (c, b) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(b)); };
    if (q.url === '/docs-json') return j(200, doc);
    if (q.url === '/v1/public/ads') return j(200, [{ id: 1 }]); // missing "title"
    if (q.url === '/v1/me') return j(200, {}); // should be 401
    if (q.url === '/v1/public/search') return j(422, { code: 'VALIDATION', message: 'Give a location' }); // input the spec does not declare
    j(404, {});
  }).listen(0, '127.0.0.1', () => res({ s, url: `http://127.0.0.1:${s.address().port}` }));
});

test('findOpenApi probes NestJS /docs-json; contract adapter derives checks from it and flags the broken endpoints', async () => {
  const { s, url } = await api();
  const t = repo({ 'package.json': '{}' });
  const config = { allowedHosts: ['127.0.0.1'], rateLimit: { rps: 1000, burst: 1000 }, timeouts: { pageMs: 5000 }, apiUrl: url };
  try {
    const f = await findOpenApi({ target: t, config, baseUrl: 'http://127.0.0.1:1' });
    assert.equal(f.source, `${url}/docs-json`);
    const runDir = join(t, '.qa-nexus', 'runs', 'r1'); mkdirSync(runDir, { recursive: true });
    const r = await contract({ runDir, target: t, baseUrl: 'http://127.0.0.1:1', config });
    const titles = r.findings.map((x) => x.title).sort();
    assert.deepEqual(titles, ['GET /v1/me: accessible without authentication', 'GET /v1/public/ads: missing keys title', 'GET /v1/public/search: server requires input the OpenAPI document does not declare']);
    const gap = r.findings.find((x) => x.title.includes('/v1/public/search'));
    assert.deepEqual([gap.severity, gap.classification], ['S3', 'SUSPECTED_DEFECT']);
  } finally { s.close(); }
});

test('findOpenApi: repo file (packages/contracts/openapi.json) wins over URLs; none -> null', async () => {
  const t = repo({ 'packages/contracts/openapi.json': JSON.stringify(doc) });
  assert.match((await findOpenApi({ target: t, config: {} })).source, /packages[\\/]contracts[\\/]openapi\.json$/);
  assert.equal(await findOpenApi({ target: repo({ 'a.txt': '' }), config: {} }), null);
});

test('a configured YAML spec is not overridden by a discovered JSON one', async () => {
  const t = repo({ 'api/openapi.yaml': 'openapi: 3.0.0', 'packages/contracts/openapi.json': JSON.stringify(doc) });
  const config = { schemathesis: { spec: 'api/openapi.yaml' } };
  assert.equal(await findOpenApi({ target: t, config }), null);
  assert.equal(await specFor({ target: t, config, baseUrl: 'http://127.0.0.1:1' }), join(t, 'api', 'openapi.yaml'));
  assert.equal(await specFor({ target: t, config: { openapi: 'https://x/spec.yaml' }, baseUrl: 'http://127.0.0.1:1' }), 'https://x/spec.yaml');
  assert.match(await specFor({ target: t, config: {}, baseUrl: 'http://127.0.0.1:1' }), /packages[\\/]contracts[\\/]openapi\.json$/);
});

test('schemathesis task runs when config.apiUrl is set even without a repo spec', () => {
  const st = (config) => planTasks('security', { platforms: ['web'], baseUrl: 'http://localhost:3010', config }).find((x) => x.id === 'api.schemathesis');
  assert.equal(st({}).status, 'SKIPPED');
  assert.equal(st({ apiUrl: 'http://localhost:4000' }).status, 'PENDING');
});

test('gitleaks skip pattern covers dependency and build dirs on both path styles, not source', () => {
  const re = new RegExp(SKIP_PATH);
  for (const p of ['node_modules/a/b.js', 'apps/x/node_modules/y', 'apps\\x\\build-sim\\f.js', 'ios/Pods/z', 'a/.next/b']) assert.ok(re.test(p), p);
  for (const p of ['src/build.ts', 'apps/x/building/f.js', 'src/modules/a.ts']) assert.ok(!re.test(p), p);
});

test('routesOf keeps to config.appDir; falls back to crawled pages when the repo has no static routes', () => {
  const t = repo({ 'x': '' });
  const runDir = join(t, 'run'); mkdirSync(join(runDir, 'results'), { recursive: true });
  writeFileSync(join(runDir, 'inventory.json'), JSON.stringify({ items: [{ type: 'route', name: '/a', source: 'apps/web/app/a/page.tsx:1' }, { type: 'route', name: '/login', source: 'apps/admin/src/App.tsx:3' }, { type: 'route', name: '/u/[id]', source: 'apps/web/app/u/[id]/page.tsx:1' }] }));
  assert.deepEqual(routesOf(runDir, { appDir: 'apps/web' }), ['/a']);
  assert.deepEqual(routesOf(runDir, {}), ['/a', '/login']);
  assert.deepEqual(routesOf(runDir, { appDir: 'apps/other' }), []);
  writeFileSync(join(runDir, 'results', 'web.crawl.json'), JSON.stringify({ meta: { inventory: [{ type: 'page', name: '/crawled' }, { type: 'link', name: '/x' }] } }));
  assert.deepEqual(routesOf(runDir, { appDir: 'apps/other' }), ['/crawled']);
});

test('schemathesis: the same failure on many operations collapses to one finding; a few stay separate', () => {
  const mk = (path, actual) => finding({ title: `GET ${path}: Undocumented status code`, category: 'api', route: path, actual, steps: ['send', `GET ${path}`] });
  const many = Array.from({ length: 8 }, (_, i) => mk(`/a${i}`, 'ST103: Received: 401'));
  const out = collapseFindings([...many, mk('/b', 'ST103: Received: 404'), mk('/c', 'ST103: Received: 404')]);
  assert.equal(out.length, 3);
  assert.match(out[0].title, /Undocumented status code \(8 operations\)/);
  assert.match(out[0].description, /GET \/a0.*GET \/a7/);
  assert.equal(out[0].route, null);
  assert.deepEqual(out.slice(1).map((f) => f.route), ['/b', '/c']);
});

test('spell: one finding per word across pages; spellAllow is case-insensitive', async () => {
  const { run: spell } = await import('../../adapters/content/spell.mjs');
  const t = repo({ 'x': '' });
  const runDir = join(t, 'run'); mkdirSync(join(runDir, 'evidence', 'web'), { recursive: true });
  writeFileSync(join(runDir, 'evidence', 'web', 'strings.json'), JSON.stringify({ '/': ['Welcome to Zzqxvnivasto home'], '/a': ['Zzqxvnivasto again', 'plus Qwzxbrand'], '/b': ['Zzqxvnivasto and Qwzxbrand'] }));
  const r = await spell({ runDir, config: { spellAllow: ['QWZXBRAND'] } });
  if (r.status === 'BLOCKED') return;
  assert.deepEqual(r.findings.map((f) => f.title), ['Possible misspelling "Zzqxvnivasto"']);
  assert.match(r.findings[0].description, /Also on 2 more page/);
  assert.equal(r.findings[0].pages, undefined);
});

test('i18n: each locale folder is its own set (monorepo apps), English-as-key dictionaries, required languages', async () => {
  const t = repo({
    'packages/m/src/guest/locales/hi.json': JSON.stringify({ 'Book a bed': 'बेड बुक करें', 'Pay {amount}': '{amount} भुगतान' }),
    'packages/m/src/guest/locales/kn.json': JSON.stringify({ 'Book a bed': 'ಬೆಡ್ ಬುಕ್' }),
    'packages/m/src/partner/locales/hi.json': JSON.stringify({ 'Rent due': 'किराया' }),
    'packages/m/src/partner/locales/te.json': JSON.stringify({ 'Rent due': 'అద్దె' }),
    'packages/m/src/partner/locales/kn.json': JSON.stringify({ 'Rent due': 'ಬಾಡಿಗೆ' }),
    'apps/x/build-sim/locales/fr.json': '{}',
    'apps/be/locales/hi.json': JSON.stringify({ hello: 'नमस्ते' }), 'apps/be/locales/email-ui.hi.json': JSON.stringify({ Paid: 'भुगतान' }),
    'apps/be/locales/kn.json': JSON.stringify({ hello: 'ನಮಸ್ಕಾರ' }), 'apps/be/locales/email-ui.kn.json': JSON.stringify({ Paid: 'ಪಾವತಿ' }),
    'src/a.ts': "t('Book a bed'); t('Pay {amount}'); t('Rent due')",
  });
  assert.deepEqual(findLocaleDirs(t), ['apps/be/locales', 'packages/m/src/guest/locales', 'packages/m/src/partner/locales']);
  assert.ok([...detectCapabilities(t)].includes('i18n'));
  const r = await i18n({ runDir: join(t, 'run'), target: t, config: { i18n: { pseudo: false, languages: ['en', 'hi', 'te', 'kn'] } } });
  const titles = r.findings.map((x) => x.title).sort();
  assert.deepEqual(titles, ['2 translation key(s) never referenced in source', 'Locale "packages/m/src/guest/locales:kn" is missing 1 translation key(s) present in "hi"', 'No "te" translation in apps/be/locales', 'No "te" translation in packages/m/src/guest/locales']);
  assert.equal(r.findings.find((x) => x.title.startsWith('No "te"')).classification, 'MISSING_FEATURE');
});

test('maestro flowPlan: config.yaml is not a flow; flowsOrder first; continueOnFailure false stops the app', () => {
  const t = repo({ 'm/config.yaml': 'executionOrder:\n  continueOnFailure: false\n  flowsOrder:\n    - sign-in\n    - book\n', 'm/book.yaml': '', 'm/sign-in.yaml': '', 'm/a-extra.yaml': '' });
  assert.deepEqual(flowPlan(join(t, 'm')), { flows: ['sign-in.yaml', 'book.yaml', 'a-extra.yaml'], stopOnFailure: true });
  assert.deepEqual(flowPlan(join(t, 'm'), ['book']).flows, ['book.yaml']);
});

test('maestro bundleHosts: finds API hosts in a Hermes string table, including run-together strings', () => {
  const t = 'e-search-corner-up-righttps://api.nivasto.com.android.voicemail.permission xx https://rt.nivasto.com.googleusercontent http://192.168.0.105:4000/v1 https://docs.swmansion.com/x';
  assert.deepEqual(bundleHosts(t).sort(), ['192.168.0.105:4000', 'api.nivasto.com', 'rt.nivasto.com']);
});

test('maestro failText: keeps whole failure lines, drops JVM warnings', () => {
  const out = 'Running flow\nAssertion is false: "Mobile number or email" is visible\n\n1/1 Flow Failed\n' + 'WARNING: sun.misc.Unsafe x\n'.repeat(20);
  assert.equal(failText(out), 'Running flow\nAssertion is false: "Mobile number or email" is visible\n1/1 Flow Failed');
});
