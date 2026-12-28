# Astralink implementation tracker

| Area | Implemented and exercised | Before hosted or production acceptance |
| --- | --- | --- |
| Website intake and status | Verified-account plans, optional genre, book and contact details, canonical retries, owner-scoped request status and Author Portal handoff. The paired Firebase test executes the Website client source over HTTP against Admin. | Deploy to approved staging origins and test real staging Firebase sign-in. |
| Agreements and CRM | Publisher-first and author signing, consent, invitation delivery state and fallback, CRM mapping and private immutable PDF. The isolated online and offline journeys exercise the actual API. | Approve templates, consent, retention and any post-execution amendment/cancellation procedure. Verify real mailbox delivery and private files on staging. |
| Zoho Payments | Staging-only sandbox OAuth and checkout. Full balance, selected installment and partial amount, reservation recovery, capture verification, signed webhook acceptance, test history and one-time settlement. Confirmed expiry permits a new attempt. Matched refunds hold the ledger for review. | Approve sandbox accounts and keys, exercise the actual provider and HTTPS webhook delivery. Complete unattended reconciliation and reversal workflows before authorizing live account binding or collection. |
| Offline activation | An authorized staff workflow records the approved offline payment arrangement and checks the executed agreement. Tested without an online gateway. | Verify the approved business policy and staffed workflow in staging. |
| Online activation and PPMS | Atomic promotion of the same finance-only project and book, using a full live-settlement ledger. Synthetic tests cover rollback, replay, concurrent activation, partial payment and sandbox denial. Existing PPMS workflow and permissions remain in place. | Configure an approved live evidence adapter and account binding under a separate owner decision. Exercise downstream operations on isolated staging. |
| Zoho Books and GST | Read-only invoice evidence checks preserve the signed payable amount. Reconciliation rejects sandbox evidence and mismatched invoices drop out of the approved projection. Demo GST, quotation, proforma, document and report tests exercise existing tooling. | Obtain accountant decisions, configure approved profiles and Books mapping, complete issuance, document access, refund and credit-note reconciliation, and statutory reporting. |
| Release and migration | Synthetic client bundles, preflight, private rule checks and read-only migration assessment. Deployment and rollback procedures are documented. | Stage with reviewed configurations, review the exact migration inventory, test backup and restore, and collect release approval. |

## Local validation

| Workstream | Evidence |
| --- | --- |
| Admin application | Locked installs, lint, TypeScript, 262 unit tests and 8 static security-rule tests. Admin, Author, isolated staging, offline and both synthetic Netlify targets built locally. |
| Unified Account handoff | Mounted Author build and 15 focused Author workflow and portal tests passed locally, including authorization and the minimal access projection. The mounted portal linked to Main sign-in in Chromium. Hosted session sharing and provider connections remain unverified. No deployment. |
| Admin browser | 55 checks on Chromium with the required Unicode PDF test. Includes agreement lifecycle, mobile layouts, the sandbox widget boundary and PPMS workflows. |
| Paired Firebase | 13 Admin Auth/Firestore/Storage tests using candidate rules, the exact Website client source and mocked external payment and email providers. Includes cross-author access, concurrent payment recovery, exact amounts, webhook replay, private PDFs, a read-only migration dry run, offline activation and sandbox activation denial. |
| Website | Locked install, lint, TypeScript and 158 source unit tests in normal and isolated modes. Normal and opted-in staging bundles built. Desktop and mobile homepage smoke checks and 10 catalogue review tests passed. |
| Website emulator | Current and combined rule checks passed (274 and 289 checks in their respective emulator runs). Durable customer identity, durable checkout and actual catalogue HTTP passed. |
| Commerce | Sandbox Postgres and Redis bootstrapped locally. Seventeen Medusa unit tests, TypeScript, backend build, fixture migrations, 12 HTTP boundary checks, two-user customer identity isolation and catalogue channel and pricing checks passed. |
| Staging transport | Both local preflight commands validated synthetic configuration. The hosted probe and real staging acceptance require the actual staging platform and provider inputs. |
| Dependency audit | Admin application, Admin backend and Website root audits report zero npm advisories after remediation. Commerce still has one high-severity transitive `tar` finding. The standard Commerce audit reports 62 moderate entries, and the project's `--legacy-peer-deps` resolution reports five. Both report zero critical entries. |
| Tracked and historical credentials | Fully redacted Gitleaks scans found the same two Admin and four Website detections as the baselines. They are Firebase Web configuration and synthetic fixtures. No identified private credential was printed or committed. |

