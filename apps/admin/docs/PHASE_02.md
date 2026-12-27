# Phase 02 — Independent admin shell

Implemented: responsive navigation (seven modules plus Settings), hash-based route and record selection, dashboard metrics and linked daily actions, searchable/filterable read-only directories, project outline and connection-status screen. All data is synthetic; no auth simulation, production integration, network mutations, real payments or personal records.

Original brand SVG copied unchanged from Astralink commit 8c8b6be59cbd080965da50095bae4baf404af5b9 at public/assets/aistudio/02_Horizontal_a6c5acb3.svg. Workspace uses existing navy/copper/slate direction and Plus Jakarta Sans font stack; no external font request in this preview (local/system fallback).

## Run locally
Node 22. Run npm install, npm test, npm run build, then npm run dev. The dev server listens only on loopback. No environment variables needed. Dependency versions are directly pinned; a generated lockfile and full dependency audit must follow before release. Do not publish an unauthenticated production admin.

## Validation (30 November 2026)
- Passed 3/3 Node 22 unit tests (routes, minor-unit balance, search) on local copies whose Git blob hashes matched the committed source and test files exactly.
- Full dependency installation, build/typecheck and browser acceptance are pending: the local test environment could not resolve registry.npmjs.org (EAI_AGAIN). No package lockfile or hosted preview was generated.

## Remaining acceptance checklist
- Verify dependency install, generate and review lockfile, run build and typecheck.
- Check desktop and mobile navigation, keyboard focus, table horizontal scroll, URL deep links and browser history.
- Check search, status filtering, linked daily actions and demo-only notice.
- Verify no external production calls and no real data.
- Review draft PR before merging. Phase 01 remains its own draft; Phase 02 is stacked on that branch. No deployment requested.
