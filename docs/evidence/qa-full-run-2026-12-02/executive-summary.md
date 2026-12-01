# Executive summary

Run: 20261201T205338Z-39e9 · Target: /private/tmp/claude-501/qa-full-1796158410 · Mode: AUDIT_ONLY

**Gate: NOT READY**

- open S1 security/auth findings: 1 (limit 0)
- discovery confidence: 0.2 (limit 0.6)

- Tests executed: 118 of 129
- Open defects: 32 (S1:3, S2:6, S3:16, S4:7)
- Dimensions not run: mobile

## Top defects
| ID | Sev | Pri | Class | Title | Route | Status |
|---|---|---|---|---|---|---|
| DEF-0001 | S1 | P2 | CONFIRMED_DEFECT | axe: label - Form elements must have labels | / | OPEN |
| DEF-0002 | S1 | P0 | CONFIRMED_DEFECT | GET /api/admin: accessible without authentication | /api/admin | OPEN |
| DEF-0003 | S1 | P2 | CONFIRMED_DEFECT | axe: image-alt - Images must have alternative text | / | OPEN |
| DEF-0021 | S2 | P2 | CONFIRMED_DEFECT | Signup accepts empty and malformed email | /signup | OPEN |
| DEF-0004 | S2 | P1 | CONFIRMED_DEFECT | Broken link /missing (404) | / | OPEN |
