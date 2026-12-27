# Google Cloud Deployment Guide — Astralink-Commerce (Medusa v2)

This step-by-step guide walks you through deploying **Astralink-Commerce** as an independent service on **Google Cloud Run** and **Cloud SQL for PostgreSQL** in `asia-east1` (Taiwan, Tier 1 — co-located with Firebase App Hosting), optimized for low initial operating costs. Redis remains **deferred** for M01–M05.

> **Safety Notice:** Nothing is deployed automatically. Run these commands only when you are ready to create Google Cloud resources. Payments remain locked in **Sandbox mode** (`ZOHO_PAYMENTS_ENV=sandbox`, `ALLOW_LIVE_PAYMENTS=false`) until you explicitly approve go-live.

---

## 1. Cost-Optimized Google Cloud Architecture (`asia-east1`)

| Component | Recommended Initial Tier | Why |
| --- | --- | --- |
| **Compute** | Cloud Run (`asia-east1`, 1 vCPU, 1 GiB RAM, `min-instances=0`, `max-instances=3`) | Tier 1 pricing with generous free tier; scales to zero when idle (~$0–$4/mo). |
| **Database** | Cloud SQL PostgreSQL 16 (`db-f1-micro`, 10 GB SSD, Zonal, `asia-east1`) | Lowest-cost managed PostgreSQL with automatic backups and Cloud Run Unix socket encryption (~$12–$15/mo). |
| **Redis** | **Deferred for M01–M05** *(Optional later: Memorystore Basic 1 GB in `asia-east1` ~$35–$40/mo)* | `medusa-config.ts` runs cleanly without Redis during initial deployment. |
| **Secrets** | Google Cloud Secret Manager | Integrates natively with both Medusa Cloud Run and Firebase App Hosting (`apps/main/apphosting.yaml`). |
| **Images** | Artifact Registry (`asia-east1`) | Free tier includes 0.5 GB/month storage. |

---

## 2. Prerequisites

1. Move the `Astralink-Commerce/` folder into its own Git repository (e.g., `github.com/isrmayank/Astralink-Commerce`).
2. Install the [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) and authenticate:
   ```bash
   gcloud auth login
   export PROJECT_ID="spartan-monument-v7cdj"
   export REGION="asia-east1"
   export FIREBASE_PROJECT_ID="spartan-monument-v7cdj"
   gcloud config set project "$PROJECT_ID"
   ```
3. Enable the required Google Cloud APIs:
   ```bash
   gcloud services enable \
     run.googleapis.com \
     sqladmin.googleapis.com \
     secretmanager.googleapis.com \
     artifactregistry.googleapis.com \
     cloudbuild.googleapis.com
   ```

---

## 3. Create Cloud SQL (PostgreSQL 16)

```bash
# 1. Create low-cost PostgreSQL 16 instance in Taiwan (asia-east1)
gcloud sql instances create astralink-commerce-pg \
  --database-version=POSTGRES_16 \
  --edition=enterprise \
  --tier=db-f1-micro \
  --storage-size=10 \
  --storage-type=SSD \
  --region="$REGION" \
  --availability-type=zonal \
  --backup-start-time=21:00

# 2. Create database and application user
gcloud sql databases create astralink_medusa --instance=astralink-commerce-pg

export DB_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=')"
gcloud sql users create medusa_app \
  --instance=astralink-commerce-pg \
  --password="$DB_PASSWORD"

# 3. Record the Cloud SQL connection name
export CLOUD_SQL_CONNECTION_NAME="$(gcloud sql instances describe astralink-commerce-pg --format='value(connectionName)')"
echo "CLOUD_SQL_CONNECTION_NAME=$CLOUD_SQL_CONNECTION_NAME"
```

Your Cloud Run `DATABASE_URL` uses the Cloud SQL Unix socket (encrypted automatically):
```text
postgres://medusa_app:<DB_PASSWORD>@localhost/astralink_medusa?host=/cloudsql/<CLOUD_SQL_CONNECTION_NAME>
```

