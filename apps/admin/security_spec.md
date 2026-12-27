# Astralink Admin & Author Portal — Firestore Security Specification

## 1. Data Invariants

1. **Zero-Trust Multi-Role Boundary (Admin vs Verified Author):**
   - Admin-only operational, legal-template, and financial collections (`admins`, `workspace_settings`, `publisher_profiles`, `agreement_settings`, `leads`, `invoices`, `ledger_entries`, `billing_quotes`, `billing_proformas`, `products`, `vendors`, `expenses`, `expense_payments`, `print_runs`, `catalogue_entries`, `royalty_settlements`) are strictly inaccessible to unauthenticated users, unverified accounts (`email_verified != true`), and non-admin users (including bound authors).
   - Author Portal collections (`authors`, `projects`, `agreements`, `included_entitlements`, `shipments`, `royalty_statements`, `support_tickets`) grant verified authors (`email_verified == true`) strictly scoped `get` and `list` access ONLY to documents whose `portalEmail` (on `authors`) or `authorEmail` (on child collections) equals `request.auth.token.email.lower()`. Zero blanket reads and zero cross-author visibility.
2. **No Self-Privilege Escalation:** A non-admin user cannot create, modify, or promote themselves in `/admins/{uid}`. Only verified administrators (the bootstrapped owner `astralinkpublishing@gmail.com` or an existing active record in `/admins/{uid}`) may manage `/admins/{uid}`.
3. **Two-Tier Author Self-Service Mutations (Strict State Machine, Anti-Tamper Unlock & Terminal Locking):**
   - **Agreements (`agreements/{agreementId}`):** Verified authors matching `existing().authorEmail` may ONLY:
     - **Step 2 Confirm (`draft_link_created -> submitted_by_author`)**: Submit verified `authorDetails`, optional `authorSuggestedPoints`, and `events` modifying only `['status', 'authorDetails', 'authorSuggestedPoints', 'editAudit', 'events', 'updatedAt', 'updatedByUid']`.
     - **Step 2 Author Anti-Tamper Unlock Resubmit (`submitted_by_author -> submitted_by_author`)**: Permitted ONLY before publisher approval and ONLY when a valid `editAudit` map is supplied with `unlockedBy == 'Author'` and `reason.size() >= 5`.
     - **Step 4 Digital E-Sign (`approved_by_admin -> signed_and_executed`)**: Permitted ONLY with `invitation == null`, valid `execution` map (`authorConsent == true`, `authorSignerEmail == request.auth.token.email.lower()`, legal signer name, timestamp, verification code, optional bounded Govt ID + author drawn signature `<= 120000` chars + `certificateHash`), while strictly preserving publisher approval fields (`publisherSignerName`, `publisherApprovedAt`, and when present `publisherSignatoryDesignation` and `publisherSignatureDataUrl`) unchanged. Allowed keys: `['status', 'invitation', 'execution', 'events', 'updatedAt', 'updatedByUid']`.
     - Authors can NEVER alter `snapshot` (terms, royalties, rights, scope), `termsSections`, `approvedAddendumPoints`, `adminReviewNotes`, `linkDeactivated`, skip `approved_by_admin`, or mutate terminal states (`signed_and_executed`, `cancelled`).
   - **Project Proofs (`projects/{projectId}`):** Verified authors matching `existing().authorEmail` on an active, unpublished project (`state == 'active' && publishedDemo == false`) may ONLY update `['proofs', 'events', 'updatedAt', 'updatedByUid']`.
   - **Support Tickets (`support_tickets/{ticketId}`):**
     - Verified authors may `create` a ticket ONLY when `incoming().authorEmail == request.auth.token.email.lower()`, `incoming().state == 'open'`, `incoming().source == 'portal_demo'`, and the referenced `/authors/{authorId}` record is bound to their own verified email (`portalEmail == request.auth.token.email.lower()`), preventing `authorId` spoofing.
     - Verified authors may `update` their own non-terminal tickets (`open`, `in_progress`, `awaiting_author` -> `open`, `in_progress`, `awaiting_author`), modifying ONLY `['state', 'ticketUpdatedAt', 'revision', 'messages', 'events', 'updatedAt', 'updatedByUid']`.
4. **Referential Integrity:**
   - A `Project` cannot be created without an existing `Author` (`authors/{authorId}`).
   - An `Agreement`, `Invoice`, `BillingQuote`, `BillingProforma`, `PrintRun`, `IncludedEntitlement`, `Shipment`, `CatalogueEntry`, or `RoyaltyStatement` cannot be created without an existing `Project` (`projects/{projectId}`).
   - A `LedgerEntry` cannot be created without an existing (or atomically created in the same batch via `existsAfter`) `Invoice` (`invoices/{invoiceId}`).
   - An `Expense` cannot be created without an existing `Vendor`, an `ExpensePayment` without an existing `Expense`, a `RoyaltySettlement` without an existing `RoyaltyStatement`, and a `SupportTicket` without an existing `Author`.
5. **Immutable Audit & Append-Only Ledgers:**
   - `ledger_entries`, `expense_payments`, and `royalty_settlements` are strictly append-only (no `update` or `delete`).
   - `createdAt`, `id`, and relational foreign keys (`authorId`, `projectId`, `invoiceId`, `vendorId`, `expenseId`, `statementId`) are immutable after creation.
