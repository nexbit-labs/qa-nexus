import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname, sep, dirname } from 'node:path';
import { findExpoApps } from './expo.mjs';

// Static discovery of a target repo -> inventory.json (see docs/CONTRACTS.md). Regex-based on purpose:
// cheap, no deps, and every item carries file:line so agents can verify it. Runtime crawl (stream B) adds the rest.
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', 'out', 'coverage', '.qa-nexus', 'Pods', 'vendor', '.venv', 'venv', '__pycache__', '.turbo', '.expo', 'DerivedData', '.gradle', 'target']);
const CODE = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '.rb', '.go', '.java', '.kt', '.swift', '.dart', '.php', '.cs', '.prisma', '.html']);
const LANG = { '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.ts': 'typescript', '.tsx': 'typescript', '.py': 'python', '.rb': 'ruby', '.go': 'go', '.java': 'java', '.kt': 'kotlin', '.swift': 'swift', '.dart': 'dart', '.php': 'php', '.cs': 'csharp' };
const MAX_FILES = 8000;
// Not scanned and not counted toward MAX_FILES: assets and generated native/build output. Expo apps keep 80k+ build files
// (build-sim, ios/build) that used to exhaust the cap before the web and API sources were reached.
const ASSET = /\.(png|jpe?g|gif|webp|avif|ico|icns|svg|woff2?|ttf|otf|eot|mp[34]|mov|wav|zip|gz|tgz|a|o|dylib|so|jar|aar|apk|ipa|dex|class|map)$/i;
const SKIP_DIR_RE = /^(build[-_].+|.+\.(app|xcarchive|framework|xcframework|dSYM))$/;
const MAX_BYTES = 512 * 1024;

const FRAMEWORKS = {
  next: ['next', 'web'], react: ['react', 'web'], vue: ['vue', 'web'], '@angular/core': ['angular', 'web'], svelte: ['svelte', 'web'],
  nuxt: ['nuxt', 'web'], vite: ['vite', 'web'], express: ['express', 'api'], fastify: ['fastify', 'api'], koa: ['koa', 'api'],
  '@nestjs/core': ['nestjs', 'api'], hono: ['hono', 'api'], 'react-native': ['react-native', null], expo: ['expo', null],
  '@prisma/client': ['prisma', null], typeorm: ['typeorm', null], mongoose: ['mongoose', null], 'drizzle-orm': ['drizzle', null],
};
const INTEGRATIONS = /^(stripe|razorpay|@?paypal|twilio|@sendgrid|nodemailer|@aws-sdk\/[\w-]+|aws-sdk|firebase|firebase-admin|@firebase\/[\w-]+|@supabase\/[\w-]+|@sentry\/[\w-]+|posthog[\w-]*|mixpanel[\w-]*|@google-cloud\/[\w-]+|googleapis|@googlemaps\/[\w-]+|openai|@anthropic-ai\/sdk|algoliasearch|pusher|socket\.io|ioredis|redis|bullmq|@slack\/[\w-]+|auth0|@clerk\/[\w-]+|next-auth|passport[\w-]*|@react-native-firebase\/[\w-]+|onesignal[\w-]*|react-native-google-mobile-ads|@?mapbox[\w/-]*)$/;

const ARIA = /^(img|image|button|link|text|heading|navigation|main|dialog|alert|list|listitem|tab|tablist|presentation|none|banner|search|form|region|status|menu|menuitem|checkbox|radio|switch|progressbar|slider|combobox|option|row|cell|grid|table|group|article|figure|separator|tooltip|header|summary|adjustable|label)$/;

function walk(root) {
  const files = [];
  const stack = [root];
  while (stack.length && files.length < MAX_FILES) {
    const dir = stack.pop();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !SKIP_DIR_RE.test(e.name) && !e.name.startsWith('.')) stack.push(join(dir, e.name)); continue; }
      if (e.isFile() && !ASSET.test(e.name)) files.push(join(dir, e.name));
    }
  }
  return { files, truncated: stack.length > 0 };
}

const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
const readSafe = (f) => { try { return statSync(f).size <= MAX_BYTES ? readFileSync(f, 'utf8') : null; } catch { return null; } };

// Next.js file route -> URL path: app/(group)/users/[id]/page.tsx -> /users/[id]
function nextRoute(rel) {
  const parts = rel.split('/'); // rel is posix-normalised by the caller
  const i = parts.lastIndexOf('app') >= 0 ? parts.lastIndexOf('app') : parts.lastIndexOf('pages');
  if (i < 0) return null;
  const segs = parts.slice(i + 1).filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@'));
  const file = segs.pop().replace(/\.[^.]+$/, '');
  if (parts[i] === 'app' && !['page', 'route'].includes(file)) return null;
  if (parts[i] === 'pages' && file.startsWith('_')) return null;
  if (parts[i] === 'pages' && file !== 'index') segs.push(file);
  return '/' + segs.join('/');
}

