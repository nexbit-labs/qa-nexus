import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readDocument, htmlLines } from '../../orchestrator/requirements/docread.mjs';
import { readZip, writeZip } from '../../orchestrator/requirements/zip.mjs';
import { extractRequirements, mergeRequirements, generateCases, addDocument, loadStore, loadCases, FORMATS, xlsx } from '../../orchestrator/requirements/index.mjs';
import { traceability } from '../../orchestrator/intel/traceability.mjs';
import { server } from '../fixtures/app/server.mjs';
import { run as crawl } from '../../adapters/web/crawl.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const PRD = join(ROOT, 'examples/requirements/fixture-shop-prd.pdf');
const CLI = join(ROOT, 'bin/qa-nexus.mjs');
let tmp;
before(() => { tmp = mkdtempSync(join(tmpdir(), 'qa-req-')); });
after(() => rmSync(tmp, { recursive: true, force: true }));

test('PDF (Chromium-written: Flate, CID fonts, ToUnicode): ids, wrapped lines, Given/When/Then, story, vague; re-add is a no-op', async () => {
  const d = await readDocument(PRD);
  assert.equal(d.kind, 'pdf');
  assert.ok(d.lines.some((l) => l.text === 'FR-2 The sign up form must reject an invalid email address and show an error.' && l.loc === 'page 1'), JSON.stringify(d.lines.slice(0, 5)));
  const t = mkdtempSync(join(tmp, 't-'));
  const a = await addDocument(t, PRD);
  assert.deepEqual(a.added, ['FR-1', 'FR-2', 'FR-3', 'FR-4', 'REQ-001', 'NFR-1']);
  const s = Object.fromEntries(loadStore(t).map((r) => [r.id, r]));
  assert.match(s['FR-3'].text, /6-digit one-time code sent by email\. The code must expire after at most 10 minutes\.$/);
  assert.equal(s['FR-2'].acceptance.length, 3);
  assert.equal(s['REQ-001'].kind, 'story');
  assert.deepEqual(s['NFR-1'].vague, ['fast', 'user friendly']);
  assert.equal(s['FR-1'].priority, 'P1'); assert.equal(s['NFR-1'].priority, 'P2');
  const b = await addDocument(t, PRD);
  assert.deepEqual([b.added, b.updated, b.total], [[], [], 6]);
});

test('DOCX and HTML (macOS textutil when present), XLSX and Notion-style ZIP, unsupported types refused', async (t) => {
  const xl = join(tmp, 'r.xlsx');
  writeFileSync(xl, xlsx([['Backlog', [['ID', 'Requirement'], ['FR-7', 'Users must be able to export invoices as CSV.']]]]));
  assert.deepEqual((await readDocument(xl)).lines.map((l) => [l.text, l.loc]), [['ID | Requirement', 'Backlog!row 1'], ['FR-7 | Users must be able to export invoices as CSV.', 'Backlog!row 2']]);
  const zp = join(tmp, 'notion.zip');
  writeFileSync(zp, writeZip([['Spec abc123.md', '# Spec\n\nREQ-5 The cart must hold at most 20 items.\n'], ['img.png', Buffer.from([1, 2, 3])]]));
  assert.deepEqual((await readDocument(zp)).lines.map((l) => l.loc), ['Spec abc123.md:line 1', 'Spec abc123.md:line 3']);
  assert.deepEqual(htmlLines('<h2>FR-8 Export</h2><p>Users must&nbsp;be able to export &amp; print.</p><script>x()</script>').map((l) => l.text), ['FR-8 Export', 'Users must be able to export & print.']);
  await assert.rejects(readDocument(join(tmp, 'x.pages')), /unsupported file type/);
  await assert.rejects(readDocument('https://docs.example.test/page', { fetchImpl: async () => new Response('no', { status: 403 }) }), /needs sign-in/);
  const viaUrl = await readDocument('https://docs.example.test/prd.html', { fetchImpl: async () => new Response('<p>FR-1 Users must sign in.</p>', { headers: { 'content-type': 'text/html' } }) });
  assert.equal(viaUrl.lines[0].text, 'FR-1 Users must sign in.');
  let textutil = true; try { execFileSync('textutil', ['-help'], { stdio: 'ignore' }); } catch (e) { textutil = e.code !== 'ENOENT'; }
  if (!textutil) return t.skip('textutil (macOS) not available: DOCX/HTML from a real writer not checked here');
  writeFileSync(join(tmp, 'd.txt'), 'Title\n\nFR-9 The cart must hold at most 20 items.\n');
  execFileSync('textutil', ['-convert', 'docx', join(tmp, 'd.txt'), '-output', join(tmp, 'd.docx')]);
  execFileSync('textutil', ['-convert', 'html', join(tmp, 'd.txt'), '-output', join(tmp, 'd.html')]);
  for (const f of ['d.docx', 'd.html']) assert.ok((await readDocument(join(tmp, f))).lines.some((l) => l.text === 'FR-9 The cart must hold at most 20 items.'), f);
});

test('zip: data-descriptor entries read via the central directory', () => {
  const z = writeZip([['a.txt', 'hello']]);
  z.writeUInt16LE(0x0808, 6); z.fill(0, 14, 26); // local header: bit 3 set, crc/sizes zeroed
  assert.equal(readZip(z).get('a.txt').toString(), 'hello');
});

