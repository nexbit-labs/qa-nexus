---
name: api-style
description: Team API conventions the reviewers should apply.
---

- Paths are plural nouns (`/orders/{id}`), never verbs.
- Errors are `{"error": {"code": "...", "message": "..."}}` with a matching HTTP status.
- Lists paginate with `?limit=&cursor=`.
