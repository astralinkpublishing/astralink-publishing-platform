# Astralink Admin 3.0

Private internal publishing workspace for a small team. Enter information once, manage the entire author and book journey, automate routine work, and retain human approval for financial, legal and publication decisions.

## Status
Phase 12: isolated interactive demo on review branches. Not a production application yet. No live database connection, deployment or data migration.

## Seven primary modules
1. Dashboard
2. Authors & CRM
3. Publishing Projects
4. Billing & Payments
5. Books & Distribution
6. Sales & Royalties
7. Author Support

Settings is separate from daily work. Author 360 and Project Workspace provide linked views, not duplicate records.

## Boundaries
- Source system: [Astralink](https://github.com/isrmayank/Astralink). Keep it operating until a reviewed cutover.
- Target: admin.astralink.in; bookstore remains on astralink.in; separate authors.astralink.in portal planned. Preserve existing deployments until approved cutover.
- Reuse existing React/TypeScript/Vite patterns and the existing Astralink design system.
- Retain Firebase Auth, Firestore and secure keyless Cloud Run APIs; no new database or service-account keys by default.
- Billing stops at operational transaction ledger and exports; no general accounting ERP.
- No production data, credentials or private manuscripts in this repository.
- Every subsequent implementation phase uses a review branch, tests and an explicit release decision.

See the Phase 01 planning branch for the detailed roadmap.

## Separate author preview
Run `npm install`, `npm run dev:author` or `npm run build:author` (output `dist-author`). Demo fixtures only. See `docs/PHASE_11.md` for exact integration blockers and staged cutover plan.

## Prototype acceptance
After installing dependencies, run `npm test`, `npm run build`, `npm run build:author`, `npx playwright install chromium`, and `npm run test:browser`. GitHub Actions stores review evidence. No live integration or production launch yet; see `docs/PHASE_12.md`.

## Consolidated local review
See `docs/CONSOLIDATED_PREVIEW.md`. Download the `astralink-local-review` artifact from a successful consolidated branch Actions run, extract it, run `node preview/serve.mjs` (Node 22+), then open http://127.0.0.1:4173/ (admin) and http://127.0.0.1:4174/ (author). No npm install for compiled ZIP. No live data or hosting.

## Netlify static demo
Use the repository-root `netlify.toml` for automatic builds. Admin is the default; author preview requires `ASTRALINK_PREVIEW_TARGET=author` in the separate project's build environment. Both publish `dist`. See `docs/NETLIFY_PREVIEW.md`.
