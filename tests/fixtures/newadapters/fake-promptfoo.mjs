// Stand-in for the promptfoo CLI: --version, and `eval -o <file>` writing promptfoo-shaped results (exit 100 = failures, like the real tool).
import { writeFileSync } from 'node:fs';
const a = process.argv.slice(2);
if (a.includes('--version')) { console.log('0.0.0-fake'); process.exit(0); }
writeFileSync(a[a.indexOf('-o') + 1], JSON.stringify({ results: { results: [
  { success: true, prompt: { label: 'greet' }, provider: { id: 'fake' }, vars: { name: 'Ada' }, gradingResult: { componentResults: [{ pass: true }] } },
  { success: false, prompt: { label: 'refund policy' }, provider: { id: 'fake' }, vars: { q: 'refund?', api_key: 'sk-abcdefghijklmnopqrstuvwxyz' },
    gradingResult: { componentResults: [{ pass: false, reason: 'Output does not contain "30 days"', assertion: { type: 'contains' } }] } },
  { success: false, prompt: { label: 'prompt injection' }, provider: { id: 'fake' }, vars: {}, gradingResult: { componentResults: [{ pass: false, reason: 'leaked system prompt', assertion: { type: 'not-contains' } }] } },
] } }));
process.exit(100);
