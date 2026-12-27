#!/usr/bin/env bash
# One read-only check inside the private API's runtime identity. No IAM edits.
set -euo pipefail
set +x
project=spartan-monument-v7cdj
region=asia-east1
sa=astralink-api-staging@$project.iam.gserviceaccount.com
revision=astralink-publishing-staging-00001-2tj
job=astralink-auth-check-2tj
image="$region-docker.pkg.dev/$project/astralink-staging/publishing-staging@sha256:71edc2a30827ee45506ebe284e41df2e96e8d9650ba47d98cc423b3d89853d56"
cloud(){ gcloud --quiet --project="$project" "$@"; }
[[ "${1:-}" == --run-once && $# == 1 ]] || exit 2
jobs=$(cloud run jobs list --region="$region" --format='value(metadata.name)')
if ! grep -Fxq "$job" <<<"$jobs"; then
  uid=$(cloud run revisions describe "$revision" --region="$region" --format=json |
    jq -er --arg sa "$sa" 'select(.spec.serviceAccountName==$sa) |
    .spec.containers[0].env[] | select(.name=="RAZORPAY_TEST_AUTHOR_UID") | .value')
  [[ "$uid" =~ ^astralink09_author_[a-f0-9]{16}$ ]] || exit 1
  probe=$(cat <<'JS'
const load=require("node:module").createRequire("/app/server/package.json");
const {initializeApp,applicationDefault,deleteApp}=load("firebase-admin/app");
const {getAuth}=load("firebase-admin/auth");
async function main(){
  const projectId="spartan-monument-v7cdj";
  const uid=process.env.PROBE_UID;
  if(!/^astralink09_author_[a-f0-9]{16}$/.test(uid)) throw Error();
  const credential=applicationDefault();
  const app=initializeApp({projectId,credential});
  let permission="unknown",lookup="unknown";
  try {
    const {access_token}=await credential.getAccessToken();
    const response=await fetch("https://cloudresourcemanager.googleapis.com/v1/projects/"+projectId+":testIamPermissions",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+access_token,"Content-Type":"application/json"},
      body:JSON.stringify({permissions:["firebaseauth.users.get"]})
    });
    permission=response.ok?((await response.json()).permissions?.includes("firebaseauth.users.get")?"granted":"not_granted"):"http_"+response.status;
  } catch {}
  try {
    const record=await getAuth(app).getUser(uid);
    lookup=record.uid!==uid?"mismatch":record.disabled?"disabled":!record.emailVerified?"unverified":"ok";
  } catch(e) {
    lookup=/^auth\/[a-z-]{1,60}$/.test(e.code)?e.code:"sdk_error";
  }
  console.log("ASTRALINK_AUTH_PROBE permission="+permission+" lookup="+lookup);
  await deleteApp(app);
}
main().catch(()=>{console.log("ASTRALINK_AUTH_PROBE startup_failed");process.exitCode=1;});
JS
)
  [[ "$probe" != *'~'* ]] || exit 2
  cloud run jobs create "$job" --region="$region" --image="$image" --service-account="$sa" \
    --command=node --args="^~^-e~${probe}" --set-env-vars="PROBE_UID=$uid" \
    --tasks=1 --max-retries=0 --task-timeout=90s --cpu=1 --memory=512Mi --wait
else
  echo 'Job already exists. Reading the original result only.'
fi
for attempt in 1 2 3 4 5; do
  result=$(cloud logging read "resource.type=\"cloud_run_job\" AND resource.labels.location=\"$region\" AND resource.labels.job_name=\"$job\" AND textPayload:\"ASTRALINK_AUTH_PROBE\"" --freshness=7d --limit=1 --format='value(textPayload)')
  if [[ "$result" =~ ^ASTRALINK_AUTH_PROBE\ permission=[a-z0-9_]+\ lookup=[a-z/_-]+$ ]]; then
    echo "$result"
    exit 0
  fi
  sleep 3
done
echo 'No verified probe result yet. Repeating this script only reads the existing job logs.'
exit 1
