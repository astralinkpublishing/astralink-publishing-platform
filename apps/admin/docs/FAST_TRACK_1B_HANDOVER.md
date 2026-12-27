# ASTRALINK ADMIN 30 — FAST TRACK 1B HANDOVER REPORT
## CRM, Lead Conversion, Offline Author Registration & Identity Preparation

**Baseline:** `8db816210aa097ebb9afa5401638c252a374c2af` (after Fast Track 1A completion)  
**Scope Completed:** Fast Track 1B ONLY (Fast Track 1C was NOT started)

---

## 1. Implemented Capabilities

### 1.1 Server-Authoritative CRM Backend (`server/crm/repository.mjs`, `server/crm/apiHandler.mjs`)
- **Manual Lead Creation & Enquiry Management (`POST /api/v1/crm/leads`):**
  - Staff-only (`crm:manage`) with transactional idempotency (`Idempotency-Key` + canonical payload hash mismatch protection `409 IDEMPOTENCY_PAYLOAD_MISMATCH`).
  - Transactional duplicate lead detection via `crm_lead_active_keys/{hash}` (normalized email+bookTitle and name+bookTitle -> `409 DUPLICATE_LEAD`); closing or converting a lead releases the active lock.
- **Lead Assignment, Status, Follow-Ups, Consultations & Internal Notes:**
  - `PATCH /api/v1/crm/leads/:id` enforces optimistic concurrency (`expectedRevision`, `409 REVISION_CONFLICT`), prevents setting `converted` directly outside the conversion endpoint, preserves immutable activity history, and restricts `internalNotes` strictly to verified staff.
  - `POST /api/v1/crm/leads/:id/consultations` logs consultation history (`Phone`, `WhatsApp`, `Video call`, `Office visit`, `Email`), updates follow-up dates, and advances `new`/`contacted` leads to `consultation`.
- **Search, Filtering & Bounded Cursor Pagination (`GET /api/v1/crm/leads`):**
  - Bounded `limit` (`1..50`, default `20`), base64url cursor pagination (`nextCursor`), filtering by `stage`, `assignedCoordinatorName`, `followUpDue`, and `search`.
- **Publishing Request Linking (`POST /api/v1/crm/leads/:id/link-request`):**
  - Transactionally verifies existence of target Fast Track 1A `publishing_requests/{id}` before linking.

### 1.2 Trusted Transactional Lead-to-Author Conversion (`POST /api/v1/crm/leads/:id/convert`)
- Staff-only (`crm:convert`) inside a single Firestore transaction with idempotency (`executeIdempotentInTransaction`) and all reads performed before writes.
- Preserves all existing lead history (`events`, `consultations`, `internalNotes`) immutably.
- Prevents duplicate author profiles (`crm_author_email_keys/{hash}` -> `409 DUPLICATE_AUTHOR_PROFILE`) unless `existingAuthorId` is explicitly selected and verified.
- Links author (`crm_authors/{authorId}`) and Fast Track 1A `publishing_requests/{id}` bidirectionally.
- Links eligible `projects/{projectId}` references ONLY after explicit authorization (`authorizeProjectLink === true`, `publishing_request:review` capability, project existence, and non-conflicting author ownership). Never creates unauthorized projects.
- Rolls back completely on any mid-transaction write error.

### 1.3 Trusted Offline Author Registration (`server/author-registration/repository.mjs`, `POST /api/v1/author-registrations`)
- Replaces the preview-only registration boundary in connected mode while preserving Preview mode completely.
- Supports all three registration modes: `new_author`, `existing_author`, and `existing_customer`.
- Captures an immutable publishing plan snapshot from the canonical plan catalog; fails closed (`503 PLAN_CATALOG_UNAVAILABLE`) when unavailable.
- Validates negotiated publishing amount, advance arrangement, and flexible installment schedule sums in exact integer INR paise.
- Reuses Fast Track 1A `publishing_requests` and `AgreementTermsV1` contracts and writes atomic audit records to both `crm_audit_logs` and `publishing_request_audit_logs`.
- **Enforced Safety Invariants:**
  - `authorWorkspaceActivated: false` (never activates author portal/workspace access).
  - `paymentConfirmed: false` and `publishingRequest.paymentReady: false` (never confirms payments).
  - `projectCreated: false` (never creates unauthorized publishing projects).

### 1.4 Canonical Author Identity Preparation (`server/foundation/identityVerification.mjs`)
- Prepares `author_identity_mappings/{authorId}` mapping `authorId`, `customerAccountId`, `publishingRequestId`, and (only when independently verified) `firebaseUid` and `entitlementDocPath`.
- **Zero-Trust UID Verification:** Manually entered Firebase UIDs are rejected unless independently verified server-side via `verifyIndependentFirebaseUidOwnership` (`503 IDENTITY_VERIFIER_UNAVAILABLE` when unconfigured; `403 UNVERIFIED_IDENTITY` when disabled, email unverified, or email mismatched).
- **Independent Customer vs. Author Capabilities:** Keeps `bookstoreCustomerEligible` and `customerCapabilityIndependent: true` independent from author access; prepared `author_accounts/{uid}` records remain strictly `status: 'pending_invite'`, `authorWorkspaceEligible: false`, and never include the `'author'` role.

