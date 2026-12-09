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
| 30 | OTP boxes lack `autocomplete="one-time-code"` and `inputmode="numeric"` | `/ax/otp` | web.authux |
| 31 | Split OTP boxes: pasting the full code fills nothing, typing does not advance | `/ax/otp` | web.authux |
| 32 | "Resend code" has no cooldown or timer | `/ax/otp` | web.authux |
| 33 | Wrong OTP re-renders the form with no error | `POST /ax/otp` | web.authux (live) |
| 34 | Unlimited wrong OTP attempts (no lockout/throttle) | `POST /ax/otp` | web.authux (live) |
| 35 | Expired OTP (111111) accepted | `POST /ax/otp` | web.authux (live) |
| 36 | Password blocks paste, has no show/hide toggle, `autocomplete="off"` | `/ax/login` | web.authux |
| 37 | Private page lacks `Cache-Control: no-store` (Back after logout shows it) | `/ax/account` | web.authux (live) |
| 38 | Expired session redirects to login without the return URL | `/ax/account` | web.authux (live) |
| 39 | "Remember me" sets only a session cookie | `POST /ax/login` | web.authux (live) |

`/ax-ok/*` is the same flow without these defects; web.authux must report nothing there.