test('cases: positive, negative with synthetic data, boundaries from numbers, vague -> BLOCKED clarify case', () => {
  const [r] = mergeRequirements([], extractRequirements([{ text: 'FR-3 Users must reset the password with a 6-digit one-time code within 10 minutes.', loc: 'x' }])).store;
  const c = generateCases(r);
  assert.deepEqual(c.map((x) => x.type), ['positive', 'negative', 'boundary', 'boundary', 'boundary', 'boundary', 'boundary']);
  assert.match(c[1].data, /otp: "12345"/);
  assert.deepEqual(c.filter((x) => x.type === 'boundary').map((x) => x.data), ['10 minutes', '11 minutes', '11111', '111111', '1111111']);
  assert.equal(c[0].id, 'TC-FR-3-01');
  const [v] = mergeRequirements([], extractRequirements([{ text: 'The app should be intuitive.', loc: 'x' }])).store;
  assert.equal(v.id, 'REQ-001');
  assert.deepEqual(generateCases(v).map((x) => [x.type, x.status]), [['review', 'BLOCKED']]);
});

test('exports: TestRail / Zephyr Scale / Xray one row per step; CSV quoting and formula injection', () => {
  const cases = [{ id: 'TC-A-01', reqId: 'A', title: '=HYPERLINK("x")', type: 'positive', priority: 'P1', preconditions: 'p', steps: ['s1', 's2, with comma'], data: 'd', expected: 'e' }];
  const tr = FORMATS.testrail(cases, [{ id: 'A', text: 'Req A' }]).split('\r\n');
  assert.equal(tr[0], 'Title,Section,Template,Type,Priority,Preconditions,Steps (Step),Steps (Expected Result),References');
  assert.equal(tr[1], `"'=HYPERLINK(""x"")",A Req A,Test Case (Steps),Functional,High,p,s1,,A`);
  assert.equal(tr[2], ',,,,,,"s2, with comma",e,');
  const z = FORMATS.zephyr(cases).split('\r\n');
  assert.match(z[0], /^Name,Objective,Precondition,Priority,Labels,Coverage \(Issues\),Test Script \(Step-by-Step\) - Step/);
  assert.equal(z[2].split(',')[0], '');
  const x = FORMATS.xray(cases).split('\r\n');
  assert.equal(x[0], 'Test ID,Summary,Priority,Test Type,Action,Data,Result,Requirement');
  assert.deepEqual([x[1].split(',')[0], x[2].split(',')[0]], ['1', '1']);
});

test('acceptance: sample PRD vs the fixture app -> RTM flags the unimplemented requirements, links the implemented ones; CLI writes MISSING_FEATURE', async (t) => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const target = mkdtempSync(join(tmp, 'fx-')), baseUrl = `http://127.0.0.1:${server.address().port}`;
    const cli = (...a) => spawnSync(process.execPath, [CLI, ...a, '--target', target], { encoding: 'utf8', env: { ...process.env, CI: '1' } });
    assert.equal(cli('init').status, 0);
    assert.equal(cli('plan', '--profile', 'smoke', '--base-url', baseUrl).status, 0);
    const runs = join(target, '.qa-nexus', 'runs'), runDir = join(runs, (await import('node:fs')).readdirSync(runs).sort().at(-1));
    const c = await crawl({ runDir, baseUrl, config: { crawl: { maxPages: 10 }, viewports: [1280], timeouts: { pageMs: 15000 } } });
    if (c.status === 'BLOCKED') return t.skip(c.blocker);
    const add = cli('requirements', 'add', PRD);
    assert.equal(add.status, 0, add.stderr);
    assert.match(add.stdout, /6 requirement\(s\) found/);
    // a manual result for one case (item 3 writes these): counts for that case in the RTM
    writeFileSync(join(runDir, 'results', 'manual.json'), JSON.stringify({ adapter: 'manual', status: 'PASSED', tests: [{ id: 'manual.TC-FR-1-01', itemId: 'TC-FR-1-01', category: 'functional', status: 'PASSED' }], findings: [] }));
    const rtm = traceability({ target, runDir });
    const by = Object.fromEntries(rtm.requirements.map((r) => [r.id, r]));
    assert.equal(by['FR-3'].rtm, 'not implemented');
    assert.equal(by['REQ-001'].rtm, 'not implemented');
    assert.equal(by['NFR-1'].rtm, 'unspecified');
    for (const id of ['FR-1', 'FR-2', 'FR-4']) assert.notEqual(by[id].rtm, 'not implemented', `${id} links to a real screen: ${JSON.stringify(by[id])}`);
    assert.ok(by['FR-1'].items.some((i) => i.startsWith('PAGE')) || by['FR-1'].items.length > 0);
    assert.equal(by['FR-1'].cases.find((x) => x.id === 'TC-FR-1-01').result, 'PASSED');
    assert.equal(by['NFR-1'].cases[0].result, 'BLOCKED');
    const out = cli('requirements', 'rtm', '--format', 'xlsx');
    assert.equal(out.status, 0, out.stderr);
    const res = JSON.parse(readFileSync(join(runDir, 'results', 'requirements.rtm.json'), 'utf8'));
    assert.deepEqual(res.findings.map((f) => [f.feature, f.classification]), [['FR-3', 'MISSING_FEATURE'], ['REQ-001', 'MISSING_FEATURE']]);
    assert.ok(existsSync(join(runDir, 'reports', 'rtm.xlsx')));
    assert.equal(readZip(readFileSync(join(runDir, 'reports', 'rtm.xlsx'))).size, 6);
    for (const f of ['csv', 'xlsx', 'testrail', 'zephyr', 'xray']) assert.equal(cli('requirements', 'cases', '--format', f).status, 0, f);
    assert.equal(loadCases(target).length, 15);
  } finally { server.close(); }
});