GitHub baseline runs were [Admin 48295273146](https://github.com/isrmayank/ASTRALINK-ADMIN-30/actions/runs/48295273146) and [Website 48109361674](https://github.com/isrmayank/ASTRALINK-MAIN-30/actions/runs/48109361674). The baseline drafts remain #14 and #13. This work targets their development branches from new review branches.

**Release assessment.** Ready for owner code review. Hosted staging has no acceptance evidence yet. Production release remains blocked on configured infrastructure, legal and accounting approvals, provider acceptance, live-payment authorization, remaining accounting and reconciliation work, and a reviewed deployment and rollback rehearsal.

## Batched follow-up (review candidate)
Added read-only signed-ledger GST calculation review and explicit sandbox financial labels, plus one PR-based full CI per feature update instead of duplicate push and PR workflows. Invoice issuance, accounting approval, actual provider acceptance and hosted release gates remain open. The new tests require fresh CI evidence.

## Batched financial documents follow-up
Implemented internal immutable tax review, credit-note review requests linked to verified full refund records, strengthened refund evidence and author-scoped downloadable payment acknowledgments. New signed-contract stamps apply only to new ledger records; historical records need authorized reconciliation. Actual GST invoice/receipt voucher/credit note issuance, partial-refund automation and issued invoice PDF access are still blocked by accounting decisions and real provider evidence. New CI must be verified.

## Financial review management follow-up
Added staff-only saved review history and a read-only Books invoice evidence matching boundary. Matching is possible with an injected trusted provider and a separately approved private mapping only; no live adapter, approval route or issuance is enabled. Actual hosted acceptance and accounting decisions remain release gates. Test results for the new commit must be verified in CI.

## Credential-independent final review batch
Added isolated India Books read adapter and regression tests, expanded the existing real Firebase emulator financial journey (review save/replay, author-only acknowledgment, staff-only review history, correction visibility, private collections and sandbox exclusion), and suppressed stale invoice references during reconciliation. Added owner release checklist. Adapter remains disconnected; actual Books and Payments OAuth, statutory issuance, hosted acceptance, Medusa dependency remediation, migration/restore and release approvals are still outstanding. CI results for this candidate remain to be verified.

## Final CI regression correction
Run 48318927994: 271/271 unit, 55/55 browser and 8/8 static security checks passed; emulator failed at a newly added cross-author check (expected 403, got 401). The reused authorB fixture had already been disabled earlier in the suite. Retain the disabled-account 401 check and independently exercise list/detail denial with a fresh authenticated outsider expecting FORBIDDEN/403. No authorization policy or test coverage weakened. Fresh full CI required.

Website candidate fd17bc63d80872d3bf2a905a0c46f6ed15e06a1d still matches the Admin client fixture exactly. Its locked Medusa dependency tree contains @mapbox/node-pre-gyp 2.0.3 requiring tar ^7.4.0 and tar 7.5.24. GHSA-7c32-79xj-j3jp is fixed in tar 8.0.2; the declared parent range excludes it. Do not force a major override without a supported resolution and locked install/runtime/audit evidence. Commerce production security gate remains open.


## Dedicated Account and Author Portal refinement

Local validation passed for Main and Author builds, the mounted Author build, Main typechecking, and the preview routing check. Main unit tests passed 190/190 and the focused Author, agreement, payment, and design-system suite passed 25/25. The desktop and mobile Author browser tests exercised navigation, the six book sections, and masked payout details. A local customer browser smoke test exercised sign-in, order filters, issued invoices, and profile draft retention at 320 px. Browser checks used isolated fixtures. No hosted rollout was performed.

## F06 publishing journey verification

Local verification of `42718e4` passed on Node 24.24.0 with the locked workspace dependencies. Main, Admin and the mounted Author Portal built successfully. Main and Admin/Author TypeScript checks passed. The focused Main suite passed 50/50, the Admin suite passed 32/32, and the isolated Firebase publishing integration passed 11/11. The integration covered agreement and invitation handling, workspace activation, offline partial payment records, outstanding balances and invoice review. It used a demo project and synthetic provider responses.

Chromium checks at 1440 px and 390 px passed for Main (4 scenarios), Admin (6 tests) and Author (5 tests). They covered plan selection, unified email sign-in, draft ownership and resume, the four agreement sections, customization, invitations, signing, finance navigation and pending sandbox payment confirmation. The verification workflow now builds the synthetic previews that the Playwright server requires.

Both attempts of GitHub Actions run `48985181010` failed before runner assignment and recorded zero steps. The runner diagnostic was unavailable. The three most recent `main` commits each started a Firebase App Hosting rollout within three seconds of the commit timestamp. PR #15 is held for production rollout authorization. All verification ran locally.

## PR #16 publishing verification

The Node 24 verification passed after correcting the shared agreement terms import for native ESM. Main and Admin/Author typechecks and Main, Admin, mounted Author Portal and isolated canonical staging builds passed. Targeted Main tests passed 58/58 and Admin tests passed 46/46 across the runbook, identity/activation and revision suites. The demo Firebase publishing suite passed 11/11, and the canonical handoff also passed with the current Main client. Chromium passed six Main scenarios, five Admin tests and five Author tests.

See the [publishing verification runbook](../main/docs/PUBLISHING_JOURNEY_FINAL_VERIFICATION.md) for coverage and the remaining hosted staging and production release gates. The current main base triggered a Firebase App Hosting rollout. This verification ran locally.

## Phase 2: Publishing onboarding, agreements & registration polish

Completed UI/UX refinements across Main and Author Portal while preserving the approved U01 visual system, Astralink brand tokens (`#0A2A66`, `#CE6C2F`, `#AD5528`, `#E99E65`, `#53647C`), looping `AstralinkLoader` sign-in animation without visible loading text, backend contracts, legal terms, authorization gates, payment verification, and zero-due internal test safeguards:

- Removed Confirm Password from email and mobile registration in Main (`AuthModal.tsx`), preserving the single Password input, 44px show/hide toggle, and 6-character minimum validation.
- Refined Main and Author Portal onboarding inputs with client-side profile prefill (where already available on the signed-in profile), working-title helper text, searchable Indian language suggestions, 16px mobile inputs, upfront no-payment reassurance, and **Send for review** submission copy.
- Unified four-section agreement headings (**Your publishing plan**, **Publishing terms**, **Changes to your plan**, **Changes to your agreement**), serif legal reading measure (`max-w-[68ch]`, `leading-[1.85]`), hairline comment thread styling (no thick left borders or static pills), clear unsent draft vs. submitted note separation with safe carry-forward into **Request changes** without duplicate submissions, pre-filled signer legal name, optional Government ID framing, **Download signed agreement** primary CTA, and conditional **Complete profile** gating.
- Deferred unsupported backend features (invitation-link auto-claim, profile write-back synchronization, server draft persistence) to the backend phase.

## U02-B: Author Dashboard, Adaptive Sidebar & Portal Header Visual Redesign

Completed the visual redesign of the Author Portal Dashboard, Adaptive Sidebar, and Portal Header while preserving U01/U02-A refinements, Astralink brand tokens (`#0A2A66`, `#CE6C2F`, `#AD5528`, `#E99E65`, `#53647C`, `#F5F8FC`), looping `AstralinkLoader` without visible loading text, and all backend/payment/agreement/activation boundaries:

- **Greeting:** Centered personalized time-based greeting (`PortalDashboardHome.tsx`) with original morning, afternoon, and evening SVG emblems, subtle literary quote, and generous whitespace without unnecessary boxes or borders.
- **Next Required Action:** Elevated focal spotlight card with subtle top accent rule, clear plain-language description from verified records, and a single primary Astralink Navy CTA.
- **My Books:** Book-centric responsive card grid with refined physical book-cover styling (`PortalBookCover.tsx` spine detail and elevation), unboxed plan/stage metadata, clearly visible pending author actions, and a minimal six-stage `SegmentedProgress` bar.
- **Account Summary:** Compact 3-column hairline-divided summary band placed directly below My Books showing verified **Outstanding payments**, **Verified royalty earnings**, and **Available documents** with tabular numerals and direct navigation.
- **Upcoming Actions:** Clean single-surface interactive task list replacing stacked boxed buttons.
- **Adaptive Sidebar & Portal Header:** Refined collapsed (60px) and expanded (236px) rail alignment (`PortalAdaptiveSidebar.tsx`, `workspace.css`) with zero layout shift on hover expansion, unified 19px icon alignment, inset copper active indicator, prominent `My Profile` footer item with unobtrusive `Pin`/`Unpin` and `Focus mode` controls, cohesive rounded-full header controls flush with the dashboard grid, and a clean top-indicator mobile bottom bar.
- **Verification:** Passed `apps/admin/tests/authorPortalPhases.test.ts` (including the Strict No Vibe-Coded Text audit covering `PortalDashboardHome.tsx`), `npm run build:author`, and headless Chromium desktop (1440×900 collapsed & hover-expanded) and mobile (390×844) visual/layout assertions with before-and-after screenshot inspection.

## Unified customer identity and offline author linking · 2026-12-14

- Author and non-staff Admin entry points use Main My Account. The integrated preview uses the mounted routes. For standalone builds set VITE_ASTRALINK_MAIN_ORIGIN to Main's HTTPS origin. No customer Google sign-in is offered on an independent Author host.
- Authors → Users & access searches the staff directory. Open an author or finish offline registration, issue an invitation and privately share its ID and code. This action does not deliver mail. The user signs in with the invited verified email and chooses My Account → Link an author invitation. Only the authenticated profile endpoint can unlock author navigation. Linking alone does not approve payments or activate publishing.
- Local verification used a cached workspace refreshed with the affected sources from PR #29 at 212de22. TypeScript passed in Main and Admin. Main, Admin and mounted Author Vite builds passed with bundle size warnings. 209 Main unit tests and 29 focused Admin tests passed. Three signed-out Chromium checks passed using locally routed build assets at 390 and 1366 px. They covered a legacy project link, the mounted agreement page and the Admin portal hash.
- No deployment or live changes. Hosted Firebase sessions, staff permissions, invitation delivery and real cross-app activation remain unverified. Configure the publishing API for both bundles and verify with synthetic users before release.

## Buyer workspace and bookstore support · 2026-12-14

- Main and the mounted Bookstore share UID-scoped wishlists and bags. The first signed-in session imports guest selections. The Main API applies changes to Firebase Admin collections account_shopping, buyer_support and buyer_support_requests. No client Firestore permissions are required for these collections. Medusa still validates catalogue items, quantities and prices.
- Go to My Account → Support or open a bookstore order and select Get help with this order. Staff use Admin → Support → Buyer requests. Only verified active administrators can read or answer the staff inbox. Use Refresh for new replies. Author project support remains available separately.
- Serve /api/account/* from Main for the mounted applications. For an independent Admin host configure a same-origin proxy to Main for that prefix. Keep the Firebase project and database aligned. No gateway activation or deployment was performed.
- Local verification on a cached workspace refreshed for the touched files at a8ae04c passed Main, Admin, mounted Author and Bookstore builds, all three TS checks, 213 Main unit tests, 38 Bookstore unit tests and 40 targeted Admin tests. Chromium at widths 390 and 1366 used synthetic auth and API responses to check shopping, partial order outages and a support conversation through closure. The router tests used an in-memory database. Hosted Firebase, two real devices, Medusa stock and live staff access remain unverified.

## Phase 03 · Publishing request, agreement and settlement

- Keep explicit plan selection separate from mismatched saved drafts. Link My Account cards to the matching review or signed agreement payment summary. Only records returned for the signed-in author can be selected.
- Prefer the signed ledger over individual receipts and show the remaining dated instalment. A paid agreement still requires separate workspace entitlement.
- After staff Zoho verification or Books reconciliation commits, attempt first activation for an invitation-linked account with a fully balanced live gateway settlement. The existing promotion transaction checks the exact signed agreement and project again. Access failures return a staff review notice without changing the receipt. Manual offline arrangements and test flows stay separate.
- Local cached workspace refreshed against e17ff0f for changed files. Main, mounted Author and Admin builds, both TypeScript checks, 221 Main unit tests and 52 targeted Admin tests passed. The final instalment route used simulated Zoho evidence and transactional in-memory storage. Chromium checked signed-out redirects at 390 and 1366 px including the payment return URL. Live credentials, hosted sign-in and end-to-end provider settlement remain unverified. No deployment or gateway configuration change.

## Phase 04 · Author setup, My Books and production progress

- Count contact and payout sections for onboarding. Retain the optional media flags and independent bank verification. My Account prompts an activated author to review missing details and refreshes the workspace after saving.
- Search owned titles and open the pending section from Needs your review. Use one shared PPMS projection in the book directory, project detail and My Account. Skip non-required steps and link pending proof decisions to the scoped record. Completion alone does not establish publication.
- Local cached workspace with changed files checked against 10ffd07. Main, Admin and mounted Author builds, two TypeScript checks, 223 Main unit tests and 27 focused Admin tests passed. Chromium at 390 and 1366 px with synthetic fixtures checked the overview, milestone expansion, scoped proof link and opening the payout form. No hosted Firebase or real payout changes. Existing reminders were not migrated.

## Phase 05 · Combined account and author verification (14 December 2026)

- Shared the installment calculation, linked payment acknowledgments and issued invoices, added document search and grouped published royalty statements by project. Payment and reversal events use the recipient field required by the existing notification feed. Tested that another author cannot read or mark an alert. Existing stored alerts were not migrated.
- Kept verification email calls blocked in synthetic previews. Moved the unreferenced Admin symbol out of the excluded attachment directory. Updated regression assertions for six sections covering nine modules, publishing plans, author changes and signing.
- Local Node 24 verification against the combined stack through 10d0c0a plus these fixes passed. Main 251, Admin 339 and Bookstore 38 tests. Firestore rules 8 and isolated Firebase Auth, Firestore and Storage integration 13. Main, Admin/Author and Bookstore type checks passed. Main, Admin, mounted Author and Bookstore builds passed. Synthetic Chromium at 390 and 1440 px passed 9 agreement, portal and finance tests.
- GitHub run 49317349430 failed twice before any recorded steps and returned no job logs. Local verification used the lockfiles and GitHub blob-checked app sources. The browser run used a local Chromium executable and prebuilt synthetic fixtures. No hosted Firebase verification, real transactions, deployment or release approval.

## Phase 07 · Admin persistence · 2026-12-15

Based on a1d96bf. Local Node 24 typecheck, Admin and Author Vite builds and both isolated preview builds passed. 351 tests passed across tests/*.test.ts and firestore.rules.test.ts. 11 focused Chromium checks passed for support resolution, book production, author finance, invitations and agreement fixtures. The full browser suite was not rerun.

The isolated Admin persistence test passed against firebase.41a.json with the demo project. Run scripts/verify-admin-persistence.mjs with node --test in a fresh Auth, Firestore and Storage emulator session using the same environment as verify-publishing-emulators.mjs. It exercises create/edit, fresh sign-in, server reads, duplicate ticket creation, stale reply rejection and revoked staff access. No hosted data or provider transactions were used.

Before release, verify the approved HTTPS publishing origin and Firebase project/database in both builds. On staging, check CRM, support and agreement settings across two authenticated sessions. Review the remaining optimistic project, agreement revision, distribution and royalty editors separately. Temporary development API records and offline demo changes are not production saves. No deployment or rules changes.

### Phase 07 follow-up · Projects, distribution and royalties · 2026-12-15

Connected projects wait for production data. Catalogue entries now survive workspace reloads. Book pricing, channels and listing drafts use revision-checked staff API storage. Saving a listing does not send data to a marketplace. Admin royalties send commands to the verified publishing server, which recomputes amounts, checks revisions and records manual settlement events. No bank transfer is initiated.

- Node 24 typecheck, Admin and Author production builds, both synthetic builds passed.
- 354 tests passed across tests/*.test.ts and firestore.rules.test.ts. 14 targeted browser tests passed, including 390px and 1440px production and approval flows.
- 14 Firebase emulator checks passed across verify-admin-persistence.mjs and verify-publishing-emulators.mjs. The first test writes CRM, project, print, listing and royalty records with synthetic accounts, then signs back in and reads from the server. It checks conflicting revisions and loss of staff access. Emulator configuration uses candidate rules.
- No rules changed or deployed. Before rollout, package the shared royalty model and its TypeScript dependencies with the Node 24 publishing service. Verify both API routes against the same staging Firebase project and database as Admin. Development preview storage is separate. Authorize live operations separately.
- The manual royalty command path reads statement and settlement history in pages and fails closed above 5,000 rows per collection. Review read cost and indexed uniqueness checks before scaling. Hosted two-session checks and external distribution are outstanding.

## Phase 08 · Website intake through manuscript approval

- Added an isolated journey test using the website API handler, CRM preparation, invitation acceptance, publisher and author signatures, internal ₹0 settlement, a fresh role lookup, manuscript review and author milestone readback. The test also checks duplicate requests, early settlement rejection and access by an unrelated account.
- Include shared agreement milestone classes in Admin and Author styles. Use the shared sidebar dock in Bookstore Manager and wrap its controls at narrow widths. Check navigation names independently of task badges and validate current dashboard and royalty sections.
- Local verification on a cached checkout refreshed for changed sources against #36 at 91c0d0b. Admin TypeScript, synthetic Admin and Author builds, 66 targeted Node tests and 17 focused Chromium tests passed. The initial broader run included a stale agreement fixture and skipped one offline artifact check. There is no final full-suite result.
- Synthetic authentication, private storage and in-memory transactions only. No hosted Firebase reads or writes, deployment or live collection. A hosted two-session journey and publication through royalty settlement still need verification.

### Phase 08 · Internal test publication

- Continued the same ₹0 website request through editing, proofreading, design, draft and cover approvals, two synthetic ISBN allotments, author proof, final files, printing and simulated publication. Reopened author state showed all required milestones complete and one test notification.
- PPMS accepts an internal settlement only in an explicitly enabled nonproduction environment. It rechecks the archived signed agreement, project binding, ledger, settlement and Admin switch. Commercial readiness stays separate. Internal projects cannot save external store links through the production panel.
- 71 focused Node tests passed locally, including disabled test mode, production rejection, changed settlement revision, premature publication, duplicate requests, cross-account access and unchanged ledger. Synthetic in-memory storage and identities only. No real ISBN, printing, distribution, deployment or live Firebase changes. Hosted verification and royalty settlement remain outstanding.

## Phase 09C · Razorpay test invoice

Staging-only invoice reconciliation and an optional signed-agreement test balance are documented in [Razorpay webhook setup](docs/RAZORPAY_TEST_WEBHOOK.md). Local verification on Node 24 passed Admin typecheck, both Vite builds and 350 Admin and HTTP tests with synthetic provider responses. The initial local run passed 349 and failed one asset check. A separate run without the local-only AI Studio SVG absent from the PR base passed all 350. HTTP smoke coverage used the available firebase-admin 14.5.1 dependency, not a hosted database. No deployment or real webhook delivery has been verified. The staging URL, secret injection and agreement binding remain pending.

Dedicated Cloud Run test receiver added with isolated packaging and staging-only target checks. 352 local tests passed in the same clean copy including duplicate paid delivery and startup guard coverage. Packaged module imported with the available Admin SDK. Container build, hosted staging setup and dashboard delivery remain unverified.

## Phase 09E · Agreement-scoped Razorpay test checkout

Hosted evidence provided by the operator on 15 December 2026 shows that one INR 10,000 sandbox invoice reached paid with zero due in both Razorpay and Firestore after two INR 5,000 installments. One matching webhook receipt was found. This verifies that invoice only.

The staging payment summary may expose the test invoice checkout URL only to its verified, explicitly mapped agreement holder while a balance remains. The URL is taken from the authenticated test API response and kept out of the stored balance. Finance staff see amounts only. Use an unpaid test invoice and the matching synthetic signed agreement ID and revision described in the sandbox setup guide to exercise the hosted flow. A settled test invoice never grants portal access.

Local checks passed 239 Main tests and 8 focused backend tests, Main and Admin TypeScript, and Vite builds for Main, Admin and Author. The new UI and staging payment summary have not been deployed or verified with a hosted account.

## Phase 09E · Signed staging checkout and test workspace

Added a separate opt-in journey for one fresh staging UID. Synthetic verification covered website intake, invitation, signed archive, an INR 18,500 test invoice with INR 5,000 and INR 13,500 installments, rejection of missing proof and a second user, replay handling, timeout protection, and authenticated workspace readback. The activation requires an explicit action. No commercial settlement is posted.

Main passed 240 tests, typecheck and Vite build. Admin passed 36 targeted tests with simulated provider and database, including local HTTP tests using available firebase-admin 14.5.1. A local Chromium control-flow smoke check passed at widths 390 and 1366 with stubbed API responses. No hosted login, Razorpay call, deployment or migration was performed for this change. See the new author section of RAZORPAY_TEST_WEBHOOK.md.


## 2026-12-15 • Integrated Phase 07–09 sandbox review

Combined #36 through #41. Main and the staging publishing server keep Zoho on hold. Use disabled for legacy gatewayMode. The existing receiver alone cannot host publishing requests. The test workspace action now waits for the matching signed payment event and verifies it again on activation. A mismatched provider response cannot replace the cached checkout URL.

Local verification with available dependencies (server used Main's firebase-admin) passed 351 Admin, 3 receiver, 241 Main and 38 Bookstore unit checks. Main, Admin, Author and Bookstore built successfully. The canonical staging website compiled with synthetic public configuration. Synthetic Chromium checks at 390 and 1366 pixels covered both normal and delayed confirmation. No hosted staging checkout, deployment, live collection, or production data changes. Verify the isolated Firebase Web app, Auth, private bucket, separate HTTPS origins, reviewed signing settings and test UID before the hosted run.

## Shared Blaze project sandbox • 2026-12-15

Run bash apps/admin/scripts/prepare-shared-sandbox.sh in Cloud Shell to provision or verify the named sandbox database and private bucket only. New objects have a one-hour minimum retention. No IAM, traffic, authentication or production configuration changes are made by this script.

For shared mode use spartan-monument-v7cdj for both project IDs, number 709922153883, astralink-sandbox for databaseId and firestoreDatabaseId, and spartan-monument-v7cdj-sandbox for privateBucket and storageBucket. Keep gatewayMode disabled, emailMode manual_draft and ALLOW_LIVE_PAYMENTS=false. Set ASTRALINK_DATABASE_ID and ASTRALINK_PRIVATE_BUCKET explicitly on the publishing server. ASTRALINK_SANDBOX_UIDS is a server-only comma-separated allowlist of dedicated synthetic Firebase Auth users including RAZORPAY_TEST_AUTHOR_UID. Auth is shared, so this API restriction does not isolate direct Firebase access. Before hosted use verify database-specific rules, IAM limited to sandbox resources, and production access restrictions for those users. Use dedicated HTTPS origins and static staging builds only. Never attach the production Main API to staging. Keep the old receiver serving until a new revision has passed testing. Historical webhook records are not migrated.

Local tests passed 352 Admin, 4 receiver, 242 Main. Built all three staging clients using synthetic settings, checked the production database ID was absent and loaded the receiver package using Main's installed Firebase Admin dependency. Cloud Shell provisioning tested with mocks only. No cloud changes or live payments.

### Phase 09B — Cloud Run staging ingress (not deployed)

- Local staging remains on loopback. For a dedicated Cloud Run service only, set ASTRALINK_STAGING_INGRESS=cloud-run on astralink-publishing-staging in asia-east1, with apiUrl https://astralink-publishing-staging-709922153883.asia-east1.run.app. Use the platform PORT and revision metadata. Keep the existing reviewed staging config, private sandbox bucket, distinct client origins, disabled gateway, manual drafts and live payment prohibition.
- Use only the two generated Phase 09 synthetic UIDs in ASTRALINK_SANDBOX_UIDS. Set RAZORPAY_TEST_AUTHOR_UID to the author. Keep credentials outside Git. No staff permissions are granted by the allowlist. Keep signing off until the legal digest is approved.
- Node 24 local check of staging-runtime.mjs syntax passed and agreementReleasePreflight.test.ts passed 5/5. No hosted startup or checkout claimed. Owner reported anonymous 403, a sandbox-only conditional datastore.user binding for the receiver, and a partial signed-in log with admins and razorpay_test_paid 403. Both roles' complete results, API authorization, reviewed assets, Chromium sandbox, dedicated service IAM and hosted /healthz remain unverified.

### Phase 09B — staging assets and Chromium preflight

- Run node scripts/prepare-staging-draft.mjs from apps/admin. It creates a private local draft under ~/.astralink-test/staging only if absent. The three client service names are proposed origins. Verify all four origins before hosting. Supply publisher-reviewed catalog and agreement files, their approved SHA-256 values and licensed TrueType fonts. The draft leaves signing off and approval digests empty. Never package the parent directory containing test credentials.
- The PDF renderer now honors staging's Chromium sandbox option. Startup requires an offline Chromium PDF probe before storage initialization and invoice sync. The runtime needs Playwright, Chromium and fontconfig in addition to the nested Firebase dependencies.
- Node 24 syntax checks passed, 2/2 focused tests passed, draft create/re-run preserved mode 0600. Local offline PDF probe passed with existing Playwright and an explicitly supplied @sparticuz/chromium binary after the system Chromium wrapper lacked its executable. This does not attest OS isolation or verify the hosted runtime, fonts or agreement rendering. No deployment or signing approval.

### Phase 09B — isolated runtime packaging

- From apps/admin run `ctx=$(node scripts/prepare-staging-image.mjs)`, then `docker build -t astralink-staging-probe "$ctx"` and `docker run --rm --network none astralink-staging-probe node scripts/check-staging-image.mjs`. Do not disable sandboxing on failure. No credentials, account directory, agreement files or cloud service are required by this probe.
- Node 24 runs as the node user. The server uses its nested lock. Browser dependencies use the root lock's Playwright and playwright-core pins. Both installs skip npm lifecycle scripts. Chromium is installed explicitly. Use /usr/share/fonts/truetype/noto/NotoSans-Regular.ttf and /usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf for the proposed container paths after verifying glyph coverage. Keep reviewed config, catalog and agreement files outside the build context.
- Local Node 24 checks passed for context generation, exclusions, npm dry-run, preinstalled Firebase Admin 14.6.0 imports, runtime imports and two font samples. No Docker on the executor. Offline npm cache lacked the Playwright archive. The actual container build, bundled browser probe, asset approvals and hosted verification are pending.

### Phase 09B — Astralink Internal Test (paid staging only)

- Cloud Shell evidence for 81beda3: image built, Firebase imports and font samples passed. Default Docker sandbox failed. The hash-checked Playwright seccomp profile and non-root offline container passed the blank PDF probe. This does not verify hosted Chromium.
- Run bash scripts/probe-paid-staging.sh from apps/admin to check the bilingual synthetic PDF with that cached image. The opt-in scripts/prepare-staging-image.mjs --paid-test context contains only synthetic assets at /app/staging-test. The regular context omits them. Proposed origins must be checked before hosting. No credentials are packaged. No change to the pinned invoice, live services or legacy gateway.
- Separate astralink_razorpay_test_v1 from the zero-due plan. The approved simulation specifies ₹1,000 total, ₹300 then ₹700 and five simulated copies. The schedule is fixed in the agreement. Provider partial payment amounts are observed, not restricted by the checkout. The author must explicitly activate after full payment and signed event verification.
- Local Node 24 tests passed 6/6 across paid-staging.test.mjs and phase08Journey.test.ts with synthetic signatures, in-memory storage and mock provider. Local standalone renderer with an explicit Chromium binary generated a 42,109-byte sample. Extracted Hindi title, disclaimer, both amounts and copies checked. No hosted signature, provider delivery, actual payment, or deployment. Signing remains off pending staging readiness and separate approval.

### Phase 09B — hosted compatibility check

- Owner confirmed the 98dee89 Cloud Shell probe passed with a 42,109-byte synthetic bilingual PDF. This verifies the separate local seccomp profile only.
- From apps/admin, bash scripts/probe-hosted-pdf.sh --run-once prepares the opt-in staging image in asia-east1, stores it in the astralink-staging Artifact Registry repository and creates a single Cloud Run Job under a dedicated service identity. The script grants no roles and supplies no secret or user data. The job overrides the API command to run only the PDF check. A sandbox failure blocks deployment. No fallback to an unsandboxed browser.
- The repository, image, service account and job persist for review. Storage and compute may incur charges. No service routing changes. Local verification included bash syntax and five stubbed CLI paths (success, existing job, failed job, pre-existing service account, missing digest). The hosted job has not yet been verified.

### Phase 09B — non-root image build correction

- The owner's hosted probe stopped at the Docker dependency check before upload or job creation. The original ten-line tail omitted the underlying exception. Reproduced a permission defect with umask 077. Code directories were mode 0700 before root-owned COPY and the generated package manifest was 0600.
- Normalize the allowlisted application directories and files only. Keep the context and paid-test asset directory private (0700) and synthetic files 0600. On failure the probe now prints the last 80 build lines and stops.
- Node 24 passed both mode regression tests for regular and paid contexts, the offline dependency/font check with local installed dependencies, bash syntax and a stubbed build failure check (error visible, no cloud writes). Docker rebuild and hosted job await Cloud Shell verification.

### Phase 09B — private API bootstrap

- Owner Cloud Shell confirmed PDF job astralink-pdf-probe-98dee89-wkxx5 completed 1/1 on image digest sha256:71edc2a30827ee45506ebe284e41df2e96e8d9650ba47d98cc423b3d89853d56. No API service was created by the job.
- python3 scripts/deploy-private-staging.py --create-private uses that immutable image. Before creation it checks the author's and staff member's synthetic logins and cross-user Firestore denial. It creates the astralink-api-staging identity, a custom role containing only datastore.entities.get and storage.buckets.get and a conditional grant limited to the sandbox database and bucket. Cloud Run creation uses a private Gen2 service, zero minimum and one maximum instance. No update to existing services. The service, identity and role persist. No payment keys, Firebase Auth admin grant, signing or live payment collection.
- Five local stub scenarios passed (success, existing public service, unexpected role, cross-user read, unexpected public health). The Node staging validator accepted the generated environment. The actual private deployment and hosted checks are pending. Private origin checks use authenticated requests and are not browser acceptance. Before browser integration review API user verification privileges and sandbox-only writes separately.

### Phase 09B — private endpoint diagnostics

- Owner confirmed both synthetic sign-ins and cross-user document denials. IAM role, service identity and conditional policy commands completed. Service creation operation reported completion. The first anonymous health check returned 404 before authenticated probes ran. Private API health remains unverified.
- Use python3 scripts/deploy-private-staging.py --verify-only. An absent service stops without IAM or deployment operations. Compare the service-reported URI and the configured hostname with anonymous and authenticated requests. Require successful staging health, a Firebase-specific rejection of the missing token and origin checks. A 404 is inconclusive. Five local mocked cases passed (healthy, 404, service missing, public response, proxy-only denial).

### Phase 09B — isolate the health route from plan access checks

- Owner reported ready revision astralink-publishing-staging-00001-2tj. Both hosts returned 404 on /healthz with and without a Cloud Run identity. The plans route returned anonymous 403 and authenticated 401 UNAUTHENTICATED without a Firebase token. Cause of health 404 remains unconfirmed.
- Use python3 scripts/deploy-private-staging.py --check-plans on the existing snapshot. It obtains short-lived tokens for the two existing test identities, checks plan isolation and CORS independently of health, and never enters the creation path. A missing health endpoint still fails verification. The new GET /api/v1/staging/health alias is staging-only and requires a future image rollout. Do not rely on its presence on the current revision.
- Two local HTTP tests passed and nine mocked verifier scenarios passed. No IAM changes or rollout. Hosted user verification is pending. Firebase revocation checks may require permissions outside the existing read-only grant.

### Phase 09B — distinguish authentication infrastructure failures

- The owner observed staging-origin acceptance and production-origin rejection on both service URLs. Both synthetic users received INVALID_TOKEN. Health remains unverified. The current bootstrap role does not include firebaseauth.users.get. This is a hypothesis pending effective permissions and audit evidence.
- Run bash scripts/check-staging-auth.sh for revision 00001-2tj to compare the allowlist locally and inspect the runtime principal's effective permission and recent denials. No user lookup, permission grants or deployment. No matching audit records does not prove access.
- Nine local Node tests passed including five error cases and four mock journeys. The diagnostic was exercised with stubbed CLI responses. A future image reports auth/insufficient-permission as sanitized 503 while retaining mandatory revocation checks. No change to the hosted image.

### Phase 09B — verify the runtime identity directly

- Owner confirmed the service account, project, database, author UID and allowlist match. The Policy Troubleshooter call returned SERVICE_DISABLED and the denial-log query returned no matches. Neither result proves the runtime permission.
- bash scripts/probe-staging-lookup.sh --run-once creates a single diagnostic Cloud Run job with the pinned image and existing staging API identity. No IAM edits, service update or API enablement. The only lookup is the configured synthetic author. The job logs a sanitized permission and lookup status. A repeat reads existing logs. The job persists and may incur usage charges.
- Local stub checks covered denied access, successful lookup and repeat without creating another job. Hosted result pending.

### Phase 09B — confirmed revocation lookup permission gap

- Cloud Run job astralink-auth-check-2tj-fmhs5 reported permission=not_granted lookup=auth/insufficient-permission. No need to repeat it.
- Explicit operator option --temporary-auth-check on deploy-private-staging.py tests the current private revision only. It grants firebaseauth.users.get on the shared Firebase project to the staging service identity, including access beyond the two synthetic accounts. Do not run unless this temporary project-wide read is acceptable. The custom role definition remains. Only the uniquely titled time-limited binding is removed on exit. Its time condition expires after 600 seconds even if interrupted.
- No permanent IAM grant, redeployment, new API enablement or change to signing, payment, Zoho or the health route. Seven mocked grant/cleanup paths and nine prior diagnostic cases passed locally. Plan access with a temporary binding remains unverified and is not a permanent solution.

### Phase 09B — user-scoped staging authentication and guarded rollout

- Owner evidence confirmed that temporary firebaseauth.users.get enabled the test author to see ₹1,000 and 5 copies. Staff returned PLAN_CATALOG_UNAVAILABLE. The temporary IAM binding was removed.
- The opt-in shared staging adapter verifies the Firebase signature, project, synthetic UID and email, then presents the same ID token to accounts:lookup. It fails closed on invalid or missing validSince, disabled or changed identities, tenant mismatch and revocation. getUser is limited to that same verified account and HTTP request. Separate staff lookup of another user is intentionally unavailable. No persistent project-wide Auth permission. The previous admin verification path remains for other targets.
- On a clean snapshot run python3 -u apps/admin/scripts/rollout-staging-auth.py --private-rollout --build-clients. This performs real synthetic self-lookup checks before building, pushes one image, checks a private zero-traffic tag, and moves only the private publishing service after health, origin and plan checks. On failed post-switch verification it attempts to restore 00001-2tj if traffic is still on the candidate. An existing candidate or changed service requires review. Client-only retry on a clean snapshot uses --build-clients. No IAM grants, production changes, receiver changes, signing or payment enablement.
- Local verification: Node 24 17/17 focused tests (including mock HTTP and synthetic Razorpay), 5 mocked rollout cases, 4 plan diagnostic scenarios and syntax checks for client build commands. Actual Cloud Shell build, deployed verification and all three browser origins still pending. Private API requests currently require a Cloud Run identity in addition to Firebase. Browser access, scoped sandbox writes, staff provisioning, signing approval and fresh provider delivery remain separate work.

### Phase 09B — private API verified and staging builds ready

- Cloud Shell evidence for e95e635: revision astralink-publishing-staging-00002-yaf passed tagged and active checks for private health, staging origins and author plan visibility. Staff received PLAN_CATALOG_UNAVAILABLE. Both synthetic self-lookups passed without persistent user lookup grants. Signing and payments remain off. Website, admin and author builds completed locally.
- Run python3 -u apps/admin/scripts/preview-private.py BUILD_ROOT in the owner's Cloud Shell to serve the three existing staging outputs on ports 8080–8082. The response-only preview bridge routes read requests to the private API with the caller's Firebase session and server-side Cloud Run identity. No client deployment, IAM mutation or application writes. Use only synthetic accounts. Stop with Ctrl+C.
- Two local fixture HTTP tests and JS fetch routing assertions passed. Real Cloud Shell browser rendering, hosted client deployment, sandbox write permissions, staff provisioning and hosted checkout remain pending.


### Phase 09 · Private preview account routing
The standalone author bundle had no Main origin. Build the private author client with the mounted base and serve it under the website's /account/publishing/ path. Port 8082 redirects to that origin with allowlisted section parameters. Existing private previews require a mounted author rebuild. Three Python preview tests passed. A local staging fixture in Chromium reached /account with the expected projects return target while signed out. Owner Cloud Shell login and signed-in access remain unverified. No changes to deployed services, signing, payments or permissions.

### Phase 09 · Author sidebar React hook crash
A local Chromium fixture rendering Main's UnifiedAccountSidebar through the Author Vite config reproduced the null useState failure. Deduplicating React and React DOM rendered My Books. The mounted staging fixture now bundles one React runtime instead of two, and signed-out routing reaches My Account. Node resolution regression test passed (1/1). Separate Admin staging sign-in rendered locally. No authenticated Cloud Shell verification, deployment or permission changes.

### Phase 09 · Customer sign-in and private request intake
- Shared My Account card supports SMS OTP and Apple alongside existing methods. Browser-test uses Auth emulator. Other builds require configured VITE_ASTRALINK_PHONE_OTP_ENABLED and VITE_ASTRALINK_APPLE_SIGN_IN_ENABLED flags. The canonical private preview displays the options but keeps social and SMS disabled. Use synthetic email only. Link existing credentials under My Profile > Account & security first. A phone sign-in with an unlinked number can create a separate UID. No automatic profile merging.
- The default preview stays read-only. In a clean checkout run python3 -u apps/admin/scripts/preview-intake.py --rotate-author --start from the owner Cloud Shell. Use --start on subsequent runs. Rotation requires interactive entry and updates only the test author. This verifies the pinned revision, queries Apple enablement, builds the three staging clients and temporarily binds the staging service identity to a database-scoped role for 30 minutes. The role definition remains. Ctrl+C removes the binding. Browser writes are restricted to POST /api/v1/website-publishing-requests for the synthetic plan and version, with original bearer and idempotency key. Only use invented details. No signing, production deployment, public ingress, payments, Zoho or staff role provisioning.
- 261 website tests passed, TypeScript and canonical staging build passed. 6 Python tests passed with mocked IAM, rotation and API. Chromium at 390 and 1366px showed the private sign-in options. Local Firebase Auth emulator tested OTP and mobile alias linking with unchanged UID after signing in again. Apple popup blocked by external script isolation. Owner password rotation, provider setup, Cloud Shell IAM propagation, request persistence and staff inbox remain unverified.

### Author payments · 22 December 2026

- Finance can use the reference in Agreement payments to issue one standard Razorpay link in INR for the full signed amount. Enable partial payments when applicable. Use the Razorpay payment ID in Verify and record payment for each capture. Verify the balance before retrying. Cancel any outstanding link at the provider before changing payment arrangements. Refunds and disputes require separate reconciliation.
- Activation remains a staff action after verified full settlement. No payment creation, auto-debit or automatic invoicing. Manual invoice PDFs remain independent.
- The publishing API requires NODE_ENV=production, ASTRALINK_BACKEND_MODE=production, ALLOW_LIVE_PAYMENTS=true and server-only RAZORPAY_LIVE_KEY_ID and RAZORPAY_LIVE_KEY_SECRET through secret bindings. Keep disabled until merchant approval and deployment verification. Never expose keys to Vite. Sandbox and emulator deployments must stay separate.
- 13 Admin tests passed across phase08Journey, manualPublishingInvoice, manualBookProject and razorpaySandbox. 12 Main tests passed across razorpayTestBalance and unifiedAccountJourney. Main TypeScript passed. Changed Admin components transpiled. Provider responses were simulated. No live transaction, production rollout or real-user verification has been performed.

## 2026-12-23 · Manual royalty payouts and private manuscripts

Finance records transfers completed outside Astralink. Share the statement before recording its full balance. Enter the transfer date and reference and confirm the amount against the verified payout profile. No marketplace sync or bank transfer was added. The author history shows each paid statement, including older periods, with a shortened reference. Existing authorized vouchers retain their reference.

Node 24 isolated checks passed with synthetic data. Six Admin tests covered manual book creation, private manuscript review and resubmission, two invoice cases and single and batch payout entry. Both payout paths recorded ₹300 paid, ₹0 pending and one settlement after retry. A second writer saw no royalty records and could not download the manuscript. Six Main tests passed across manualRoyalties, authorIntake, authorFiles and authorReceipts with one worker and a 30-second test timeout after the initial royalty test exceeded five seconds. The agreement and payment checks used fixtures.

The previous GitHub verify job reported failure without steps or downloadable logs. Full workspace builds, deployed Admin API mapping, private bucket access, hosted PDF fonts, sandbox checkout and end-to-end staging remain unverified. No release, production settings, real author data or payments changed.

Isolated Chromium component checks passed at 360 and 1280 CSS pixels with reduced motion. Keyboard history expansion, masked references, submission failure and retry, and horizontal overflow were checked with synthetic records and stubbed download handlers.

## 2026-12-23 · Publishing provider audit

Project Documents now lists approved publisher-uploaded GST PDFs via the authenticated publishing_invoice category and downloads via the existing project grant. Payment acknowledgments remain separate. The account's historical order read uses local owner-scoped records through the legacy router. Main pauses Zoho provider actions and retires Medusa commerce endpoints. Admin portal links are optional. Existing provider-bound finance records retain their original reconciliation checks.

Live Razorpay Payment Page receipts and hosted integration remain unverified.

Passed 10 Main tests across sharedGstInvoices, authorFiles, authorIntake, authorReceipts and manualRoyalties, plus six Admin manual workflow tests on synthetic data. Checked changed TypeScript and JSX syntax and publishing repository syntax. Full builds, full unit suite and live provider operations were not run in the partial checkout.

### 2026-12-23 — Author copies handled manually outside the portal

Author copy ordering, pricing, payments and fulfilment are retired from the project and author interfaces. No replacement integration or order form is planned. Old commercial catalog, pricing and order routes return HTTP 410 before provider or database access. The dashboard no longer queries copy orders. Signed copy allowances, historical records, publishing payments and royalty statements are retained.

Node 24 passed 8 Admin manual workflow tests and 11 Main tests across manualAuthorCopies, sharedGstInvoices, authorFiles, authorIntake, authorReceipts and manualRoyalties. Changed TS/TSX files passed esbuild syntax checks and the commercial handler passed node --check. Partial checkout only, with full type checks, builds and hosted verification outstanding. No migration or deployment.

### 2026-12-23 — Admin saves and agreement defaults

Four failures reproduced with synthetic records before the fix. Existing rows now send only changed allowlisted fields so an unrelated edit does not replace newer author details or project tasks. The comparison operates on top-level fields. Concurrent edits to the same field still require coordination. Publisher settings retain empty optional strings and master terms revisions, with legacy documents treated as v1. Signature-only edits leave other template fields untouched.

Node 24 passed 22 tests with node --test tests/manual*.test.ts firestore.rules.test.ts (13 workflow and persistence tests, 9 static rules checks). Five persistence tests use an in-memory Firestore substitute. Strict focused TypeScript check of workspaceStore.ts and its dependencies, esbuild syntax checks of App.tsx and workspaceStore.ts, and ESLint for both rulesets passed.

Validate the versioned agreement_settings field on the emulator and staging before rollout. Coordinate updated rules and clients before enabling master terms edits. Older rules reject the new field, and old clients cannot revise clauses under the new rules. No emulator, hosted Firebase write, full build, migration or production deployment was performed.

### 2026-12-23 — Hosted manuscript review and workspace compatibility

The hosted API now routes manuscript review to the existing staff service. Assigned editorial staff can list manuscript and supporting files by category and clear or reject them. Invoice sharing still requires its separate explicit action. Removed the unused author-copy screen that imported a retired component. Updated project card, section and hosted endpoint checks for shared PDFs, five sections and authenticated project creation.

Node 24 local checks passed. Main passed 131 unit tests in 30 files, TypeScript and same-origin build. Admin passed 22 manual and static rules checks, TypeScript and mounted Author build. Synthetic HTTP tests covered assigned editorial approval, stale revision rejection, author and unassigned editor denial, and author-visible status. No live writes, emulator run, signing, release or provider transactions.

### 2026-12-23 — Author-first acceptance and signed PDF downloads

Reproduced the author-first review-required error through the portal adapter. After explicit consent it now records acceptance before signing and checks the approved revision and document hash between requests. Publisher-first signing still uses the single request. The two author download paths now check revision-specific filename, PDF format, size and SHA-256 against the server response.

Main ran 132 unit tests successfully. The final focused rerun passed all three intake cases including simulated download clicks. Main and mounted Author passed TypeScript and same-origin builds. In-memory storage and synthetic identities only. Live signing, Hindi renderer deployment, staff service configuration and hosted browser verification remain outstanding.

### 2026-12-23 — Author home and royalties usability review

Baseline main f549e43 includes PR #44. The public Author Login at astralink.in opened a royalty sign-in page. The authenticated deployment and its revision were not verified. Reviewed the Home and Royalties components with synthetic author records in an isolated Chromium build using the portal shell styles. Header, navigation, authentication and network data loading were outside that fixture.

Home now prioritizes the next action and identifies cover, draft and proof reviews. A published book with links opens Listings unless a review takes priority. Manually registered books with no stages do not show a production tracker. Royalty exports are above history, and the no-statement state omits zero totals and empty download controls. Manual ledger entry, agreement text and author permissions are unchanged.

At 360 CSS pixels the first book moved from y=564 to y=365. With eight sample statements the monthly/yearly selector was at y=1662 before. The new Download statement disclosure starts at y=536. Verified review and listing navigation callbacks, long titles, empty earnings, keyboard expansion, masked transfer references, monthly PDF and yearly CSV with reduced motion at 320, 360 and 1280 pixels. No horizontal page overflow in those fixtures. Focused strict TypeScript and Vite component build passed. Node 24 passed 25 tests across authorHomeReview, manual workflows and static rules. The full mounted build stopped at missing source imports in the partial checkout. No production release or real author access.

### 2026-12-23 — Agreement, manuscript and payment review

Agreement review opens with the plan and agreed amount visible, with expandable services and legal text. Authors can choose private upload or an HTTPS link directly. Refresh clears stale file selections. Eligible Razorpay links appear below the balance, with a confirmation warning replacing checkout while confirmation is pending. No changes to signing, payment recording or storage APIs.

In isolated Chromium fixtures at 360px, the review and change actions fit in the first 800px and the payment link moved from y=723 to y=451. Checked reduced motion at 320, 360 and 1280px across five states with no horizontal page overflow. Exercised keyboard disclosures, opening the signing screen, empty file rejection, link submission, revision payload, installments and pending confirmation using mock adapters. Focused strict TypeScript, Vite component build and 28 Node 24 tests passed (authorCheckout, authorHomeReview, manual workflows and static rules). Full mounted build remains unverified due to incomplete checkout. No authenticated hosted preview, real upload, signature, payment or deployment.

### 2026-12-23 — PR 45 local build and regression verification

Reconstructed the Admin and Author workspace using the existing local checkout and dependencies, refreshing changed sources from PR head 0c61cf7 and restoring Main's shared component JSX configuration. Node 24 strict Admin typecheck and Vite production builds for Admin, standalone Author and mounted /author-portal/ passed. Vite reported large chunks. Both synthetic preview builds and ESLint on both Firestore rulesets passed.

Updated tests for the collapsed agreement summary, signed review invoice and acknowledgment queries, private royalty statements, required sharing before manual settlement, retired copy ordering and optional legacy shortcuts. No production logic changed in this verification commit. Node tests/*.test.ts plus firestore.rules.test.ts and tests/authorReactResolution.test.mjs passed 387/387. Playwright passed 17/17 across author-agreement, workspace, finance-workspace and readable-workspace using local prebuilt synthetic fixtures, including 390px and 1440px checks.

GitHub run 51339884764 returned a failed job with zero steps and no downloadable log. Local results do not cover clean-checkout CI, the full Main application, Firebase emulators, authenticated staging or real transactions. No deployment.

### 2026-12-24 — Firebase persistence and author access

The Firebase console showed PR 45 merge 04da4ae as the current App Hosting rollout on 23 December. The hosted /account/publishing/ route reached the account sign-in page after reload and preserved the return path. The public astralink.in/author-portal still displayed a separate royalty sign-in. The hosted hostname was absent from the visible Firebase Authentication authorised domain list. No domain changes were made.

Node 24 ran scripts/verify-admin-persistence.mjs and scripts/verify-publishing-emulators.mjs serially against the local demo-astralink-admin-41a Auth, Firestore and Storage emulators with firebase.41a.json. All 14 tests passed. The assigned author saw the saved project target and only the published royalty entry after sign-in. A second author saw neither, and the author could not post a royalty. Version 2 terms survived a signatory edit from an older form and a fresh login. Retired copy order routes returned 410 while signed copy allowances remained readable. These tests used a reconstructed workspace and synthetic records. Hosted author and staff sessions and hosted writes remain unverified.

## 2026-12-24 — Author payment records and shared GST invoices

My Account > Documents now lists approved manual publishing invoice PDFs through the existing project files API and download grant. Payment acknowledgments remain separate non-tax records. No payment settings or live records changed.

Local synthetic checks on the available checkout passed. Main unit tests 40/40, scoped TypeScript and Main web/server build, Admin finance and journey tests 40/40, Razorpay server tests 5/5, royalty tests 11/11, offline Admin and Author finance browser tests 5/5. The author fixture has no published statements and now checks that empty state. A separate mocked Documents browser check passed at 320, 390 and 1440 px for denied access, retry, search, filters, grant and PDF download. No hosted payment, real webhook or private GST PDF was exercised.

## 2026-12-24 — Author editorial workflow and GST regression checks

Based on PR #48 at 25313d0. Hosted authorFiles now calls workflow.onApproved so manuscript selection and editing tasks are written in the same transaction. The adapter accepts production reads, version-bound draft decisions and assigned staff review of author corrections. Draft creation and publication stay on the staff service. Historical draft metadata excludes unsent revisions and file references. Main uses the current submission head, marks unavailable reads, renders labels, page ranges and version feedback, and collapses repeated GST PDF IDs. Payment collection settings are unchanged.

Synthetic verification on a reconstructed checkout from GitHub (Node 24, selected dependencies, no full clone). 49/49 Admin and server tests, 32/32 Main tests in eight files and a scoped TypeScript check passed. Standalone Chromium component checks at 320, 390 and 1440 px covered unavailable/pending corrections, manuscript revision and draft feedback with a mocked API. HTTP tests used local Express and simulated Firebase, including unchanged invoice balance, denied access, stale decisions and editorial handoff.

Before release, inspect Actions runner access. Run 51579355910 attempt 2 failed with runner_id 0, no steps and missing logs. Verify updated workflow on a clean checkout. Exercise an assigned staff and author session on staging through manuscript approval, upload and sharing of a draft, correction, revised approval and GST download. No live payments, signing, Firebase writes or deployment performed.

## 2026-12-24 — Cover, proof, royalty and session refresh

The hosted files adapter now delegates authenticated author cover preferences and responses, and author-only proof decisions, to existing production services. Staff publication, cover uploads and non-proof advances are excluded. Main reads option_1 through option_3 and sends the selected file/version. Proof review uses only the assigned milestone file. Show change feedback, skip unneeded milestones and refresh parent status after editorial actions. Abort stale book requests across identity changes. The book royalty view filters published records, withholds invalid or duplicate totals, shows transfer details for Paid rows only, and stacks totals on narrow screens.

Selected Main tests passed 34/34 and scoped TypeScript passed. The prior 49 Admin/server results apply to unchanged Admin code. Synthetic HTTP coverage includes stale cover and proof revisions, staff denial and an author request for proof changes. Standalone Chromium checks at 320, 390 and 1440 px verified the selected cover version, assigned proof and royalty transfer display using mocked requests. No full-site visual sign-off. Before release, verify CI runner availability, clean builds, real staff-to-author staging sync, provider and payment checks and public routing. The public Author Login was last observed pointing to the legacy royalty login. No deployment, live charges or payout writes.

## 2026-12-24 — Firebase trial Admin entry

The Firebase App Hosting workspace build previously omitted the existing Admin bundle despite Main's conditional mount. Package the production Admin build separately at apps/admin/dist-admin-mounted with /admin/ asset base. Preserve the existing footer triple-click and Google staff sign-in, verified-email/admin checks, customer redirect, Firestore rules and all payment settings. Main now canonicalizes /admin, serves the Admin SPA and returns 503 if it is unavailable instead of falling through to its public homepage; missing static resources return 404.

Selected reconstructed checkout (Node 24): Admin typecheck and mounted build passed, Main web/server build passed, mount routing test 1/1 and existing customer-entry tests 2/2 passed. Actual bundled Main server returned the Admin HTML and all three referenced mounted assets, a 308 canonical redirect, 404 missing asset and the distinct Main homepage. Local Chromium executable was unavailable; hosted Google staff sign-in, the footer gesture and staff API operations still require browser verification on the trial host. No auth roles, Netlify, DNS, domain or payment settings changed.

## 2026-12-24 — Mounted staff publishing and author review

On the existing Firebase trial, resolve same-origin for the mounted Admin build. The runtime staff switch enables a finite set of authenticated dashboard, CRM read, agreement, invitation, draft, cover and proof routes. Service checks still enforce staff capabilities and assignment. The owner approved enabling electronic acceptance on the trial. No live signature or payment was made. Unsupported scripts still require a Unicode renderer. No Netlify, custom domain, payment, auth rule or DNS changes.

Reconstructed Node 24 checkout: combined App Hosting build passed with same-origin. Main unit tests 50/50 passed across 14 available files. Selected Admin agreement, production and journey tests passed 45/45. Synthetic HTTP tests use staff and author tokens with in-memory data, including draft approval, countersignature, PDF access and tamper checks, manuscript review, staff draft creation, cover sharing and author selection, revision requests and revised proof approval. Confirm real staff membership and data loading after rollout. No synthetic records were seeded in Firebase.

## Dream Author Portal phases 4–5 · 24 December 2026

[PR #52](https://github.com/isrmayank/experimental-mono-repo-Astralink/pull/52) · code 95b3a772908f3f3ba75af6aab03745af3439c1d1 · base aedd1675. No rollout requested or observed for this change. The last handover reported trial build 005 for PR #51. Two pending requests alone do not establish an eligible author or project. The individual trial records were not inspected or modified.

- Only the enabled staff workspace adds the manual process, settle, batch and reverse actions. The identity service still requires finance:manage. No transfer is initiated. The CRM service checks bank verification and agreement-based profile activation. The Firestore adapter now preserves merge options so updates retain existing fields.
- Exercised consultation, preparation, invitation, verified binding, signatures, immutable PDF access and profile activation over synthetic HTTP. Profile activation does not grant paid project eligibility. Separate fixtures exercise payment prerequisites and activation, corrected manuscript submission, draft feedback, cover choice, revised proof, private GST PDFs, receipts, ledger correction and republication, transfer confirmation, stale requests, reversal, expired tokens and unrelated accounts.
- Local Node 24 selected-source run passed 71 Main tests in 19 files and 56 Admin tests in 14 files. Scoped TypeScript and diff checks passed. Chromium component review at 320, 390 and 1440 px covered royalty and document panels with data, empty and error states. Mobile status and UTR now fit without horizontal scrolling in the fixture.
- The offline phase45Unicode test used local Noto Sans Latin and Devanagari TTF subsets, fc-query and Playwright with chromiumSandbox enabled. Verified a multi-page English, Hindi and Marathi fixture with ₹, two distinct synthetic signature marks, embedded fonts, matching download bytes and tamper rejection. To repeat, supply ASTRALINK_PDF_LATIN_FONT and ASTRALINK_PDF_DEVANAGARI_FONT, optionally ASTRALINK_TEST_CHROMIUM, and run node --experimental-strip-types --test tests/phase45Unicode.test.ts from apps/admin. No signed archive was regenerated.
- [Initial Actions run](https://github.com/isrmayank/experimental-mono-repo-Astralink/actions/runs/51635968689) failed with zero reported steps. Resolve CI and run a clean full suite and combined App Hosting build. Before launch verify deployed fonts and browser sandbox, real staging login providers, refresh and downloads with isolated staff and two synthetic authors across the full hosted journey. Check the exact agreement terms, payment eligibility and staff ledger reload. No live charge or real payout test. After release approval and merge, verify Firebase Current and repeat the deployed checks. Keep DNS and domain cutover separate.

## Mounted Admin account switching · 24 December 2026

The existing /admin/ entry now offers Switch Google Account and Back to My Account for signed-in customers. The Google popup keeps account selection enabled. The existing verified staff check still governs dashboard access. Independent customer navigation and the separate Author build are unchanged.

Local checks on base 03b0c39 passed 81 selected Main tests and 59 Admin tests, plus scoped TypeScript and an App.tsx transpilation check. A Chromium component harness exercised signed-out, cancelled and successful simulated account selection at 320, 390 and 1440 px, including busy state and the account link. Verify the hosted switch in a browser with a non-staff session after rollout.

## Author promotions · 2026-12-25

Admin Settings manages plan and email restrictions, limits, expiry and offer revisions. A full discount requires one plan, one verified email and one use. The real plan remains on the agreement. Activation requires a linked author, a signed archive, zero terms and matching redemption evidence. No payment, GST invoice, print or publication authorization is generated.

Local checks on 53d7970 passed 81 selected Main tests and 59 Admin tests in the available workspace, scoped TypeScript and a Chromium admin form probe at 320, 390 and 1440 px. A separate Auth emulator run with temporary in-memory storage verified the Infinity discount, signatures, activation, private manuscript, revised proof and rejection of commercial readiness. Hosted verification pending rollout.

## Hosted agreement invitation · 2026-12-25

Firebase rollout build-2026-12-25-002 (9149b23) became current. Verified one full Infinity redemption, duplicate rejection and signed publisher revision in the mounted UI. Preparing the invitation exposed the missing portal URL. Mounted Admin now uses the same site's My Agreements page when no separate URL is configured and the API origin matches. Standalone destinations remain explicit. Local checks: 81 Main, 62 Admin, scoped strict TypeScript. Hosted invitation and author acceptance pending.


## 2026-12-25 · Private PDF preview

Firebase trial build-2026-12-25-004 showed two pending author reviews. Both synthetic PDF downloads matched the uploaded bytes. Cover used an image element and the draft frame was blank. Local verification with the current changed sources over the available project snapshot passed three privatePreview tests, TypeScript and both Vite builds. Check both inline previews after rollout. No changes to access controls or billing.

## DREAM100 final review · 2026-12-25

Dashboard showed the approved cover and pending final proof on the existing Infinity simulation. Firestore reported its daily usage cap during refresh. The mounted Admin ISBN action now permits only an administrator to mark untouched editions of this single non-commercial test project as not required, after matching its zero-due settlement in the transaction. All regular books, ISBN issuance, print and release checks remain unchanged.

Local checks on 3facc11: 81 Main, 64 Admin passed, one offline font/Chromium test skipped, scoped TypeScript passed. Separate Auth emulator exercise with synthetic files covered cover progress, proof changes, revised approval and blocked print. Hosted proof verification pending.

### 2026-12-25 — Manual GST PDF sharing

Projects and connected Finance payment records use ProjectInvoices for existing PDFs. Removed the two GST calculation review forms. Historical references and credit reviews remain available. No changes to payment balances, document permissions or author My Documents.

Scoped local checks: 5 TSX transpilation checks and mock upload/download smoke passed. Baseline suites in the partial checkout: 81 Main, 64 Admin passed, one skipped. Hosted verification pending.

### 2026-12-25 — Existing author royalty access

Authors → Existing author · Royalty only. Admin checks an email, selects a profile or creates a private record and enables access. Server checks verified email, pins the first UID and scopes published statements to matching author and project. Revocation affects this separate grant only. Previously published books use the manual publication flow and do not activate publishing rights. Account overview includes balances and a new-book plan shortcut.

Local partial checkout: 81 Main tests passed (including same-account plan intake), 67 Admin passed, 1 skipped. Scoped TypeScript with design-system interfaces, four TSX transpilation checks and dashboard server render passed. No real account granted. Full hosted build and live verification pending.

### 2026-12-25 — ISBN allotment and private author documents

Firebase build-2026-12-25-009 confirmed Current for #65 (a446a77). Mounted staff routes now support admin application and receipt of official ISBN letters for active editions. Clearance alone does not share the letter. Successful ISBN-13 recording shares it via the existing My Documents integration. The waiver remains limited to the scoped DREAM100 test project.

Local partial checkout: 81 Main and 67 Admin passed, 1 skipped. Scoped TypeScript and stage TSX transpilation passed. HTTP tests include PDF upload, wrong category, invalid checksum, restricted sharing, author read and private download. Live document upload not performed.

### 2026-12-26 — Admin cleanup and copy (phases 1–2)

Removed live starter-data controls and retired app shortcuts. Bookstore Manager stays in isolated preview. Books retains edition data without Medusa sync actions. Technical details stay under Settings > Access. Zoho reconciliation controls are limited to records with past Zoho payments. No changes to data, authorizations, payment services, portal routes or the sidebar module list. Removed rotating Today quotes and simplified staff prompts.

Partial checkout at e4ef8eb: 81 Main, 90 Admin tests passed, one skipped. Nine local staff gate checks passed (320/390/1440). The partial checkout lacks dependencies, so the full TypeScript build is unverified locally. No new TypeScript diagnostics relative to the same baseline. Confirm the hosted build and perform a staff walkthrough separately.

## PR #69 — Agreement review and Settings, 26 December 2026

The connected list uses its parent route. The standalone browser fixture supplies that same folder prop. Check that Completed excludes active drafts and the folder controls are unique. Retain a searchable publisher name with the SVG letterhead.

Local verification on reconstructed sources with installed dependencies: Admin/Author tsc, Vite Admin and mounted Author builds passed. 121 Admin and 81 Main tests passed without skips. 10 Chromium fixture tests passed at desktop/mobile, plus strict Unicode PDF extraction with local fonts. Mixed-script signed PDF round-trip, digest mismatch rejection, and both marks covered. Firestore emulator exercised admin create/update, version steps, field limits, denied reads/writes and delete. Approved agreement_settings validation published to the configured database and verified after reload. GitHub verify returned no steps on the initial head. No actual author signature, payment or email initiated.

## Guided author portal · PR #1 · 28 December 2026

The four-stage tracker now uses the agreement payment summary for settlement and partial payment display. The project shortcut requires the returned project ID to match a book in the current author's workspace. Production review sections stay mounted during navigation. The main account can reopen an opted-in tab draft for the current user, API origin and plan within the existing two-hour limit.

Local checks on Node 24 with network disabled for builds and focused tests

- Main, Admin, Author and mounted Author builds passed. Main typecheck passed. Admin and Author builds include type checking.
- 99 Main tests in 21 focused suites and 109 Admin tests passed, including draft isolation, project scoping, agreement, royalty, invoice and production coverage.
- Synthetic Chromium checks at 375 and 1366 px passed for My Books, project progress, Interior, Cover, ISBN and dashboard return. No horizontal page overflow on the checked progress and ISBN screens.
- Full suite incomplete. Broad execution stopped on attempted Firestore access. Separate checks found three assertions outside this change expecting the retired bookstore header, bookstore CTA and an older hosting command without the mounted Admin build.
- No deployment or live data changes. Real authentication return, privileged staging integration, signatures, invoice delivery, payments and Firebase preview remain unverified.
