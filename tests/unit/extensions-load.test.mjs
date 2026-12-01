import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readJson, latestRun } from '../../orchestrator/state.mjs';
import { loadExtensions } from '../../orchestrator/extensions.mjs';
import { defineAdapter, defineAgent, defineProvider } from '../../sdk/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '../../bin/qa-nexus.mjs');
const cli = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });

function makeTarget() {
  const t = mkdtempSync(join(tmpdir(), 'qan-ext-'));
  mkdirSync(join(t, 'src'));
  writeFileSync(join(t, 'package.json'), '{"dependencies":{"express":"4"}}');
  writeFileSync(join(t, 'src/s.js'), "app.get('/ping', h)\n// TODO: remove");
  const q = join(t, '.qa-nexus');
  mkdirSync(join(q, 'agents'), { recursive: true });
  mkdirSync(join(q, 'skills/house-style'), { recursive: true });
  cpSync(join(HERE, '../../sdk/examples/adapter-todo-scan.mjs'), join(t, 'todo.mjs'));
  // the example imports ../index.mjs; point it at the real SDK
  writeFileSync(join(t, 'todo.mjs'), readFileSync(join(t, 'todo.mjs'), 'utf8').replace("'../index.mjs'", `'${pathToFileURL(join(HERE, '../../sdk/index.mjs')).href}'`));
  writeFileSync(join(t, 'broken.mjs'), 'export default { id: "nodots" };');
  writeFileSync(join(q, 'agents/api-style-reviewer.md'), defineAgent({ name: 'api-style-reviewer', description: 'API style', adapters: ['api.contract'], prompt: 'Review API naming.' }).markdown);
  writeFileSync(join(q, 'agents/bad.md'), '---\nname: Bad Name\n---\nx');
  writeFileSync(join(q, 'agents/qa-14-api-tester.md'), '---\nname: qa-14-api-tester\ndescription: clash\n---\nx');
  writeFileSync(join(q, 'skills/house-style/SKILL.md'), '---\nname: house-style\ndescription: Our conventions\n---\nPlurals only.');
  writeFileSync(join(q, 'config.json'), JSON.stringify({ extensions: { adapters: ['./todo.mjs', './broken.mjs', 'qa-nexus-adapter-missing'] } }));
  return t;
}

test('loadExtensions: valid ones load, bad ones become problems (no crash)', async () => {
  const t = makeTarget();
  const e = await loadExtensions(t, readJson(join(t, '.qa-nexus/config.json')));
  assert.deepEqual(e.agents.map((a) => a.name), ['api-style-reviewer']);
  assert.deepEqual(e.skills.map((s) => s.name), ['house-style']);
  assert.deepEqual(e.adapters.map((a) => a.id), ['custom.todo-scan']);
  assert.equal(e.problems.length, 4);
  assert.ok(e.problems.some((p) => /clashes with a built-in agent/.test(p.reason)));
  assert.ok(e.problems.some((p) => /must look like <area>\.<name>/.test(p.reason)));
  assert.ok(e.problems.some((p) => /qa-nexus-adapter-missing/.test(p.reason)));
});

test('plan lists extension adapter, agent and BLOCKED bad extensions; run executes the adapter and results consolidate', () => {
  const t = makeTarget();
  const p = cli(['plan', '--profile', 'quick', '--agents', '--target', t]);
  assert.ok(!/custom\.todo-scan/.test(p.stdout), 'quick profile does not include full-only extension adapters');
  assert.match(p.stdout, /agent\.api-style-reviewer/);
  assert.match(p.stdout, /BLOCKED extension\.agent-bad-md - invalid agent extension.*bad\.md/);
  // extension adapters join `full` (and profiles they list)
  const full = cli(['plan', '--profile', 'full', '--target', t]);
  assert.match(full.stdout, /custom\.todo-scan/);
  const dir = JSON.parse(cli(['run', '--profile', 'full', '--target', t, '--json']).stdout).runDir; // same-second runs: latestRun is not ordered
  const by = Object.fromEntries(readJson(join(dir, 'state.json')).tasks.map((x) => [x.id, x]));
  assert.equal(by['custom.todo-scan'].status, 'DONE');
  assert.equal(by['agent.api-style-reviewer'].status, 'SKIPPED'); // headless without --agents
  assert.ok(Object.values(by).some((x) => x.id.startsWith('extension.') && x.status === 'BLOCKED'));
  const res = readJson(join(dir, 'results/custom.todo-scan.json'));
  assert.equal(res.status, 'FAILED');
  assert.match(res.findings[0].title, /Unresolved marker/);
  assert.ok(readJson(join(dir, 'findings.json')).some((f) => f.reportedBy === 'custom.todo-scan'));
});

