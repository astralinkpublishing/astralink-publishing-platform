# Phase 05 — Author Portal: Mobile-First Experience

## Overview

Phase 05 redesigns the authenticated **Author Portal** around the author's perspective — calm, mobile-first, written in clear human language, and strictly isolated to the signed-in author's own records. All existing identity checks, Firebase ownership boundaries, 14-clause agreement workflows, digital e-sign, PDF exports, proof responses, and support threads remain intact.

## Changed Files

- `src/features/portal/authorPortalModel.ts` (new):
  - `scopeAuthorPortalData(...)`: strictly scopes books, agreements, proofs, files, fulfillment, royalties (`authorRoyaltyView`), and support (`authorSupportView`, excluding internal staff notes) to `author.id`. Rejects cross-author book selection.
  - Translates internal publishing milestones into calm human copy (**Your book**, **Publishing journey**, **Manuscript received**, **Cover ready for review**, **Printing and publication**) while hiding internal IDs, staff-only notes, review codes, and private operational tasks.
  - Derives one clear next action per selected book (`review_agreement`, `sign_agreement`, `review_proof`, `revisions_in_progress`, `upload_manuscript`, `confirm_delivery`, `view_earnings`, `all_caught_up`).
  - `buildAuthorEarningsCsv(...)`: exports an author-safe CSV statement containing only authorized, author-visible fields with formula-injection neutralization.
- `src/features/portal/AuthorAgreementCard.tsx` (new):
  - Extracted the complete author agreement review, anti-tamper edit unlock, Govt ID verification, `SignaturePadCanvas` digital e-sign, 48-hour expiry acknowledgement, and bordered A4 PDF download workflow with cleaner author-facing labels.
- `src/features/portal/AuthorPortal.tsx` (updated):
  - **Mobile-first navigation**: 4-item fixed bottom navigation bar (**Home**, **My Books**, **Earnings**, **Support**) with comfortable ≥ 44px touch targets and safe-area padding on mobile/tablet (`< 1024px`), plus compact top navigation on desktop (`≥ 1024px`).
  - **Quiet Home screen**: book cover card, book title, current milestone, overall progress bar, one clear next action, multi-book selector when applicable, collapsible **Publishing journey** details (`Disclosure`), and contextual shortcuts to Agreement & documents, Earnings, and Support.
  - **Accessible confirmation dialogs**: proof approval and revision requests open an accessible confirmation `Dialog` that honestly distinguishes live submission from preview/demo sessions.
  - **Honest unavailable states**: direct manuscript upload clearly displays an unavailable state (disabled control + coordinator contact) rather than appearing functional.
  - **Earnings & Copies**: shows **Paid to date**, **Pending payout**, filterable statement history, authorized CSV export, complimentary copy dispatch tracking, and contextual invoice guidance.
  - **Profile, Notifications & Account Sheet**: accessible from the header account button for profile privacy status, pending notifications, live refresh, Admin exit (in admin preview), and Sign out.
- `tests/authorPortalModel.test.ts` (new):
  - Verifies Author A cannot see Author B books, royalties, agreements, or internal staff notes; multi-book per-book scope isolation; human-language milestones without raw internal IDs; no-book empty state; and author-safe CSV export.

## Acceptance Check Verification

1. **Author A/B isolation & multi-book earnings**: Verified via `tests/authorPortalModel.test.ts` and preserved `firestore.rules.test.ts` (6/6 passing).
2. **Mobile navigation, proof confirmation, downloads & empty states**: Preserved bordered A4 Agreement PDF download, added author-safe CSV statement export, accessible proof confirmation dialog, loading skeletons, sync error retry, and no-book empty states; verified across both Admin (`vite build`) and standalone Author Portal (`npm run build:author`) builds.

## Preview Instructions

1. Open the standalone Author Portal build or Admin preview route `#/portal/DEMO-A01`.
2. Switch between **The Quiet River** and **Little Discoveries** in the book selector and confirm Home, Publishing journey, Agreement, Proofs, and Files stay strictly scoped per book.
3. Open **Proofs** and tap **Approve proof** or **Request revisions** to test the accessible confirmation dialog.
4. Switch preview to `DEMO-A02` (**Sample author B**) to inspect **Earnings** (paid/pending summary, statement history, CSV download) and **Support** conversations.
5. Resize to narrow mobile (`360px` / `390px`) to verify the bottom navigation bar, touch targets, and single-column stacking.

## Environment & Remaining Scope

- **Branch / Commit**: Workspace runs in AI Studio preview environment without a `.git` repository; no merge, live deployment, or Firestore rule change was performed.
- **Next Phase (awaiting owner approval)**: Phase 06 — Simplify every remaining module (Agreements, Books/Distribution, Royalties, Support, Settings).
