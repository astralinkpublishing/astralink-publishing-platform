# M04 — Complete Admin Bookstore Management Frontend Handover

- **Repository:** `ASTRALINK-ADMIN-30` (`astralink-admin@0.12.0`)
- **Milestone:** M04 — Complete Admin Bookstore Management Frontend
- **Date:** 2026-12-06
- **Workspace Route:** `#/bookstore` (`#/bookstore/<section>/<recordId>`) — independent workspace alongside Publishing Operations (`#/dashboard`) and Author Portal (`#/portal`)

---

## 1. Completed Modules (13 / 13)

| # | Module | Route | Status |
|---|---|---|---|
| 1 | **Overview Dashboard** | `#/bookstore/overview` | Completed |
| 2 | **Books & Editions** | `#/bookstore/books` | Completed |
| 3 | **Author Catalogue** | `#/bookstore/authors` | Completed |
| 4 | **Categories & Collections** | `#/bookstore/categories` | Completed |
| 5 | **Inventory** | `#/bookstore/inventory` | Completed |
| 6 | **Orders & Fulfillment** | `#/bookstore/orders` | Completed |
| 7 | **Customers** | `#/bookstore/customers` | Completed |
| 8 | **Discounts & Promotions** | `#/bookstore/discounts` | Completed |
| 9 | **Shipping** | `#/bookstore/shipping` | Completed |
| 10 | **Storefront Management** | `#/bookstore/storefront` | Completed |
| 11 | **Draft & Publication** | `#/bookstore/publication` | Completed |
| 12 | **Reports & Audit Logs** | `#/bookstore/reports` | Completed |
| 13 | **Store Settings** | `#/bookstore/settings` | Completed |

---

## 2. Implemented Functionalities by Module

1. **Overview Dashboard (`OverviewModule.tsx`):**
   - Gross catalogue revenue, editions sold, orders & open fulfillment count, available vs reserved print inventory, and pending publication approvals KPI grid.
   - Date window selector (`7D`, `30D`, `90D`, `All`) and quick action links to Books, Publication Queue, Orders, Inventory, Storefront, and Reports.
   - Pending Publication Approvals queue, Low-Stock Edition Alerts, Top-Selling Books ranking, Recent Orders table, and Latest Audit Activity feed.

2. **Books & Editions (`BooksEditionsModule.tsx`):**
   - Dual **Table** and **Grid** views with search (title, author, ISBN-13, SKU, PPMS project), status/genre/format filters, sorting (Updated, Title, Revenue, Lowest Stock), and pagination.
   - Interactive Book Detail inspector displaying cover artwork, public synopsis, author mapping, publishing project link, revision digest, and edition table (Paperback, Hardcover, eBook, ISBN-13, SKU, INR MRP/sale pricing, stock, Medusa variant ID).
   - Full **Add / Edit Book & Editions** modal with multi-author assignment, read-only PPMS Publishing Project mapping dropdown, dynamic Paperback/Hardcover/eBook edition rows, and ISBN-13/SKU/pricing validation.

3. **Author Catalogue (`AuthorCatalogueModule.tsx`):**
   - Searchable author directory with `All / Public / Hidden` visibility filter.
   - Author Profile Editor supporting public name, canonical slug uniqueness validation (`/authors/<slug>`), role title, city, awards, biography, portrait palette/monogram, public visibility toggle, featured spotlight flag, and linked books assignment.
   - Live **Public Author Profile Preview** rendering only allowlisted public data (no banking, agreement, or royalty data).

4. **Categories & Collections (`CategoriesCollectionsModule.tsx`):**
   - Tabbed **Category Hierarchy** (parent/child genre tree, create/edit modal, self-parent prevention, visibility toggles, and display ordering controls) and **Curated Collections** (create/edit modal, featured star flag, ordering controls, and book assignment checklist).

5. **Inventory (`InventoryModule.tsx`):**
   - Multi-warehouse stock location overview (Noida `DEL-HUB`, Bengaluru `BLR-SOU`, Mumbai `MUM-WST`).
   - Edition-wise print stock allocations with available, reserved, reorder threshold, bin code, and low-stock alert filtering.
   - Interactive **Adjust Stock** dialog supporting `Inward Restock`, `Order Dispatch`, `Reservation`, `Release Reserve`, `Damage Write-Off`, and `Audit Recount` with negative-stock guards and an immutable **Inventory Movement Ledger**.

