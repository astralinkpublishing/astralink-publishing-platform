import {assertExpectedRevision} from '../foundation/transactions.mjs';
import {assertMatchesSignedSchedule} from './signed-schedule.mjs';
import {previewSignedInvoice} from './invoice-review-preview.mjs';
import {boundedText, documentId, readPage} from '../submissions/access.mjs';
import {audit, change, conflict, dateOnly, digest, executedContract, get, integer, invalid, provider, scope, todayIST} from './core.mjs';

import {isInternalTestRecord} from '../publishing-requests/internal-test-plan.mjs';

// Write the alert in the same idempotent transaction as its ledger entry.
// Never copy payment references, amounts or staff notes into the notification feed.
export function notifyPayment(tx, project, plan, eventId, at, correction=false) {
  const id='finance_'+digest([project.id,eventId]);
  tx.create('publishing_notifications/'+id,{
    id, dedupeKey:id, recipientRole:'author', recipientAuthorId:project.authorId, authorId:project.authorId, projectId:project.id,
    eventType:correction?'payment_corrected':'payment_recorded', targetStage:'payments',
    bookTitle:project.title || 'Publishing project',
    title:correction?'Payment updated':plan.outstandingPaise===0?'Publishing balance paid':'Payment recorded',
    message:'Open Payments to review the updated balance and payment history.',
    read:false, readAt:null, createdAt:at, updatedAt:at,
  });
}

const pathFor = id => 'project_payment_plans/'+id;
const finance = 'finance:manage';
const modes = new Set(['full','advance','installments','milestone']);
const financeFields = ['id','projectId','authorId','agreementId','agreementRevision','currency','mode','installments',
  'agreedTotalPaise','paidPaise','outstandingPaise','revision','nextDueDate','approvedInvoiceReferences','status','reconciliationStatus','paymentEnvironment','isInternalTestRecord','excludeFromCommercialReporting'];

export function projectPlan(plan,clock = () => new Date()) {
  if (!plan) return null;
  const today=todayIST(new Date(clock()));
  return {...Object.fromEntries(financeFields.map(key=>[key,plan[key] ?? null])),
    installments:plan.installments.map(({id,label,milestone,dueDate,amountPaise,paidPaise})=>({
      id,label,milestone,dueDate,amountPaise,paidPaise,
      status:paidPaise===amountPaise?'paid':dueDate<today?'overdue':paidPaise?'partial':'upcoming',
    })),
  };
}

function installmentPlan(input, total) {
  if (!modes.has(input.mode) || !Array.isArray(input.installments) || input.installments.length<1 ||
      input.installments.length>24 || (input.mode==='full' && input.installments.length!==1)) throw invalid('Enter a valid payment schedule.');
  const rows=input.installments.map((row,index)=>({
    id:'I-'+(index+1),label:boundedText(row?.label,120,true),milestone:boundedText(row?.milestone,120),
    dueDate:dateOnly(row?.dueDate),amountPaise:integer(row?.amountPaise,'Installment amount',1),paidPaise:0,
  }));
  if (rows.reduce((sum,row)=>sum+row.amountPaise,0)!==total) throw invalid('Installments must match the executed amount.');
  return rows.sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
}

export function allocate(plan, amount, installmentId) {
  let remaining=amount;
  const allocations=[];
  const installments=plan.installments.map(row=>{
    if (installmentId && row.id!==installmentId) return row;
    const paid=Math.min(remaining,row.amountPaise-row.paidPaise);
    if (!paid) return row;
    remaining-=paid;
    allocations.push({installmentId:row.id,amountPaise:paid});
    return {...row,paidPaise:row.paidPaise+paid};
  });
  if (remaining) throw conflict('Payment exceeds the outstanding amount for the selected installments.');
  return {installments,allocations};
}