test('custom agent runs through a provider with the extra skill in its prompt', { skip: process.platform === 'win32' && 'fake CLI is a #!/bin/sh script' }, () => {
  const t = makeTarget();
  const ad = mkdtempSync(join(tmpdir(), 'qan-ad-'));
  mkdirSync(join(ad, 'api'));
  writeFileSync(join(ad, 'api/contract.mjs'), `import { writeFileSync, mkdirSync } from 'node:fs';
    const d = process.argv[process.argv.indexOf('--run-dir') + 1]; mkdirSync(d + '/results', { recursive: true });
    writeFileSync(d + '/results/api.contract.json', JSON.stringify({ adapter: 'api.contract', status: 'PASSED', tests: [], findings: [] }));`);
  cli(['run', '--profile', 'api', '--agents', '--target', t], { QA_NEXUS_ADAPTERS_DIR: ad });
  const bin = mkdtempSync(join(tmpdir(), 'qan-bin-'));
  const out = join(t, 'prompt.txt');
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat >> ${out}\necho '{"findings":[{"title":"Verb in path","category":"api","severity":"S3"}]}'\n`);
  chmodSync(join(bin, 'claude'), 0o755);
  cli(['agents', 'run', '--provider', 'claude-code', '--target', t], { PATH: bin + delimiter + process.env.PATH });
  const dir = latestRun(t);
  const task = readJson(join(dir, 'state.json')).tasks.find((x) => x.id === 'agent.api-style-reviewer');
  assert.equal(task.status, 'DONE');
  const prompt = readFileSync(out, 'utf8');
  assert.match(prompt, /Review API naming/);
  assert.match(prompt, /Skill: house-style[\s\S]*Plurals only/);
  assert.equal(readJson(join(dir, 'results/agent.api-style-reviewer.json')).findings[0].reportedBy, 'agent.api-style-reviewer');
});

test('extensions command lists everything', () => {
  const r = cli(['extensions', '--target', makeTarget()]);
  assert.match(r.stdout, /agent +api-style-reviewer/);
  assert.match(r.stdout, /skill +house-style/);
  assert.match(r.stdout, /adapter +custom\.todo-scan/);
});

test('SDK define* validate their input', () => {
  assert.throws(() => defineAdapter({ id: 'nodots', area: 'x', run() {} }), /<area>\.<name>/);
  assert.throws(() => defineAgent({ name: 'Bad', description: 'd', prompt: 'p' }), /kebab/);
  assert.throws(() => defineProvider({ id: 'x' }), /available/);
  assert.match(defineAgent({ name: 'ok-agent', description: 'd', prompt: 'p', adapters: ['api.contract'] }).markdown, /adapters: api\.contract/);
});

test('example provider loads from config.extensions.providers and runs an agent task', () => {
  const t = makeTarget();
  const ex = join(HERE, '../../sdk/examples/provider-echo.mjs');
  const cfgFile = join(t, '.qa-nexus/config.json');
  writeFileSync(cfgFile, JSON.stringify({ extensions: { providers: [ex] } }));
  const ad = mkdtempSync(join(tmpdir(), 'qan-ad-'));
  mkdirSync(join(ad, 'api'));
  writeFileSync(join(ad, 'api/contract.mjs'), `import { writeFileSync, mkdirSync } from 'node:fs';
    const d = process.argv[process.argv.indexOf('--run-dir') + 1]; mkdirSync(d + '/results', { recursive: true });
    writeFileSync(d + '/results/api.contract.json', JSON.stringify({ adapter: 'api.contract', status: 'PASSED', tests: [], findings: [] }));`);
  const dir = JSON.parse(cli(['run', '--profile', 'api', '--agents', '--target', t, '--json'], { QA_NEXUS_ADAPTERS_DIR: ad }).stdout).runDir;
  cli(['agents', 'run', '--provider', 'echo', '--max', '1', '--target', t, '--run', basename(dir)]);
  assert.equal(readJson(join(dir, 'state.json')).tasks.find((x) => x.id === 'agent.qa-14-api-tester').status, 'DONE');
});
