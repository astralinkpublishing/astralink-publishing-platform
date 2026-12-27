# Astralink — unified Store & Medusa integration

Status: audited source baseline and approved architectural direction; implementation, runtime configuration and deployment are NOT complete.

## Ownership and scope

- Main hosts the public storefront at /bookstore/ (and nested product/cart/account routes). Preserve the existing independent storefront bundle; no Admin UI or Medusa server code in the browser bundle.
- Admin is the day-to-day Store control plane for catalogue editorial data, listing approvals, products, variants, pricing, stock, orders, customers, fulfillment, promotions, shipping, reports and storefront curation. Preserve publishing Books/Projects/Author Copies separately.
- Existing Firebase identity and verified role/ownership policies remain authoritative. Firestore owns approved editorial records and publication/audit revisions. Medusa owns commerce variants, prices, stock/reservations, carts and orders. Zoho Payments owns verified settlement; Zoho Books owns accounting/invoices.
- Preserve separate Publishing Services and Bookstore sales channels. Publishing packages must remain agreement-gated; retail book purchases must not inherit publishing agreement requirements. No new commerce engine or independent inventory database.
- Never send admin API credentials, service credentials or private author data to a public client.

## Source baseline (2026-12-11)

- Monorepo main: 03e05cbf46b85927a9f30ffa8fa385bf96f58fd3.
- Existing standalone storefront: isrmayank/Astralink-Bookstore main at 115ce3fdab74ba55157526094bc7add90ecb8035. Preserve the original repository. Reuse its completed customer-facing UI rather than designing a replacement.
- apps/main/Astralink-Commerce: pinned Medusa 2.23.2, nested package/lockfile, PostgreSQL/Redis configuration, two channels, Firebase customer sync, agreement guard, Zoho provider and invoice subscriber. Runtime availability and real configuration are unverified. Existing seed includes example titles/promotions; do not seed production with these.
- apps/main/src/pages/BookstorePage.tsx is a placeholder, and splitNavigation.ts can redirect to an external storefront origin.
- apps/admin/src/features/bookstore/BookstoreWorkspaceApp.tsx is explicitly synthetic-only. Existing catalogue API and Medusa adapter validate published editorial data and variant bindings, but operational Store writes are not proven.
- Admin catalogue public list API uses apiVersion=bookstore.v1, schemaVersion=1.0.0, items/pagination, while the existing public storefront central-v1 client expects {version:1,channel:"bookstore",data:{published:true,revision,books,authors,homepage}}. Reconcile these contracts through one explicit projection/adapter; do not silently point one incompatible client to the other endpoint. Main's same-origin review catalogue route is sandbox-only.
- Existing Admin local listing extensions are preview-only; do not treat local records or a configured endpoint string as proof of successful provider sync.
- Read source storefront docs/HANDOVER_MAIN_30.md, HANDOVER_ADMIN_30.md, PHASE_08_CENTRAL_INTEGRATION.md and PHASE_10_FINAL_AUDIT.md alongside existing catalogue and commercial code.

## Implementation batches (selective, credit-efficient)

### S01 — Import and mount existing storefront
Git-import the pinned standalone storefront under apps/main/bookstore (or a documented isolated workspace if build compatibility requires). Preserve own dependencies, UI, assets and tests. Build independently with /bookstore/ base; route /bookstore, nested paths and static assets to its bundle before Main SPA fallback. Remove external redirect for the final same-domain mount; align Main links, identity/account links and canonical paths. Keep independent launcher preview on the same port; ensure root, author and admin previews still work. Extend root workspace/build configuration only as necessary; do not flatten the Medusa nested install. No sample data outside explicitly isolated preview. Verify focused mount/refresh/asset tests.

### S02 — Single catalogue authority + connected Store
Reuse apps/admin/server/catalogue with verified staff capability gates, canonical book/edition/author IDs and Medusa product/variant binding. Wire Store UI to connected APIs, retain synthetic mode only for authorized isolated preview. Persist drafts and publish approved revisions, withdraw and audit. Add verified provider status, not a fake Connected badge. Main same-origin BFF /api/bookstore/v1 serves allowlisted, bounded published projection compatible with imported UI; no direct public Firestore access. Use explicit contract mapping for prices in INR integer paise, editions, stock/availability, authors, cover/media and pagination/revision. Verify failure paths, no private data and publication/withdrawal propagation. Do not invent books or stock counts.

### S03 — Medusa operational setup
Review existing Docker/Cloud Run artifacts and Node compatibility. Use isolated PostgreSQL/Redis and a sandbox region, sales-channel-specific keys, provider credentials supplied via authorized secret management. Verify migrations and health; prepare approved plan-only seed and reviewed real book onboarding; no live seeding/deploy. Provide server-mediated role-gated product/variant/price updates, stock locations/adjustments, promotions, shipping and reservations with idempotency, audit and reconciliation. Price/stock authority remains Medusa. Distinguish author-copy entitlements and publishing production stock from retail sellable stock. Confirm currency amount units and approved tax classifications before enabling payments.

### S04 — Customer purchase flow
Use Main Firebase identity and server-verified UID ownership for customer/cart/order APIs. Reuse existing Medusa customer sync and payment/ledger guards where compatible. Implement distinct retail book checkout; server validates variant, price, availability, shipping, totals, cart ownership and reservation. Never use browser quote as authority or expose privileged key. Bind Zoho sandbox session to cart and verified order, validate webhook signature/amount/currency/idempotency before completion; preserve publishing agreement gate for services. Handle failed/replayed payment and retry safely. Secure digital entitlement separately.

### S05 — Operations & finance
Admin connected orders, fulfillment, shipment/tracking, cancellations/refunds, customer permissions, promotions and reconciliation. Use verified Zoho Books invoice issuance/credit notes and durable retry linkage; customer sees only owned orders and official documents. Approved product/price/stock/storefront changes reflect on Main through API, not a rebuild. Author copies and royalties remain separate, link verified retail sales where approved.

### S06 — Focused release readiness
Verify independent builds, real isolated staging end-to-end, auth negative cases, duplicate events, failed provider, public catalogue privacy and availability, no oversell and publishing checkout regression. Review secrets/IAM, backup, rollback, cache and budget. Run browser suite only for affected workflow and final integrated release. No cloud deployment or live payment activation without explicit approval.

## Credit rules

Work one batch at a time; use Git import rather than individual file rewrites; keep original source repositories untouched. Reuse current Medusa, catalogue, auth, payment and invoice implementations. Avoid broad UI redesign, dependency upgrades, new shared packages or repeated full suites. Record actual test results and blockers; never claim runtime success from static configuration. No production data, deployment, live keys, real orders or payment mutations during this task.
