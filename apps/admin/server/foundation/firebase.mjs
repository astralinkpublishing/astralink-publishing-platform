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

const SELECTIVE_FILTER_ORDER=[
  'authorUid','authorId','firebaseUid','projectId','agreementId','requestId','entityId','authorEmail','email'
];
function isMissingIndexError(err){
  if(!err)return false;
  const code=err.code;
  if(code===9||code==='9'||code==='failed-precondition'||code==='FAILED_PRECONDITION')return true;
  return /requires an index/i.test(String(err.message??err.details??''));
}
function compareValues(a,b){
  if(a===b)return 0;
  if(a==null)return -1;
  if(b==null)return 1;
  if(typeof a==='number'&&typeof b==='number')return a<b?-1:1;
  const sa=String(a),sb=String(b);
  return sa<sb?-1:sa>sb?1:0;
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
    query:(collection,{filters={},sort='__name__',direction='asc',after=null,limit,range={}})=>map(async()=>{
      if(!Number.isInteger(limit)||limit<1||limit>51) throw new BackendHttpError(400,'INVALID_LIMIT','Invalid query limit.');
      const rangeEntries=Object.entries(range);
      for(const [operator] of rangeEntries) {
        const op={lt:'<',lte:'<=',gt:'>',gte:'>='}[operator];
        if(!op || sort==='__name__') throw new BackendHttpError(400,'INVALID_QUERY','Invalid query range.');
      }
      const runIndexed=async()=>{
        let query=native.collection(collection);
        for(const [field,value] of Object.entries(filters)) query=query.where(field,'==',value);
        for(const [operator,value] of rangeEntries) {
          const op={lt:'<',lte:'<=',gt:'>',gte:'>='}[operator];
          query=query.where(sort,op,value);
        }
        query=sort==='__name__'
          ? query.orderBy(FieldPath.documentId(),direction)
          : query.orderBy(sort,direction).orderBy(FieldPath.documentId(),direction);
        if(after) query=query.startAfter(...after);
        return (await query.limit(limit).get()).docs.map(row=>row.data());
      };
      try{
        return await runIndexed();
      }catch(err){
        if(!isMissingIndexError(err)) throw err;
        const filterKeys=Object.keys(filters);
        const primaryKey=SELECTIVE_FILTER_ORDER.find(k=>Object.hasOwn(filters,k))??filterKeys[0]??null;
        console.warn('[publishing-db] index-fallback', collection, filterKeys, sort, direction);
        const base=primaryKey?native.collection(collection).where(primaryKey,'==',filters[primaryKey]):native.collection(collection);
        const snap=await base.limit(500).get();
        const dir=direction==='desc'?-1:1;
        let rows=snap.docs.map(row=>({id:row.id,data:row.data()}));
        rows=rows.filter(({data})=>{
          for(const [field,value] of Object.entries(filters)){
            if(data?.[field]!==value)return false;
          }
          if(sort!=='__name__'){
            if(data?.[sort]===undefined)return false;
            const val=data[sort];
            for(const [operator,bound] of rangeEntries){
              const cmp=compareValues(val,bound);
              if(operator==='lt'&&!(cmp<0))return false;
              if(operator==='lte'&&!(cmp<=0))return false;
              if(operator==='gt'&&!(cmp>0))return false;
              if(operator==='gte'&&!(cmp>=0))return false;
            }
          }
          return true;
        });
        rows.sort((a,b)=>{
          const keyA=sort==='__name__'?a.id:a.data?.[sort];
          const keyB=sort==='__name__'?b.id:b.data?.[sort];
          const primary=compareValues(keyA,keyB)*dir;
          if(primary!==0)return primary;
          return compareValues(a.id,b.id)*dir;
        });
        if(Array.isArray(after)&&after.length>0){
          rows=rows.filter(item=>{
            if(sort==='__name__'){
              return compareValues(item.id,after[0])*dir>0;
            }
            const c1=compareValues(item.data?.[sort],after[0])*dir;
            if(c1>0)return true;
            if(c1<0)return false;
            if(after.length>1)return compareValues(item.id,after[1])*dir>0;
            return false;
          });
        }
        return rows.slice(0,limit).map(r=>r.data);
      }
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