---

## 4. Create Redis (Memorystore Basic 1 GB)

```bash
gcloud redis instances create astralink-commerce-redis \
  --size=1 \
  --region="$REGION" \
  --redis-version=redis_7_0 \
  --tier=basic \
  --network=default

export REDIS_HOST="$(gcloud redis instances describe astralink-commerce-redis --region="$REGION" --format='value(host)')"
export REDIS_PORT="$(gcloud redis instances describe astralink-commerce-redis --region="$REGION" --format='value(port)')"
echo "REDIS_URL=redis://${REDIS_HOST}:${REDIS_PORT}"
```

*(Tip: To keep sandbox isolated from production, use a separate Cloud SQL database `astralink_medusa_sandbox` and Redis DB index `/1`, e.g. `redis://${REDIS_HOST}:${REDIS_PORT}/1`.)*

---

## 5. Create Service Account & Store Secrets in Secret Manager

```bash
# 1. Dedicated least-privilege Cloud Run service account
gcloud iam service-accounts create astralink-commerce-sa \
  --display-name="Astralink Commerce Cloud Run SA"

export SA_EMAIL="astralink-commerce-sa@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/cloudsql.client"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor"

# 2. Store core secrets (repeat for Zoho Payments Sandbox & Zoho Books secrets)
printf '%s' "postgres://medusa_app:${DB_PASSWORD}@localhost/astralink_medusa?host=/cloudsql/${CLOUD_SQL_CONNECTION_NAME}" | \
  gcloud secrets create astralink-commerce-database-url --data-file=-

printf '%s' "redis://${REDIS_HOST}:${REDIS_PORT}/0" | \
  gcloud secrets create astralink-commerce-redis-url --data-file=-

openssl rand -hex 32 | tr -d '\n' | \
  gcloud secrets create astralink-commerce-jwt-secret --data-file=-

openssl rand -hex 32 | tr -d '\n' | \
  gcloud secrets create astralink-commerce-cookie-secret --data-file=-
```

Create the Zoho Payments (Sandbox) and Zoho Books secrets with the exact secret names referenced in `deploy/cloudrun-service.yaml`:
- `zoho-payments-account-id`, `zoho-payments-api-key`, `zoho-payments-signing-key`, `zoho-payments-webhook-signing-key`, `zoho-payments-client-id`, `zoho-payments-client-secret`, `zoho-payments-refresh-token`
- `zoho-books-org-id`, `zoho-books-client-id`, `zoho-books-client-secret`, `zoho-books-refresh-token`

---

## 6. Build & Push Container Image to Artifact Registry

```bash
gcloud artifacts repositories create astralink-commerce \
  --repository-format=docker \
  --location="$REGION" \
  --description="Astralink-Commerce Medusa v2 images"

cd Astralink-Commerce
gcloud builds submit --config deploy/cloudbuild.yaml --substitutions=_REGION="$REGION"
```

---

## 7. Run Migrations, Seed Catalog, and Create Admin User (Cloud Run Job)

Run database migrations and the Astralink seed script once via a Cloud Run Job so the web service stays stateless:

```bash
export IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/astralink-commerce/server:latest"

# 1. Create one-off migration + seed job
gcloud run jobs create astralink-commerce-setup \
  --image="$IMAGE" \
  --region="$REGION" \
  --service-account="$SA_EMAIL" \
  --set-cloudsql-instances="$CLOUD_SQL_CONNECTION_NAME" \
  --network=default \
  --subnet=default \
  --vpc-egress=private-ranges-only \
  --memory=1Gi \
  --set-secrets="DATABASE_URL=astralink-commerce-database-url:latest,REDIS_URL=astralink-commerce-redis-url:latest,JWT_SECRET=astralink-commerce-jwt-secret:latest,COOKIE_SECRET=astralink-commerce-cookie-secret:latest" \
  --set-env-vars="NODE_ENV=production,FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID},ZOHO_PAYMENTS_ENV=sandbox,ALLOW_LIVE_PAYMENTS=false" \
  --command="sh" \
  --args="-c,npx medusa db:migrate && npx medusa exec ./src/scripts/seed.ts"

# 2. Execute the job and inspect logs to copy your generated MEDUSA_* IDs & Publishable Keys!
gcloud run jobs execute astralink-commerce-setup --region="$REGION" --wait
```

