# python-fastapi

FastAPI JSON API (OpenAPI at `/openapi.json`) plus static HTML front (`static/`). Start: `uv run uvicorn main:app --port 4602` (uv installs fastapi/uvicorn from `pyproject.toml`). Config: `.qa-nexus.example.json`, API checks in `contracts.json`.

## Known defects (8)
| # | Defect | Where | Expected detector |
|---|---|---|---|
| 1 | `/api/tasks` returns `name`, contract wants `title` | api | api.contract |
| 2 | `POST /api/tasks` accepts empty title (expects 422) | api | api.contract |
| 3 | `GET /api/tasks/999` returns 200 instead of 404 | api | api.contract |
| 4 | `/api/admin/stats` has no role check (expects 403) | api | api.contract |
| 5 | `/api/report` takes 1.2 s (budget 500 ms) | api | api.contract |
| 6 | Broken link `/help` (404) | `/` | web.crawl |
| 7 | 1000px bar overflows at 375px | `/` | web.crawl |
| 8 | `<img>` without alt | `/` | web.crawl (axe) |
| + | Typos "Mannage", "taks" | `/` | content.spell |
