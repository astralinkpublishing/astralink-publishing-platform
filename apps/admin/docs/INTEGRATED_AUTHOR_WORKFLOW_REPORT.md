# ASTRALINK ADMIN 30 — INTEGRATED AUTHOR WORKFLOW REDESIGN REPORT

## Scope Summary
This redesign unifies the **Admin Panel — Authors** module, the **Author Portal — My Profile** experience, and the **Canonical Author Profile Backend Automation** around one principle:

> **One Author. One Identity. One Profile. Two Connected Interfaces.**

---

## 1. Admin Panel — Authors Simplification

### Navigation (Reduced to Exactly 2 Submenus)
- **All Authors** (`#/authors`): Minimal full-width directory showing only:
  - Photograph (avatar thumbnail with initials fallback)
  - Author name (with pen name when provided)
  - Author ID
  - Essential contact information (email & mobile)
  - Profile completion status (`Complete`, `Incomplete (X/4)`, `Awaiting agreement`)
  - Includes simple search and completion status filter, plus preserved offline author registration.
- **Enquiries** (`#/authors/enquiries`): Preserves existing CRM enquiry tracking, consultations, follow-ups, and lead-to-author conversion.
- **Removed standalone submenus:** `Onboarding`, `Profile requests`, `Account & access`, and `Communication` (legacy sub-URLs gracefully redirect to `All Authors`).

### Dedicated Full-Width Individual Author Profile (`AuthorSingleProfile.tsx`)
- Clicking any author opens a dedicated full-width single-page profile — the directory is never rendered alongside the selected profile.
- **Zero nested tabs or profile submenus.**
- **Strict module boundaries:** All Projects, Agreements, Publishing Progress, Manuscripts, Proofs, Royalties, Payments, Invoices, Author Copies, Support, and Services tabs/views/links have been removed from the Author profile.
- **Sections on the single page:**
  1. **Identity Header:** Photograph, Full name, Pen name, Author ID, Profile completion status, sync indicator, and compact author switcher.
  2. **Personal Information:** Auto-reflected read-only mirror of Author Portal personal data (Full name, Pen name, Email, Mobile, WhatsApp, Address & location).
  3. **Author Biography:** Inline **Edit Bio** editor (the only routine manual admin edit), bidirectionally synced with Author Portal.
  4. **Bank & Payout Details (Collapsible, Collapsed by Default):** Account holder name, Bank name, masked Account number (`•••• •••• XXXX`) with explicit Show/Hide toggle, IFSC code, UPI ID, and Bank Verification status + Verify / Require Re-verification action.
  5. **Account Recovery & Security (Quiet Collapsible Disclosure):** Restricted administrative fallback for exceptional portal email recovery and account lifecycle tools without any standalone onboarding/access menus.

---

## 2. Author Portal — Unified `My Profile` Page (`AuthorProfilePage.tsx`)
- Single unified profile page accessible directly from Author Portal navigation (`My Profile`) and the account menu — zero separate onboarding or profile sub-menus.
- **Before Agreement Execution:** Form remains locked; displays clear read-only identity summary and a direct button to review and sign the publishing agreement.
- **After Agreement Execution:** Automatically unlocks with existing author and executed agreement data pre-filled across four clear sections on one page:
  1. **Profile photograph:** Validated JPG/PNG/WebP upload (up to 5 MB) with live preview before saving and remove option.
  2. **Personal information:** Full name, Pen name (optional), Email, Mobile number, WhatsApp number, Address & location.
  3. **Bank & payout details:** Account holder name, Bank name, Account number, IFSC code, UPI ID (optional), with clear warning whenever edits invalidate previous bank verification.
  4. **Author biography:** Biography editor synced bidirectionally with Admin.
- Once complete, the same `My Profile` page serves seamlessly for ongoing author updates.
- **Incomplete-profile reminders:** Automatically surfaced in the Author Portal Home banner and Notification Bell when an agreement is executed while profile sections remain incomplete, and cleared automatically upon completion.

---

