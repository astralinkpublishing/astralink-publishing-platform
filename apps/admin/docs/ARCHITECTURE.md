# Proposed architecture

## Deployment boundaries
- Public website and bookstore: astralink.in. Only explicitly approved public catalogue fields and verified purchase links; no private author or manuscript data.
- Author portal: separate application planned at authors.astralink.in. Keep existing portal operational until validated cutover; no new repository or DNS changes yet.
- Admin: independent React + TypeScript + Vite application at admin.astralink.in, initially isolated development and staging.
- Backend: existing secure Cloud Run service boundary and Netlify proxy where needed; do not duplicate financial or publishing authority.
- Data: existing Firebase Auth and named Firestore database after explicit activation; private files in approved storage. No migration by default.

No DNS, hosting, IAM, production flags or database changes are authorized by this document.

## Proposed source layout
    src/app/                 app shell, routes, providers
    src/features/dashboard/
    src/features/authors/
    src/features/projects/
    src/features/billing/
    src/features/books/
    src/features/royalties/
    src/features/support/
    src/components/          accessible reusable UI
    src/services/            typed API clients
    src/domain/              shared identifiers and contracts
    src/styles/              existing Astralink theme
    tests/                   synthetic fixtures and test suites
    docs/                    decisions, runbooks, migration inventory

This is a planned layout, not yet implemented. Keep backend authority in the existing backend; do not copy whole server folders into the admin frontend.

## Core records and relationships
Enquiry -> canonical author (verified UID binding) -> project -> canonical title -> editions. Link agreements, invoice IDs, tasks, proof versions, distribution records and royalty statements through stable IDs. Author 360 and project workspace read the same records; neither is a new duplicated source of truth. Preserve immutable agreement and plan snapshots. Each edition's ISBN and approval evidence are independent.

## Financial boundary
Operational billing, installment receipts, due balances, credits/refunds and royalty settlement history. Preserve issued numbers and original records. Define explicit transaction types and directions; invoice issuance is not cash receipt; royalty accrual is not payout. Store amounts in integer minor units for new ledger entries with currency and audited mappings to legacy records. Use idempotency and server-side transactions. Corrections append compensating entries instead of silently editing financial history. No general ledger, statutory return filing or balance sheet. Export reviewed records for CA/accounting software.

## Navigation and daily work
Dashboard shows actions requiring attention. Authors & CRM combines enquiry and author views. Project workspace links agreement, billing, editorial, files, edition and production work. Books & Distribution manages catalogue, print and dispatch. Sales & Royalties manages statements and settlements. Author Support contains tickets. Settings houses configuration and role access.

## UI
Reuse existing Astralink logo/assets and theme tokens only after verifying paths and dependencies. Prefer compact tables, focused forms, accessible responsive layout, clear empty/error states. Avoid invented brand variants or excessive dashboard decoration.

## Single-operator and author experience
One daily action queue, direct record links, no repeat entry, clear next action and manual approval for legal, financial and publication decisions. The separate author portal must show understandable milestones, outstanding actions, agreements, invoices, royalties, copy tracking and support. Use owner-scoped projections, not admin records. Public bookstore uses only approved catalogue projections; all three apps share canonical IDs and secure API authority. Check auth domains, CORS, privacy, deep links and data parity before cutover.

## Evidence-based PPMS review

See [PPMS architecture, data and activation](PPMS_ARCHITECTURE_AND_INTEGRATION.md) for the project journey, trusted completion service boundary, provider contracts and rollout gates. The [migration comparison](PPMS_FEATURE_MIGRATION.md) records source references and retained workflows. The [verification report](PPMS_VERIFICATION.md) provides local and standalone preview instructions.
