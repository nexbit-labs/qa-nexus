import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readJson, latestRun } from '../../orchestrator/state.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../../bin/qa-nexus.mjs');
const REPLY = JSON.stringify({ summary: 's', tests: [{ id: 'T1', itemId: null, category: 'api', status: 'FAILED' }],
  findings: [{ title: 'GET /ping leaks stack trace', category: 'api', severity: 'S2', verification: 'VERIFIED', evidence: ['/etc/passwd', 'evidence/a.png'] }, { title: 'bad one', category: 'nope', severity: 'S9' }] });
const cli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });

// The fake HTTP server lives in this process, so calls made while it is up must not block the event loop.
const cliAsync = (args, env = {}) => new Promise((res) => {
  const p = spawn(process.execPath, [CLI, ...args], { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });
  let stdout = '', stderr = '';
  p.stdout.on('data', (d) => (stdout += d)); p.stderr.on('data', (d) => (stderr += d));
  p.on('close', (status) => res({ status, stdout, stderr }));
});

// Target with an api stack + a fake api adapter so agent task qa-14 becomes PENDING (adapter DONE).
function makeRun() {
  const target = mkdtempSync(join(tmpdir(), 'qan-prov-'));
  mkdirSync(join(target, 'src'));
  writeFileSync(join(target, 'package.json'), '{"dependencies":{"express":"4"}}');
  writeFileSync(join(target, 'src/s.js'), "app.get('/ping', h)");
  const ad = mkdtempSync(join(tmpdir(), 'qan-ad-'));
  mkdirSync(join(ad, 'api'));
  writeFileSync(join(ad, 'api/contract.mjs'), `import { writeFileSync, mkdirSync } from 'node:fs';
    const d = process.argv[process.argv.indexOf('--run-dir') + 1]; mkdirSync(d + '/results', { recursive: true });
    writeFileSync(d + '/results/api.contract.json', JSON.stringify({ adapter: 'api.contract', status: 'PASSED', tests: [], findings: [] }));`);
  cli(['run', '--profile', 'api', '--agents', '--target', target], { QA_NEXUS_ADAPTERS_DIR: ad });
  return target;
}
const task = (target, id = 'agent.qa-14-api-tester') => readJson(join(latestRun(target), 'state.json')).tasks.find((t) => t.id === id);

const POSIX = { skip: process.platform === 'win32' && 'fake CLI is a #!/bin/sh script' };
function fakeBin(name, script) {
  const d = mkdtempSync(join(tmpdir(), 'qan-bin-'));
  writeFileSync(join(d, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(d, name), 0o755);
  return d;
}

test('claude-code provider: fake CLI -> validated results file, tokens counted, bad findings dropped', POSIX, () => {
  const target = makeRun();
  assert.equal(task(target).status, 'PENDING');
  const bin = fakeBin('claude', `cat >/dev/null\ncat <<'EOF'\nSure! Here you go:\n\`\`\`json\n${REPLY}\n\`\`\`\nEOF`);
  const r = cli(['agents', 'run', '--provider', 'claude-code', '--max', '1', '--target', target], { PATH: bin + delimiter + process.env.PATH });
  assert.match(r.stdout, /provider claude-code, 1 task/, r.stderr);
  const t = task(target);
  assert.equal(t.status, 'DONE');
  assert.ok(t.tokens > 0);
  const res = readJson(join(latestRun(target), 'results/agent.qa-14-api-tester.json'));
  assert.equal(res.tool, 'claude-code');
  assert.equal(res.findings.length, 1);
  assert.equal(res.findings[0].verification, 'UNVERIFIED'); // agents cannot self-verify
  assert.deepEqual(res.findings[0].evidence, ['evidence/a.png']); // absolute path stripped
  assert.equal(res.meta.dropped.length, 1);
  assert.equal(res.status, 'FAILED');
  assert.equal(readJson(join(latestRun(target), 'findings.json')).length, 1); // consolidated
});

test('prompt: agent frontmatter stripped, context and output format included, stdin used', POSIX, () => {
  const target = makeRun();
  const out = join(target, 'prompt.txt');
  const bin = fakeBin('claude', `cat > ${out}\necho '{"findings":[]}'`);
  cli(['agents', 'run', '--provider', 'claude-code', '--max', '1', '--target', target], { PATH: bin + delimiter + process.env.PATH });
  const p = readFileSync(out, 'utf8');
  assert.ok(!p.startsWith('---'));
  assert.match(p, /# Task context/);
  assert.match(p, /Output format/);
  assert.match(p, /api\.contract/);
});

test('missing CLI / missing key => BLOCKED with reason; auto never picks paid APIs', () => {
  const target = makeRun();
  const env = { PATH: dirname(process.execPath), ANTHROPIC_API_KEY: 'sk-test-should-not-be-used-00000000' };
  let r = cli(['agents', 'run', '--provider', 'codex', '--max', '1', '--target', target], env);
  assert.match(task(target).blocker, /codex not on PATH/);
  r = cli(['agents', 'run', '--max', '1', '--target', target], { ...env, OLLAMA_HOST: '127.0.0.1:1' }); // auto
  assert.equal(task(target).status, 'BLOCKED');
  assert.match(task(target).blocker, /no local provider found for "auto"/);
  cli(['agents', 'run', '--provider', 'gemini-api', '--max', '1', '--target', target], env);
  assert.match(task(target).blocker, /GEMINI_API_KEY not set/);
});

test('invalid model output => FAILED after retry, nothing written', POSIX, () => {
  const target = makeRun();
  const bin = fakeBin('claude', 'cat >/dev/null\necho "I could not do it"');
  cli(['agents', 'run', '--provider', 'claude-code', '--max', '1', '--target', target], { PATH: bin + delimiter + process.env.PATH });
  assert.equal(task(target).status, 'FAILED');
  assert.match(task(target).blocker, /not a JSON object/);
  assert.ok(!existsSync(join(latestRun(target), 'results/agent.qa-14-api-tester.json')));
});

let server, seen;
before(async () => {
  seen = [];
  server = createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body: b });
      if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'tiny' }] })); return; }
      const out = req.url.startsWith('/v1/messages') ? { content: [{ type: 'text', text: REPLY }], usage: { input_tokens: 10, output_tokens: 5 } }
        : req.url.endsWith('/chat/completions') ? { choices: [{ message: { content: REPLY } }], usage: { total_tokens: 42 } }
        : req.url.includes(':generateContent') ? { candidates: [{ content: { parts: [{ text: REPLY }] } }], usageMetadata: { totalTokenCount: 33 } }
        : req.url === '/api/chat' ? { message: { content: REPLY }, prompt_eval_count: 7, eval_count: 3 } : null;
      if (!out) { res.statusCode = 404; res.end('{}'); return; }
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
});
after(() => server.close());

