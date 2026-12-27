# ASTRALINK ADMIN 30 — FAST TRACK 1C HANDOVER REPORT
## Central Identity, Author Access & Activation

**Repository:** `isrmayank/ASTRALINK-ADMIN-30`  
**Baseline:** `5b1cfbe3124092104087825422f7090398d963bd` (Fast Track 1B)  
**Scope:** Central Identity Integration, Canonical Author Profile Consistency, Author Workspace Activation Lifecycle, Flexible Payment Prerequisites, UID-Based Author Portal Compatibility, Candidate Security Rules & Emulator Verification.

---

## 1. Completed Scope Summary

### 1.1 Central Identity & Account Linking (`server/foundation/identityVerification.mjs`, `server/author-identity/repository.mjs`)
- **Verified Firebase UID Ownership Only:** Staff-entered UIDs and email matches alone cannot establish UID ownership. Direct UID linking without authenticated account-holder proof is explicitly rejected (`403 HOLDER_PROOF_REQUIRED`).
- **Single-Use, Time-Bounded Author Invitations (`author_invitations`):**
  - Staff with `authors:activate` capability issue invitations returning a one-time opaque token (`inviteCode`) and `invitationId`.
  - Only the `SHA-256` hash (`tokenHashSha256`) is persisted in Firestore; raw tokens are never stored in Firestore, idempotency caches, or audit logs.
  - Token verification uses constant-time comparison (`crypto.timingSafeEqual`).
  - Acceptance requires an authenticated Firebase user (`assertAuthenticatedHolder`), rejects email mismatches (`403 INVITATION_EMAIL_MISMATCH`), rejects expired (`410 INVITATION_EXPIRED`), revoked (`410 INVITATION_REVOKED`), and replayed (`409 INVITATION_ALREADY_ACCEPTED`) invitations, and enforces atomic single-use redemption inside a Firestore transaction.
- **1-to-1 Duplicate Identity Prevention (`author_uid_links/{uid}`):**
  - Enforces a strict one-to-one mapping between a verified Firebase UID and a canonical `authorId`.
  - Attempting to bind a UID already linked to another author fails closed (`409 UID_ALREADY_LINKED`).
- **Trusted Customer Account Verification:**
  - Linking a bookstore customer account requires an injected trusted `customerVerifier` adapter (`verifyTrustedCustomerAccount`).
  - Default runtime adapter is `createFailClosedCustomerVerifier()`, returning `503 CUSTOMER_VERIFIER_UNAVAILABLE` until a real Medusa / bookstore customer verification service is wired.
  - Customer capability (`bookstoreCustomerEligible`) and author capability (`authorWorkspaceEligible`) are maintained independently.
- **Redacted Identity Audit Trail (`author_identity_audit_logs`):**
  - Append-only audit entries record invitation issuance/revocation/acceptance, customer verification/linking, workspace activation/suspension/revocation/reactivation, and reconciliation events without leaking invitation secrets or raw credentials.

### 1.2 Canonical Author Profile Consistency
Reconciles author identity across legacy and Fast Track collections without destructive migrations or modifying legacy records:

| Collection | Ownership | Purpose & Compatibility Contract |
| --- | --- | --- |
| `crm_authors/{authorId}` | **Canonical (Server-Authoritative)** | Primary CRM/onboarding author profile created and maintained by Fast Track 1B/1C backend services. |
| `authors/{authorId}` | **Legacy / PPMS Read-Preserved** | Existing PPMS author directory document. Preserved non-destructively (never deleted or overwritten); cross-checked during identity reconciliation. Conflicting emails between `crm_authors` and `authors` fail closed with `409 AUTHOR_PROFILE_CONFLICT`. |
| `approved_authors/{authorId}` | **Server-Maintained Projection** | Read-only compatibility projection mirroring `status`, `authorWorkspaceEligible`, `firebaseUid`, and `authorizedProjectIds` for downstream migration consumers (`Astralink-Author` / `Main 30`). Client read/write denied in candidate rules. |
| `author_identity_mappings/{authorId}` | **Canonical Identity Map** | Stores canonical `authorId`, optional `legacyAuthorId`, verified `firebaseUid`, `identityProofMethod`, `customerAccountId`, `bookstoreCustomerEligible`, `entitlementDocPath`, and `revision`. |
| `author_uid_links/{firebaseUid}` | **Reverse 1-to-1 Index** | Transactional uniqueness guard mapping `firebaseUid -> canonical authorId`. |
| `author_invitations/{invitationId}` | **Private Server-Only** | Invitation lifecycle state (`pending`, `accepted`, `revoked`, `expired`), `tokenHashSha256`, `expiresAt`, and `expectedEmailNormalized`. |
| `author_accounts/{firebaseUid}` | **Authoritative Runtime Entitlement** | Keyed by verified Firebase UID. Holds `roles`, `status` (`inactive`, `active`, `suspended`, `revoked`), `activationState`, `authorWorkspaceEligible`, `bookstoreCustomerEligible`, `paymentPrerequisiteMode`, `paymentStatus`, `authorizedProjectIds`, `milestoneRestrictionsIndependent: true`, and `revision`. |
| `author_identity_audit_logs/{eventId}` | **Append-Only Private Audit** | Structured audit history for identity linking and access lifecycle transitions. |

