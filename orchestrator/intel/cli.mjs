// CLI handlers for history / impact / publish / intel, mounted by bin/qa-nexus.mjs (Object.assign into its command table).
import { join } from 'node:path';
import { readJson, writeJson, loadState } from '../state.mjs';

export default function intelCommands({ target, opt, rest, out, die, currentRun, loadConfig }) {
  const cfg = loadConfig;
  return {
    // qa-nexus history [record|flaky|ledger|readiness] [--run ID] [--json]
    async history() {
      const H = await import('../history/index.mjs');
      const sub = rest[0] ?? 'summary';
      if (sub === 'record') {
        const dir = currentRun(), config = cfg();
        const r = H.recordRun(dir, config);
        if (r.regressions.length) { const { evaluateGate } = await import('../gate.mjs'); evaluateGate(dir, config); } // regression findings count toward the gate
        return out([`recorded ${r.summary.runId} (${r.summary.gate?.status ?? 'no gate'}, coverage ${r.summary.coverage?.pct ?? '-'}%)`,
          ...(r.regressions.length ? [`REGRESSIONS: ${r.regressions.map((x) => `${x.id} ${x.title}`).join('; ')}`] : []),
          ...(r.summary.delta ? [`vs ${r.summary.delta.previousRunId}: coverage ${fmt(r.summary.delta.coveragePct)}, open findings ${fmt(r.summary.delta.openFindings)}`] : []),
          ...(r.pruned || r.evidencePruned.length ? [`retention: ${r.pruned} run(s) trimmed, evidence pruned for ${r.evidencePruned.length}`] : [])].join('\n'), r);
      }
      if (sub === 'flaky') { const f = H.detectFlaky(target); return out(f.length ? f.map((x) => `${x.id}  ${x.reason} (${x.flips} flips over ${x.runs} runs)`).join('\n') : 'no flaky tests', f); }
      if (sub === 'ledger') { const l = H.readLedger(target); return out(Object.values(l).map((e) => `${e.id ?? '-'} ${e.status.padEnd(5)} ${e.severity} first ${e.firstSeen.runId} last ${e.lastSeen.runId}${e.fixedIn ? ` fixed ${e.fixedIn}` : ''}${e.recurrences ? ` recurred x${e.recurrences}` : ''}  ${e.title}`).join('\n') || 'ledger empty', l); }
      if (sub === 'summary' || sub === 'readiness') {
        const r = H.readinessHistory(target);
        return out(r.map((x) => `${x.runId}  ${x.status.padEnd(22)} coverage ${x.coveragePct ?? '-'}%`).join('\n') || 'no history yet. Record with: qa-nexus history record', r);
      }
      die(`usage: qa-nexus history [summary|record|flaky|ledger|readiness]`);
    },

    // qa-nexus impact --base <ref> [--head <ref>]
    async impact() {
      if (!opt.base) die('usage: qa-nexus impact --base <ref> [--head <ref>]');
      const { analyzeImpact } = await import('./impact.mjs');
      const r = analyzeImpact({ target, base: opt.base, head: opt.head ?? 'HEAD', config: cfg() });
      out([`${r.changedFiles.length} changed file(s), ${r.affected.length} affected item(s)`, ...r.affected.map((a) => `  risk ${String(a.risk).padStart(3)}  ${a.id} ${a.name} (${a.via}: ${a.viaFile})`),
        'diff task order:', ...r.order.map((o) => `  ${o.priority.toString().padStart(3)}  ${o.task}${o.items.length ? `  [${o.items.join(', ')}]` : ''}`)].join('\n'), r);
    },

    // qa-nexus publish --to github|jira|azure|notify|otel|sentry [--apply]
    async publish() {
      const { publish, NAMES } = await import('../integrations/index.mjs');
      if (!NAMES.includes(opt.to)) die(`usage: qa-nexus publish --to <${NAMES.join('|')}> [--apply]   (dry-run without --apply)`);
      const r = await publish(opt.to, { target, runDir: currentRun(), config: cfg(), apply: !!opt.apply });
      const lines = [`${r.name}: ${r.mode}${r.reason ? ` (${r.reason})` : ''}`];
      for (const i of r.items ?? []) lines.push(`  ${i.action} ${i.findingId}${i.url ? ` ${i.url}` : ''}${i.error ? ` ${i.error}` : ''}`, ...(i.payload && !opt.json ? [indent(JSON.stringify(i.payload, null, 2))] : []));
      if (r.payload && !opt.json) lines.push(indent(JSON.stringify(r.payload, null, 2)));
      if (r.correlations) lines.push(...r.correlations.map((c) => `  ${c.findingId} <-> ${c.sentryIssue} (${c.reason})`));
      if (r.file) lines.push(`  wrote ${r.file}`);
      out(lines.join('\n'), r);
      if (r.items?.some((i) => i.action === 'error') || r.ok === false) process.exitCode = 1;
    },

    // qa-nexus intel depmap|rootcause|traceability|dedupe-tests
    async intel() {
      const sub = rest[0];
      if (sub === 'depmap') { const m = (await import('./depmap.mjs')).buildDepMap(target); return out(m.mermaid, m); }
      if (sub === 'dedupe-tests') { const r = (await import('./dedupe-tests.mjs')).dedupeTests({ target }); return out(`${r.scanned} tests, ${r.exact.length} exact duplicate group(s), ${r.near.length} near-duplicate pair(s)`, r); }
      if (sub === 'rootcause') { const r = (await import('./rootcause.mjs')).rootCause({ target, runDir: currentRun() }); return out(r.map((x) => `${x.findingId} ${x.title}\n${x.candidates.map((c) => `    ${c.confidence} ${c.file}${c.line ? ':' + c.line : ''} [${c.signals.join(',')}]`).join('\n')}`).join('\n'), r); }
      if (sub === 'traceability') { const r = (await import('./traceability.mjs')).traceability({ target, runDir: currentRun(), config: cfg() }); return out(r.requirements.map((x) => `${x.status.padEnd(24)} ${x.id} ${x.title}`).join('\n') || 'no requirements (config.requirements or docs/requirements*.md)', r); }
      die('usage: qa-nexus intel <depmap|rootcause|traceability|dedupe-tests>');
    },
  };
}

const fmt = (n) => (n == null ? '-' : n > 0 ? `+${n}` : String(n));
const indent = (s) => s.replace(/^/gm, '    ');
