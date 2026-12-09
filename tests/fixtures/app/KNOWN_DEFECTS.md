# Fixture known defects (server.mjs)
| # | Defect | Where | Detected by |
|---|---|---|---|
| 1 | Broken link (404) | `/` -> `/missing` | web.crawl |
| 2 | Form accepts invalid email | `POST /api/signup` | api.contract (expects 400) |
| 3 | 1200px element overflows at 375px | `/` `.wide` | web.crawl (horizontal overflow) |
| 4 | Inconsistent button spacing | `/` `.b1/.b2/.b3` margins 4/23/9px | web.crawl (design-consistency) |
| 5 | img without alt, input without label | `/` | web.crawl (axe) |
| 6 | Misspellings "Recieve", "acount" | `/` | content.spell |
| 7 | `/api/users` returns `username`, contract wants `name` | api | api.contract |
| 8 | `/api/admin` reachable without auth | api | api.contract (expects 401) |
| 9 | `/api/slow` takes 1.5s (budget 500ms) | api | api.contract |
| 10 | JS console error on load | `/` | web.crawl |
| 40 | Empty list renders "latest: undefined" | `/items` (`/api/items` -> `[]`) | web.states (empty) |
| 41 | No loading indicator while `/api/items` is in flight | `/items` | web.states (loading) |
| 42 | HTTP 500 from `/api/items` hangs forever: no error message, no retry | `/items` | web.states (error500) |
| 43 | Network failure: blank list, no error message, uncaught rejection | `/items` | web.states (offline) |
| 44 | 300-char item names overflow the 375px layout | `/items` | web.states (long) |
| 45-49 | reserved for web.states | | |

`/items-ok` fetches the same API and handles every state; web.states must report nothing there. Neither page is linked from `/`.