### 1.3 Author Workspace Activation & Flexible Payment Prerequisites
- **Full Lifecycle API (`server/author-identity/apiHandler.mjs`):**
  - `GET /api/v1/author-accounts/:authorId` — Consolidated identity overview, profile consistency diagnostics, active invitations, and recent audit events.
  - `POST /api/v1/author-accounts/:authorId/invitations` — Issue single-use invitation.
  - `POST /api/v1/author-invitations/:invitationId/revoke` — Revoke pending invitation.
  - `POST /api/v1/author-invitations/accept` — Account-holder authenticated invitation acceptance.
  - `POST /api/v1/author-accounts/:authorId/link-customer` — Link verified bookstore customer account.
  - `POST /api/v1/author-accounts/:authorId/activate` — Activate author workspace (`expectedRevision` + `Idempotency-Key`).
  - `POST /api/v1/author-accounts/:authorId/suspend` — Suspend author workspace (preserves `bookstoreCustomerEligible`).
  - `POST /api/v1/author-accounts/:authorId/revoke` — Revoke author workspace (preserves `bookstoreCustomerEligible`).
  - `POST /api/v1/author-accounts/:authorId/reactivate` — Reactivate previously suspended/revoked workspace (re-checks prerequisites).
  - `GET /api/v1/author-accounts/:authorId/audit` — Redacted identity audit log.
  - `POST /api/v1/author-accounts/:authorId/link-uid` — Explicitly fail-closed (`403 HOLDER_PROOF_REQUIRED`) to prevent unverified staff-only UID assignment.
- **Online vs. Offline Payment Prerequisites:**
  - **Online Publishing Customers (`paymentPrerequisiteMode: 'online_verified'`):** Activation requires a verified Firebase UID, canonical executed agreement, authorized project reference, AND trusted gateway-verified payment via `paymentVerifier`. Default runtime adapter fails closed (`503 PAYMENT_VERIFIER_UNAVAILABLE`). Manual payment records are explicitly rejected (`403 MANUAL_PAYMENT_NOT_VERIFIED`).
  - **Offline / Flexible Installment Authors (`paymentPrerequisiteMode: 'offline_flexible'`):** Activation succeeds with an authorized offline agreement/project and flexible installment arrangement without requiring full upfront payment. Sets `milestoneRestrictionsIndependent: true` so milestone publishing gates remain independent of workspace access.
- **Active Author Preservation:**
  - `prepareInactiveAuthorAccountRecord` and `buildCanonicalIdentityMapping` preserve already-active author accounts (`status: 'active'`, `authorWorkspaceEligible: true`, `'author'` role) when additional offline projects or registrations are added for the same author.

### 1.4 Author Portal UID Compatibility & UI Integration
- **UID-Scoped Author Portal API:**
  - `GET /api/v1/author-portal/workspace`
  - `GET /api/v1/author-portal/projects/:projectId`
  - Resolves identity strictly from verified Firebase Auth UID -> active `author_accounts/{uid}` -> canonical `authorId`.
  - Denies inactive, suspended, or revoked accounts (`403`) and denies cross-author project requests (`403`).
  - Strips internal staff fields (`internalNotes`, `adminReviewNotes`, `coordinatorUid`, internal consultation messages) from all portal responses.
