# ASTRALINK ADMIN 30 — BATCH 4.1 HANDOVER REPORT
## Firebase Backend Foundation & Remaining Safety Hardening

**Repository:** `isrmayank/ASTRALINK-ADMIN-30` (`astralink-admin@0.12.0`)
**Verified Firebase Project:** `spartan-monument-v7cdj` (read-only inspection only; untouched)
**Verified Firestore Database ID:** `ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986` (read-only inspection only; untouched)
**Date:** 2026-12-06

---

## 1. Executive Summary & Status Classification

Batch 4.1 closes all five remaining Batch 3.1 safety defects and establishes the versioned Firebase backend foundation, repository adapter architecture, candidate security rules and composite indexes, and the first end-to-end transactional persistence vertical slice (`Publishing Requests`) without touching any hosted Firebase project, rules, indexes, IAM, or production deployment.

| Workstream | Status | Summary |
| --- | --- | --- |
| Part A.1 — Strict Bookstore Preview Isolation | **Implemented and tested** | `App.tsx` and `BookstoreWorkspaceApp.tsx` block synthetic Bookstore state, role switching, and mutations outside `'preview'` mode, rendering an honest `Not connected` view in connected mode while keeping all 13 modules intact in preview. |
| Part A.2 — Cryptographic SHA-256 Canonical Agreement Verification | **Implemented and tested** | Replaced FNV-1a with RFC-6234 SHA-256 canonical digest (`sha256:<64-hex>`) covering all legally material terms and bindings; separated preview fingerprints; enforced fail-closed trusted server verification (`verifyAuthoritativeAgreementContract`). |
| Part A.3 — Session Transition & Stale Async Protection | **Implemented and tested** | Added UID-scoped `SessionTransitionController`, monotonic `sessionGeneration` / `sessionKey` in `FirebaseProvider`, stale response rejection in `App.tsx` and `author/main.tsx`, and empty `createEmptyOpsState()` in disconnected mode. |
| Part A.4 — Atomic Offline Author Registration | **Implemented and tested** | Added `prepareAtomicPreviewOfflineRegistration` preparing CRM + commercial account state together before a single atomic commit; expanded server-side `OfflineRegistrationTransactionContract`. |
| Part A.5 — Internal AI Studio Asset Removal & Build Exclusion | **Implemented and tested** | Removed all 3 files under `public/assets/aistudio/`, added `public/assets/aistudio/` to `.gitignore`, added `excludeInternalAssets` Vite plugin to both `vite.config.ts` and `vite.author.config.mjs`, verified `0` assets in `dist/` and `dist-author/`. |
| Part B — Firebase Backend Foundation (Contracts, Auth, Transactions, Storage, Audit, Adapters) | **Implemented and tested** | Added `/src/backend/contracts.ts`, `/src/backend/authorization.ts`, `/src/backend/repositories.ts`, `/server/foundation/auth.mjs`, `/server/foundation/transactions.mjs`, `/docs/candidate-firestore.rules`, `/docs/candidate-firestore.indexes.json`. |
| Part C — Publishing Request Persistence Vertical Slice | **Implemented and tested** | Implemented `/server/publishing-requests/repository.mjs` and `/server/publishing-requests/apiHandler.mjs` with RBAC, ownership isolation, idempotency, optimistic revision locking, rollback, cursor pagination, and append-only audit logs. |
| Firestore Emulator Live Execution | **Blocked** | `firebase` CLI (`15.37.0`) is present, but `java` JVM is not installed in the sandbox (`java: not found`); verified instead via deterministic transactional Firestore adapter with true rollback. |
| Playwright Headless Browser Suite | **Blocked** | Playwright Chromium binary is missing in the sandbox (`/ms-playwright/chromium_headless_shell-1255/...`). |
| Connected Live Backend HTTP Deployment | **Backend-dependent** | Connected UI fails closed with `Not connected` until trusted Node/Cloud Run API hosting for `/server/publishing-requests/apiHandler.mjs` is deployed and `apiBaseUrl` is configured. |
| Git Push (`[skip netlify]`) | **Blocked** | No `.git` repository directory exists in `/app/applet` in this sandbox; changes are ready in the workspace for commit/push from a git-initialized clone. |

