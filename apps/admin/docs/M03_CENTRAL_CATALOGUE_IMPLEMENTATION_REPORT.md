# M03 — Central Catalogue System Implementation Report

## 1. Executive Summary & Environment Scope

This document records the concrete implementation, architecture, verification evidence, and remaining external dependencies for **M03 — Central Catalogue System** built inside the active **ASTRALINK-ADMIN-30** workspace (`astralink-admin`).

**Important Workspace Transparency:**
- This execution environment contains only the `ASTRALINK-ADMIN-30` workspace (without a local `.git` repository, GitHub credentials, or local checkouts of `isrmayank/ASTRALINK-MAIN-30`, `Astralink-Bookstore`, `Astralink-Author`, `Astralink-Billing`, or `Astralink-Shared`).
- `docs/M03_CENTRAL_CATALOGUE_PLAN.md` and `docs/M02_RELEASE_READINESS.md` were not present in this workspace.
- No production deployments (Netlify, Firebase, Cloud Run), production database modifications, live payment activations, or fabricated external runs were performed.
- All M03 server modules (`server/catalogue/*`), shared TypeScript contracts (`src/domain/catalogueContract.ts`), consumer & Admin foundation clients (`src/integration/catalogueClient.ts`, `src/features/catalogue/catalogueAdminFoundation.ts`), Firestore blueprint/security rules updates (`firebase-blueprint.json`, `firestore.rules`), and automated tests are implemented cleanly and verified locally, and are structured for direct portability into `isrmayank/ASTRALINK-MAIN-30` (`m03-catalogue-review`) and `Astralink-Bookstore`.

---

## 2. Authority & Data Architecture

| Concern | Authoritative System | Boundary Enforcement |
| --- | --- | --- |
| Approved editorial book metadata, author profiles, taxonomy, publication revisions, audit trail | **Firebase Firestore** (server-only `catalogue_*` collections) | All 8 `catalogue_*` collections are `allow read, write: if false` in `firestore.rules`. Only verified server-side Admin SDK transactions can write or publish. |
| Commerce products, editions/variants, INR pricing (integer paise), SKU/ISBN commerce mapping, inventory | **Medusa.js** | `server/catalogue/medusaAdapter.mjs` validates authoritative INR pricing, SKU/ISBN/format parity, rejects publishing plans (`PLAN-*`, `publishing_plan`) and static demos (`demo-*`, `staticDemo`). |
| Public storefront & Our Authors read API | **Central Catalogue API** (`/api/bookstore/v1/catalogue`) | `server/catalogue/apiHandler.mjs` serves versioned (`bookstore.v1` / `1.0.0`), allowlist-projected, ETag-cached, 256 KiB-capped responses with runtime private-field leak blocking. |
| Existing publishing plans, agreements, PPMS projects, billing, royalties, Author Portal | **Existing Admin 30 / PPMS collections** | Preserved untouched (`authors`, `projects`, `agreements`, `catalogue_entries`, `print_runs`, `shipments`, `royalty_statements`, etc.). `catalogue_books` references `projects/{projectId}` and `authors/{authorId}` without mutating or duplicating them. |

---

## 3. Phase-by-Phase Implementation Summary

### M03.1 — Catalogue Contract Alignment
- **Files:** `server/catalogue/contract.mjs`, `src/domain/catalogueContract.ts`
- Versioned contract (`apiVersion: 'bookstore.v1'`, `schemaVersion: '1.0.0'`).
- Deterministic identifier validation (`bookId`, `authorId`, `editionId`, `projectId`, `slug`, `sku`, `medusaProductId`, `medusaVariantId`), real **ISBN-13 checksum** verification (`978`/`979`), and SSRF/XSS-safe public HTTPS URL validation.
- Explicit allowlist projectors (`projectPublicBook`, `projectPublicEdition`, `projectPublicAuthorSummary`, `projectPublicAuthorProfile`) plus recursive runtime `assertNoPrivateFields` denylist blocking `portalEmail`, `authorEmail`, `mobileNumber`, `bankDetails`, `upiId`, `accountNumber`, `ifscCode`, `govtIdNumber`, `authorSignatureDataUrl`, `royaltyPrintPct`, `planPrice`, `adminReviewNotes`, etc.
- Uniqueness validation preventing duplicate active `bookId`, `slug`, `editionId`, `isbn13`, `sku`, `medusaVariantId`, `authorId`, and `author.slug`.
- Explicit separation of publishing plans/service packages (`isNonBookstoreProduct`) and static demo fixtures (`isStaticDemoRecord`).

