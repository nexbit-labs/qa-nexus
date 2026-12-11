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
| 11 | "Use my current location" calls geolocation but leaves the address typed by hand; city/state not derived from the PIN code; no autocomplete | `/address` | ux.friction |
| 12 | The same phone number asked twice (mobile + delivery updates) | `/contact` | ux.friction |
| 13 | Server accepts PIN codes (and blank PAN) the client pattern/required rejects | `/details` -> `POST /api/details` | web.forms (client/server disagree) |
| 14 | Mobile/name error shown in a banner ~600px above the field | `/details` | web.forms (error not next to field) |
| 15 | No double-submit guard: two clicks create two records | `/details` | web.forms (double submit) |
| 16 | Malformed PAN accepted by client and server | `/details` | web.forms (malformed format) |
| 17 | Server-rejected PIN code re-renders the form with every field empty | `POST /shipping` (422) | web.forms (input cleared) |
| 18 | Successful POST answers 200 instead of a redirect: reload re-submits | `POST /shipping` | web.forms (reload after submit) |
| 20 | Granted geolocation ignored (page unchanged) | `/geo/stores` | web.location |
| 21 | Denied geolocation leaves the spinner forever | `/geo/stores` | web.location |
| 22 | No `options.timeout`: a stalled position request never settles | `/geo/stores` | web.location |
| 23 | Map SDK/tile failure leaves an empty box | `/geo/stores` | web.location |
| 24 | Address suggestions pickable by mouse only | `/geo/stores` | web.location |

Side effects of the same pages, also reported by web.forms: `/details` name `maxlength=40` is not enforced by the server, `/shipping` city is not validated server-side.
