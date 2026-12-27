# ASTRALINK ADMIN 30 — BATCH 3 HANDOVER REPORT
## Agreement Negotiation, Author Activation, Author Copies & Flexible Payments

- **Repository:** `ASTRALINK-ADMIN-30` (`astralink-admin@0.12.0`)
- **Baseline Preserved:** Batch 1 (M04 Bookstore Management — all 13 modules), Batch 2 (Author Submission & Publishing Automation + exact `20,000,000`-byte direct upload cap), PPMS Publishing Operations, Canonical Agreements, Royalties, Support, and Standalone Author Portal (`author/*`).
- **Date:** 2026-12-06
- **Deployment Status:** Not deployed (synthetic preview mode only).

---

## 1. Executive Summary

Batch 3 extends the existing Astralink Admin 30 workspaces with nine commercial and author-operations capabilities without duplicating existing engines, mutating public pricing catalogs, or modifying the 8-module navigation contract (`src/domain/workspace.ts`):

1. **Agreement Negotiation & Publishing Requests** (`Agreements` → `Publishing requests`)
2. **Publishing Plan Customization** (immutable original plan snapshot + negotiated add-ons, discounts, deliverables, copies, royalties, timeline, and payment schedule)
3. **Offline Author Registration & Activation** (`Authors` → `Register` dialog + Author 360° → `Account & access`)
4. **Private Author Copy Pricing** (`Books` → `Author copies` → `Pricing`)
5. **Author Copy Order Management** (`Books` → `Author copies` → `Orders`)
6. **Flexible Payments & Installments** (`Projects` → `Payment & Integrations`)
7. **Receivables & Pending Dues** (`Today` → `Pending dues` at `#/dashboard/receivables`)
8. **PPMS Publishing Progress Controls** (`Projects` → `Overview`, layered directly on `summarizePublishingJourney`)
9. **Central Account & Workspace Eligibility Contract** (non-mutually-exclusive capability model supporting customer + author coexistence)

---

## 2. File Inventory & Workspace Integration Map

### Core Domain, Synthetic Data & Store (`src/features/commercial/`)
- `src/features/commercial/types.ts` — Full TypeScript domain contracts for all 9 capabilities.
- `src/features/commercial/syntheticData.ts` — `BASE_PLAN_CATALOG` (`Infinity` ₹18,500, `Elite` ₹34,500) and `createSyntheticCommercialState()` linked to synthetic IDs (`DEMO-A01`, `DEMO-A02`, `DEMO-P01`, `DEMO-P02`, `DEMO-P03`).
- `src/features/commercial/commercialStore.ts` — Pure state-transition functions with strict invariant enforcement (immutable executed agreements, payment prerequisite gate, duplicate Firebase UID / email prevention, complimentary copy balance protection, installment reconciliation, duplicate payment reference guard, manual-vs-gateway payment separation, receivables aging, auto-stopping synthetic reminders, and author-visible vs internal note separation).

### Minimalist UI Components (`src/features/commercial/components/`)
- `PublishingRequestsPanel.tsx` — Request queue, stage filter, new request modal, 8-stage workflow strip, requested-change decisions, plan customization form, consultation log, author-visible vs internal notes, revised agreement preview modal, and post-execution new-revision flow.
- `AuthorAccountActivationPanel.tsx` — Capability summary, customer + author coexistence display, payment-independent workspace eligibility, invitation/link/activation/suspension actions, and Firebase UID / Medusa customer ID linking form.
- `OfflineAuthorRegistrationDialog.tsx` — Compact modal for offline, WhatsApp, direct office, online request, and existing-member registration.
- `AuthorCopyPricingPanel.tsx` — Edition-specific paperback/hardcover private author pricing, retail MRP reference, bulk quantity tiers, author-specific override, complimentary balance tracker, stock & POD flags, tax/shipping policy, Medusa variant ref, and pricing revision history.
- `AuthorCopyOrdersPanel.tsx` — Author copy order composer with live tier/subtotal/tax/total preview, complimentary + paid allocation, full lifecycle progression (`Received → Confirmed → Awaiting payment → Printing / allocation → Packed → Dispatched → Delivered`, plus `Cancelled` & `Refunded`), courier/tracking enforcement, and order history.
- `FlexiblePaymentsPanel.tsx` — Full/advance/installment/milestone schedule builder with live sum reconciliation check, manual payment recording (Cash, UPI, Bank transfer, Online reference), duplicate reference protection, `Recorded (unverified)` vs `Reversed` / `Refunded` controls, and honest Zoho Books / Zoho Payments sync status.
- `ReceivablesPanel.tsx` — Pending dues overview (`Total outstanding`, `Upcoming installments`, `Overdue`), aging buckets (`Current`, `1–30 days`, `31–60 days`, `61+ days`), project & author balance tables, follow-up log, and configurable synthetic reminder policy.
- `ProjectProgressControls.tsx` — Extends existing PPMS milestones (`summary.milestones`) with assigned lead, pending author action, revision summary, payment hold flag + reason, authorized milestone ETA dates, and author-visible vs internal updates.