6. **Temporal, Volumetric & Type Safety:**
   - Every `create` enforces `createdAt == request.time`, `updatedAt == request.time`, and `updatedByUid == request.auth.uid`.
   - Every `update` preserves `createdAt == existing().createdAt` and enforces `updatedAt == request.time` and `updatedByUid == request.auth.uid`.
   - Every single-doc path variable enforces `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, length `<= 128`).
   - Strict `hasAll` + `hasOnly` on every top-level document and nested `bankDetails` / `snapshot` / `terms` / `authorDetails` / `editAudit` / `execution` map prevents shadow field injection, while image/signature strings are bounded (`<= 120000` chars).

## 2. The "Dirty Dozen" & Multi-Role Author Portal Attack Payloads

1. **Unauthenticated Read Attempt (`authors/DEMO-A01`)**: `auth = null` attempting `get` on `/authors/DEMO-A01`. Expected: `PERMISSION_DENIED`.
2. **Email Spoofing Attack (`authors/DEMO-A01`)**: `auth = { uid: 'spoof1', token: { email: 'astralinkpublishing@gmail.com', email_verified: false } }` attempting `get`/`list`. Expected: `PERMISSION_DENIED`.
3. **Self-Admin Privilege Escalation (`admins/attacker1`)**: Verified non-admin user attempting `create` on `/admins/attacker1` with `{ uid: 'attacker1', role: 'admin', active: true, ... }`. Expected: `PERMISSION_DENIED`.
4. **Non-Admin / Cross-Author PII Blanket Read (`authors` / `agreements` / `agreement_settings`)**: Verified author A attempting unscoped `list` on `/authors`, `get` on Author B's `/agreements/DEMO-P02-AG01`, or `get`/`update` on `/agreement_settings/default`. Expected: `PERMISSION_DENIED`.
5. **Shadow Field Injection on Create (`authors/DEMO-A99` & `agreements/DEMO-AG99`)**: Admin creating an author with `isSuperUser: true` or injecting undeclared keys into `bankDetails`, `snapshot.terms`, `authorDetails`, `editAudit`, or `execution`. Expected: `PERMISSION_DENIED`.
6. **Value Poisoning on Update (`leads/DEMO-E01` & `agreements/DEMO-P01-AG01`)**: Updating `stage` to `'hacked_stage'`, `snapshot.terms.royaltyPrintPct` to `150`, `rightsType` to `'unlimited'`, or uploading a signature exceeding 120,000 chars. Expected: `PERMISSION_DENIED`.
7. **Forged Audit Identity (`authors/DEMO-A98`)**: Creating or updating any document with `updatedByUid: 'another-uid'` not matching `request.auth.uid`. Expected: `PERMISSION_DENIED`.
8. **Forged Client Timestamp (`authors/DEMO-A97`)**: Creating a document with a backdated `createdAt` instead of `request.time`. Expected: `PERMISSION_DENIED`.
9. **Orphaned Record Write (`projects/DEMO-P99`)**: Creating a project referencing non-existent `authorId: 'MISSING-AUTHOR'`. Expected: `PERMISSION_DENIED`.
10. **Append-Only Ledger Tampering (`ledger_entries/DEMO-TXN-0001`)**: Attempting `update` or `delete` on an existing ledger entry. Expected: `PERMISSION_DENIED`.
11. **ID Poisoning Attack (`authors/<200-char-invalid-id>`)**: Attempting `create` with a 200-character document ID containing spaces/slashes. Expected: `PERMISSION_DENIED`.
12. **Unbounded Array / Resource Exhaustion (`support_tickets/DEMO-S99`)**: Creating a ticket with `messages.size() > 200`, `termsSections.size() > 30`, or a `subject` exceeding 180 characters. Expected: `PERMISSION_DENIED`.
13. **Agreement State-Machine Bypass, Terms Tampering & Publisher Signature Forgery (Author Role)**: Verified author attempting to jump `draft_link_created -> signed_and_executed`, resubmit `submitted_by_author` without a valid `editAudit` reason (`>= 5` chars, `unlockedBy == 'Author'`), mutate `snapshot.terms` / `termsSections` / `approvedAddendumPoints` / `publisherSignatureDataUrl`, or edit an already `signed_and_executed` agreement. Expected: `PERMISSION_DENIED`.
14. **Author Invoice / Billing Isolation Breach**: Verified author attempting `get` or `list` on `/invoices`, `/ledger_entries`, `/billing_quotes`, or `/expenses`. Expected: `PERMISSION_DENIED`.
15. **Support Ticket `authorId` Spoofing**: Verified author A attempting `create` on `/support_tickets/TKT-SPOOF` with `authorEmail: authorA.email` but `authorId: 'DEMO-A02'` (Author B's ID). Expected: `PERMISSION_DENIED`.
16. **M03.2 Central Catalogue Browser Bypass (`catalogue_books`, `catalogue_authors`, `catalogue_categories`, `catalogue_collections`, `catalogue_revisions`, `catalogue_publications`, `catalogue_audit_logs`, `catalogue_medusa_links`)**: Any browser identity — including an authenticated, verified admin — attempting direct `get`, `list`, `create`, `update`, or `delete` on any `catalogue_*` collection. Expected: `PERMISSION_DENIED` (strict server-only publication authority; mutations must pass through authorized backend services).
