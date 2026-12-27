# ASTRALINK ADMIN 30 — Book Production Experience: Phase 2 Report

## Overview

Phase 2 enhances the six-stage Book Production Workspace (`Manuscript → Book Cover → Book Draft → ISBN → Final Approval → Publishing`) and synchronizes it with the Author Portal while preserving strict module boundaries and calm, non-technical usability.

## Implemented Capabilities

### 1. Permanent Compact Project Status Indicators
Visible across all six stages inside each individual book workspace header (`ProjectsWorkspace.tsx`):
- **ISBN Status:** Displays `Not applied`, `Awaiting allotment`, `ISBN received`, or `Not required` (with multi-edition summary when multiple editions exist). Clicking jumps directly to the ISBN stage.
- **Remaining Balance:** Displays the authoritative outstanding INR balance from live Billing/Commercial records (`₹X,XXX due`, `Fully paid`, or `Balance unavailable`). Never computed from static package prices, never displays `₹0` or `Fully paid` when financial data is unavailable, and clicks through to `#/commercial` without embedding payment forms inside Projects.
- **Pending Author Approvals:** Displays active approval counts/state across Book Cover, Book Draft parts, and Final Approval (`N approvals pending`, `Changes requested`, `All reviewed`, `No pending approvals`) with an expandable list that jumps straight to the relevant stage.

### 2. Book Draft — Part-Wise Approval Experience
- Supports the six exact lifecycle statuses: `Not started`, `Ready to send`, `Awaiting approval`, `Approved`, `Changes requested`, and `Approval needed again`.
- Admin actions include `Upload PDF`, `Open PDF`, `Replace draft`, `Send for approval`, and `Upload & send for approval`, with author feedback and response dates shown directly beneath each part and collapsible version history.
- Author Portal (`AuthorBookProductionPanel.tsx`) provides in-app PDF inspection, `Approve`, and `Not approved` (requiring clear feedback of at least 5 characters).
- Uploading a revised draft automatically invalidates prior approval (`approval_needed_again`) and archives the prior file version.
- **Security enforcement:** In connected mode, admins cannot impersonate author draft approvals (blocked in both UI and server with `403 FORBIDDEN`).

### 3. ISBN — Government Application Tracking & Allotment Letter
- Tracks government ISBN applications per edition across three states: `Not applied` → `Awaiting allotment` (with application date & optional reference number) → `ISBN received` (plus `Not required` where applicable).
- Validates ISBN-13 length, `978`/`979` prefix, and real weighted mod-10 checksum on both client and server.
- Requires uploading the official allotment letter (`PDF`, `JPG`, `JPEG`, `PNG`, or `WebP`) before saving `ISBN received`.
- Automatically shares the verified ISBN and official allotment letter with the Author Portal for preview/download and sends a deduplicated in-app notification: `"Your book's ISBN has been received. You can view it in your publishing workspace."`

### 4. Book Cover — Author Preferences (≤ 200 KB) & Three Cover Design Options
- **Author Side:** Optional reference images strictly limited to **200 KB (200,000 bytes)** (`JPG`, `JPEG`, `PNG`, `WebP`) enforced on both client and server, with immediate thumbnail previews, remove/replace controls, and an optional browser-side compression helper (`imageCompression.ts`) that re-validates strictly against the 200 KB limit. Text preference fields (concept, style, colours, suggestions) are also completely optional.
- **Admin Side:** Three proportional `2:3` cover option slots (`Cover Option 1`, `Cover Option 2`, `Cover Option 3`) supporting 1–3 samples, individual replacement, large preview modal, and sending available options together. Publisher cover samples are not subject to the 200 KB author reference cap.
- **Author Selection & Final Approval:** Authors compare all shared options side by side, inspect them full-size, add optional feedback, and distinguish preferred concept selection (`concept_selected`) from final artwork approval (`approved`) or change requests (`changes_requested`).

### 5. Publishing — Vertical 4-Step Checklist & Dedicated Online Availability
- Clean vertical checklist (`Ready for printing`, `Printing completed`, `Published`, `Available online`) recording completion dates while preserving mandatory final approval, cover, draft, ISBN, agreement, and payment safeguards.
- Dedicated **Online Availability** section for `Flipkart`, `Amazon`, `Google Play Books`, and `Kindle / KDP` (all optional).
- Strict HTTPS public URL validation on both client and server explicitly blocks private KDP/publisher dashboard URLs (`kdp.amazon.com`, `kdpreports.amazon.com`, `/bookshelf`, `/title-setup`, etc.).
- Public store links appear automatically in the Author Portal and trigger deduplicated `new_purchase_link_available` notifications.

### 6. Unified In-App Notifications (Admin ↔ Author)
- Persisted, deduplicated notification store (`publishing_notifications` in connected mode; synchronized local preview store in preview mode) covering all 10 production events (`draft_sent_for_approval`, `draft_approved`, `draft_changes_requested`, `cover_samples_ready`, `cover_selected`, `cover_approved`, `isbn_received`, `final_book_ready_for_review`, `book_published`, `new_purchase_link_available`).
- Clicking any notification marks it read and jumps directly to the matching book and stage/section in both Admin Projects and the Author Portal.

## Backend Persistence & Security Rules Scope

- Added transactional backend service `server/ppms/bookProduction.mjs` and API routes in `server/ppms/apiHandler.mjs`.
- Updated private file validation in `server/submissions/file-validation.mjs` and `server/submissions/private-files.mjs` (`cover_reference_image`, `cover_sample`, `book_draft`, `isbn_allotment`).
- Updated `docs/candidate-firestore.rules` with default-deny coverage for `book_production_states/{projectId}`.
- **Live Firebase untouched:** No live Firebase resources, rules, or indexes were modified or deployed.
- **Email alerts:** Notifications are persisted in-app; outbound email delivery remains unconnected and is clearly noted in the UI without fabricating delivery status.

## Verification

- `npm run typecheck`
- `npm run lint` (including `eslint firestore.rules`)
- `npm test` (including `tests/bookProductionWorkspace.test.ts` and `tests/bookProductionPhase2.test.ts`)
- `npm run build`, `npm run build:author`, `npm run build:preview`
- `npx playwright test --list`
