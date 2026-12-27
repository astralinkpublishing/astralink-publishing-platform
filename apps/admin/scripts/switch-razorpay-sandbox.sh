#!/usr/bin/env bash
# Only the existing Razorpay test receiver. Never change the production services.
set -euo pipefail
cd "$(dirname "$0")/.."
p=spartan-monument-v7cdj
db=astralink-sandbox
service=astralink-razorpay-test
account="$service@$p.iam.gserviceaccount.com"
invoice=inv_UCEd9KA34FBZ8C
flags=(--project="$p" --region=asia-east1)
describe_receiver() {
  gcloud run services describe "$service" "${flags[@]}" --format=json
}
active_revision() {
  jq -er '[.status.traffic[]|select(.percent==100)] | if length==1 then .[0].revisionName else error("Expected one active test revision") end'
}
health_check() {
  curl --retry 3 --retry-all-errors --max-time 30 -fsS "$1/health" -o /dev/null &&
  [[ $(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data '{}' "$1/api/v1/webhooks/razorpay/test") == 400 ]]
}
before=$(describe_receiver)
old=$(active_revision <<<"$before")
echo "Previous test revision: $old"
[[ "$old" == astralink-razorpay-test-00001-r5g ]] || { echo 'Test revision changed. Inspect before switching.'; exit 1; }
jq -e --arg sa "$account" '.spec.template.spec.serviceAccountName==$sa' <<<"$before" >/dev/null
gcloud firestore databases describe --database="$db" --project="$p" --format=json |
 jq -e --arg path "projects/$p/databases/$db" '.name==$path and .locationId=="asia-east1" and .type=="FIRESTORE_NATIVE"' >/dev/null
src=$(bash scripts/prepare-razorpay-test.sh)
gcloud projects add-iam-policy-binding "$p" --member="serviceAccount:$account" --role=roles/datastore.user \
  --condition='expression=resource.name=="projects/spartan-monument-v7cdj/databases/astralink-sandbox",title=RazorpayNamedSandboxOnly' --quiet >/dev/null
tag="sandbox-$(date +%s)"
gcloud run deploy "$service" "${flags[@]}" --source="$src" --service-account="$account" \
  --no-traffic --tag="$tag" --quiet \
  --set-env-vars="ASTRALINK_BACKEND_MODE=staging,ASTRALINK_STAGING_START_CONFIRMED=true,ASTRALINK_STAGING_PROJECT_ID=$p,GOOGLE_CLOUD_PROJECT=$p,ASTRALINK_DATABASE_ID=$db,ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID=$p,ALLOW_LIVE_PAYMENTS=false,RAZORPAY_TEST_ENABLED=true,RAZORPAY_TEST_INVOICE_ID=$invoice,RAZORPAY_TEST_TOTAL_PAISE=1000000" \
  --set-secrets="RAZORPAY_TEST_KEYS=astralink-razorpay-test:1,RAZORPAY_TEST_WEBHOOK_SECRET=astralink-razorpay-webhook-test:1"
after=$(describe_receiver)
candidate=$(jq -ec --arg tag "$tag" '.status.traffic[]|select(.tag==$tag)' <<<"$after")
url=$(jq -er .url <<<"$candidate")
rev=$(jq -er .revisionName <<<"$candidate")
[[ "$url" == https://*.run.app && "$rev" == "$service"-* && "$rev" != "$old" ]]
health_check "$url" || { echo 'Candidate check failed. No traffic switched.'; exit 1; }
curl -fsS --max-time 30 -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  "https://firestore.googleapis.com/v1/projects/$p/databases/$db/documents/razorpay_test_invoices/$invoice" |
  jq -e --arg id "$invoice" '.fields |
    select(.invoiceId.stringValue==$id and .paymentEnvironment.stringValue=="sandbox" and
      .excludeFromCommercialReporting.booleanValue==true and .status.stringValue=="paid" and
      .totalPaise.integerValue=="1000000" and .paidPaise.integerValue=="1000000" and .outstandingPaise.integerValue=="0") |
    {status:.status.stringValue,paidINR:(.paidPaise.integerValue|tonumber/100),dueINR:0}'
[[ "$(describe_receiver | active_revision)" == "$old" ]]
gcloud run services update-traffic "$service" "${flags[@]}" --to-revisions="$rev=100" --remove-tags="$tag" --quiet
final=$(describe_receiver)
[[ "$(active_revision <<<"$final")" == "$rev" ]]
if ! health_check "$(jq -er .status.url <<<"$final")"; then
  echo "Final check failed. Restoring $old"
  gcloud run services update-traffic "$service" "${flags[@]}" --to-revisions="$old=100" --quiet
  exit 1
fi
echo "Test receiver switched: $rev"
echo "Database: $p/$db"
echo 'Startup invoice sync verified. A new signed webhook is still required to test delivery.'
