# ASM-01 — Agreement foundation: first security increment

Baseline: eabdf08343c7cbd1df11d08383fb61bdb81edbec. This draft PR is intentionally not a release or a full canonical-engine migration.

## Implemented
- Executed legacy records cannot be edited through the model. Firestore admin updates after execution are limited to link metadata and activity; the contract and signature fields cannot be replaced.
- Reopening an approved contract increments the revision, clears invitation and execution, and requires new author review and publisher approval. Both rules sets constrain the approved-state transition.
- Revoked and deactivated invitations block legacy author actions. Connected author UI waits for persistence before showing success.
- Legacy reference identifiers, declared ID and signature canvas are not represented as trusted digital-signature certificates in the adjusted execution screens/PDF.
- Regression coverage for stale approval, immutable execution, and deactivated/revoked invitations.

## Remaining release gates
- One canonical backend agreement identity across publishing requests and legacy records; transactionally enforce revision and identity bindings.
- Replace legacy direct Firestore signing with server-owned, verified execution; preserve old records without fabricating verification. The current changes retain compatibility with legacy signing, which is not canonical execution.
- Enforce actual invitation expiry using trusted server time (legacy invitation stores ISO strings); transactionally handle retries, stale writes, and idempotency.
- Limited pre-contract author identity access before full workspace activation; integrate the existing trusted verifier and private storage; archive final immutable PDF.
- Migration strategy, integration/emulator coverage and production configuration verification. Do not deploy rules or merge before review and CI.

## ASM-01B — canonical approval and limited agreement review
- Canonical verification now requires a matching persisted approval digest and a server-enforced signing window (default 14 days, 1–90 configurable on approval). A previously issued canonical approval without an expiry must be reopened and reapproved; no implicit grandfathered signing authority.
- Generic review stage changes cannot dispatch signatures. Material details edits invalidate approval and return to revision. Approved change decisions require a new revision.
- GET/POST /api/v1/publishing-requests/:id/agreement-review provide scoped pre-contract review for an invitation-linked verified Firebase UID with an explicit linked request, matching author identity and email, and linked/active account. No full author role is granted. Response is allowlisted; review acceptance is not a signature.
- Pending change requests block execution. Repeated identical reviews are idempotent; different reviews require optimistic revision matching.
- Trusted execution snapshots include the exact approved canonical payload and approval digest. Existing external signature-verifier requirement remains fail-closed; no simulated verifier was installed.
- Tests cover canonical tamper rejection, stage bypass, UID isolation, review binding and retry, pending changes, expiry, and archived payload.
- Remaining: connected Author Portal UI/client route, canonical/legacy migration and removal of direct legacy signature writes, provider signing integration, immutable PDF, explicit amendment lifecycle, production rules/deployment. Existing contracts with no expiry need a reviewed migration/reapproval process. Do not deploy or merge this draft yet.

## ASM-01C — connected review and signing authority cutover (draft)
- Added a limited agreement list API scoped to accepted-invitation UID accounts and explicitly linked requests; only current unexpired approved contracts are returned (50 linked requests maximum).
- Added a typed client adapter and connected commercial review screen, accessible in standalone portal before full activation and in active portal. Review is explicitly not a signature; only canonical commercial terms and standard terms reference are available until full legal document binding is implemented.
- Blocked direct legacy execution in both rules sets (including staff creation/transition), connected portal callbacks, and legacy author signature forms. Synthetic demo signing remains available. Existing signed records remain read-only; legacy draft review remains compatible.
- Production signing remains intentionally unavailable without trusted provider integration. No simulated provider, raw identity collection or fabricated signature is added. The canonical backend's existing verification endpoint is the sole execution authority for connected operations.
- Remaining release gates: invitation acceptance UX, full legal-clause snapshot and signer evidence binding, provider initiation/callback, project/request mapping and migration, immutable PDF/archive, emulator negative tests on new rules, full CI and deployment review. Do not merge/deploy this draft because connected legacy signing is intentionally disabled until the canonical signing path is ready.

## ASM-01D — execution archive and migration assessment (draft)
- Canonical verification creates a separate immutable execution archive and external reference uniqueness index atomically with request execution and audit. Archive is server-only and retains approved payload, digests and trusted verification evidence. Old archive remains after request revision reopening. Signed PDF is explicitly not archived; no placeholder is treated as signed evidence.
- Added staff-only read-only migration assessment API (up to 50 explicit IDs). It classifies legacy signed records as unverified, preserves closed records, identifies expired/missing approvals, and identifies previously verified canonical records that need archival reconciliation. No production data migration or automatic identity matching has run.
- Staff-only archive retrieval by canonical request and approved revision.
- Fixed outdated static rules test for server-only signing and added archive/migration/rollback regression coverage.
- Reconciled the latest main project UI changes into the development branch. No main modification.
- Release gate remains real trusted eSign provider and immutable signed PDF ingestion/storage, full legal document and invitation UX, legacy-to-canonical mapping, verified migration and deployment checks. This is a draft, not a deployable cutover.

