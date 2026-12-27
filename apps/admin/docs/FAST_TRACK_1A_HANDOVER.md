# Astralink Admin 30 — Fast Track 1A Handover Report
## Publishing Requests & Agreement Backend Integration

**Date:** 2026-12-07  
**Scope:** Fast Track 1A only (Publishing Requests & Agreement Backend Integration). Fast Track 1B+, CRM, Author Registration, Bookstore, Payment activation, Notifications, hosted Firebase/IAM changes, and Netlify deployment were intentionally not started or modified.

---

## 1. Completed Functionality

### 1.1 Publishing Requests Persistence (`/server/publishing-requests/*`)
- Extended the Batch 4.1A transactional Firebase Admin repository (`server/publishing-requests/repository.mjs`) and HTTP API (`server/publishing-requests/apiHandler.mjs`):
  - **Create & Retrieve:** Authoritative plan snapshot preservation (`selectedPlanSnapshot`), strict fail-closed `503 PLAN_CATALOG_UNAVAILABLE` when canonical plan catalog is unavailable, stable request IDs, idempotency replay protection (`idempotency_keys`), and transactional duplicate active-request prevention (`publishing_request_active_keys`) returning `409 DUPLICATE_ACTIVE_REQUEST`.
  - **Edit Details (`PATCH /api/v1/publishing-requests/:id`):** Author name, phone, book title (atomically updates active duplicate-key lock), manuscript summary, custom requirements, and adding requested changes with optimistic `expectedRevision` locking.
  - **Search, Filtering & Bounded Cursor Pagination (`GET /api/v1/publishing-requests`):** Added bounded `search` query filtering (case-insensitive substring match across ID, book title, author name/email, coordinator, and plan name) alongside `stage`, `coordinatorName`, `authorId`, and signed cursor pagination capped at 50 records per page.
  - **Staff Assignment & Follow-Up Scheduling (`PATCH /api/v1/publishing-requests/:id/review`):** Coordinator UID/name assignment, `YYYY-MM-DD` follow-up dates, requested change accept/reject decisions, and validated stage updates.
  - **Consultation History (`POST /api/v1/publishing-requests/:id/consultations`):** Persisted consultation log (channel, summary, coordinator, optional follow-up date) that auto-advances `request_received` / `under_review` requests into `consultation`.
  - **Internal Notes vs Author-Visible Responses (`POST /api/v1/publishing-requests/:id/messages`):** Role-enforced message visibility (`author_visible` vs `internal_only`). Author callers are blocked from posting `internal_only` notes (`403`) and `projectForCaller` strips `internalNotes`, `coordinatorUid`, and all `internal_only` messages from author responses.
  - **Append-Only Audit Trail (`GET /api/v1/publishing-requests/:id/audit`):** Every creation, edit, review, consultation, note/reply, agreement customization, approval, revision reopening, execution verification, payment readiness transition, and cancellation/rejection writes an atomic audit record inside the same transaction.

### 1.2 Agreement Management & Lifecycle Workflow
- Extended the canonical agreement & negotiation data model in `src/backend/contracts.ts` and `server/publishing-requests/repository.mjs` without creating any duplicate agreement or signature engine:
  - **Plan Customization (`PATCH /api/v1/publishing-requests/:id/agreement`):** Preserves `selectedPlanSnapshot` immutably while recording customized additional services, negotiated discounts, deliverables, included author copies, royalty terms, publishing timeline, special conditions, and **flexible payment schedules** (`full`, `advance`, `installments`, `milestone` with optional installment rows whose integer-paise sum must equal `agreedTotalPaise`).
  - **Integer Paise Arithmetic:** All financial amounts (`basePricePaise`, `additionalServices[].pricePaise`, `negotiatedDiscountPaise`, `installments[].amountPaise`, `agreedTotalPaise`) are validated as safe non-negative integers in INR paise.
  - **Revision History & Approval (`POST /api/v1/publishing-requests/:id/approve`, `POST /api/v1/publishing-requests/:id/revisions`):** Every customization and approval appends an immutable snapshot to `agreementRevisions[]`. Approval computes a deterministic server SHA-256 canonical digest (`sha256:<64-hex>`) covering all legally material terms and transitions to `approved` or `awaiting_signature`. Opening a new revision preserves all prior executed records in `historicalExecutedSnapshots[]` while resetting current execution/payment flags until re-approved and re-verified.
  - **Validated Publishing Lifecycle:** Supports `request_received → under_review → consultation → revised_agreement → approved → awaiting_signature → verified_execution → awaiting_payment → author_activation`, plus explicit `cancelled` / `rejected` closures (which release the active duplicate lock) and backward compatibility with `signed`. Direct review patches cannot spoof `approved`, `verified_execution`, `awaiting_payment`, `cancelled`, or `rejected`.

