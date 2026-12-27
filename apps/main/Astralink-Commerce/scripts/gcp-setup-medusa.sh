#!/usr/bin/env bash
# ==============================================================================
# Astralink-Commerce (Medusa v2) — Approval-Gated Google Cloud Setup Automation
# ==============================================================================
# Target Project   : spartan-monument-v7cdj (override via PROJECT_ID)
# Preferred Region : asia-east1             (override via REGION)
#
# Modes (DEFAULTS STRICTLY TO READ-ONLY --check):
#   --check                             (DEFAULT, READ-ONLY) Audits active GCP
#                                       project, billing, existing Cloud SQL,
#                                       Secret Manager, Cloud Run, App Hosting
#                                       backends, and prints estimated monthly
#                                       costs in asia-east1.
#   --secrets-only                      Generates strong JWT_SECRET, COOKIE_SECRET,
#                                       and ASTRALINK_COMMERCE_INTERNAL_TOKEN
#                                       directly into Secret Manager (zero echo).
#   --apply --confirm-apply             Executes idempotent provisioning, DB
#                                       migration + production-safe seed (NO demo
#                                       products or promos), Secret Manager sync
#                                       for Firebase App Hosting (`apphosting.yaml`),
#                                       least-privilege resource-scoped IAM, and
#                                       Medusa Cloud Run deployment.
#   --grant-apphosting-access[=<ID>]    Grants Firebase App Hosting backend (default
#                                       `astralink-main`) secret-level Secret Manager
#                                       read access ONLY on the 9 Medusa secrets
#                                       referenced in `apps/main/apphosting.yaml`
#                                       (NEVER modifies the managed Cloud Run service).
#   --export-main-env                   Writes Main Medusa config from Secret Manager
#                                       to a restricted (chmod 600) local file
#                                       (./.env.main.medusa) without printing secrets.
#
# Guardrails:
#   - Preserves existing Firebase project (`spartan-monument-v7cdj`) and Firestore DB.
#   - Reuses an existing Cloud SQL instance if `CLOUD_SQL_INSTANCE` already exists.
#   - Never modifies the managed Firebase App Hosting `astralink-main` Cloud Run service.
#   - Keeps Redis deferred, demo products & promo seeds disabled, and live payments locked.
#   - Never prints secret values to stdout, stderr, Cloud Logging, or Git.
# ==============================================================================

set -euo pipefail

MODE="check"
CONFIRM_APPLY="false"
ROTATE_SECRETS="false"
APPHOSTING_BACKEND="${APPHOSTING_BACKEND_ID:-astralink-main}"
GRANT_APPHOSTING_ON_APPLY="true"

for arg in "$@"; do
  case "$arg" in
    --check) MODE="check" ;;
    --secrets-only) MODE="secrets-only" ;;
    --apply) MODE="apply" ;;
    --confirm-apply) CONFIRM_APPLY="true" ;;
    --rotate-secrets) ROTATE_SECRETS="true" ;;
    --apphosting-backend=*)
      APPHOSTING_BACKEND="${arg#*=}"
      ;;
    --skip-apphosting-grant)
      GRANT_APPHOSTING_ON_APPLY="false"
      ;;
    --grant-apphosting-access)
      MODE="grant-apphosting"
      ;;
    --grant-apphosting-access=*)
      APPHOSTING_BACKEND="${arg#*=}"
      MODE="grant-apphosting"
      ;;
    --export-main-env) MODE="export-main" ;;
    *)
      echo "Unknown flag: $arg" >&2
      echo "Usage: $0 [--check | --secrets-only [--rotate-secrets] | --apply --confirm-apply [--apphosting-backend=<ID>] | --grant-apphosting-access[=<ID>] | --export-main-env]" >&2
      exit 2
      ;;
  esac
done

if ! command -v gcloud >/dev/null 2>&1; then
  echo "[error] Google Cloud CLI (gcloud) is not installed in this environment." >&2
  exit 1
fi

