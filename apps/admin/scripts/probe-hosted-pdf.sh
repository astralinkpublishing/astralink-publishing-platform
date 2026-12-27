#!/usr/bin/env bash
# Explicitly invoked from a verified snapshot. No public endpoint or runtime secrets.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
project=spartan-monument-v7cdj
region=asia-east1
registry="$region-docker.pkg.dev"
repo=astralink-staging
job=astralink-pdf-probe-98dee89
account=astralink-pdf-probe
email="$account@$project.iam.gserviceaccount.com"
image="$registry/$project/$repo/publishing-staging"
tag="$image:probe-98dee89"
[[ "${1:-}" == --run-once && $# == 1 ]] || { echo 'Expected --run-once'; exit 2; }
cloud(){ gcloud --quiet --project="$project" "$@"; }
[[ "$(cloud projects describe "$project" --format='value(projectNumber)')" == 709922153883 ]]
jobs=$(cloud run jobs list --region="$region" --format='value(metadata.name)')
if grep -Fxq "$job" <<<"$jobs"; then
  echo 'Probe already exists. No new execution.'
  cloud run jobs executions list --job="$job" --region="$region" --limit=1
  exit 0
fi
accounts=$(cloud iam service-accounts list --format='value(email)')
if grep -Fxq "$email" <<<"$accounts"; then
  echo 'Probe identity already exists. Stopping before reusing an unverified identity.'
  exit 1
fi
repos=$(cloud artifacts repositories list --location="$region" --format='value(name)')
if grep -Eq "(^|/)$repo$" <<<"$repos"; then
  cloud artifacts repositories describe "$repo" --location="$region" --format=json |
    jq -e '.format=="DOCKER" and .mode=="STANDARD_REPOSITORY"' >/dev/null
  cloud artifacts repositories get-iam-policy "$repo" --location="$region" --format=json |
    jq -e 'all(.bindings[]?.members[]?; .!="allUsers" and .!="allAuthenticatedUsers")' >/dev/null
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
ctx=$(node scripts/prepare-staging-image.mjs --paid-test)
echo 'Building the staging image with cached dependencies'
if ! docker build --progress=plain -t "$tag" "$ctx" >"$work/build.log" 2>&1; then
  tail -80 "$work/build.log" >&2
  exit 1
fi
tail -10 "$work/build.log"
[[ "$(docker image inspect "$tag" --format '{{.Config.User}}')" == node ]]
if ! grep -Eq "(^|/)$repo$" <<<"$repos"; then
  cloud artifacts repositories create "$repo" --location="$region" --repository-format=docker --description='Astralink isolated staging images'
fi
export DOCKER_CONFIG="$work"
printf '{"credHelpers":{"%s":"gcloud"}}\n' "$registry" > "$work/config.json"
docker push "$tag" 2>&1 | tee "$work/push.log" | tail -4
digest=$(sed -nE 's/.*digest: (sha256:[a-f0-9]{64}).*/\1/p' "$work/push.log" | tail -1)
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'No image digest. Probe stopped.'; exit 1; }
echo "Staging image: $image@$digest"
cloud iam service-accounts create "$account" --display-name='Astralink synthetic PDF check only'
echo 'Starting one synthetic job with zero retries'
status=0
cloud run jobs create "$job" --region="$region" --image="$image@$digest" \
  --service-account="$email" --command=node --args=scripts/check-paid-staging.mjs \
  --tasks=1 --max-retries=0 --task-timeout=90s --cpu=1 --memory=1Gi --wait || status=$?
cloud logging read "resource.type=\"cloud_run_job\" AND resource.labels.job_name=\"$job\" AND resource.labels.location=\"$region\"" \
  --freshness=20m --limit=80 --format='value(textPayload)' |
  awk '/Offline preflight OK|Synthetic bilingual agreement PDF|No usable sandbox|Chromium sandboxing failed|Permission denied|Error:|Cannot find module/{print substr($0,1,200)}' || true
if ((status)); then echo 'Hosted probe did not pass. No service deployed.'; exit "$status"; fi
echo 'Hosted PDF job completed. No service deployed.'
