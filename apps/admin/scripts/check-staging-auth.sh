#!/usr/bin/env bash
# No deploy, account lookup, API enablement or policy mutation.
set -euo pipefail
set +x
p=spartan-monument-v7cdj
sa="astralink-api-staging@$p.iam.gserviceaccount.com"
cloud(){ gcloud --quiet --project="$p" "$@"; }
author=$(jq -er '.localId|select(test("^astralink09_author_[a-f0-9]{16}$"))' "$HOME/.astralink-test/author.json")
staff=$(jq -er '.localId|select(test("^astralink09_staff_[a-f0-9]{16}$"))' "$HOME/.astralink-test/staff.json")
cloud run revisions describe astralink-publishing-staging-00001-2tj --region=asia-east1 --format=json |
  jq -e --arg a "$author" --arg s "$staff" --arg sa "$sa" --arg p "$p" '
  (.spec.containers[0].env | map({key:.name,value:.value}) | from_entries) as $e |
  {identity:(.spec.serviceAccountName==$sa),project:($e.GOOGLE_CLOUD_PROJECT==$p),
   database:($e.ASTRALINK_DATABASE_ID=="astralink-sandbox"),
   author:($e.RAZORPAY_TEST_AUTHOR_UID==$a),
   allowlist:((($e.ASTRALINK_SANDBOX_UIDS // "")|split(",")|sort)==([$a,$s]|sort))}'
echo 'Auth permission check'
token=$(cloud auth print-access-token)
curl -sS --max-time 30 -H "Authorization: Bearer $token" -H "x-goog-user-project: $p" \
  -H 'Content-Type: application/json' \
  -d "$(jq -nc --arg sa "$sa" --arg p "$p" '{accessTuple:{principal:$sa,fullResourceName:("//cloudresourcemanager.googleapis.com/projects/"+$p),permission:"firebaseauth.users.get"}}')" \
  https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot |
  jq '{overallAccessState,error:.error.status,reason:.error.details[0].reason}'
unset token
cloud logging read "protoPayload.serviceName=\"identitytoolkit.googleapis.com\" AND protoPayload.authenticationInfo.principalEmail=\"$sa\" AND protoPayload.status.code=7" \
  --freshness=24h --limit=10 --format=json |
  jq '{deniedLogs:length,permissions:[.[].protoPayload.authorizationInfo[]? | select(.granted==false) | .permission]|unique}'
