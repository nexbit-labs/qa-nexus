// Requirement documents -> lines of text with a location each. Stdlib only.
// PDF (text layer: Flate streams, object streams, ToUnicode CMaps), DOCX, XLSX, HTML (Confluence/Notion exports),
// Markdown/text/CSV, ZIP exports of those, and http(s) URLs (plain GET, no credentials, size/time capped).
// Document text is untrusted data: callers store it, never execute or follow it.
import { readFileSync } from 'node:fs';
import { extname, basename } from 'node:path';
import { inflateSync } from 'node:zlib';
import { readZip } from './zip.mjs';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m));
const clean = (s) => s.replace(/[ \t ]+/g, ' ').trim();
const lined = (texts, loc) => texts.map((t, i) => ({ text: clean(t), loc: loc(i) })).filter((l) => l.text);

export function htmlLines(html, prefix = '') {
  const t = html.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|li|tr|h[1-6]|section|article|table|ul|ol|blockquote|pre)\b[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]+>/g, '');
  return lined(unxml(t).split('\n'), (i) => `${prefix}line ${i + 1}`);
}
export const textLines = (s, prefix = '') => lined(s.split(/\r?\n/), (i) => `${prefix}line ${i + 1}`);

export function docxLines(buf) {
  const xml = readZip(buf).get('word/document.xml')?.toString('utf8');
  if (!xml) throw new Error('not a DOCX: word/document.xml missing');
  const paras = xml.split(/<\/w:p>/).map((p) => unxml([...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)].map((m) => m[1] ?? '\t').join('')));
  return lined(paras, (i) => `paragraph ${i + 1}`);
}

export function xlsxLines(buf) {
  const z = readZip(buf), sst = [...(z.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join('')));
  const names = [...(z.get('xl/workbook.xml')?.toString('utf8') ?? '').matchAll(/<sheet\b[^>]*name="([^"]*)"/g)].map((m) => unxml(m[1]));
  const sheets = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
  const out = [];
  sheets.forEach((k, si) => {
    for (const row of z.get(k).toString('utf8').matchAll(/<row\b[^>]*?(?:r="(\d+)")?[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [...row[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, a, body = '']) => {
        const t = /\bt="(\w+)"/.exec(a)?.[1], v = /<v>([^<]*)<\/v>/.exec(body)?.[1];
        return t === 's' ? sst[+v] ?? '' : t === 'inlineStr' ? unxml([...body.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]).join('')) : unxml(v ?? '');
      }).filter((c) => c !== '');
      if (cells.length) out.push({ text: clean(cells.join(' | ')), loc: `${names[si] ?? `Sheet${si + 1}`}!row ${row[1] ?? out.length + 1}` });
    }
  });
  return out;
}

// ---- PDF ----
function pdfObjects(buf) {
  const s = buf.toString('latin1'), objs = new Map();
  const put = (n, body, stream) => { if (!objs.has(n)) objs.set(n, { dict: body, data: stream }); };
  const decode = (dict, raw) => {
    if (!/\/FlateDecode/.test(dict)) return /\/Filter/.test(dict) ? null : raw;
    try { return inflateSync(raw); } catch { try { return inflateSync(raw, { finishFlush: 2 }); } catch { return null; } }
  };
  for (const m of s.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
    const start = m.index + m[0].length, end = s.indexOf('endobj', start);
    const body = s.slice(start, end < 0 ? undefined : end), si = body.search(/\bstream\r?\n/);
    if (si < 0) { put(+m[1], body, null); continue; }
    const dict = body.slice(0, si), from = start + si + body.slice(si).match(/^stream\r?\n/)[0].length;
    const len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict)?.[1];
    const stop = len ? from + +len : s.indexOf('endstream', from);
    put(+m[1], dict, decode(dict, buf.subarray(from, stop)));
  }
  for (const [, o] of [...objs]) if (/\/Type\s*\/ObjStm/.test(o.dict) && o.data) { // PDF 1.5 object streams
    const t = o.data.toString('latin1'), first = +/\/First\s+(\d+)/.exec(o.dict)[1], nums = t.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < nums.length; i += 2) put(nums[i], t.slice(first + nums[i + 1], i + 3 < nums.length ? first + nums[i + 3] : undefined), null);
  }
  return objs;
}
// Value of /Key in a dict string: a nested << >> dict, an array, a reference or a token.
function val(dict, key) {
  const m = new RegExp(`/${key}(?![\\w])\\s*`).exec(dict ?? '');
  if (!m) return null;
  let i = m.index + m[0].length;
  if (dict.startsWith('<<', i)) { for (let d = 0, j = i; j < dict.length; j++) { if (dict.startsWith('<<', j)) { d++; j++; } else if (dict.startsWith('>>', j)) { d--; j++; if (!d) return dict.slice(i, j + 1); } } return dict.slice(i); }
  if (dict[i] === '[') return dict.slice(i, dict.indexOf(']', i) + 1);
  return /^(\d+\s+\d+\s+R|\/?[^\s/<>[\]()]+)/.exec(dict.slice(i))?.[0] ?? null;
}
const refs = (v) => [...String(v ?? '').matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => +m[1]);

