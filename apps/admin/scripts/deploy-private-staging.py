"""Phase 09 private API bootstrap and explicit diagnostics. No test data, keys or tokens in logs."""
import json
from pathlib import Path
import re
import subprocess
import sys
import time

import requests

P = "spartan-monument-v7cdj"
N = "709922153883"
REGION = "asia-east1"
SERVICE = "astralink-publishing-staging"
ACCOUNT = "astralink-api-staging"
SA = f"{ACCOUNT}@{P}.iam.gserviceaccount.com"
DB = "astralink-sandbox"
BUCKET = P + "-sandbox"
IMAGE = f"{REGION}-docker.pkg.dev/{P}/astralink-staging/publishing-staging@sha256:71edc2a30827ee45506ebe284e41df2e96e8d9650ba47d98cc423b3d89853d56"
BASE = f"https://run.googleapis.com/v2/projects/{P}/locations/{REGION}"
SERVICE_URL = BASE + "/services/" + SERVICE
URL = f"https://{SERVICE}-{N}.{REGION}.run.app"
ROLE = "astralinkStagingProbeReader"
PERMS = ["datastore.entities.get", "storage.buckets.get"]
EXPR = f'resource.name=="projects/{P}/databases/{DB}" || resource.name=="projects/_/buckets/{BUCKET}"'


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def cloud(*args):
    return subprocess.check_output(["gcloud", "--quiet", "--project="+P, *args], text=True).strip()


def request(method, url, **kwargs):
    return requests.request(method, url, timeout=90, allow_redirects=False, **kwargs)


def identities(headers, *, tokens_only=False):
    app = "1:709922153883:web:6484f9f1a0fd618ee22d3e"
    cfg = request("GET", f"https://firebase.googleapis.com/v1beta1/projects/{P}/webApps/{app}/config", headers=headers)
    require(cfg.status_code == 200 and cfg.json().get("projectId") == P, "Web app config unavailable")
    users = {}
    for role in ("author", "staff"):
        path = Path.home()/".astralink-test"/(role+".json")
        require(path.is_file() and not path.is_symlink() and path.stat().st_mode & 0o077 == 0, "Expected private "+role+" file")
        u = json.loads(path.read_text())
        uid = u["localId"]
        require(re.fullmatch("astralink09_"+role+"_[a-f0-9]{16}", uid)
                and u["email"] == uid+"@example.invalid" and u["targetProjectId"] == P, "Unexpected test identity")
        users[role] = u
    tokens = {}
    for role, user in users.items():
        res = request("POST", "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword",
                      params={"key":cfg.json()["apiKey"]}, json={"email":user["email"],"password":user["password"],"returnSecureToken":True})
        require(res.status_code == 200 and res.json().get("localId") == user["localId"], role+" sign-in failed")
        if tokens_only:
            tokens[role] = res.json()["idToken"]
            continue
        other = users["staff" if role=="author" else "author"]
        doc = f"https://firestore.googleapis.com/v1/projects/{P}/databases/{DB}/documents/users/"+other["localId"]
        denied = request("GET", doc, headers={"Authorization":"Bearer "+res.json()["idToken"]})
        require(denied.status_code == 403 and denied.json().get("error",{}).get("status")=="PERMISSION_DENIED", "Cross-user check failed")
        print(role, "login OK, cross-user read denied")
    if tokens_only:
        return tokens
    return [users[r]["localId"] for r in ("author","staff")]


def spec(ids):
    values = dict(ASTRALINK_BACKEND_MODE="staging", ASTRALINK_STAGING_START_CONFIRMED="true",
                  ASTRALINK_STAGING_PROJECT_ID=P, ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID=P,
                  GOOGLE_CLOUD_PROJECT=P, ASTRALINK_STAGING_PROJECT_NUMBER=N,
                  ASTRALINK_DATABASE_ID=DB, ASTRALINK_PRIVATE_BUCKET=BUCKET,
                  ASTRALINK_SANDBOX_UIDS=",".join(ids), RAZORPAY_TEST_AUTHOR_UID=ids[0],
                  ALLOW_LIVE_PAYMENTS="false", RAZORPAY_TEST_ENABLED="false",
                  ASTRALINK_STAGING_SIGNING_ENABLED="false", ASTRALINK_STAGING_INGRESS="cloud-run",
                  ASTRALINK_STAGING_CONFIG_PATH="/app/staging-test/config.json")
    return {"invokerIamDisabled":False,"template":{"serviceAccount":SA,"executionEnvironment":"EXECUTION_ENVIRONMENT_GEN2",
            "scaling":{"minInstanceCount":0,"maxInstanceCount":1},"maxInstanceRequestConcurrency":2,
            "containers":[{"image":IMAGE,"resources":{"limits":{"cpu":"1","memory":"1Gi"}},
                           "env":[{"name":k,"value":v} for k,v in values.items()]}]}}


