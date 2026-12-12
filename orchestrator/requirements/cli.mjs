// `qa-nexus requirements ...`, mounted by bin/qa-nexus.mjs.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { writeJson } from '../state.mjs';
import { policyFetch } from '../policy.mjs';
import { addDocument, loadStore, loadCases, reqDir, FORMATS, xlsx, caseRows, csv } from './index.mjs';

const USAGE = 'usage: qa-nexus requirements add <file|url> | list | cases [--format csv|xlsx|testrail|zephyr|xray] [--output FILE] | rtm [--format md|csv|xlsx|json] [--output FILE]';
const RTM_HEAD = ['Requirement', 'Text', 'Source', 'Priority', 'RTM', 'Cases', 'Case results', 'Linked items', 'Tests', 'Defects'];
const rtmRows = (t) => t.requirements.map((r) => [r.id, r.title, r.source ?? '', r.priority ?? '', r.rtm, r.cases.map((c) => c.id).join(' '), r.cases.map((c) => `${c.id}:${c.result}`).join(' '), r.items.join(' '), r.tests.length, r.findings.join(' ')]);

export default function requirementsCommands({ target, opt, rest, out, die, currentRun, loadConfig }) {
  const save = (file, body) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); return file; };
  return {
    async requirements() {
      const sub = rest[0];
      if (sub === 'add') {
        if (!rest[1]) die(USAGE);
        const config = loadConfig();
        const r = await addDocument(target, rest[1], { fetchImpl: (u, init) => policyFetch(u, { ...init, redirect: 'follow' }, { config, target }) })
          .catch((e) => die(`${rest[1]}: ${e.message}`));
        return out([`${r.kind} ${r.source}: ${r.lines} lines, ${r.found} requirement(s) found`, `added ${r.added.length}${r.added.length ? ` (${r.added.join(', ')})` : ''}, updated ${r.updated.length}; store has ${r.total} requirement(s), ${r.cases} test case(s)`, `next: qa-nexus requirements cases --format xlsx   |   qa-nexus requirements rtm (after a run)`].join('\n'), r);
      }
      if (sub === 'list') { const s = loadStore(target); return out(s.map((r) => `${r.id.padEnd(9)} ${r.priority} ${r.kind.padEnd(11)} ${r.vague.length ? '[unspecified] ' : ''}${r.text}`).join('\n') || 'no requirements yet: qa-nexus requirements add <file|url>', s); }
      if (sub === 'cases') {
        const f = opt.format ?? 'csv', cases = loadCases(target), reqs = loadStore(target);
        if (!cases.length) die('no test cases: qa-nexus requirements add <file|url> first');
        if (f !== 'xlsx' && !FORMATS[f]) die(USAGE);
        const file = resolve(opt.output ?? join(reqDir(target), `cases.${f === 'xlsx' ? 'xlsx' : f === 'csv' ? 'csv' : `${f}.csv`}`));
        save(file, f === 'xlsx' ? xlsx([['Test cases', caseRows(cases)]]) : FORMATS[f](cases, reqs));
        return out(`${cases.length} test case(s) for ${reqs.length} requirement(s) -> ${file}`, { file, cases: cases.length });
      }
      if (sub === 'rtm') {
        const dir = currentRun(), { traceability } = await import('../intel/traceability.mjs');
        const t = traceability({ target, runDir: dir, config: loadConfig() });
        if (!t.requirements.length) die('no requirements: qa-nexus requirements add <file|url> (or config.requirements)');
        // Gaps become findings on the next consolidation (resume/report): keyword links are leads, so confidence stays low.
        const missing = t.requirements.filter((r) => r.rtm === 'not implemented');
        writeJson(join(dir, 'results', 'requirements.rtm.json'), {
          adapter: 'requirements.rtm', tool: 'qa-nexus', toolVersion: null, status: missing.length ? 'FAILED' : 'PASSED', blocker: null, startedAt: new Date().toISOString(), durationMs: 0,
          tests: t.requirements.map((r) => ({ id: `requirements.rtm.${r.id}`, itemId: r.id, category: 'requirements', status: r.rtm === 'not implemented' ? 'FAILED' : r.rtm === 'unspecified' ? 'BLOCKED' : 'PASSED', durationMs: 0, message: `${r.rtm}: ${r.items.length} linked item(s), ${r.cases.length} case(s)` })),
          findings: missing.map((r) => ({ id: null, title: `Requirement ${r.id} has no implementation found`, description: r.title, category: 'functional', classification: 'MISSING_FEATURE', severity: r.priority === 'P1' ? 'S2' : 'S3', priority: r.priority ?? 'P2', confidence: 0.5, verification: 'UNVERIFIED', route: null, feature: r.id, platform: 'web', role: null, preconditions: null, steps: [`read ${r.source ?? 'the requirement'}`, 'look for a screen, route or API that implements it'], expected: r.title, actual: 'no route, page, element or API matched the requirement (keyword match: a lead, verify by hand)', evidence: ['traceability.json'], sourceFiles: [], rootCause: null, impact: null, remediation: 'implement it, or correct/link the requirement (config.requirements[].items)', reportedBy: 'requirements.rtm', verifiedBy: null, duplicates: [], status: 'OPEN' })),
        });
        const f = opt.format ?? 'md', base = join(dir, 'reports', 'rtm');
        const file = resolve(opt.output ?? `${base}.${f}`);
        if (f === 'json') save(file, JSON.stringify(t, null, 2));
        else if (f === 'csv') save(file, csv([RTM_HEAD, ...rtmRows(t)]));
        else if (f === 'xlsx') save(file, xlsx([['RTM', [RTM_HEAD, ...rtmRows(t)]], ['Test cases', caseRows(loadCases(target))]]));
        else if (f === 'md') save(file, `# Requirements traceability\n\n${Object.entries(t.rtm).map(([k, v]) => `${k}: ${v}`).join(', ')}\n\n| ${RTM_HEAD.join(' | ')} |\n|${RTM_HEAD.map(() => '---').join('|')}|\n${rtmRows(t).map((r) => `| ${r.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`).join('\n')}\n`);
        else die(USAGE);
        return out([...t.requirements.map((r) => `${r.rtm.padEnd(16)} ${r.id.padEnd(9)} ${r.title.slice(0, 90)}`), `-> ${file}`, missing.length ? `${missing.length} not implemented: findings in results/requirements.rtm.json (applied on the next resume/report)` : ''].filter(Boolean).join('\n'), { ...t, file });
      }
      die(USAGE);
    },
  };
}
