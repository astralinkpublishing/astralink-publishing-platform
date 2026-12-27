import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateStagingEnvironment,assertStagingBucketMetadata} from '../server/foundation/staging-config.mjs';
const config={environment:'staging',stagingProjectId:'astralink-staging-fixture',productionProjectId:'astralink-live-fixture',databaseId:'(default)',privateBucket:'astralink-staging-fixture.firebasestorage.app',apiUrl:'https://api.staging-fixture.org',adminUrl:'https://admin.staging-fixture.org',authorPortalUrl:'https://author.staging-fixture.org',websiteUrl:'https://web.staging-fixture.org',planCatalogPath:'/tmp/catalog.json',planCatalogSha256:'a'.repeat(64),legalTemplatePath:'/tmp/legal.txt',legalTemplateSha256:'b'.repeat(64),latinFontPath:'/tmp/latin.ttf',devanagariFontPath:'/tmp/devanagari.ttf',firstPartySigningEnabled:false,emailMode:'manual_draft',gatewayMode:'disabled'};
const env={ASTRALINK_BACKEND_MODE:'staging',ASTRALINK_STAGING_START_CONFIRMED:'true',GOOGLE_CLOUD_PROJECT:config.stagingProjectId,ASTRALINK_STAGING_PROJECT_NUMBER:'123456789012'};
test('staging bootstrap rejects production, emulator, wrong project, credential files and implicit startup',()=>{
 const target=validateStagingEnvironment(config,env);
 assert.equal(target.signingEnabled,false);assert.equal(target.port,3102);
 assert.deepEqual(target.allowedOrigins,['https://admin.staging-fixture.org','https://author.staging-fixture.org','https://web.staging-fixture.org']);
 for(const change of [{ASTRALINK_BACKEND_MODE:'production'},{ASTRALINK_STAGING_START_CONFIRMED:''},{GOOGLE_CLOUD_PROJECT:config.productionProjectId},{GCLOUD_PROJECT:config.productionProjectId},{ASTRALINK_DATABASE_ID:'other'},{ASTRALINK_PRIVATE_BUCKET:'other.appspot.com'},{ASTRALINK_STAGING_PROJECT_NUMBER:''},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},{FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},{STORAGE_EMULATOR_HOST:'http://127.0.0.1:9199'},{GOOGLE_APPLICATION_CREDENTIALS:'/tmp/key.json'},{FIREBASE_CONFIG:'{}'},{ASTRALINK_OWNER_UID:'other'},{ASTRALINK_FIRST_PARTY_SIGNING_ENABLED:'true'},{ASTRALINK_STAGING_PORT:'80'}])
   assert.throws(()=>validateStagingEnvironment(config,{...env,...change}));
});
test('staging signing requires separate explicit opt-in and matching reviewed legal digest',()=>{
 assert.throws(()=>validateStagingEnvironment(config,{...env,ASTRALINK_STAGING_SIGNING_ENABLED:'true'}));
 assert.throws(()=>validateStagingEnvironment(config,{...env,ASTRALINK_STAGING_SIGNING_ENABLED:'true',ASTRALINK_STAGING_SIGNING_APPROVAL_SHA256:'c'.repeat(64)}));
 assert.equal(validateStagingEnvironment(config,{...env,ASTRALINK_STAGING_SIGNING_ENABLED:'true',ASTRALINK_STAGING_SIGNING_APPROVAL_SHA256:config.legalTemplateSha256}).signingEnabled,true);
});
test('staging bucket metadata requires explicit matching project number, private IAM and retention',()=>{
 const metadata={name:config.privateBucket,projectNumber:'123456789012',iamConfiguration:{uniformBucketLevelAccess:{enabled:true},publicAccessPrevention:'enforced'},retentionPolicy:{retentionPeriod:'86400'}};
 assert.doesNotThrow(()=>assertStagingBucketMetadata(metadata,config,env.ASTRALINK_STAGING_PROJECT_NUMBER));
 for(const change of [{name:'other'},{projectNumber:'111111111111'},{iamConfiguration:{uniformBucketLevelAccess:{enabled:false},publicAccessPrevention:'enforced'}},{iamConfiguration:{uniformBucketLevelAccess:{enabled:true},publicAccessPrevention:'inherited'}},{retentionPolicy:{retentionPeriod:'0'}}])
   assert.throws(()=>assertStagingBucketMetadata({...metadata,...change},config,env.ASTRALINK_STAGING_PROJECT_NUMBER));
});
