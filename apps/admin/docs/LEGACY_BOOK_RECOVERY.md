# Legacy book recovery — Phase 1 (read only)

## Verified source
Archived and Admin-30 repository configurations target the same named Firestore database. Archived uses `books`, `approved_authors`, `ppms_projects`, `ppms_isbns` and `author_royalties`. The legacy book has a single ISBN, one price plus optional MRP/selling price, cover and marketplace links; it does not establish format, language, completion of production, payment, stock or author entitlement. Admin-30 requires canonical `authors`, `projects`, catalogue author and edition identities. Do not use the static seed bookstore catalogue as recovery input.

## Run from an authorized local checkout or Cloud Shell
Use an existing approved read-only Google identity with permission to list the named database's collections. Use Application Default Credentials (ADC); do not create or share service-account keys. The command refuses an emulator, the default database, a different configured target and an output inside the repository. Do not run from the public preview.

```bash
npm ci --prefix server
node server/maintenance/legacyBookReview.mjs spartan-monument-v7cdj ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986 "$HOME/astralink-legacy-books-review.json"
```

The output file must not already exist. It contains selected legacy catalogue fields (including original cover references) and proposed normalized drafts. Treat it as private: do not commit, publish or share URLs/cover tokens. The CLI prints counts and a SHA-256 digest, not row contents. This is a selected-field recovery manifest, NOT a full Firestore backup. A managed Firestore export to an owner-approved private bucket is required before any future live migration. No cloud writes are implemented here.

## Review gates
- Exclude synthetic identifiers; verify remaining records are genuine.
- Exact book and author ID matching; no automatic name-based account linking.
- Detect repeated ISBNs across different books, invalid ISBNs, ownership conflicts and existing catalogue records.
- Hold records with missing project, author, verified edition format/language, ISBN or synopsis. An existing catalogue record is never overwritten.
- Match legacy project/edition evidence to the canonical edition only when explicit IDs and format agree. Do not invent ISBNs, plan purchases, paid balances, stock, sales, signed agreements, production progress or author activation.
- Preserve legacy prices as proposed INR paise values, not verified current commerce pricing. Storefront visibility remains false.
- Report maximum 1,000 records per collection; larger collections require paginated review, not a partial migration.

## Next phase (not included)
Review actual counts and mapping exceptions with the owner. Approve missing canonical historical book/project/author mappings, decide how verified historical publications appear in the new Books workspace, and obtain a backup. Build an idempotent, audited import using existing server-side authorized catalogue operations and a separately reviewed historical-record path. Keep live catalogue publication, payment, account activation, royalty and inventory changes disabled until their evidence and independent approvals are complete. Do not write any target records from this phase.

The script is not executed against production in this PR. No claims about the number of recovered books or successful migration are made.
