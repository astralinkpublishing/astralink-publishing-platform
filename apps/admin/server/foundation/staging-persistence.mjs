import {stagingSelfAuth} from './staging-self-auth.mjs';
import {sandboxAuth} from './shared-sandbox.mjs';
import {initializeApp,deleteApp,applicationDefault} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {getStorage} from 'firebase-admin/storage';
import {randomUUID} from 'node:crypto';
import {createPublishingDbAdapter} from './firebase.mjs';
import {createBucketFileAdapter} from '../submissions/private-files.mjs';
import {validateStagingEnvironment,assertStagingBucketMetadata} from './staging-config.mjs';
export {validateStagingEnvironment} from './staging-config.mjs';

export async function openPublishingStaging(config,env=process.env){
  const target=validateStagingEnvironment(config,env);
  const app=initializeApp({projectId:config.stagingProjectId,credential:applicationDefault(),storageBucket:config.privateBucket},'astralink-staging-'+randomUUID());
  let native;
  try{
    native=getFirestore(app,config.databaseId);
    const bucket=getStorage(app).bucket(config.privateBucket);
    const [metadata]=await bucket.getMetadata();
    assertStagingBucketMetadata(metadata,config,target.projectNumber);
    // Explicit read-only probe confirms Firestore connectivity, not write access.
    await native.doc('agreement_release_probe/readiness').get();
    const shared=config.stagingProjectId===config.productionProjectId;
    const identity=shared && env.ASTRALINK_STAGING_WEB_KEY!==undefined
      ? stagingSelfAuth(getAuth(app),env)
      : {auth:shared?sandboxAuth(getAuth(app),env):getAuth(app)};
    return {db:createPublishingDbAdapter(native),privateStorage:createBucketFileAdapter(bucket),
      ...identity,projectId:config.stagingProjectId,ownerUid:null,allowedOrigins:target.allowedOrigins,
      strictOrigins:true,stagingHealthEndpoint:true,firstPartySigningEnabled:target.signingEnabled,
      close:async()=>{try{await native.terminate();}finally{await deleteApp(app);}}};
  }catch{
    try{await native?.terminate();}finally{await deleteApp(app);}
    throw Error('Staging persistence startup blocked: verify project, bucket metadata, IAM and Firestore connectivity.');
  }
}