### 1.3 Canonical Verification & Fail-Closed Boundaries (`server/foundation/canonicalVerification.mjs`)
- Added deterministic server-side canonical JSON serialization and SHA-256 digest computation aligned with `src/features/commercial/agreementVerification.ts`.
- Defined the Main 30 canonical signature verification adapter contract (`CanonicalSignatureVerifierAdapter`) and default fail-closed adapter (`createFailClosedCanonicalSignatureVerifier()`), returning `503 SIGNATURE_VERIFIER_UNAVAILABLE` until wired to the Main 30 canonical signature service.
- `verifyCanonicalAgreementExecution` rejects client-asserted signature statuses, preview simulations, and raw matching hashes without independent trusted verifier confirmation (`POST /api/v1/publishing-requests/:id/verify-execution`).
- Defined the payment provider readiness adapter contract (`PaymentProviderReadinessAdapter`) and default fail-closed adapter (`createFailClosedPaymentProviderAdapter()`), returning `503 PAYMENT_PROVIDER_NOT_CONFIGURED` on `POST /api/v1/publishing-requests/:id/proceed-payment` until Zoho Payments / Zoho Books are configured.

### 1.4 Connected UI Integration
- Extended `src/backend/repositories.ts` (`PublishingRequestRepositoryAdapter`, `ConnectedPublishingRequestAdapter`, `PreviewPublishingRequestAdapter`) with all Fast Track 1A operations and typed error codes.
- Created `src/features/commercial/usePublishingRequestsBackend.ts` and `src/features/commercial/components/ConnectedPublishingRequestsView.tsx` to connect the Publishing Requests workspace (under Agreements) to the persistent backend when running in connected mode via `VITE_PUBLISHING_API_URL` and Firebase ID tokens (`user.getIdToken()`).
- Preserved isolated Preview mode, existing 8-module navigation, layouts, brand colors, and typography; kept connected execution-verification and payment actions honestly disabled when their upstream providers are unconfigured; added `.env.example` with empty `VITE_PUBLISHING_API_URL=`.

### 1.5 Candidate Firestore Rules (Not Deployed)
- Added explicit client-deny rule `match /publishing_request_active_keys/{keyId} { allow read, write: if false; }` in `docs/candidate-firestore.rules` and removed a redundant trailing catch-all match so `@firebase/security-rules` ESLint passes cleanly.
- Live `firestore.rules` and hosted Firebase resources were **not** modified or deployed.

---

## 2. Verification & Test Results

| Check | Command | Actual Result |
| --- | --- | --- |
| TypeScript typecheck | `npm run typecheck` | **PASS** (0 errors) |
| Lint + live rules check | `npm run lint` | **PASS** (0 errors) |
| Candidate rules lint | `npx eslint docs/candidate-firestore.rules` | **PASS** (0 errors, 0 warnings) |
| Unit & contract tests | `npm test` | **PASS — 167 / 167 passed** (all 161 existing tests + 6 new Fast Track 1A suites in `tests/fastTrack1a.test.ts`) |
| Live Firestore rules tests | `node --experimental-strip-types --test firestore.rules.test.ts` | **PASS — 7 / 7 passed** |
| Admin production build | `npm run build` | **PASS** |
| Author portal build | `npm run build:author` | **PASS** |
| Synthetic preview build | `npm run build:preview` | **PASS** |
| Browser regression suite | `npx playwright test --list` / `npm run test:browser` | **36 tests in 16 files verified intact**, but browser execution is **blocked in this container** because Playwright Chromium binary is not installed (`/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell` missing). |
| Firebase Emulator suite | `scripts/verify-publishing-emulators.mjs` | **Blocked in this container** because Java JVM is not installed (`which java` missing). Run in CI (`publishing-emulators` job in `.github/workflows/validate.yml`) or a Java-equipped host. |

> **Workspace Git Note:** This sandbox workspace does not contain a `.git` directory (`git rev-parse` returns `not a git repository`), so no git commits or pushes were executed from this environment.

---

## 3. Remaining External Integration Dependencies

1. **Authoritative Publishing Plan Catalog (Main 30):** Connected request creation intentionally fails closed (`503 PLAN_CATALOG_UNAVAILABLE`) until the server runtime is injected with the canonical Main 30 publishing plan catalog.
2. **Main 30 Canonical Signature Verification Service:** `verifyAgreementExecution` intentionally fails closed (`503 SIGNATURE_VERIFIER_UNAVAILABLE`) until an authoritative `CanonicalSignatureVerifierAdapter` implementation backed by Main 30 is configured.
3. **Zoho Payments / Zoho Books Provider:** `proceedToAgreedPayment` intentionally fails closed (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`) until Zoho Payments / Zoho Books server credentials and provider adapter are configured.
4. **Hosted Backend API & Candidate Rules Activation:** Deploy the `/api/v1/publishing-requests` HTTP server behind an approved staging/production host, set `VITE_PUBLISHING_API_URL` in the frontend deployment environment, and review/deploy `docs/candidate-firestore.rules` and `docs/candidate-firestore.indexes.json` together with Main 30 compatibility checks.
5. **CI Verification:** Run the existing GitHub Actions `validate.yml` workflow (`publishing-emulators` + `test:browser`) on the repository to execute live Firebase Emulator and all 36 Playwright browser regression tests.