6. **Orders & Fulfillment (`OrdersFulfillmentModule.tsx`):**
   - Order list with search and workflow tabs (`All`, `Physical Print`, `Digital eBook`, `Refund Requests`).
   - Order detail view with line items, financial breakdown (INR integer paise), and **independent Physical Fulfillment** (`Unfulfilled` → `Packed` → `Dispatched` with courier/AWB tracking → `Delivered`) and **Digital eBook Fulfillment** (`Pending Issue` → `Access Issued` with generated license key).
   - Order Cancellation modal and Refund Request creation + Approve/Reject resolution workflow.

7. **Customers (`CustomersModule.tsx`):**
   - Searchable customer directory segmented by `Retail Reader`, `Institutional`, and `Bookstore Partner`.
   - Customer profile showing lifetime spend, order count, units purchased, account notes, saved delivery addresses (with default indicators), and clickable order history.

8. **Discounts & Promotions (`DiscountsModule.tsx`):**
   - Coupon directory with usage progress bars, active/paused toggles, and Create/Edit Coupon modal supporting percentage (1–90%) and fixed INR discounts, minimum order value, validity dates, redemption limits, and scope eligibility (`Entire Catalogue`, `Collections`, or `Books`).

9. **Shipping (`ShippingModule.tsx`):**
   - Indian delivery zone management (regions, pincode prefixes, serviceable toggle, carrier methods, flat charges, free-shipping thresholds, COD support).
   - Global **Serviceability & Warehouse Dispatch Settings** form (origin warehouse, 6-digit pincode validation, handling SLA hours, IST cut-off time, auto-AWB, COD cap).

10. **Storefront Management (`StorefrontModule.tsx`):**
    - Homepage Hero Flyers strictly capped at **maximum 3 flyers** (enforced both in UI controls and inside `bookstoreStore.ts` with `LIMIT_EXCEEDED`).
    - Merchandising shelf curators for Featured Books, New Arrivals, Bestsellers, Editorial Sections, and Announcement Banners.
    - Interactive **Desktop & Mobile (390px) Storefront Preview** rendered live from the current configuration.

11. **Draft & Publication (`DraftPublicationModule.tsx`):**
    - Full 6-state editorial lifecycle (`Draft`, `In Review`, `Approved`, `Published`, `Withdrawn`, `Archived`) with state filter queue.
    - Automated 5-point **Publication Readiness Checklist**.
    - Exact public `bookstore.v1` JSON allowlist preview displaying `guardRevision` and 64-hex `digest`.
    - **Approval Confirmation Dialog** requiring explicit checkbox acknowledgment of the exact revision and digest before state transition.
    - **Permission-Aware Controls** enforcing `Catalogue Publisher` role for Approve/Publish/Withdraw/Archive, `Catalogue Manager` for Draft→In Review submission, and read-only locks for `Read-Only Viewer`.
    - **Revision Conflict Handling**: interactive `Simulate Stale Conflict` trigger → 409 conflict rejection → `Reload Latest Revision` reconciliation flow.
    - Publication History timeline and honest **Main 30 Approval Review Bridge (Dormant)** card preserving `src/features/catalogue/catalogueApprovalReviewClient.ts` untouched.

12. **Reports & Audit Logs (`ReportsAuditModule.tsx`):**
    - Date-windowed Sales & Book Performance report, Warehouse Inventory Valuation report, Orders & Financial Reconciliation summary, and filterable Activity & Publication Audit Logs (by module and severity).
    - Interactive **Export Preview Modal** supporting RFC-4180 CSV and JSON previews with clipboard copy.

13. **Store Settings (`StoreSettingsModule.tsx`):**
    - Store preferences (name, legal entity, support email/phone, GSTIN, invoice prefix, default low-stock threshold) and Catalogue configuration (`bookstore.v1`, approval guard, max-3 flyers invariant, Medusa pricing authority, cache TTL).
    - Honest Integration & Service Readiness status rows and active RBAC Permission Matrix.

---

## 3. Architecture & Component Structure

