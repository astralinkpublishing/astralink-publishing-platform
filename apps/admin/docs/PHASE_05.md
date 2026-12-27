# Phase 05 — Agreements and author-facing preview

Implemented a session-only demo agreement workflow inside each project. The state vocabulary is taken from the original agreement directory at Astralink commit 8c8b6be59cbd080965da50095bae4baf404af5b9. It includes draft, submission, publisher approval, simulated signature, cancellation, captured snapshot, draft revision, demo invitation validity/revocation, read-only execution and history. No legal terms, actual e-signatures, invitation secrets, documents or emails are generated. Production must use the original trusted backend and verified owner UID, claims, token expiry, revocation, immutable legal artifacts and server-side transitions. Existing signed originals must be retained.

Author Journey Preview is an admin-only synthetic projection of the intended separate author portal, not a real portal or auth boundary. It exposes author-facing agreement status, current proof requests, stage and edition information, not internal notes. Existing proof workflow remains exact-version scoped.

Dashboard and Author 360 are connected to shared agreement state. No extra primary navigation module. No production changes.

Updated roadmap: bookstore stays on astralink.in, separate authors.astralink.in planned; preserve existing author portal until safe cutover. CI tests are included; inspect run results before merge. Browser validation, lockfile, real integration and deployment remain pending.
