import {appendAuditEventInTransaction} from '../foundation/transactions.mjs';
import {randomUUID} from 'node:crypto';
import {sha256Hex} from '../foundation/canonicalVerification.mjs';
import {BackendHttpError} from '../foundation/auth.mjs';
import {get, conflict, invalid} from './core.mjs';
import {initializeWorkflow} from '../ppms/workflow.mjs';

// One new synthetic holder per explicit staging UID. Never promote the pinned
// dashboard invoice or post simulated money to a commercial payment schedule.
export function createAuthorTestCheckout(db, gateway, context) {
  const uid=gateway?.testUid;
  if (!uid) return null;
  const path='razorpay_test_bindings/'+sha256Hex(uid);
  const eligible=data=>data.request.source==='online_request' && data.request.authorUid===uid &&
    data.archive.authorUid===uid && data.terms.agreedAmountPaise>0 && !data.project;
  const matches=(binding,data)=>binding.uid===uid && binding.authorId===data.request.authorId &&
    binding.agreementId===data.request.id && binding.revision===data.revision &&
    binding.amount===data.terms.agreedAmountPaise;
  const holder=actor=>actor.uid===uid && ['author','customer'].includes(actor.role);
  let cached;
  function client(binding) {
    if (cached?.id!==binding.invoiceId) cached={id:binding.invoiceId,api:gateway.forBinding(binding)};
    return cached.api;
  }
  async function paidEvent(read,b) {
    const proof=await get(read,'razorpay_test_paid/'+b.invoiceId);
    if (proof?.reference!==b.reference || !/^razorpay_test_events\/[a-f0-9]{64}$/.test(proof.eventPath)) return null;
    const event=await get(read,proof.eventPath);
    return event?.invoiceId===b.invoiceId && event.paidPaise===b.amount ? proof : null;
  }
  async function describe(read,actor,data) {
    if (!eligible(data)) return {};
    const b=await get(read,path);
    if (b && !matches(b,data)) return {};
    const action=kind=>holder(actor)?{razorpayTestAction:kind}:{};
    if (!b) return action('create');
    if (!b.invoiceId) return action('review');
    const balance=await client(b).summary(read,b.agreementId,b.revision,b.amount,holder(actor));
    return {
      ...(balance?{razorpayTestBalance:balance}:{}),
      ...action(b.projectId?'active':balance?.status==='paid' && await paidEvent(read,b)?'activate':'refresh')
    };
  }

  async function checkout(actor,id,input) {
    if (!holder(actor)) throw new BackendHttpError(403,'FORBIDDEN','Test checkout unavailable.');
    if (!input || Object.keys(input).length!==2 || !['create','refresh','activate'].includes(input.action) ||
        typeof input.agreementRevision!=='string') throw invalid('Invalid test checkout request.');
    const check=async read=>{
      const data=await context(read,actor,id);
      if (!eligible(data) || data.revision!==input.agreementRevision) throw conflict('Refresh your signed agreement.');
      const b=await get(read,path);
      if (b && !matches(b,data)) throw conflict('Test invoice binding changed.');
      return {data,b};
    };
    const claim=await db.runTransaction(async tx=>{
      const {data,b}=await check(tx.get);
      if (b) {
        if (!b.invoiceId) throw conflict('Invoice creation is pending review. Do not issue another invoice.');
        return {binding:b,issue:false};
      }
      const account=await get(tx.get,'author_accounts/'+uid);
      if (input.action!=='create'||account?.status!=='linked'||account.authorizedProjectIds?.length)
        throw conflict('Use a new linked staging author.');
      const binding={uid,agreementId:id,revision:data.revision,authorId:data.request.authorId,
        amount:data.terms.agreedAmountPaise,reference:sha256Hex(randomUUID()),state:'creating'};
      tx.create(path,binding);
      return {binding,issue:true};
    });
    let b=claim.binding;
    if (claim.issue) {
      // Keep the durable claim on timeouts. A repeated POST must not bill twice.
      const invoiceId=await gateway.issueTestInvoice(b.amount,b.reference);
      b=await db.runTransaction(async tx=>{
        const {b:prior}=await check(tx.get);
        if (prior?.reference!==b.reference || prior.invoiceId) throw conflict('Test invoice already claimed.');
        const bound={...prior,invoiceId,state:'issued'};
        tx.set(path,bound);
        return bound;
      });
    }
    if (b.projectId) return {state:'active'};
    const fresh=await client(b).sync();
    if (input.action!=='activate') return {state:'refreshed'};
    if (fresh?.status!=='paid') throw conflict('Full test payment is required.');
    return db.runTransaction(async tx=>{
      const {data,b:current}=await check(tx.get);
      if (current?.invoiceId!==b.invoiceId || current.reference!==b.reference) throw conflict('Test invoice changed.');
      if (current.projectId) return {state:'active'};
      const event=await paidEvent(tx.get,b);
      if (!event) throw conflict('Waiting for the signed full payment event.');
      const authorId=b.authorId;
      const projectId='TEST-RZP-'+b.reference.slice(0,24);
      const [balance,account,link,mapping,profile,previous,approved]=await Promise.all([
        client(b).summary(tx.get,id,b.revision,b.amount),
        get(tx.get,'author_accounts/'+uid),get(tx.get,'author_uid_links/'+uid),
        get(tx.get,'author_identity_mappings/'+authorId),get(tx.get,'crm_authors/'+authorId),
        get(tx.get,'projects/'+projectId),get(tx.get,'approved_authors/'+authorId)
      ]);
      if (balance?.status!=='paid' ||
          previous || account.status!=='linked' || account.authorizedProjectIds?.length ||
          link?.authorId!==authorId || link.status==='revoked' || mapping?.firebaseUid!==uid ||
          !mapping.firebaseUidVerified || !profile || profile.linkedProjectIds?.length ||
          approved?.authorizedProjectIds?.length || (approved?.firebaseUid && approved.firebaseUid!==uid))
        throw conflict('Staging payment or author identity requires review.');
      const at=new Date().toISOString();
      const flags={isInternalTestRecord:true,excludeFromCommercialReporting:true,testEnvironmentOnly:true};
      const plan=data.request.selectedPlanSnapshot;
      tx.create('projects/'+projectId,{...flags,id:projectId,authorId,bookId:'TESTBOOK-'+b.reference.slice(0,24),
        title:data.request.bookTitle,state:'active',stage:'editorial_review',progress:0,workflowRevision:1,
        plan:{planId:plan.planId,name:plan.planName,capturedAt:at,source:'razorpay_test'},
        milestones:initializeWorkflow(),editions:[],tasks:[],proofs:[],versions:[],events:[],
        createdAt:at,updatedAt:at,updatedByUid:uid,workflowUpdatedAt:at,staffUids:[],departmentAssignments:{}});
      tx.set('author_accounts/'+uid,{...account,...flags,roles:[...new Set([...account.roles,'author'])],
        status:'active',activationState:'author_workspace_active',authorWorkspaceEligible:true,
        paymentPrerequisiteMode:'razorpay_test',paymentStatus:'sandbox_verified',authorizedProjectIds:[projectId],
        activatedAt:at,updatedAt:at,revision:(account.revision??0)+1});
      tx.set('author_identity_mappings/'+authorId,{...mapping,...flags,authorWorkspaceEligible:true,entitlementStatus:'active',updatedAt:at});
      tx.set('crm_authors/'+authorId,{...profile,...flags,linkedProjectIds:[projectId],updatedAt:at});
      tx.set('approved_authors/'+authorId,{...approved,...flags,id:authorId,authorId,firebaseUid:uid,
        email:account.verifiedEmail,name:profile.name||data.request.authorName,status:'active',
        authorWorkspaceEligible:true,authorizedProjectIds:[projectId],updatedAt:at});
      tx.set('publishing_requests/'+id,{...data.request,...flags,projectId,stage:'author_activation',
        revision:data.request.revision+1,updatedAt:at,updatedByUid:uid});
      appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:projectId,
        action:'agreement.razorpay_test_activated',actor,occurredAt:at,metadata:{agreementId:id,amountPaise:b.amount,...flags}});
      tx.set(path,{...current,projectId,state:'active',activatedAt:at,eventPath:event.eventPath});
      return {state:'active'};
    });
  }
  return {checkout,describe};
}