PROJECT_ID="${PROJECT_ID:-spartan-monument-v7cdj}"
REGION="${REGION:-asia-east1}"
FIREBASE_PROJECT_ID="${FIREBASE_PROJECT_ID:-spartan-monument-v7cdj}"
FIRESTORE_DB_ID="${ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID:-ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986}"
ADMIN_EMAILS="${ASTRALINK_ADMIN_EMAILS:-astralinkpublishing@gmail.com}"
CLOUD_SQL_INSTANCE="${CLOUD_SQL_INSTANCE:-astralink-commerce-pg}"
CLOUD_SQL_DB="${CLOUD_SQL_DB:-astralink_medusa}"
CLOUD_SQL_USER="${CLOUD_SQL_USER:-medusa_app}"
ARTIFACT_REPO="${ARTIFACT_REPO:-astralink-commerce}"
SERVICE_NAME="${SERVICE_NAME:-astralink-commerce}"
JOB_NAME="${JOB_NAME:-astralink-commerce-setup}"
RUNTIME_SA_NAME="${RUNTIME_SA_NAME:-astralink-commerce-sa}"
SETUP_SA_NAME="${SETUP_SA_NAME:-astralink-commerce-setup-sa}"
RUNTIME_SA_EMAIL="${RUNTIME_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
SETUP_SA_EMAIL="${SETUP_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

MEDUSA_RUNTIME_SECRETS=(
  "astralink-commerce-database-url"
  "astralink-commerce-jwt-secret"
  "astralink-commerce-cookie-secret"
  "astralink-commerce-internal-token"
)

# Individual Secret Manager entries mounted by Firebase App Hosting (`apps/main/apphosting.yaml`)
MAIN_HANDOFF_SECRETS=(
  "astralink-main-medusa-backend-url"
  "astralink-main-medusa-publishable-key"
  "astralink-main-medusa-bookstore-publishable-key"
  "astralink-main-medusa-admin-api-token"
  "astralink-main-medusa-region-id"
  "astralink-main-medusa-sales-channel-id"
  "astralink-main-medusa-bookstore-sales-channel-id"
  "astralink-main-medusa-stock-location-id"
)

APPHOSTING_REQUIRED_SECRETS=(
  "astralink-commerce-internal-token"
  "${MAIN_HANDOFF_SECRETS[@]}"
)

print_cost_estimate() {
  cat <<EOF

=== Estimated Monthly Infrastructure Cost (${REGION} — Taiwan, Tier 1) ===
Component                                     Config                                 Est. USD/mo    Est. INR/mo*
----------------------------------------------------------------------------------------------------------------
Cloud SQL for PostgreSQL 16 (Required)        db-f1-micro, zonal, 10 GB SSD          ~\$12 – \$15    ~₹1,050 – ₹1,300
Cloud Run Service (Medusa v2, Required)       1 vCPU, 1 GiB, min=0, max=1 (Tier 1)   ~\$0 – \$4      ~₹0 – ₹350
Cloud Run Setup Job (Migrate + Seed)          One-off execution (<2 min)             <\$0.10         <₹10
Google Cloud Secret Manager (12 secrets)      6 versions free + \$0.06/version/mo    ~\$0.36 – \$1   ~₹35 – ₹90
Artifact Registry (1 container image)         0.5 GB free + \$0.10/GB/mo             ~\$0 – \$0.10   ~₹0 – ₹10
Cloud Build (Initial image build)             Within 120 free build-min/day          \$0             ₹0
----------------------------------------------------------------------------------------------------------------
BASE TOTAL (Redis Deferred — M01-M05)                                                ~\$12 – \$20    ~₹1,050 – ₹1,750
DEFERRED: Memorystore Redis Basic 1 GB        (Deferred until multi-instance scale)  +\$35 – \$40    +₹3,000 – ₹3,450
* Estimates are indicative based on GCP asia-east1 Tier 1 list pricing (excluding GST); actual usage depends on traffic and whether an existing Cloud SQL instance is reused.
EOF
}

ensure_empty_secret_container() {
  local secret_name="$1"
  if ! gcloud secrets describe "$secret_name" --project="$PROJECT_ID" >/dev/null 2>&1; then
    gcloud secrets create "$secret_name" \
      --project="$PROJECT_ID" \
      --replication-policy="automatic" >/dev/null
    echo "[secret] Created Secret Manager container: $secret_name"
  fi
}

