// Root-cause candidates per finding: declared sourceFiles, inventory source for the route, stack traces in evidence/text,
// plus recent commits touching each file. Confidence is a heuristic, not proof.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readJson, writeJson } from '../state.mjs';
import { sourceFile } from './graph.mjs';

const FRAME = /(?:\(|\s|^)((?:[A-Za-z]:)?[\w@./\\ -]*?[\w.-]+\.(?:[mc]?[jt]sx?|vue|svelte|py|java|kt|swift|rb|go)):(\d+)(?::\d+)?/gm;

function framesOf(text, target) {
  const out = [];
  for (const m of text.matchAll(FRAME)) {
    let p = m[1].replace(/^(webpack(-internal)?:\/\/[^/]*\/|file:\/\/)/, '').replace(/^\.\//, '').replace(/\\/g, '/');
    if (p.includes('node_modules')) continue;
    if (isAbsolute(p)) p = relative(target, p).replace(/\\/g, '/');
    if (!p.startsWith('..') && existsSync(join(target, p))) out.push({ file: p, line: Number(m[2]) });
  }
  return out;
}

const recentCommits = (target, file, n = 3) => {
  const r = spawnSync('git', ['log', `-n${n}`, '--format=%h%x09%aI%x09%s', '--', file], { cwd: target, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split('\n').filter(Boolean).map((l) => { const [sha, date, subject] = l.split('\t'); return { sha, date, subject }; }) : [];
};

export function rootCause({ target, runDir, write = true }) {
  target = resolve(target);
  const findings = readJson(join(runDir, 'findings.json'), []);
  const inv = readJson(join(runDir, 'inventory.json'), { items: [] });
  const byRoute = new Map(inv.items.filter((i) => sourceFile(i.source)).map((i) => [i.name, i]));
  const out = findings.map((f) => {
    const c = new Map(); // file -> {file,line,signals:Set,score}
    const add = (file, line, signal, score) => {
      if (!file || !existsSync(join(target, file)) || !statSync(join(target, file)).isFile()) return;
      const e = c.get(file) ?? { file, line: line ?? null, signals: new Set(), score: 0 };
      if (!e.signals.has(signal)) { e.signals.add(signal); e.score = 1 - (1 - e.score) * (1 - score); } // noisy-or: independent signals reinforce
      e.line ??= line ?? null;
      c.set(file, e);
    };
    for (const s of f.sourceFiles ?? []) { const [file, line] = [sourceFile(s), Number(String(s).split(':')[1]) || null]; add(file, line, 'declared', 0.6); }
    const it = byRoute.get(f.route);
    if (it) add(sourceFile(it.source), Number(String(it.source).split(':')[1]) || null, 'inventory-route', 0.4);
    // Evidence files must stay inside the run dir (findings are untrusted data).
    const texts = [f.description, f.actual, f.rootCause];
    for (const e of f.evidence ?? []) {
      const p = resolve(runDir, e);
      if (p.startsWith(resolve(runDir) + sep) && existsSync(p) && statSync(p).isFile() && statSync(p).size < 2e5 && /\.(txt|log|json|md|html)$/i.test(p)) texts.push(readFileSync(p, 'utf8'));
    }
    for (const fr of texts.filter(Boolean).flatMap((t) => framesOf(String(t), target))) add(fr.file, fr.line, 'stack-trace', 0.7);
    const candidates = [...c.values()].map((e) => ({ file: e.file, line: e.line, signals: [...e.signals], commits: recentCommits(target, e.file), confidence: +Math.min(0.95, e.score).toFixed(2) }))
      .sort((a, b) => b.confidence - a.confidence || a.file.localeCompare(b.file)).slice(0, 5);
    return { findingId: f.id, fingerprint: f.fingerprint, title: f.title, candidates, confidence: candidates[0]?.confidence ?? 0 };
  });
  if (write) writeJson(join(runDir, 'rootcause.json'), out);
  return out;
}
