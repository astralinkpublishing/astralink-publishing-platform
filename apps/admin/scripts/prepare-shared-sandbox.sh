#!/usr/bin/env bash
# Cloud Shell. Prepare storage only. Never switch project defaults, deploy or change IAM.
set -euo pipefail
project=spartan-monument-v7cdj
db=astralink-sandbox
bucket=$project-sandbox
region=asia-east1
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ "$number" == 709922153883 ]] || { echo "Unexpected project"; exit 1; }
databases=$(gcloud firestore databases list --project="$project" --format='value(name)')
if ! grep -Fxq "projects/$project/databases/$db" <<<"$databases"; then
  gcloud firestore databases create --project="$project" --database="$db" --location="$region" --type=firestore-native --quiet
fi
gcloud firestore databases describe --project="$project" --database="$db" --format=json |
  jq -e --arg db "projects/$project/databases/$db" --arg loc "$region" '
    select(.name==$db and .locationId==$loc and .type=="FIRESTORE_NATIVE") | {name,locationId,type}'
buckets=$(gcloud storage buckets list --project="$project" --format='value(name)')
if ! grep -Fxq "$bucket" <<<"$buckets"; then
  gcloud storage buckets create "gs://$bucket" --project="$project" --location="$region" \
    --uniform-bucket-level-access --public-access-prevention --retention-period=PT1H --quiet
fi
token=$(gcloud auth print-access-token)
curl -fsS -H "Authorization: Bearer $token" "https://storage.googleapis.com/storage/v1/b/$bucket" |
  jq -e --arg name "$bucket" --arg id "$number" --arg loc "$region" '
    select(.name==$name and (.projectNumber|tostring)==$id and (.location|ascii_downcase)==$loc
      and .iamConfiguration.uniformBucketLevelAccess.enabled==true
      and .iamConfiguration.publicAccessPrevention=="enforced"
      and (.retentionPolicy.retentionPeriod|tonumber)>0) | {name,location,retentionSeconds:.retentionPolicy.retentionPeriod}'
echo "Sandbox database and private bucket checked. No IAM or traffic changes."