ensure_secret_from_stdin() {
  local secret_name="$1"
  if gcloud secrets describe "$secret_name" --project="$PROJECT_ID" >/dev/null 2>&1; then
    local version_count
    version_count="$(gcloud secrets versions list "$secret_name" --project="$PROJECT_ID" --format='value(name)' 2>/dev/null | wc -l | tr -d ' ')"
    if [ "$version_count" = "0" ] || [ "$ROTATE_SECRETS" = "true" ]; then
      gcloud secrets versions add "$secret_name" --project="$PROJECT_ID" --data-file=- >/dev/null
      echo "[secret] Stored secret version for $secret_name (value suppressed)."
    else
      cat >/dev/null
      echo "[secret] Preserved existing secret $secret_name (pass --rotate-secrets to rotate)."
    fi
  else
    gcloud secrets create "$secret_name" \
      --project="$PROJECT_ID" \
      --replication-policy="automatic" \
      --data-file=- >/dev/null
    echo "[secret] Created secret $secret_name (value suppressed)."
  fi
}

generate_core_secrets() {
  openssl rand -hex 32 | tr -d '\n' | ensure_secret_from_stdin "astralink-commerce-jwt-secret"
  openssl rand -hex 32 | tr -d '\n' | ensure_secret_from_stdin "astralink-commerce-cookie-secret"
  # 36 random bytes -> 48 URL-safe chars matching /^[A-Za-z0-9_-]{32,128}$/
  openssl rand -base64 36 | tr '+/' '-_' | tr -d '=\n' | ensure_secret_from_stdin "astralink-commerce-internal-token"
}

grant_secret_role() {
  local secret_name="$1"
  local member="$2"
  local role="$3"
  gcloud secrets add-iam-policy-binding "$secret_name" \
    --project="$PROJECT_ID" \
    --member="$member" \
    --role="$role" >/dev/null
}

grant_apphosting_secret_access() {
  local backend_id="$1"
  echo "=== Granting Firebase App Hosting Backend ('$backend_id') Secret-Level Access ==="
  echo "[info] Managed Firebase App Hosting Cloud Run service is NOT modified directly."

  if command -v firebase >/dev/null 2>&1; then
    local secret_csv
    secret_csv="$(IFS=,; echo "${APPHOSTING_REQUIRED_SECRETS[*]}")"
    if firebase apphosting:secrets:grantaccess "$secret_csv" \
      --backend="$backend_id" \
      --project="$FIREBASE_PROJECT_ID" >/dev/null 2>&1; then
      echo "[ok] Granted Firebase App Hosting backend '$backend_id' access via firebase CLI on all 9 Medusa secrets."
      return 0
    fi
  fi

  # Fallback: resolve the App Hosting backend runtime service account read-only and grant secret-level IAM
  local apphosting_sa="${APPHOSTING_RUNTIME_SA:-}"
  if [ -z "$apphosting_sa" ]; then
    apphosting_sa="$(gcloud run services describe "$backend_id" \
      --project="$PROJECT_ID" \
      --region="$REGION" \
      --format='value(spec.template.spec.serviceAccountName)' 2>/dev/null || true)"
  fi
  if [ -z "$apphosting_sa" ]; then
    echo "[warn] Could not auto-detect runtime service account for App Hosting backend '$backend_id'."
    echo "       Run once after authenticating Firebase CLI:"
    echo "       firebase apphosting:secrets:grantaccess $(IFS=,; echo "${APPHOSTING_REQUIRED_SECRETS[*]}") --backend=${backend_id} --project=${FIREBASE_PROJECT_ID}"
    return 0
  fi

  for s in "${APPHOSTING_REQUIRED_SECRETS[@]}"; do
    grant_secret_role "$s" "serviceAccount:${apphosting_sa}" "roles/secretmanager.secretAccessor"
  done
  echo "[ok] Granted secret-level roles/secretmanager.secretAccessor to App Hosting SA ($apphosting_sa) on the 9 Medusa secrets."
  echo "[next] Uncomment the 9 secret bindings in apps/main/apphosting.yaml and push to main for a managed App Hosting rollout."
}

