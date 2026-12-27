import {sandboxAuth,sharedTarget} from './shared-sandbox.mjs';
import {validateReleaseConfig} from './release-preflight.mjs';

// Deliberately separate from emulator initialization. No production mode or
// credential file is accepted. Environment checks are not a proof of IAM ownership.
export function validateStagingEnvironment(config,env){
  const configIssues=validateReleaseConfig(config);
  if(configIssues.length)throw Error('Staging configuration failed local validation.');
  if(env.ASTRALINK_BACKEND_MODE!=='staging'||env.ASTRALINK_STAGING_START_CONFIRMED!=='true')
    throw Error('Explicit staging startup confirmation required.');
  if(env.GOOGLE_CLOUD_PROJECT!==config.stagingProjectId||
     (env.GCLOUD_PROJECT&&env.GCLOUD_PROJECT!==config.stagingProjectId)||
     (env.ASTRALINK_DATABASE_ID&&env.ASTRALINK_DATABASE_ID!==config.databaseId)||
     (env.ASTRALINK_PRIVATE_BUCKET&&env.ASTRALINK_PRIVATE_BUCKET!==config.privateBucket))
    throw Error('Staging runtime target mismatch.');
  for(const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','FIREBASE_STORAGE_EMULATOR_HOST','STORAGE_EMULATOR_HOST','FIRESTORE_HOST','FIREBASE_CONFIG','GOOGLE_APPLICATION_CREDENTIALS','ASTRALINK_OWNER_UID']){
    if(env[key])throw Error('Conflicting emulator, credential or owner environment setting.');
  }
  if(!/^[0-9]{6,20}$/.test(env.ASTRALINK_STAGING_PROJECT_NUMBER??''))
    throw Error('Explicit staging Google Cloud project number required.');
  if(env.ASTRALINK_FIRST_PARTY_SIGNING_ENABLED==='true')
    throw Error('Global signing override is not accepted by staging runtime.');
  if(config.stagingProjectId===config.productionProjectId){
    if(env.ASTRALINK_STAGING_PROJECT_NUMBER!=='709922153883'||env.ASTRALINK_DATABASE_ID!==config.databaseId||
       env.ASTRALINK_PRIVATE_BUCKET!==config.privateBucket||env.ALLOW_LIVE_PAYMENTS!=='false')
      throw Error('Explicit shared sandbox settings required.');
    sandboxAuth(null,env);
  }
  const signingEnabled=env.ASTRALINK_STAGING_SIGNING_ENABLED==='true';
  if(env.ASTRALINK_STAGING_SIGNING_ENABLED&&!['true','false'].includes(env.ASTRALINK_STAGING_SIGNING_ENABLED))throw Error('Invalid staging signing flag.');
  if(signingEnabled&&env.ASTRALINK_STAGING_SIGNING_APPROVAL_SHA256!==config.legalTemplateSha256)
    throw Error('Staging signing requires explicit operator acknowledgment of reviewed legal template digest.');
  const port=Number(env.ASTRALINK_STAGING_PORT??3102);
  if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('Invalid local staging port.');
  const allowedOrigins=[...new Set([config.adminUrl,config.authorPortalUrl,config.websiteUrl].map(value=>new URL(value).origin))];
  const target={signingEnabled,port,allowedOrigins,projectNumber:env.ASTRALINK_STAGING_PROJECT_NUMBER};
  if(env.ASTRALINK_STAGING_INGRESS===undefined)return target;
  // Cloud Run terminates TLS. Never infer network exposure from PORT alone.
  const service='astralink-publishing-staging';
  const ids=env.ASTRALINK_SANDBOX_UIDS?.split(',')??[];
  if(env.ASTRALINK_STAGING_INGRESS!=='cloud-run'||env.K_SERVICE!==service||
     !env.K_REVISION?.startsWith(service+'-')||env.K_CONFIGURATION!==service||
     !sharedTarget(config.stagingProjectId,config.productionProjectId,config.databaseId)||
     config.apiUrl.replace(/\/$/,'')!=='https://astralink-publishing-staging-709922153883.asia-east1.run.app'||
     config.emailMode!=='manual_draft'||config.gatewayMode!=='disabled'||
     !/^[1-9][0-9]{3,4}$/.test(env.PORT??'')||Number(env.PORT)<1024||Number(env.PORT)>65535||
     ids.length!==2||!ids.some(id=>/^astralink09_staff_[a-f0-9]{16}$/.test(id))||
     !ids.some(id=>/^astralink09_author_[a-f0-9]{16}$/.test(id)&&id===env.RAZORPAY_TEST_AUTHOR_UID))
    throw Error('Invalid sandbox Cloud Run ingress configuration.');
  return {...target,host:'0.0.0.0',port:Number(env.PORT)};
}

export function assertStagingBucketMetadata(metadata,config,projectNumber){
  if(metadata?.name!==config.privateBucket||String(metadata.projectNumber??'')!==projectNumber)
    throw Error('Private bucket does not match the configured staging project number.');
  if(metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled!==true||
     metadata.iamConfiguration?.publicAccessPrevention!=='enforced')
    throw Error('Staging bucket requires uniform access and enforced public access prevention.');
  const retention=Number(metadata.retentionPolicy?.retentionPeriod);
  if(!Number.isSafeInteger(retention)||retention<=0)
    throw Error('A configured positive staging retention policy is required.');
}

