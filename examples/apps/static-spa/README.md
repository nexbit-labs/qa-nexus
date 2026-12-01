# static-spa

Frontend-only SPA, no build step: vanilla ES modules, History-API router (`public/app.js`), served by a dependency-free Node server with SPA fallback. Start: `PORT=4603 node server.mjs`. Config: `.qa-nexus.example.json`, checks in `contracts.json`. Client routes: `/`, `/pricing`, `/team/:id`, `/contact`.

## Known defects (7)
| # | Defect | Where | Expected detector |
|---|---|---|---|
| 1 | Typos "Recieve", "relase" | `/` | content.spell |
| 2 | 900px hero overflows at 375px | `/` | web.crawl |
| 3 | Console error on route render | `/pricing` | web.crawl |
| 4 | `<img>` without alt | `/pricing` | web.crawl (axe) |
| 5 | Unknown paths return 200 + shell (soft 404) | server | api.contract |
| 6 | `<input>` without label | `/contact` | web.crawl (axe) |
| 7 | `/config.json` has `api`, contract wants `apiBase` | static | api.contract |
| + | Nav link `/careers` has no client route (renders "Page not found") | nav | not detectable by quick/ui (client-side soft 404); needs an agent |