export_main_env_file() {
  local out_file="${MAIN_ENV_OUT:-$(pwd)/.env.main.medusa}"
  echo "=== Exporting Main Server Medusa Config from Secret Manager to Restricted File ==="
  local backend_url region_id pub_sc book_sc stock_loc internal_tok pub_key book_key admin_tok
  backend_url="$(gcloud secrets versions access latest --secret='astralink-main-medusa-backend-url' --project="$PROJECT_ID" 2>/dev/null || true)"
  region_id="$(gcloud secrets versions access latest --secret='astralink-main-medusa-region-id' --project="$PROJECT_ID" 2>/dev/null || true)"
  pub_sc="$(gcloud secrets versions access latest --secret='astralink-main-medusa-sales-channel-id' --project="$PROJECT_ID" 2>/dev/null || true)"
  book_sc="$(gcloud secrets versions access latest --secret='astralink-main-medusa-bookstore-sales-channel-id' --project="$PROJECT_ID" 2>/dev/null || true)"
  stock_loc="$(gcloud secrets versions access latest --secret='astralink-main-medusa-stock-location-id' --project="$PROJECT_ID" 2>/dev/null || true)"
  internal_tok="$(gcloud secrets versions access latest --secret='astralink-commerce-internal-token' --project="$PROJECT_ID" 2>/dev/null || true)"
  pub_key="$(gcloud secrets versions access latest --secret='astralink-main-medusa-publishable-key' --project="$PROJECT_ID" 2>/dev/null || true)"
  book_key="$(gcloud secrets versions access latest --secret='astralink-main-medusa-bookstore-publishable-key' --project="$PROJECT_ID" 2>/dev/null || true)"
  admin_tok="$(gcloud secrets versions access latest --secret='astralink-main-medusa-admin-api-token' --project="$PROJECT_ID" 2>/dev/null || true)"

  umask 077
  node -e '
    const fs = require("node:fs");
    const lines = [
      "# Exported securely from Google Cloud Secret Manager (chmod 600). DO NOT COMMIT.",
      `FIREBASE_PROJECT_ID=${process.argv[11]}`,
      `ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID=${process.argv[12]}`,
      `ASTRALINK_ADMIN_EMAILS=${process.argv[13]}`,
      `MEDUSA_BACKEND_URL=${process.argv[2]}`,
      `MEDUSA_REGION_ID=${process.argv[3]}`,
      `MEDUSA_SALES_CHANNEL_ID=${process.argv[4]}`,
      `MEDUSA_BOOKSTORE_SALES_CHANNEL_ID=${process.argv[5]}`,
      `MEDUSA_STOCK_LOCATION_ID=${process.argv[6]}`,
      "MEDUSA_CURRENCY_CODE=inr",
      "MEDUSA_PAYMENT_PROVIDER_ID=pp_zoho-payments_zoho-payments",
      "MEDUSA_PLANS_CATEGORY_HANDLE=publishing-plans",
      "MEDUSA_PLANS_COLLECTION_HANDLE=astralink-publishing-plans",
      `ASTRALINK_COMMERCE_INTERNAL_TOKEN=${process.argv[7]}`,
      `MEDUSA_PUBLISHABLE_KEY=${process.argv[8]}`,
      `MEDUSA_BOOKSTORE_PUBLISHABLE_KEY=${process.argv[9]}`,
      `MEDUSA_ADMIN_API_TOKEN=${process.argv[10]}`,
      ""
    ];
    fs.writeFileSync(process.argv[1], lines.join("\n"), { mode: 0o600 });
  ' "$out_file" "$backend_url" "$region_id" "$pub_sc" "$book_sc" "$stock_loc" "$internal_tok" "$pub_key" "$book_key" "$admin_tok" "$FIREBASE_PROJECT_ID" "$FIRESTORE_DB_ID" "$ADMIN_EMAILS"
  unset internal_tok pub_key book_key admin_tok
  echo "[ok] Wrote restricted Main env file (chmod 600): $out_file (zero secrets echoed; delete when no longer needed)."
}

