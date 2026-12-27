import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCanonicalSandboxQuote,createCanonicalSandboxCheckout,verifyCanonicalSandboxCapture} from '../server/commercial/canonical-sandbox-checkout.mjs';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
const revision='a'.repeat(64);
const fixture=()=>({revision,request:{id:'AGR-1',authorId:'AUTH-1',source:'online_request',agreementExecuted:true,agreedTotalPaise:399900},
 project:{id:'PROJ-1',authorId:'AUTH-1',state:'pending_payment',financeOnly:true,financeAgreementId:'AGR-1'},
 contract:{id:'AGR-1',projectId:'PROJ-1',authorId:'AUTH-1',revision,executed:true,currency:'INR',amountMinor:399900,paymentSource:'zoho_installments',zohoEnvironment:'sandbox',zohoAccountId:'TEST-ACCOUNT'},
 plan:{id:'PROJ-1',projectId:'PROJ-1',authorId:'AUTH-1',agreementId:'AGR-1',agreementRevision:revision,currency:'INR',revision:2,status:'outstanding',reconciliationStatus:'balanced',agreedTotalPaise:399900,paidPaise:100000,sandboxPaidPaise:100000,paymentEnvironment:'sandbox',outstandingPaise:299900,installments:[{id:'I-1',amountPaise:199900,paidPaise:100000},{id:'I-2',amountPaise:200000,paidPaise:0}]}});