- **Frontend Wiring (`src/features/commercial/`, `src/features/authors/`, `src/firebase/authorPortalStore.ts`):**
  - `useAuthorIdentityBackend.ts` connects `AuthorAccountActivationPanel.tsx` to Fast Track 1C endpoints when `VITE_PUBLISHING_API_URL` is configured, while keeping preview/offline simulation mode intact.
  - `loadAuthorPortalWorkspaceByUid` in `authorPortalStore.ts` prefers `/api/v1/author-portal/workspace` when the backend URL is configured, falling back to existing Firestore portal loading in Firebase-only deployments.

### 1.5 Candidate Security Rules, Indexes & Emulator Verification
- **Live `/firestore.rules` Untouched:** No live rules or hosted Firebase project configurations (`spartan-monument-v7cdj`) were altered.
- **Updated `/docs/candidate-firestore.rules`:** Added default-deny client access (`allow read, write: if false;`) for `author_invitations`, `author_uid_links`, `author_identity_audit_logs`, and `approved_authors`.
- **Updated `/docs/candidate-firestore.indexes.json`:** Added composite indexes for `author_invitations` (`authorId ASC, createdAt DESC` and `status ASC, expiresAt ASC`) and `author_identity_audit_logs` (`entityId ASC, occurredAt DESC`).
- **Updated `/scripts/verify-publishing-emulators.mjs`:** Added Firebase Auth + Firestore Emulator subtest (`Fast Track 1C central identity, invitation acceptance, activation and UID portal isolation`) covering direct UID rejection, hashed invitation acceptance, wrong-user & replay rejection, offline activation, UID portal isolation & internal-note stripping, suspension blocking portal access, and candidate rule denials.

---

## 2. Cross-Repository Migration Contract (`Astralink-Author` & `Main 30`)

> **Important:** Per Fast Track 1C scope, `Astralink-Author` and `Main 30` repositories were **NOT modified** in this batch. The contracts below define the exact handoff surface for their upcoming migration PRs.

### 2.1 `Astralink-Author` Portal Cutover
1. **Invitation Acceptance Screen:**
   - Authenticate the author via existing Firebase Authentication (`signInWithEmailAndPassword`, Google, or magic-link flow) to obtain a Firebase ID token.
   - Submit `POST /api/v1/author-invitations/accept` with `Authorization: Bearer <firebaseIdToken>`, `Idempotency-Key: <uuid>`, and JSON body `{ "invitationId": "...", "inviteCode": "..." }`.
   - On `200 OK`, the backend binds `author_uid_links/{uid}`, updates `author_identity_mappings/{authorId}`, and provisions `author_accounts/{uid}` (remaining `inactive` until Admin 30 activates the workspace).
2. **UID-Based Workspace Loading (Deprecating Raw Email Matching):**
   - Replace client-side `portalEmail` / `authorEmail` Firestore queries with `GET /api/v1/author-portal/workspace` and `GET /api/v1/author-portal/projects/:projectId` authenticated with `Authorization: Bearer <firebaseIdToken>`.
   - Expected `200 OK` workspace response includes `{ authorAccount, profile, projects, requests, agreements }` with all internal staff notes removed.
   - Expected `403` error codes for portal UX states:
     - `AUTHOR_ACCOUNT_NOT_FOUND` -> Prompt user to accept an author invitation.
     - `AUTHOR_WORKSPACE_INACTIVE` -> Show "Pending Activation" screen.
     - `AUTHOR_WORKSPACE_SUSPENDED` / `AUTHOR_WORKSPACE_REVOKED` -> Show suspended/revoked access notice while keeping bookstore customer login intact.
3. **Compatibility Read Projection:**
   - Do **not** read `approved_authors/{authorId}` directly from browser clients (denied by candidate Firestore rules). Server-to-server migration scripts may read `approved_authors/{authorId}` via Firebase Admin SDK using canonical `authorId`.

### 2.2 `Main 30` Website & Bookstore Cutover
1. **Unified Customer + Author Firebase UID:**
   - Keep a single Firebase Authentication account per person across bookstore shopping and publishing.
   - Author workspace status (`author_accounts/{uid}.status`) never revokes bookstore customer access (`bookstoreCustomerEligible`).
