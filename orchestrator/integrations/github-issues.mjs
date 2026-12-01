// GitHub issues via the `gh` CLI. Auth: GH_TOKEN or GITHUB_TOKEN from env.
import { spawnSync } from 'node:child_process';
import { issueText } from './common.mjs';

export default {
  name: 'github-issues',
  needs: (cfg, env) => (env.GH_TOKEN || env.GITHUB_TOKEN ? [] : ['GH_TOKEN']), // either token works
  build(f, cfg) {
    const { title, body } = issueText(f);
    return { repo: cfg.repo ?? null, title, body, labels: [...(cfg.labels ?? ['qa-nexus']), `severity:${f.severity}`] };
  },
  async send(p, cfg, env, ctx) {
    const token = env.GH_TOKEN || env.GITHUB_TOKEN;
    if (!token) throw new Error('missing credentials in env: GH_TOKEN or GITHUB_TOKEN');
    const args = ['issue', 'create', '--title', p.title, '--body', p.body, ...p.labels.flatMap((l) => ['--label', l]), ...(p.repo ? ['--repo', p.repo] : [])];
    const run = ctx.gh ?? ((a) => spawnSync(cfg.ghBin ?? 'gh', a, { encoding: 'utf8', env: { ...env, GH_TOKEN: token }, cwd: ctx.cwd }));
    const r = run(args);
    if (r.status !== 0) throw new Error(`gh exited ${r.status}: ${String(r.stderr).trim().split('\n').pop()}`);
    const url = String(r.stdout).trim().split('\n').pop();
    return { key: url.split('/').pop(), url };
  },
};
