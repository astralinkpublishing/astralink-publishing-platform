"""Explicit 30-minute private intake session. Never deploys or changes Firebase providers."""
import datetime as dt
import getpass
import json
import os
from pathlib import Path
import re
import runpy
import sys
import tempfile
import time
import warnings

HERE=Path(__file__).resolve().parent
roll=runpy.run_path(str(HERE/'rollout-staging-auth.py'))
preview=runpy.run_path(str(HERE/'preview-private.py'))
api=roll['api']
P,SA,DB,request,cloud,require=[api[k] for k in ('P','SA','DB','request','cloud','require')]
ROLE='astralinkPrivateIntake'
PERMS={'datastore.databases.get','datastore.entities.get','datastore.entities.list',
       'datastore.entities.create','datastore.entities.update'}
REVISION='astralink-publishing-staging-00002-yaf'
DIGEST='sha256:70a2cb4fed696fc4077e78f0a296b6477df0d58360861fc26417275ff2c65d95'


def rotate(key,uid,token):
    path=Path.home()/'.astralink-test'/'author.json'
    user=json.loads(path.read_text())
    require(not path.is_symlink() and path.stat().st_mode & 0o077==0 and
            re.fullmatch('astralink09_author_[0-9a-f]{16}',uid) and user['localId']==uid and
            user['email']==uid+'@example.invalid' and user['targetProjectId']==P,'Wrong test account')
    with warnings.catch_warnings():
        warnings.simplefilter('error',getpass.GetPassWarning)
        password=getpass.getpass('New unique test author password (16+ characters, hidden): ')
        require(16<=len(password)<=128 and password!=user['password'] and password==password.strip()
                and password==getpass.getpass('Confirm new password (hidden): '),'Password unchanged. Retry.')
    user['password']=password
    with tempfile.NamedTemporaryFile('w',dir=path.parent,delete=False) as draft:
        json.dump(user,draft)
        draft.flush()
        os.fsync(draft.fileno())
    try:
        response=request('POST','https://identitytoolkit.googleapis.com/v1/accounts:update',
                         params={'key':key},json={'idToken':token,'password':password,'returnSecureToken':False})
        require(response.ok and response.json().get('localId')==uid,'Test password update failed.')
        os.replace(draft.name,path)
    finally:
        Path(draft.name).unlink(missing_ok=True)
    print('Test author password updated. Sign out and sign in again.')
    time.sleep(2)


def check_target(headers):
    service,env=roll['service'](headers)
    require(roll['active'](service)==REVISION and service['template']['containers'][0]['image'].endswith('@'+DIGEST)
            and service['latestReadyRevision'].split('/')[-1]==REVISION,'Unexpected staging revision')
    return env


def session(root,headers):
    check_target(headers)
    role='projects/'+P+'/roles/'+ROLE
    endpoint='https://iam.googleapis.com/v1/'+role
    res=request('GET',endpoint,headers=headers)
    if res.status_code==404:
        cloud('iam','roles','create',ROLE,'--title=Astralink private sandbox intake',
              '--permissions='+','.join(sorted(PERMS)),'--stage=GA')
        res=request('GET',endpoint,headers=headers)
    require(res.ok and not res.json().get('deleted') and set(res.json()['includedPermissions'])==PERMS,
            'Unexpected IAM role')
    until=int(time.time())+1800
    expiry=dt.datetime.fromtimestamp(until,dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    expr=f'resource.name=="projects/{P}/databases/{DB}" && request.time < timestamp("{expiry}")'
    args=('--member=serviceAccount:'+SA,'--role='+role,
          '--condition=title=intake'+str(until)+',expression='+expr,'--format=none')
    print('Sandbox database only. Temporary access expires at',expiry)
    try:
        cloud('projects','add-iam-policy-binding',P,*args)
        check_target(headers)
        preview['serve'](root,until)
    finally:
        cloud('projects','remove-iam-policy-binding',P,*args)
        print('Temporary database binding removed.')


def main():
    os.umask(0o077)
    require(cloud("projects","describe",P,"--format=value(projectNumber)")==api["N"],"Project mismatch")
    require(sys.argv[1:] in (['--rotate-author'],['--start'],['--rotate-author','--start']),
            'Use --rotate-author and/or --start')
    headers={'Authorization':'Bearer '+cloud('auth','print-access-token'),'x-goog-user-project':P}
    env=check_target(headers)
    key,tokens=roll['validate_accounts'](headers,env)
    if '--rotate-author' in sys.argv:
        rotate(key,env['RAZORPAY_TEST_AUTHOR_UID'],tokens['author'])
        if '--start' not in sys.argv:return
        key,tokens=roll['validate_accounts'](headers,env)
    # Never accept any user-controlled forwarding destination.
    host=os.environ.get('WEB_HOST','')
    require(re.fullmatch(r'[a-z0-9-]+\.cs-[a-z0-9-]+\.cloudshell\.dev',host),'Expected Cloud Shell Web Preview')
    preview['endpoints'](host)
    auth={'X-Serverless-Authorization':'Bearer '+cloud('auth','print-identity-token')}
    roll['verify'](api['URL'],auth,tokens)
    provider=request('GET',f'https://identitytoolkit.googleapis.com/admin/v2/projects/{P}/defaultSupportedIdpConfigs/apple.com',
                     headers=headers,params={'fields':'enabled'})
    print('Apple provider enabled:',provider.json().get('enabled',False) if provider.ok else 'unverified HTTP '+str(provider.status_code))
    root=HERE.parents[2]
    if not (root/'node_modules').exists():
        roll['build_clients'](roll['prepare_clients'](key))
    preview['roots'](root)
    session(root,headers)


if __name__=='__main__':
    try:
        main()
    except Exception as exc:
        sys.exit('Private intake stopped: '+type(exc).__name__+'. Check the previous step. No credentials logged.')
