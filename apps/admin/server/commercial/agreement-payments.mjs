import {hasFullRedemption} from '../publishing-requests/promotions.mjs';
import {eligibleForLink,livePaymentLinks} from './razorpay-links.mjs';
import {assertAuthenticatedHolder,assertAuthorized,BackendHttpError,hasCapability} from '../foundation/auth.mjs';
import {canonicalizeJson,sha256Hex} from '../foundation/canonicalVerification.mjs';
import {appendAuditEventInTransaction} from '../foundation/transactions.mjs';
import {initializeWorkflow} from '../ppms/workflow.mjs';
import {
  isActorEligibleForInternalTestPlan,
  isInternalTestRecord,
  isPublicZeroTestPlanRequest,
  isVerifiedInternalTestRequest,
  readInternalTestPlanConfig,
} from '../publishing-requests/internal-test-plan.mjs';
import {readArchivedAgreement,financeContract} from './agreement-binding.mjs';
import {audit,change,digest,get,conflict,executedContract} from './core.mjs';
import {allocate,notifyPayment,projectPlan} from './finance.mjs';
import {deriveSignedSchedule} from './signed-schedule.mjs';
import {createAuthorTestCheckout} from './razorpay-author-test.mjs';
import {createCanonicalSandboxCheckout} from './canonical-sandbox-checkout.mjs';
import {readPage,documentId} from '../submissions/access.mjs';
import {projectPaymentRecord} from './financial-review.mjs';

const forbidden=()=>new BackendHttpError(403,'FORBIDDEN','This agreement payment information is not available to your account.');
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);

