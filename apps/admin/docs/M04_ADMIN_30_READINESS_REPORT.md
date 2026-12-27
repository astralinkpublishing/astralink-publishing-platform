# M04 — Admin 30 Bookstore Management Readiness Report

## 1. Readiness Verdict

**Status:** Backend contracts, capability gating, typed Admin API client, Firestore schema/rules foundation, and end-to-end integration tests are **READY** for M04 UI implementation in `ASTRALINK-ADMIN-30`.

Existing Admin 30 publishing management (`AuthorsWorkspace`, `ProjectsWorkspace`, `AgreementWorkspace`, `BooksWorkspace`, `RoyaltiesWorkspace`, `SupportWorkspace`) remains completely untouched and preserved. M04 should add a dedicated **Bookstore Catalogue** workspace powered strictly by `/api/admin/v1/catalogue/*` without rebuilding or duplicating existing publishing plans, agreements, print runs, or author copy dispatch workflows.

---

## 2. M04 Workspace Surface Readiness Matrix

All seven required M04 management surfaces are defined in `src/features/catalogue/catalogueAdminFoundation.ts` (`ADMIN_CATALOGUE_SECTIONS`) and backed by `server/catalogue/apiHandler.mjs` + `server/catalogue/repository.mjs`:

| # | M04 Admin Surface | Required Claim / Capability | Backend Endpoint(s) | Status |
| --- | --- | --- | --- | --- |
| 1 | **Books & Editions Manager** | `booksManager` (`catalogueManager` or `cataloguePublisher`) | `GET /api/admin/v1/catalogue/books`, `POST /api/admin/v1/catalogue/books` | Ready & tested |
| 2 | **Author Catalogue Manager** | `authorsManager` | `GET /api/admin/v1/catalogue/authors`, `POST /api/admin/v1/catalogue/authors`, `POST /api/admin/v1/catalogue/authors/:authorId/transition` | Ready & tested |
| 3 | **Categories & Collections** | `categoriesManager` | `POST /api/admin/v1/catalogue/categories`, `POST /api/admin/v1/catalogue/collections` (+ public read routes for counts) | Ready & tested |
| 4 | **Pricing & Inventory** | `pricingInventoryManager` | `POST /api/admin/v1/catalogue/editions/:editionId/medusa-sync` (Medusa.js authoritative INR paise & stock sync) | Ready & tested |
| 5 | **Draft & Publication Management** | `publicationApprover` (`cataloguePublisher` only for approve/publish/withdraw/archive) | `POST /api/admin/v1/catalogue/books/:bookId/transition` | Ready & tested |
| 6 | **Storefront Preview** | `storefrontPreview` | `GET /api/admin/v1/catalogue/books/:bookId/preview` (returns allowlisted projection + readiness warnings without publishing) | Ready & tested |
| 7 | **Publication History & Audit Logs** | `auditViewer` | `GET /api/admin/v1/catalogue/audit`, `GET /api/admin/v1/catalogue/revisions/:entityId` | Ready & tested |

---

## 3. Architectural Guardrails for M04 Implementation

1. **Zero Direct Browser Firestore Writes to `catalogue_*`**: All 8 `catalogue_*` collections remain locked (`allow read, write: if false`) in `firestore.rules`. M04 UI components MUST call `createAdminCatalogueClient` using the signed-in admin's Firebase ID token (`Authorization: Bearer <idToken>`).
2. **Separation of Duties (`catalogueManager` vs `cataloguePublisher`)**:
   - `catalogueManager` can prepare book/author drafts, manage categories/collections, sync Medusa pricing/inventory, submit drafts for review, inspect Storefront Preview, and view audit logs.
   - Only `cataloguePublisher` can execute `approved`, `published`, `archived`, and withdrawal transitions, and every approval/publication requires matching the exact SHA-256 `revisionDigest` observed during review.
3. **Zero Duplication of Publishing Operations**:
   - Editorial manuscripts, agreements, ISBN review, print runs, and author copy dispatch remain in `ProjectsWorkspace` and `BooksWorkspace`.
   - `catalogue_books` links via `projectId` and `bookId`; `catalogue_authors` links via canonical `authorId` without copying private contact, banking, or agreement fields.
4. **Commerce Authority Remains in Medusa.js**:
   - M04 Pricing & Inventory displays authoritative INR pricing (`formatInrMinor`), SKU, ISBN-13, and stock status synced from Medusa, and triggers server-side sync rather than inventing a second pricing database in Firestore.
   - Publishing plans (`PLAN-*`, `publishing_plan`) and static demo items (`DEMO-*`, `demo-*`) are rejected automatically by the server.

---

## 4. Pre-M04 Prerequisites Checklist

- [ ] Deploy `server/catalogue/*` into the staging Cloud Run / `ASTRALINK-MAIN-30` backend service and configure `allowedAdminOrigins` to include the Admin 30 staging origin.
- [ ] Configure `MEDUSA_BASE_URL` and server-side Medusa credentials in staging environment secrets (never `VITE_*`).
- [ ] Assign `catalogueManager` and `cataloguePublisher` custom claims on staging admin accounts and verify active `admins/{uid}` documents.
- [ ] Pass Firestore emulator CI for `tests/emulator/catalogue.firestore.test.mjs` and `tests/emulator/ppms.firestore.test.mjs` prior to deploying updated `firestore.rules`.
- [ ] Wire the M04 Admin UI tabs onto `createAdminCatalogueClient` and `ADMIN_CATALOGUE_SECTIONS` behind an explicit environment-configured backend origin.