---

## 2. Hosted Firebase Resources Confirmation (Read-Only Guarantee)

- **No hosted Firebase project was created or replaced.**
- **No hosted Firestore rules (`firestore.rules`), composite indexes, Cloud Storage buckets, Storage rules, IAM roles, custom claims, or hosted Firestore documents were deployed or modified.**
- Live `/firestore.rules` remains byte-for-byte unchanged and continues to pass `firestore.rules.test.ts` (7/7).
- All new rules and indexes are staged strictly as candidate review artifacts under `/docs/candidate-firestore.rules` and `/docs/candidate-firestore.indexes.json`.

---

## 3. Part A — Remaining Batch 3.1 Safety Defects Closed

### 3.1 Strict Bookstore Preview Isolation
- Added `canAccessSyntheticBookstore(mode)` and `resolveBookstoreWorkspaceAvailability(mode)` in `src/domain/appMode.ts`.
- Gated `if (bookstoreMode)` in `src/app/App.tsx` so `<BookstoreWorkspaceApp>` is only mounted when `runtimeMode === 'preview'`; connected or disconnected access (including direct `#/bookstore/*` hash routes) renders an honest `Not connected` / `Sign in required` view with `Return to Publishing`.
- Updated `src/features/bookstore/BookstoreWorkspaceApp.tsx` to require `runtimeMode`, initialize `state` to `null` outside `'preview'`, and structurally prevent role switching, Reset Demo, or synthetic state creation in non-preview modes.

### 3.2 Canonical Agreement Verification (SHA-256 + Trusted Server Proof)
- Created `src/features/commercial/agreementVerification.ts` implementing zero-dependency RFC-6234 SHA-256 (`sha256Hex`) and deterministic key-sorted canonical JSON serialization (`canonicalizeJson`).
- Separated `computePreviewAgreementFingerprint` (`preview-<16-hex>`, non-authoritative) from `computeCanonicalAgreementSnapshotSha256` (`sha256:<64-hex>`), covering agreement ID, revision, author ID, account ID, purchase intent ID, executed agreement ref, standard terms, original plan snapshot, negotiated add-ons/discount/total in integer paise, currency, deliverables, copies, royalty terms, timeline, payment schedule, special conditions, and accepted requested changes.
- Replaced FNV-1a in `src/features/commercial/commercialStore.ts`.
- Enforced `verifyAuthoritativeAgreementContract` requiring a `TrustedAgreementVerifier` callback plus `verificationSource === 'trusted_server'`, `digestAlgorithm === 'SHA-256'`, `serverVerificationId`, `executedAgreementRef`, and full identity/amount/digest binding — failing closed whenever the verification service is unavailable. Zoho Sign was **not** introduced.

### 3.3 Session Transition & Stale Async Data Protection
- Created `src/domain/sessionGuard.ts` (`SessionTransitionController`, `buildSessionKey`) issuing generation + UID + mode bound request tokens.
- Updated `src/firebase/FirebaseProvider.tsx` to expose `sessionGeneration` and `sessionKey`, bump generation synchronously on UID change, sign-out, expiry, and preview toggles, immediately clear `isAdmin` / `authorProfile` before async role checks, and discard stale `getDoc` / `findAuthorProfileByEmail` responses.
- Updated `src/app/App.tsx` and `author/main.tsx` to guard `refreshWorkspace`, `loadLive`, and `runSync` with `SessionTransitionController`, replace `createDemoOps()` initial/disconnected state with `createEmptyOpsState()`, and key `<AdminShell>`, `<AuthorPortal>`, and `<BookstoreWorkspaceApp>` on `sessionKey`.