for (const [id, env, tokens, header] of [
  ['anthropic', (u) => ({ ANTHROPIC_API_KEY: 'sk-ant-fake-key-123456789012', ANTHROPIC_BASE_URL: u }), 15, 'x-api-key'],
  ['openai-compatible', (u) => ({ OPENAI_API_KEY: 'sk-oai-fake-key-123456789012', OPENAI_BASE_URL: u + '/v1' }), 42, 'authorization'],
  ['gemini-api', (u) => ({ GEMINI_API_KEY: 'gem-fake-key-123456789012', GEMINI_BASE_URL: u }), 33, 'x-goog-api-key'],
  ['ollama', (u) => ({ OLLAMA_HOST: u }), 10, null],
]) {
  test(`${id}: fake HTTP server, key only in header, tokens from usage`, async () => {
    const target = makeRun();
    const url = `http://127.0.0.1:${server.address().port}`;
    seen.length = 0;
    const e = env(url);
    const r = await cliAsync(['agents', 'run', '--provider', id, '--max', '1', '--target', target], e);
    assert.equal(task(target).status, 'DONE', r.stdout + r.stderr);
    assert.equal(task(target).tokens, tokens);
    const call = seen.find((s) => !s.url.endsWith('/api/tags'));
    if (header) assert.match(call.headers[header], /fake-key/);
    const secret = Object.values(e).find((v) => /fake-key/.test(v));
    if (secret) {
      assert.ok(!call.url.includes(secret) && !call.body.includes(secret));
      const dir = latestRun(target);
      for (const f of ['state.json', 'results/agent.qa-14-api-tester.json']) assert.ok(!readFileSync(join(dir, f), 'utf8').includes(secret));
      assert.ok(!r.stdout.includes(secret) && !r.stderr.includes(secret));
    }
  });
}

test('keyed provider refuses plain http to a non-local host', async () => {
  const { anthropic } = await import('../../orchestrator/providers/http.mjs');
  process.env.ANTHROPIC_API_KEY = 'sk-ant-fake-key-123456789012';
  process.env.ANTHROPIC_BASE_URL = 'http://example.invalid';
  try {
    const r = await anthropic.runAgent({ prompt: 'x', task: { id: 't' }, runDir: '/nonexistent', agentFile: '' });
    assert.equal(r.status, 'BLOCKED');
    assert.match(r.blocker, /plain http/);
  } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_BASE_URL; }
});

test('providers command lists availability', () => {
  const r = cli(['providers', '--json'], { PATH: dirname(process.execPath), OLLAMA_HOST: '127.0.0.1:1' });
  const ps = JSON.parse(r.stdout);
  assert.deepEqual(ps.map((p) => p.id), ['claude-code', 'codex', 'gemini', 'cursor', 'ollama', 'openai-compatible', 'anthropic', 'gemini-api']);
  assert.ok(ps.every((p) => p.ok === false && p.reason));
});
