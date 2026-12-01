// Fails (exit 1) unless the gate verdict is READY or CONDITIONALLY READY.
// usage: node scripts/enforce-gate.mjs [path/to/gate.json]  (default: newest run in .qa-nexus/runs)
import { readFileSync, readdirSync } from 'node:fs';
const latest = () => { const d = '.qa-nexus/runs'; return `${d}/${readdirSync(d).sort().at(-1)}/gate.json`; };
const f = process.argv[2] ?? latest();
const s = JSON.parse(readFileSync(f, 'utf8')).status;
console.log(`gate: ${s} (${f})`);
if (s !== 'READY' && s !== 'CONDITIONALLY READY') { console.error(`::error::Release gate: ${s}`); process.exit(1); }