- **Zero disruption to existing Publishing PPMS:** Existing `src/domain/workspace.ts` 8-module contract, Publishing Operations modules, CRM/Authors, Projects, Agreements, Royalties, Support, Author Portal, Firebase Auth, `firestore.rules`, `firebase-blueprint.json`, and `src/features/catalogue/catalogueApprovalReviewClient.ts` remain completely intact.
- **Lazy-loaded Independent Workspace:** Mounted on `#/bookstore/*` in `src/app/App.tsx` via `React.lazy(() => import('../features/bookstore/BookstoreWorkspaceApp'))` and accessible from the Publishing sidebar under `CONNECTED APPS → Bookstore Manager` as well as from the preview landing page (`Bookstore Manager preview`).
- **Design System & Brand Continuity:** Reuses `src/design-system/*` (`Button`, `Input`, `Select`, `Dialog`, `Tabs`, `Status`, `Progress`, `Section`, `PageHeader`, `EmptyState`), `sonner` toasts, `lucide-react` icons, and Astralink's official tokens (`--ds-navy: #0A2A66`, `--ds-copper: #CE6C2F`, `--ds-copper-shadow: #AD5528`, `--ds-copper-highlight: #E99E65`, `--ds-slate: #53647C`), supporting both Classic Admin and Astralink Website appearance themes and reduced-motion preferences.
- **UX State Completeness:** Every view supports populated, empty, filtered, loading (`Preview Loading` toggle in shell topbar), validation error, conflict, and role-based permission-denied states (`Catalogue Publisher` / `Catalogue Manager` / `Read-Only Viewer` selector in shell topbar).

---

## 4. Changed & Created Files

### Created Files
- `src/features/bookstore/types.ts`
- `src/features/bookstore/syntheticData.ts`
- `src/features/bookstore/bookstoreStore.ts`
- `src/features/bookstore/components/BookCoverArt.tsx`
- `src/features/bookstore/BookstoreShell.tsx`
- `src/features/bookstore/BookstoreWorkspaceApp.tsx`
- `src/features/bookstore/modules/OverviewModule.tsx`
- `src/features/bookstore/modules/BooksEditionsModule.tsx`
- `src/features/bookstore/modules/AuthorCatalogueModule.tsx`
- `src/features/bookstore/modules/CategoriesCollectionsModule.tsx`
- `src/features/bookstore/modules/InventoryModule.tsx`
- `src/features/bookstore/modules/OrdersFulfillmentModule.tsx`
- `src/features/bookstore/modules/CustomersModule.tsx`
- `src/features/bookstore/modules/DiscountsModule.tsx`
- `src/features/bookstore/modules/ShippingModule.tsx`
- `src/features/bookstore/modules/StorefrontModule.tsx`
- `src/features/bookstore/modules/DraftPublicationModule.tsx`
- `src/features/bookstore/modules/ReportsAuditModule.tsx`
- `src/features/bookstore/modules/StoreSettingsModule.tsx`
- `tests/bookstoreWorkspace.test.ts`
- `docs/M04_GEMINI_FRONTEND_HANDOVER.md`

### Minimally Updated Existing Files
- `src/app/App.tsx`: Added lazy route mount for `#/bookstore/*` (`BookstoreWorkspaceApp`) and preview launch button on the offline landing card.
- `src/app/AdminShell.tsx`: Added `Bookstore Manager` link (`#/bookstore/overview`) under `CONNECTED APPS`.

---

## 5. Mock Data Adapter Documentation

- **Location:** `src/features/bookstore/syntheticData.ts` & `src/features/bookstore/bookstoreStore.ts`.
- **Isolation Safeguards:**
  - Every record uses explicit `SYN-` identifiers and `isSynthetic: true` (`datasetVersion: 'm04-synthetic-2026.1'`).
  - A persistent synthetic preview notice banner is rendered in `BookstoreShell.tsx` clearly distinguishing synthetic records from live commerce or Firebase data.
  - All state updates occur purely in memory via immutable reducer functions (`upsertBook`, `upsertAuthor`, `upsertCategory`, `upsertCollection`, `adjustInventoryStock`, `advanceOrderFulfillment`, `upsertDiscount`, `upsertShippingZone`, `updateDispatchSettings`, `upsertHomepageFlyer`, `removeHomepageFlyer`, `updateStorefrontMerchandising`, `transitionBookPublication`, `updateStoreSettings`).
  - Every mutation enforces role permissions via `getPermissionsForRole(state.role)` and appends an `AuditLogEntry`.
  - No network calls, Medusa writes, payment webhooks, or Firestore writes are executed by the M04 frontend.

---

## 6. Backend Integration Requirements (Handoff to Codex / Backend Engineering)

