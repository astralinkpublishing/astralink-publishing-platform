# Phase 20 — Finance integration readiness (not activated)

Source baseline: original Astralink commit 8c8b6be59cbd080965da50095bae4baf404af5b9. Reviewed server/invoice-numbering/{router,invoiceInput,invoiceService,billingAgreements}.ts; netlify/functions/invoices.ts; src/features/billing/services/{invoiceTransactions,invoiceLedger,invoiceNumberService}.ts; docs/ASTRALINK_PRODUCTION_ACTIVATION.md.

## Actual source contracts
- Same-origin Netlify invoice proxy, POST /agreements (read-only transaction), /issue and /edit. Verified Firebase ID token including revocation, verified email, publisher allowlist and invoiceIssuanceAdmin claim; do not add public cross-origin access or expose tokens.
- Issuance allocates number and records request ID in transaction, primary/additional stored in approved_authors, system_counters and invoice_creation_requests. Agreement linkage checked. Edit uses revision digest and can modify/hide previous invoice. It is not an append-only fiscal ledger. Do not use edit as a generic credit/refund API. Current number-series implementation uses calendar-year extraction; verify intended fiscal series with accountant without renumbering history.
- Legacy billing values are rupees and can include installment details, amountPaid, discount, tax inclusive/exclusive and document type. Original ledger computes breakdown and skips hidden/deleted records for display. A migration review must include hidden documents and reconcile all installment evidence against aggregate payment totals without duplication. No synthetic receipt creation to force reconciliation.

## Proposed read-only review contract (not an API)
Normalized snapshot keyed by unique reviewed legacy record key, preserved invoice number, canonical author and agreement IDs, gross/received/credit/due in exact integer paise, hidden flag; explicit agreement-to-project mapping and target project ownership. Preflight checks duplicate record/number including hidden entries, ambiguous or missing mappings, owner mismatch, non-demo IDs, integer paise and balance conservation. It does not validate original raw JSON, auth, proof, GST, legal validity or counter high-water marks. Sample fixtures are invented; no user data entry/import. Even clean results only qualify for further review. Demo records must never be promoted.

## Required next work (separate approved scope)
1. Finish dependency hardening and generated npm lockfile, verify npm ci, full audit and license review on combined head.
2. Original backend review PR: define sanitized least-privilege read-only projection, immutable issued tax/document snapshots, explicit legal correction/credit/refund event contracts, vendor payable and expense contracts, scoped access, idempotent transaction tests. No reuse of author edit as finance write. Existing original service remains authoritative.
3. Explicitly reconcile verified UID bindings, agreement/project/edition IDs, historical invoice numbers (including hidden), payment installments, royalty events, tax and counter high-water marks. Preserve issued numbers and original documents, never derive ownership from names.
4. Separate Firebase staging database and authenticated hosted smoke tests. Verify IAM, rules, indexes, private storage, backup/restore, freeze and rollback per original activation guide. No demo migration, no production network, no writes or deployment changes in this PR.
5. Owner and accountant approval before any real activation. No claim that deployment or GST compliance is verified by this synthetic rehearsal.
