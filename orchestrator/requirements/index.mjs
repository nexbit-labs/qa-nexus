// Requirements -> manual test cases -> exports. Store: <target>/.qa-nexus/requirements/{requirements,cases}.json.
// Extraction is rule-based (ids, must/shall/should, user stories, Given/When/Then); qa-33 refines wording, never invents.
import { mkdirSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { readJson, writeJson } from '../state.mjs';
import { redact } from '../redact.mjs';
import { readDocument } from './docread.mjs';
import { writeZip } from './zip.mjs';

export const reqDir = (target) => join(resolve(target), '.qa-nexus', 'requirements');
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ID = /^([A-Z][A-Z0-9]{0,7}-\d+)[\s:.)\]-]+(.+)$/;
const MODAL = /\b(must|shall|should|has to|is required to|needs? to|may|can)\b/i;
const STORY = /^as an? .{2,80}?,?\s+i (want|need|can|should)\b/i;
const GWT = /^(given|when|then|and|but)\b/i;
const VAGUE = /\b(fast|quick(ly)?|user[- ]friendly|intuitive|easy|simple|efficient(ly)?|robust|modern|nice|good|seamless(ly)?|appropriate(ly)?|adequate|reasonable|flexible|scalable|secure|reliable)\b/i;

const priorityOf = (t, explicit) => explicit ?? (/\b(must|shall|has to|is required to|critical)\b/i.test(t) ? 'P1' : /\b(should|needs? to)\b/i.test(t) || STORY.test(t) ? 'P2' : 'P3');
/** Not testable as written: vague quality words and no number to check against. */
export const vagueTerms = (t) => (VAGUE.test(t) && !/\d/.test(t) ? [...new Set(t.match(new RegExp(VAGUE.source, 'gi')).map((x) => x.toLowerCase()))] : []);

