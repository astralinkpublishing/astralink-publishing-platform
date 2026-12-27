import assert from 'node:assert/strict';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, getIdToken } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp, terminate } from 'firebase/firestore';
const projectId='demo-astralink-m02';
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.GCLOUD_PROJECT!==projectId)throw Error('Refusing non-emulator target');
const admin=initAdmin({projectId},'m02-rules-test');
const adb=adminFirestore(admin);
const clients=[];
async function make(name,signedIn=true){
 const app=initializeApp({projectId,apiKey:'demo-only',authDomain:projectId+'.firebaseapp.com'},name);
 const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
 const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',8080);
 clients.push({app,db});
 const uid=signedIn?(await createUserWithEmailAndPassword(auth,name+'@example.test','test-only-password-123')).user.uid:null;
 return {db,uid,auth};
}
let count=0;
async function denied(fn){await assert.rejects(fn,e=>e.code==='permission-denied');count++;}
async function allowed(fn){const result=await fn();count++;return result;}
try{
 const a=await make('author-a'),b=await make('author-b'),staff=await make('staff'),anon=await make('anon',false);
 const profile=uid=>'users/'+uid;
 const order=uid=>profile(uid)+'/orders/order_demo';
 const combined = process.env.PHASE1_COMBINED === 'true';
 async function verify(actor) {
  await adminAuth(admin).updateUser(actor.uid,{emailVerified:true});
  await getIdToken(actor.auth.currentUser,true);
 }
 if (combined) {
  await verify(staff);
  await verify(a);
  await verify(b);
 }
 await adb.doc('admins/'+staff.uid).set(combined ? {role:'admin',active:true} : {enabled:true});
 for(const actor of [a,b]){
  await allowed(()=>setDoc(doc(actor.db,profile(actor.uid)),{uid:actor.uid,authMethod:'email',displayName:'Test Author',createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  await adb.doc(order(actor.uid)).set({orderId:'order_demo',userId:actor.uid,status:'paid',totalAmount:100,zohoBooksInvoiceId:'invoice_demo'});
 }
 await adb.doc('plan_payment_orders/order_demo').set({userId:a.uid,status:'paid'});
 const registries=['commerce_customer_identities','commerce_customer_email_claims','commerce_customer_reverse'];
 for(const name of registries)await adb.doc(name+'/fixture').set({uid:a.uid});
 assert.equal((await allowed(()=>getDoc(doc(a.db,order(a.uid))))).exists(),true);
 assert.equal((await allowed(()=>getDocs(collection(a.db,profile(a.uid)+'/orders')))).size,1);
 await allowed(()=>updateDoc(doc(a.db,profile(a.uid)),{displayName:'Updated author',updatedAt:serverTimestamp()}));
 await denied(()=>getDoc(doc(b.db,order(a.uid))));
 await denied(()=>getDocs(collection(b.db,profile(a.uid)+'/orders')));
 await denied(()=>getDoc(doc(anon.db,order(a.uid))));
 await denied(()=>updateDoc(doc(b.db,profile(a.uid)),{displayName:'Wrong owner',updatedAt:serverTimestamp()}));
 for(const actor of [a,b,staff,anon]){
  await denied(()=>setDoc(doc(actor.db,profile(a.uid)+'/orders/new_order'),{userId:a.uid,status:'paid'}));
  await denied(()=>updateDoc(doc(actor.db,order(a.uid)),{zohoBooksInvoiceId:'forged',status:'paid'}));
  await denied(()=>deleteDoc(doc(actor.db,order(a.uid))));
  await denied(()=>getDoc(doc(actor.db,'plan_payment_orders/order_demo')));
  await denied(()=>setDoc(doc(actor.db,'plan_payment_orders/order_demo'),{status:'paid'}));
  for(const name of registries){
   await denied(()=>getDoc(doc(actor.db,name+'/fixture')));
   await denied(()=>setDoc(doc(actor.db,name+'/fixture'),{uid:'forged'}));
  }
 }
 assert.equal((await allowed(()=>getDoc(doc(staff.db,order(a.uid))))).exists(),true);
 assert.equal((await adb.doc(order(a.uid)).get()).data().zohoBooksInvoiceId,'invoice_demo');
 if (combined) {
  await adb.doc('projects/test_project').set({authorEmail:'author-a@example.test'});
  const leadRef = doc(staff.db,'leads/lead_demo');
  await allowed(()=>setDoc(leadRef,{
   id:'lead_demo',name:'Test lead',title:'Test book',stage:'new',followUp:'',
   authorId:null,events:[],createdAt:serverTimestamp(),updatedAt:serverTimestamp(),updatedByUid:staff.uid
  }));
  await allowed(()=>updateDoc(leadRef,{stage:'contacted',updatedAt:serverTimestamp(),updatedByUid:staff.uid}));
  await denied(()=>updateDoc(doc(a.db,'leads/lead_demo'),{stage:'closed',updatedByUid:a.uid,updatedAt:serverTimestamp()}));
  await allowed(()=>getDoc(doc(a.db,'projects/test_project')));
  await denied(()=>getDoc(doc(b.db,'projects/test_project')));
  await allowed(()=>getDocs(collection(staff.db,'leads')));
  await denied(()=>getDocs(collection(a.db,'leads')));
  await denied(()=>getDocs(collection(anon.db,'leads')));
  await denied(()=>setDoc(doc(a.db,'admins/'+a.uid),{role:'admin',active:true}));
  for (const legacy of [{role:'admin',active:false},{role:'reader',active:true},{enabled:true}]) {
   await adb.doc('admins/'+staff.uid).set(legacy);
   await denied(()=>getDoc(doc(staff.db,order(a.uid))));
   await denied(()=>getDoc(doc(staff.db,'leads/lead_demo')));
  }
 }
 if(process.env.M03_CATALOGUE_RULES==='true'){
  // Existing Auth emulator users, plus active publisher/manager custom claims.
  await verify(staff);
  await adminAuth(admin).setCustomUserClaims(staff.uid,{cataloguePublisher:true,catalogueManager:true});
  await getIdToken(staff.auth.currentUser,true);
  await adb.doc('admins/'+staff.uid).set(combined?{role:'admin',active:true}:{enabled:true});
  const before=count;
  for(const name of ["catalogue_books","catalogue_authors","catalogue_categories","catalogue_collections","catalogue_revisions","catalogue_publications","catalogue_audit_logs","catalogue_medusa_links","catalogue_feed_control","catalogue_feed_revisions","catalogue_mutation_lock"]){
   await adb.doc(name+'/fixture').set({marker:'server-only'});
   for(const actor of [a,b,staff,anon]){
    await denied(()=>getDoc(doc(actor.db,name+'/fixture')));
    await denied(()=>getDocs(collection(actor.db,name)));
    await denied(()=>setDoc(doc(actor.db,name+'/new'),{marker:'forged'}));
    await denied(()=>updateDoc(doc(actor.db,name+'/fixture'),{marker:'forged'}));
    await denied(()=>deleteDoc(doc(actor.db,name+'/fixture')));
   }
  }
  console.log('M03 catalogue browser denial checks passed: '+(count-before));
 }
 console.log('M02/M03 actual Firebase Auth/Firestore emulator checks passed: '+count);
}finally{
 for(const c of clients){await terminate(c.db);await deleteApp(c.app);}
 await adb.terminate();await deleteAdmin(admin);
}
