import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createRazorpaySandbox} from '../server/commercial/razorpay-sandbox.mjs';
import {createAgreementPaymentService} from '../server/commercial/agreement-payments.mjs';
import {canonicalizeJson,sha256Hex} from '../server/foundation/canonicalVerification.mjs';

const env={ASTRALINK_BACKEND_MODE:'staging',RAZORPAY_TEST_ENABLED:'true',
  RAZORPAY_TEST_WEBHOOK_SECRET:'test-only-webhook-signing-fixture',
  RAZORPAY_TEST_INVOICE_ID:'inv_fixture',RAZORPAY_TEST_TOTAL_PAISE:'1000000',
  RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_fixture',key_secret:'fake'})};
const path='razorpay_test_invoices/inv_fixture';
const row=(paid=500000)=>({id:'inv_fixture',type:'invoice',currency:'INR',amount:1000000,
  amount_paid:paid,amount_due:1000000-paid,status:paid===1000000?'paid':'partially_paid'});
function notice(invoice=row(),id='evt_1'){
  const raw=Buffer.from(JSON.stringify({entity:'event',event:'invoice.'+invoice.status,payload:{invoice:{entity:invoice}}},null,2));
  return {raw,headers:{'x-razorpay-event-id':id,'x-razorpay-signature':createHmac('sha256',env.RAZORPAY_TEST_WEBHOOK_SECRET).update(raw).digest('hex')}};
}
const reply=(data:any)=>async()=>Response.json(data);
test('off by default, refuses production, mismatched binding settings and live credentials',()=>{
  assert.equal(createRazorpaySandbox({},{}),null);
  for(const changes of [{ASTRALINK_BACKEND_MODE:'production'},{RAZORPAY_TEST_AGREEMENT_ID:'A'},
    {RAZORPAY_TEST_KEYS:env.RAZORPAY_TEST_KEYS.replace('rzp_test','rzp_live')},{RAZORPAY_TEST_WEBHOOK_SECRET:''}])
    assert.throws(()=>createRazorpaySandbox({},{...env,...changes}));
});
test('signature covers raw bytes, unknown invoices ignored before network or writes',async()=>{
  const db=createTransactionalFirestoreAdapter();
  const api=createRazorpaySandbox(db,env,()=>assert.fail());
  const {raw,headers}=notice();
  await assert.rejects(api.receive(Buffer.concat([raw,Buffer.from(' ')]),headers),{status:400});
  await assert.rejects(api.receive(raw,{}),{status:400});
  const other=notice({...row(),id:'inv_other'});
  await api.receive(other.raw,other.headers);
  assert.equal((await db.getDoc(path)).exists,false);
});
test('mismatched currency, total, identity, pending updates and provider failure cannot commit',async()=>{
  const db=createTransactionalFirestoreAdapter();
  const {raw,headers}=notice();
  for(const value of [{...row(),currency:'USD'},{...row(),amount:2},{...row(),id:'inv_other'},
    {...row(),amount_due:1},row(100),{...row(),status:'paid'}]){
    await assert.rejects(createRazorpaySandbox(db,env,reply(value)).receive(raw,headers));
  }
  await assert.rejects(createRazorpaySandbox(db,env,async()=>new Response('',{status:503})).receive(raw,headers));
  assert.equal((await db.listCollection('razorpay_test_events')).length,0);
  assert.equal((await db.getDoc(path)).exists,false);
});
test('receipt and balance commit together, parallel retries and late events never double count',async()=>{
  const db=createTransactionalFirestoreAdapter();
  let data=row();
  const api=createRazorpaySandbox(db,env,async(url:string,options:any)=>{
    assert.equal(url,'https://api.razorpay.com/v1/invoices/inv_fixture');
    assert.equal(options.redirect,'error');
    return Response.json(data);
  });
  await api.sync();
  assert.equal((await db.getDoc(path)).data().outstandingPaise,500000);
  data=row(1000000);
  const paid=notice(data,'evt_2'), late=notice();
  db.setFailOnWritePath('razorpay_test_events/');
  await assert.rejects(api.receive(paid.raw,paid.headers));
  assert.equal((await db.getDoc(path)).data().paidPaise,500000);
  db.setFailOnWritePath(null);
  await Promise.all([1,2].map(()=>api.receive(paid.raw,paid.headers)));
  data=row();
  await api.receive(late.raw,late.headers);
  assert.equal((await db.getDoc(path)).data().outstandingPaise,0);
  assert.equal((await db.listCollection('razorpay_test_events')).length,2);
  assert.equal((await db.listCollection('payment_records')).length,0);
  assert.equal(await api.summary(db.getDoc,'A','x',1000000),null);
});
test('only matching signed agreement exposes test amounts to finance and linked author, never settles the plan',async()=>{
  const payload={agreementId:'A',authorId:'B',bookTitle:'Test',negotiatedTerms:{currency:'INR',agreedAmountPaise:1000000}};
  const revision=sha256Hex(canonicalizeJson(payload));
  const executionMethod='first_party_electronic_acceptance', email='test@example.com';
  const db=createTransactionalFirestoreAdapter({
    'publishing_requests/A':{id:'A',authorId:'B',authorEmail:email,bookTitle:'Test',agreementExecuted:true,executionMethod,
      executionArchiveId:'archive',approvedRevision:1,canonicalAgreementSha256:'sha256:'+revision,agreedTotalPaise:1000000},
    'agreement_execution_archives/archive':{approvedPayload:payload,agreementId:'A',authorId:'B',revision:1,
      artifactStatus:'signed_pdf_archived',artifact:{sha256:'digest'},executionMethod,approvedCanonicalSha256:'sha256:'+revision,
      authorUid:'holder',authorSignature:{uid:'holder'},publisherSignature:{uid:'staff'},agreedAmountPaise:1000000},
    'author_accounts/holder':{firebaseUid:'holder',status:'linked',identityProofMethod:'invitation_acceptance',
      identityVerifiedAt:'2026-12-15',authorId:'B',verifiedEmail:email,linkedPublishingRequestIds:['A']}
  });
  const razorpaySandbox=createRazorpaySandbox(db,{...env,RAZORPAY_TEST_AGREEMENT_ID:'A',RAZORPAY_TEST_AGREEMENT_REVISION:revision},reply({...row(),short_url:'https://rzp.io/rzp/fixture'}));
  await razorpaySandbox.sync();
  const service=createAgreementPaymentService({db,razorpaySandbox});
  const actor={emailVerified:true,tokenExpiresAtMs:Date.now()+60000,email,uid:'holder',role:'author'};
  for(const viewer of [actor,{...actor,uid:'staff',role:'finance'}]){
    const result=await service.summary(viewer,'A');
    assert.equal(result.razorpayTestBalance.paidPaise,500000);
    assert.equal(result.razorpayTestBalance.checkoutUrl,viewer.role==='author'?'https://rzp.io/rzp/fixture':undefined);
    assert.equal(result.paidPaise,null);
    assert.equal(result.paymentCollectionEnabled,false);
  }
  await assert.rejects(service.summary({...actor,uid:'other'},'A'),{status:403});
  assert.equal(await razorpaySandbox.summary(db.getDoc,'A','wrong',1000000),null);
  assert.equal(await razorpaySandbox.summary(db.getDoc,'A',revision,123),null);
  const settled=createRazorpaySandbox(db,env,reply(row(1000000)));
  await settled.sync();
  const after=await service.summary(actor,'A');
  assert.equal(after.razorpayTestBalance.status,'paid');
  assert.equal(after.razorpayTestBalance.checkoutUrl,undefined);
  assert.equal(after.paidPaise,null);
  assert.equal(after.status,'awaiting_project');
});