export function discover(target) {
  const { files, truncated } = walk(target);
  const items = [];
  const unreachable = [];
  const add = (type, name, source, meta = {}) => items.push({ type, name, source, meta });
  const stack = { languages: new Set(), frameworks: new Set(), platforms: new Set(), packageManagers: new Set() };
  const deps = new Set();
  const pkgNext = new Map(); // package dir -> depends on next; file routes use the NEAREST package.json (monorepo roots list every dep)
  const isNextFile = (f) => { for (let d = dirname(f); d.length >= target.length; d = dirname(d)) if (nextCfg.has(d) || pkgNext.get(d)) return true; else if (pkgNext.has(d)) return false; return false; };
  const nextCfg = new Set(files.filter((f) => /[/\\]next\.config\.[cm]?[jt]s$/.test(f)).map(dirname)); // hoisted installs: app has no `next` in its own package.json

  // Manifests and lockfiles
  for (const [file, pm] of [['package-lock.json', 'npm'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['requirements.txt', 'pip'], ['pyproject.toml', 'python'], ['Gemfile', 'bundler'], ['go.mod', 'go'], ['pubspec.yaml', 'pub'], ['Podfile', 'cocoapods']]) {
    if (files.some((f) => f.endsWith(sep + file))) stack.packageManagers.add(pm);
  }
  for (const f of files.filter((f) => f.endsWith(sep + 'package.json'))) {
    const pkg = (() => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } })();
    if (!pkg) continue;
    pkgNext.set(dirname(f), !!{ ...pkg.dependencies, ...pkg.devDependencies }.next);
    for (const d of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
      deps.add(d);
      if (FRAMEWORKS[d]) { stack.frameworks.add(FRAMEWORKS[d][0]); if (FRAMEWORKS[d][1]) stack.platforms.add(FRAMEWORKS[d][1]); }
      if (INTEGRATIONS.test(d)) add('integration', d, `${relative(target, f).split(sep).join('/')}:1`);
    }
  }
  // Python manifests: name match only, no version parsing
  const PY = { fastapi: 'api', flask: 'api', django: 'api', starlette: 'api', sanic: 'api', sqlalchemy: null, sqlmodel: null };
  for (const f of files.filter((f) => /(^|[/\\])(requirements[\w.-]*\.txt|pyproject\.toml)$/.test(f))) {
    const t = readSafe(f)?.toLowerCase() ?? '';
    for (const [d, pf] of Object.entries(PY)) if (new RegExp(`(^|[\\s"'\\[,])${d}(?![\\w-])`, 'm').test(t)) { stack.frameworks.add(d); if (pf) stack.platforms.add(pf); }
  }
  if (files.some((f) => /(^|[/\\])(build\.gradle(\.kts)?|AndroidManifest\.xml)$/.test(f))) stack.platforms.add('android');
  if (files.some((f) => /\.xcodeproj[/\\]|Info\.plist$/.test(f)) || deps.has('expo') || deps.has('react-native') && existsSync(join(target, 'ios'))) stack.platforms.add('ios');
  if (deps.has('expo') || deps.has('react-native') && existsSync(join(target, 'android'))) stack.platforms.add('android');

  for (const f of files) {
    const ext = extname(f);
    if (LANG[ext]) stack.languages.add(LANG[ext]);
    if (!CODE.has(ext)) continue;
    const rel = relative(target, f).split(sep).join('/');
    if (/(^|[/\\])(tests?|__tests__|e2e|spec)[/\\]|\.(test|spec)\.[jt]sx?$/.test(rel)) continue;

    // Next.js file routes
    if (/(^|[/\\])(app|pages)[/\\]/.test(rel) && /\.(tsx?|jsx?|mjs)$/.test(ext) && isNextFile(f)) {
      const r = nextRoute(rel);
      if (r) {
        const isApi = /[/\\]route\.[jt]sx?$/.test(rel) || r.startsWith('/api');
        add(isApi ? 'api' : 'route', r, `${rel}:1`, isApi ? { framework: 'next' } : {});
      }
    }

    const text = readSafe(f);
    if (!text) continue;
    const scan = (re, fn) => { for (const m of text.matchAll(re)) fn(m, `${rel}:${lineOf(text, m.index)}`); };

    // Express / Fastify / Koa / Hono style (not Python decorators, handled below)
    scan(/(?<!@)\b(?:app|router|server|api|fastify|r)\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)['"`]/g, (m, src) => add('api', `${m[1].toUpperCase()} ${m[2]}`, src));
    if (ext === '.py') {
      // FastAPI / Flask decorators; APIRouter(prefix=...) is prepended per router variable
      const prefix = {};
      for (const m of text.matchAll(/(\w+)\s*=\s*APIRouter\([^)]*prefix\s*=\s*['"]([^'"]*)['"]/g)) prefix[m[1]] = m[2];
      scan(/@(\w+)\.(get|post|put|patch|delete)\(\s*['"](\/[^'"]*)['"]/g, (m, src) => add('api', `${m[2].toUpperCase()} ${(prefix[m[1]] ?? '') + m[3]}`, src, { framework: 'python' }));
      scan(/@\w+\.route\(\s*['"](\/[^'"]*)['"]/g, (m, src) => add('api', `GET ${m[1]}`, src, { framework: 'flask' }));
      scan(/^class\s+(\w+)\((?:\w+\.)?(?:BaseModel|Model|SQLModel|Base|DeclarativeBase)\)/gm, (m, src) => add('entity', m[1], src, { orm: 'python' }));
    }
    // Roles referenced in guards/checks: requireRole('admin'), role === 'admin', role: 'admin', Depends(require_role("admin"))
    scan(/\b(?:requireRole|hasRole|require_role|has_role|Roles|authorize)\(\s*\[?\s*['"`](\w+)['"`]/g, (m, src) => add('role', m[1], src));
    if (ext !== '.html') scan(/\b(?:role|userRole|user\.role)\s*(?:===?|!==?|:)\s*['"`](\w+)['"`]/g, (m, src) => { if (!ARIA.test(m[1])) add('role', m[1], src); });
    if (/\b(?:res\.render|sendFile|express\.static|FileResponse|HTMLResponse|render_template|StaticFiles)\(|[`'"]\s*<(?:!doctype html|html[\s>])/i.test(text)) stack.platforms.add('web');
    // NestJS
    const ctrl = /@Controller\(\s*['"`]([^'"`]*)['"`]/.exec(text)?.[1] ?? (/@Controller\(\s*\)/.test(text) ? '' : null);
    if (ctrl !== null) {
      scan(/@(Get|Post|Put|Patch|Delete)\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g, (m, src) =>
        add('api', `${m[1].toUpperCase()} /${[ctrl, m[2] ?? ''].filter(Boolean).join('/')}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1'), src, { framework: 'nestjs' }));
    }
    // Client-side routers (react-router, vue-router)
    scan(/<Route\b[^>]*\bpath=\{?\s*['"`]([^'"`]+)['"`]/g, (m, src) => add('route', m[1], src));
    scan(/\{\s*path:\s*['"`](\/[^'"`]*)['"`]\s*,\s*(?:element|component|name|redirect)/g, (m, src) => add('route', m[1], src));
    // Entities
    if (ext === '.prisma') {
      scan(/^model\s+(\w+)\s*\{/gm, (m, src) => add('entity', m[1], src, { orm: 'prisma' }));
      scan(/^enum\s+(\w*Role\w*)\s*\{([^}]*)\}/gm, (m, src) => m[2].split(/\s+/).filter((v) => /^\w+$/.test(v)).forEach((v) => add('role', v, src)));
    }
    scan(/@Entity\([^)]*\)\s*(?:export\s+)?class\s+(\w+)/g, (m, src) => add('entity', m[1], src, { orm: 'typeorm' }));
    scan(/\b(?:pg|mysql|sqlite)Table\(\s*['"`](\w+)['"`]/g, (m, src) => add('entity', m[1], src, { orm: 'drizzle' }));
    scan(/mongoose\.model\(\s*['"`](\w+)['"`]/g, (m, src) => add('entity', m[1], src, { orm: 'mongoose' }));
    // Roles declared as TS enums / union types
    scan(/enum\s+\w*Role\w*\s*\{([^}]*)\}/g, (m, src) => m[1].split(',').map((v) => v.split('=')[0].trim()).filter((v) => /^\w+$/.test(v)).forEach((v) => add('role', v, src)));
    // Forms in markup
    scan(/<form\b[^>]*>/g, (m, src) => add('form', (/\b(?:name|id|aria-label)=["']([^"']+)["']/.exec(m[0])?.[1]) ?? 'form', src));
  }

  if (files.some((f) => f.endsWith('.html')) && !stack.platforms.size) stack.platforms.add('web');
  if (truncated) unreachable.push({ what: 'files beyond the first ' + MAX_FILES, reason: 'repo too large for static scan limit' });
  unreachable.push({ what: 'runtime-only routes, pages and states', reason: 'static scan; runtime crawl (web.crawl) needed' });

  // Dedupe (type+name), keep first source; stable ordering by source then name; IDs <TYPE>-<NNN>.
  const seen = new Map();
  for (const it of items) { const k = `${it.type}|${it.name}`; if (!seen.has(k)) seen.set(k, it); }
  const sorted = [...seen.values()].sort((a, b) => a.source.localeCompare(b.source, 'en', { numeric: true }) || a.name.localeCompare(b.name));
  const counters = {};
  for (const it of sorted) it.id = `${it.type.toUpperCase()}-${String((counters[it.type] = (counters[it.type] ?? 0) + 1)).padStart(3, '0')}`;

  const has = (t) => sorted.some((i) => i.type === t);
  const confidence = Math.min(1, +(0.2 + (stack.frameworks.size ? 0.2 : 0) + (has('route') ? 0.2 : 0) + (has('api') ? 0.2 : 0) + (has('entity') ? 0.1 : 0) + (stack.packageManagers.size ? 0.1 : 0)).toFixed(2));

  const mobileApps = findExpoApps(target);
  return {
    ...(mobileApps.length ? { mobileApps } : {}),
    stack: Object.fromEntries(Object.entries(stack).map(([k, v]) => [k, [...v].sort()])),
    confidence,
    items: sorted.map(({ id, type, name, source, meta }) => ({ id, type, name, source, meta })),
    unreachable,
  };
}
