import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} from 'firebase/auth';
import {commerceOrigin} from './isolated-commerce-origin.mjs';
const projectId='demo-astralink-m02';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.GCLOUD_PROJECT!==projectId)throw Error('Refusing non-emulator target');
const key=readFileSync('/tmp/m02-review-seed.log','utf8').replace(/\x1b\[[0-9;]*m/g,'').match(/MEDUSA_PUBLISHABLE_KEY=(\S+)/)?.[1];
assert.ok(key);
const apps=[];
async function make(name){
 const app=initializeApp({projectId,apiKey:'demo-only'},name);apps.push(app);
 const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
 const user=(await createUserWithEmailAndPassword(auth,name+'@example.test','fixture-only-password-123')).user;
 return {uid:user.uid,token:await user.getIdToken()};
}
async function sync(token,body){
 const res=await fetch(commerceOrigin+'/store/astralink/customers/sync',{method:'POST',redirect:'error',headers:{'x-publishable-api-key':key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 return {status:res.status,data:await res.json().catch(()=>null)};
}
try{
 const a=await make('runtime-a'),b=await make('runtime-b');
 assert.equal((await sync(null,{displayName:'Anonymous'})).status,401);
 const first=await sync(a.token,{displayName:'Author A'});assert.equal(first.status,201,JSON.stringify(first.data));
 const id=first.data.customer.id;assert.ok(id);
 assert.equal(first.data.customer.metadata.firebase_uid,a.uid);
 const again=await sync(a.token,{displayName:'Author A Updated',email:'runtime-b@example.test',userId:b.uid});
 assert.equal(again.status,200,JSON.stringify(again.data));assert.equal(again.data.customer.id,id);
 const other=await sync(b.token,{displayName:'Author B',email:first.data.customer.email,userId:a.uid,customerId:id});
 assert.equal(other.status,201,JSON.stringify(other.data));
 assert.notEqual(other.data.customer.id,id);assert.equal(other.data.customer.metadata.firebase_uid,b.uid);
 const repeat=await sync(b.token,{displayName:'Author B Updated'});assert.equal(repeat.status,200);assert.equal(repeat.data.customer.id,other.data.customer.id);
 console.log('M02 Medusa customer sync with real Firebase emulators: two-user identity isolation passed');
}finally{for(const app of apps)await deleteApp(app)}
