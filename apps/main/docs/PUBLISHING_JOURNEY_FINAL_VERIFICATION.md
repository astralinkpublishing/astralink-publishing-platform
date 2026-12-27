# Publishing journey — final verification and release gate (PR #16)

This PR implements functional publishing-intake refinements and strengthens existing agreement, payment and account projections. It is not a production activation. Keep the legacy production path and existing payment safeguards until the canonical rollout is verified.

## Current evidence

- Local verification used Node 24.24.0, the locked workspace dependencies and PR head `095b3507` with the shared agreement terms import corrected for Node ESM. Main and Admin/Author typechecks, the Main, Admin and mounted Author Portal builds and the isolated canonical staging build passed.
- Main targeted tests passed 58/58. Admin targeted tests passed 33/33, with another 9/9 for author identity and activation and 4/4 for signing revisions. Synthetic settlement evidence verified that online activation requires an executed agreement, the matching project and full gateway-verified settlement. Unsigned checkout and obsolete signatures were rejected.
- The demo Firebase publishing integration suite passed 11/11. The canonical handoff case also passed using the current Main client source. Coverage included Admin review, invitation, both signatures, private signed PDF, offline partial payment and invoice review, authorized offline activation and separation of sandbox capture from live activation.
- Chromium passed six Main scenarios, five Admin tests and five Author tests. Desktop and mobile checks covered plan selection, sign-in, draft restoration and isolation, billing re-entry, distinct customization comments, signing and the Author Portal handoff. Browser sign-in, intake and payment providers used synthetic fixtures.
- GitHub Actions runs 48992439753 and 48993123456 failed before runner assignment with zero steps. The hosting check on the current main base records a successful automatic Firebase App Hosting rollout. Local checks passed and production release remains subject to the gates below.

## One verification pass in a real checkout

Use Node 24 and the existing workspace lockfile. Reuse installed dependencies when the lockfile matches. Run these from the repository root, stopping at the first confirmed error:

```sh
npm ci --legacy-peer-deps --no-audit --no-fund
npm run typecheck --workspace react-example
npm run typecheck --workspace astralink-admin
(cd apps/main && npx --no-install vitest run tests/unit/publishPhase2.test.ts tests/unit/canonicalPublishingRequest.test.ts tests/unit/phase3AgreementAndCart.test.ts tests/unit/phase4CheckoutAndPayment.test.ts tests/unit/phase5AccountAndRelease.test.ts tests/unit/unifiedAccountJourney.test.ts tests/unit/hostedCanonicalBuild.test.ts)
(cd apps/admin && node --experimental-strip-types --test tests/agreements.test.ts tests/websitePublishingRequest.test.ts tests/agreementIndependentThreads.test.ts tests/signedPaymentSchedule.test.ts tests/canonicalSandboxCheckout.test.ts tests/authorPortalPhases.test.ts tests/agreementReleasePreflight.test.ts)
npm run build --workspace react-example
npm run build --workspace astralink-admin
npm run build:author:mounted --workspace astralink-admin
(cd apps/admin && npx --no-install playwright install chromium && npm run build:preview && npm run test:browser -- author-agreement.spec.mjs --workers=1)
```

Verify the existing emulator integration suite using the project's isolated emulator configuration. Do not run production migrations or deploy. Check the Main browser journey and Admin-to-Author handoff on desktop and mobile. Confirm: selected plan is not substituted, both comments are independent, account-scoped draft resume works, terms revisions invalidate old signing, payment is rejected before verified execution, actual partial/offline payment records are isolated from sandbox, and project entitlement cannot unlock merely because the agreement was signed. Confirm existing unrelated author access is not broken. Fix confirmed failures only and rerun affected tests.

## Canonical release gate

The existing `validateCanonicalRequestTarget`, `validateHostedCanonicalBuild` and Admin agreement release preflight intentionally support isolated staging. Do not bypass them or switch on production flags to claim completion.

- Obtain the approved authoritative catalogue (actual public plan IDs, version, price, inclusions, copies, royalty terms and timeline). Public plan IDs and canonical IDs must match or use an explicitly reviewed mapping. Test fixtures are not the live catalogue.
- Review the exact legal text, including electronic signing terminology and identity-verification requirements, against the actual signing implementation. Do not independently change legal clauses. Obtain approved legal template hash and Unicode PDF rendering verification.
- Verify intended Firebase project/database, private archive bucket, IAM, auth issuer, allowed origins and existing record compatibility. Verify the production endpoint and migration/handoff design separately from staging. Do not infer cloud access from successful local tests.
- Test real staged invitation, both signatures, signed archive, payment ledger and author entitlement. Use only sandbox or offline test records in staging. Live provider and invoice configuration require separate verified release approval.
- Merge only after successful workspace verification and explicit acceptance of the configured automatic App Hosting rollout. Production canonical activation remains a separate release gate.

## Next scope: Unified Author Project Card

After the functional release gate, reuse existing Admin/Author APIs in the current My Account project card. Expand per owned project only when authorized entitlement and payment eligibility are confirmed. Manuscript submission/review, cover, formatting, production, royalties and documents must use the existing per-project workflows, signed service scope and actual status. Do not build a parallel database or activate modules from visual-only status. Design refinement is intentionally deferred.