### 1.5 Runtime, Client Adapters, UI & Candidate Rules
- Mounted `/api/v1/crm/*`, `/api/v1/author-registrations*`, and `/api/v1/author-identities/*` on `server/publishing-requests/runtime.mjs` alongside Fast Track 1A routes.
- Added fail-closed `ConnectedCrmAdapter` and `ConnectedAuthorRegistrationAdapter` (`src/backend/repositories.ts`) and `useCrmBackend` hook (`src/features/authors/useCrmBackend.ts`).
- Connected `AuthorsWorkspace.tsx`, `ConnectedLeadDetailPane.tsx`, `AuthorDialogs.tsx` (`NewEnquiryDialog`), `OfflineAuthorRegistrationDialog.tsx`, and `App.tsx` while preserving existing layouts, navigation, colors, typography, and Preview mode.
- Added explicit client-deny blocks in `docs/candidate-firestore.rules` and composite indexes in `docs/candidate-firestore.indexes.json` (live `firestore.rules` and hosted Firebase were NOT modified).
- Hardened `createTransactionalFirestoreAdapter.runTransaction` (`server/foundation/transactions.mjs`) with serialized transaction queuing for accurate ACID concurrency verification in unit tests.

---

## 2. Actual Verification & Test Results

| Check | Command | Actual Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | **PASS** (0 errors) |
| Lint + live rules ESLint | `npm run lint` | **PASS** (0 errors) |
| Candidate rules ESLint | `npx eslint docs/candidate-firestore.rules` | **PASS** (0 errors) |
| Unit & integration tests | `npm test` | **PASS — 174 / 174 tests passed, 0 failed** (167 existing + 7 new Fast Track 1B suites in `tests/fastTrack1b.test.ts`) |
| Live Firestore rules regression | `node --experimental-strip-types --test firestore.rules.test.ts` | **PASS — 7 / 7 tests passed** |
| Admin production build | `npm run build` | **PASS** |
| Author portal build | `npm run build:author` | **PASS** |
| Preview build | `npm run build:preview` | **PASS** |
| Playwright browser suite | `npx playwright test --list` | **36 tests in 16 files** verified intact; headless Chromium execution could not run in this sandbox container (Chromium binary not installed) |
| Firebase Emulator suite | `which java` / emulator check | **Not runnable in sandbox container** (`java` JVM not installed in container; must be run in CI/GitHub Actions `publishing-emulators` job) |
| Git status / push | `test -d .git` | **No `.git` repository present in this sandbox container**; changes are ready in the workspace for commit/push on the host checkout |

---

## 3. Security Boundaries Preserved

- Live hosted Firebase project (`spartan-monument-v7cdj`), live `firestore.rules`, IAM policies, custom claims, and Netlify deployments were **NOT** modified.
- Connected-mode CRM and Offline Registration client adapters fail closed (`503 BACKEND_UNAVAILABLE`, `401 UNAUTHENTICATED`) without falling back to synthetic preview data.
- Non-staff actors (`customer`, `author`, `editorial`, anonymous, expired, revoked, suspended) are denied (`401`/`403`) on all CRM, conversion, registration, and identity endpoints.
- Audit records redact sensitive keys (`token`, `secret`, `upi`, `bank`, `account_number`, etc.) automatically via `appendAuditEventInTransaction`.

---

## 4. Remaining Dependencies (Outside Fast Track 1B)

1. **Canonical Plan Catalog Connection (Main 30):** Inject the live authoritative plan catalog into the deployed backend runtime so connected offline registration resolves live plans rather than failing closed (`503 PLAN_CATALOG_UNAVAILABLE`).
2. **Firebase Auth Runtime & Emulator Verification:** Run `scripts/verify-publishing-emulators.mjs` (and CI `publishing-emulators` + Playwright browser jobs) in GitHub Actions where Java and Playwright Chromium are available.
3. **Fast Track 1C (Not Started):** Central account invitation delivery, author workspace entitlement activation (`author_accounts/{uid}` -> `active` + `author` role), and revocation workflows.
4. **Payments & Invoicing (Subsequent Fast Track):** Zoho Payments verification and Zoho Books invoicing remain unconfigured and fail closed.
5. **Candidate Rules & Indexes Deployment:** Review `docs/candidate-firestore.rules` and `docs/candidate-firestore.indexes.json` against Main 30 before any approved hosted deployment.
