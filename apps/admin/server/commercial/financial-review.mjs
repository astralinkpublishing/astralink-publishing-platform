import {audit,change,conflict,digest,executedContract,get,invalid,scope,provider} from './core.mjs';
import {previewSignedInvoice} from './invoice-review-preview.mjs';
import {boundedText,documentId,readPage} from '../submissions/access.mjs';
import {verifyApprovedBooksInvoice} from './books-invoice-verification.mjs';
import {isInternalTestRecord} from '../publishing-requests/internal-test-plan.mjs';
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const money=v=>Number.isSafeInteger(v)&&v>0&&v<=1_000_000_000_000;
const real=(contract,plan)=>!isInternalTestRecord(contract)&&!isInternalTestRecord(plan)&&contract?.executed===true&&contract.currency==='INR'&&contract.zohoEnvironment!=='sandbox'&&plan?.paymentEnvironment!=='sandbox'&&(plan?.sandboxPaidPaise??0)===0&&plan?.currency==='INR'&&plan.id===contract.projectId&&plan.projectId===contract.projectId&&plan.authorId===contract.authorId&&plan.agreementId===contract.id&&plan.agreementRevision===contract.revision&&plan.agreedTotalPaise===contract.amountMinor;
function matches(record,contract,plan){
  return !isInternalTestRecord(record)&&real(contract,plan)&&record?.projectId===plan.projectId&&record.planId===plan.id&&record.authorId===plan.authorId&&record.agreementId===contract.id&&record.agreementRevision===contract.revision&&record.orderKind==='publishing_package'&&record.currency==='INR'&&record.paymentEnvironment!=='sandbox'&&money(record.amountPaise)&&validId(record.id)&&Number.isFinite(Date.parse(record.recordedAt));
}
const originalPayment=(r,c,p)=>matches(r,c,p)&&((r.status==='recorded'&&r.isGatewayVerified===false&&['cash','upi','bank_transfer'].includes(r.method))||(r.status==='verified'&&r.isGatewayVerified===true&&((r.method==='zoho_payments'&&(c.zohoEnvironment!=='live'||r.paymentEnvironment==='live'))||(r.method==='razorpay'&&r.paymentEnvironment==='live'&&Boolean(r.linkId)&&r.linkId===p.razorpayLinkId))));
const baseProjection=r=>({id:r.id,amountPaise:r.amountPaise,currency:'INR',method:r.method,recordedAt:r.recordedAt});
export async function projectPaymentRecord(read,contract,plan,id){
  if(!validId(id)||!real(contract,plan))throw conflict('Payment record unavailable.');
  const record=await get(read,'payment_records/'+id);
  if(record?.id!==id||!originalPayment(record,contract,plan))throw conflict('Payment record unavailable.');
  const guard=await get(read,'payment_reversal_keys/'+id);
  let correction=null;
  if(guard){
    if(guard.projectId!==plan.projectId||!validId(guard.reversalId))throw conflict('Payment record requires reconciliation.');
    const reversal=await get(read,'payment_records/'+guard.reversalId);
    if(!matches(reversal,contract,plan)||reversal.id!==guard.reversalId||reversal.originalId!==id||reversal.amountPaise!==record.amountPaise||
       !['refunded','reversed'].includes(reversal.status)||reversal.isGatewayVerified!==record.isGatewayVerified||reversal.method!==record.method)throw conflict('Payment record requires reconciliation.');
    correction={...baseProjection(reversal),status:reversal.status};
  }
  return {...baseProjection(record),status:correction?.status??record.status,originalStatus:record.status,
    correction,agreementId:contract.id,projectId:plan.projectId,kind:'payment_acknowledgment',isTaxDocument:false};
}
export function createFinancialReviewService({db,financialProviders,clock=()=>new Date()}){
  const now=()=>new Date(clock()).toISOString();
  async function context(read,actor,id){
    const project=await scope(read,actor,id,'finance:manage');
    const [contract,plan]=await Promise.all([executedContract(read,project,{financeOnly:true}),get(read,'project_payment_plans/'+id)]);
    if(!real(contract,plan))throw conflict('A matching non-sandbox signed ledger is required.');
    return {contract,plan};
  }
  async function saveInvoiceReview(actor,id,input,key){
    if(!input||Object.keys(input).some(k=>!['calculation','confirmed','reviewReference'].includes(k))||input.confirmed!==true)throw invalid('Confirm the accountant-reviewed calculation first.');
    const reviewReference=boundedText(input.reviewReference,160,true);
    const at=now();
    return db.runTransaction(async tx=>{
      const {contract,plan}=await context(tx.get,actor,id);
      return change(tx,actor,id+':invoice-review',key,input,at,async()=>{
        const calculated=previewSignedInvoice({contract,plan,input:input.calculation});
        const recordId=digest(['invoice-review',contract.id,contract.revision,id,calculated.planRevision,calculated.classification,calculated.mode,calculated.supply,calculated.rateBps,calculated.taxablePaise,reviewReference]);
        const path='commercial_invoice_reviews/'+recordId;
        const existing=await get(tx.get,path);
        if(existing){if(existing.agreementId!==contract.id||existing.projectId!==id||existing.authorId!==contract.authorId)throw conflict('Review requires reconciliation.');return {id:recordId,status:existing.status,canIssue:false};}
        tx.create(path,{...calculated,id:recordId,authorId:contract.authorId,status:'review_recorded_not_issued',reviewReference,reviewedByUid:actor.uid,reviewedAt:at});
        audit(tx,actor,recordId,'invoice.tax_review_recorded',at,{projectId:id,agreementId:contract.id,totalPaise:calculated.totalPaise});
        return {id:recordId,status:'review_recorded_not_issued',canIssue:false};
      });
    });
  }
  async function saveCreditReview(actor,id,input,key){
    if(!input||Object.keys(input).some(k=>!['refundId','invoiceReviewId','expectedRevision','reason','reviewReference','confirmed'].includes(k))||input.confirmed!==true)throw invalid('Confirm the refund review details.');
    const refundId=documentId(input.refundId),invoiceReviewId=documentId(input.invoiceReviewId);
    const reason=boundedText(input.reason,400,true),reviewReference=boundedText(input.reviewReference,160,true),at=now();
    return db.runTransaction(async tx=>{
      const {contract,plan}=await context(tx.get,actor,id);
      return change(tx,actor,id+':credit-review',key,input,at,async()=>{
        if(input.expectedRevision!==plan.revision)throw conflict('Refresh the payment ledger.');
        const [refund,review]=await Promise.all([get(tx.get,'payment_records/'+refundId),get(tx.get,'commercial_invoice_reviews/'+invoiceReviewId)]);
        if(!matches(refund,contract,plan)||refund.id!==refundId||refund.status!=='refunded'||refund.isGatewayVerified!==true||
           refund.method!=='zoho_payments'||!validId(refund.originalId)||review?.id!==invoiceReviewId||review.projectId!==id||review.authorId!==contract.authorId||
           review.agreementId!==contract.id||review.agreementRevision!==contract.revision||review.status!=='review_recorded_not_issued')throw conflict('A verified refund and matching invoice review are required.');
        const source=await projectPaymentRecord(tx.get,contract,plan,refund.originalId);
        if(source.correction?.id!==refundId||source.status!=='refunded')throw conflict('Refund requires reconciliation.');
        const recordId=digest(['credit-review',id,refundId]),path='commercial_credit_reviews/'+recordId;
        const existing=await get(tx.get,path);
        if(existing){
          if(existing.invoiceReviewId!==invoiceReviewId||existing.reason!==reason||existing.reviewReference!==reviewReference)throw conflict('A credit-note review already exists for this refund.');
          return {id:recordId,status:existing.status,canIssue:false};
        }
        tx.create(path,{id:recordId,projectId:id,authorId:contract.authorId,agreementId:contract.id,agreementRevision:contract.revision,refundId,invoiceReviewId,
          refundAmountPaise:refund.amountPaise,currency:'INR',status:'requires_accountant_decision',reason,reviewReference,reviewedByUid:actor.uid,reviewedAt:at,canIssue:false});
        audit(tx,actor,recordId,'credit_note.review_requested',at,{projectId:id,refundId,invoiceReviewId});
        return {id:recordId,status:'requires_accountant_decision',canIssue:false};
      });
    });
  }
  async function listReviews(actor,id,kind,page){
    const {contract}=await db.runTransaction(tx=>context(tx.get,actor,id));
    const collection=kind==='invoice'?'commercial_invoice_reviews':kind==='credit'?'commercial_credit_reviews':null;
    if(!collection)throw invalid('Choose a review type.');
    const result=await readPage(db,collection,{projectId:id},page);
    return db.runTransaction(async tx=>{
      const fresh=await context(tx.get,actor,id);
      if(fresh.contract.id!==contract.id||fresh.contract.revision!==contract.revision)throw conflict('Refresh the agreement reviews.');
      const items=[];
      for(const entry of result.items){
        const row=await get(tx.get,collection+'/'+documentId(entry.id));
        if(row?.id!==entry.id||row.projectId!==id||row.authorId!==fresh.contract.authorId||row.agreementId!==fresh.contract.id||row.agreementRevision!==fresh.contract.revision||row.canIssue!==false)continue;
        const common={id:row.id,kind,status:row.status,reviewedAt:row.reviewedAt,reviewReference:row.reviewReference,canIssue:false};
        if(kind==='invoice'&&row.status==='review_recorded_not_issued')items.push({...common,totalPaise:row.totalPaise,taxablePaise:row.taxablePaise,cgstPaise:row.cgstPaise,sgstPaise:row.sgstPaise,igstPaise:row.igstPaise,classification:row.classification,rateBps:row.rateBps,mode:row.mode,supply:row.supply,planRevision:row.planRevision,current:row.planRevision===fresh.plan.revision});
        if(kind==='credit'&&row.status==='requires_accountant_decision')items.push({...common,refundId:row.refundId,invoiceReviewId:row.invoiceReviewId,refundAmountPaise:row.refundAmountPaise,reason:row.reason});
      }
      return {items,nextCursor:result.nextCursor};
    });
  }
  // A separate authorized configuration workflow must create the mapping.
  // Staff cannot supply an organization, invoice or customer from this endpoint.
  async function booksReviewContext(read,actor,id,reviewId,revision){
    const {contract,plan}=await context(read,actor,id);
    const [row,binding]=await Promise.all([get(read,'commercial_invoice_reviews/'+reviewId),get(read,'commercial_books_invoice_bindings/'+id)]);
    if(plan.revision!==revision||plan.reconciliationStatus!=='balanced'||row?.id!==reviewId||row.projectId!==id||row.authorId!==contract.authorId||
       row.agreementId!==contract.id||row.agreementRevision!==contract.revision||row.status!=='review_recorded_not_issued'||row.canIssue!==false||
       row.planRevision!==plan.revision)throw conflict('A current signed tax review is required.');
    if(binding?.status!=='approved'||binding.environment!=='live'||binding.projectId!==id||binding.authorId!==contract.authorId||
       binding.agreementId!==contract.id||binding.agreementRevision!==contract.revision||binding.reviewId!==reviewId||
       !validId(binding.organizationId)||binding.organizationId!==contract.zohoBooksOrganizationId||
       !validId(binding.customerId)||!validId(binding.invoiceId)||!validId(binding.reference)||!validId(binding.approvedByUid)||
       !Number.isFinite(Date.parse(binding.approvedAt)))throw conflict('Approved Zoho Books mapping is not configured.');
    return {contract,plan,row,binding};
  }
  async function checkBooksReview(actor,id,input){
    if(!input||Object.keys(input).some(k=>!['reviewId','expectedRevision'].includes(k))||!Number.isSafeInteger(input.expectedRevision))throw invalid('Choose a current tax review.');
    const reviewId=documentId(input.reviewId);
    const initial=await db.runTransaction(tx=>booksReviewContext(tx.get,actor,id,reviewId,input.expectedRevision));
    const {binding}=initial;
    const evidence=await provider(financialProviders,'zohoBooks','getInvoiceEvidence')({organizationId:binding.organizationId,invoiceId:binding.invoiceId,customerId:binding.customerId,projectId:id,authorId:binding.authorId});
    if(evidence?.provider!=='zoho_books'||evidence.environment!=='live'||evidence.organizationId!==binding.organizationId||
       evidence.projectId!==id||evidence.authorId!==binding.authorId)throw conflict('Zoho Books evidence does not match the approved mapping.');
    return db.runTransaction(async tx=>{
      const fresh=await booksReviewContext(tx.get,actor,id,reviewId,input.expectedRevision);
      if(digest(fresh.binding)!==digest(binding)||digest(fresh.row)!==digest(initial.row)||digest(fresh.plan)!==digest(initial.plan))throw conflict('The reviewed invoice or ledger changed.');
      const approvedTax={...fresh.row,status:'approved',organizationId:binding.organizationId,customerId:binding.customerId,invoiceId:binding.invoiceId,reference:binding.reference};
      const verified=verifyApprovedBooksInvoice({contract:fresh.contract,plan:fresh.plan,approvedTax,invoice:evidence.invoice,organizationId:evidence.organizationId});
      return {...verified,reviewId,checkedAt:now(),canIssue:false,readOnly:true};
    });
  }
  return {saveInvoiceReview,saveCreditReview,listReviews,checkBooksReview};
}
