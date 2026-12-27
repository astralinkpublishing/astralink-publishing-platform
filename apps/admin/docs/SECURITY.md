# Security and release requirements

- Deny by default. Client navigation and feature flags are not authorization. Check identity, revocation, role, and object ownership on trusted backend; fail closed on verification errors.
- Preserve least privilege for agreement issuance, invoice issuance, royalty corrections and publishing operations. Do not grant all privileges solely from an email allowlist.
- Keep private author, financial and manuscript data outside public catalogue projections and client logs.
- Use existing keyless Cloud Run service identity; never commit service account JSON or secrets. Do not expose server credentials through Vite environment variables.
- Use distinct synthetic, staging and production configuration. No default-on production capabilities. Do not connect preview to real records.
- Require server-side input validation, scoped file access, upload limits, exact-version proof approvals, auditable actor/time and retry protection.
- Manual approval for contracts, invoice issuance/corrections, verified payments, royalty payouts and publication. Automation may suggest actions, not bypass controls.
- Review third-party dependency licenses and vulnerability status. Do not copy incompatible code.
- Test role denials, cross-author access, expired/revoked sessions, duplicate requests, concurrent financial writes, proof supersession, private file access, public field allowlists, and rollback.
- Release gate: owner review, passing relevant CI, verified hosted staging, backup restore rehearsal, IAM/rules/indexes and reconciliation, explicit deployment approval.
- Never put actual personal data, private files or credentials in issues, commits, demos or tests.
