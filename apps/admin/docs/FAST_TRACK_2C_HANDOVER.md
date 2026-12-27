# Fast Track 2C handover

- Repository `isrmayank/ASTRALINK-ADMIN-30`
- Baseline `f41821e805535c4fac8be277e97a9616ccd7a991`
- Both Fast Track 2AB baseline jobs passed on [main CI](https://github.com/isrmayank/ASTRALINK-ADMIN-30/actions/runs/47866837271).

## Commercial workflows

The existing publishing request service remains responsible for negotiated amounts, add-on services, discounts, agreement revisions, approvals and verified execution. Its existing `/publishing-requests/:id/agreement`, `/approve`, `/revisions` and `/verify-execution` routes are reused. Fast Track 2C starts billing from the executed PPMS contract, with a revision-bound payment schedule and append-only records. Finance can approve full, advance, installment or milestone schedules. Each schedule must total the executed INR amount in integer paise. An unpaid schedule can be revised. Once a receipt exists, an amendment must be separately authorized and cannot overwrite the schedule history.

Offline receipts require a verified finance-capable staff session and an explicit cash, UPI or bank transfer reference. They never count as a gateway capture. Zoho Payments receipts require an authenticated adapter response bound to the merchant, reference, project, author, currency and capture. Verified amounts come from the provider. Each receipt is unique across orders and schedules within its provider namespace. A receipt may be allocated to one installment or waterfall into the earliest unpaid installments. Reversals and verified refunds append records and restore the affected balances. The current implementation supports reversal of a complete original publishing receipt.

Zoho Books reconciliation records approved invoice, refund and credit-note references, with the provider and local outstanding amounts available for comparison. A mismatch stays visible and blocks payment-dependent readiness. An official invoice, payment, refund or credit note can only be issued by its authorized external provider. The new routes read evidence and never issue those documents or financial transactions.

## Author copies and Medusa

An executed PPMS contract specifies the number of complimentary copies per print edition. The backend verifies the author’s project entitlement, preserves an author-specific pricing revision and snapshots the approved price in the order. Request replays return the same order. Staff approval moves complimentary orders to confirmed and paid orders to awaiting verified payment. Paid copy totals are based on the recorded per-copy price. Carrier billing and tax documents remain outside the copy ledger.

Allocation, release, dispatch and reconciliation require Medusa confirmation. Medusa must check the variant and perform reservation, stock consumption and release in its own inventory. Admin records references and operational status only. Before calling Medusa, Firestore transactionally holds the complimentary entitlement and locks the order against competing inventory commands. The connector must accept the durable operation key and return the same result on retries. A terminal refusal releases a pending entitlement hold and an uncertain response leaves a resumable operation. Dispatch consumes reserved stock before recording the local shipment. Pack, dispatch and delivery can advance by quantity. A verified refund for the undispatched portion of a paid order allows release and cancellation. Author-visible orders exclude the private delivery address, staff notes and internal inventory references.

## API contract

All routes use a verified Firebase bearer token and return private, uncached responses. Authenticated authors also need an active reverse UID link plus the project on their entitlement. Staff financial and copy actions use the existing finance and bookstore capabilities. Mutations use an `Idempotency-Key`. Updates require the current `expectedRevision`. List routes support `limit` and `cursor`.

| Route under `/api/v1` | Contract |
| --- | --- |
| `GET /publishing-projects/:id/commercial/catalog` | Eligible editions, private price and included, allocated and remaining complimentary quantities. |
| `PATCH /publishing-projects/:id/commercial/pricing` | Save a private price and trusted edition variant binding with an append-only revision. |
| `GET/POST /publishing-projects/:id/commercial/orders` | Bounded scoped order history or a new edition and quantity request. |
| `PATCH /publishing-projects/:id/commercial/orders/:orderId` | Approve, verify payment, queue printing, allocate, pack, dispatch, deliver, release, cancel, reconcile, resume inventory or record a verified refund. |
| `GET/POST /publishing-projects/:id/commercial/schedule` | Scoped schedule projection or authorization of an executed-agreement schedule. |
| `GET /publishing-projects/:id/commercial/payments` | Finance-only bounded receipt history. |
| `POST /publishing-projects/:id/commercial/payments/:action` | `offline`, `zoho`, `reverse` or `refund`. |
| `POST /publishing-projects/:id/commercial/books` | Read and reconcile trusted Zoho Books evidence for an invoice reference. |
| `GET /commercial/dashboard` | Bounded orders, dispatches, dues, installments, overdue payments, reconciliation and agreement approval queues. |

Books, project Payments, Today, Receivables and the bundled Author Portal use these routes in connected mode. Offline preview keeps its existing synthetic modules and sends no connected requests.

## Persistence and provider interfaces

- `author_copy_pricing` stores scoped pricing plus numbered revisions. `author_copy_orders` stores order snapshots, quantities, shipment events, payment state and provider references.
- `author_copy_entitlements` tracks commercial use of the agreement allowance per project and edition. It does not track physical stock. `author_copy_inventory_operations` stores durable Medusa commands and confirmed outcomes.
- `project_payment_plans` stores schedules, revision snapshots and Books reconciliation records. `payment_records` stores original receipts and compensating entries. `payment_reversal_keys` prevents a second reversal of the same original receipt. `commercial_audit_logs` and existing idempotency records commit together with financial and commercial changes.
- Trusted dependencies are passed into the existing HTTP runtime as `financialProviders`. Each configured provider must have `configured: true`. `medusa.applyAuthorCopyInventory(command)` verifies author, project, book, edition, variant, quantity and order. It binds a confirmation or terminal refusal to the command key and returns a provider reference on success.
- `zohoPayments.getPayment({projectId,authorId,orderId,reference})` returns an authoritative capture snapshot including merchant account, captured and refunded minor units and dispute status. `getRefund` returns a succeeded refund with the original capture reference, merchant, order or project scope and amount. `zohoBooks.getProjectBalance({projectId,authorId,invoiceId})` returns approved organization-scoped invoice evidence and its current INR balance and related references.
- Main 30’s Medusa client, Zoho Payments reconciliation module and Zoho Books routes were reviewed read-only. Their existing provider boundaries remain in force. No live or sandbox provider credentials, network adapters or external mutation routes are required to run the isolated emulator.

## PPMS gate

Commercial booking has no effect on author workspace access. Staff must separately approve print or publication readiness. The gate reads the current executed contract and plan in the milestone transaction. An explicitly offline contract requires settlement of its authorized ledger. An explicitly installment-based Zoho contract requires verified captures for the full scheduled value. A legacy online contract continues to require its existing reconciled Zoho capture evidence. An agreement mismatch, outstanding balance or unresolved accounting mismatch blocks advancement. The final reviewer reads the same commercial state and includes its revision in the fingerprint, preserving historical approvals while requiring a fresh review after a relevant change.

## Verification

| Check | Local result |
| --- | --- |
| Lint and TypeScript | Passed |
| Unit and integration | 192 passed, including 186 baseline tests |
| Firebase Auth, Firestore and Storage emulator | 10 passed, including 9 baseline entries |
| Firestore rules snapshot | 7 passed |
| Candidate Firestore rules lint | Passed |
| Admin, author, synthetic and offline builds | Passed |
| Playwright browser regressions | 36 passed locally using Chromium 158 |

Emulator checks use localhost demo services and verify unauthorized client reads and writes, idempotent author requests, private financial projections, offline partial recording and fail-closed Medusa and Zoho paths. Unit tests add concurrent allocation, recoverable provider-response loss, partial shipment and refund, reversal boundaries, audit rollback and PPMS payment gating. The candidate rules and indexes are for review only.

## Remaining external dependencies and Final Admin audit

- Configure and independently approve authenticated Main 30 Medusa and Zoho adapters. Verify Medusa atomic inventory operations and replay recovery, merchant and Zoho Books organization bindings, and real provider identifiers before any rollout.
- Supply verified agreement and edition evidence to PPMS, including copy counts, variant bindings and the payment source. Review legacy imported records and any previously executed agreements for consistency. For deeper accounting adjustments, agree the posting and approval process in Zoho Books first.
- Align the separate Astralink-Author consumer with the scoped commercial and order projections during its own cutover. Review candidate security rules and required indexes before hosted adoption.
- Final Admin audit should review data migration, authorization, immutable records, concurrent allocation, refund controls, reconciliation and recovery, and the final hosted rollout checklist. This delivery is an isolated implementation and test handover.
