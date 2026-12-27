# Batch 4.1B | Browser regression recovery

Baseline `b217153aa6119a760613b075b22ae569011e458c`. The earlier [GitHub Actions run](https://github.com/isrmayank/ASTRALINK-ADMIN-30/actions/runs/47828172653) recorded 33 Chromium failures and one skip. This batch stays on the existing review branch and PR #2.

## Findings and corrections

| Finding | Correction |
| --- | --- |
| Most specs assumed the workspace loaded before preview consent. Opening Admin preview also discarded a valid Admin deep link. | Browser setup now opens preview through its visible launcher. The Admin launcher preserves the requested Admin route. Reload still resets demo records and requires preview entry. |
| The standalone Author Portal could render a temporary placeholder author between activation and data initialization. A preview button was visible in its production sign-in screen. | Render a loading or empty state until an author exists and key the portal by session and author. Gate the offline action by the authorized build mode. The portal identifies demo data in the visible workspace. |
| Billing browser tests continued to navigate to retired Admin routes. | Run the archived billing components with the existing in-memory fixture models on a dedicated loopback test server. Keep calculations, PDF, receipts, expenses, GST, profitability and integration assertions. Test contextual navigation, breadcrumbs and support actions in the active Admin workspace. The old invoice-to-Admin rollup crosses a retired application boundary. The fixture verifies ledger settlement and the active Admin verifies support queue updates. |
| Legacy locators expected native select controls, old display labels and headings. | Exercise current accessible controls, including the milestone disclosure, book scope, project creation, mobile navigation and support reply. |
| Self-contained preview HTML requested Geist fonts even though its CSP prohibited network fonts. | Embed WOFF2 assets and allow only data fonts in the offline HTML. The full CI suite now generates and tests both standalone files. |

## Provider independence and isolation

The owner can open CRM, Admin projects, Author and Bookstore previews without provider configuration. Settings shows Zoho Payments as **Not connected**. The test-only billing server binds to loopback, disables browser network connections and is generated outside Admin and Author deployment output. It has no Firebase, Zoho, Medusa or merchant adapter. PDFs and payment entries in that fixture are sample records. Existing session authorization, hosted signing, Firebase rules, catalogue authority and live financial actions are unchanged.

## Dependency audit

The old root audit's six affected package entries were Vite, esbuild and four points in Firebase's transitive gRPC dependency chain. Applied Vite 6.4.6, which resolves esbuild 0.25.12, and scoped the Firestore client gRPC override to 1.13.6. Firebase 13.4.0 and the server SDK remain pinned to their existing versions. npm and Bun locks capture the fixes.

- Vite and esbuild findings concern development server or editor functionality. These packages are build tools. The compiled static deployments use neither server. See [Vite advisory](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) and [esbuild advisory](https://github.com/advisories/GHSA-67mh-4wv8-2f99).
- The Firestore npm dependency chain includes Node gRPC. Its affected server authentication-context and handler-error logic is outside the browser's normal Firebase SDK path. The override removes the vulnerable package from the installed client dependency graph. The Admin SDK's separate Firestore transport already resolves gRPC 1.14.7. See [authentication-context advisory](https://github.com/advisories/GHSA-m9gg-hp2v-232j) and [handler error advisory](https://github.com/advisories/GHSA-f596-whhp-79r4).
- Root full and production-only npm audits returned zero findings. The separate server production audit reports one underlying moderate `uuid` advisory propagated through eight package entries. Inspected SDK dependency call sites use v4, and this batch's server code does not pass caller buffers to v3, v5 or v6. npm proposes a Firebase Admin major upgrade for full remediation. Track a separate, emulator-verified SDK upgrade. See [uuid advisory](https://github.com/advisories/GHSA-w5hq-g745-h8pq).

## Verification

GitHub Actions verified implementation commit `a8b8412766c52d0dba5ce74f95dc00d9b4a3c8ec`. The subsequent commit records this evidence only. [PR verification run 47836051661](https://github.com/isrmayank/ASTRALINK-ADMIN-30/actions/runs/47836051661)

| Check | Result |
| --- | --- |
| Complete Playwright Chromium suite | 36 passed, 0 failed, 0 skipped. Includes desktop/mobile, provider independence, isolated legacy financial cases, and both self-contained HTML artifacts. |
| Node unit tests | 161 passed, 0 failed, 0 skipped. |
| Firestore rules source tests | 7 passed, 0 failed, 0 skipped. |
| Auth and Firestore Emulator | 8 passed, 0 failed, 0 skipped. Includes seven integration subtests and their parent. |
| Typecheck and lint | Both passed. |
| Static builds | Admin, Author, synthetic preview, offline HTML and both Netlify build targets passed. |
| Root npm advisory audit | 0 findings. Separate server advisory remains documented above. |

The full browser run used four Chromium workers and the existing timeout. Preview tests used invented records and loopback origins. This verification covers browser and emulator behavior. Hosted credentials, live providers and deployment activation remain outside the evidence.

## Remaining integration boundaries

The canonical publishing plan and agreement services, UID-scoped legacy Author Portal query migration and approved hosted Firebase rollout remain in the Batch 4.1A handover. External payment and accounting setup remains optional for previews and required for the corresponding future connected workflows.
