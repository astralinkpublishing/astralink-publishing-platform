import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validateReleaseConfig,validatePlanCatalog,inspectReleaseConfig} from '../server/foundation/release-preflight.mjs';
const config={environment:'staging',stagingProjectId:'astralink-staging-fixture',productionProjectId:'astralink-live-fixture',databaseId:'(default)',privateBucket:'astralink-staging-fixture.firebasestorage.app',apiUrl:'https://api.staging-fixture.org',adminUrl:'https://admin.staging-fixture.org',authorPortalUrl:'https://author.staging-fixture.org',websiteUrl:'https://web.staging-fixture.org',planCatalogPath:'/tmp/catalog.json',planCatalogSha256:'a'.repeat(64),legalTemplatePath:'/tmp/legal.txt',legalTemplateSha256:'b'.repeat(64),latinFontPath:'/tmp/latin.ttf',devanagariFontPath:'/tmp/devanagari.ttf',firstPartySigningEnabled:false,emailMode:'manual_draft',gatewayMode:'disabled'};
const catalog={p:{planId:'p',version:'1',active:true,planName:'Fixture only',basePricePaise:100,currency:'INR',includedAuthorCopies:1,includedServices:['Sample'],deliverables:['Sample'],royaltyTerms:'Fixture only',publishingTimeline:'Fixture only'}};
test('staging preflight rejects production, mixed project, synthetic demo, unsafe endpoints, unapproved signing and credentials',()=>{
 assert.deepEqual(validateReleaseConfig(config),[]);
 for(const change of [{environment:'production'},{stagingProjectId:config.productionProjectId},{stagingProjectId:'demo-test-project'},{privateBucket:'another-project.appspot.com'},{apiUrl:'http://api.staging-fixture.org'},{apiUrl:'https://api.staging-fixture.org/path'},{authorPortalUrl:'https://user:secret@staging-fixture.org'},{firstPartySigningEnabled:true},{gatewayMode:'enabled'},{emailMode:'automatic'},{credentials:'not allowed'},{legalTemplateSha256:''}])
   assert.ok(validateReleaseConfig({...config,...change}).length>0);
});
test('plan catalog requires explicit active versioned INR pricing, copies and services',()=>{
 assert.equal(validatePlanCatalog(catalog),true);
 for(const change of [{active:false},{currency:'USD'},{basePricePaise:1.2},{includedAuthorCopies:-1},{version:''},{planId:'other'},{royaltyTerms:''},{deliverables:[]}])
   assert.equal(validatePlanCatalog({p:{...catalog.p,...change}}),false);
});
test('preflight checks reviewed file hashes and blocks unresolved legal terms; never declares live release ready',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'agreement-preflight-'));
 try{
  const c={...config,planCatalogPath:join(dir,'catalog.json'),legalTemplatePath:join(dir,'legal.txt'),latinFontPath:join(dir,'latin.ttf'),devanagariFontPath:join(dir,'dev.ttf')};
  const plan=JSON.stringify(catalog),legal='Synthetic legal fixture only. The authorized parties review the exact approved agreement terms and schedule. This is not a real publishing contract.';
  const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
  c.planCatalogSha256=hash(plan);c.legalTemplateSha256=hash(legal);
  await writeFile(c.planCatalogPath,plan);await writeFile(c.legalTemplatePath,legal);
  // Test only the file header check, not a real font or rendering.
  const font=Buffer.alloc(1000);font.writeUInt32BE(0x00010000);
  await writeFile(c.latinFontPath,font);await writeFile(c.devanagariFontPath,font);
  const result=await inspectReleaseConfig(c);
  assert.equal(result.configurationValid,true);assert.equal(result.liveReleaseReady,false);assert.equal(result.cloudChecksPerformed,false);
  await writeFile(c.legalTemplatePath,legal+' [REVIEW: missing terms]');
  const rejected=await inspectReleaseConfig(c);
  assert.equal(rejected.configurationValid,false);assert.ok(rejected.issues.some(x=>x.field==='legalTemplateSha256'));assert.ok(rejected.issues.some(x=>x.field==='legalTemplatePath'));
 }finally{await rm(dir,{recursive:true,force:true});}
});