const provider={configured:true,environment:'sandbox',accountId:'TEST-ACCOUNT'};
const actor={uid:'holder',role:'customer',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
const request={expectedPlanRevision:2,amountPaise:50000,installmentId:'I-1'};
const response=(input:any)=>({provider:'zoho_payments',environment:'sandbox',accountId:input.accountId,sessionId:'SESSION-1',reference:input.reference,amountMinor:input.amountMinor,currency:'INR',status:'created'});
test('sandbox quote derives full or partial amount from signed ledger and rejects stale, foreign or unsafe payment',()=>{
 const c=fixture();
 assert.equal(buildCanonicalSandboxQuote(c,{expectedPlanRevision:2},provider).amountMinor,299900);
 assert.equal(buildCanonicalSandboxQuote(c,{expectedPlanRevision:2,installmentId:'I-1'},provider).amountMinor,99900);
 assert.equal(buildCanonicalSandboxQuote(c,request,provider).amountMinor,50000);
 for(const input of [{...request,amountPaise:100000},{...request,amountPaise:0.5},{...request,installmentId:'OTHER'},{...request,expectedPlanRevision:1}])assert.throws(()=>buildCanonicalSandboxQuote(c,input,provider));
 assert.throws(()=>buildCanonicalSandboxQuote(c,request,{...provider,environment:'live'}),{code:'CANONICAL_SANDBOX_DISABLED'});
 assert.throws(()=>buildCanonicalSandboxQuote({...c,contract:{...c.contract,paymentSource:'unconfigured_online'}},request,provider),{code:'CANONICAL_SANDBOX_DISABLED'});
 assert.throws(()=>buildCanonicalSandboxQuote({...c,plan:{...c.plan,agreementRevision:'b'.repeat(64)}},request,provider));
 assert.throws(()=>buildCanonicalSandboxQuote({...c,plan:{...c.plan,reconciliationStatus:'mismatch'}},request,provider));
});
test('durable claim prevents concurrent sessions and retry-key changes; capture requires all explicit evidence',async()=>{
 const db=createTransactionalFirestoreAdapter();let calls=0;
 const checkout=createCanonicalSandboxCheckout({db,readContext:async()=>fixture(),gateway:{...provider,createSession:async(input:any)=>{calls++;return response(input);}}});
 const [first,duplicate]=await Promise.all([checkout.initiate(actor,'AGR-1',request,'retry-key-01'),checkout.initiate(actor,'AGR-1',request,'retry-key-01')]);
 assert.equal(calls,1);assert.equal(first.attemptId,duplicate.attemptId);
 const replay=await checkout.initiate(actor,'AGR-1',request,'retry-key-01');
 assert.equal(replay.status,'session_linked');assert.equal(replay.sessionId,'SESSION-1');
 await assert.rejects(()=>checkout.initiate(actor,'AGR-1',{...request,amountPaise:40000},'retry-key-01'));
 await assert.rejects(()=>checkout.initiate(actor,'AGR-1',request,'retry-key-02'));
 const attempt=(await db.getDoc('canonical_payment_attempts/'+replay.attemptId)).data();
 const evidence={provider:'zoho_payments',environment:'sandbox',accountId:'TEST-ACCOUNT',sessionId:'SESSION-1',reference:replay.attemptId,paymentId:'PAY-1',status:'captured',amountMinor:50000,currency:'INR',refundedMinor:0,disputed:false};
 assert.equal(verifyCanonicalSandboxCapture(attempt,evidence).amountMinor,50000);
 for(const changes of [{refundedMinor:1},{refundedMinor:undefined},{disputed:undefined},{disputed:true},{amountMinor:49999},{currency:undefined},{environment:'live'},{accountId:'OTHER'},{sessionId:'OTHER'},{reference:'OTHER'},{status:'pending'},{paymentId:''}])assert.throws(()=>verifyCanonicalSandboxCapture(attempt,{...evidence,...changes}));
 assert.equal((await db.listCollection('payment_records')).length,0);
});
test('ambiguous provider result holds guard, does not retry or fabricate a session',async()=>{
 const db=createTransactionalFirestoreAdapter();let calls=0;
 const checkout=createCanonicalSandboxCheckout({db,readContext:async()=>fixture(),gateway:{...provider,createSession:async()=>{calls++;throw Error('timeout');}}});
 const a=await checkout.initiate(actor,'AGR-1',request,'retry-key-03');
 assert.equal(a.status,'needs_review');assert.ok(!('sessionId' in a));
 assert.equal((await checkout.initiate(actor,'AGR-1',request,'retry-key-03')).status,'needs_review');
 await assert.rejects(()=>checkout.initiate(actor,'AGR-1',request,'retry-key-04'));
 assert.equal(calls,1);
});
test('provider response amount mismatch and ledger revision change require review',async()=>{
 for(const change of ['amount','revision']){
  const db=createTransactionalFirestoreAdapter(),c=fixture();
  const checkout=createCanonicalSandboxCheckout({db,readContext:async()=>c,gateway:{...provider,createSession:async(input:any)=>{if(change==='revision')c.plan.revision++;return {...response(input),amountMinor:change==='amount'?1:input.amountMinor};}}});
  const result=await checkout.initiate(actor,'AGR-1',request,'retry-key-05');
  assert.equal(result.status,'needs_review');assert.ok(!('sessionId' in result));
 }
});

test('one sandbox account and session cannot bind two agreements',async()=>{
 const db=createTransactionalFirestoreAdapter();
 const checkout=createCanonicalSandboxCheckout({db,readContext:async(_read:any,_actor:any,id:string)=>{const c=fixture();c.request.id=id;c.contract.id=id;c.plan.agreementId=id;c.project.financeAgreementId=id;return c;},gateway:{...provider,createSession:async(input:any)=>response(input)}});
 const first=await checkout.initiate(actor,'AGR-1',request,'retry-key-06');
 const second=await checkout.initiate(actor,'AGR-2',request,'retry-key-07');
 assert.equal(first.status,'session_linked');assert.equal(second.status,'needs_review');assert.ok(!('sessionId' in second));
 assert.equal((await db.listCollection('canonical_payment_attempt_sessions')).length,1);
});

test('verified sandbox capture allocates once, advances balance and allows next installment without granting real paid status',async()=>{
 const c=fixture();const db=createTransactionalFirestoreAdapter({'project_payment_plans/PROJ-1':c.plan});
 let calls=0,sessionCount=0;
 const checkout=createCanonicalSandboxCheckout({db,readContext:async(read:any)=>({...c,plan:(await read('project_payment_plans/PROJ-1')).data()}),
 gateway:{...provider,createSession:async(input:any)=>({...response(input),sessionId:'SESSION-'+(++sessionCount)}),retrieveCapture:async(input:any)=>{calls++;return {provider:'zoho_payments',environment:'sandbox',accountId:input.accountId,sessionId:input.sessionId,reference:input.reference,paymentId:input.paymentId,status:'captured',amountMinor:50000,currency:'INR',refundedMinor:0,disputed:false};}}});
 const attempt=await checkout.initiate(actor,'AGR-1',request,'retry-key-08');
 const [first,second]=await Promise.all([checkout.settle(actor,'AGR-1',attempt.attemptId,'PAY-8'),checkout.settle(actor,'AGR-1',attempt.attemptId,'PAY-8')]);
 assert.equal(Number(first.duplicate)+Number(second.duplicate),1);assert.equal(first.plan.paidPaise,150000);assert.equal(second.plan.outstandingPaise,249900);
 const saved=(await db.getDoc('project_payment_plans/PROJ-1')).data();assert.equal(saved.gatewayPaidPaise,0);assert.equal(saved.sandboxPaidPaise,150000);assert.equal(saved.installments[0].paidPaise,150000);
 const records=await db.listCollection('payment_records');assert.equal(records.length,1);assert.equal(records[0].data.isGatewayVerified,false);assert.equal(records[0].data.status,'sandbox_verified');
 const n=await checkout.initiate(actor,'AGR-1',{...request,expectedPlanRevision:3,amountPaise:49900},'retry-key-09');
 assert.equal(n.status,'session_linked');assert.notEqual(n.attemptId,attempt.attemptId);assert.ok(calls>=1);
 await assert.rejects(()=>checkout.settle(actor,'AGR-1',attempt.attemptId,'OTHER-PAY'));
});
test('capture mismatch or failed transaction never changes sandbox ledger',async()=>{
 const c=fixture();const db=createTransactionalFirestoreAdapter({'project_payment_plans/PROJ-1':c.plan});
 let amount=1;
 const checkout=createCanonicalSandboxCheckout({db,readContext:async(read:any)=>({...c,plan:(await read('project_payment_plans/PROJ-1')).data()}),
 gateway:{...provider,createSession:async(input:any)=>response(input),retrieveCapture:async(input:any)=>({provider:'zoho_payments',environment:'sandbox',accountId:input.accountId,sessionId:input.sessionId,reference:input.reference,paymentId:input.paymentId,status:'captured',amountMinor:amount,currency:'INR',refundedMinor:0,disputed:false})}});
 const attempt=await checkout.initiate(actor,'AGR-1',request,'retry-key-10');
 await assert.rejects(()=>checkout.settle(actor,'AGR-1',attempt.attemptId,'PAY-10'));
 amount=50000;db.setFailOnWritePath('project_payment_plans/');
 await assert.rejects(()=>checkout.settle(actor,'AGR-1',attempt.attemptId,'PAY-10'));
 assert.equal((await db.listCollection('payment_records')).length,0);
 assert.equal((await db.getDoc('project_payment_plans/PROJ-1')).data().paidPaise,100000);
 assert.equal((await db.getDoc('canonical_payment_attempts/'+attempt.attemptId)).data().state,'session_linked');
 db.setFailOnWritePath(null);
 assert.equal((await checkout.settle(actor,'AGR-1',attempt.attemptId,'PAY-10')).plan.paidPaise,150000);
});
test('only a terminal provider expiry can release a held sandbox session without settlement',async()=>{
 const c=fixture(),db=createTransactionalFirestoreAdapter({'project_payment_plans/PROJ-1':c.plan});
 let counter=0,outcome='needs_review';
 const checkout=createCanonicalSandboxCheckout({db,readContext:async()=>c,gateway:{...provider,
  createSession:async(input:any)=>({...response(input),sessionId:'SESSION-'+(++counter)}),
  retrieveSession:async()=>({status:outcome}),
 }});
 const first=await checkout.initiate(actor,'AGR-1',request,'retry-key-11');
 assert.equal((await checkout.recover(actor,'AGR-1')).status,'needs_review');
 await assert.rejects(()=>checkout.initiate(actor,'AGR-1',request,'retry-key-12'));
 await assert.rejects(()=>checkout.recover({...actor,uid:'outsider'},'AGR-1'));
 outcome='expired';
 assert.equal((await checkout.recover(actor,'AGR-1')).status,'expired');
 assert.equal((await checkout.recover(actor,'AGR-1')).attemptId,first.attemptId);
 const next=await checkout.initiate(actor,'AGR-1',request,'retry-key-12');
 assert.notEqual(next.attemptId,first.attemptId);
 assert.equal((await db.listCollection('payment_records')).length,0);
});

test('unsigned agreement cannot create even a sandbox provider session',async()=>{
 const db=createTransactionalFirestoreAdapter();let calls=0;
 const checkout=createCanonicalSandboxCheckout({db,readContext:async()=>{const c=fixture();return {...c,request:{...c.request,agreementExecuted:false}};},gateway:{...provider,createSession:async(input:any)=>{calls++;return response(input);}}});
 await assert.rejects(()=>checkout.initiate(actor,'AGR-1',request,'unsigned-retry-key'));
 assert.equal(calls,0);
 assert.equal((await db.listCollection('payment_records')).length,0);
});