export function createAgreementPaymentService(deps){
 const {db,finance,clock=()=>new Date(),canonicalSandboxGateway=null,internalTestPlan={},razorpaySandbox=null}=deps;
 const links=livePaymentLinks(process.env,deps);
 async function context(read,actor,id,staffOnly=false){
   const holder=['author','customer'].includes(actor.role);
   if(holder){
     if(staffOnly)throw forbidden();
     assertAuthenticatedHolder(actor);
     const [request,account]=await Promise.all([get(read,'publishing_requests/'+id),get(read,'author_accounts/'+actor.uid)]);
     if(!request||!account||account.firebaseUid!==actor.uid||!['linked','active'].includes(account.status)||!['invitation_acceptance','authenticated_holder_link'].includes(account.identityProofMethod)||!account.identityVerifiedAt||account.authorId!==request.authorId||account.verifiedEmail!==actor.email||request.authorEmail!==actor.email||!Array.isArray(account.linkedPublishingRequestIds)||!account.linkedPublishingRequestIds.includes(id)||(request.authorUid&&request.authorUid!==actor.uid))throw forbidden();
   }else assertAuthorized(actor,'finance:manage');
   const {request,archive,terms,revision}=await readArchivedAgreement(read,id);
   if(holder&&(archive.authorUid!==actor.uid||archive.authorSignature.uid!==actor.uid))throw forbidden();
   const reverse=await get(read,'agreement_project_bindings/'+id);
   if(!reverse)return {request,archive,terms,revision,project:null,contract:null,plan:null};
   if(reverse.agreementId!==id||reverse.authorId!==request.authorId||reverse.revision!==revision||typeof reverse.projectId!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(reverse.projectId))throw conflict('The finance binding requires reconciliation.');
   const project=await get(read,'projects/'+reverse.projectId);
   if(!project||project.id!==reverse.projectId||project.authorId!==request.authorId||!(project.state==='active'||(project.state==='pending_payment'&&project.financeOnly===true&&project.financeAgreementId===id)))throw conflict('The linked project is unavailable.');
   const binding=await financeContract(read,project);
   const contract=await executedContract(read,project,{financeOnly:true});
   if(!binding||contract.id!==id||contract.revision!==revision||contract.amountMinor!==terms.agreedAmountPaise)throw conflict('The finance binding requires reconciliation.');
   const plan=await get(read,'project_payment_plans/'+project.id);
   if(plan&&(plan.authorId!==request.authorId||plan.projectId!==project.id||plan.agreementId!==id||plan.agreementRevision!==revision||plan.agreedTotalPaise!==terms.agreedAmountPaise||!Number.isSafeInteger(plan.paidPaise)||!Number.isSafeInteger(plan.outstandingPaise)||plan.paidPaise<0||plan.outstandingPaise<0||plan.paidPaise+plan.outstandingPaise!==plan.agreedTotalPaise||!Array.isArray(plan.installments)||plan.installments.some(row=>!Number.isSafeInteger(row.amountPaise)||!Number.isSafeInteger(row.paidPaise)||row.amountPaise<1||row.paidPaise<0||row.paidPaise>row.amountPaise)||plan.installments.reduce((n,row)=>n+row.amountPaise,0)!==plan.agreedTotalPaise||plan.installments.reduce((n,row)=>n+row.paidPaise,0)!==plan.paidPaise))throw conflict('The payment ledger requires reconciliation.');
   return {request,archive,terms,revision,project,contract,plan};
 }

 const authorTest=createAuthorTestCheckout(db,razorpaySandbox,context);
 async function summary(actor,id){
   const testConfig=await readInternalTestPlanConfig(db,{
     env:internalTestPlan?.env ?? process.env,
     runtimeOptions:internalTestPlan,
   });
   const result=await db.runTransaction(async tx=>{
     const data=await context(tx.get,actor,id);
     const {request,terms,revision,project,contract,plan}=data;
     const isZeroDueTest=isVerifiedInternalTestRequest(request)&&terms.agreedAmountPaise===0;
     const isPublicZeroTest=isZeroDueTest&&isPublicZeroTestPlanRequest(request)&&internalTestPlan.publicZeroPlanActivation===true;
     let canPrepare=false;
     if(contract&&!plan&&!isZeroDueTest){try{deriveSignedSchedule(contract);canPrepare=true;}catch{}}
     const projection=plan?projectPlan(plan,clock):null;
     const testBalance=await razorpaySandbox?.summary(tx.get,id,revision,terms.agreedAmountPaise,['author','customer'].includes(actor.role));
     const canSettleZeroDueTest=isPublicZeroTest
       ? Boolean(!project && (['author','customer'].includes(actor.role) || (hasCapability(actor,'finance:manage')&&hasCapability(actor,'author_account:manage'))))
       : request.promotion?.test ?
       Boolean(internalTestPlan.promoActivation===true && isZeroDueTest && !project &&
         (['author','customer'].includes(actor.role) || (hasCapability(actor,'finance:manage')&&hasCapability(actor,'author_account:manage'))) && await hasFullRedemption(tx,request)) : Boolean(
       isZeroDueTest&&
       !project&&
       testConfig.environmentAllowed&&
       testConfig.enabled&&
       (
         (hasCapability(actor,'finance:manage')&&hasCapability(actor,'author_account:manage'))||
         isActorEligibleForInternalTestPlan(actor,testConfig)
       )
     );
     return {eligible:Boolean(links && eligibleForLink(data)),linkId:plan?.razorpayLinkId??null,summary:{
       agreementId:id,agreementRevision:revision,projectId:project?.id??null,currency:'INR',agreedTotalPaise:terms.agreedAmountPaise,
       ...(await authorTest?.describe(tx.get,actor,data)),
       ...(testBalance?{razorpayTestBalance:testBalance}:{}),
       paidPaise:projection?.paidPaise??(isZeroDueTest&&project?0:null),
       outstandingPaise:projection?.outstandingPaise??(isZeroDueTest?0:null),
       installments:projection?.installments??[],signedSchedule:terms.flexiblePaymentSchedule,
       invoiceReferences:!isZeroDueTest&&plan?.reconciliationStatus==='balanced'&&plan.paymentEnvironment!=='sandbox'&&plan.paymentEnvironment!=='internal_test'&&contract?.zohoEnvironment!=='sandbox'?(projection?.approvedInvoiceReferences??[]):[],
       status:!project?'awaiting_project':!plan?'awaiting_schedule':plan.reconciliationStatus!=='balanced'?'reconciliation_required':plan.outstandingPaise===0?'settled':'outstanding',
       paymentCollectionEnabled:false,
       paymentMode:isZeroDueTest?'zero_due_test':contract?.zohoEnvironment==='sandbox'?'sandbox':request.source==='online_request'?'gateway_unconfigured':'offline_recorded_by_staff',
       isInternalTestRecord:isZeroDueTest,
       excludeFromCommercialReporting:isZeroDueTest,
       canSettleZeroDueTest,
       canPrepare:!isZeroDueTest&&!['author','customer'].includes(actor.role)&&canPrepare,
     }};
   });
   const view=result.summary;
   if (!result.eligible) return view;
   // The provider read must stay outside Firestore transaction retries.
   const staff=!['author','customer'].includes(actor.role);
   const link=await links({...view,razorpayLinkId:result.linkId},staff);
   if (!link) return view;
   return {...view,razorpayLink:link};
 }

 // Staff initiate verification, but only Razorpay supplies the amount and capture evidence.
 async function verifyLinkPayment(actor,id,input,key){
   if(!links || !input || Object.keys(input).some(k=>!['paymentId','agreementRevision'].includes(k)) || typeof input?.paymentId!=='string' || !/^pay_[a-zA-Z0-9]{1,64}$/.test(input.paymentId))
     throw conflict('Razorpay verification is unavailable or the payment ID is invalid.');
   const before=await db.runTransaction(tx=>context(tx.get,actor,id,true));
   if(!eligibleForLink(before)||before.revision!==input.agreementRevision)
     throw conflict('Refresh the signed agreement and payment schedule.');
   const {plan}=before;
   const proof=await links(plan,true,input.paymentId);
   if(!proof) throw conflict('Unable to verify this capture against the current Razorpay link.');
   const at=new Date(clock()).toISOString();
   const receiptId=digest(['razorpay',input.paymentId]);
   await db.runTransaction(async tx=>{
     const current=await context(tx.get,actor,id,true);
     return change(tx,actor,id+':razorpay',key,input,at,async()=>{
       const p=current.plan;
       if(!eligibleForLink(current)||current.revision!==before.revision||p.projectId!==plan.projectId||
          p.revision!==plan.revision||p.paidPaise!==plan.paidPaise||p.outstandingPaise!==plan.outstandingPaise||
          (p.razorpayLinkId&&p.razorpayLinkId!==proof.linkId)||await get(tx.get,'payment_records/'+receiptId))
         throw conflict('Already recorded or the balance has changed. Refresh payments.');
       const {installments,allocations}=allocate(p,proof.amount);
       const outstandingPaise=p.outstandingPaise-proof.amount;
       const paidPaise=p.paidPaise+proof.amount;
       const next={...p,installments,outstandingPaise,paidPaise,gatewayPaidPaise:paidPaise,
         razorpayPaidPaise:paidPaise,razorpayLinkId:proof.linkId,paymentEnvironment:'live',
         revision:p.revision+1,hasPayments:true,status:outstandingPaise?'outstanding':'settled',
         reconciliationStatus:p.approvedInvoiceReferences?.length?'mismatch':p.reconciliationStatus,
         nextDueDate:installments.find(row=>row.paidPaise<row.amountPaise)?.dueDate??null,updatedAt:at};
       tx.create('payment_records/'+receiptId,{id:receiptId,projectId:p.projectId,planId:p.projectId,authorId:p.authorId,
         orderKind:'publishing_package',currency:'INR',amountPaise:proof.amount,method:'razorpay',reference:input.paymentId,
         linkId:proof.linkId,orderId:proof.orderId,installmentId:null,allocations,status:'verified',isGatewayVerified:true,
         recordedAt:at,recordedBy:actor.uid,agreementId:id,agreementRevision:current.revision,paymentEnvironment:'live'});
       tx.set('project_payment_plans/'+p.projectId,next);
       notifyPayment(tx,current.project,next,receiptId,at);
       audit(tx,actor,receiptId,'payment.verified',at,{projectId:p.projectId,amount:proof.amount,method:'razorpay'});
       return {receiptId};
     });
   });
   return summary(actor,id);
 }

 async function settleZeroDueTest(actor,id){
   const testConfig=await readInternalTestPlanConfig(db,{
     env:internalTestPlan?.env ?? process.env,
     runtimeOptions:internalTestPlan,
   });
   const promoEnabled=internalTestPlan.promoActivation===true;
   const publicZeroEnabled=internalTestPlan.publicZeroPlanActivation===true;
   const legacyEnabled=testConfig.environmentAllowed&&testConfig.enabled;
   if(!promoEnabled&&!publicZeroEnabled&&!legacyEnabled){
     throw new BackendHttpError(403,'INTERNAL_TEST_PLAN_DISABLED','Zero-due internal test settlement is disabled in this environment.');
   }
   const isStaffAdmin=hasCapability(actor,'finance:manage')&&hasCapability(actor,'author_account:manage');
   const isHolder=['author','customer'].includes(actor.role);
   const legacyEligible=legacyEnabled&&(isStaffAdmin||(isHolder&&isActorEligibleForInternalTestPlan(actor,testConfig)));
   if(!legacyEligible&&!(promoEnabled&&(isHolder||isStaffAdmin))&&!(publicZeroEnabled&&(isHolder||isStaffAdmin))){
     throw forbidden();
   }

   const at=new Date(clock()).toISOString();
   return db.runTransaction(async tx=>{
     const data=await context(tx.get,actor,id);
     const {request,archive,terms,revision}=data;
     const promoted=request.promotion?.test===true;
     const publicZero=isPublicZeroTestPlanRequest(request);
     if(publicZero ? !(publicZeroEnabled&&(isHolder||isStaffAdmin)) : promoted ? !(promoEnabled&&(isHolder||isStaffAdmin)&&await hasFullRedemption(tx,request)) : !legacyEligible)throw forbidden();
     if(!isVerifiedInternalTestRequest(request)||terms.agreedAmountPaise!==0){
       throw new BackendHttpError(409,'ZERO_DUE_TEST_NOT_ELIGIBLE','Only verified ₹0 Internal Test Plan agreements may use zero-due test settlement.');
     }
     const authorId=request.authorId;
     const uid=archive.authorUid;
     if(!validId(authorId)||!validId(uid)){
       throw conflict('Verified linked author identity is required before test workspace activation.');
     }

     const planId=request.selectedPlanSnapshot.planId;
     const projectId='TEST-'+sha256Hex(canonicalizeJson([id,revision,planId])).slice(0,28);
     const bookId='TESTBOOK-'+sha256Hex(canonicalizeJson([projectId,'book'])).slice(0,24);
     const settlementId='ZDS-'+sha256Hex(canonicalizeJson([id,revision,projectId])).slice(0,28);
     const paperbackEditionId='ED-'+sha256Hex(canonicalizeJson([projectId,'paperback','english'])).slice(0,32);
     const ebookEditionId='ED-'+sha256Hex(canonicalizeJson([projectId,'ebook','english'])).slice(0,32);

     const [profile,mapping,account,link,approvedProjection,reverse,priorBinding,existingProject,existingPlan,existingSettlement]=await Promise.all([
       get(tx.get,'crm_authors/'+authorId),
       get(tx.get,'author_identity_mappings/'+authorId),
       get(tx.get,'author_accounts/'+uid),
       get(tx.get,'author_uid_links/'+uid),
       get(tx.get,'approved_authors/'+authorId),
       get(tx.get,'agreement_project_bindings/'+id),
       get(tx.get,'agreement_finance_bindings/'+projectId),
       get(tx.get,'projects/'+projectId),
       get(tx.get,'project_payment_plans/'+projectId),
       get(tx.get,'zero_due_test_settlements/'+settlementId),
     ]);

     if(!profile||mapping?.firebaseUid!==uid||mapping.firebaseUidVerified!==true||
        account?.firebaseUid!==uid||account.authorId!==authorId||link?.authorId!==authorId||link.status==='revoked'||
        !['invitation_acceptance','authenticated_holder_link'].includes(account.identityProofMethod)||!account.identityVerifiedAt||
        account.verifiedEmail!==request.authorEmail||!Array.isArray(account.linkedPublishingRequestIds)||
        !account.linkedPublishingRequestIds.includes(id)||!['linked','active'].includes(account.status)||
        archive.authorSignature.uid!==uid||(request.authorUid&&request.authorUid!==uid)){
       throw conflict('Verified linked author identity is required before activating the test workspace.');
     }

     // Idempotent replay: never create a duplicate project for the same agreement
     if(reverse||priorBinding||existingProject||existingPlan||existingSettlement){
       if(reverse?.projectId===projectId&&reverse.agreementId===id&&reverse.revision===revision&&
          priorBinding?.agreementId===id&&priorBinding.isInternalTestRecord===true&&
          existingProject?.id===projectId&&existingProject.isInternalTestRecord===true&&
          existingPlan?.paymentEnvironment==='internal_test'&&existingPlan.status==='settled'){
         return {
           settled:true,
           replayed:true,
           settlementId,
           agreementId:id,
           projectId,
           bookId:existingProject.bookId,
           paymentMode:'zero_due_test',
           isInternalTestRecord:true,
           excludeFromCommercialReporting:true,
         };
       }
       throw conflict('This test agreement is already linked to a different project or settlement record.');
     }

     const includedCopies=Number.isSafeInteger(terms.includedAuthorCopies)&&terms.includedAuthorCopies>=0
       ? terms.includedAuthorCopies
       : 5;

     const paperbackEdition={
       id:paperbackEditionId,
       format:'paperback',
       language:'English',
       isbnStatus:'not_recorded',
     };
     const ebookEdition={
       id:ebookEditionId,
       format:'ebook',
       language:'English',
       isbnStatus:'not_recorded',
     };

     const projectDoc={
       id:projectId,
       authorId,
       bookId,
       title:request.bookTitle,
       state:'active',
       stage:'editorial_review',
       publishedDemo:false,
       isInternalTestRecord:true,
       testEnvironmentOnly:true,
       excludeFromCommercialReporting:true,
       financeAgreementId:id,
       zeroDueTestSettlementId:settlementId,
       plan:{
         planId,
         name:request.selectedPlanSnapshot?.planName??'Internal Test Plan',
         capturedAt:at,
         source:'zero_due_test_settlement',
         isInternalTestPlan:!promoted,
       },
       versions:[],
       tasks:[],
       editions:[paperbackEdition,ebookEdition],
       proofs:[],
       events:[],
       finalManuscriptId:null,
       milestones:initializeWorkflow(),
       workflowRevision:1,
       workflowUpdatedAt:at,
       progress:0,
       coordinatorUid:isStaffAdmin?actor.uid:(request.coordinatorUid??null),
       staffUids:isStaffAdmin?[actor.uid]:[],
       departmentAssignments:{},
       needsIntervention:false,
       createdAt:at,
       updatedAt:at,
       updatedByUid:actor.uid,
     };

     const financeBinding={
       id,
       agreementId:id,
       projectId,
       bookId,
       authorId,
       revision,
       archiveId:archive.id,
       executed:true,
       executedAt:archive.executedAt,
       amountMinor:0,
       currency:'INR',
       payment:'zero_due_test',
       financeOnly:false,
       paymentSource:'internal_zero_due_test',
       isInternalTestRecord:true,
       testEnvironmentOnly:true,
       excludeFromCommercialReporting:true,
       includedAuthorCopies:includedCopies,
       royaltyTerms:terms.royaltyTerms,
       paymentSchedule:terms.flexiblePaymentSchedule,
       createdAt:at,
       createdByUid:actor.uid,
     };

     const paymentPlan={
       id:projectId,
       projectId,
       authorId,
       agreementId:id,
       agreementRevision:revision,
       currency:'INR',
       revision:1,
       mode:'full',
       installments:[],
       agreedTotalPaise:0,
       paidPaise:0,
       outstandingPaise:0,
       gatewayPaidPaise:0,
       nextDueDate:null,
       reconciliationStatus:'balanced',
       status:'settled',
       paymentEnvironment:'internal_test',
       settlementType:'zero_due_test',
       isInternalTestRecord:true,
       testEnvironmentOnly:true,
       excludeFromCommercialReporting:true,
       approvedInvoiceReferences:[],
       updatedAt:at,
     };

     const scopeEditions=[
       {id:paperbackEditionId,format:'paperback',language:'English',isbn:true,print:true,publish:true,distribute:true,authorCopies:includedCopies},
       {id:ebookEditionId,format:'ebook',language:'English',isbn:true,print:false,publish:true,distribute:true,authorCopies:0},
     ];
     const scopeDigest=sha256Hex(canonicalizeJson({editions:scopeEditions,manuscriptChecks:['editing','editorial_review','proofreading'],planId}));
     const evidenceDoc={
       state:'active',
       editions:[],
       isInternalTestRecord:true,
       excludeFromCommercialReporting:true,
       contract:{
         id,
         projectId,
         authorId,
         bookId,
         revision,
         executed:true,
         executedAt:archive.executedAt,
         amountMinor:0,
         currency:'INR',
         payment:'zero_due_test',
         paymentSource:'internal_zero_due_test',
         source:'signed_agreement_staff_review',
         archiveId:archive.id,
         scopeDigest,
         scopeExcerpt:promoted?'Fully discounted author workflow - no commercial fulfillment.':'Internal Test Plan — ₹0 full-module end-to-end test scope.',
         scopeReviewedAt:at,
         scopeReviewedByUid:actor.uid,
         editions:scopeEditions,
         manuscriptChecks:['editing','editorial_review','proofreading'],
         includedAuthorCopies:includedCopies,
         royaltyTerms:terms.royaltyTerms,
         isInternalTestRecord:true,
         excludeFromCommercialReporting:true,
       },
     };

     const settlementRecord={
       id:settlementId,
       agreementId:id,
       agreementRevision:revision,
       archiveId:archive.id,
       projectId,
       bookId,
       authorId,
       authorUid:uid,
       planId,
       amountPaise:0,
       currency:'INR',
       settlementType:'zero_due_test',
       paymentEnvironment:'internal_test',
       gatewayCalled:false,
       gstInvoiceIssued:false,
       isInternalTestRecord:true,
       testEnvironmentOnly:true,
       excludeFromCommercialReporting:true,
       settledAt:at,
       settledByUid:actor.uid,
     };

     const mergedProjects=Array.from(new Set([...(account.authorizedProjectIds??[]),...(profile.linkedProjectIds??[]),projectId]));
     const mergedRequests=Array.from(new Set([...(account.linkedPublishingRequestIds??[]),...(profile.linkedPublishingRequestIds??[]),id]));
     const nextRoles=Array.from(new Set([...(Array.isArray(account.roles)?account.roles:[]),'author']));

     tx.create('projects/'+projectId,projectDoc);
     tx.create('agreement_finance_bindings/'+projectId,financeBinding);
     tx.create('agreement_project_bindings/'+id,{projectId,agreementId:id,revision,authorId,isInternalTestRecord:true,createdAt:at});
     tx.create('project_payment_plans/'+projectId,paymentPlan);
     tx.set('ppms_trusted_completion_evidence/'+projectId,evidenceDoc);
     tx.create('zero_due_test_settlements/'+settlementId,settlementRecord);

     tx.set('author_accounts/'+uid,{
       ...account,
       roles:nextRoles,
       status:'active',
       activationState:'author_workspace_active',
       authorWorkspaceEligible:true,
       customerCapabilityIndependent:true,
       linkedPublishingRequestIds:mergedRequests,
       authorizedProjectIds:mergedProjects,
       paymentPrerequisiteMode:'zero_due_internal_test',
       paymentStatus:'zero_due_test_settled',
       activatedAt:account.activatedAt??at,
       revision:(account.revision??1)+1,
       updatedAt:at,
       updatedByUid:actor.uid,
     });
     tx.set('author_identity_mappings/'+authorId,{
       ...mapping,
       entitlementStatus:'active',
       authorWorkspaceEligible:true,
       updatedAt:at,
       updatedByUid:actor.uid,
     });
     tx.set('approved_authors/'+authorId,{
       ...(approvedProjection??{}),
       schemaVersion:'1.0.0',
       id:authorId,
       authorId,
       firebaseUid:uid,
       email:account.verifiedEmail||profile.email,
       name:profile.name||request.authorName,
       status:'active',
       authorWorkspaceEligible:true,
       authorizedProjectIds:mergedProjects,
       updatedAt:at,
     });
     tx.set('crm_authors/'+authorId,{
       ...profile,
       linkedProjectIds:mergedProjects,
       linkedPublishingRequestIds:mergedRequests,
       updatedAt:at,
     });
     tx.set('publishing_requests/'+id,{
       ...request,
       stage:'author_activation',
       projectId,
       zeroDueTestSettlementId:settlementId,
       zeroDueTestSettledAt:at,
       revision:(request.revision??1)+1,
       updatedAt:at,
       updatedByUid:actor.uid,
     });

     appendAuditEventInTransaction(tx,{
       collection:'commercial_audit_logs',
       entityType:'commercial',
       entityId:projectId,
       action:'agreement.zero_due_test_settled',
       actor,
       occurredAt:at,
       metadata:{
         agreementId:id,
         settlementId,
         planId,
         amountPaise:0,
         isInternalTestRecord:true,
         excludeFromCommercialReporting:true,
       },
     });

     return {
       settled:true,
       replayed:false,
       settlementId,
       agreementId:id,
       projectId,
       bookId,
       paymentMode:'zero_due_test',
       isInternalTestRecord:true,
       excludeFromCommercialReporting:true,
     };
   });
 }

 async function prepare(actor,id,input,key){
   if(!input||Object.keys(input).some(k=>k!=='agreementRevision')||typeof input.agreementRevision!=='string')throw new BackendHttpError(400,'VALIDATION_ERROR','Refresh the agreement before preparing its schedule.');
   const data=await db.runTransaction(tx=>context(tx.get,actor,id,true));
   if(isInternalTestRecord(data.request)||isInternalTestRecord(data.project))throw conflict('Zero-due internal test agreements do not use commercial payment schedules.');
   if(!data.project||data.revision!==input.agreementRevision)throw conflict('Link the matching signed agreement and project first.');
   const proposed=deriveSignedSchedule(data.contract);
   // The existing finance transaction owns idempotency, allocation and ledger writes.
   // A competing schedule cannot be overwritten: expectedRevision is deliberately absent.
   await finance.schedule(actor,data.project.id,proposed,key);
   return summary(actor,id);
 }
 const sandboxCheckout=createCanonicalSandboxCheckout({db,readContext:context,gateway:canonicalSandboxGateway,clock});
 function assertSandboxHolder(actor){
   assertAuthenticatedHolder(actor);
   if(!['author','customer'].includes(actor.role))throw forbidden();
   if(canonicalSandboxGateway?.configured!==true||canonicalSandboxGateway.environment!=='sandbox'||
      canonicalSandboxGateway.allows?.(actor.email)!==true)
     throw new BackendHttpError(404,'SANDBOX_CHECKOUT_UNAVAILABLE','Sandbox checkout is unavailable.');
 }
 async function sandboxDetails(actor,id){
   assertSandboxHolder(actor);
   const data=await db.runTransaction(tx=>context(tx.get,actor,id));
   if(isInternalTestRecord(data.request)||data.contract?.zohoEnvironment!=='sandbox'||data.contract.zohoAccountId!==canonicalSandboxGateway.accountId||!data.plan)
     throw new BackendHttpError(404,'SANDBOX_CHECKOUT_UNAVAILABLE','Sandbox checkout is unavailable.');
   const {plan}=data;
   const [attempt,history]=await Promise.all([
     sandboxCheckout.readLatest(actor,id),
     readPage(db,'payment_records',{projectId:data.project.id,authorId:data.project.authorId,orderKind:'publishing_package'},{limit:50,after:null}),
   ]);
   const payments=history.items.filter(row=>row.paymentEnvironment==='sandbox'&&row.status==='sandbox_verified'&&row.isGatewayVerified===false)
     .map(({id,amountPaise,recordedAt})=>({id,amountPaise,recordedAt}))
     .sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt));
   return {attempt,planRevision:plan.revision,outstandingPaise:plan.outstandingPaise,
     canStart:plan.status==='outstanding'&&plan.reconciliationStatus==='balanced'&&
       (!attempt||['settled','expired'].includes(attempt.status)),
     canResume:plan.status==='outstanding'&&plan.reconciliationStatus==='balanced'&&attempt?.status==='session_linked',
     accountId:canonicalSandboxGateway.accountId,widgetKey:canonicalSandboxGateway.widgetKey,
     payments,historyTruncated:Boolean(history.nextCursor)};
 }
 async function financialRecords(actor,id,page){
   const data=await db.runTransaction(tx=>context(tx.get,actor,id));
   if(!data.plan||isInternalTestRecord(data.request)||isInternalTestRecord(data.plan)||data.plan.paymentEnvironment==='sandbox'||data.plan.paymentEnvironment==='internal_test'||data.contract?.zohoEnvironment==='sandbox'||(data.plan.sandboxPaidPaise??0)>0)return {items:[],nextCursor:null};
   const result=await readPage(db,'payment_records',{projectId:data.project.id,authorId:data.project.authorId,orderKind:'publishing_package'},page);
   return db.runTransaction(async tx=>{
     const fresh=await context(tx.get,actor,id);
     if(!fresh.plan||fresh.project?.id!==data.project.id||fresh.revision!==data.revision||fresh.plan.paymentEnvironment==='sandbox'||fresh.plan.paymentEnvironment==='internal_test'||fresh.contract?.zohoEnvironment==='sandbox')throw conflict('Refresh the payment records.');
     const items=[];
     for(const row of result.items){
       // Historic records without signed-contract stamps, sandbox, and internal test records are
       // not published as commercial author financial documents.
       if(row.agreementId!==fresh.contract.id||row.agreementRevision!==fresh.revision||row.paymentEnvironment==='sandbox'||row.paymentEnvironment==='internal_test'||isInternalTestRecord(row)||!['verified','recorded'].includes(row.status))continue;
       items.push(await projectPaymentRecord(tx.get,fresh.contract,fresh.plan,row.id));
     }
     return {items,nextCursor:result.nextCursor};
   });
 }
 async function financialRecord(actor,id,recordId){
   return db.runTransaction(async tx=>{
     const {request,contract,plan}=await context(tx.get,actor,id);
     if(isInternalTestRecord(request)||isInternalTestRecord(plan)||plan?.paymentEnvironment==='internal_test')throw forbidden();
     return projectPaymentRecord(tx.get,contract,plan,documentId(recordId));
   });
 }
 return {summary,verifyLinkPayment,checkoutTest:authorTest?.checkout,prepare,settleZeroDueTest,sandboxCheckout,sandboxDetails,financialRecords,financialRecord,
   startSandbox(actor,id,body,key){assertSandboxHolder(actor);return sandboxCheckout.initiate(actor,id,body,key);},
   recoverSandbox(actor,id){assertSandboxHolder(actor);return sandboxCheckout.recover(actor,id);}};
}