run_check() {
  echo "=============================================================================="
  echo " Astralink-Commerce (Medusa v2) — Read-Only Google Cloud Infrastructure Audit "
  echo "=============================================================================="
  echo "Target GCP Project   : $PROJECT_ID"
  echo "Preferred Region     : $REGION"
  echo "Firebase Project     : $FIREBASE_PROJECT_ID"
  echo "Firestore DB ID      : $FIRESTORE_DB_ID"
  echo "App Hosting Backend  : $APPHOSTING_BACKEND (integrated via apps/main/apphosting.yaml + Secret Manager)"
  echo "Redis                : DEFERRED (MEDUSA_FF_CACHING=false)"
  echo "Production Seed      : Demo products DISABLED | Promo seed data DISABLED"
  echo "Live Payments        : DISABLED (ZOHO_PAYMENTS_ENV=sandbox, ALLOW_LIVE_PAYMENTS=false)"
  echo ""
  echo "--- 1. Active gcloud Account & Project Billing ---"
  gcloud auth list --filter="status:ACTIVE" --format="table(account,status)" || true
  gcloud billing projects describe "$PROJECT_ID" --format="table(projectId,billingEnabled,billingAccountName)" 2>/dev/null || echo "(unable to read billing state — verify billing permissions on $PROJECT_ID)"
  echo ""
  echo "--- 2. Required API Status ---"
  gcloud services list --enabled --project="$PROJECT_ID" \
    --filter="config.name:(run.googleapis.com OR sqladmin.googleapis.com OR secretmanager.googleapis.com OR artifactregistry.googleapis.com OR cloudbuild.googleapis.com OR firebaseapphosting.googleapis.com)" \
    --format="table(config.name,state)" 2>/dev/null || echo "(unable to list enabled APIs)"
  echo ""
  echo "--- 3. Existing Cloud SQL PostgreSQL Instances (Checked to Avoid Duplicates) ---"
  gcloud sql instances list --project="$PROJECT_ID" --format="table(name,region,databaseVersion,settings.tier,state,connectionName)" 2>/dev/null || echo "(sqladmin API not enabled or no Cloud SQL instances visible)"
  echo ""
  echo "--- 4. Existing Astralink Secret Manager Entries (Names Only, No Values) ---"
  gcloud secrets list --project="$PROJECT_ID" --filter="name:astralink-" --format="table(name,createTime)" 2>/dev/null || echo "(Secret Manager API not enabled or no matching secrets)"
  echo ""
  echo "--- 5. Existing Cloud Run Services & Jobs ($REGION) ---"
  gcloud run services list --region="$REGION" --project="$PROJECT_ID" --format="table(metadata.name,status.url)" 2>/dev/null || echo "(Cloud Run API not enabled or no services in $REGION)"
  gcloud run jobs list --region="$REGION" --project="$PROJECT_ID" --format="table(metadata.name)" 2>/dev/null || true

  print_cost_estimate
  echo ""
  echo "[audit complete] Read-only check finished. ZERO resources were created, modified, or deployed."
  echo "To proceed ONLY after reviewing costs & approving:"
  echo "  bash ./scripts/cloudshell-bootstrap.sh --apply --confirm-apply"
  echo "Then uncomment the 9 Secret Manager bindings in apps/main/apphosting.yaml and push to main."
}

if [ "$MODE" = "check" ]; then
  run_check
  exit 0
fi

if [ "$MODE" = "secrets-only" ]; then
  echo "=== Creating/Verifying Core Medusa Secrets in Secret Manager ($PROJECT_ID) ==="
  generate_core_secrets
  for s in "${MAIN_HANDOFF_SECRETS[@]}"; do
    ensure_empty_secret_container "$s"
  done
  echo "[ok] Core & App Hosting handoff secrets prepared in Secret Manager (values suppressed)."
  exit 0
fi

if [ "$MODE" = "grant-apphosting" ]; then
  grant_apphosting_secret_access "$APPHOSTING_BACKEND"
  exit 0
fi

if [ "$MODE" = "export-main" ]; then
  export_main_env_file
  exit 0
fi