### M03.2 — Central Catalogue Database Foundation
- **Files:** `server/catalogue/repository.mjs`, `firebase-blueprint.json`, `firestore.rules`, `security_spec.md`, `firestore.rules.test.ts`, `tests/emulator/catalogue.firestore.test.mjs`
- Eight server-only Firestore collections added to `firebase-blueprint.json` and locked down with `allow read, write: if false;` in `firestore.rules`:
  - `catalogue_books/{bookId}`
  - `catalogue_authors/{authorId}`
  - `catalogue_categories/{categoryId}`
  - `catalogue_collections/{collectionId}`
  - `catalogue_revisions/{revisionId}`
  - `catalogue_publications/{bookId}`
  - `catalogue_audit_logs/{eventId}`
  - `catalogue_medusa_links/{editionId}`
- Full lifecycle state machine: `draft -> review -> approved -> published -> archived` (plus safe withdrawal clearing `catalogue_publications/{bookId}` immediately).
- Transactional server-only authority checking `auth.verifyIdToken(idToken, true)` (revocation check), `email_verified === true`, active `admins/{uid}` (`role === 'admin'`), and explicit capability claims (`catalogueManager` vs `cataloguePublisher`).
- Immutable revision snapshots (`snapshotDigest` SHA-256) and idempotent append-only audit logs keyed by `requestId`.

### M03.3 — Medusa Commerce Integration
- **File:** `server/catalogue/medusaAdapter.mjs`
- Supports `paperback`, `hardcover`, and `ebook` variants with authoritative INR integer paise pricing, MRP validation (`mrpMinor >= priceMinor > 0`), SKU/ISBN-13/format reconciliation, and inventory status derivation (`in_stock`, `low_stock`, `out_of_stock`, `digital_available`).
- Rejects publishing plans (`publishing_plan`, `service_package`, `PLAN-`/`PKG-`/`SVC-` SKUs) and static demo Medusa records (`staticDemo`, `demo-*`).
- Enforces SSRF-safe Medusa origin validation (HTTPS only in production; explicit `127.0.0.1` opt-in strictly for isolated testing), bounded 256 KiB JSON reads, and timeouts.
- Includes `createIsolatedMedusaTestServer` for deterministic local HTTP runtime verification over `127.0.0.1`.

### M03.4 — Central Catalogue API (`/api/bookstore/v1/catalogue`)
- **File:** `server/catalogue/apiHandler.mjs`
- Public endpoints:
  - `GET /api/bookstore/v1/catalogue` (filtering by `category`, `collection`, `authorId`, `format`, `language`, `featured`, `q`, `sort`, bounded `limit` 1–50, base64url cursor pagination)
  - `GET /api/bookstore/v1/catalogue/books/:bookIdOrSlug`
  - `GET /api/bookstore/v1/catalogue/authors` & `GET /api/bookstore/v1/catalogue/authors/:authorIdOrSlug`
  - `GET /api/bookstore/v1/catalogue/categories` & `GET /api/bookstore/v1/catalogue/collections`
- Safe caching & withdrawal: deterministic revision-bound `ETag`, `If-None-Match` -> `304 Not Modified`, `Cache-Control: public, max-age=60, stale-while-revalidate=120` for live items, and immediate `404` + `Cache-Control: no-store` on withdrawal/archival.
- Hard response size limit (`262144` bytes -> HTTP `413`), strict query validation (`400`), runtime `assertNoPrivateFields` check, and allowlisted CORS (never wildcard `*` on admin endpoints).

### M03.5 — Cross-Application Consumer Client
- **File:** `src/integration/catalogueClient.ts`
- Fail-closed typed client (`createCentralCatalogueClient`) for both **Astralink Bookstore** and **Main 30 Our Authors**, enforcing origin validation, 256 KiB streaming body limits, strict runtime schema decoding, private-field guard, ETag handling, deterministic edition selection (`selectBookEdition`), and route helpers (`getBookDetailRoute`, `getAuthorProfileRoute`, `formatInrMinor`).

### M03.6 — Admin Management Foundation
- **Files:** `src/features/catalogue/catalogueAdminFoundation.ts`, `server/catalogue/apiHandler.mjs` (`/api/admin/v1/catalogue/*`)
- Authenticated backend contracts, capability matrix (`ADMIN_CATALOGUE_SECTIONS`), and typed client (`createAdminCatalogueClient`) covering all 7 M04 surfaces (Books & Editions, Author Catalogue, Categories & Collections, Pricing & Inventory, Draft & Publication Management, Storefront Preview, and Publication History & Audit Logs).

