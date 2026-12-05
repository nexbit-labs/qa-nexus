#!/usr/bin/env node
// Onboarding helper: guess the target's baseUrl and start command from files it already has.
// Pure and read-only. `qa-nexus init` imports detectHints()/nextSteps(); running this file directly prints them.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
// Default dev-server ports by dependency. ponytail: static table, extend as stacks are reported.
const DEP_PORT = { next: 3000, 'react-scripts': 3000, nuxt: 3000, '@remix-run/dev': 3000, vite: 5173, '@sveltejs/kit': 5173, astro: 4321, '@angular/cli': 4200, '@nestjs/core': 3000, express: 3000, fastify: 3000 };
const PY_PORT = [[/manage\.py|django/i, 8000], [/uvicorn|fastapi/i, 8000], [/flask/i, 5000]];

export function detectHints(target) {
  const hints = [];
  const add = (port, source, extra = {}) => { if (port && !hints.some((h) => h.port === port && h.source === source)) hints.push({ port: Number(port), source, ...extra }); };
  const pkg = (() => { try { return JSON.parse(read(join(target, 'package.json'))); } catch { return {}; } })();
  const scripts = pkg.scripts ?? {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const startName = ['dev', 'start', 'serve'].find((s) => scripts[s]);
  const startCommand = startName ? `npm run ${startName}` : null;

  // Expo / React Native dev servers serve a phone bundle, not the web app under test.
  const mobile = (body) => /\b(expo|react-native|metro)\b/.test(body);
  for (const [name, body] of Object.entries(scripts)) {
    const m = /(?:--port[= ]|-p[= ]?|PORT=)(\d{2,5})\b/.exec(body);
    if (m && !mobile(body)) add(m[1], `package.json scripts.${name}`);
  }
  for (const [dep, port] of Object.entries(DEP_PORT)) if (deps[dep] && startName) { add(port, `framework default (${dep})`); break; }
  // Monorepo: a web framework in apps/* or packages/* (Next first: it is usually the public site).
  {
    const ws = ['apps', 'packages'].flatMap((d) => { try { return readdirSync(join(target, d)).map((n) => `${d}/${n}`); } catch { return []; } });
    const found = ws.map((d) => { try { return { d, p: JSON.parse(read(join(target, d, 'package.json'))) }; } catch { return null; } }).filter(Boolean)
      .map(({ d, p }) => { const dd = { ...p.dependencies, ...p.devDependencies }, dev = p.scripts?.dev ?? p.scripts?.start ?? '';
        // Hoisted monorepos list the framework only at the root, so the dev script's command counts too.
        const dep = Object.keys(DEP_PORT).find((k) => !['@nestjs/core', 'express', 'fastify'].includes(k) && (dd[k] || dev.trim().split(/\s+/)[0] === k));
        const m = dep && /(?:--port[= ]|-p[= ]?|PORT=)(\d{2,5})\b/.exec(dev); return dep && { d, dep, port: m ? m[1] : DEP_PORT[dep] }; })
      .filter(Boolean).sort((a, b) => (b.dep === 'next') - (a.dep === 'next'));
    for (const f of found) if (f.dep === 'next') hints.unshift({ port: Number(f.port), source: `${f.d} (next)` }); else add(f.port, `${f.d} (${f.dep})`);
  }

  const docker = read(join(target, 'Dockerfile'));
  for (const m of docker.matchAll(/^\s*EXPOSE\s+(\d{2,5})/gim)) add(m[1], 'Dockerfile EXPOSE');
  for (const f of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) {
    for (const m of read(join(target, f)).matchAll(/["']?(\d{2,5}):\d{2,5}["']?/g)) add(m[1], `${f} ports`);
  }

  let envUrl = null;
  for (const f of ['.env.example', '.env.sample', '.env.template']) {
    const env = read(join(target, f));
    const u = /^(?:[A-Z_]*(?:BASE|APP|SITE|PUBLIC)_URL)\s*=\s*["']?(https?:\/\/[^\s"']+)/m.exec(env);
    if (u) { envUrl = u[1]; hints.unshift({ url: u[1], source: `${f} URL` }); }
    const p = /^PORT\s*=\s*["']?(\d{2,5})/m.exec(env);
    if (p) add(p[1], `${f} PORT`);
  }

  if (!hints.length) {
    const files = [read(join(target, 'requirements.txt')), read(join(target, 'pyproject.toml')), existsSync(join(target, 'manage.py')) ? 'manage.py' : ''].join('\n');
    for (const [re, port] of PY_PORT) if (re.test(files)) { add(port, 'python framework default'); break; }
    if (existsSync(join(target, 'pom.xml')) || existsSync(join(target, 'build.gradle'))) add(8080, 'JVM default');
  }
  const first = hints[0];
  const baseUrl = first?.url ?? (first ? `http://localhost:${first.port}` : null);
  return { baseUrl, startCommand, hints };
}

export function nextSteps(target, det = detectHints(target)) {
  const url = det.baseUrl ?? 'http://localhost:3000';
  const lines = [];
  if (det.baseUrl) lines.push(`Detected baseUrl ${det.baseUrl} (${det.hints[0].source})${det.startCommand ? `; start the app with: ${det.startCommand}` : ''}`);
  else lines.push('No baseUrl detected; pass --base-url when the app is running.');
  lines.push('Next:', '  1. npx qa-nexus doctor', '  2. npx qa-nexus discover', `  3. npx qa-nexus run --base-url ${url}`);
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = resolve(process.argv[2] ?? process.cwd());
  console.log(nextSteps(target));
}
