# Astralink release handover

## Repositories and baseline

The Admin investigation started on `phase-asm-02-admin-studio` at `b8af0d0` (draft PR #14). Its `main` tip `45d243c` was already an ancestor. Admin baseline workflow run `48295273146` concluded successfully on the Zoho adapter commit.

The Website investigation started on `phase-canonical-publishing-request` at `3176fc6` (draft PR #13, successful canonical staging run `48109361674`). The review branch incorporates Website `main` at `31eb1fa`, which adds public refund policy copy. Storefront copy does not authorize a ledger or agreement policy change.

## Initial findings

- The website has a staging-isolated intake with authoritative plans and verified identity. The backend already exposes a verified-account status projection for the Author Portal. The website does not consume it and the intake has no genre field.
- Agreement Studio, the author invitation flow, signed archives, and finance-only projects already have synthetic end-to-end coverage. Hosted Firebase, delivery, and legal acceptance remain separate release gates.
- The Zoho adapter and atomic sandbox settlement are internal. The signed finance binding does not select a sandbox account and the hosted staging process does not inject an adapter. Approved tax snapshot validation is read-only. The existing ledger remains authoritative.
- Admin Netlify builds use a synthetic network-disabled preview. Website Netlify publishes the existing production target, while the canonical staging guard rejects Netlify and produces a separate artifact.
- Five categories of evidence are tracked here: GitHub baseline, local verification, synthetic provider tests, hosted staging acceptance, and owner approval. Tests on synthetic data cannot establish provider acceptance or statutory approval.

See [the implementation tracker](IMPLEMENTATION_TRACKER.md) and [the staging runbook](docs/ASM_03_RELEASE_READINESS.md).

## Candidate implementation

- The opted-in Website form accepts genre and shows the status projection for the verified account, including after a reload. The Admin API reuses the existing manuscript summary, plan snapshot, request uniqueness and retry handling. The Author Portal remains the place to review and sign an agreement.
- The Author Portal offers sandbox checkout only for a configured sandbox account and allowlisted holder of the matching signed agreement. The test ledger supports full balance, selected installment and partial amount. Recovery uses the provider session plus server-side capture verification. Retries and concurrent recovery share the durable reservation. Verified optional webhook delivery records test events and holds a matched refund for review. A test payment cannot create production receipts, activate workspaces or satisfy invoice readiness.
- Offline activation for a canonical request requires executed evidence and an explicit approved payment arrangement recorded by staff. The online promotion transaction links the existing finance-only project and book to the author and initializes PPMS. It requires a fully settled live-bound ledger with zero sandbox credit and matches the immutable agreement and linked identity transactionally. The live binding and gateway are disabled in this release.
- Books reconciliation rejects sandbox evidence and excludes mismatched invoice references from the approved author projection. The real tax and accounting workflow remains gated by the approved publisher profile and statutory decisions. Existing GST previews and sample documents remain synthetic.
- Both application dependency audits and the Admin backend dependency audit were remediated. The Website uses the patched Firestore gRPC version already used by Admin. The Admin server uses Firebase Admin 14.6.0.

## Security review

Gitleaks scanned tracked snapshots and reachable history with fully redacted output. Baseline Admin findings were a Firebase Web configuration identifier and a synthetic fixture. Baseline Website findings were two Firebase Web configuration references and two test fixtures. These paths were inspected for their role in the code. No private credential was identified by the scan. The owner should confirm existing Firebase Web key restrictions in Google Cloud. Repository scans cannot verify provider-side restrictions or credentials stored externally.

Both checked-in Admin Firestore rule sets explicitly deny client access to canonical payment attempts, guards, keys, session bindings and sandbox webhook events. The emulator integration exercises candidate Firestore and Storage rules, including private signed PDFs, verified identity and author isolation. Check the published staging rules and bucket metadata before release. The Website uses its existing isolated rules and does not receive direct payment, invoice or author-activation permissions.

## Owner decisions and evidence needed

- Provide the isolated Firebase project number, project ID, database and private bucket with verified IAM, retention, backups and authorization boundaries. Supply the four distinct staging HTTPS origins and Firebase Web configurations, managed runtime identity, separate Resend sender and test mailboxes.
- Approve and supply the versioned plan catalog, legal templates, signature consent and retention policy. Confirm rules for executed cancellations and amendments, then test the actual mailbox and private PDF experience.
- Authorize a dedicated Zoho India sandbox account, sandbox OAuth app and restricted widget key. Follow the staging configuration keys and QA checklist in [the staging runbook](docs/ASM_03_RELEASE_READINESS.md). A separate owner decision is required for any live payment account, live collection, refunds, disputes and production release.
- Have the owner or accountant approve the publisher and customer billing profiles, GSTIN, HSN/SAC, rates, inclusive or exclusive treatment, place of supply, tax timing, numbering, credit notes, refunds and reporting. Supply the approved Zoho Books organization and customer/invoice mapping before enabling real documents. Any change to an executed payable amount requires a separately authorized amendment.
- Complete staging acceptance for editorial work, production, ISBN, printing, distribution, copies, inventory, dispatch and royalties with entitled synthetic users. Use the same author, agreement, project, book and ledger identities in the evidence. Run the read-only migration assessment against the approved staging inventory, verify backup and restore, and rehearse rollback.

## Environment and deployment

The staging backend requires the project files and variables listed in [the staging runbook](docs/ASM_03_RELEASE_READINESS.md), including `ASTRALINK_BACKEND_MODE`, `ASTRALINK_STAGING_START_CONFIRMED`, `ASTRALINK_STAGING_CONFIG_PATH`, `GOOGLE_CLOUD_PROJECT` and `ASTRALINK_STAGING_PROJECT_NUMBER`. The optional ports, signing approval, Resend and Zoho keys are listed there. See the Website draft's [canonical staging configuration](https://github.com/isrmayank/ASTRALINK-MAIN-30/blob/phase-codex-release-website/docs/CANONICAL_PUBLISHING_REQUEST_STAGING.md) for the public build variables. Use the runbook's isolated artifact and rollback procedure. Real traffic, live collection, tax issuance and production migration require a separate release decision.

## Final credential-independent batch handoff
Review the latest candidate CI and docs/OWNER_RELEASE_CHECKLIST.md. Books read-only adapter is implemented but deliberately not provisioned. Do not enable live credentials or issuance before approved account mapping, actual provider acceptance, accounting policy and owner release authorization. Keep both stacked PRs unmerged until explicit approval. Remaining Medusa tar risk is unresolved; do not change the lockfile blindly. No actual credentials or production data were used.
