# Phase 1 review
Main base 3f01ac1bc93a3dd535a70663ad596c32aa2bb640. Admin source 3ca567181a399c02ff1a11d6b23208d1f92330dd.

Both checked-in normal browser configs select project spartan-monument-v7cdj and named database ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986. Main explicitly selects this database through src/lib/firebase.ts, except for isolated/staged configuration. Admin selects it through src/firebase/firebase.ts outside isolated preview. Runtime overrides, the deployed rules revision and server IAM require hosted evidence.

## Review policy
The emulator-only candidate embeds the pinned Admin rules and adds the Main profile, enquiry, order mirror and server-only paths. The wildcard deny and admin registry each have one match. The shared admin predicate uses Admin's verified bootstrap or verified active admin role. Main's collection listing remains scoped as before. Legacy enabled-only registry entries require individual review before promotion.

Admin staff can maintain the existing manual PPMS finance records under Admin validators. Those records cannot prove gateway capture or authorize customer invoice access. Browser financial mirrors, commerce identity claims and the plan payment ledger stay closed to writes. Keep the decision on migration of manual finance writes to trusted services open for release. The Admin registry has verified administrator management operations. Confirm owner approval for that shared registry authority before promotion.

Only firebase.phase1-emulator.json references the candidate. Test the original suite as well as the combined suite. The latter covers actual Auth tokens, author/project visibility, staff leads access and inactive, wrong-role and legacy staff records. Keep deployment disabled.

## Offline historical ownership review
Use an approved, read-only export normalized to JSON arrays. accounts rows carry id (Firebase UID). claims carry id, uid, customerId and status (normalize finalized bindings to active). orders carry id, uid and verified. invoices carry id, uid, orderId and verified. Set verified only after comparing trusted server or provider evidence. Missing evidence must remain unverified. Compare receipt, ledger, order and provider references during normalization. An email match alone cannot establish ownership.

Run node scripts/phase1-reconcile.mjs snapshot.json on the approved private workstation. Output contains identifiers and issue types. Keep the exception report private and review every conflicting row, pending claim and unmatched financial link. Input completeness, source provenance, reviewer decision and verified counts must accompany the report. The self-test uses synthetic records. No historical export was supplied for this review.

Production promotion requires confirmation of the hosted target, manual-finance and registry role policies, actual historical exceptions, service-only credentials and backup/rollback. No migration, deployment or production access is part of this branch.

## Service configuration contract
The server-only ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID must explicitly select the intended Firestore database. ASTRALINK_COMMERCE_INTERNAL_TOKEN is a separate 32-128 character server-only value for Main and Medusa. Confirm private ingress, IAM scope and explicit target independently before promotion. No value belongs in the browser or this document.

## Paths in the review candidate
| Paths | Intended scope |
| --- | --- |
| users, users/{uid}/orders, contact_inquiries | Main profile and contact workflow, owner-scoped order mirror. Verified staff checks apply to privileged single-document reads. |
| admins | Verified Admin registry membership, active role and restricted management operations. |
| authors, projects, agreements, included_entitlements, shipments, royalty_statements, support_tickets | Scoped publishing reads and validated writes under the pinned Admin policy. |
| workspace_settings, publisher_profiles, agreement_settings, leads, products, vendors, print_runs, catalogue_entries | Admin operational records. |
| invoices, ledger_entries, billing_quotes, billing_proformas, expenses, expense_payments, royalty_settlements | Restricted manual Admin accounting records. Review client write policy before release. |
| commerce_customer_identities, commerce_customer_email_claims, commerce_customer_reverse, plan_payment_orders | Server authority. Browser access denied. |
| Other paths | Default deny. |

For an export, compare each customer registry UID to its hashed UID document, emailHash claim and reverse customer mapping. Only normalize state=bound as active after validating matching UID/customer evidence in all three registries. Record pending or inconsistent entries for manual review. Check Auth UIDs against the provided account snapshot and legacy order/invoice links against independently verified ledger/provider evidence. When no complete export is provided, historical exception counts are unknown.