### Workspace Wiring
- `src/app/App.tsx` — Holds isolated synthetic `commercial` state (reset in demo mode), registers `#/dashboard/receivables` (`Pending dues`), and passes `commercial` / `onCommercialChange` to `AuthorsWorkspace`, `ProjectsWorkspace`, `AgreementsDirectory`, and `BooksWorkspace`.
- `src/app/AdminShell.tsx` — Adds `Pending dues` to `Today` contextual subnav and breadcrumbs.
- `src/features/agreements/AgreementsDirectory.tsx` — Adds segmented toggle (`Agreements` | `Publishing requests`) preserving the canonical 14-clause agreement directory and `AgreementWorkspace`.
- `src/features/authors/AuthorsWorkspace.tsx` — Adds `Register` button in directory header and `Account & access` tab inside Author 360°.
- `src/features/books/BooksWorkspace.tsx` — Extends `Author copies` tab with `Pricing` | `Orders` | `Entitlements` segmented switch, preserving existing PPMS entitlements intact.
- `src/features/projects/ProjectsWorkspace.tsx` — Mounts `ProjectProgressControls` beneath `AuthorProcessStrip` in `Overview` and `FlexiblePaymentsPanel` in `Payment & Integrations`.

---

## 3. Core Business Rules & Invariants Enforced

1. **Agreement-First Payment Gate:** Advancing a publishing request to `awaiting_payment` throws unless `agreementExecuted === true`.
2. **Executed Agreement Immutability:** Direct edits to terms, plan customization, or backward stage transitions are blocked once signed. Material changes require `openNewAgreementRevision(...)`, which increments revision number, resets `agreementExecuted = false`, and clears `paymentReady = false` until re-signed.
3. **Original Plan Snapshot Integrity:** Customizing a negotiated plan never mutates `BASE_PLAN_CATALOG` or `planTerms.originalSnapshot`.
4. **Central Identity & Coexistence:** One account supports both `bookstore_customer` and `approved_author` (`customer_and_author`) simultaneously. Duplicate Firebase UID or email linking across distinct authors is rejected. Author workspace eligibility remains independent from payment balance.
5. **Private Author Copy Isolation:** Every pricing rule carries `privateToAuthorOnly: true`, rejects unit prices above retail MRP, rejects unauthorized authors (`rule.authorId !== requestingAuthorId`), prevents negative complimentary balances, and restores complimentary copies on cancellation or refund.
6. **Payment Honesty & Reconciliation:** Installment totals must equal `agreedDealInr + additionalChargesInr - approvedDiscountInr`. Duplicate non-failed/non-reversed payment references are rejected. Manual entries always set `isGatewayVerified: false` and cannot self-promote to gateway `verified`.
7. **Synthetic Reminders Auto-Stop:** Once installment balance reaches `0`, overdue/upcoming totals drop to zero and synthetic reminders stop automatically. No real email, SMS, or WhatsApp messages are dispatched.
8. **Author-Visible vs Internal Isolation:** `getAuthorVisibleProgressUpdates` strictly excludes `internal_only` notes from author-facing views.

