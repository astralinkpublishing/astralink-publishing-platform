# PPMS architecture, data and activation

## System boundaries

The existing Firebase client, verified Google identity, author binding, and target collections remain in place. `authors` owns identities, `projects` owns work metadata and editions, `agreements` owns agreement revisions, `print_runs` and `shipments` own domestic fulfillment, and `royalty_statements` and `royalty_settlements` remain the royalty records. Existing document shapes, signed-agreement PDFs and payout data are unchanged. `src/features/projects/publishingJourney.ts` joins these records for display. No changes were made to Firestore rules or to production data.

The target browser can write existing publishing metadata under its current rules. This is appropriate for coordination indicators. It is insufficient as a source for authorized approval, executed agreement immutability, or a real release. Keep production closure disabled pending a reviewed evidence pipeline. PR #29 uses other collection names and identities. Its token, private-file and publication operations require a target-specific migration. The existing invitation flow is preserved. A new server-backed invitation is pending recipient binding, token hashing/expiry/revocation, revision binding and private signing validation in the target.

## Trusted final approval

`server/ppms/final-review.mjs` exposes an injectable Firebase Admin transaction service for a future Cloud Run endpoint. Configure it with a pinned project and named database and a dedicated service identity using ADC. It verifies revoked Firebase tokens, verified email, the `ppmsFinalReviewer` custom claim and an active existing `admins/{uid}` entry. The transactional service takes the project ID, fingerprint observed by the reviewer and stable request ID. A caller cannot submit evidence. Store no contract scans, document bytes, provider secrets or signature images in these projections.

| Private collection | Address and data |
| --- | --- |
| `ppms_trusted_completion_evidence` | Project ID. Active status, executed contract preserving author/book/project IDs and revision digest, explicit payment obligation and service flags by edition, current manuscript/edition/file digests and trusted receipts. |
| `ppms_final_reviews` | Project ID. Last fingerprint, reviewer UID and server time. Current status requires recomputing the fingerprint and blockers against current evidence. |
| `ppms_final_review_history` | Hash of project ID and caller request ID. Append-only trusted review record. Same actor/ID/fingerprint returns the same decision while valid. |

Current rules default-deny all three paths to browser identities. The emulator test verified this also holds for an active admin with the reviewer claim. The server-only transaction can read and approve via its service identity. A fingerprint change invalidates the current decision and retains the history. The secure writer must snapshot current edition files with the matching manuscript digest and update the authoritative manifest transactionally whenever underlying verified evidence changes. No such writer or application closure endpoint is deployed. A missing, unavailable, or stale provider feed must block the adapter that supplies new evidence.

The eventual secure file service should pin authorized owner and project identity, retain immutable object generation and hashes, separate author-visible files from staff notes, and issue scoped short-lived access only after token validation. The existing PPMS tracks filename metadata. This change removes unused raw TSX files from shipped public assets. Git history still contains past snapshots.

## External reconciliation

- **Zoho Payments** is authoritative for captured amount, currency, refunds and disputes. Bind expected account ID and payment ID to the executed agreement and project on the server. Use integer minor units. Reconcile full net captured amount against the configured obligation. A contract waiver requires independently approved scope on the trusted writer.
- **Medusa** remains authoritative for order, package, and commercial stock. When a contract has a Medusa order reference, verify the matched provider payment ID, project, currency, settled amount and status. Keep commerce outside PPMS printing and copy-entitlement stock.
- **Zoho Books** owns invoice and accounting status. Record the matched organization and invoice IDs with sync status. Invoice existence cannot authorize a paid operation.
- **Zoho CRM** remains optional. No new tracking or credentials were added.

`server/ppms/integrations.mjs` implements normalized record matching and reconciliation statuses. Reusable transport and webhook ingestion remain pending. Implement provider-authenticated reads or verified event ingestion, duplicate delivery handling, retry/replay support, explicit stale-data handling and sandbox tests before relying on these results.

## Owner approval and release gates

1. Inventory and back up existing relations, agreement revisions, private file locations, provider references and settlement counts. Perform read-only reconciliation before preparing migrations.
2. Confirm the production Firebase project and named database, Cloud Run service identity, project-wide and author ownership rules, approved reviewers and the explicit scope model for older contracts. Preserve signed PDFs and prior royalties.
3. Prove the evidence writer, service handlers, existing authenticated client reads, private file access and invitation revocation in an isolated Firebase project using synthetic users. Confirm provider webhook replay/refund cases using Zoho and Medusa sandbox records.
4. Compare candidate rules and schema against the current deployed rules. Review documented linkage gaps and data reconciliation before any approval to migrate.
5. Activate backend routing and write permissions only after owner sign-off and post-deploy checks. Keep portal interfaces unchanged until their authenticated paths have passed. To roll back, disable approval and provider ingress, route to the prior reviewed revision and retain immutable review and provider reconciliation records.