export function createFinanceService({db,financialProviders,clock=()=>new Date()}) {
  const now=()=>new Date(clock()).toISOString();
  const planFor=async(read,project)=>{
    const plan=await get(read,pathFor(project.id));
    if (plan && plan.authorId!==project.authorId) throw conflict('Payment plan ownership mismatch.');
    return plan;
  };

  async function read(actor,id) {
    const project=await scope(db.getDoc,actor,id,finance,true);
    const result=projectPlan(await planFor(db.getDoc,project),clock);
    if (result && actor.role==='author') {
      if(result.reconciliationStatus!=='balanced'||result.paymentEnvironment==='sandbox'||result.paymentEnvironment==='internal_test')result.approvedInvoiceReferences=[];
      delete result.reconciliationStatus;
    }
    return result;
  }

  async function schedule(actor,id,input,key) {
    const at=now();
    return db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,finance);
      return change(tx,actor,id+':schedule',key,input,at,async()=>{
        const [contract,current]=await Promise.all([executedContract(tx.get,project,{financeOnly:true}),planFor(tx.get,project)]);
        if (current) {
          const guard=await get(tx.get,'canonical_payment_attempt_guards/'+digest(contract.id));
          if (current.paymentEnvironment==='sandbox'||current.paymentEnvironment==='internal_test'||guard) throw conflict('A canonical checkout or internal test settlement cannot edit a commercial schedule.');
          assertExpectedRevision(current.revision,input.expectedRevision,'Payment plan');
          if (current.paidPaise || current.hasPayments) throw conflict('A recorded schedule requires a separately authorized amendment.');
          if (current.agreementId!==contract.id || current.agreementRevision!==contract.revision) throw conflict('The executed agreement changed. Reconcile the existing plan first.');
        } else if (input.expectedRevision != null) throw conflict('No schedule exists.');
        const total=integer(contract.amountMinor,'Executed amount',1);
        if (contract.currency!=='INR') throw invalid('Only INR contracts are supported.');
        if(contract.paymentSchedule)assertMatchesSignedSchedule(contract,input);
        const installments=installmentPlan(input,total);
        const revision=(current?.revision??0)+1;
        const plan={id,projectId:id,authorId:project.authorId,agreementId:contract.id,agreementRevision:contract.revision,
          currency:'INR',revision,mode:input.mode,installments,agreedTotalPaise:total,paidPaise:0,outstandingPaise:total,
          nextDueDate:installments[0].dueDate,reconciliationStatus:'balanced',status:'outstanding',
          approvedInvoiceReferences:current?.approvedInvoiceReferences??[],updatedAt:at};
        tx.set(pathFor(id),plan);
        tx.create('project_payment_plans/'+id+'/revisions/'+revision,plan);
        audit(tx,actor,id,'payment_plan.approved',at,{revision,total});
        return projectPlan(plan,clock);
      });
    });
  }

  async function record(actor,id,input,key,online) {
    const at=now();
    const project=await scope(db.getDoc,actor,id,finance);
    if(online&&project.financeOnly===true&&(await executedContract(db.getDoc,project,{financeOnly:true})).zohoEnvironment==='sandbox')
      throw conflict('Sandbox payments use the separate test checkout.');
    const reference=boundedText(input.reference,160,true);
    const installmentId=input.installmentId ? documentId(input.installmentId) : null;
    const method=online?'zoho_payments':input.method;
    if (!online && !['cash','upi','bank_transfer'].includes(method)) throw invalid('Select an authorized offline payment method.');
    const verified=online ? await provider(financialProviders,'zohoPayments','getPayment')({projectId:id,authorId:project.authorId,reference}) : null;
    if (online && (!verified || verified.provider!=='zoho_payments' || verified.id!==reference ||
        verified.projectId!==id || verified.authorId!==project.authorId || verified.currency!=='INR' ||
        verified.environment==='sandbox'||verified.paymentEnvironment==='sandbox'||
        verified.status!=='captured' || verified.disputed!==false || verified.refundedMinor!==0)) throw conflict('Zoho payment could not be verified.');
    const amount=integer(online?verified.capturedMinor:input.amountPaise,'Payment amount',1);
    const receiptId=digest([online?'zoho_payments':'offline',reference.toLowerCase()]);
    const payload={reference,amount,method,installmentId,revision:input.expectedRevision};
    return db.runTransaction(async tx=>{
      const target=await scope(tx.get,actor,id,finance);
      return change(tx,actor,id+':payment',key,payload,at,async()=>{
        const [plan,prior,contract]=await Promise.all([planFor(tx.get,target),get(tx.get,'payment_records/'+receiptId),executedContract(tx.get,target,{financeOnly:true})]);
        if (!plan || [plan,target,contract].some(isInternalTestRecord) || plan.paymentEnvironment==='sandbox' || contract.zohoEnvironment==='sandbox' || contract.payment==='zero_due_test' || prior || plan.agreementRevision!==contract.revision || plan.agreementId!==contract.id) throw conflict('Payment exists or the approved schedule is unavailable.');
        if(!online&&(contract.financeOnly||contract.source==='signed_agreement_staff_review')&&contract.paymentSource!=='authorized_offline')throw conflict('Online agreements require verified gateway payments; provider configuration is not available.');
        if (online && (!contract.zohoAccountId || verified.accountId!==contract.zohoAccountId)) throw conflict('Zoho account mismatch.');
        if(contract.zohoEnvironment==='live'&&(!online||verified.environment!=='live'))
          throw conflict('Verified live payment evidence is required.');
        assertExpectedRevision(plan.revision,input.expectedRevision,'Payment plan');
        const {installments,allocations}=allocate(plan,amount,installmentId);
        const outstandingPaise=plan.outstandingPaise-amount;
        const next={...plan,installments,paidPaise:plan.paidPaise+amount,outstandingPaise,
          gatewayPaidPaise:(plan.gatewayPaidPaise??0)+(online?amount:0),
          ...(contract.zohoEnvironment==='live'?{paymentEnvironment:'live'}:{}),
          revision:plan.revision+1,hasPayments:true,
          reconciliationStatus:plan.approvedInvoiceReferences?.length?'mismatch':plan.reconciliationStatus,status:outstandingPaise?'outstanding':'settled',
          nextDueDate:installments.find(row=>row.paidPaise<row.amountPaise)?.dueDate??null,updatedAt:at};
        tx.create('payment_records/'+receiptId,{id:receiptId,projectId:id,planId:id,authorId:target.authorId,
          orderKind:'publishing_package',currency:'INR',amountPaise:amount,method,reference,installmentId,allocations,
          status:online?'verified':'recorded',isGatewayVerified:online,recordedAt:at,recordedBy:actor.uid,
          agreementId:contract.id,agreementRevision:contract.revision,
          ...(contract.zohoEnvironment==='live'?{paymentEnvironment:'live'}:{})});
        tx.set(pathFor(id),next);
        notifyPayment(tx,target,next,receiptId,at);
        audit(tx,actor,receiptId,online?'payment.verified':'payment.recorded',at,{projectId:id,amount,method});
        return projectPlan(next,clock);
      });
    });
  }

  async function reconcile(actor,id,input,key) {
    const project=await scope(db.getDoc,actor,id,finance);
    const previous=await planFor(db.getDoc,project);
    if (!previous) throw conflict('Approve a schedule first.');
    const contract=await executedContract(db.getDoc,project,{financeOnly:true});
    if(previous.paymentEnvironment==='sandbox'||previous.paymentEnvironment==='internal_test'||contract.zohoEnvironment==='sandbox'||contract.payment==='zero_due_test')throw conflict('Sandbox and internal test records cannot be reconciled with accounting invoices.');
    const invoiceId=boundedText(input.invoiceId,120,true);
    const evidence=await provider(financialProviders,'zohoBooks','getProjectBalance')({projectId:id,invoiceId,authorId:project.authorId});
    if (!evidence || evidence.provider!=='zoho_books'|| evidence.environment==='sandbox'||evidence.projectId!==id || evidence.authorId!==project.authorId ||
        evidence.invoiceId!==invoiceId || evidence.currency!=='INR' || !contract.zohoBooksOrganizationId ||
        evidence.organizationId!==contract.zohoBooksOrganizationId || evidence.status!=='approved') {
      throw conflict('Zoho Books evidence does not match this project.');
    }
    const refs=list=>Array.isArray(list)&&list.length<=30 ? list.map(ref=>boundedText(ref,120,true)) : [];
    const normalized={invoiceId,amountPaise:integer(evidence.amountPaise,'Invoice amount'),
      outstandingPaise:integer(evidence.outstandingPaise,'Books outstanding amount'),
      refundReferences:refs(evidence.refundReferences),creditNoteReferences:refs(evidence.creditNoteReferences)};
    if (normalized.outstandingPaise>normalized.amountPaise) throw conflict('Zoho Books outstanding amount exceeds its invoice total.');
    const at=now();
    return db.runTransaction(async tx=>{
      const target=await scope(tx.get,actor,id,finance);
      return change(tx,actor,id+':books-reconcile',key,{invoiceId,revision:input.expectedRevision},at,async()=>{
        const [plan,currentContract]=await Promise.all([planFor(tx.get,target),executedContract(tx.get,target,{financeOnly:true})]);
        if (!plan || plan.paymentEnvironment==='sandbox' || currentContract.zohoEnvironment==='sandbox' ||
            plan.agreementId!==currentContract.id||plan.agreementRevision!==currentContract.revision||
            contract.id!==currentContract.id||contract.revision!==currentContract.revision||
            currentContract.zohoBooksOrganizationId!==evidence.organizationId||target.authorId!==evidence.authorId) throw conflict('The commercial agreement changed.');
        assertExpectedRevision(plan.revision,input.expectedRevision,'Payment plan');
        const matched=normalized.amountPaise===plan.agreedTotalPaise && normalized.outstandingPaise===plan.outstandingPaise;
        const previousReferences=(plan.approvedInvoiceReferences??[]).filter(reference=>reference!==invoiceId);
        const next={...plan,revision:plan.revision+1,reconciliationStatus:matched?'balanced':'mismatch',updatedAt:at,
          approvedInvoiceReferences:matched?[...previousReferences,invoiceId].slice(-30):previousReferences};
        tx.set(pathFor(id),next);
        tx.create(pathFor(id)+'/reconciliations/'+next.revision,{...normalized,status:next.reconciliationStatus,at});
        audit(tx,actor,id,'payment_plan.books_reconciled',at,{revision:next.revision,status:next.reconciliationStatus});
        return {...projectPlan(next,clock),reconciliationStatus:next.reconciliationStatus};
      });
    });
  }

  async function reversePayment(actor,id,input,key,online=false) {
    const originalId=documentId(input.receiptId);
    const owner=await scope(db.getDoc,actor,id,finance);
    if(online&&owner.financeOnly===true&&(await executedContract(db.getDoc,owner,{financeOnly:true})).zohoEnvironment==='sandbox')
      throw conflict('Sandbox refunds require separate test reconciliation.');
    const reason=boundedText(input.reason,600,!online);
    const reference=online?boundedText(input.reference,160,true):null;
    const refund=online ? await provider(financialProviders,'zohoPayments','getRefund')({projectId:id,authorId:owner.authorId,reference}) : null;
    const at=now();
    const reversalId=online?digest(['zoho_refund',reference.toLowerCase()]):digest(['reversal',originalId]);
    return db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,finance);
      return change(tx,actor,id+':reverse',key,{originalId,reason,reference,revision:input.expectedRevision},at,async()=>{
        const guard='payment_reversal_keys/'+originalId;
        const [plan,original,existing,previous,contract]=await Promise.all([planFor(tx.get,project),
          get(tx.get,'payment_records/'+originalId),get(tx.get,'payment_records/'+reversalId),get(tx.get,guard),
          executedContract(tx.get,project,{financeOnly:true})]);
        if (!plan || [plan,project,original,contract].some(isInternalTestRecord) || plan.paymentEnvironment==='sandbox' || contract.zohoEnvironment==='sandbox' || existing || previous || original?.planId!==id || original.authorId!==project.authorId ||
            original.status!==(online?'verified':'recorded') || original.isGatewayVerified!==online ||
            plan.agreementId!==contract.id || plan.agreementRevision!==contract.revision) throw conflict('Payment reversal unavailable.');
        if(original.paymentEnvironment==='sandbox'||(original.agreementId!=null&&original.agreementId!==contract.id)||(original.agreementRevision!=null&&original.agreementRevision!==contract.revision)||!Number.isSafeInteger(original.amountPaise)||original.amountPaise<=0||original.amountPaise>plan.paidPaise||!Array.isArray(original.allocations)||new Set(original.allocations.map(row=>row.installmentId)).size!==original.allocations.length||original.allocations.some(row=>!Number.isSafeInteger(row.amountPaise)||row.amountPaise<=0||!plan.installments.some(item=>item.id===row.installmentId&&item.paidPaise>=row.amountPaise))||original.allocations.reduce((sum,row)=>sum+row.amountPaise,0)!==original.amountPaise||(online&&(plan.gatewayPaidPaise??0)<original.amountPaise))throw conflict('Original payment allocation requires reconciliation.');
        if(contract.zohoEnvironment==='live'&&(!online||refund?.environment!=='live'||original.paymentEnvironment!=='live'))throw conflict('Verified live refund evidence is required.');
        if (online && (refund?.provider!=='zoho_payments' || refund.environment==='sandbox'||refund.paymentEnvironment==='sandbox'||refund.id!==reference || refund.projectId!==id ||
            refund.authorId!==project.authorId || refund.paymentId!==original.reference || refund.currency!=='INR' ||
            refund.status!=='succeeded' || refund.amountMinor!==original.amountPaise || !contract.zohoAccountId ||
            refund.accountId!==contract.zohoAccountId || refund.orderId)) throw conflict('Verified full refund required.');
        assertExpectedRevision(plan.revision,input.expectedRevision,'Payment plan');
        const amounts=new Map(original.allocations.map(row=>[row.installmentId,row.amountPaise]));
        const installments=plan.installments.map(row=>({...row,paidPaise:integer(row.paidPaise-(amounts.get(row.id)??0),'Remaining paid amount')}));
        const next={...plan,installments,paidPaise:plan.paidPaise-original.amountPaise,
          outstandingPaise:plan.outstandingPaise+original.amountPaise,revision:plan.revision+1,
          gatewayPaidPaise:(plan.gatewayPaidPaise??0)-(online?original.amountPaise:0),
          status:'outstanding',reconciliationStatus:plan.approvedInvoiceReferences?.length?'mismatch':'balanced',
          nextDueDate:installments.find(row=>row.paidPaise<row.amountPaise).dueDate,updatedAt:at};
        tx.create('payment_records/'+reversalId,{id:reversalId,originalId,projectId:id,planId:id,authorId:project.authorId,
          orderKind:'publishing_package',currency:'INR',amountPaise:original.amountPaise,status:online?'refunded':'reversed',reference,
          reason,method:original.method,isGatewayVerified:online,recordedAt:at,recordedBy:actor.uid,
          agreementId:contract.id,agreementRevision:contract.revision,...(contract.zohoEnvironment==='live'?{paymentEnvironment:'live'}:{})});
        tx.set(pathFor(id),next);
        tx.create(guard,{reversalId,projectId:id});
        notifyPayment(tx,project,next,reversalId,at,true);
        audit(tx,actor,reversalId,online?'payment.refund_reconciled':'payment.reversed',at,{projectId:id,originalId});
        return projectPlan(next,clock);
      });
    });
  }

  async function history(actor,id,page) {
    const project=await scope(db.getDoc,actor,id,finance);
    const result=await readPage(db,'payment_records',{projectId:id,authorId:project.authorId,orderKind:'publishing_package'},page);
    return {...result,items:result.items.map(({id,method,status,amountPaise,recordedAt})=>({id,method,status,amountPaise,recordedAt}))};
  }

  async function invoicePreview(actor,id,input){
    return db.runTransaction(async tx=>{
      const project=await scope(tx.get,actor,id,finance);
      const [contract,plan]=await Promise.all([executedContract(tx.get,project,{financeOnly:true}),planFor(tx.get,project)]);
      if(plan?.paymentEnvironment==='internal_test'||contract?.payment==='zero_due_test'||project?.isInternalTestRecord===true){
        throw conflict('Internal test agreements do not generate commercial GST invoices.');
      }
      return previewSignedInvoice({contract,plan,input});
    });
  }
  return {read,schedule,record,reconcile,reversePayment,history,invoicePreview};
}