def prepare_iam(headers):
    iam = f"https://iam.googleapis.com/v1/projects/{P}"
    role = request("GET",iam+"/roles/"+ROLE,headers=headers)
    account = request("GET",iam+"/serviceAccounts/"+SA,headers=headers)
    require(role.status_code in (200,404) and account.status_code in (200,404),"Cannot verify role and service identity")
    if role.status_code==200:
        require(sorted(role.json()["includedPermissions"])==PERMS and not role.json().get("deleted"),"Unexpected IAM role")
    if account.status_code==200:
        require(account.json().get("displayName")=="Astralink private API bootstrap" and not account.json().get("disabled"),"Unexpected service account")
    policy = json.loads(cloud("projects","get-iam-policy",P,"--format=json"))
    require(not any(b["role"] in ("roles/run.invoker","roles/run.servicesInvoker") and
                    set(b["members"]) & {"allUsers","allAuthenticatedUsers"} for b in policy["bindings"]),
            "Check project-wide Cloud Run invoker grants first")
    matches = [b for b in policy["bindings"] if "serviceAccount:"+SA in b["members"]]
    name = f"projects/{P}/roles/{ROLE}"
    require(all(b["role"]==name and b.get("condition",{}).get("expression")==EXPR for b in matches),"Unexpected service account permissions")
    if role.status_code==404:
        cloud("iam","roles","create",ROLE,"--title=Astralink staging metadata and document reads","--permissions="+",".join(PERMS),"--stage=GA")
    if account.status_code==404:
        cloud("iam","service-accounts","create",ACCOUNT,"--display-name=Astralink private API bootstrap")
    if not matches:
        cloud("projects","add-iam-policy-binding",P,"--member=serviceAccount:"+SA,"--role="+name,
              "--condition=title=OnlyAstralinkSandbox,expression="+EXPR,"--format=none")
        print("Sandbox read permissions granted. Waiting for propagation.")
        time.sleep(65)


def matches(response, key, value):
    try:
        body=response.json()
        return isinstance(body,dict) and body.get(key)==value
    except ValueError:
        return False


def check_plans(auth, headers, *, tokens=None, retry_invalid=False, base=URL):
    if tokens is None:
        tokens = identities(headers, tokens_only=True)
    invalid=0
    outcomes = []
    for role,token in tokens.items():
        response = request("GET",base+"/api/v1/website-publishing-plans",
                           headers={**auth,"Authorization":"Bearer "+token})
        try:
            data=response.json()
        except ValueError:
            data={}
        code=data.get("code","") if isinstance(data,dict) else ""
        if not isinstance(code,str) or not re.fullmatch("[A-Z_]{1,60}",code):
            code=""
        plans=data.get("plans",[]) if isinstance(data,dict) else []
        selected=[p for p in plans if isinstance(p,dict) and p.get("planId")=="astralink_razorpay_test_v1"] if isinstance(plans,list) else []
        print(role,"Firebase plans HTTP",response.status_code,code,"paid test visible:",bool(selected))
        if response.status_code==401 and code=="INVALID_TOKEN":
            invalid+=1
        if role=="author":
            outcomes.append(response.status_code==200 and len(selected)==1 and selected[0].get("basePricePaise")==100000
                            and selected[0].get("includedAuthorCopies")==5 and selected[0].get("testEnvironmentOnly") is True)
        else:
            outcomes.append(not selected and ((response.status_code==200 and isinstance(data,dict) and isinstance(data.get("plans"),list))
                             or (response.status_code==503 and code=="PLAN_CATALOG_UNAVAILABLE")))
    if retry_invalid and invalid==2:
        return None
    return all(outcomes)


