# Owner release checklist — no credentials in Git

Status: review candidate only. This document is a checklist, not evidence of acceptance.

## Work before any live service
- [ ] Review latest Admin and Website CI at the exact candidate commits, including unit, browser, Firebase rules and emulator jobs.
- [ ] Review both stacked PRs and verify the exact Website client matches the Admin emulator fixture. Do not merge main or publish a Netlify production build without explicit authorization.
- [ ] Review remaining Medusa dependency advisories. Do not waive the high-severity tar finding or claim a security fix until a supported dependency resolution, locked install, runtime smoke and audit pass.
- [ ] Review canonical agreement template and versioned INR plan catalog, signatures, consent, refund/cancellation and retention policy.
- [ ] Accountant approves billing profiles, GSTIN/SAC/HSN, supply state, tax treatment, time of supply, numbering, receipt voucher, invoice and credit-note policies.
- [ ] Preserve separately reviewed staging project, database, private bucket, managed identity, backup/restore and four distinct HTTPS origins. Run local and hosted preflight.
- [ ] Run full synthetic offline journey, private documents, payment acknowledgment and reversal, PPMS/production/copies/dispatch/royalties and two-author isolation in isolated hosting.
- [ ] Rotate any exposed webhook signing key; store keys and tokens only in managed secrets. Never put actual secrets in a repository, public workflow or screenshots.

## Zoho dependencies (separately gated)
- [ ] Obtain dedicated Payments sandbox ORG OAuth authorization and scoped widget key. Configure only staging, using synthetic accounts; test full, installment, partial, recovery, expiry, webhook and refund hold.
- [ ] Independently approve Zoho Books organization, customer and invoice mapping and read-only OAuth scope. Use separate token supplier, not Payments credentials. Verify actual response fields, all monetary corrections and receipt evidence. Read adapter is not connected at startup.
- [ ] Design and approve statutory issuance, accounting records, actual credit note/refund behavior, and official document access. No fabricated zero values or synthetic receipts.
- [ ] Approve live account binding, authoritative provider and reconciliation before enabling production payment. Sandbox balances never count as real settlement.

## Cutover
- [ ] Record exact commit SHAs, build artifacts, dependency audit and test evidence.
- [ ] Confirm migration inventory and restore/rollback rehearsal in staging.
- [ ] Explicit owner release approval; separate review of secrets, permissions and provider accounts.
- [ ] Only then merge approved changes and deploy through the reviewed release procedure.

## Dependency audit finding (2026-12-09)
At Website candidate fd17bc63d80872d3bf2a905a0c46f6ed15e06a1d, the Commerce lock resolves @mapbox/node-pre-gyp 2.0.3 (tar ^7.4.0) to tar 7.5.24. [GHSA-7c32-79xj-j3jp](https://github.com/advisories/GHSA-7c32-79xj-j3jp) identifies 8.0.2 as the patched version, outside that parent range. A major override is not an approved remediation by itself. Obtain a compatible upstream resolution or separately tested migration, then rerun npm ci, dependency audit, Medusa unit/typecheck/build and isolated runtime tests. No security exception or production release approval is implied.
