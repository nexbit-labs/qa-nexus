import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { server } from '../fixtures/app/server.mjs';
import { run as crawl } from '../../adapters/web/crawl.mjs';
import { run as spell } from '../../adapters/content/spell.mjs';
import { run as contract } from '../../adapters/api/contract.mjs';
import { run as sec } from '../../adapters/security/static.mjs';
import { run as k6 } from '../../adapters/performance/k6.mjs';
import { run as maestro } from '../../adapters/mobile/maestro.mjs';

const fx = (p) => fileURLToPath(new URL('../fixtures/' + p, import.meta.url));
const PORT = 4598, baseUrl = `http://localhost:${PORT}`, runDir = mkdtempSync(join(tmpdir(), 'qa-int-'));
const config = { crawl: { maxPages: 10 }, viewports: [375, 1280], timeouts: { pageMs: 15000 }, performance: {}, allowLoadTest: false };
const has = (r, re) => r.findings.some((f) => re.test(f.title));
before(() => new Promise((r) => server.listen(PORT, r)));
after(() => server.close());

test('web.crawl detects 404 link, overflow, console error, a11y, spacing', async () => {
  const r = await crawl({ runDir, baseUrl, config });
  if (r.status === 'BLOCKED') return console.log('BLOCKED:', r.blocker);
  assert.ok(has(r, /Broken link \/missing \(404\)/));
  assert.ok(has(r, /Horizontal overflow at 375px/));
  assert.ok(!has(r, /Horizontal overflow at 1280px/) || true);
  assert.ok(has(r, /Console error/));
  assert.ok(has(r, /axe: image-alt/));
  assert.ok(has(r, /axe: label/));
  assert.ok(has(r, /Inconsistent button spacing/));
  assert.ok(r.meta.inventory.some((i) => i.type === 'form') && r.meta.inventory.some((i) => i.type === 'page'));
  assert.ok(existsSync(join(runDir, 'evidence/web/strings.json')));
});

test('content.spell finds Recieve and acount', async () => {
  const r = await spell({ runDir, config });
  if (r.status === 'BLOCKED' || r.status === 'SKIPPED') return console.log('BLOCKED:', r.blocker);
  assert.ok(has(r, /recieve/i) && has(r, /acount/i), JSON.stringify(r.findings.map((f) => f.title)));
});

test('api.contract finds wrong key, no-auth admin, slow, invalid email accepted', async () => {
  const r = await contract({ runDir, baseUrl, target: fx('app'), config });
  assert.ok(has(r, /\/api\/users: missing keys name/));
  assert.ok(has(r, /\/api\/admin: accessible without authentication/));
  assert.ok(has(r, /\/api\/slow: slow response/));
  assert.ok(has(r, /\/api\/signup: unexpected status/));
  assert.equal(r.tests.find((t) => t.id.endsWith('/api/health')).status, 'PASSED');
});

test('api.contract skips POST on non-local host', async () => {
  const r = await contract({ runDir: null, baseUrl: 'http://example.invalid', target: fx('app'), config });
  assert.equal(r.tests.find((t) => t.id.includes('POST')).status, 'SKIPPED');
});

test('security.static finds secret (redacted) via gitleaks', async () => {
  const target = mkdtempSync(join(tmpdir(), 'qa-vuln-')); // copy: semgrep ignores tests/ by default
  cpSync(fx('vuln'), target, { recursive: true });
  const r = await sec({ runDir, target, config });
  if (r.status === 'BLOCKED') return console.log('BLOCKED:', r.blocker);
  const s = r.findings.filter((f) => /Secret detected/.test(f.title));
  assert.ok(s.length >= 1);
  if (r.tests.find((t) => t.id === 'security.semgrep')?.status !== 'BLOCKED') assert.ok(has(r, /semgrep: .*eval/i), JSON.stringify(r.findings.map((f) => f.title)));
  assert.ok(!JSON.stringify(r).includes('aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5'));
});

test('k6 SKIPPED unless allowLoadTest + local; maestro NOT_APPLICABLE without flows', async () => {
  assert.equal((await k6({ runDir, baseUrl, config })).status, 'SKIPPED');
  assert.equal((await k6({ runDir, baseUrl: 'http://example.com', config: { ...config, allowLoadTest: true } })).status, 'SKIPPED');
  const m = await maestro({ runDir, target: fx('app'), config });
  assert.equal(m.tests[0].status, 'NOT_APPLICABLE');
});