def check(actual, headers=None):
    ready=actual.get("terminalCondition",{}).get("state")
    revision=actual.get("latestReadyRevision","").split("/")[-1]
    print("Ready:",ready,"revision:",revision,"ingress:",actual.get("ingress"),
          "default URL disabled:",actual.get("defaultUriDisabled",False))
    require(not actual.get("invokerIamDisabled") and actual["template"]["serviceAccount"]==SA
            and actual["template"]["containers"][0]["image"]==IMAGE,"Unexpected deployment. No changes made.")
    require(ready=="CONDITION_SUCCEEDED" and revision and not actual.get("reconciling"),"Service is not ready")
    require(not actual.get("defaultUriDisabled"),"Cloud Run default URL is disabled")
    primary=actual.get("uri","").rstrip("/")
    require(re.fullmatch(r"https://"+SERVICE+r"-[a-z0-9.-]+\.run\.app",primary),"Unexpected Cloud Run URI")
    auth={"X-Serverless-Authorization":"Bearer "+cloud("auth","print-identity-token")}
    verified=[]
    origin_checked=[]
    plan_access=None
    for base in dict.fromkeys([primary,URL]):
        plans=base+"/api/v1/website-publishing-plans"
        public=request("GET",base+"/healthz")
        public_plans=request("GET",plans)
        print(base,"anonymous health/plans",public.status_code,public_plans.status_code)
        require(public.status_code in (401,403,404) and public_plans.status_code in (401,403,404)
                and not matches(public_plans,"code","UNAUTHENTICATED"),"Unexpected anonymous access. Check IAM.")
        health=request("GET",base+"/healthz",headers=auth)
        denied=request("GET",plans,headers=auth)
        print("With Cloud Run identity, health/plans",health.status_code,denied.status_code,
              "Firebase token required:",matches(denied,"code","UNAUTHENTICATED"))
        health_ok=(health.status_code==200 and matches(health,"environment","staging") and matches(health,"status","ok")
                   and public.status_code in (401,403))
        if not health_ok and public.status_code==health.status_code==404:
            path=base+"/api/v1/staging/health"
            anon=request("GET",path)
            alternate=request("GET",path,headers=auth)
            print("API health alias, anonymous/with identity:",anon.status_code,alternate.status_code)
            health_ok=(anon.status_code in (401,403) and alternate.status_code==200 and
                       matches(alternate,"environment","staging") and matches(alternate,"status","ok"))
        if not health_ok:
            print("Health route unverified. Checking plans independently.")
        if not (denied.status_code==401 and matches(denied,"code","UNAUTHENTICATED") and public_plans.status_code in (401,403)):
            continue
        if base==URL and headers is not None:
            plan_access=check_plans(auth,headers)
        for client in ("website","admin","author"):
            origin=f"https://astralink-{client}-staging-{N}.{REGION}.run.app"
            pre=request("OPTIONS",plans,headers={**auth,"Origin":origin})
            require(pre.status_code==204 and pre.headers.get("Access-Control-Allow-Origin")==origin,"Origin check failed: "+client)
        reject=request("OPTIONS",plans,headers={**auth,"Origin":"https://astralink.in"})
        require(reject.status_code==403 and matches(reject,"code","ORIGIN_NOT_ALLOWED"),"Production origin denial not confirmed")
        origin_checked.append(base)
        print("Staging origins accepted, production origin denied")
        if not health_ok:
            continue
        verified.append(base)
        print("Private health, Firebase token requirement and origin checks passed for",base)
    require(URL in origin_checked,"Staging gateway or origin verification incomplete")
    if headers is not None:
        require(plan_access,"Firebase plan access not verified. No permissions changed.")
    require(URL in verified,"Plan checks completed but health endpoint still unverified.")


