# Migration plan and source inventory

Reference repository: https://github.com/isrmayank/Astralink
Reviewed historical baseline: 8c8b6be59cbd080965da50095bae4baf404af5b9 (30 November 2026). Re-fetch and pin the actual current source before any extraction.

| Existing source area | Proposed approach |
|---|---|
| src/pages/AdminPanelPage.tsx | Extract shell and module wiring incrementally, avoid copying monolith unchanged |
| src/components/admin/ | Reuse relevant shell, navigation and overview components after dependency audit |
| src/features/authors, agreements | Preserve canonical identity and signed document behavior |
| src/features/publishing-projects, ppms-business, ppms-operations | Retain project, edition, task, approval and operational contracts |
| src/features/billing, royalties | Preserve numbering, original invoices, calculation and settlement history; design additive ledger |
| src/features/books | Preserve catalogue and author relationships |
| src/features/author-portal | Leave deployed in original app; verify contract parity |
| src/lib/adminStore.ts | Audit shared and private dependencies, replace unsafe duplication with typed API boundaries |
| server/cloud-run, release, invoice-numbering, agreement-invitations, publishing-projects | Keep single secure backend authority; audit existing gates before integrating |
| firestore rules, indexes and docs | Review compatibility; no production rule changes during extraction |

## Before copying code
Inventory imports, shared types, public vs private data, routes, authentication, build flags, runtime dependencies, original asset files, and license notices. Pin source commit and record each reused path. Do not copy credentials, environment files, production exports or personal records.

## Known review items
Earlier AI Studio changes introduced production flag defaults and an alternative Express runtime with auth fallback/claim enrichment. Audit these against the original keyless production gate design; do not inherit weaker auth behavior. Check current source rather than assuming the historical finding remains unchanged.
Existing PPMS uploads had a 3 MiB hosted limit; DOCX/resumable transfers and catalogue publication were gated. Preserve gates until separately validated.

## Cutover
Keep old admin operational. Develop with synthetic fixtures, then separate staging Firebase and hosted tests. Validate canonical author UID bindings, existing signed agreements, invoice counter high-water marks, royalty settlements, backup restore, rules/indexes, IAM and storage. Confirm Firebase authorized domains, proxy origin allowlists, API authentication, CORS and deep links for new admin origin. Do not allow competing financial writes. Freeze release, reconcile records and approve cutover. Roll back DNS/app routing and deployment if required; preserve any newly issued immutable records and reconcile before reopening writes. Do not remove old admin route until verified and approved.
