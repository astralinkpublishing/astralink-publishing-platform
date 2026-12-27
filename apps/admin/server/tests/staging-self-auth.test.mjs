import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stagingSelfAuth} from '../foundation/staging-self-auth.mjs';
import {project} from '../foundation/shared-sandbox.mjs';
const uid='astralink09_author_0123456789abcdef',staff='astralink09_staff_0123456789abcdef';
const env={GOOGLE_CLOUD_PROJECT:project,ASTRALINK_BACKEND_MODE:'staging',ALLOW_LIVE_PAYMENTS:'false',
  ASTRALINK_DATABASE_ID:'astralink-sandbox',ASTRALINK_STAGING_WEB_KEY:'AIza'+'a'.repeat(35),
  ASTRALINK_SANDBOX_UIDS:uid+','+staff,RAZORPAY_TEST_AUTHOR_UID:uid};
function fixture(overrides={},claims={},status=200){
  const admin={verifyIdToken:async id=>({uid:id,sub:id,aud:project,iss:'https://securetoken.google.com/'+project,
    email:id+'@example.invalid',email_verified:true,exp:Math.floor(Date.now()/1000)+600,auth_time:100,iat:110,...claims})};
  return stagingSelfAuth(admin,env,async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(new URL(url).hostname,'identitytoolkit.googleapis.com');
    const id=JSON.parse(options.body).idToken;
    return Response.json({users:[{localId:id,email:id+'@example.invalid',emailVerified:true,validSince:'100',...overrides}]},{status});
  });
}
test('verified identities remain local to concurrent requests',async()=>{
  const {auth,runInIdentityScope:run}=fixture();
  await Promise.all([uid,staff].map(id=>run(async()=>{
    await auth.verifyIdToken(id);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal((await auth.getUser(id)).uid,id);
    await assert.rejects(auth.getUser(id===uid?staff:uid));
  })));
  await assert.rejects(auth.getUser(uid));
});
test('reject invalid accounts, missing boundaries, revocation and lookup failures',async()=>{
  for(const [account,claims,status] of [[{disabled:true}],[{emailVerified:false}],[{localId:staff}],[{validSince:null}],
    [{validSince:'101'}],[{},{aud:'other'}],[{},{email_verified:false}],[{},{auth_time:undefined}],[{},{},403],[{},{},500]]){
    const {auth,runInIdentityScope:run}=fixture(account,claims,status);
    await run(async()=>{await assert.rejects(auth.verifyIdToken(uid));await assert.rejects(auth.getUser(uid));});
  }
});
test('reject live targets and non-allowlisted identities before lookup',async()=>{
  for(const change of [{GOOGLE_CLOUD_PROJECT:'other'},{ALLOW_LIVE_PAYMENTS:'true'},{ASTRALINK_DATABASE_ID:'other'}])
    assert.throws(()=>stagingSelfAuth({}, {...env,...change}));
  let sent=false;
  const {auth,runInIdentityScope:run}=stagingSelfAuth({verifyIdToken:async()=>({uid:'external'})},env,()=>{sent=true});
  await run(()=>assert.rejects(auth.verifyIdToken('other')));
  assert.equal(sent,false);
});
test('HTTP staging plans use a fresh identity scope per request',async t=>{
  const {createPublishingHttpServer}=await import('../publishing-requests/runtime.mjs');
  const {testCatalog}=await import('../publishing-requests/paid-test-plan.mjs');
  const {once}=await import('node:events');
  const db={getDoc:async()=>({exists:false,data:()=>undefined})};
  const server=createPublishingHttpServer({...fixture(),db,planCatalog:testCatalog(),paidTestUid:uid,projectId:project});
  server.listen(0,'127.0.0.1');
  t.after(()=>{server.closeAllConnections();server.close();});
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/api/v1/website-publishing-plans';
  const [author,other]=await Promise.all([uid,staff].map(token=>fetch(url,{headers:{Authorization:'Bearer '+token}})));
  assert.equal(author.status,200);
  assert.equal((await author.json()).plans[0].basePricePaise,100000);
  assert.equal((await other.json()).code,'PLAN_CATALOG_UNAVAILABLE');
});