import {sandboxAuth,project,database,bucket} from '../server/foundation/shared-sandbox.mjs';
import {validateStagingEnvironment} from '../server/foundation/staging-config.mjs';
test('shared sandbox pins resources and restricts revoked-token checked Auth calls to test UIDs',async()=>{
 const shared={...config,stagingProjectId:project,productionProjectId:project,databaseId:database,privateBucket:bucket};
 const env={ASTRALINK_BACKEND_MODE:'staging',ASTRALINK_STAGING_START_CONFIRMED:'true',GOOGLE_CLOUD_PROJECT:project,
   ASTRALINK_STAGING_PROJECT_NUMBER:'709922153883',ASTRALINK_DATABASE_ID:database,ASTRALINK_PRIVATE_BUCKET:bucket,
   ALLOW_LIVE_PAYMENTS:'false',ASTRALINK_SANDBOX_UIDS:'fixture,staff',RAZORPAY_TEST_AUTHOR_UID:'fixture'};
 assert.equal(validateStagingEnvironment(shared,env).signingEnabled,false);
 for(const change of [{databaseId:'(default)'},{productionProjectId:'wrong-production'},{privateBucket:project+'.firebasestorage.app'},{gatewayMode:'staging_zoho_sandbox'}])
   assert.ok(validateReleaseConfig({...shared,...change}).length);
 for(const change of [{ASTRALINK_SANDBOX_UIDS:''},{RAZORPAY_TEST_AUTHOR_UID:'other'},{ALLOW_LIVE_PAYMENTS:'true'},{ASTRALINK_DATABASE_ID:'other'}])
   assert.throws(()=>validateStagingEnvironment(shared,{...env,...change}));
 const auth=sandboxAuth({verifyIdToken:(uid:string,check:boolean)=>{assert.equal(check,true);return {uid}},getUser:(uid:string)=>({uid})},env);
 assert.equal((await auth.verifyIdToken('staff')).uid,'staff');
 await assert.rejects(auth.verifyIdToken('other'));
 await assert.rejects(auth.getUser('other'));
});

test('only explicitly selected dedicated Cloud Run sandbox may bind beyond loopback',()=>{
 const service='astralink-publishing-staging';
 const shared={...config,stagingProjectId:project,productionProjectId:project,databaseId:database,privateBucket:bucket,
   apiUrl:'https://astralink-publishing-staging-709922153883.asia-east1.run.app'};
 const author='astralink09_author_0123456789abcdef',staff='astralink09_staff_0123456789abcdef';
 const env={ASTRALINK_BACKEND_MODE:'staging',ASTRALINK_STAGING_START_CONFIRMED:'true',GOOGLE_CLOUD_PROJECT:project,
   ASTRALINK_STAGING_PROJECT_NUMBER:'709922153883',ASTRALINK_DATABASE_ID:database,ASTRALINK_PRIVATE_BUCKET:bucket,
   ALLOW_LIVE_PAYMENTS:'false',ASTRALINK_SANDBOX_UIDS:author+','+staff,RAZORPAY_TEST_AUTHOR_UID:author,
   K_SERVICE:service,K_CONFIGURATION:service,K_REVISION:service+'-00001-abc',PORT:'8080'};
 const local=validateStagingEnvironment(shared,env);
 assert.equal(local.host,undefined);
 assert.equal(local.port,3102);
 const cloud={...env,ASTRALINK_STAGING_INGRESS:'cloud-run'};
 const target=validateStagingEnvironment(shared,cloud);
 assert.equal(target.host,'0.0.0.0');
 assert.equal(target.port,8080);
 for(const change of [{K_SERVICE:'astralink-main'},{K_CONFIGURATION:''},{K_REVISION:'other'},{PORT:'80'},{PORT:'65536'},
    {PORT:'8080x'},{ASTRALINK_STAGING_INGRESS:'public'},{RAZORPAY_TEST_AUTHOR_UID:staff},{ASTRALINK_SANDBOX_UIDS:author+',other'},
    {ASTRALINK_SANDBOX_UIDS:author+','+staff+',extra'},{ALLOW_LIVE_PAYMENTS:'true'},{ASTRALINK_FIRST_PARTY_SIGNING_ENABLED:'true'}])
   assert.throws(()=>validateStagingEnvironment(shared,{...cloud,...change}));
 assert.throws(()=>validateStagingEnvironment({...shared,apiUrl:'https://astralink.in'},cloud));
});