---

## 4. Automated Test & Build Verification (Actual Results)

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| Typecheck | `npm run typecheck` | **PASS** | `tsc --noEmit` exited `0` |
| Lint | `npm run lint` | **PASS** | `tsc --noEmit && eslint firestore.rules` exited `0` |
| Unit Tests | `npm test` | **PASS** | **126 / 126 passed**, `0` failed (includes 8 multi-scenario tests in `tests/batch3Commercial.test.ts` covering all 17 Batch 3 & regression requirements) |
| Firestore Rules Tests | `node --experimental-strip-types --test firestore.rules.test.ts` | **PASS** | **7 / 7 passed**, `0` failed |
| Production Admin Build | `npm run build` | **PASS** | Vite production build exited `0` |
| Standalone Author Portal Build | `npm run build:author` | **PASS** | Vite build (`dist-author/`) exited `0` |
| Synthetic Preview Build | `npm run build:preview` | **PASS** | Exited `0` |
| Playwright Browser Tests | `npm run test:browser` | **BLOCKED (Environment)** | Failed with `browserType.launch: Executable doesn't exist at /ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`. Playwright browser binaries are not installed in this container; run `npx playwright install` in CI or a browser-enabled runner to execute `browser-tests/*.spec.mjs`. |

---

## 5. Preserved Baselines

- **M04 Bookstore Management:** All 13 modules (`src/features/bookstore/*`) untouched and verified via `BOOKSTORE_SECTIONS.length === 13`.
- **Batch 2 Author Submissions:** All submission modules (`src/features/submissions/*`) and the exact `20,000,000`-byte direct upload cap (`AUTHOR_MAX_UPLOAD_BYTES`) preserved and regression-tested.
- **Core Navigation Contract:** `src/domain/workspace.ts` retains the exact 8 routes (`tests/workspace.test.ts` passes).
- **Security & Auth:** `src/firebase/*`, `firestore.rules`, and `firebase-blueprint.json` were not modified.

---

## 6. Remaining Backend Integration Requirements

All Batch 3 data currently operates strictly in isolated in-memory synthetic state (`CommercialState`). Production activation requires the following trusted backend services:

1. **Main 30 Publishing Request Intake API:** Persist online requests from the Main website into Firestore / backend queue, trigger authenticated admin notifications, and sync author-visible responses back to the Author Portal.
2. **Server-Authorized Identity Linking (Firebase Auth + Medusa):** Replace manual UID/Medusa customer ID text entry with a server-side Cloud Function / Admin SDK endpoint that issues signed time-limited invite tokens, verifies email ownership, binds `firebaseUid ↔ authorId ↔ medusaCustomerId`, and updates custom claims / capabilities atomically.
3. **Zoho Books & Zoho Payments Integration:**
   - Replace `pending_zoho_books` and `pending_zoho_payments` placeholders with server-side webhook receivers and idempotent ledger sync.
   - Only verified Zoho Payments webhooks may transition a `PaymentRecord` to `status: 'verified'` and `isGatewayVerified: true`.
   - Generate official GST invoices and payment links via Zoho APIs rather than local synthetic references.
4. **Medusa Private Author Copy Variants & Fulfillment:** Connect `medusaVariantId` on `AuthorCopyPricingRule` to authorized private customer-group pricing or backend-signed author checkout endpoints so private author rates never leak into public storefront endpoints.
5. **Notification Transport (Email / WhatsApp):** Wire the configurable reminder policy (`ReminderPolicyConfig`) to a server-side scheduled job with verified delivery templates and opt-out controls, preserving the `stopWhenCleared` invariant.

---

## 7. Git Push / Environment Note

- This AI Studio sandbox container does not contain a `.git` repository (`git status` returns `fatal: not a git repository`). No automatic `git commit` or `git push` could be executed from inside the sandbox.
- Export / sync these workspace changes to your local checkout of `isrmayank/ASTRALINK-ADMIN-30` on `main` and push with `[skip netlify]` in the commit message without deploying.
