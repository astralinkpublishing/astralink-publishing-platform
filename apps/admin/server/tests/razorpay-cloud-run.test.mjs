import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {testTarget,createReceiver,reconcileStartup} from '../razorpay-test-cloud-run.mjs';
import {createTransactionalFirestoreAdapter} from '../foundation/transactions.mjs';
import {createRazorpaySandbox} from '../commercial/razorpay-sandbox.mjs';

const env={K_SERVICE:'astralink-razorpay-test',PORT:'8080',ASTRALINK_STAGING_START_CONFIRMED:'true',
  ASTRALINK_STAGING_PROJECT_ID:'example-stage',GOOGLE_CLOUD_PROJECT:'example-stage',
  ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID:'example-production',
  ASTRALINK_DATABASE_ID:'(default)',ASTRALINK_BACKEND_MODE:'staging'};
test('requires a separate staging project and isolated service, port and identity',()=>{
  assert.deepEqual(testTarget(env),{projectId:'example-stage',databaseId:'(default)',port:8080});
  for(const changes of [{K_SERVICE:'astralink-invoices'},{ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID:'example-stage'},
    {PORT:'0'},{GOOGLE_CLOUD_PROJECT:'example-production'},{ASTRALINK_DATABASE_ID:''},
    {GOOGLE_APPLICATION_CREDENTIALS:'file'},{FIRESTORE_EMULATOR_HOST:'localhost'},
    {ASTRALINK_STAGING_START_CONFIRMED:''},{ASTRALINK_BACKEND_MODE:'production'}]){
    assert.throws(()=>testTarget({...env,...changes}));
  }
  assert.throws(()=>createReceiver(null));
});
test('isolated service exposes only health and the signed test route, reconciles the second installment once',async t=>{
  const db=createTransactionalFirestoreAdapter();
  const secret='fixture-unique-webhook-signature';
  const invoice={type:'invoice',id:'inv_fixture',currency:'INR',amount:1000000,status:'partially_paid',amount_paid:500000,amount_due:500000};
  const sandbox=createRazorpaySandbox(db,{...env,RAZORPAY_TEST_ENABLED:'true',
    RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_sample',key_secret:'fixture'}),
    RAZORPAY_TEST_INVOICE_ID:invoice.id,RAZORPAY_TEST_TOTAL_PAISE:'1000000',RAZORPAY_TEST_WEBHOOK_SECRET:secret
  },async()=>Response.json(invoice));
  const server=createReceiver(sandbox);
  await sandbox.sync();
  const result=async()=>(await db.getDoc('razorpay_test_invoices/inv_fixture')).data();
  assert.equal((await result()).outstandingPaise,500000);
  server.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(url+'/health')).status,200);
  for(const path of ['/api/v1/commercial/dashboard','/api/v1/webhooks/zoho/sandbox-payments','/api/v1/author-portal/profile'])
    assert.equal((await fetch(url+path,{method:'POST'})).status,404);
  const endpoint=url+'/api/v1/webhooks/razorpay/test';
  Object.assign(invoice,{status:'paid',amount_paid:1000000,amount_due:0});
  const body=JSON.stringify({entity:'event',event:'invoice.paid',payload:{invoice:{entity:invoice}}});
  const headers={'content-type':'application/json','x-razorpay-event-id':'evt_2'};
  assert.equal((await fetch(endpoint,{body,method:'POST',headers})).status,400);
  assert.equal((await result()).outstandingPaise,500000);
  headers['x-razorpay-signature']=createHmac('sha256',secret).update(body).digest('hex');
  for(let i=0;i<2;i++)assert.equal((await fetch(endpoint,{body,method:'POST',headers})).status,204);
  assert.equal((await result()).outstandingPaise,0);
  assert.equal((await db.listCollection('razorpay_test_events')).length,1);
});

test('shared Cloud Run receiver rejects production and ambiguous database targets',()=>{
 const project='spartan-monument-v7cdj';
 const shared={...env,ASTRALINK_STAGING_PROJECT_ID:project,GOOGLE_CLOUD_PROJECT:project,
   ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID:project,ALLOW_LIVE_PAYMENTS:'false',ASTRALINK_DATABASE_ID:'astralink-sandbox'};
 assert.equal(testTarget(shared).databaseId,'astralink-sandbox');
 for (const change of [{ASTRALINK_DATABASE_ID:'(default)'},{ASTRALINK_DATABASE_ID:'production'},
    {ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID:'another-project'},{ALLOW_LIVE_PAYMENTS:'true'}])
   assert.throws(()=>testTarget({...shared,...change}));
});

test('startup retries temporary Firestore failures, never bypasses a rejected invoice',async()=>{
  let calls=0;
  const waits=[];
  await reconcileStartup({async sync(){
    if(++calls<3)throw Object.assign(Error(),{code:'PERSISTENCE_UNAVAILABLE'});
  }},async ms=>waits.push(ms));
  assert.deepEqual(waits,[2000,5000]);
  await assert.rejects(reconcileStartup({async sync(){throw Error('Unverified invoice balance');}},
    async()=>assert.fail('invalid invoice must stop')),/Unverified invoice/);
  await assert.rejects(reconcileStartup({async sync(){throw Error('Test invoice lookup unavailable');}},
    async()=>{}),/lookup unavailable/);
});
