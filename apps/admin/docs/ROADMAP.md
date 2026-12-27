# Development roadmap

## Operating principle
Single-operator first: enter once, find everything through the author or project, automate routine actions, and keep important decisions under human control. Deliver a clear and premium author experience, with approved public bookstore data on astralink.in.

| Phase | Deliverable | Acceptance |
|---|---|---|
| 01 | Foundation and migration inventory | Owner reviews architecture, scope and risks |
| 02 | Admin layout and navigation | Seven modules, responsive shell, synthetic data only |
| 03 | Authors & CRM | Enquiry conversion, stable author IDs, unified profile, follow-ups |
| 04 | Publishing Projects | Plan snapshot, linked author/title/edition, tasks, versioned files |
| 05 | Agreements & approvals | Verified signing, exact-version approval, immutable evidence |
| 06 | Billing & Payments | Existing invoice history retained, separate additional author-copy order invoices, auditable ledger, installments, corrections, CSV export |
| 07 | Books & Distribution | Edition ISBN, approved public bookstore projection, print runs, included author-copy entitlements and paid extra-copy order fulfillment using existing order IDs, dispatch; explicit release |
| 08 | Sales & Royalties | Existing calculation policies, statement and settlement history |
| 09 | Author Support | Owner-scoped tickets and private notes |
| 10 | Dashboard & automation | Daily actions, deadlines, idempotent notifications and manual overrides |
| 11 | Integration | Shared Firebase and Cloud Run; independent authors.astralink.in portal, main website bookstore parity, owner-scoped projections and cross-origin checks |
| 12 | Release | Security, staging acceptance, recovery rehearsal, approved cutover |

Each phase: inspect source at a pinned commit; agree scope; implement on a branch; run relevant tests; review a draft pull request; merge only after owner approval. Security checks are continuous, not postponed to phase 12.

## Deferred
Full accounting ERP, payroll, HR, additional SaaS, marketplace automation, advanced marketing, new infrastructure. Revisit only when justified by operations.