2. **Customer Account Verification Adapter Contract:**
   - Main 30 / Medusa backend must expose a trusted server-to-server verification endpoint consumed by Admin 30's `CustomerAccountVerifierAdapter` (`verifyCustomerAccount({ customerAccountId, email, firebaseUid }) -> { verified, customerAccountId, emailNormalized, firebaseUid }`).
3. **Online Payment Verification Adapter Contract:**
   - Main 30 / payment service must expose a trusted server-to-server gateway verification endpoint consumed by Admin 30's `PaymentPrerequisiteVerifierAdapter` (`verifyOnlinePayment({ authorId, agreementId, publishingRequestId, paymentReference }) -> { verified, gatewayProvider, verifiedAt, amountPaise }`).
   - Manual/offline payment references must never return `verified: true` for `online_verified` activations.

---

## 3. Verification Results

All automated checks executable inside the workspace ran cleanly with exit code `0`:

| Check | Command | Result |
| --- | --- | --- |
| TypeScript Typecheck | `npm run typecheck` | **PASS** (0 errors) |
| Lint + Live Rules ESLint | `npm run lint` | **PASS** (0 errors) |
| Candidate Rules ESLint | `npx eslint docs/candidate-firestore.rules` | **PASS** (0 errors) |
| Emulator Script Syntax | `node --check scripts/verify-publishing-emulators.mjs` | **PASS** (0 errors) |
| Unit & Integration Tests | `npm test` | **PASS** (**182 / 182** tests across 16 suites, including 8/8 new `tests/fastTrack1c.test.ts` subtests) |
| Live Firestore Rules Tests | `node --experimental-strip-types --test firestore.rules.test.ts` | **PASS** (**7 / 7** tests) |
| Production Admin Build | `npm run build` | **PASS** (Vite build exit 0) |
| Author Portal Build | `npm run build:author` | **PASS** (Vite build exit 0) |
| Preview Bundle Build | `npm run build:preview` | **PASS** (Vite build exit 0) |
| Playwright Test Inventory | `npx playwright test --list` | **PASS** (**36 tests in 16 files** intact) |

### Environment Limitations (Honestly Disclosed)
- **Firebase Emulator Execution (`NO_JAVA`):** Java JVM is not installed in this container, so `scripts/verify-publishing-emulators.mjs` was syntax-checked (`node --check`) and verified via transactional unit/integration tests, but must be executed in GitHub Actions (`publishing-emulators` workflow job) before merging.
- **Playwright Browser Execution (`NO_CHROMIUM`):** Chromium browser binaries are not installed in this container; test inventory (`36 tests in 16 files`) was verified intact, and full E2E browser execution should run in CI.
- **Git Repository Access (`NO_GIT`):** `.git` metadata is not mounted in this workspace container; changes are ready in the workspace for review, commit, and branch push from a git-enabled environment.

---

## 4. Remaining Dependencies Before Production Activation

1. **CI Verification:** Run GitHub Actions `validate.yml` (including `publishing-emulators` with Java + Firebase CLI and Playwright Chromium E2E suite).
2. **Trusted Customer Verifier Integration:** Wire a real server-side Medusa / Main 30 customer verification implementation into `createPublishingHttpServer({ customerVerifier })` to replace the fail-closed default.
3. **Trusted Payment Gateway Verifier Integration:** Wire a real server-side Razorpay / gateway payment verification implementation into `createPublishingHttpServer({ paymentVerifier })` for online publishing activations.
4. **Transactional Invitation Delivery:** Integrate email/WhatsApp delivery to send the one-time `invitationId` + `inviteCode` link generated by `POST /api/v1/author-accounts/:authorId/invitations` (do not persist raw tokens).
5. **Candidate Rules & Indexes Review:** Review and promote `docs/candidate-firestore.rules` and `docs/candidate-firestore.indexes.json` to hosted Firebase only after explicit security approval and CI emulator pass.
6. **Downstream Repo Cutover:** Apply the migration contract in Section 2 to `Astralink-Author` and `Main 30` in separate repository PRs.