### 3.4 Atomic Offline Author Registration
- Added `prepareAtomicPreviewOfflineRegistration` in `src/features/commercial/commercialStore.ts` validating CRM + commercial duplicates, email, Firebase UID, Medusa customer ID, and deal/advance amounts before preparing both `nextCrm` and `nextCommercial` in memory together.
- Updated `OfflineAuthorRegistrationDialog.tsx` and `AuthorsWorkspace.tsx` to commit both states atomically via `onCommitAtomicRegistration` (zero partial CRM author on validation or conflict error).
- Expanded `OfflineRegistrationTransactionContract` (`schemaVersion: '1.0.0'`) in `src/features/commercial/types.ts` for future server-side transactions covering Author, CRM relationship, central account (`activateRealEntitlement: false`), optional publishing request/project/payment plan refs, and audit event metadata.

### 3.5 Internal AI Studio Asset Removal & Build Exclusion
- Deleted `public/assets/aistudio/Paste_December_06__2026_-_8_10PM_ea14eaab`, `public/assets/aistudio/Paste_December_06__2026_-_9_07PM_86497614`, and `public/assets/aistudio/Astralink_PPMS_Apple_Inspired_7_Phase_Implementation_965b98d6.pdf` after confirming zero application references.
- Preserved `/public/brand/` and `/public/licenses/`.
- Added `public/assets/aistudio/` to `.gitignore`.
- Created `preview/exclude-internal-assets.mjs` and wired it into both `vite.config.ts` and `vite.author.config.mjs`. Verified `DIST_AISTUDIO_COUNT=0` across `dist/` and `dist-author/`.

---

## 4. Existing Firestore Schema Audit (31 Live + 3 PPMS Server Collections)

