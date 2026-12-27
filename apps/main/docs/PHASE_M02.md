# M02 — backend security & reliability
Baseline: de07391e062942a6d718e340c9efe0e7b12dd1d7. No live deployment, production data writes, production seed, payment activation or external finance calls authorized. All commits skip Netlify.
## Ordered gates
| Gate | Scope | Exit evidence |
|---|---|---|
| M02.1 | Reproducible dependencies; separate ephemeral Postgres/Redis; clean environment; sandbox builds and runtime | Actual committed npm lockfiles; npm ci; full Main tests; Medusa tests, typecheck, build, migrate, seed, HTTP health; Docker image build checked separately |
| M02.2 | UID-only customer/order ownership; legacy cart protection; trusted-only financial fields | Two-user tests, role/permission denial, Firestore emulator rules, no real IAM change |
| M02.3 | Durable purchase intent and canonical agreement verification | Transactions, expiry/version/terms hash; reject forged agreement/cart; restart tests; existing plan purchase regression |
| M02.4 | Durable payment ledger, provider session/event/idempotency indexes, outbox | Atomic claims, replay/out-of-order/restart/concurrent worker tests; no live credentials |
| M02.5 | One invoice writer and trusted owner reads; credit/refund reconciliation | No direct customer invoice creation; one canonical reference; retry and partial failure tests; isolated finance fixtures |
| M02.6 | End-to-end sandbox and threat regression | Existing publishing plans/agreements + bookstore boundaries; emulator and sandbox tests; explicit owner approval before any activation |
M02.1 is the only implementation started by this change. Remaining gates depend on its results. No production behavior refactor yet.
## How to run
Use a fresh checkout without .env files, Node 24.11.1, npm ci at root and inside Astralink-Commerce. The isolated runner reconstructs a minimal environment, targets only a demo Firebase project and loopback emulators, disables live payments, strips external provider credentials, restricts commands and uses a dedicated ephemeral database. No actual Firebase Auth/Firestore integration is demonstrated by config smoke; emulator tests must follow. Do not use existing local databases on the sandbox ports. Compose binds to loopback. CI uses GitHub ephemeral runners with no configured cloud credentials. The network is not air-gapped; use no external provider secrets. Seed contains legacy illustrative catalog records; run only in disposable sandbox, never approve for public sale.
Workflow resolves real npm locks if missing, commits only the two lockfiles with a non-force push (protected branch may block), then validates the exact resulting SHA. No automatic cloud deployments. If lock generation fails, inspect logs; do not invent lock data. Dockerfile is a candidate, not proven until an image build and runtime pass. Base image version pinned, digest pin and dependency auditing still required. Existing checkout behavior and backend endpoints remain unchanged outside explicitly isolated mode.
## Known P0s held for next gates
Untrusted invoice references, book invoice creation bypass, UID fallback mapping, legacy cart ownership, in-memory intent/payment state, multiple invoice writers and weak Medusa agreement metadata are NOT fixed by M02.1.

## First CI result
Both lockfiles committed at 91ac4c288e2fd3277ef35864bd0be7dbbfd12de6. Root npm ci, 16 unit test files, production-like isolated build and HTTP smoke passed. Commerce npm ci succeeded; Vitest discovered the parent Vite config and failed before tests. Dedicated Commerce Vitest config and explicit CLI selection added; Docker image build included in follow-up CI. No actual Firebase emulator connection or live provider calls verified.

## Second CI result
Run 47634079338: Main all validation stages passed; Commerce npm ci and all 13 unit tests passed. TypeScript exposed six pre-existing compile diagnostics: incorrect relative imports in agreement accept, customer sync, health and orders routes, and unsupported is_default property in the default_tax_rate workflow input. Corrected imports and removed the unsupported property (default_tax_rate itself expresses the default). No change to tax rates or agreement/payment business logic. Container build, sandbox migrations, seed and runtime remain gated on the next CI result.

## Third CI result
Run 47634257749: Main all stages and Medusa npm ci, 13 unit tests and typecheck passed. Medusa CLI build failed because ts-node was not installed under legacy-peer-deps; add explicit pinned ts-node and SWC helpers. Lock bootstrap now resolves changed dependency manifests as well as missing locks. Container build, migrations, seed and runtime still require verification. No live changes.

## Fourth CI result
Run 47634440988: Main passed, Medusa unit tests/typecheck/build and Docker image build passed. PostgreSQL migrations completed; logs confirm Redis event bus, workflow engine, distributed locking and PubSub connections. Seed stopped on Medusa promotion validation because WELCOME10 allocation each requires max_quantity. Added max_quantity: 1 to match the single-plan publishing flow; existing discount values unchanged. These legacy promotions are test fixtures and must not be activated in production without approval and explicit product/channel eligibility rules. Re-run full validation; successful seed and HTTP runtime still pending.