def temporary_auth_check(actual, headers):
    """Explicit opt-in. This permission covers the shared project, not individual users."""
    import secrets
    revision=SERVICE+"-00001-2tj"
    template=actual["template"]
    require(actual.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED"
            and not actual.get("reconciling") and not actual.get("invokerIamDisabled")
            and actual.get("latestReadyRevision","").split("/")[-1]==revision
            and template["serviceAccount"]==SA and template["containers"][0]["image"]==IMAGE,
            "Unexpected staging revision or identity")
    traffic=actual.get("trafficStatuses",[])
    require(any(t.get("revision","").split("/")[-1]==revision and t.get("percent")==100 for t in traffic),
            "Staging traffic does not match the tested revision")
    values={v["name"]:v.get("value") for v in template["containers"][0]["env"]}
    for key,expected in {"ALLOW_LIVE_PAYMENTS":"false","RAZORPAY_TEST_ENABLED":"false",
                         "ASTRALINK_STAGING_SIGNING_ENABLED":"false","ASTRALINK_DATABASE_ID":DB,
                         "GOOGLE_CLOUD_PROJECT":P}.items():
        require(values.get(key)==expected,"Unexpected staging settings")
    endpoint=URL+"/api/v1/website-publishing-plans"
    auth={"X-Serverless-Authorization":"Bearer "+cloud("auth","print-identity-token")}
    require(request("GET",endpoint).status_code==403,"Private gateway not confirmed")
    unauthorized=request("GET",endpoint,headers=auth)
    require(unauthorized.status_code==401 and matches(unauthorized,"code","UNAUTHENTICATED"),"Unexpected API response")
    tokens=identities(headers,tokens_only=True)
    name="astralinkAuthLookupTest"
    permission="firebaseauth.users.get"
    role=f"projects/{P}/roles/{name}"
    role_url="https://iam.googleapis.com/v1/"+role
    info=request("GET",role_url,headers=headers)
    if info.status_code==404:
        cloud("iam","roles","create",name,"--title=Astralink temporary Auth lookup","--permissions="+permission,"--stage=GA")
        info=request("GET",role_url,headers=headers)
    require(info.status_code==200 and info.json().get("includedPermissions")==[permission]
            and info.json().get("stage")=="GA" and not info.json().get("deleted"),"Unexpected custom role")
    title="StagingLookup"+secrets.token_hex(6)
    expires=time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime(time.time()+600))
    condition=f'''--condition=title={title},expression=request.time < timestamp("{expires}")'''
    args=("--member=serviceAccount:"+SA,"--role="+role,condition,"--format=none")
    print("Project-wide Auth lookup only. Binding expiry (UTC):",expires)
    try:
        cloud("projects","add-iam-policy-binding",P,*args)
        for wait in (60,60,90):
            time.sleep(wait)
            result=check_plans(auth,headers,tokens=tokens,retry_invalid=True)
            if result is not None:
                require(result,"Plan isolation check failed")
                print("PASS: author sees ₹1,000 and five copies. Staff cannot see this plan.")
                return
        raise SystemExit("Token verification still blocked after propagation window.")
    finally:
        try:
            cloud("projects","remove-iam-policy-binding",P,*args)
            print("Temporary Auth binding removed. Custom role definition retained.")
        except subprocess.CalledProcessError:
            print("Removal not confirmed. Time condition expires at",expires)
            raise


def main():
    require(sys.argv[1:] in (["--temporary-auth-check"],["--verify-only"],["--check-plans"],["--create-private"]),"Expected --temporary-auth-check, --verify-only, --check-plans or --create-private")
    require(cloud("projects","describe",P,"--format=value(projectNumber)")==N,"Wrong project")
    headers={"Authorization":"Bearer "+cloud("auth","print-access-token"),"x-goog-user-project":P}
    existing=request("GET",SERVICE_URL,headers=headers)
    require(existing.status_code in (200,404),"Cannot inspect API service: "+str(existing.status_code))
    if existing.status_code==200:
        if sys.argv[1]=="--temporary-auth-check":
            return temporary_auth_check(existing.json(),headers)
        return check(existing.json(),headers if sys.argv[1]=="--check-plans" else None)
    require(sys.argv[1:]==["--create-private"],"Service not found. Verification only, no changes made.")
    ids=identities(headers)
    cloud("artifacts","docker","images","describe",IMAGE,"--format=none")
    prepare_iam(headers)
    result=request("POST",BASE+"/services",headers=headers,params={"serviceId":SERVICE},json=spec(ids))
    if result.status_code not in (200,201,202):
        print("Service creation HTTP",result.status_code,result.json().get("error",{}).get("status","unknown"))
        raise SystemExit("No retry attempted.")
    op=result.json()["name"]
    require(op.startswith(f"projects/{P}/locations/{REGION}/operations/") or op.startswith(f"projects/{N}/locations/{REGION}/operations/"),"Unknown operation")
    for _ in range(90):
        state=request("GET","https://run.googleapis.com/v2/"+op,headers=headers)
        require(state.status_code==200,"Unable to inspect deployment")
        if state.json().get("done"):
            require("error" not in state.json(),"Startup failed. Check private service revision logs. No payment enabled.")
            current=request("GET",SERVICE_URL,headers=headers)
            require(current.status_code==200,"Cannot inspect new service")
            return check(current.json())
        time.sleep(5)
    raise SystemExit("Deployment pending. Do not redeploy.")


if __name__=="__main__":
    try:
        main()
    except (requests.RequestException,KeyError,ValueError,OSError,subprocess.CalledProcessError) as exc:
        raise SystemExit("Stopped during staging verification: "+type(exc).__name__) from None
