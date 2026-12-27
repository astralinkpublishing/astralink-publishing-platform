"""Private staging only. No IAM, signing, secret, receiver or payment changes."""
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile

HERE=Path(__file__).resolve().parent
api=runpy.run_path(str(HERE/'deploy-private-staging.py'))
P,N,REGION,SERVICE,SA,DB,BUCKET,BASE,URL,IMAGE=[api[k] for k in 'P N REGION SERVICE SA DB BUCKET BASE URL IMAGE'.split()]
cloud,request,require=[api[k] for k in ('cloud','request','require')]
OLD=SERVICE+'-00001-2tj'
TAG='selfauth'
APP='1:709922153883:web:6484f9f1a0fd618ee22d3e'


def service(headers):
    result=request('GET',api['SERVICE_URL'],headers=headers)
    require(result.status_code==200,'Service inspection failed')
    s=result.json()
    t=s['template']
    env={v['name']:v.get('value') for v in t['containers'][0]['env']}
    require(not s.get('invokerIamDisabled') and not s.get('reconciling') and t['serviceAccount']==SA
            and s['terminalCondition']['state']=='CONDITION_SUCCEEDED'
            and env.get('GOOGLE_CLOUD_PROJECT')==P and env.get('ASTRALINK_DATABASE_ID')==DB
            and env.get('ASTRALINK_PRIVATE_BUCKET')==BUCKET
            and all(env.get(k)=='false' for k in ('ALLOW_LIVE_PAYMENTS','RAZORPAY_TEST_ENABLED','ASTRALINK_STAGING_SIGNING_ENABLED')),
            'Private staging guard failed')
    return s,env


def active(s):
    rows=[r['revision'].split('/')[-1] for r in s['trafficStatuses'] if r.get('percent')==100]
    require(len(rows)==1,'Unexpected traffic split')
    return rows[0]


def validate_accounts(headers,env):
    response=request('GET',f'https://firebase.googleapis.com/v1beta1/projects/{P}/webApps/{APP}/config',headers=headers)
    cfg=response.json()
    require(response.status_code==200 and cfg.get('projectId')==P and cfg.get('appId')==APP
            and re.fullmatch('AIza[A-Za-z0-9_-]{35}',cfg['apiKey']),'Unexpected Firebase Web App')
    tokens=api['identities'](headers,tokens_only=True)
    ids=[]
    for role,token in tokens.items():
        uid=json.loads((Path.home()/'.astralink-test'/(role+'.json')).read_text())['localId']
        ids.append(uid)
        res=request('POST','https://identitytoolkit.googleapis.com/v1/accounts:lookup',
                    params={'key':cfg['apiKey']},json={'idToken':token})
        require(res.status_code==200,'Self lookup failed for '+role+' HTTP '+str(res.status_code))
        users=res.json().get('users',[])
        require(len(users)==1 and users[0].get('localId')==uid and users[0].get('email')==uid+'@example.invalid'
                and users[0].get('emailVerified') is True and not users[0].get('disabled')
                and re.fullmatch('[1-9][0-9]{0,11}',str(users[0].get('validSince',''))),
                'Missing or invalid account status for '+role)
        print(role,'self lookup and revocation boundary OK')
    require(set(ids)==set(env['ASTRALINK_SANDBOX_UIDS'].split(',')) and ids[0]==env['RAZORPAY_TEST_AUTHOR_UID'],'UID mismatch')
    return cfg['apiKey'],tokens