if [ "$MODE" = "apply" ]; then
  if [ "$CONFIRM_APPLY" != "true" ]; then
    print_cost_estimate
    echo "" >&2
    echo "[blocked] --apply requires explicit approval flag: --apply --confirm-apply" >&2
    exit 2
  fi

  print_cost_estimate
  echo ""
  echo "=== 1. Enabling Required Google Cloud APIs ($PROJECT_ID) ==="
  gcloud services enable \
    run.googleapis.com \
    sqladmin.googleapis.com \
    secretmanager.googleapis.com \
    artifactregistry.googleapis.com \
    cloudbuild.googleapis.com \
    --project="$PROJECT_ID"

  echo "=== 2. Checking / Provisioning Cloud SQL PostgreSQL 16 ($CLOUD_SQL_INSTANCE in $REGION) ==="
  if gcloud sql instances describe "$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID" >/dev/null 2>&1; then
    echo "[reuse] Existing Cloud SQL instance '$CLOUD_SQL_INSTANCE' found; reusing without duplication."
  else
    gcloud sql instances create "$CLOUD_SQL_INSTANCE" \
      --project="$PROJECT_ID" \
      --database-version=POSTGRES_16 \
      --edition=enterprise \
      --tier=db-f1-micro \
      --storage-size=10 \
      --storage-type=SSD \
      --region="$REGION" \
      --availability-type=zonal \
      --backup-start-time=21:00
  fi

  if ! gcloud sql databases describe "$CLOUD_SQL_DB" --instance="$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID" >/dev/null 2>&1; then
    gcloud sql databases create "$CLOUD_SQL_DB" --instance="$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID"
  fi

  CLOUD_SQL_CONNECTION_NAME="$(gcloud sql instances describe "$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID" --format='value(connectionName)')"

  if ! gcloud secrets describe "astralink-commerce-database-url" --project="$PROJECT_ID" >/dev/null 2>&1; then
    DB_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=\n')"
    if gcloud sql users list --instance="$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID" --format='value(name)' | grep -qx "$CLOUD_SQL_USER"; then
      gcloud sql users set-password "$CLOUD_SQL_USER" --instance="$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID" --password="$DB_PASSWORD"
    else
      gcloud sql users create "$CLOUD_SQL_USER" --instance="$CLOUD_SQL_INSTANCE" --project="$PROJECT_ID" --password="$DB_PASSWORD"
    fi
    printf '%s' "postgres://${CLOUD_SQL_USER}:${DB_PASSWORD}@localhost/${CLOUD_SQL_DB}?host=/cloudsql/${CLOUD_SQL_CONNECTION_NAME}" | \
      ensure_secret_from_stdin "astralink-commerce-database-url"
    unset DB_PASSWORD
  else
    echo "[secret] Preserved existing astralink-commerce-database-url."
  fi

  echo "=== 3. Creating Core Secrets & App Hosting Handoff Secret Containers ==="
  generate_core_secrets
  for s in "${MAIN_HANDOFF_SECRETS[@]}"; do
    ensure_empty_secret_container "$s"
  done

  echo "=== 4. Creating Artifact Registry Repository ($ARTIFACT_REPO in $REGION) ==="
  if ! gcloud artifacts repositories describe "$ARTIFACT_REPO" --location="$REGION" --project="$PROJECT_ID" >/dev/null 2>&1; then
    gcloud artifacts repositories create "$ARTIFACT_REPO" \
      --project="$PROJECT_ID" \
      --repository-format=docker \
      --location="$REGION" \
      --description="Astralink-Commerce Medusa v2 images"
  fi

  echo "=== 5. Applying Least-Privilege, Resource-Scoped IAM Permissions ==="
  for sa_pair in "${RUNTIME_SA_NAME}:Astralink Commerce Runtime SA" "${SETUP_SA_NAME}:Astralink Commerce Setup Job SA"; do
    sa_id="${sa_pair%%:*}"
    sa_disp="${sa_pair#*:}"
    sa_mail="${sa_id}@${PROJECT_ID}.iam.gserviceaccount.com"
    if ! gcloud iam service-accounts describe "$sa_mail" --project="$PROJECT_ID" >/dev/null 2>&1; then
      gcloud iam service-accounts create "$sa_id" \
        --project="$PROJECT_ID" \
        --display-name="$sa_disp"
    fi
  done

  # 5a. Secret-level IAM (NEVER project-wide Secret Manager access)
  for s in "${MEDUSA_RUNTIME_SECRETS[@]}"; do
    grant_secret_role "$s" "serviceAccount:${RUNTIME_SA_EMAIL}" "roles/secretmanager.secretAccessor"
    grant_secret_role "$s" "serviceAccount:${SETUP_SA_EMAIL}" "roles/secretmanager.secretAccessor"
  done
  for s in "${MAIN_HANDOFF_SECRETS[@]}"; do
    # Only the short-lived setup Job SA can write generated Medusa keys/IDs into Secret Manager.
    grant_secret_role "$s" "serviceAccount:${SETUP_SA_EMAIL}" "roles/secretmanager.secretVersionAdder"
  done

  # 5b. Artifact Registry repository-scoped read access
  for sa_mail in "$RUNTIME_SA_EMAIL" "$SETUP_SA_EMAIL"; do
    gcloud artifacts repositories add-iam-policy-binding "$ARTIFACT_REPO" \
      --project="$PROJECT_ID" \
      --location="$REGION" \
      --member="serviceAccount:${sa_mail}" \
      --role="roles/artifactregistry.reader" >/dev/null
  done

  # 5c. Cloud SQL client connectivity (connect-only; cannot administer instances)
  for sa_mail in "$RUNTIME_SA_EMAIL" "$SETUP_SA_EMAIL"; do
    gcloud projects add-iam-policy-binding "$PROJECT_ID" \
      --member="serviceAccount:${sa_mail}" \
      --role="roles/cloudsql.client" \
      --condition=None >/dev/null
  done

  # 5d. Firestore access for runtime CustomerIdentityRegistry scoped strictly to the existing DB
  gcloud projects add-iam-policy-binding "$FIREBASE_PROJECT_ID" \
    --member="serviceAccount:${RUNTIME_SA_EMAIL}" \
    --role="roles/datastore.user" \
    --condition="expression=resource.name == \"projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DB_ID}\" || resource.name.startsWith(\"projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DB_ID}/\"),title=astralink_commerce_firestore_db_only,description=Restrict Medusa runtime Firestore access to the existing Astralink Firestore database" >/dev/null

  echo "=== 6. Building & Pushing Container Image via Cloud Build ==="
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
  COMMERCE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
  BUILD_SHORT_SHA="${BUILD_SHORT_SHA:-$(git -C "$COMMERCE_DIR" rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}"
  gcloud builds submit "$COMMERCE_DIR" \
    --project="$PROJECT_ID" \
    --config="${COMMERCE_DIR}/deploy/cloudbuild.yaml" \
    --substitutions="_REGION=${REGION},_REPOSITORY=${ARTIFACT_REPO},_SHORT_SHA=${BUILD_SHORT_SHA}"

  IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${ARTIFACT_REPO}/server:${BUILD_SHORT_SHA}"

  echo "=== 7. Running Production Migration + Seed Job BEFORE Service Startup (Demo Products & Promos DISABLED) ==="
  JOB_ENV_VARS="^|^NODE_ENV=production|MEDUSA_TELEMETRY_DISABLED=1|GCP_PROJECT_ID=${PROJECT_ID}|FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID}|ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID=${FIRESTORE_DB_ID}|ASTRALINK_ADMIN_EMAILS=${ADMIN_EMAILS}|ASTRALINK_SEED_DEMO_PRODUCTS=false|ASTRALINK_SEED_PROMOTIONS=false|ASTRALINK_SECRET_MANAGER_SYNC=true|ZOHO_PAYMENTS_ENV=sandbox|ALLOW_LIVE_PAYMENTS=false"
  gcloud run jobs deploy "$JOB_NAME" \
    --project="$PROJECT_ID" \
    --region="$REGION" \
    --image="$IMAGE" \
    --service-account="$SETUP_SA_EMAIL" \
    --set-cloudsql-instances="$CLOUD_SQL_CONNECTION_NAME" \
    --memory=1Gi \
    --cpu=1 \
    --task-timeout=600 \
    --max-retries=1 \
    --set-secrets="DATABASE_URL=astralink-commerce-database-url:latest,JWT_SECRET=astralink-commerce-jwt-secret:latest,COOKIE_SECRET=astralink-commerce-cookie-secret:latest,ASTRALINK_COMMERCE_INTERNAL_TOKEN=astralink-commerce-internal-token:latest" \
    --set-env-vars="$JOB_ENV_VARS" \
    --command="/app/scripts/run-setup-job.sh"

  gcloud run jobs execute "$JOB_NAME" --project="$PROJECT_ID" --region="$REGION" --wait

  echo "=== 8. Deploying Cloud Run Service ($SERVICE_NAME in $REGION; max-instances=1 while Redis Deferred, Live Payments Disabled) ==="
  # While Redis is disabled, pin max-instances=1 so MEDUSA_WORKER_MODE=shared avoids duplicate workflows/jobs.
  MAX_INSTANCES="${MAX_INSTANCES:-1}"
  SERVICE_ENV_VARS="^|^NODE_ENV=production|MEDUSA_WORKER_MODE=shared|MEDUSA_FF_CACHING=false|DISABLE_MEDUSA_ADMIN=false|RUN_MIGRATIONS_ON_STARTUP=false|FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID}|ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID=${FIRESTORE_DB_ID}|ASTRALINK_ADMIN_EMAILS=${ADMIN_EMAILS}|STORE_CORS=https://astralink.in,https://www.astralink.in,https://books.astralink.in|ADMIN_CORS=https://admin.astralink.in|AUTH_CORS=https://astralink.in,https://www.astralink.in,https://books.astralink.in,https://admin.astralink.in|ZOHO_PAYMENTS_ENV=sandbox|ALLOW_LIVE_PAYMENTS=false|ZOHO_PAYMENTS_DOMAIN=IN|ZOHO_BOOKS_DOMAIN=IN"
  gcloud run deploy "$SERVICE_NAME" \
    --project="$PROJECT_ID" \
    --region="$REGION" \
    --image="$IMAGE" \
    --service-account="$RUNTIME_SA_EMAIL" \
    --set-cloudsql-instances="$CLOUD_SQL_CONNECTION_NAME" \
    --port=9000 \
    --memory=1Gi \
    --cpu=1 \
    --cpu-boost \
    --concurrency=40 \
    --timeout=60 \
    --min-instances=0 \
    --max-instances="$MAX_INSTANCES" \
    --set-secrets="DATABASE_URL=astralink-commerce-database-url:latest,JWT_SECRET=astralink-commerce-jwt-secret:latest,COOKIE_SECRET=astralink-commerce-cookie-secret:latest,ASTRALINK_COMMERCE_INTERNAL_TOKEN=astralink-commerce-internal-token:latest" \
    --set-env-vars="$SERVICE_ENV_VARS" \
    --allow-unauthenticated

  SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"

  # Store discovered Cloud Run URL in Secret Manager only if unset or changed (never rotates existing credentials)
  EXISTING_BACKEND_URL="$(gcloud secrets versions access latest --secret='astralink-main-medusa-backend-url' --project="$PROJECT_ID" 2>/dev/null || true)"
  if [ "$EXISTING_BACKEND_URL" != "$SERVICE_URL" ]; then
    printf '%s' "$SERVICE_URL" | gcloud secrets versions add "astralink-main-medusa-backend-url" --project="$PROJECT_ID" --data-file=- >/dev/null
    echo "[secret] Updated astralink-main-medusa-backend-url with deployed service URL."
  else
    echo "[secret] Preserved unchanged astralink-main-medusa-backend-url."
  fi

  if [ "$GRANT_APPHOSTING_ON_APPLY" = "true" ]; then
    grant_apphosting_secret_access "$APPHOSTING_BACKEND"
  fi

  echo "=== Deployment Complete ==="
  echo "MEDUSA_BACKEND_URL=${SERVICE_URL}"
  echo "Next steps for Firebase App Hosting (managed rollout — do NOT mutate astralink-main Cloud Run directly):"
  echo "  1. Uncomment the 9 secret bindings in apps/main/apphosting.yaml and push to main."
  echo "  2. Verify live readiness:"
  echo "     node ./scripts/verify-medusa-connectivity.mjs --medusa-url=${SERVICE_URL} --main-url=https://astralink.in"
fi
