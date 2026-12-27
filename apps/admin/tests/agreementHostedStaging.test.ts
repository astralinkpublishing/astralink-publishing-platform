import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkHostedConfiguration,probeHostedStaging} from '../server/foundation/hosted-staging-readiness.mjs';
const project='astralink-staging-fixture',live='astralink-live-fixture';
const client={environment:'staging',stagingProjectId:project,productionProjectId:live,firebase:{projectId:project,apiKey:'public-fixture-key',appId:'1:123456789012:web:abc123',authDomain:project+'.firebaseapp.com',firestoreDatabaseId:'(default)',storageBucket:project+'.firebasestorage.app',messagingSenderId:'123456789012'},apiUrl:'https://api.staging-fixture.org',adminUrl:'https://admin.staging-fixture.org',authorPortalUrl:'https://author.staging-fixture.org'};
const website={...client,websiteUrl:'https://web.staging-fixture.org'};
const backend={environment:'staging',stagingProjectId:project,productionProjectId:live,databaseId:'(default)',privateBucket:project+'.firebasestorage.app',apiUrl:client.apiUrl,adminUrl:client.adminUrl,authorPortalUrl:client.authorPortalUrl,websiteUrl:website.websiteUrl,planCatalogPath:'/tmp/catalog.json',planCatalogSha256:'a'.repeat(64),legalTemplatePath:'/tmp/legal.txt',legalTemplateSha256:'b'.repeat(64),latinFontPath:'/tmp/latin.ttf',devanagariFontPath:'/tmp/dev.ttf',firstPartySigningEnabled:false,emailMode:'manual_draft',gatewayMode:'disabled'};
test('shared hosted configuration requires matching project, database and four distinct origins',()=>{
 assert.equal(checkHostedConfiguration(backend,client,website,live).configurationValid,true);
 for(const changes of [{websiteUrl:backend.adminUrl},{websiteUrl:'https://astralink.in'},{websiteUrl:backend.websiteUrl+'/path'},{productionProjectId:project}])assert.equal(checkHostedConfiguration({...backend,...changes},client,website,live).configurationValid,false);
 assert.equal(checkHostedConfiguration(backend,client,{...website,firebase:{...website.firebase,firestoreDatabaseId:'other'}},live).configurationValid,false);
 assert.equal(checkHostedConfiguration(backend,client,{...website,apiUrl:'https://different.staging-fixture.org'},live).configurationValid,false);
});
test('read-only hosted probes check no-store, auth denial, exact origin and staging markers',async()=>{
 let calls=0;
 const fetcher=async(url:any,init:any)=>{
  calls++;assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');
  assert.ok(!init.headers?.Authorization);
  if(url.endsWith('/healthz'))return new Response(JSON.stringify({status:'ok',environment:'staging'}),{headers:{'cache-control':'private, no-store'}});
  if(url.endsWith('/website-publishing-plans'))return new Response('{}',{status:401,headers:{'cache-control':'private, no-store'}});
  if(init.method==='OPTIONS'){const origin=init.headers.Origin;return origin.includes('.invalid')?new Response(null,{status:403}):new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'vary':'Origin','access-control-allow-headers':'Authorization, Content-Type, Idempotency-Key'}});}
  return new Response('<meta content="noindex,nofollow"><meta content="no-referrer">STAGING — TEST DATA ONLY',{headers:{'content-type':'text/html'}});
 };
 const result=await probeHostedStaging(backend,client,website,live,fetcher);
 assert.equal(result.hostedTransportReady,true);assert.equal(result.liveReleaseReady,false);assert.equal(calls,9);
 const failed=await probeHostedStaging(backend,client,website,live,async()=>new Response('{}'));
 assert.equal(failed.hostedTransportReady,false);
 calls=0;const mismatch=await probeHostedStaging(backend,client,{...website,websiteUrl:client.adminUrl},live,fetcher);
 assert.equal(mismatch.hostedChecksPerformed,false);assert.equal(calls,0);
});
