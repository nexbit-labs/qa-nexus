# node-express-spa

Express 4 server-rendered pages + vanilla JS fetch, REST API under `/api`, cookie-based role check on `/admin`. Start: `npm install && PORT=4601 npm start`. Config: `.qa-nexus.example.json` (copy to `.qa-nexus/config.json`), API checks in `contracts.json`.

## Known defects (9)
| # | Defect | Where | Expected detector |
|---|---|---|---|
| 1 | `/api/products` returns `title`, contract wants `name` | api | api.contract |
| 2 | Broken link `/old-deals` (404) | `/` | web.crawl |
| 3 | Typos "Recieve", "shiping" | `/` | content.spell |
| 4 | 1100px banner overflows at 375px | `/` | web.crawl |
| 5 | `<input>` without label, `<img>` without alt | `/products` | web.crawl (axe) |
| 6 | Console error on load | `/products` | web.crawl |
| 7 | `POST /api/products` accepts negative price (expects 400) | api | api.contract |
| 8 | `/api/admin/users` has no role check (page `/admin` does) | api | api.contract |
| 9 | `/api/reports` takes 1.2 s (budget 500 ms) | api | api.contract |