/** lines [{text, loc}] -> requirement drafts {docId, text, loc, kind, priority, acceptance[]} (wrapped lines joined). */
export function extractRequirements(lines, source = '') {
  const out = []; let cur = null;
  const flush = () => { if (cur) out.push(cur); cur = null; };
  for (const { text, loc } of lines) {
    const m = ID.exec(text), t = m ? m[2] : text;
    const p = /\((P[0-3])\)|\bpriority:\s*(high|medium|low)\b/i.exec(t);
    const explicit = p ? (p[1]?.toUpperCase() ?? { high: 'P1', medium: 'P2', low: 'P3' }[p[2].toLowerCase()]) : null;
    if (m || STORY.test(t) || (MODAL.test(t) && /^[A-Z]/.test(t) && !GWT.test(t))) {
      flush();
      cur = { docId: m?.[1] ?? null, text: t.trim(), source, loc, kind: STORY.test(t) ? 'story' : 'requirement', priority: priorityOf(t, explicit), acceptance: [] };
    } else if (cur && GWT.test(text)) cur.acceptance.push(text);
    else if (cur && !cur.acceptance.length && !/[.!?:]$/.test(cur.text) && /^[a-z0-9("'-]/.test(text)) cur.text += ' ' + text; // wrapped line
    else if (cur && !cur.acceptance.length && /^[a-z0-9("'-]/.test(text) && !/^\d+\.\s/.test(text) && MODAL.test(text)) cur.text += ' ' + text; // continuation sentence
    else flush();
  }
  flush();
  return out.map((r) => ({ ...r, text: redact(r.text), acceptance: r.acceptance.map(redact) }));
}

/** Merge drafts into the store: a document id wins, else the normalized text; new ones get REQ-NNN. Re-adding is a no-op. */
export function mergeRequirements(store, drafts) {
  const byKey = new Map(store.map((r) => [r.docId ? `id:${r.docId}` : `t:${norm(r.text)}`, r]));
  let n = Math.max(0, ...store.map((r) => Number(/^REQ-(\d+)$/.exec(r.id)?.[1]) || 0));
  const added = [], updated = [];
  for (const d of drafts) {
    const key = d.docId ? `id:${d.docId}` : `t:${norm(d.text)}`, old = byKey.get(key);
    if (old) { if (old.text !== d.text || JSON.stringify(old.acceptance) !== JSON.stringify(d.acceptance)) { Object.assign(old, { text: d.text, acceptance: d.acceptance, source: d.source, loc: d.loc }); updated.push(old.id); } continue; }
    const r = { id: d.docId ?? `REQ-${String(++n).padStart(3, '0')}`, ...d, vague: vagueTerms(d.text) };
    store.push(r); byKey.set(key, r); added.push(r.id);
  }
  for (const r of store) r.vague = vagueTerms(r.text);
  return { store, added, updated };
}

// ---- test cases ----
const DATA = { // synthetic only
  email: { ok: 'qa.user+1@example.test', bad: ['not-an-email', 'a@b', ''] }, phone: { ok: '9876543210', bad: ['12345', '98765432101', 'abcdefghij'] },
  pincode: { ok: '560001', bad: ['56001', '5600011', 'ABCDEF'] }, otp: { ok: '123456', bad: ['12345', '1234567', 'abcdef'] },
  password: { ok: 'Qa!Synth3tic#2026', bad: ['', 'short'] }, name: { ok: 'Asha Test', bad: ['', ' '] },
};
const fieldsIn = (t) => Object.keys(DATA).filter((k) => new RegExp({ email: 'e-?mail', phone: 'phone|mobile', pincode: 'pin ?code|postal|zip', otp: 'otp|one-time code|verification code', password: 'password', name: '\\bname\\b' }[k], 'i').test(t));
const UNIT = '\\s*([a-z%]+)?';
function boundaries(t) {
  const b = [], add = (v, unit, ok, why) => b.push({ value: `${v}${unit ? ' ' + unit : ''}`, ok, why });
  for (const [, n, u] of t.matchAll(new RegExp(`\\b(?:at least|minimum(?: of)?|min\\.?|no (?:less|fewer) than)\\s+(\\d+)${UNIT}`, 'gi'))) { add(+n - 1, u, false, 'one below the minimum'); add(+n, u, true, 'exactly the minimum'); }
  for (const [, n, u] of t.matchAll(new RegExp(`\\b(?:at most|maximum(?: of)?|max\\.?|up to|no more than|within)\\s+(\\d+)${UNIT}`, 'gi'))) { add(+n, u, true, 'exactly the maximum'); add(+n + 1, u, false, 'one above the maximum'); }
  for (const [, a, c, u] of t.matchAll(new RegExp(`\\bbetween\\s+(\\d+)\\s+and\\s+(\\d+)${UNIT}`, 'gi'))) { add(+a - 1, u, false, 'below the range'); add(+a, u, true, 'lower bound'); add(+c, u, true, 'upper bound'); add(+c + 1, u, false, 'above the range'); }
  for (const [, n] of t.matchAll(/\b(\d+)-digit\b/gi)) { add('1'.repeat(+n - 1), '', false, `${n - 1} digits, one short`); add('1'.repeat(+n), '', true, `${n} digits, exact`); add('1'.repeat(+n + 1), '', false, `${+n + 1} digits, one too many`); }
  return b;
}

/** requirement -> manual test cases {id, reqId, title, type, priority, preconditions, steps[], data, expected, status?} */
export function generateCases(r) {
  const cases = [], id = () => `TC-${r.id}-${String(cases.length + 1).padStart(2, '0')}`, short = r.text.replace(/\s+/g, ' ').slice(0, 90);
  const pre = /\b(signed in|logged in|my |profile|order history)\b/i.test(r.text) ? 'App running; a synthetic test user exists and is signed in' : 'App running; synthetic test data only';
  if (r.vague?.length) return [{ id: id(), reqId: r.id, title: `Clarify: ${short}`, type: 'review', priority: r.priority, preconditions: '-', steps: ['Ask the requirement owner for a measurable acceptance criterion'], data: '-', expected: `A pass/fail criterion replaces: ${r.vague.join(', ')}`, status: 'BLOCKED', blocker: `not testable as written (${r.vague.join(', ')})` }];
  const f = fieldsIn(r.text), okData = f.map((k) => `${k}: ${DATA[k].ok}`).join('; ') || '-';
  if (r.acceptance.length) cases.push({ id: id(), reqId: r.id, title: `Acceptance: ${short}`, type: 'positive', priority: r.priority, preconditions: pre, steps: r.acceptance.filter((s) => !/^then\b/i.test(s)), data: okData, expected: r.acceptance.filter((s) => /^(then|and|but)\b/i.test(s)).join(' ') || r.text });
  cases.push({ id: id(), reqId: r.id, title: `Happy path: ${short}`, type: 'positive', priority: r.priority, preconditions: pre, steps: ['Open the screen this requirement describes', `Do what it describes with valid data${f.length ? ` (${f.join(', ')})` : ''}`, 'Check the outcome'], data: okData, expected: r.text });
  if (f.length || /\b(reject|invalid|error|must not|cannot|only)\b/i.test(r.text))
    cases.push({ id: id(), reqId: r.id, title: `Invalid input: ${short}`, type: 'negative', priority: r.priority, preconditions: pre, steps: ['Open the screen this requirement describes', 'Enter each invalid value in turn and submit'], data: f.map((k) => `${k}: ${DATA[k].bad.map((x) => JSON.stringify(x)).join(', ')}`).join('; ') || 'empty and malformed values', expected: 'Rejected with a clear error next to the field; input kept; nothing saved' });
  for (const b of boundaries(r.text)) cases.push({ id: id(), reqId: r.id, title: `Boundary ${b.value} (${b.why}): ${short}`.slice(0, 140), type: 'boundary', priority: r.priority, preconditions: pre, steps: ['Open the screen this requirement describes', `Use the value ${b.value}`], data: b.value, expected: b.ok ? 'Accepted' : 'Rejected with a clear message' });
  return cases;
}

export function loadStore(target) { return readJson(join(reqDir(target), 'requirements.json'), []); }

/** qa-nexus requirements add <file|url>: read, extract, merge, regenerate cases. */
export async function addDocument(target, src, opts = {}) {
  const doc = await readDocument(/^https?:/i.test(src) ? src : resolve(src), opts);
  const drafts = extractRequirements(doc.lines, /^https?:/i.test(src) ? src : basename(src));
  const r = mergeRequirements(loadStore(target), drafts);
  mkdirSync(reqDir(target), { recursive: true });
  writeJson(join(reqDir(target), 'requirements.json'), r.store);
  const cases = r.store.flatMap(generateCases);
  writeJson(join(reqDir(target), 'cases.json'), cases);
  return { source: doc.source, kind: doc.kind, lines: doc.lines.length, found: drafts.length, added: r.added, updated: r.updated, total: r.store.length, cases: cases.length };
}
export const loadCases = (target) => (existsSync(join(reqDir(target), 'cases.json')) ? readJson(join(reqDir(target), 'cases.json'), []) : loadStore(target).flatMap(generateCases));

// ---- exports ----
const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; }; // CSV + formula-injection safe
export const csv = (rows) => rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
const steps = (c) => c.steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
const PRI = { testrail: { P0: 'Critical', P1: 'High', P2: 'Medium', P3: 'Low' }, zephyr: { P0: 'High', P1: 'High', P2: 'Normal', P3: 'Low' }, xray: { P0: 'Highest', P1: 'High', P2: 'Medium', P3: 'Low' } };
const section = (c, reqs) => { const r = reqs.find((x) => x.id === c.reqId); return r ? `${r.id} ${r.text}`.slice(0, 120) : c.reqId; };

// ponytail: TestRail / Zephyr Scale / Xray headers follow their CSV importers' default field names as known to us; not yet checked
// against a live import (STATUS: PARTIAL). One row per step, continuation rows leave the case columns empty.
export const FORMATS = {
  csv: (cases) => csv([['ID', 'Requirement', 'Title', 'Type', 'Priority', 'Preconditions', 'Steps', 'Test data', 'Expected', 'Status'], ...cases.map((c) => [c.id, c.reqId, c.title, c.type, c.priority, c.preconditions, steps(c), c.data, c.expected, c.status ?? ''])]),
  testrail: (cases, reqs) => csv([['Title', 'Section', 'Template', 'Type', 'Priority', 'Preconditions', 'Steps (Step)', 'Steps (Expected Result)', 'References'],
    ...cases.flatMap((c) => c.steps.map((s, i) => (i ? ['', '', '', '', '', '', s, i === c.steps.length - 1 ? c.expected : '', ''] : [c.title, section(c, reqs), 'Test Case (Steps)', c.type === 'review' ? 'Other' : 'Functional', PRI.testrail[c.priority], c.preconditions, s, c.steps.length === 1 ? c.expected : '', c.reqId])))]),
  zephyr: (cases) => csv([['Name', 'Objective', 'Precondition', 'Priority', 'Labels', 'Coverage (Issues)', 'Test Script (Step-by-Step) - Step', 'Test Script (Step-by-Step) - Test Data', 'Test Script (Step-by-Step) - Expected Result'],
    ...cases.flatMap((c) => c.steps.map((s, i) => [i ? '' : c.title, i ? '' : `Verifies ${c.reqId}`, i ? '' : c.preconditions, i ? '' : PRI.zephyr[c.priority], i ? '' : c.type, i ? '' : c.reqId, s, i ? '' : c.data, i === c.steps.length - 1 ? c.expected : '']))]),
  xray: (cases) => csv([['Test ID', 'Summary', 'Priority', 'Test Type', 'Action', 'Data', 'Result', 'Requirement'],
    ...cases.flatMap((c, n) => c.steps.map((s, i) => [n + 1, i ? '' : c.title, i ? '' : PRI.xray[c.priority], i ? '' : 'Manual', s, i ? '' : c.data, i === c.steps.length - 1 ? c.expected : '', i ? '' : c.reqId]))]),
};

/** sheets: [[name, rows[][]]] -> .xlsx Buffer (inline strings, no shared-strings table). */
export function xlsx(sheets) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const col = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const sheet = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return writeZip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n).slice(0, 31)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...sheets.map(([, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(rows)]),
  ]);
}
export const caseRows = (cases) => [['ID', 'Requirement', 'Title', 'Type', 'Priority', 'Preconditions', 'Steps', 'Test data', 'Expected', 'Status'], ...cases.map((c) => [c.id, c.reqId, c.title, c.type, c.priority, c.preconditions, steps(c), c.data, c.expected, c.status ?? ''])];