Inspected `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, and `/server/`:

1. **23 Existing Admin / PPMS / Legacy Billing Collections (in `firebase-blueprint.json` & `firestore.rules`):**
   `admins`, `workspace_settings`, `publisher_profiles`, `agreement_settings`, `authors`, `leads`, `projects`, `agreements`, `invoices`, `ledger_entries`, `billing_quotes`, `billing_proformas`, `products`, `vendors`, `expenses`, `expense_payments`, `print_runs`, `included_entitlements`, `shipments`, `catalogue_entries`, `royalty_statements`, `royalty_settlements`, `support_tickets`.
2. **8 Existing M03.2/M03.3 Server-Only Central Catalogue Collections (explicit `allow read, write: if false`):**
   `catalogue_books`, `catalogue_authors`, `catalogue_categories`, `catalogue_collections`, `catalogue_revisions`, `catalogue_publications`, `catalogue_audit_logs`, `catalogue_medusa_links`.
3. **3 Existing PPMS Server-Side Final-Review Collections (in `/server/ppms/final-review.mjs`):**
   `ppms_trusted_completion_evidence`, `ppms_final_reviews`, `ppms_final_review_history` (added explicitly as client-denied in `/docs/candidate-firestore.rules`).

### Canonical Mapping (No Duplicate Collections)
- **Authors & Projects & Agreements & Support:** Reuse existing canonical `authors`, `projects`, `agreements`, `support_tickets`.
- **Bookstore Catalogue:** Reuse existing server-only `catalogue_*` collections (owned by M03.2/M03.3).
- **New Server-Only Batch 4.1+ Collections (in `docs/candidate-firestore.rules`):**
  `publishing_requests`, `publishing_request_audit_logs`, `idempotency_keys`, `author_accounts`, `author_submissions`, `author_copy_pricing`, `author_copy_orders`, `project_payment_plans`, `payment_records`, `commercial_audit_logs`.

---

## 5. Architecture & Six-Repo Boundary Preservation

- **Backend Service Pattern:** Extended the existing zero-dependency Node ESM `/server/*` pattern (`/server/foundation/auth.mjs`, `/server/foundation/transactions.mjs`, `/server/publishing-requests/repository.mjs`, `/server/publishing-requests/apiHandler.mjs`) alongside `/server/catalogue/*` and `/server/ppms/*`. No second backend framework introduced.
- **Six-Repo Separation:**
  - **Firebase:** Shared auth & Firestore persistence (`spartan-monument-v7cdj`).
  - **Admin 30:** Operational control plane (this repo).
  - **Main 30:** Public storefront & author intake; candidate rules checked for compatibility (zero breaking changes to existing collections; Main 30 rules not present in this repo and must be merged/reviewed before deployment).
  - **Medusa / Zoho Payments / Zoho Books:** Fail-closed typed adapters (`503 INTEGRATION_NOT_CONFIGURED`) in `server/foundation/transactions.mjs`; zero duplicate payment, invoicing, or e-commerce engines created.

---

## 6. Versioned Data Contracts, RBAC, Transactions & Private Storage

- **Versioned Contracts (`src/backend/contracts.ts`):** `schemaVersion: '1.0.0'`, integer minor currency units (`INR` paise), runtime validators, and strict `resolveBackendEnvironmentConfig` blocking emulator-to-production fallback and production synthetic preview.
- **Capability Matrix (`src/backend/authorization.ts` & `server/foundation/auth.mjs`):** Covers all 10 roles (`owner_super_admin`, `admin`, `publishing_ops`, `editorial`, `design`, `store_ops`, `finance`, `support`, `author`, `customer`), server token verification (`verifyIdToken(token, true)`), suspension/revocation/expiry checks, ownership scoping, and private field stripping (`internalNotes`, `coordinatorUid`).
- **Repository Adapters (`src/backend/repositories.ts`):** Central `selectPublishingRequestAdapter` cleanly separates `PreviewPublishingRequestAdapter`, Emulator/Test adapter, and fail-closed `ConnectedPublishingRequestAdapter` (zero synthetic fallback, zero `localStorage` authoritative storage).
- **Transactions, Idempotency & Audit (`server/foundation/transactions.mjs`):** All-or-nothing transactional rollback, `assertExpectedRevision` (`409 REVISION_CONFLICT`), `executeIdempotentInTransaction` (`409 IDEMPOTENCY_PAYLOAD_MISMATCH`), and `appendAuditEventInTransaction` with deep redaction (`redactAuditMetadata`) stripping tokens, auth headers, credentials, payment instruments, and raw manuscript text.
- **Private File Storage Contracts (`src/backend/contracts.ts`):** Exact `20,000,000`-byte cap for DOCX/PDF/TXT manuscripts, `5,000,000`-byte cap for JPG/PNG/WebP photos, magic-byte validation (`validateFileMagicBytes`), public HTTPS external fallback validation, non-guessable project-scoped private paths (`buildPrivateStoragePath` rejecting traversal), signed upload/download contracts, quarantine state, and orphan cleanup policy.

---

## 7. Publishing Request Vertical Slice (`Part C`)

Implemented in `/server/publishing-requests/repository.mjs` and `/server/publishing-requests/apiHandler.mjs`:
- `POST /api/v1/publishing-requests` — validates payload & authoritative plan catalog (fails closed with `503` if catalog unavailable), binds verified identity (prevents author impersonation), captures immutable `selectedPlanSnapshot`, stores requested changes, deduplicates retries via `Idempotency-Key`, writes `publishing_requests/{id}` + `publishing_request_audit_logs/{eventId}` atomically.
- `GET /api/v1/publishing-requests/:id` — enforces staff or owning-author access, denies cross-author reads (`403`), strips private fields for author callers.
- `GET /api/v1/publishing-requests` — bounded cursor pagination (`1 <= limit <= 50`), stage/coordinator/author filters, automatic own-record scoping for authors.
- `PATCH /api/v1/publishing-requests/:id/review` — staff review capability only, `expectedRevision` optimistic concurrency check (`409`), explicit stage transition enforcement (`400`), executed-agreement immutability (`409`), immutable `selectedPlanSnapshot`, atomic append-only audit event.
- `GET /api/v1/publishing-requests/:id/audit` — `audit:read` capability only.

---

## 8. Candidate Firestore Rules & Indexes (Not Deployed)

- **`/docs/candidate-firestore.rules`**: Preserves all 31 existing collection rules from `/firestore.rules`, adds strict server-only (`allow read, write: if false`) match blocks for all 10 new Batch 4.1 collections + 3 PPMS final-review collections, and adds a default-deny catch-all.
- **`/docs/candidate-firestore.indexes.json`**: Defines 14 candidate composite indexes across `publishing_requests`, `author_submissions`, `projects`, `author_copy_orders`, `project_payment_plans`, `publishing_request_audit_logs`, and `commercial_audit_logs`.
- **Compatibility Risk Note:** Main 30's own `firestore.rules` was not present in this repository. Before deploying candidate rules to `spartan-monument-v7cdj`, diff against Main 30's rules to ensure no collection overlap or accidental rule overwrite.

---

## 9. Verification Results (Actual Run Outputs)

| Check | Command | Result | Details |
| --- | --- | --- | --- |
| TypeScript check | `npm run typecheck` | **PASS** | 0 errors |
| ESLint | `npm run lint` | **PASS** | 0 errors, 0 warnings |
| Unit & Backend tests | `npm test` | **PASS** | **159 / 159 passed** (0 failed; preserves all 143 prior tests + 16 new Batch 4.1 tests across `tests/batch41Hardening.test.ts` and `tests/batch41BackendFoundation.test.ts`) |
| Live Firestore Rules tests | `node --experimental-strip-types --test firestore.rules.test.ts` | **PASS** | **7 / 7 passed** (live `firestore.rules` unmodified) |
| Production Admin build | `npm run build` | **PASS** | Built cleanly; `0` `assets/aistudio` files in `dist/` |
| Production Author Portal build | `npm run build:author` | **PASS** | Built cleanly; `0` `assets/aistudio` files in `dist-author/` |
| Synthetic Preview build | `npm run build:preview` | **PASS** | Built cleanly; `0` `assets/aistudio` files in outputs |
| Firestore Emulator tests | `firebase --version` / `java -version` | **BLOCKED** | `firebase` CLI `15.37.0` installed, `java` JVM missing (`java: not found`). Transactional rollback, RBAC, idempotency, concurrency, and pagination verified via `createTransactionalFirestoreAdapter`. |
| Playwright browser suite | `npm run test:browser` | **BLOCKED** | Missing headless browser binary `/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell` (`34 failed` on launch). |

---

## 10. Required Future Deployment & IAM Prerequisites (Batches 4.2–4.4)

1. **Hosting Runtime:** Deploy `/server/publishing-requests/apiHandler.mjs` (and upcoming `/server/*` services) behind an authenticated Node/Cloud Run or Firebase Functions v2 HTTPS service connected to Firestore database `ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986`.
2. **Least-Privilege IAM Roles for Service Identity:**
   - `roles/datastore.user` (scoped to Firestore read/write transactions on `spartan-monument-v7cdj`)
   - `roles/firebaseauth.viewer` (ID token verification & revocation checks without broad admin mutation privileges)
   - Future Batch 4.3 storage signer role scoped strictly to private object prefixes (`private/manuscript/*`, `private/author_photo/*`, `private/cover_reference/*`)
3. **Emulator CI Verification:** Run candidate rules and `publishing-requests` integration suite against live Firebase Firestore Emulator in a CI runner with OpenJDK 21+ and Playwright Chromium installed.
4. **Main 30 Rule Merge:** Reconcile `/docs/candidate-firestore.rules` and `/docs/candidate-firestore.indexes.json` with Main 30 before deploying to `spartan-monument-v7cdj`.
5. **Next Batches:**
   - **Batch 4.2:** Connect Author Accounts, Offline Registration atomic server endpoint, Canonical Agreement server verifier, and flexible payment plan persistence.
   - **Batch 4.3:** Private Cloud Storage signed upload/download & quarantine scanning (`20,000,000`-byte cap) for Manuscripts and Author Photos.
   - **Batch 4.4:** Real Medusa, Zoho Payments, and Zoho Books webhook/API connectors replacing fail-closed stubs.