Create your Medusa Admin Dashboard login user:
```bash
gcloud run jobs create astralink-commerce-admin-user \
  --image="$IMAGE" \
  --region="$REGION" \
  --service-account="$SA_EMAIL" \
  --set-cloudsql-instances="$CLOUD_SQL_CONNECTION_NAME" \
  --set-secrets="DATABASE_URL=astralink-commerce-database-url:latest,JWT_SECRET=astralink-commerce-jwt-secret:latest,COOKIE_SECRET=astralink-commerce-cookie-secret:latest" \
  --command="sh" \
  --args="-c,npx medusa user -e astralinkpublishing@gmail.com -p CHANGE_THIS_STRONG_PASSWORD"

gcloud run jobs execute astralink-commerce-admin-user --region="$REGION" --wait
# Delete the one-time admin-user job immediately after execution so the password is not retained in job args:
gcloud run jobs delete astralink-commerce-admin-user --region="$REGION" --quiet
```

---

## 8. Single Google Cloud Shell Bootstrap Command (Audit-First)

Run this single command in **Google Cloud Shell** to clone/update the repository and run a **read-only infrastructure audit + monthly cost estimate** for `spartan-monument-v7cdj` in `asia-east1` (zero resources created or deployed):

```bash
REPO_DIR="$HOME/experimental-mono-repo-Astralink" && ( [ -d "$REPO_DIR/.git" ] && git -C "$REPO_DIR" pull --ff-only origin main || git clone --branch main https://github.com/isrmayank/experimental-mono-repo-Astralink.git "$REPO_DIR" ) && cd "$REPO_DIR/apps/main/Astralink-Commerce" && bash ./scripts/cloudshell-bootstrap.sh
```

After reviewing the audit output and estimated monthly cost (~$12–$20/mo in `asia-east1`, Redis deferred), execute only the approved next step from `apps/main/Astralink-Commerce`:

```bash
# 1. Provision & deploy Medusa v2 in asia-east1
#    (production seed: demo products & promo codes DISABLED; Redis deferred; live payments DISABLED;
#     grants Firebase App Hosting backend `astralink-main` secret-level Secret Manager access without
#     modifying the managed App Hosting Cloud Run service directly)
bash ./scripts/cloudshell-bootstrap.sh --apply --confirm-apply

# 2. Uncomment the 9 Secret Manager bindings in `apps/main/apphosting.yaml` and push to `main`
#    so Firebase App Hosting performs a clean managed rollout.

# 3. Verify live Medusa + Main + Bookstore connectivity
node ./scripts/verify-medusa-connectivity.mjs \
  --medusa-url="https://<your-cloud-run-url>" \
  --main-url="https://astralink.in"
```

> **Existing Firebase Project & Least-Privilege IAM Notes:**
> - Main and Admin share Firebase project `spartan-monument-v7cdj` and Firestore database `ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986`.
> - Runtime SA (`astralink-commerce-sa`) receives secret-level `roles/secretmanager.secretAccessor` only on its 4 runtime secrets, repository-level `roles/artifactregistry.reader`, `roles/cloudsql.client`, and `roles/datastore.user` conditioned strictly to the existing Firestore database.
> - Setup Job SA (`astralink-commerce-setup-sa`) receives `roles/secretmanager.secretVersionAdder` only on the 8 individual App Hosting handoff secrets (`astralink-main-medusa-*`) so generated keys and IDs transfer directly to Secret Manager without ever appearing in logs.
> - Firebase App Hosting (`astralink-main`) reads those 9 secrets natively via `apps/main/apphosting.yaml` with secret-level `roles/secretmanager.secretAccessor`—never mutating the managed Cloud Run service directly.