## ASM-01E — legal text binding and invitation acceptance
- New canonical signature dispatch requires complete publisher-reviewed plain-text legal terms (100 chars minimum, 48 KB max). The server canonical payload version 1.1.0 includes exact normalized text, and the approval digest, author review and execution archive bind it. Older approvals without legal text must be reopened and reapproved. The external verifier must support the new schema before production use. No legal terms are generated automatically; counsel/publisher must validate text and consistency with commercial schedule.
- Connected admin can enter legal text before dispatch; author can read exact approved text before recording review acceptance. Review remains separate from signature.
- Standalone pre-contract author workspace accepts the existing single-use invitation via authenticated backend, with in-memory token and retry key only. Existing invitation issuance remains unchanged; coordinator shares credentials privately. No full portal privileges granted by the UI.
- Real provider integration, signed PDF ingestion/storage and production migration remain release blockers; no production write or deployment performed.

## ASM-01F — first-party electronic acceptance and PDF archive (draft)
- Explicit per-revision execution mode bound to canonical digest. External verifier is retained; local signing cannot masquerade as external verified eSign. The server must opt in with ASTRALINK_FIRST_PARTY_SIGNING_ENABLED=true and configured immutable private storage. Default is disabled.
- Verified invitation-linked author accepts current review, types exact approved name, and gives explicit consent. Authorized admin/owner countersigns independently. No OTP, government ID, certified signature or fabricated external purchase intent. Evidence includes UID, verified email, server timestamp, exact revision/digest and versioned consent text. Draw/upload not implemented yet.
- Execution is committed only after server-generated PDF has been written with immutable generation and SHA-256 checked. Archive stores separate signature evidence, exact contract and object metadata. Failed transaction leaves no executed status; content-addressed orphan files are inaccessible and require a reviewed cleanup policy.
- Author and staff can retrieve archived PDF via authenticated scoped API; digest verified on download. Signed first-party contracts cannot be reopened; separate amendment workflow remains a future task.
- Built-in renderer uses Latin/WinAnsi glyphs only and explicitly fails closed on unsupported scripts. Deployment can inject a reviewed Unicode renderer; Hindi/Marathi rendering is a release blocker. PDF is a record of typed consent, not a cryptographically signed PDF. External verifier flow still archives evidence metadata, not provider PDF.
- Tests cover disabled mode, author identity/consent, separate countersignature, storage integrity, retry, rollback, unauthorized download, immutable execution and unsupported script. No live data or production config modified. Deployment requires legal review, validated Unicode rendering, production storage IAM/retention configuration, reviewed migration mapping and end-to-end staging acceptance.

## ASM-01G — Unicode PDF and optional visual signature appearances (draft)
- Author and publisher can add a drawn/uploaded signature appearance using the existing signature pad. Typed legal name and explicit authenticated consent remain mandatory; marks do not constitute independent identity verification. Browser normalization converts local PNG/JPEG to a fixed 320x96 monochrome bitmap; server rejects invalid/blank/dense marks and binds a digest to signature evidence. Original image/metadata is not retained. Generic request projections hide the bitmap. Changed marks are not treated as idempotent retries.
- Latin renderer embeds supplemental marks as PDF bitmaps. New optional server Chromium renderer embeds explicitly configured local TrueType fonts, verifies Unicode codepoint coverage with fontconfig, and uses browser shaping for Devanagari. User text is escaped, scripts and network requests disabled, marks generated from bounded bits, two concurrent renderer slots. No fallback transliteration or silent dropped glyphs. Author PDF preflight runs outside the database transaction; revision/digest is rechecked before recording consent.
- Deployment: install root Playwright dependency and compatible Chromium (with sandbox support), fontconfig, trusted Noto Sans and Noto Sans Devanagari TTFs. Set ASTRALINK_AGREEMENT_PDF_RENDERER=chromium, ASTRALINK_AGREEMENT_LATIN_FONT_PATH and ASTRALINK_AGREEMENT_DEVANAGARI_FONT_PATH to absolute font paths. Existing first-party enable flag remains off by default. Default Latin renderer remains available. Do not disable browser sandbox in production.
- Browser test attempts actual Hindi/Marathi generation when Devanagari font is installed (otherwise explicitly skips). Run it with the two font paths in staging, and visually inspect conjuncts/line wrapping and signatures. Production IAM/retention, approved legal terms, real legacy migration, amendment flow and end-to-end activation remain release gates. No production enablement or merge.

## ASM-01 final acceptance audit — 2026-12-08
Audited head 8d798ae82ab42302edd3e186debb23623cc2bd9c, CI run 48064136746: 205/205 unit tests, 8/8 static rules tests, 44 browser tests passed and one skipped (Unicode PDF), root npm audit reported zero vulnerabilities, both builds and emulator job passed. Green CI did not establish real signing/storage integration or Unicode rendering.

Audit remediation: require CI Devanagari fonts and actual PDF extraction/font checks; add isolated emulator integration through invitation, author review, dual consent, immutable PDF, deny cross-account/direct storage/Firestore access, retry and reopen denial; reject first-party approval without canonical author profile. Re-run all CI on audit commit. No production records touched.

Release decision: NO-GO for production cutover until latest CI passes (including Unicode without skip), rendered Hindi/Marathi visually reviewed, authorized migration mapping reconciled in staging, production backend and bucket configured with approved IAM/retention, authorized signatories/terms/legal review confirmed, external provider policy explicitly decided, and end-to-end online payment/activation tested. The repository's default persistence bootstrap is emulator-only; production credentials/project IDs must not be supplied to that bootstrap. Phase 2 design may proceed on a separate development branch, but cannot be called released. No fake production config, live data migration or merge performed.
