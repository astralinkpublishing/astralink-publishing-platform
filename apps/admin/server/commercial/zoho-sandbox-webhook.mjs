import {createHmac,timingSafeEqual} from 'node:crypto';
import {BackendHttpError} from '../foundation/auth.mjs';
import {hashPayloadCanonical as digest} from '../foundation/transactions.mjs';

const supported=new Set(['payment.succeeded','payment.failed','refund.succeeded','refund.failed']);
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const invalid=()=>new BackendHttpError(400,'INVALID_ZOHO_WEBHOOK','Invalid Zoho sandbox notification.');
const get=async(read,path)=>(await read(path)).data();

export function createZohoSandboxWebhook({db,canonicalSandboxGateway,clock=()=>new Date()}){
  const gateway=canonicalSandboxGateway;
  if(gateway?.configured!==true||gateway.environment!=='sandbox'||!gateway.webhookSigningKey)return null;

  return async(raw,signature)=>{
    const receivedAt=new Date(clock());
    const parts=typeof signature==='string'&&signature.match(/^t=(\d{13}),\s*v=([0-9a-f]{64})$/i);
    if(!parts||Math.abs(receivedAt.getTime()-Number(parts[1]))>600_000||!Buffer.isBuffer(raw))throw invalid();
    const expected=createHmac('sha256',gateway.webhookSigningKey).update(parts[1]+'.').update(raw).digest();
    if(!timingSafeEqual(expected,Buffer.from(parts[2],'hex')))throw invalid();
    let event;
    try{event=JSON.parse(raw.toString('utf8'));}catch{throw invalid();}
    if(event?.live_mode!==false||String(event.account_id)!==gateway.accountId||
       !/^\d{1,30}$/.test(event.event_id_str??'')||typeof event.event_id_str!=='string')throw invalid();
    if(!supported.has(event.event_type))return;

    const paymentEvent=event.event_type.startsWith('payment.');
    const payment=event.event_object?.payment,refund=event.event_object?.refund;
    const paymentId=paymentEvent?payment?.payment_id:refund?.payment_id;
    if(!validId(paymentId)||(!paymentEvent&&!validId(refund?.refund_id)))throw invalid();
    // Zoho can notify about other sandbox products and payment types without a session.
    const sessionId=paymentEvent&&validId(payment?.payments_session_id)?payment.payments_session_id:null;
    const eventPath='canonical_sandbox_webhook_events/'+digest([gateway.accountId,event.event_id_str]);
    await db.runTransaction(async tx=>{
      const existing=await get(tx.get,eventPath);
      if(existing)return;
      const session=sessionId?await get(tx.get,'canonical_payment_attempt_sessions/'+digest(['sandbox',gateway.accountId,sessionId])):null;
      const receipt=paymentEvent?null:await get(tx.get,'payment_records/'+digest(['zoho_payments',paymentId.toLowerCase()]));
      const attemptId=session?.attemptId??receipt?.sandboxAttemptId;
      const attempt=validId(attemptId)?await get(tx.get,'canonical_payment_attempts/'+attemptId):null;
      const quote=attempt?.quote;
      const matched=quote?.environment==='sandbox'&&quote.accountId===gateway.accountId&&
        (paymentEvent?session?.agreementId===quote.agreementId&&attempt.session?.sessionId===sessionId&&payment.reference_number===attempt.id:
          receipt?.paymentEnvironment==='sandbox'&&receipt.status==='sandbox_verified'&&receipt.reference===paymentId&&
          receipt.projectId===quote.projectId&&receipt.authorId===quote.authorId&&attempt.state==='settled');
      // A refund signal can hold further checkout for a matched test ledger. The
      // provider notice never writes a financial correction or creates a receipt.
      if(matched&&event.event_type==='refund.succeeded'){
        const planPath='project_payment_plans/'+quote.projectId;
        const plan=await get(tx.get,planPath);
        if(plan?.paymentEnvironment==='sandbox'&&plan.agreementId===quote.agreementId&&plan.agreementRevision===quote.agreementRevision&&
           plan.authorId===quote.authorId&&plan.reconciliationStatus!=='mismatch'){
          tx.set(planPath,{...plan,reconciliationStatus:'mismatch',revision:plan.revision+1,updatedAt:receivedAt.toISOString()});
        }
      }
      tx.create(eventPath,{type:event.event_type,environment:'sandbox',paymentId,sessionId,
        refundId:paymentEvent?null:refund.refund_id,receivedAt:receivedAt.toISOString(),
        ...(matched?{agreementId:quote.agreementId,attemptId}:{})});
    });
  };
}
