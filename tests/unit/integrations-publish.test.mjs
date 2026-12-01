import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpRepo, fakeRun } from './history-fixture.test.mjs';
import { publish } from '../../orchestrator/integrations/index.mjs';
import { readJson, writeJson } from '../../orchestrator/state.mjs';

const F = (o = {}) => ({ title: 'Checkout 500', category: 'functional', severity: 'S1', route: '/checkout', classification: 'CONFIRMED_DEFECT', description: 'token=abc123supersecret leaked', ...o });
function server() {
  const reqs = [];
  const s = createServer((req, res) => {
    let b = ''; req.on('data', (d) => (b += d));
    req.on('end', () => {
      reqs.push({ method: req.method, url: req.url, headers: req.headers, body: b });
      res.setHeader('content-type', 'application/json');
      if (req.url.includes('/issues/?query')) return res.end(JSON.stringify([{ id: '9', shortId: 'APP-9', title: 'TypeError at /checkout', count: '12', permalink: 'http://s/9' }, { id: '10', title: 'unrelated' }]));
      if (req.url.includes('workitems')) return res.end(JSON.stringify({ id: 77, _links: { html: { href: 'http://ado/77' } } }));
      res.end(JSON.stringify({ key: 'QA-1' }));
    });
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ reqs, base: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })));
}
const auditLines = (t) => readFileSync(join(t, '.qa-nexus/audit.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('jira: dry-run by default, gated by enabled + creds, dedupes by fingerprint, audit is redacted', async () => {
  const srv = await server();
  const t = tmpRepo();
  const dir = fakeRun(t, 'r1', { findings: [F(), F({ title: 'Minor typo', severity: 'S3' }), F({ title: 'Unverified', classification: 'SUSPECTED_DEFECT' })] });
  const config = { integrations: { jira: { baseUrl: srv.base, project: 'QA' } } };
  const env = { JIRA_EMAIL: 'a@b.io', JIRA_API_TOKEN: 'tok' };

  let r = await publish('jira', { target: t, runDir: dir, config, apply: true, env }); // not enabled
  assert.equal(r.mode, 'dry-run'); assert.match(r.reason, /not enabled/);
  assert.equal(r.items.length, 1); assert.equal(r.items[0].action, 'would-create');
  assert.equal(r.items[0].payload.fields.summary, '[S1] Checkout 500');
  assert.ok(!JSON.stringify(r).includes('abc123supersecret'), 'payload redacted');

  config.integrations.jira.enabled = true;
  r = await publish('jira', { target: t, runDir: dir, config, apply: false, env });
  assert.equal(r.mode, 'dry-run'); assert.match(r.reason, /no --apply/);
  r = await publish('jira', { target: t, runDir: dir, config, apply: true, env: {} });
  assert.match(r.reason, /JIRA_EMAIL/);
  assert.equal(srv.reqs.length, 0, 'nothing sent so far');

  r = await publish('jira', { target: t, runDir: dir, config, apply: true, env });
  assert.equal(r.mode, 'live'); assert.equal(r.items[0].action, 'created'); assert.equal(r.items[0].key, 'QA-1');
  assert.equal(srv.reqs.length, 1);
  assert.equal(srv.reqs[0].url, '/rest/api/2/issue');
  assert.equal(srv.reqs[0].headers.authorization, 'Basic ' + Buffer.from('a@b.io:tok').toString('base64'));

  r = await publish('jira', { target: t, runDir: dir, config, apply: true, env });
  assert.equal(r.items[0].action, 'skip-duplicate'); assert.equal(srv.reqs.length, 1, 'not filed twice');
  // a new run with the same fingerprint is still deduped
  const dir2 = fakeRun(t, 'r2', { findings: [F()] });
  r = await publish('jira', { target: t, runDir: dir2, config, apply: true, env });
  assert.equal(r.items[0].action, 'skip-duplicate');

  const log = auditLines(t);
  assert.ok(log.length >= 6 && log.every((e) => e.ts && e.integration === 'jira'));
  assert.ok(log.some((e) => e.mode === 'live' && e.ok === true && e.key === 'QA-1'));
  assert.ok(!readFileSync(join(t, '.qa-nexus/audit.log'), 'utf8').includes('abc123supersecret'));
  srv.close();
});

test('azure-devops: JSON-patch work item with PAT auth', async () => {
  const srv = await server(); const t = tmpRepo();
  const dir = fakeRun(t, 'r1', { findings: [F()] });
  const config = { integrations: { 'azure-devops': { enabled: true, orgUrl: srv.base, project: 'My Proj' } } };
  const r = await publish('azure', { target: t, runDir: dir, config, apply: true, env: { AZURE_DEVOPS_TOKEN: 'pat' } });
  assert.equal(r.items[0].key, '77'); assert.equal(r.items[0].url, 'http://ado/77');
  assert.match(srv.reqs[0].url, /^\/My%20Proj\/_apis\/wit\/workitems\/\$Bug\?api-version=7\.1$/);
  assert.equal(srv.reqs[0].headers['content-type'], 'application/json-patch+json');
  assert.equal(JSON.parse(srv.reqs[0].body)[0].path, '/fields/System.Title');
  srv.close();
});