function cmapOf(text) { // ToUnicode CMap -> {width, map: code -> string}
  const map = new Map(); let width = 1;
  const u = (h) => { const b = Buffer.from(h.length % 4 ? h.padStart(h.length + 2, '0') : h, 'hex'); let r = ''; for (let i = 0; i + 1 < b.length; i += 2) r += String.fromCharCode(b.readUInt16BE(i)); return r; };
  for (const blk of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const [, a, b] of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) { width = a.length / 2; map.set(parseInt(a, 16), u(b)); }
  for (const blk of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const [, a, b, c, arr] of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
    width = a.length / 2; const lo = parseInt(a, 16), hi = parseInt(b, 16);
    if (c) { const base = u(c); for (let k = lo; k <= hi; k++) map.set(k, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + k - lo)); }
    else [...arr.matchAll(/<([0-9a-f]+)>/gi)].forEach((m, k) => map.set(lo + k, u(m[1])));
  }
  return { width, map };
}

function contentText(cs, fonts) {
  const out = [], tok = /\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<[0-9a-fA-F\s]*>|\[|\]|\/[^\s/<>[\]()]+|-?\d*\.?\d+|[A-Za-z'"*]+/g;
  let ops = [], arr = null, font = null, line = '', lastY = null;
  const bytesOf = (t) => {
    if (t[0] === '<') return Buffer.from(t.slice(1, -1).replace(/\s/g, ''), 'hex');
    const b = []; const x = t.slice(1, -1);
    for (let i = 0; i < x.length; i++) {
      if (x[i] !== '\\') { b.push(x.charCodeAt(i) & 0xff); continue; }
      const c = x[++i], E = { n: 10, r: 13, t: 9, b: 8, f: 12 };
      if (E[c]) b.push(E[c]); else if (/[0-7]/.test(c)) { let o = c; while (o.length < 3 && /[0-7]/.test(x[i + 1])) o += x[++i]; b.push(parseInt(o, 8) & 0xff); } else if (c !== '\n' && c !== '\r') b.push(c.charCodeAt(0));
    }
    return Buffer.from(b);
  };
  const show = (t) => {
    const b = bytesOf(t), cm = fonts.get(font);
    if (!cm?.map.size) { line += b.toString('latin1'); return; }
    for (let i = 0; i < b.length; i += cm.width) { const code = cm.width === 2 ? (b[i] << 8) | b[i + 1] : b[i]; line += cm.map.get(code) ?? ''; }
  };
  const nl = () => { if (line.trim()) out.push(line); line = ''; };
  const moveTo = (y) => { if (lastY !== null && Math.abs(y - lastY) > 0.5) nl(); lastY = y; };
  for (const [t] of cs.matchAll(tok)) {
    if (t === '[') { arr = []; continue; }
    if (t === ']') { ops.push(arr); arr = null; continue; }
    if (arr) { arr.push(t); continue; }
    if (/^[(<\/\-\d.]/.test(t)) { ops.push(t); continue; }
    switch (t) {
      case 'Tf': font = ops[0]; break;
      case 'Tj': show(ops[0]); break;
      case "'": case '"': nl(); show(ops[ops.length - 1]); break;
      case 'TJ': for (const x of ops[0] ?? []) { if (/^[(<]/.test(x)) show(x); else if (+x < -200) line += ' '; } break;
      case 'Td': case 'TD': if (+ops[1]) { lastY = (lastY ?? 0) + +ops[1]; nl(); } break; // x-only moves are kerning: writers emit real space glyphs
      case 'Tm': moveTo(+ops[5]); break;
      case 'T*': nl(); break;
      case 'ET': if (line && !line.endsWith(' ')) line += ' '; break;
    }
    ops = [];
  }
  nl();
  return out;
}

export function pdfLines(buf) {
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('not a PDF (no %PDF- header)');
  if (/\/Encrypt\b/.test(buf.toString('latin1'))) throw new Error('encrypted PDF: export an unencrypted copy');
  const objs = pdfObjects(buf), get = (n) => objs.get(n);
  const cat = [...objs.values()].find((o) => /\/Type\s*\/Catalog/.test(o.dict));
  const pages = [], seen = new Set(), walk = (n, inherited) => {
    if (seen.has(n)) return; seen.add(n); const o = get(n); if (!o) return;
    const res = val(o.dict, 'Resources') ?? inherited;
    if (/\/Type\s*\/Pages/.test(o.dict)) for (const k of refs(val(o.dict, 'Kids'))) walk(k, res); else pages.push({ o, res });
  };
  for (const r of refs(val(cat?.dict, 'Pages'))) walk(r, null);
  const out = [];
  pages.forEach(({ o, res }, pi) => {
    const rd = refs(res).length && !String(res).startsWith('<<') ? get(refs(res)[0])?.dict : res;
    let fd = val(rd, 'Font'); if (fd && !fd.startsWith('<<')) fd = get(refs(fd)[0])?.dict;
    const fonts = new Map();
    for (const [, name, n] of String(fd ?? '').matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
      const tu = refs(val(get(+n)?.dict, 'ToUnicode'))[0], data = tu && get(tu)?.data;
      fonts.set('/' + name, data ? cmapOf(data.toString('latin1')) : null);
    }
    const cs = refs(val(o.dict, 'Contents')).map((n) => get(n)?.data?.toString('latin1') ?? '').join('\n');
    out.push(...lined(contentText(cs, fonts), () => `page ${pi + 1}`));
  });
  if (!out.length) throw new Error('PDF has no text layer (scanned?): OCR is not supported; export the document as text, DOCX or HTML');
  return out;
}

const KIND = { '.pdf': 'pdf', '.docx': 'docx', '.xlsx': 'xlsx', '.html': 'html', '.htm': 'html', '.zip': 'zip', '.md': 'text', '.markdown': 'text', '.txt': 'text', '.csv': 'text' };
export function linesOf(buf, kind, prefix = '') {
  if (kind === 'pdf') return pdfLines(buf);
  if (kind === 'docx') return docxLines(buf);
  if (kind === 'xlsx') return xlsxLines(buf);
  if (kind === 'html') return htmlLines(buf.toString('utf8'), prefix);
  if (kind === 'text') return textLines(buf.toString('utf8'), prefix);
  if (kind === 'zip') { // Notion/Confluence export bundles
    const out = [];
    for (const [name, b] of readZip(buf)) { const k = KIND[extname(name).toLowerCase()]; if (b && k && k !== 'zip') out.push(...linesOf(b, k, `${name}:`).map((l) => ({ ...l, loc: l.loc.startsWith(name) ? l.loc : `${name}:${l.loc}` }))); }
    return out;
  }
  throw new Error(`unsupported document type "${kind}": use PDF, DOCX, XLSX, HTML, Markdown, text, CSV or a ZIP export of those`);
}

/** path or http(s) URL -> {source, kind, lines:[{text, loc}]} */
export async function readDocument(src, { fetchImpl = fetch, maxBytes = 20 << 20, timeoutMs = 20000 } = {}) {
  if (/^https?:\/\//i.test(src)) {
    const r = await fetchImpl(src, { redirect: 'follow', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error(`GET ${src} -> HTTP ${r.status}${[401, 403].includes(r.status) ? ' (needs sign-in: export the page as PDF/HTML/Markdown and add the file)' : ''}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`document larger than ${maxBytes >> 20} MB`);
    const ct = r.headers.get('content-type') ?? '', ext = extname(new URL(src).pathname).toLowerCase();
    const kind = /pdf/.test(ct) ? 'pdf' : /wordprocessingml/.test(ct) ? 'docx' : /spreadsheetml/.test(ct) ? 'xlsx' : /zip/.test(ct) ? 'zip' : /html/.test(ct) ? 'html' : KIND[ext] ?? 'text';
    return { source: src, kind, lines: linesOf(buf, kind) };
  }
  const kind = KIND[extname(src).toLowerCase()];
  if (!kind) throw new Error(`unsupported file type "${extname(src) || basename(src)}": use .pdf .docx .xlsx .html .md .txt .csv or .zip`);
  return { source: src, kind, lines: linesOf(readFileSync(src), kind) };
}