---

## 9. Complete Environment Variables for Main, Admin & Bookstore (M01–M05)

After `seed.ts` completes (via `deploy/cloudrun-setup-job.yaml` or local Docker), configure these variables in **Astralink Main → Settings → Secrets** (server-side only; never prefix with `VITE_`):

| Variable | Source / Value |
| --- | --- |
| `MEDUSA_BACKEND_URL` | Cloud Run service URL or custom domain (e.g., `https://commerce.astralink.in`, no trailing `/`) |
| `ASTRALINK_COMMERCE_INTERNAL_TOKEN` | Exact secret stored in Secret Manager (`astralink-commerce-internal-token`) |
| `MEDUSA_PUBLISHABLE_KEY` | Publishable key (`pk_...`) for **Astralink Publishing Services Storefront Key** |
| `MEDUSA_BOOKSTORE_PUBLISHABLE_KEY` | Publishable key (`pk_...`) for **Astralink Bookstore Storefront Key** |
| `MEDUSA_ADMIN_API_TOKEN` | Secret API key (`sk_...`) for **Astralink Admin Store Server Key** (redacted from logs; create/rotate in Medusa Admin → Settings → Secret API Keys or capture via `ASTRALINK_BOOTSTRAP_ENV_OUT`) |
| `MEDUSA_REGION_ID` | India region ID (`reg_...`) printed by `seed.ts` |
| `MEDUSA_SALES_CHANNEL_ID` | `Astralink Publishing Services` channel ID (`sc_...`) |
| `MEDUSA_BOOKSTORE_SALES_CHANNEL_ID` | `Astralink Bookstore` channel ID (`sc_...`) |
| `MEDUSA_STOCK_LOCATION_ID` | `Astralink Jaipur Press & Warehouse` location ID (`sloc_...`) |
| `MEDUSA_CURRENCY_CODE` | `inr` |
| `MEDUSA_PAYMENT_PROVIDER_ID` | `pp_zoho-payments_zoho-payments` |
| `MEDUSA_PLANS_CATEGORY_HANDLE` | `publishing-plans` |
| `MEDUSA_PLANS_COLLECTION_HANDLE` | `astralink-publishing-plans` |
| `FIREBASE_PROJECT_ID` | `spartan-monument-v7cdj` |
| `ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID` | `ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986` |
| `ASTRALINK_ADMIN_EMAILS` | `astralinkpublishing@gmail.com` |

**Admin (`apps/admin`) & Bookstore (`apps/bookstore`) Frontend Variables (Non-Secret Origins Only):**
- Set `VITE_PUBLISHING_API_URL` and `VITE_ASTRALINK_PUBLISHING_ORIGIN` to the Astralink Main HTTPS origin so Admin (`/api/medusa/admin/*`) and Bookstore (`/api/medusa/bookstore/*`) route all commerce traffic securely through Main's server-side proxy.

---

## 10. M01–M05 Verification & M06–M07 Deferral Checklist

1. Confirm `GET <MEDUSA_BACKEND_URL>/store/astralink/health` returns `"status": "ok"` with `databaseReachable`, `indiaRegionConfigured`, `publishingChannelConfigured`, `bookstoreChannelConfigured`, `stockLocationConfigured`, `customerRegistryConfigured`, and `internalTransportConfigured` all `true`.
2. Verify all 5 publishing plans (`starlite`, `nova`, `orbit`, `galaxy`, `infinity`) load from Medusa in Main (`GET /api/medusa/plans` returns `"source": "medusa"`).
3. Verify Bookstore catalogue, Admin Store workspace, carts, promotions (`WELCOME10`, `AUTHOR500`), PIN shipping quotes, and order/fulfilment views connect live.
4. Keep **Zoho Payments** and **Zoho Books** deferred (`ZOHO_PAYMENTS_ENV=sandbox`, `ALLOW_LIVE_PAYMENTS=false`) until M06–M07 approval.
