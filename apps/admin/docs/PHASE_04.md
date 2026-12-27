# Phase 04 — Unified publishing project workspace (synthetic prototype)

- Create a project against an existing demo author ID, a unique demo title ID and a captured reference plan label (not actual entitlement terms).
- Search and filter projects; open a single project with overview, files, tasks, editions, proof simulations and history.
- Register filename metadata with per-kind/per-edition version history; a new manuscript invalidates the final selection and new design versions supersede prior proof decisions.
- Create editorial/design tasks, assign demo responsibility, set dates and change task status; edition format/language and demo ISBN review.
- Dashboard and Author 360 use the same project state, not duplicated static project records.
- Existing source contracts reviewed at 8c8b6be59cbd080965da50095bae4baf404af5b9: publishing-projects/model.ts, editionModel.ts and productionModel.ts. The preview uses their vocabulary but does not replace canonical API authority.
- Only synthetic session state. No actual file upload/download, financial write, ISBN reservation, verified author signing, ready-for-print authorization, real plan entitlement capture, storage, notification or deployment. Proof decision controls explicitly simulate author decisions. Stage labels are not release gates. Phase 05 must design verified agreement and approval integration; Phase 11 connects backend. Preserve production rules, exact file hash evidence and identity checks.
- Added model tests; CI and browser acceptance remain separate. All previous draft PRs remain unmerged.
