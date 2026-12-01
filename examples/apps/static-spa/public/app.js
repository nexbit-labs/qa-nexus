// Vanilla history-API router. Pages render client-side; defects are intentional, see README.md.
const routes = [
  { path: '/', component: () => '<h1>Acme</h1><div class="hero">Recieve updates about our new relase.</div>' }, // DEFECT 1: typos; DEFECT 2: 900px hero overflows at 375px
  { path: '/pricing', component: () => { console.error('pricing: failed to load plan prices'); return '<h1>Pricing</h1><img src="/plan.svg"><p>From $9/mo.</p>'; } }, // DEFECT 3: console error; DEFECT 4: img without alt
  { path: '/team/:id', component: (p) => `<h1>Team member ${p.id}</h1><a href="/">Back</a>` },
  { path: '/contact', component: () => '<h1>Contact</h1><form id="contact"><input name="email" placeholder="email"><button>Send</button></form>' }, // DEFECT 6: input without label
];
const match = (path) => {
  for (const r of routes) {
    const names = [];
    const re = new RegExp('^' + r.path.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$');
    const m = re.exec(path);
    if (m) return r.component(Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
  return '<h1>Page not found</h1>'; // /careers is linked in the nav but has no route
};
const render = () => { document.getElementById('app').innerHTML = match(location.pathname); };
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (a) { e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); render(); }
});
addEventListener('popstate', render);
render();
