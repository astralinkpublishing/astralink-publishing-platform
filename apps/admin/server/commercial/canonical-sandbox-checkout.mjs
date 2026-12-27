import {randomUUID} from 'node:crypto';
import {BackendHttpError,assertAuthenticatedHolder} from '../foundation/auth.mjs';
import {hashPayloadCanonical as digest,appendAuditEventInTransaction} from '../foundation/transactions.mjs';
import {allocate,projectPlan} from './finance.mjs';

const conflict=message=>new BackendHttpError(409,'SANDBOX_PAYMENT_CONFLICT',message);
const unavailable=()=>new BackendHttpError(503,'CANONICAL_SANDBOX_DISABLED','Canonical sandbox checkout is not configured.');
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const money=v=>Number.isSafeInteger(v)&&v>=0;
const get=async(read,path)=>(await read(path)).data();
const assertInput=input=>{
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['expectedPlanRevision','amountPaise','installmentId'].includes(k))||
    !Number.isSafeInteger(input.expectedPlanRevision)||input.expectedPlanRevision<1||
    (input.amountPaise!=null&&(!money(input.amountPaise)||input.amountPaise===0))||
    (input.installmentId!=null&&!validId(input.installmentId)))throw new BackendHttpError(400,'VALIDATION_ERROR','Choose a valid amount and current payment schedule.');
  return {expectedPlanRevision:input.expectedPlanRevision,amountPaise:input.amountPaise??null,installmentId:input.installmentId??null};
};
export function buildCanonicalSandboxQuote(context,raw,gateway){
  const input=assertInput(raw);
  const {request,revision,project,contract,plan}=context??{};
  // The agreement must be reserved for this same sandbox account.
  if(gateway?.configured!==true||gateway.environment!=='sandbox'||!validId(gateway.accountId)||
    contract?.paymentSource!=='zoho_installments'||contract.zohoEnvironment!=='sandbox'||contract.zohoAccountId!==gateway.accountId)throw unavailable();
  if(request?.source!=='online_request'||request.agreementExecuted!==true||!validId(request.id)||!validId(request.authorId)||
    !validId(project?.id)||project.authorId!==request.authorId||project.state!=='pending_payment'||project.financeOnly!==true||project.financeAgreementId!==request.id||
    !/^[a-f0-9]{64}$/.test(revision??'')||contract.id!==request.id||contract.revision!==revision||contract.projectId!==project.id||contract.authorId!==request.authorId||
    contract.executed!==true||contract.currency!=='INR'||contract.amountMinor!==request.agreedTotalPaise||
    !plan||plan.id!==project.id||plan.projectId!==project.id||plan.authorId!==request.authorId||plan.agreementId!==request.id||plan.agreementRevision!==revision||
    plan.currency!=='INR'||plan.status!=='outstanding'||plan.reconciliationStatus!=='balanced'||plan.revision!==input.expectedPlanRevision||
    !money(plan.agreedTotalPaise)||!money(plan.paidPaise)||!money(plan.outstandingPaise)||plan.agreedTotalPaise!==contract.amountMinor||
    (plan.paymentEnvironment!=null&&plan.paymentEnvironment!=='sandbox')||!money(plan.sandboxPaidPaise??0)||(plan.gatewayPaidPaise??0)!==0||
    plan.paidPaise!==(plan.sandboxPaidPaise??0)||plan.outstandingPaise===0||plan.paidPaise+plan.outstandingPaise!==plan.agreedTotalPaise||
    !Array.isArray(plan.installments)||plan.installments.length<1||plan.installments.length>24||
    plan.installments.some(row=>!validId(row.id)||!money(row.amountPaise)||row.amountPaise===0||!money(row.paidPaise)||row.paidPaise>row.amountPaise)||
    new Set(plan.installments.map(row=>row.id)).size!==plan.installments.length||
    plan.installments.reduce((sum,row)=>sum+row.amountPaise,0)!==plan.agreedTotalPaise||
    plan.installments.reduce((sum,row)=>sum+row.paidPaise,0)!==plan.paidPaise)throw conflict('The signed agreement or payment ledger requires review.');
  const selected=input.installmentId===null?null:plan.installments.find(row=>row.id===input.installmentId);
  if(input.installmentId!==null&&!selected)throw conflict('The selected installment does not belong to this agreement.');
  const maximum=selected?selected.amountPaise-selected.paidPaise:plan.outstandingPaise;
  const amountMinor=input.amountPaise??maximum;
  if(amountMinor<=0||amountMinor>maximum)throw conflict('Payment amount exceeds the selected outstanding balance.');
  return {agreementId:request.id,agreementRevision:revision,projectId:project.id,authorId:request.authorId,planRevision:plan.revision,
    installmentId:input.installmentId,amountMinor,currency:'INR',provider:'zoho_payments',environment:'sandbox',accountId:gateway.accountId};
}
function sessionMatches(attempt,session){
  return session?.provider==='zoho_payments'&&session.environment==='sandbox'&&session.accountId===attempt.quote.accountId&&
    validId(session.sessionId)&&session.reference===attempt.id&&session.amountMinor===attempt.quote.amountMinor&&session.currency==='INR'&&
    ['created','active','pending'].includes(session.status);
}
// This is an INTERNAL normalized evidence contract, not the raw Zoho response.
// A trusted adapter must obtain explicit refund/dispute state; missing fields never imply zero/false.
export function verifyCanonicalSandboxCapture(attempt,evidence){
  if(attempt?.state!=='session_linked'||!attempt.quote||!sessionMatches(attempt,attempt.session)||
    evidence?.provider!=='zoho_payments'||evidence.environment!=='sandbox'||evidence.accountId!==attempt.quote.accountId||
    evidence.sessionId!==attempt.session.sessionId||evidence.reference!==attempt.id||!validId(evidence.paymentId)||
    evidence.status!=='captured'||evidence.currency!=='INR'||evidence.amountMinor!==attempt.quote.amountMinor||
    evidence.disputed!==false||evidence.refundedMinor!==0)throw conflict('Provider capture does not match the reserved sandbox payment.');
  return {...attempt.quote,attemptId:attempt.id,sessionId:evidence.sessionId,paymentId:evidence.paymentId};
}
const projection=attempt=>({attemptId:attempt.id,status:attempt.state,amountPaise:attempt.quote.amountMinor,currency:'INR',
  ...(attempt.state==='session_linked'?{sessionId:attempt.session.sessionId}:{})});

