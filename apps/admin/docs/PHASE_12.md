# Phase 12 — Consolidated prototype audit and release preparation

## Scope and decisions
This branch contains all previous prototype phases. No merge, deployment, live Firebase, real author sign-in or original repository changes. Keep the existing live applications in service. A successful synthetic build is not evidence of production readiness.

## Audit fixes
- Removed unused static author relationship lookup and demo rows import from Author 360; linked views already derive from shared state.
- Loopback rehearsal client now uses one captured token for role preflight and directory request; stream byte cap enforced before collecting full response. No production origin allowed. Tests verify denial, oversized streams and session consistency.
- Added mobile overflow/focus styles and Chromium desktop/mobile smoke tests for both builds. Tests cover primary routes, tab deep links, navigation keyboard escape, billing and dashboard synchronization, support resolution, synthetic author display and captures.
- CI builds both applications, runs model and browser tests and stores screenshots/reports. Dependency audit output and generated npm lockfile are review artifacts, not evidence that dependencies are safe or a lockfile is committed. Dependency/license review remains required.

## Release decisions and blockers
| Gate | Requirement |
| --- | --- |
| Prototype validation | Current commit passes both builds, all unit tests and Chromium smoke suite; inspect screenshots, fix any failures. |
| Dependency supply chain | Review npm audit and licenses, pin reviewed patched versions and commit a reproducible lockfile; use npm ci thereafter. |
| Backend security | Fix original source revocation fallback, identity fallback/claim enrichment and default-on flags through separately reviewed original-repo PR; audit deployed runtime. |
| Integration | Separate hosted staging, same-origin proxy allowlist for each new domain, Firebase verified Auth and canonical UID binding, capabilities, API parity; no fake data fallback. |
| Financial/legal | Reconcile all invoice counters, signed archives, royalty settlements, historic balances; implement server-side ledger and paid-copy order linkage before enabling writes. |
| Files and catalogue | Private bucket/IAM/rules/indexes, exact proof version evidence, file limits; approved public projection and legacy catalogue parity. |
| Author portal | Restore existing full feature parity incl verified signing, downloads, support, invoices/vouchers, approvals; preview is read-only synthetic. |
| Recovery and release | Backup restore rehearsal, staged owner acceptance, rollback plan, explicit deployment/DNS approval. |

Follow Phase 11 and original ASTRALINK_PRODUCTION_ACTIVATION.md. No production launch until all gates pass. All phase PRs are stacked drafts; review complete branch and use a controlled consolidation PR or ordered merges after approval, not twelve blind squash merges. No scheduled jobs or real external automation included. See Actions for exact run evidence.
