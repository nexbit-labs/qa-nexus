// Locale folders anywhere in a target (monorepos keep them deep: packages/mobile/src/guest/locales). Each folder is one
// translation set: sets are compared within themselves, never merged (a guest app and a partner app have different keys).
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const NAMES = new Set(['locales', 'locale', 'i18n', 'translations', 'lang', 'messages']);
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', 'ios', 'android', 'Pods', 'vendor']);
const SKIP_RE = /^(build[-_].+|.+\.(app|xcarchive|framework|xcframework|dSYM))$/; // native/build output

/** -> repo-relative posix dirs named like a locale folder that hold a <lang>.json or <lang>/ subfolder of json. Depth-bounded. */
export function findLocaleDirs(target, maxDepth = 7) {
  const out = [];
  const visit = (dir, depth) => {
    let es; try { es = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      if (!e.isDirectory() || e.name.startsWith('.') || SKIP.has(e.name) || SKIP_RE.test(e.name)) continue;
      const p = join(dir, e.name);
      if (NAMES.has(e.name) && hasLocaleFiles(p)) out.push(relative(target, p).split(sep).join('/'));
      else if (depth < maxDepth) visit(p, depth + 1);
    }
  };
  visit(target, 0);
  return out.sort();
}

const LANG = /^[a-z]{2,3}([-_][A-Za-z]{2,4})?$/;
function hasLocaleFiles(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).some((e) => (e.isFile() && e.name.endsWith('.json') && LANG.test(e.name.slice(0, -5)))
      || (e.isDirectory() && LANG.test(e.name) && readdirSync(join(dir, e.name)).some((f) => f.endsWith('.json'))));
  } catch { return false; }
}
