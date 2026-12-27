# M02 — Consolidated release readiness review
Date: 2026-12-06. Baseline reviewed: bccf29a2dffdc3ada96c0f5641a37d0c7f41ea98. Scope: isolated review branch, not production acceptance.
## Decision
The backend implementation may serve as the dependency baseline for a separate M03 review branch. Do not merge, deploy, change hosted data, or activate payments on the basis of this review. M02 is NOT production-ready. Remaining gaps include external service contracts, operator reconciliation, accounting and operational release controls.
## Verified evidence
- Foundation main commit 1c4e00fb59eceda54c03f65f045e92864d0b5d63, workflow 47634807241: locked builds, disposable PostgreSQL/Redis, migration, seed, Medusa health and Main smoke.
- Identity review 3f01ac1bc93a3dd535a70663ad596c32aa2bb640, workflow 47637279508: all four jobs pass, durable customer mapping and real two-user Medusa/Firebase sync.
- Shared rules candidate 251897d0db9d6c95375b69494f0711ae3c06578b, workflow 47639042967: 69 combined emulator checks. Candidate not deployed. Existing Admin manual accounting writes and administrator registry authority require owner decision.
- Publishing and settlement baseline bccf29a2dffdc3ada96c0f5641a37d0c7f41ea98, workflow https://github.com/isrmayank/ASTRALINK-MAIN-30/actions/runs/47642059671: four successful jobs, 107 Main unit tests, 17 Medusa unit tests, Main Vite build, Medusa typecheck and runtime build; 54 original and 69 combined Firebase checks, 12 actual Medusa HTTP boundary checks, two-user customer sync and durable checkout concurrency/restart/refund-ordering scenarios. Offline reconciliation fixture passes. These numbers are test-suite counts, not a comprehensive security guarantee.
## Phase exit matrix
| Phase | Isolated evidence | Release blocker |
|---|---|---|
| M02.1 | Locked installs, sandbox build and runtime | Actual hosting config and rollback evidence |
| M02.2 | Durable UID registry; client financial writes denied; combined candidate tested | Hosted IAM/database selection, authoritative role policy, confirmed history or approved exception review |
| M02.3 | Revisioned durable purchase intents; agreement gate and cart ownership tests | Canonical Author/PPMS producer and executed revision binding not verified |
| M02.4 | Transactional reservations/session bindings/events/outbox and captured amount/currency tests | Approved Zoho sandbox contract; uncertain-session provider lookup; unknown outcomes quarantined; partial-refund aggregation |
| M02.5 | Single Main invoice writer; durable contact/invoice/receipt effects and mocked provider recovery | Approved isolated Books organization, GST contract and exact lookup semantics; automated credit notes/refund accounting; uncertain Medusa/PPMS operation recovery |
| M02.6 | Green isolated regression jobs | Full real sandbox end-to-end, hosted release rehearsal, independent threat review, logs/alerts/incident recovery; no launch approval |
## Release gates in order
1. Owner confirms exact environment, isolated DB and separate test Zoho Payments account and Books organization; grant least-privilege service IAM and private access only. Never store secrets in source or browser. Explicit Books write allowlist is an operator assertion, not proof of sandbox status.
2. Confirm PPMS producer with immutable signed revision, matching UID/intent/plan/terms hash, service authentication, revocation, idempotent onboarding and read-by-reference recovery. Preserve existing legal wording and publishing workflows. See M02_PPMS_CONTRACT_REVIEW.md.
3. Verify provider response schemas, amount units, status aliases, session retrieval by reference, signed webhook replay, refunds and accounting credit notes in approved sandbox. No duplicate write after uncertain result. Do not simulate success by changing tests or bypassing controls.
4. Verify historical inventory independently (or owner-authorized zero-record attestation covering every relevant database/commerce/accounting system). No historical export has been supplied to this branch. Review combined rules against all actual service paths, owner/admin authority, backups and rollback. Do not deploy either repository's standalone rules over the shared database.
5. Complete actual browser publishing plan flow and service integration with failure injection, concurrency, security, monitoring and rollback rehearsal. Retest no production credentials in sandbox; record immutable commit/CI evidence and owner sign-off before promotion.
## Branch hygiene
M02 implementation resides on phase-2-3-publishing-review, descended from phase-1-shared-rules-review and m02-identity-review. Main branch remains at M02.1. Keep M03 separate; no force push, no automatic merge or deploy, no production migration. Source pins must be refreshed before review. This is a source and CI audit, not a hosted verification or independent penetration test.