test('github-issues via gh: injected runner; token required; dedupe', async () => {
  const t = tmpRepo(); const dir = fakeRun(t, 'r1', { findings: [F()] });
  const calls = [];
  const gh = (args) => { calls.push(args); return { status: 0, stdout: 'https://github.com/o/r/issues/42\n', stderr: '' }; };
  const config = { integrations: { 'github-issues': { enabled: true, repo: 'o/r' } } };
  let r = await publish('github', { target: t, runDir: dir, config, apply: true, env: {}, ctx: { gh } });
  assert.match(r.reason, /GH_TOKEN/); assert.equal(calls.length, 0);
  r = await publish('github', { target: t, runDir: dir, config, apply: true, env: { GH_TOKEN: 'x' }, ctx: { gh } });
  assert.equal(r.items[0].key, '42');
  assert.deepEqual(calls[0].slice(0, 2), ['issue', 'create']);
  assert.ok(calls[0].includes('--repo') && calls[0].includes('severity:S1'));
  assert.ok(calls[0].join(' ').includes('qa-nexus:fp='));
  r = await publish('github', { target: t, runDir: dir, config, apply: true, env: { GH_TOKEN: 'x' }, ctx: { gh } });
  assert.equal(r.items[0].action, 'skip-duplicate'); assert.equal(calls.length, 1);
  // failure is reported, not recorded as published
  const bad = () => ({ status: 1, stdout: '', stderr: 'boom' });
  const d2 = fakeRun(t, 'r2', { findings: [F({ title: 'Other' })] });
  r = await publish('github', { target: t, runDir: d2, config, apply: true, env: { GH_TOKEN: 'x' }, ctx: { gh: bad } });
  assert.equal(r.items[0].action, 'error');
  assert.equal(readJson(join(t, '.qa-nexus/integrations/published.json'))['github-issues'][r.items[0].fingerprint], undefined);
});

test('notify: dry-run prints payload; live posts to env URL (never echoed)', async () => {
  const srv = await server(); const t = tmpRepo();
  const dir = fakeRun(t, 'r1', { findings: [F()], gate: 'NOT READY' });
  const config = { integrations: { notify: { enabled: true } } };
  let r = await publish('notify', { target: t, runDir: dir, config, apply: false, env: {} });
  assert.equal(r.mode, 'dry-run'); assert.match(r.payload.text, /NOT READY/); assert.match(r.payload.text, /S1 Checkout 500/);
  assert.deepEqual(Object.keys(r.payload), ['text']);
  r = await publish('notify', { target: t, runDir: dir, config, apply: true, env: { NOTIFY_WEBHOOK_URL: `${srv.base}/hook/SECRETPATH` } });
  assert.equal(r.mode, 'live'); assert.equal(srv.reqs[0].url, '/hook/SECRETPATH'); assert.ok(JSON.parse(srv.reqs[0].body).text);
  assert.ok(!JSON.stringify(auditLines(t)).includes('SECRETPATH'));
  srv.close();
});

test('otel: always writes OTLP file; endpoint only when configured + applied', async () => {
  const srv = await server(); const t = tmpRepo();
  const dir = fakeRun(t, 'r1', { findings: [], tests: [{ id: 'x', status: 'PASSED' }] });
  const st = readJson(join(dir, 'state.json'));
  st.tasks = [{ id: 'api.contract', kind: 'adapter', status: 'DONE', startedAt: '2026-12-02T10:00:00.000Z', finishedAt: '2026-12-02T10:00:02.500Z' }];
  writeJson(join(dir, 'state.json'), st);
  let r = await publish('otel', { target: t, runDir: dir, config: {}, apply: true, env: {} });
  assert.equal(r.mode, 'file'); assert.equal(r.spans, 2);
  const o = readJson(join(dir, 'otel.json'));
  const spans = o.resourceSpans[0].scopeSpans[0].spans;
  assert.equal(spans[0].traceId.length, 32); assert.equal(spans[1].parentSpanId, spans[0].spanId);
  assert.equal(BigInt(spans[1].endTimeUnixNano) - BigInt(spans[1].startTimeUnixNano), 2_500_000_000n);
  assert.equal(srv.reqs.length, 0);
  const config = { integrations: { otel: { endpoint: srv.base } } };
  r = await publish('otel', { target: t, runDir: dir, config, apply: true, env: {} });
  assert.equal(r.mode, 'dry-run'); assert.equal(srv.reqs.length, 0);
  config.integrations.otel.enabled = true;
  r = await publish('otel', { target: t, runDir: dir, config, apply: true, env: { OTEL_EXPORTER_OTLP_HEADERS: 'x-key=v=1' } });
  assert.equal(r.ok, true); assert.equal(srv.reqs[0].url, '/v1/traces'); assert.equal(srv.reqs[0].headers['x-key'], 'v=1');
  srv.close();
});

test('sentry: read-only correlation by route; dry-run when not enabled', async () => {
  const srv = await server(); const t = tmpRepo();
  const dir = fakeRun(t, 'r1', { findings: [F()] });
  const config = { integrations: { sentry: { baseUrl: srv.base, org: 'o', project: 'p' } } };
  let r = await publish('sentry', { target: t, runDir: dir, config, env: { SENTRY_AUTH_TOKEN: 't' } });
  assert.equal(r.mode, 'dry-run'); assert.equal(srv.reqs.length, 0);
  config.integrations.sentry.enabled = true;
  r = await publish('sentry', { target: t, runDir: dir, config, env: { SENTRY_AUTH_TOKEN: 't' } });
  assert.equal(r.issues, 2); assert.equal(r.correlations.length, 1);
  assert.equal(r.correlations[0].sentryIssue, 'APP-9'); assert.equal(srv.reqs[0].headers.authorization, 'Bearer t');
  assert.ok(existsSync(join(dir, 'sentry.json')));
  assert.throws(() => publish('nope', {}), /unknown integration/);
  srv.close();
});
