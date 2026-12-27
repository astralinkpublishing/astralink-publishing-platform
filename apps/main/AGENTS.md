# Repository guidance

- Develop from the requested feature branch and review changes from `main` before reconciliation.
- Keep canonical publishing-request staging separate from the regular website build and Netlify target. Use the existing authenticated API, preserve server-authoritative plans, and keep payment collection outside request intake.
- Keep the bookstore, account and checkout behavior intact. Use synthetic staging data and keep credentials outside Git.
- Follow `.github/workflows/canonical-publishing-request.yml` and `docs/CANONICAL_PUBLISHING_REQUEST_STAGING.md` for canonical changes. Run the full unit suite for shared website changes.
