// Example provider: a stub that answers with an empty findings object. Use it as the template for a real backend.
// Register with config.extensions.providers: ["./path/to/provider-echo.mjs"], then `qa-nexus agents run --provider echo`.
import { defineProvider } from '../index.mjs';

export default defineProvider({
  id: 'echo',
  async available() {
    return { ok: true, reason: 'always available' };
  },
  // o.prompt is the complete prompt (agent .md + task context + output format). Send it anywhere, return the reply text.
  async runAgent(o) {
    const output = JSON.stringify({ summary: `echo provider saw ${o.prompt.length} chars for ${o.task.id}`, tests: [], findings: [] });
    return { status: 'DONE', tokens: Math.ceil(o.prompt.length / 4), output };
  },
});