// The existing ledger remains authoritative. An ambiguous provider outcome
// keeps the durable agreement guard in place.
export function createCanonicalSandboxCheckout({db,readContext,gateway,clock=()=>new Date()}){
  const now=()=>new Date(clock()).toISOString();
  async function initiate(actor,agreementId,raw,idempotencyKey){
    assertAuthenticatedHolder(actor);
    if(!['author','customer'].includes(actor.role))throw new BackendHttpError(403,'FORBIDDEN','Author account required.');
    if(!validId(agreementId)||typeof idempotencyKey!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(idempotencyKey))throw new BackendHttpError(400,'VALIDATION_ERROR','A valid retry key is required.');
    if(gateway?.configured!==true||gateway.environment!=='sandbox'||typeof gateway.createSession!=='function')throw unavailable();
    const input=assertInput(raw),payloadHash=digest(input),id='ASM-'+randomUUID();
    const keyPath='canonical_payment_attempt_keys/'+digest([actor.uid,agreementId,idempotencyKey]);
    const guardPath='canonical_payment_attempt_guards/'+digest(agreementId);
    const attemptPath=attemptId=>'canonical_payment_attempts/'+attemptId;
    const reservation=await db.runTransaction(async tx=>{
      const context=await readContext(tx.get,actor,agreementId);
      const [key,guard]=await Promise.all([get(tx.get,keyPath),get(tx.get,guardPath)]);
      if(key){
        const saved=await get(tx.get,attemptPath(key.attemptId));
        if(key.payloadHash!==payloadHash||!saved||saved.ownerUid!==actor.uid||saved.quote.agreementId!==agreementId)throw conflict('Retry key is already used for another payment.');
        if(saved.state==='session_linked'){
          const current=buildCanonicalSandboxQuote(context,input,gateway);
          if(digest(current)!==digest(saved.quote))throw conflict('Payment details changed. Ask the publishing team to reconcile the existing session.');
        }
        return {created:false,attempt:saved};
      }
      if(guard){
        const previous=await get(tx.get,attemptPath(guard.attemptId));
        if(previous?.quote?.agreementId!==agreementId||
           !(previous.state==='expired'||(previous.state==='settled'&&previous.receiptId)))throw conflict('An earlier checkout needs settlement or reconciliation before another can start.');
      }
      const quote=buildCanonicalSandboxQuote(context,input,gateway);
      const attempt={id,ownerUid:actor.uid,quote,payloadHash,state:'session_requested',createdAt:now(),updatedAt:now()};
      tx.create(attemptPath(id),attempt);
      tx.create(keyPath,{attemptId:id,payloadHash});
      if(guard)tx.set(guardPath,{attemptId:id});else tx.create(guardPath,{attemptId:id});
      return {created:true,attempt};
    });
    if(!reservation.created)return projection(reservation.attempt);
    const attempt=reservation.attempt;
    // The claim is durable before the external call. Never call the provider in a transaction.
    try{
      const session=await gateway.createSession({reference:id,amountMinor:attempt.quote.amountMinor,currency:'INR',accountId:attempt.quote.accountId});
      if(!sessionMatches(attempt,session))throw conflict('Provider session differs from the reservation.');
      const saved=await db.runTransaction(async tx=>{
        const context=await readContext(tx.get,actor,agreementId);
        const current=buildCanonicalSandboxQuote(context,input,gateway);
        const sessionPath='canonical_payment_attempt_sessions/'+digest([session.environment,session.accountId,session.sessionId]);
        const [old,guard,boundSession]=await Promise.all([get(tx.get,attemptPath(id)),get(tx.get,guardPath),get(tx.get,sessionPath)]);
        if(old?.state!=='session_requested'||guard?.attemptId!==id||digest(current)!==digest(old.quote)||boundSession)throw conflict('Checkout or provider session requires reconciliation.');
        tx.create(sessionPath,{attemptId:id,agreementId,createdAt:now()});
        const next={...old,state:'session_linked',session:{provider:session.provider,environment:session.environment,accountId:session.accountId,sessionId:session.sessionId,reference:session.reference,amountMinor:session.amountMinor,currency:session.currency,status:session.status},updatedAt:now()};
        tx.set(attemptPath(id),next);
        return next;
      });
      return projection(saved);
    }catch{
      // Preserve the original guard: the provider may have created a session.
      const saved=await db.runTransaction(async tx=>{
        const old=await get(tx.get,attemptPath(id));
        if(!old)throw conflict('Checkout reservation is unavailable.');
        if(old.state!=='session_requested')return old;
        const next={...old,state:'needs_review',updatedAt:now()};
        tx.set(attemptPath(id),next);
        return next;
      });
      return projection(saved);
    }
  }

  async function latest(actor,agreementId){
    return db.runTransaction(async tx=>{
      const context=await readContext(tx.get,actor,agreementId);
      if(context.contract?.zohoEnvironment!=='sandbox'||context.contract.zohoAccountId!==gateway.accountId)return null;
      const guard=await get(tx.get,'canonical_payment_attempt_guards/'+digest(agreementId));
      if(!guard)return null;
      const attempt=await get(tx.get,'canonical_payment_attempts/'+guard.attemptId);
      if(attempt?.ownerUid!==actor.uid||attempt.quote?.agreementId!==agreementId||
         attempt.quote.agreementRevision!==context.revision||attempt.quote.projectId!==context.project?.id||
         attempt.quote.accountId!==gateway.accountId)throw conflict('Checkout reservation requires reconciliation.');
      return attempt;
    });
  }

  async function recover(actor,agreementId){
    const attempt=await latest(actor,agreementId);
    if(!attempt)return {status:'no_attempt'};
    if(attempt.state!=='session_linked')return projection(attempt);
    const outcome=await gateway.retrieveSession({
      accountId:gateway.accountId,reference:attempt.id,sessionId:attempt.session.sessionId,amountMinor:attempt.quote.amountMinor,
    });
    if(outcome.status==='captured'){
      await settle(actor,agreementId,attempt.id,outcome.paymentId);
      return projection({...attempt,state:'settled'});
    }
    if(outcome.status!=='expired')return {...projection(attempt),status:outcome.status==='pending'?'pending':'needs_review'};
    return db.runTransaction(async tx=>{
      const context=await readContext(tx.get,actor,agreementId);
      const guard=await get(tx.get,'canonical_payment_attempt_guards/'+digest(agreementId));
      const path='canonical_payment_attempts/'+attempt.id;
      const current=await get(tx.get,path);
      if(current?.state==='settled'||current?.state==='expired')return projection(current);
      if(context.contract?.zohoEnvironment!=='sandbox'||context.contract.zohoAccountId!==gateway.accountId||
         context.revision!==attempt.quote.agreementRevision||current?.ownerUid!==actor.uid||
         guard?.attemptId!==attempt.id||current.state!=='session_linked'||digest(current.session)!==digest(attempt.session))
        throw conflict('Checkout reservation requires reconciliation.');
      const next={...current,state:'expired',updatedAt:now()};
      tx.set(path,next);
      appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:attempt.id,
        action:'payment.sandbox_session_expired',actor,occurredAt:now(),metadata:{agreementId,environment:'sandbox'}});
      return projection(next);
    });
  }

  // A provider adapter must retrieve a fresh authoritative capture; this
  // method never accepts payment evidence, amount, currency or account from a browser.
  async function settle(actor,agreementId,attemptId,paymentId){
    assertAuthenticatedHolder(actor);
    if(!['author','customer'].includes(actor.role))throw new BackendHttpError(403,'FORBIDDEN','Author account required.');
    if(!validId(agreementId)||!validId(attemptId)||!validId(paymentId))throw new BackendHttpError(400,'VALIDATION_ERROR','A valid payment reference is required.');
    if(gateway?.configured!==true||gateway.environment!=='sandbox'||typeof gateway.retrieveCapture!=='function')throw unavailable();
    const attemptPath='canonical_payment_attempts/'+attemptId;
    const guardPath='canonical_payment_attempt_guards/'+digest(agreementId);
    const ownerCheck=(attempt,context)=>{
      if(!attempt||attempt.ownerUid!==actor.uid||attempt.quote?.agreementId!==agreementId||
         attempt.quote.accountId!==gateway.accountId||context.request?.id!==agreementId||
         context.revision!==attempt.quote.agreementRevision||context.project?.id!==attempt.quote.projectId||
         context.project.state!=='pending_payment'||context.project.financeOnly!==true||
         context.contract?.zohoEnvironment!=='sandbox'||context.contract?.zohoAccountId!==gateway.accountId||
         context.contract?.paymentSource!=='zoho_installments')throw conflict('Payment reservation is unavailable.');
    };
    const result=await db.runTransaction(async tx=>{
      const context=await readContext(tx.get,actor,agreementId);
      const attempt=await get(tx.get,attemptPath);
      ownerCheck(attempt,context);
      if(attempt.state==='settled'){
        const receipt=await get(tx.get,'payment_records/'+attempt.receiptId);
        if(attempt.paymentId!==paymentId||receipt?.sandboxAttemptId!==attemptId||receipt?.reference!==paymentId||
           receipt?.paymentEnvironment!=='sandbox'||!context.plan)throw conflict('Settled payment reference mismatch.');
        return {settled:true,plan:projectPlan(context.plan,clock)};
      }
      if(attempt.state!=='session_linked')throw conflict('The session requires reconciliation before settlement.');
      return {settled:false,attempt};
    });
    if(result.settled)return {status:'settled',duplicate:true,plan:result.plan};
    let evidence;
    try{evidence=await gateway.retrieveCapture({paymentId,sessionId:result.attempt.session.sessionId,reference:attemptId,accountId:gateway.accountId});}
    catch{throw unavailable();}
    if(evidence?.paymentId!==paymentId)throw conflict('Provider payment reference mismatch.');
    verifyCanonicalSandboxCapture(result.attempt,evidence);
    const at=now();
    return db.runTransaction(async tx=>{
      const context=await readContext(tx.get,actor,agreementId);
      const attempt=await get(tx.get,attemptPath);
      ownerCheck(attempt,context);
      const receiptId=digest(['zoho_payments',paymentId.toLowerCase()]);
      const [guard,receipt,session]=await Promise.all([
        get(tx.get,guardPath),get(tx.get,'payment_records/'+receiptId),
        get(tx.get,'canonical_payment_attempt_sessions/'+digest(['sandbox',gateway.accountId,attempt.session?.sessionId]))]);
      if(attempt.state==='settled'){
        if(attempt.paymentId!==paymentId||attempt.receiptId!==receiptId||receipt?.sandboxAttemptId!==attemptId||receipt?.paymentEnvironment!=='sandbox'||!context.plan)throw conflict('Settled payment reference mismatch.');
        return {status:'settled',duplicate:true,plan:projectPlan(context.plan,clock)};
      }
      const verified=verifyCanonicalSandboxCapture(attempt,evidence);
      if(guard?.attemptId!==attemptId||session?.attemptId!==attemptId||session.agreementId!==agreementId||receipt)throw conflict('Payment is already recorded or requires reconciliation.');
      const quote=buildCanonicalSandboxQuote(context,{expectedPlanRevision:verified.planRevision,amountPaise:verified.amountMinor,installmentId:verified.installmentId},gateway);
      if(digest(quote)!==digest(attempt.quote))throw conflict('The approved ledger changed before settlement.');
      const plan=context.plan,id=verified.projectId;
      const {installments,allocations}=allocate(plan,verified.amountMinor,verified.installmentId);
      const outstandingPaise=plan.outstandingPaise-verified.amountMinor;
      const next={...plan,installments,paidPaise:plan.paidPaise+verified.amountMinor,outstandingPaise,
        sandboxPaidPaise:(plan.sandboxPaidPaise??0)+verified.amountMinor,paymentEnvironment:'sandbox',gatewayPaidPaise:0,
        revision:plan.revision+1,hasPayments:true,status:outstandingPaise?'outstanding':'settled',
        reconciliationStatus:plan.approvedInvoiceReferences?.length?'mismatch':plan.reconciliationStatus,
        nextDueDate:installments.find(row=>row.paidPaise<row.amountPaise)?.dueDate??null,updatedAt:at};
      tx.create('payment_records/'+receiptId,{id:receiptId,projectId:id,planId:id,authorId:verified.authorId,orderKind:'publishing_package',currency:'INR',
        amountPaise:verified.amountMinor,method:'zoho_payments',reference:paymentId,installmentId:verified.installmentId,allocations,
        status:'sandbox_verified',isGatewayVerified:false,paymentEnvironment:'sandbox',sandboxAttemptId:attemptId,
        recordedAt:at,recordedBy:actor.uid});
      tx.set('project_payment_plans/'+id,next);
      tx.set(attemptPath,{...attempt,state:'settled',paymentId,receiptId,updatedAt:at});
      appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:receiptId,action:'payment.sandbox_settled',actor,occurredAt:at,
        metadata:{projectId:id,agreementId,amountPaise:verified.amountMinor,environment:'sandbox'}});
      return {status:'settled',duplicate:false,plan:projectPlan(next,clock)};
    });
  }
  return {initiate,settle,recover,readLatest:async(actor,id)=>{
    const attempt=await latest(actor,id);
    return attempt?projection(attempt):null;
  }};
}