To replace the synthetic adapter with live services without restructuring UI components:

1. **Catalogue Editorial & Publication (`Main 30` / Firebase Server Authority):**
   - Wire `Books & Editions`, `Author Catalogue`, `Categories & Collections`, `Storefront`, and `Draft & Publication` reads/writes to authenticated Main 30 `/api/admin/v1/catalogue/*` endpoints.
   - Activate the preserved `src/features/catalogue/catalogueApprovalReviewClient.ts` (`createCatalogueApprovalReviewClient`) for exact `digest` (64-hex SHA-256) + integer `guardRevision` preview and approval calls, replacing `transitionBookPublication` and keeping strict same-origin/no-redirect enforcement.
   - Resolve `role` (`catalogue_publisher`, `catalogue_manager`, `read_only_viewer`) from Firebase Auth custom claims / server capabilities response instead of the preview role selector.

2. **Commerce, Pricing, Inventory, Orders, Discounts & Shipping (`Medusa.js` Admin Authority):**
   - Bind `BookEdition` variants (`medusaVariantId`), INR integer paise prices, multi-location stock allocations, stock movements, orders, physical shipments/AWB, digital eBook license issuance, customers, coupons, and shipping zones to authorized Medusa Admin backend proxy routes.
   - Keep Zoho Invoice / GST accounting reconciliation strictly server-mediated or external-portal linked.

3. **Audit Logs & Exports:**
   - Persist `AuditLogEntry` and `PublicationHistoryEntry` server-side in append-only collections (`catalogue_audit_logs`, `catalogue_revisions`) and back CSV/JSON report downloads with server-side pagination/streaming.

---

## 7. Verification & Test Results

All checks were executed directly on `ASTRALINK-ADMIN-30` after final edits:

| Command | Result | Details |
|---|---|---|
| `npm run typecheck` | **PASSED** | `tsc --noEmit` exited with code 0 (zero TypeScript errors). |
| `npm run lint` | **PASSED** | `tsc --noEmit && eslint firestore.rules` exited with code 0. |
| `npm test` | **PASSED** | **111 / 111 tests passed** (0 failed, 0 skipped), including all 8 new tests in `tests/bookstoreWorkspace.test.ts` and all 103 pre-existing tests (`tests/workspace.test.ts`, `tests/catalogueApprovalReviewClient.test.ts`, etc.). |
| `node --experimental-strip-types --test firestore.rules.test.ts` | **PASSED** | **7 / 7 tests passed** (0 failed). |
| `npm run build` | **PASSED** | Production Admin bundle built cleanly via Vite (with `BookstoreWorkspaceApp` code-split into its own lazy chunk). |
| `npm run build:author` | **PASSED** | Standalone Author Portal bundle (`dist-author/`) built cleanly in 12.18s. |
| `npm run build:preview` | **PASSED** | Synthetic preview build completed cleanly. |
| `npm run test:browser` | **PENDING** | Blocked in this sandbox because Playwright Chromium browser binaries are not installed (`Please run npx playwright install`). Must be executed in CI or a local environment with Playwright browsers installed. |

---

## 8. Known Limitations

- All Bookstore data mutations reset on page reload (or via `Reset Demo`) because the M04 frontend intentionally uses an isolated in-memory synthetic adapter.
- Book covers and author portraits use deterministic inline brand-palette artwork/monograms so there are zero broken external URLs; media upload storage (Cloud Storage / Medusa media upload) will be wired in backend integration.
- Playwright browser E2E specs could not execute in this container due to missing Chromium binaries; new Bookstore browser E2E specs should be added once run in a Playwright-equipped CI runner.

---

## 9. Pending Tasks for Next Milestone

1. Run `npx playwright install && npm run build:preview && npm run test:browser` in CI/local host and add dedicated `browser-tests/bookstore-workspace.spec.mjs` coverage for desktop (1440px) and mobile (390px) viewports.
2. Connect the M04 UI modules to authenticated Main 30 Central Catalogue Admin APIs and Medusa Admin APIs via a server-side transport adapter replacing `bookstoreStore.ts` synthetic state.
3. Enable `catalogueApprovalReviewClient.ts` against the live/staging Main 30 review origin once server-side token verification and RBAC claims are provisioned.
4. Wire Cloud Storage / CDN image uploads for book covers, author photos, and homepage flyers.
