// Example: programmatic run. node sdk/examples/run-profile.mjs <target> [provider]
import { runProfile } from '../index.mjs';

const [target, provider] = process.argv.slice(2);
const r = await runProfile({ target, profile: 'quick', provider });
console.log(r.gate.status, `${r.findings.length} findings`, r.runDir);
