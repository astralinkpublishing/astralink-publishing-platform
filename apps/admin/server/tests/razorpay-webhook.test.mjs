import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {once} from 'node:events';
import {createPublishingHttpServer} from '../publishing-requests/runtime.mjs';
import {createTransactionalFirestoreAdapter} from '../foundation/transactions.mjs';
import {createRazorpaySandbox} from '../commercial/razorpay-sandbox.mjs';

test('test webhook HTTP boundary rejects invalid input and retries provider failures',async t=>{
  const db=createTransactionalFirestoreAdapter();
  const secret='private-test-only-fixture-1234';
  const invoice={id:'inv_fixture',type:'invoice',currency:'INR',amount:1000000,amount_paid:500000,amount_due:500000,status:'partially_paid'};
  let available=false;
  const razorpaySandbox=createRazorpaySandbox(db,{
    ASTRALINK_BACKEND_MODE:'staging',RAZORPAY_TEST_ENABLED:'true',
    RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_fixture',key_secret:'fixture'}),
    RAZORPAY_TEST_WEBHOOK_SECRET:secret,RAZORPAY_TEST_INVOICE_ID:invoice.id,RAZORPAY_TEST_TOTAL_PAISE:'1000000'
  },async()=>available?Response.json(invoice):new Response('',{status:503}));
  const deps={db,identityVerifier:{},razorpaySandbox:null};
  const server=createPublishingHttpServer(deps);
  t.after(()=>server.close());
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/api/v1/webhooks/razorpay/test';
  const body=JSON.stringify({entity:'event',event:'invoice.partially_paid',payload:{invoice:{entity:invoice}}},null,2);
  const post=async(data=body,type='application/json')=>(await fetch(url,{method:'POST',body:data,headers:{
    'content-type':type,'x-razorpay-event-id':'evt_123','x-razorpay-signature':createHmac('sha256',secret).update(body).digest('hex')
  }})).status;
  assert.equal(await post(),404);
  deps.razorpaySandbox=razorpaySandbox;
  assert.equal((await fetch(url)).status,404);
  assert.equal(await post(body,'text/plain'),415);
  assert.equal(await post('x'.repeat(65537)),413);
  assert.equal(await post(body+' '),400);
  assert.equal(await post(),503);
  available=true;
  assert.equal(await post(),204);
  assert.equal(await post(),204);
  assert.equal((await db.listCollection('razorpay_test_events')).length,1);
  assert.equal((await db.getDoc('razorpay_test_invoices/inv_fixture')).data().paidPaise,500000);
});
