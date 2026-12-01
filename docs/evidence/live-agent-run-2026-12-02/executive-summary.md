# Executive summary

Run: 20261201T203851Z-8ca3 · Target: /private/tmp/claude-501/qa-live-1796157513 · Mode: AUDIT_ONLY

**Gate: NOT READY**

- open S1 security/auth findings: 1 (limit 0)
- build passes: no build result (limit PASSED) - not verified
- discovery confidence: 0.2 (limit 0.6)

- Tests executed: 71 of 77
- Open defects: 23 (S1:3, S2:5, S3:14, S4:1)
- Dimensions not run: content, performance, mobile

## Top defects
| ID | Sev | Pri | Class | Title | Route | Status |
|---|---|---|---|---|---|---|
| DEF-0001 | S1 | P2 | CONFIRMED_DEFECT | axe: label - Form elements must have labels | / | OPEN |
| DEF-0002 | S1 | P0 | CONFIRMED_DEFECT | GET /api/admin: accessible without authentication | /api/admin | OPEN |
| DEF-0003 | S1 | P2 | CONFIRMED_DEFECT | axe: image-alt - Images must have alternative text | / | OPEN |
| DEF-0004 | S2 | P1 | CONFIRMED_DEFECT | Broken link /missing (404) | / | OPEN |
| DEF-0005 | S2 | P1 | CONFIRMED_DEFECT | POST /api/signup: unexpected status | /api/signup | OPEN |