## 3. Backend Automation & Security Safeguards
- **Agreement Execution Trigger (`profileAutomation.mjs` & `publishing-requests/repository.mjs`):**
  - Inside `verifyAgreementExecution`, verified execution transactionally unlocks `profileUnlocked = true`, pre-fills missing fields without overwriting completed author data, prevents duplicate author records across multiple agreements (`executedAgreementIds`), writes an immutable audit entry, and creates a deduplicated incomplete-profile reminder notification in `publishing_notifications`.
  - `POST /api/v1/authors/:authorId/activate-profile-from-agreement` verifies agreement status directly in Firestore (`status === 'signed_and_executed'` or `agreementExecuted === true`) and fails closed (`409 AGREEMENT_NOT_EXECUTED` / `403 AUTHOR_MISMATCH`).
- **Canonical Profile API Endpoints (`server/author-identity/apiHandler.mjs` & `repository.mjs`):**
  - `GET /api/v1/author-portal/profile` & `PATCH /api/v1/author-portal/profile`: Strictly UID-scoped (`author_accounts/{uid}`), enforces agreement execution gate (`403 PROFILE_LOCKED` before execution), validates photo/IFSC/contact inputs, invalidates `bankVerificationStatus` to `reverification_required` on bank detail edits, and strictly excludes financial fields from `approved_authors`.
  - `GET /api/v1/authors`: Staff-only canonical directory strictly omitting `bankDetails`, `payoutInfo`, `accountNumber`, `ifscCode`, and `upiId`.
  - `GET /api/v1/authors/:authorId/profile`, `PATCH /api/v1/authors/:authorId/bio`, and `POST /api/v1/authors/:authorId/bank-verification`: Staff-only full profile, bidirectional bio sync, and bank verification controls.
- **Royalty Settlement Protection (`RoyaltiesWorkspace.tsx`):**
  - When an author's bank details are pending verification or require re-verification after edits, royalty settlement is flagged and blocked in the UI with a direct link to verify the author's payout details first.

---

## 4. Modified & Created Files
- **Created:**
  - `src/features/authors/authorProfileModel.ts`
  - `src/features/authors/AuthorSingleProfile.tsx`
  - `src/features/portal/AuthorProfilePage.tsx`
  - `server/author-identity/profileAutomation.mjs`
  - `tests/integratedAuthorWorkflow.test.ts`
  - `docs/INTEGRATED_AUTHOR_WORKFLOW_REPORT.md`
- **Modified:**
  - `src/features/authors/crmModel.ts`
  - `src/features/authors/AuthorsWorkspace.tsx`
  - `src/features/portal/AuthorPortal.tsx`
  - `src/features/projects/bookProductionModel.ts`
  - `src/features/royalties/RoyaltiesWorkspace.tsx`
  - `src/features/workspace/ModuleSubmenuViews.tsx`
  - `src/app/navigationCatalog.ts`
  - `src/app/AdminShell.tsx`
  - `src/app/App.tsx`
  - `src/backend/repositories.ts`
  - `src/firebase/authorPortalStore.ts`
  - `server/author-identity/repository.mjs`
  - `server/author-identity/apiHandler.mjs`
  - `server/publishing-requests/repository.mjs`
  - `server/publishing-requests/runtime.mjs`
  - `browser-tests/ppms-migration.spec.mjs`

---

## 5. Remaining Integration & Deployment Notes
- Live Firebase resources, production Firestore security rules, and Cloud Storage buckets were **not** modified or deployed (per workspace safety constraints).
- In connected production environments, deploy the updated Node backend (`server/publishing-requests/runtime.mjs`) and wire `VITE_PUBLISHING_API_URL` so `PATCH /api/v1/author-portal/profile`, `GET /api/v1/authors`, `PATCH /api/v1/authors/:authorId/bio`, and `POST /api/v1/authors/:authorId/bank-verification` run live against Firestore.
- Profile photograph persistence currently stores validated JPG/PNG/WebP references/data URIs through the canonical profile payload; for high-resolution portraits at scale in production, pairing with signed Firebase Storage uploads (under `private/authors/{authorId}/profile/`) is recommended as a follow-up infrastructure step.
