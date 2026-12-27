# Astralink-Commerce (Medusa.js v2 Backend)

Standalone Medusa.js v2 commerce engine for **Astralink Publishing Services** and **Astralink Bookstore**, engineered to integrate directly with the existing Astralink Main Store API client (`server/medusa/*`), Firebase Authentication, Zoho Payments, and Zoho Books.

---

## Architecture Highlights

- **Official Medusa.js v2 (`2.23.2`)** with built-in **Medusa Admin Dashboard** (`/app`).
- **PostgreSQL 16 + Production Redis** (`event-bus-redis`, `workflow-engine-redis`, `locking-redis`, `caching-redis`).
- **Two Separate Sales Channels:**
  1. `Astralink Publishing Services` — 5 publishing plans (`starlite`, `nova`, `orbit`, `galaxy`, `infinity`) with exact INR pricing, features, comparison metadata, and 18% GST (SAC `998912`).
  2. `Astralink Bookstore` — 6 Astralink titles with Paperback (0% GST exempt, HSN `4901`) and eBook (18% GST, SAC `998912`) variants.
- **India Region & INR Currency** preconfigured with GST tax rules and introductory promo codes (`WELCOME10`, `AUTHOR500`).
- **Firebase Authentication Preserved:** Storefront customers authenticate via Firebase ID tokens (`Authorization: Bearer <token>`). `POST /store/astralink/customers/sync` maps `firebase_uid` to Medusa Customer records without storing passwords in Medusa.
- **Strict Payment Verification Guard:** Custom `pp_zoho-payments_zoho-payments` provider blocks unpaid or unverified orders from ever being authorized or marked paid, and keeps `ZOHO_PAYMENTS_ENV=sandbox` locked unless `ALLOW_LIVE_PAYMENTS=true`.
- **Publishing Agreement Compliance Guard:** Middleware enforces signed Publishing Agreement acceptance (`POST /store/astralink/agreements/accept`) on every cart containing a publishing package prior to payment initialization or cart completion.
- **Automated Zoho Books GST Invoicing:** Medusa `payment.captured` subscriber generates GST invoices in Zoho Books **only** after verified payment settlement.

---

## Local Development Setup

Requires **Node.js >= 22.22.0** and **Docker**.

```bash
cd Astralink-Commerce
cp .env.example .env
# Edit .env with local Postgres/Redis URLs and FIREBASE_PROJECT_ID

# 1. Start local PostgreSQL 16 + Redis 7
npm run docker:dev:up

# 2. Install dependencies
npm install

# 3. Run Medusa v2 migrations & seed Astralink catalog
npm run db:migrate
npm run seed

# 4. Create an Admin Dashboard user
npx medusa user -e astralinkpublishing@gmail.com -p YourStrongPassword

# 5. Start Medusa v2 backend + Admin Dashboard (http://localhost:9000/app)
npm run dev
```

---

## Isolated Sandbox Testing Setup

Runs against a completely separate tmpfs PostgreSQL (`localhost:5433`) and Redis (`localhost:6380/1`) with `ZOHO_PAYMENTS_ENV=sandbox` and `ALLOW_LIVE_PAYMENTS=false`:

```bash
cd Astralink-Commerce
cp .env.sandbox.example .env.sandbox
npm run docker:sandbox:up

# Run unit test suite
npm run test:unit

# Migrate & seed the ephemeral sandbox database
NODE_ENV=development DOTENV_CONFIG_PATH=.env.sandbox npx medusa db:migrate
NODE_ENV=development DOTENV_CONFIG_PATH=.env.sandbox npx medusa exec ./src/scripts/seed.ts

# Clean up ephemeral sandbox containers when finished
npm run docker:sandbox:down
```

---

## Google Cloud Deployment

See [`docs/GOOGLE_CLOUD_DEPLOYMENT.md`](./docs/GOOGLE_CLOUD_DEPLOYMENT.md) for the complete, beginner-friendly step-by-step guide covering Cloud SQL PostgreSQL, optional Redis (deferred), Secret Manager, Artifact Registry, Cloud Run (scale-to-zero in `asia-east1`), and Firebase App Hosting secret integration for Astralink Main.

---

## Implementation & Verification Status

| Area | Status | Notes |
| --- | --- | --- |
| Medusa v2 starter structure, `medusa-config.ts`, Admin Dashboard config, PostgreSQL & Redis modules | **Implemented** | Pinned to official Medusa `2.23.2` modules |
| Two Sales Channels, India/INR region, GST tax region, 5 Publishing Plans, 6 Bookstore titles, starter promotions & Publishable API Keys (`src/scripts/seed.ts`) | **Implemented & Catalog Verified** | Catalog prices, handles, GST rules, and sales channel mappings verified via unit tests |
| Publishing Agreement enforcement guard (`agreement-guard.ts` + `middlewares.ts` + `/store/astralink/agreements/accept`) | **Implemented & Unit Tested** | Verified blocking unsigned publishing carts and allowing signed / bookstore-only carts |
| Zoho Payments custom provider (`pp_zoho-payments_zoho-payments`) preventing unpaid/unverified orders + sandbox safety lock | **Implemented & Unit Tested** | HMAC signature validation, amount/currency validation, and live-mode safety lock verified via unit tests |
| Zoho Books GST invoice client + `payment.captured` subscriber | **Implemented & Unit Tested** | HSN/SAC line-item generation and verified-payment gate tested via unit tests |
| Firebase Auth Bearer token verification + customer sync & user-scoped order routes | **Implemented & Unit Tested** | Bearer extraction, synthetic mobile email parsing, and admin checks tested via unit tests |
| Multi-stage Dockerfile, local/sandbox Docker Compose, Cloud Run manifest & GCP Deployment Guide | **Implemented** | Ready to deploy after review & approval |
| Live PostgreSQL migration, `seed.ts` execution, Redis connection & live Medusa HTTP boot | **Pending (Requires External Postgres/Redis)** | AI Studio runtime does not include PostgreSQL, Redis, or Docker; run locally via `docker compose` or on Google Cloud Run per deployment guide |
| Live Zoho Payments settlement | **Intentionally Disabled** | Locked in Sandbox mode (`ALLOW_LIVE_PAYMENTS=false`) per project restrictions |

## M02 isolated verification
See ../docs/PHASE_M02.md. Use npm ci once the actual lockfile exists; use npm run sandbox:migrate / sandbox:seed / sandbox:start in a clean checkout and the local-only sandbox compose stack. Never use these commands with production credentials.