---

## 4. Repository-Wise Change Summary

| Repository | Status in This Workspace | Changes |
| --- | --- | --- |
| **ASTRALINK-ADMIN-30** *(current workspace)* | Implemented & verified | Added `server/catalogue/{contract,repository,medusaAdapter,apiHandler}.mjs`, `src/domain/catalogueContract.ts`, `src/integration/catalogueClient.ts`, `src/features/catalogue/catalogueAdminFoundation.ts`, updated `firebase-blueprint.json`, `firestore.rules`, `security_spec.md`, `firestore.rules.test.ts`, added 5 test suites (`tests/catalogue*.test.ts`, `tests/emulator/catalogue.firestore.test.mjs`), and added M03/M04 documentation. |
| **isrmayank/ASTRALINK-MAIN-30** (`m03-catalogue-review`) | External — pending repo access | Mount `server/catalogue/*` behind Cloud Run / Main 30 `/api/bookstore/v1/catalogue` and `/api/admin/v1/catalogue/*`, wire `src/integration/catalogueClient.ts` into native Our Authors views, commit with `[skip netlify]`. |
| **Astralink-Bookstore** | External — pending repo access | Consume `/api/bookstore/v1/catalogue` via `src/integration/catalogueClient.ts` for catalogue listing, filters, product detail routes, and edition selection; verify desktop/mobile UI. |
| **Astralink-Shared** | External — pending repo access | Publish `src/domain/catalogueContract.ts` as the shared package contract across Main 30, Bookstore, and Admin 30. |
| **Astralink-Author / Astralink-Billing** | Unchanged (by design) | No changes required; existing Author Portal and Billing isolation preserved. |

---

## 5. Verified Local Evidence

All verification commands below were executed directly against this workspace after the final edit (exact outputs verified in session):
- `npm test` — **101/101 tests passing** (91 existing regression tests + 10 new M03.1–M03.6 contract, database lifecycle, isolated Medusa HTTP runtime, Central Catalogue API, Bookstore/Our Authors client, and Admin foundation tests).
- `node --experimental-strip-types --test firestore.rules.test.ts` — **7/7 tests passing** (including Dirty Dozen #16 verifying all 8 server-only Central Catalogue collections match `firebase-blueprint.json` and enforce `allow read, write: if false`).
- `npm run lint` (`tsc --noEmit && eslint firestore.rules`) — **0 TypeScript errors, 0 Firestore security rule ESLint errors/warnings**.
- `npm run build` (`tsc --noEmit && vite build`) — **Verified clean production bundle build** (zero regressions to existing Admin 30 app).

---

## 6. Pending External Dependencies & Release Blockers

1. **Multi-Repository Integration & Review Branches**: Porting `server/catalogue/*` into `isrmayank/ASTRALINK-MAIN-30` (`m03-catalogue-review`) and wiring `src/integration/catalogueClient.ts` into `Astralink-Bookstore` and Main 30's native Our Authors components requires authenticated Git access to those repositories (commits must include `[skip netlify]` and must not merge to `main` without explicit approval).
2. **Firebase Firestore Emulator Execution (Java Runtime)**: `tests/emulator/catalogue.firestore.test.mjs` is ready, but this container has no Java JDK/JRE installed to start the Firebase Firestore Emulator locally. Run in CI or a Java-enabled host with `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`.
3. **Staging Medusa v2 Runtime Verification**: Isolated local HTTP Medusa tests are verified (`tests/catalogueMedusa.test.ts`), while live staging Medusa v2 API verification awaits an isolated staging Medusa base URL and publishable/admin API key in server-side environment variables (`MEDUSA_BASE_URL`, `MEDUSA_PUBLISHABLE_API_KEY`, `MEDUSA_ADMIN_API_TOKEN`).
4. **Firebase Custom Claims & Cloud Run IAM**: Configure `catalogueManager` and `cataloguePublisher` custom claims on approved staff accounts and bind Cloud Run service identity to the named Firestore database before activating live publication endpoints.
5. **Rules Deployment Gate**: Updated `firestore.rules` was intentionally NOT deployed (`Do not deploy to Netlify, Firebase or Cloud Run`). Deploy only after owner review and emulator CI sign-off.