def prepare_clients(key):
    def origin(client):
        return f'https://astralink-{client}-staging-{N}.{REGION}.run.app'
    firebase=dict(projectId=P,apiKey=key,appId=APP,authDomain=P+'.firebaseapp.com',storageBucket=BUCKET,
                  messagingSenderId=N,firestoreDatabaseId=DB)
    client=dict(environment='staging',stagingProjectId=P,productionProjectId=P,firebase=firebase,apiUrl=URL,
                adminUrl=origin('admin'),authorPortalUrl=origin('author'))
    web=dict(VITE_STAGED_AGREEMENTS='true',VITE_CANONICAL_PUBLISHING_REQUESTS='true',
             VITE_CANONICAL_STAGING_WEBSITE_URL=origin('website'),VITE_CANONICAL_PUBLISHING_API_URL=URL,
             VITE_CANONICAL_AUTHOR_PORTAL_URL=origin('author'),ASTRALINK_STAGING_PRODUCTION_PROJECT_ID=P,
             VITE_STAGING_FIREBASE_CONFIG=json.dumps(firebase))
    out=Path(tempfile.mkdtemp(dir=Path.home()/'.astralink-test',prefix='clients-'))
    (out/'client.json').write_text(json.dumps(client))
    (out/'website.json').write_text(json.dumps(web))
    subprocess.run(['node','--input-type=module','-e',
        "import {readStagingClientConfig} from './preview/staging-client.mjs';readStagingClientConfig(process.argv[1],process.argv[2])",
        str(out/'client.json'),P],cwd=HERE.parent,check=True)
    print('Staging client configs prepared (not hosted):',out)


    return out


def build_clients(configs):
    # Only the freshly downloaded source and the two public client config files
    # are mounted. Do not mount Cloud Shell credentials or the parent directory.
    root=HERE.parents[2]
    require((root/'package-lock.json').is_file() and not (root/'node_modules').exists(),
            'Use a fresh staging snapshot for client builds')
    script="""
set -eu
npm ci --workspace apps/main --workspace apps/admin --include-workspace-root --ignore-scripts --no-audit --no-fund >/tmp/install.log 2>&1 || { tail -12 /tmp/install.log; exit 1; }
node --input-type=module <<'NODE'
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const web=JSON.parse(readFileSync('/config/website.json','utf8'));
for(const [workspace,script,folder] of [
  ['main','build:canonical:staging','website'],
  ['admin','agreements:build:staging:admin','admin'],
  ['admin','agreements:build:staging:author','author']
]){
  const env=workspace==='main'?web:{ASTRALINK_STAGING_CLIENT_CONFIG:'/config/client.json'};
  try{
    execFileSync('npm',['run',script,'--workspace','apps/'+workspace,...(folder==='author'?['--','--base=/author-portal/']:[])],{env:{...process.env,...env},stdio:['ignore','pipe','pipe'],maxBuffer:8000000});
  }catch(error){
    console.error(String(error.stdout||'').slice(-700),String(error.stderr||'').slice(-700));
    process.exit(1);
  }
  if(!existsSync('apps/'+workspace+'/dist-staging-'+folder+'/index.html'))throw Error('Missing build: '+folder);
  console.log(folder+' staging build OK');
}
NODE
"""
    subprocess.run(['docker','run','--rm','--user',f'{os.getuid()}:{os.getgid()}','-e','HOME=/tmp',
                    '-v',str(root)+':/work','-v',str(configs)+':/config:ro','-w','/work',
                    'node:24-bookworm-slim','sh','-c',script],check=True)
    print('Local build root:',root,'(private API only, clients not deployed)')


