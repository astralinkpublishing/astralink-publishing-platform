import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getStorage} from 'firebase-admin/storage';
import {createBucketFileAdapter} from '../submissions/private-files.mjs';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore,FieldPath} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import {BackendHttpError} from './auth.mjs';

export const demoProject='demo-astralink-admin-41a';

const demoBucket=demoProject+'.appspot.com';

export function validatePersistenceEnvironment(env) {
  if ((env.FIREBASE_STORAGE_EMULATOR_HOST || env.STORAGE_EMULATOR_HOST || env.ASTRALINK_PRIVATE_BUCKET) &&
      (env.FIREBASE_STORAGE_EMULATOR_HOST!=='127.0.0.1:9199' ||
       env.STORAGE_EMULATOR_HOST && env.STORAGE_EMULATOR_HOST!=='http://127.0.0.1:9199' ||
       env.ASTRALINK_PRIVATE_BUCKET && env.ASTRALINK_PRIVATE_BUCKET!==demoBucket))
    throw new Error('Private storage requires an isolated local emulator and demo bucket.');
  if(env.ASTRALINK_BACKEND_MODE!=='emulator') throw new Error('Connected publishing persistence is unavailable until approved staging or production activation.');
  if(env.GCLOUD_PROJECT!==demoProject || env.GOOGLE_CLOUD_PROJECT && env.GOOGLE_CLOUD_PROJECT!==demoProject ||
     env.ASTRALINK_DATABASE_ID!=='(default)' || env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080' ||
     env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099' || env.GOOGLE_APPLICATION_CREDENTIALS ||
     env.FIREBASE_CONFIG && JSON.parse(env.FIREBASE_CONFIG).projectId!==demoProject)
    throw new Error('Explicit local Auth and Firestore emulators and the demo database are required.');
}

// Shared Firestore interface; callers must independently validate and select the project.
export function createPublishingDbAdapter(native) {
  const map=async op=>{
    try{return await op();}catch(e){
      if(e instanceof BackendHttpError) throw e;
      if(e.code===6 || e.code===10) throw new BackendHttpError(409,'WRITE_CONFLICT','Concurrent write conflict.');
      console.error('[publishing-db]', e?.code ?? 'unknown', e?.message ?? String(e));
      throw new BackendHttpError(503,'PERSISTENCE_UNAVAILABLE','Publishing persistence is unavailable.');
    }
  };
  return {
    getDoc:path=>map(()=>native.doc(path).get()),
    query:(collection,{filters,sort,direction,after,limit,range={}})=>map(async()=>{
      if(!Number.isInteger(limit)||limit<1||limit>51) throw new BackendHttpError(400,'INVALID_LIMIT','Invalid query limit.');
      let query=native.collection(collection);
      for(const [field,value] of Object.entries(filters)) query=query.where(field,'==',value);
      for(const [operator,value] of Object.entries(range)) {
        const op={lt:'<',lte:'<=',gt:'>',gte:'>='}[operator];
        if(!op || sort==='__name__') throw new BackendHttpError(400,'INVALID_QUERY','Invalid query range.');
        query=query.where(sort,op,value);
      }
      query=sort==='__name__'
        ? query.orderBy(FieldPath.documentId(),direction)
        : query.orderBy(sort,direction).orderBy(FieldPath.documentId(),direction);
      if(after) query=query.startAfter(...after);
      return (await query.limit(limit).get()).docs.map(row=>row.data());
    }),
    runTransaction:fn=>map(()=>native.runTransaction(tx=>fn({
      get:path=>tx.get(native.doc(path)),
      create:(path,data)=>tx.create(native.doc(path),data),
      set:(path,data,...options)=>tx.set(native.doc(path),data,...options)
    })))
  };
}
export function openPublishingEmulators() {
  validatePersistenceEnvironment(process.env);
  const app=initializeApp({projectId:demoProject},randomUUID());
  const native=getFirestore(app,'(default)');
  const db=createPublishingDbAdapter(native);
  const privateStorage=process.env.FIREBASE_STORAGE_EMULATOR_HOST
    ? createBucketFileAdapter(getStorage(app).bucket(demoBucket)) : null;
  return {db,privateStorage,projectId:demoProject,auth:getAuth(app),native,close:async()=>{await native.terminate();await deleteApp(app);}};
}
