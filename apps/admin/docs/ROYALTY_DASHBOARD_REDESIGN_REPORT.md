# Astralink Admin 30 — Royalty Dashboard Redesign & Integration Report

## 1. Summary

The Royalties module across Admin 30 and the integrated Author Portal has been redesigned around the operational principle:

> **Automatic Book Registration. Manual Sales Entry. Automatic Calculation. Verified Settlement.**

### Navigation & Surface Architecture

- **Admin Panel — Royalties (reduced from 7 submenus to 3):**
  1. **Overview (`#/royalties`)**: Total copies sold, Total royalty earned, Paid royalty, Pending royalty, interactive Monthly Earnings Graph (`#0A2A66` Paid / `#CE6C2F` Pending), and Channel-wise sales summary.
  2. **Books & Statements (`#/royalties/books-statements`)**: Automatically registered live books with prominent `New Statement` action (zero manual book creation), full-width manual royalty statement entry/edit workflow, multi-dimensional search & filters (Author, Book, Month, Year, Channel, Format, Status), full-width Statement Detail view (no split-screen), auditable edits for unpaid records, and PDF Royalty Voucher downloads.
  3. **Payouts (`#/royalties/payouts`)**: Author-wise pending royalty balances referencing canonical bank/UPI details directly from `crm.authors` (zero duplicate bank storage), bank verification gate, manual single or consolidated multi-statement payout recording with UTR and Payment Date, consolidated & individual PDF Payment Vouchers, and append-only settlement/reversal history.
- **Contextual Author Portal Preview:** Reuses the production `AuthorMyRoyaltiesView` component in read-only mode with Desktop/Mobile viewport toggling and zero author session impersonation.
- **Author Portal — `My Royalties`:** Unified single-page view displaying 4 summary metrics, Monthly earnings graph, Book-wise & Channel-wise summaries, simple filters (Book, Year, Month, Status), Statement history with Payment status/date/UTR, PDF Royalty Voucher download, and formula-safe CSV export, while preserving `Your author copies & delivery`.

## 2. Legacy Repository Inspection Limitation

Attempted to inspect the legacy reference repository `isrmayank/Astralink` (branch `backup/pre-astralink-2.0`, `AdminPanelPage.tsx` and `AuthorPortalPage.tsx`), which returned HTTP `404` from the sandbox environment (private/inaccessible repository). Per the brief, this limitation is documented transparently and the implementation builds selectively on Admin 30's existing integer-paise royalty foundation (`src/features/royalties/royaltyModel.ts`), extending it with automatic live-book registration, format-aware manual entry, consolidated payouts, branded PDF vouchers, and unified Author Portal rendering.

## 3. Core Safeguards & Data Integrity

- **Automatic Live-Book Registration:** `reconcileLiveBooksForRoyalties` and `syncRegisteredBooksInState` automatically register published/live books from `projects` and `ops.catalogue` without creating fictional sales, duplicates, or losing history when a book is later archived or unpublished.
- **Integer-Paise Accounting:** All royalty math uses exact integer paise (`paperbackQty * paperbackRate + ebookQty * ebookRate`). Contractual royalty percentages from executed agreements are displayed as read-only reference context and are never re-applied to net per-copy rates.
- **Format & Channel Validation:** Channel pickers enforce format compatibility (e.g., Kindle and Google Play Books accept eBook only; Amazon India and Flipkart accept Paperback only).
- **Author Visibility & Isolation:** Statements marked `publishedToAuthor: false` remain hidden from `authorRoyaltyView` and `scopeAuthorPortalData` until explicitly published. Authors can only ever view statements scoped to their own `author.id` and `book.id`.
- **Immutable Settled Records & Audit Trail:** Settled (`Paid`) statements cannot be silently edited or overwritten; corrections require explicit reversal events in the append-only ledger. Unpaid edits require a review confirmation and record actor, timestamp, and reason in `auditTrail`.
- **Canonical Bank Details & UTR Uniqueness:** Payouts read canonical bank/UPI details directly from `crm.authors`, block settlement unless bank details are verified, and reject duplicate UTR references across active settlement events.
- **PDF Vouchers (Non-GST):** Branded PDF vouchers (`src/features/royalties/royaltyVoucherPdf.ts`) clearly distinguish `ROYALTY PAYMENT VOUCHER` (Paid + Payment Date + UTR) from `ROYALTY STATEMENT (UNPAID)` and include an explicit disclaimer that the voucher is an internal royalty settlement record and not a GST tax invoice or Zoho Books document.

## 4. Boundaries Preserved

- No redesign of Projects, Authors, Agreements, Books, Commercial, or Support modules.
- No marketplace sales API sync, automated CSV/channel ingestion, or automated bank payout integrations.
- No live Firebase resource changes or production deployments.