def build():
    ctx=subprocess.check_output(['node',str(HERE/'prepare-staging-image.mjs'),'--paid-test'],text=True).strip()
    repo=IMAGE.split('@')[0]
    tag=repo+':selfauth-'+os.urandom(5).hex()
    print('Preparing new staging image using Docker cache')
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp)/'config.json').write_text(json.dumps({'credHelpers':{REGION+'-docker.pkg.dev':'gcloud'}}))
        for cmd in (['docker','build','--quiet','-t',tag,ctx],['docker','push',tag]):
            result=subprocess.run(cmd,env={**os.environ,'DOCKER_CONFIG':tmp},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
            if result.returncode:
                print(result.stdout[-1800:])
                raise SystemExit('Docker step failed. No service update.')
        match=re.search(r'digest: (sha256:[a-f0-9]{64})',result.stdout)
        require(match,'Cannot verify image digest')
        return repo+'@'+match[1]


def verify(base,auth,tokens):
    require(base in (URL,f'https://{TAG}---'+URL[8:]) or
            re.fullmatch(r'https://selfauth---astralink-publishing-staging-[a-z0-9-]+\.a\.run\.app',base),'Unexpected staging URL')
    path=base+'/api/v1/staging/health'
    require(request('GET',path).status_code in (401,403),'Anonymous health not blocked')
    res=request('GET',path,headers=auth)
    require(res.status_code==200 and res.json()=={'status':'ok','environment':'staging'},'Private health failed: '+str(res.status_code))
    plans=base+'/api/v1/website-publishing-plans'
    require(request('GET',plans).status_code==403,'Anonymous plans not blocked')
    denied=request('GET',plans,headers=auth)
    require(denied.status_code==401 and api['matches'](denied,'code','UNAUTHENTICATED'),'Missing token accepted')
    for name in ('website','admin','author'):
        origin=f'https://astralink-{name}-staging-{N}.{REGION}.run.app'
        res=request('OPTIONS',plans,headers={**auth,'Origin':origin})
        require(res.status_code==204 and res.headers.get('Access-Control-Allow-Origin')==origin,'Origin rejected: '+name)
    require(request('OPTIONS',plans,headers={**auth,'Origin':'https://astralink.in'}).status_code==403,'Live origin not rejected')
    require(api['check_plans'](auth,{},tokens=tokens,base=base),'Plan isolation failed')
    print('Private health, origins and plan isolation passed:',base)


def main():
    require(sys.argv[1:] in (['--private-rollout'],['--private-rollout','--build-clients'],['--build-clients']),
            'Expected --private-rollout and/or --build-clients')
    os.umask(0o077)
    require(cloud('projects','describe',P,'--format=value(projectNumber)')==N,'Project mismatch')
    headers={'Authorization':'Bearer '+cloud('auth','print-access-token'),'x-goog-user-project':P}
    s,env=service(headers)
    if sys.argv[1:]==['--build-clients']:
        key,_=validate_accounts(headers,env)
        return build_clients(prepare_clients(key))
    require(active(s)==OLD and s['latestReadyRevision'].split('/')[-1]==OLD and
            s['template']['containers'][0]['image']==IMAGE and not any(r.get('tag') for r in s['trafficStatuses']),
            'Unexpected or already updated service. No update.')
    key,tokens=validate_accounts(headers,env)
    configs=prepare_clients(key)
    image=build()
    print('Image:',image)
    before,_=service(headers)
    require(before['etag']==s['etag'],'Service changed during build')
    # The Firebase web key identifies a public app. No admin credentials are sent.
    cloud('run','services','update',SERVICE,'--region='+REGION,'--image='+image,
          '--update-env-vars=ASTRALINK_STAGING_WEB_KEY='+key,'--no-traffic','--tag='+TAG,'--format=none')
    candidate,_=service(headers)
    require(active(candidate)==OLD and candidate['template']['containers'][0]['image']==image,'Unexpected revision')
    target=next(row for row in candidate['trafficStatuses'] if row.get('tag')==TAG)
    revision=target['revision'].split('/')[-1]
    require(revision!=OLD and candidate['latestReadyRevision'].split('/')[-1]==revision and not target.get('percent'),'Not a zero-traffic tag')
    auth={'X-Serverless-Authorization':'Bearer '+cloud('auth','print-identity-token')}
    verify(target['uri'].rstrip('/'),auth,tokens)
    current,_=service(headers)
    require(current['etag']==candidate['etag'],'Service changed during checks')
    def route(name):
        cloud('run','services','update-traffic',SERVICE,'--region='+REGION,'--to-revisions='+name+'=100','--format=none')
    route(revision)
    try:
        require(active(service(headers)[0])==revision,'Traffic not confirmed')
        verify(URL,auth,tokens)
    except (Exception,SystemExit):
        if active(service(headers)[0])==revision:
            route(OLD)
            print('Restored original private revision.')
        raise
    print('PASS private staging:',revision,'| signing and payments off')
    if '--build-clients' in sys.argv:build_clients(configs)


if __name__=='__main__':
    try:
        main()
    except Exception as exc:
        raise SystemExit('Stopped: '+type(exc).__name__+' (no credentials printed)') from None
