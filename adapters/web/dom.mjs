// Shared by web.crawl and web.interact: in-page helpers (selector path, role, accessible name) and the stable item id.
import { createHash } from 'node:crypto';

// Evaluated in the page; defines window.__qn.
export const QN_SRC = `(() => {
  const esc = (s) => CSS.escape(s);
  const sel = (e) => {
    const p = [];
    for (; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e.id && document.querySelectorAll('#' + esc(e.id)).length === 1) { p.unshift('#' + esc(e.id)); break; }
      let i = 1, s = e; while ((s = s.previousElementSibling)) if (s.tagName === e.tagName) i++;
      p.unshift(e.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
    }
    return p.join('>') || 'html';
  };
  const R = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', FORM: 'form', IMG: 'img' };
  const I = { checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', reset: 'button', range: 'slider' };
  const role = (e) => e.getAttribute('role') || (e.tagName === 'INPUT' ? I[e.type] || 'textbox' : R[e.tagName] || 'text');
  const an = (e) => ((e.getAttribute('aria-label') || e.labels?.[0]?.innerText || (e.tagName === 'INPUT' && /^(submit|button|reset)$/.test(e.type) ? e.value : '') || e.innerText || e.placeholder || e.title || e.name || '') + '').trim().slice(0, 200);
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  window.__qn = { sel, role, an, vis };
})()`;

/** Stable id: type + R + hash(route, role, accessible name, selector path). Same element => same id across runs. */
export const stableId = (type, route, role, an, sel) =>
  `${type.toUpperCase()}-R${createHash('sha1').update([route, role, an, sel].join('\0')).digest('hex').slice(0, 8)}`;
