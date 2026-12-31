import {BackendHttpError,assertAuthorized} from '../foundation/auth.mjs';
import {assertExpectedRevision,appendAuditEventInTransaction} from '../foundation/transactions.mjs';
import {canonicalizeJson,sha256Hex} from '../foundation/canonicalVerification.mjs';
import {isVerifiedInternalTestRequest} from '../publishing-requests/internal-test-plan.mjs';

const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const normalized=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const fail=(message)=>new BackendHttpError(409,'AGREEMENT_BINDING_CONFLICT',message);
const get=async(read,path)=>(await read(path)).data();
const permission=actor=>{assertAuthorized(actor,'finance:manage');assertAuthorized(actor,'publishing_request:assign');};
export async function readArchivedAgreement(read,requestId){
  if(!validId(requestId))throw fail('Invalid agreement.');
  const request=await get(read,'publishing_requests/'+requestId);
  if(!request?.agreementExecuted||request.executionMethod!=='first_party_electronic_acceptance'||!validId(request.executionArchiveId)||!request.authorId)throw fail('A completed electronic agreement is required.');
  const archive=await get(read,'agreement_execution_archives/'+request.executionArchiveId);
  const payload=archive?.approvedPayload;
  const hash=payload?'sha256:'+sha256Hex(canonicalizeJson(payload)):null;
  const terms=payload?.negotiatedTerms;
  const isZeroDueTest=isVerifiedInternalTestRequest(request)&&terms?.agreedAmountPaise===0;
  if(!archive||archive.agreementId!==requestId||archive.authorId!==request.authorId||archive.revision!==request.approvedRevision||
     archive.artifactStatus!=='signed_pdf_archived'||!archive.artifact?.sha256||archive.executionMethod!=='first_party_electronic_acceptance'||
     hash!==archive.approvedCanonicalSha256||hash!==request.canonicalAgreementSha256||
     payload?.agreementId!==requestId||payload.authorId!==request.authorId||payload.bookTitle!==request.bookTitle||
     !archive.authorSignature?.uid||!archive.publisherSignature?.uid||archive.authorSignature.uid===archive.publisherSignature.uid||
     !Number.isSafeInteger(terms?.agreedAmountPaise)||(!isZeroDueTest&&terms.agreedAmountPaise<=0)||(isZeroDueTest&&terms.agreedAmountPaise!==0)||terms.currency!=='INR'||
     terms.agreedAmountPaise!==archive.agreedAmountPaise||terms.agreedAmountPaise!==request.agreedTotalPaise)throw fail('Signed archive evidence does not match the agreement.');
  return {request,archive,terms,revision:hash.slice(7)};
}
export async function listAgreementProjects(db,actor,requestId){
  permission(actor);
  const {request}=await readArchivedAgreement(db.getDoc,requestId);
  const rows=await db.query('projects',{filters:{authorId:request.authorId},sort:'__name__',direction:'asc',limit:51});
  const binding=await get(db.getDoc,'agreement_project_bindings/'+requestId);
  const linkedProject=binding?.projectId?await get(db.getDoc,'projects/'+binding.projectId):null;
  return {items:rows.slice(0,50).filter(p=>p.state==='active'&&normalized(p.title)===normalized(request.bookTitle)&&validId(p.id)&&validId(p.bookId)).map(p=>({id:p.id,title:p.title})),truncated:rows.length>50,projectId:binding?.projectId??null,financeOnly:linkedProject?.state==='pending_payment'&&linkedProject?.financeOnly===true,canReserveFinanceProject:request.source==='online_request'&&!binding&&!rows.length};
}
export async function bindAgreementFinance(db,actor,requestId,input,clock=()=>new Date()){
  permission(actor);
  if(!validId(input?.projectId))throw fail('Choose an existing project.');
  const projectId=input.projectId,at=new Date(clock()).toISOString();
  return db.runTransaction(async tx=>{
    const {request,archive,terms,revision}=await readArchivedAgreement(tx.get,requestId);
    const [project,prior,reverse,plan,evidence]=await Promise.all([
      get(tx.get,'projects/'+projectId),get(tx.get,'agreement_finance_bindings/'+projectId),get(tx.get,'agreement_project_bindings/'+requestId),
      get(tx.get,'project_payment_plans/'+projectId),get(tx.get,'ppms_trusted_completion_evidence/'+projectId)]);
    if(!project||project.id!==projectId||project.state!=='active'||project.authorId!==request.authorId||!validId(project.bookId)||normalized(project.title)!==normalized(request.bookTitle))throw fail('Select the matching active book project for this author.');
    if(prior||reverse){
      if(prior?.agreementId===requestId&&prior.revision===revision&&prior.bookId===project.bookId&&reverse?.projectId===projectId)return {projectId,agreementId:requestId,linked:true};
      throw fail('Agreement or project is already bound. Reconcile before changing the link.');
    }
    assertExpectedRevision(request.revision,input.expectedRevision,'Publishing request');
    if(plan||evidence?.contract)throw fail('An existing commercial schedule or production contract requires separate reconciliation.');
    const binding={id:requestId,agreementId:requestId,projectId,bookId:project.bookId,authorId:request.authorId,revision,archiveId:archive.id,
      executed:true,executedAt:archive.executedAt,amountMinor:terms.agreedAmountPaise,currency:'INR',payment:'required',
      financeOnly:true,paymentSource:request.source==='online_request'?'unconfigured_online':'authorized_offline',
      includedAuthorCopies:terms.includedAuthorCopies,royaltyTerms:terms.royaltyTerms,paymentSchedule:terms.flexiblePaymentSchedule,
      createdAt:at,createdByUid:actor.uid};
    tx.create('agreement_finance_bindings/'+projectId,binding);
    tx.create('agreement_project_bindings/'+requestId,{projectId,agreementId:requestId,revision,authorId:request.authorId,createdAt:at});
    appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:projectId,action:'agreement.finance_linked',actor,occurredAt:at,metadata:{agreementId:requestId,revision,amountMinor:binding.amountMinor}});
    return {projectId,agreementId:requestId,linked:true};
  });
}

// Finance-only reservation for a new, verified online author before workspace activation.
// No authorizedProjectIds, author role, workflow tasks, editions or entitlement are created.
export async function reserveAgreementFinanceProject(db,actor,requestId,input,clock=()=>new Date(),sandboxGateway=null){
  permission(actor);
  if(!input||Object.keys(input).some(key=>key!=='expectedRevision'))throw fail('Refresh the signed agreement.');
  const at=new Date(clock()).toISOString();
  return db.runTransaction(async tx=>{
    const {request,archive,terms,revision}=await readArchivedAgreement(tx.get,requestId);
    if(request.source!=='online_request')throw fail('Only verified online agreements need a pre-activation finance project.');
    const authorId=request.authorId;
    if(!validId(authorId)||!validId(archive.authorUid))throw fail('Verified author identity is required.');
    const uid=archive.authorUid;
    const id='FIN-'+sha256Hex(canonicalizeJson([requestId,revision])).slice(0,32);
    const [profile,mapping,account,link,reverse,prior,project,plan,evidence]=await Promise.all([
      get(tx.get,'crm_authors/'+authorId),get(tx.get,'author_identity_mappings/'+authorId),
      get(tx.get,'author_accounts/'+uid),get(tx.get,'author_uid_links/'+uid),
      get(tx.get,'agreement_project_bindings/'+requestId),get(tx.get,'agreement_finance_bindings/'+id),
      get(tx.get,'projects/'+id),get(tx.get,'project_payment_plans/'+id),get(tx.get,'ppms_trusted_completion_evidence/'+id)]);
    if(!profile||mapping?.firebaseUid!==uid||mapping.firebaseUidVerified!==true||account?.firebaseUid!==uid||
       account.authorId!==authorId||link?.authorId!==authorId||link.status==='revoked'||
       !['invitation_acceptance','authenticated_holder_link'].includes(account.identityProofMethod)||!account.identityVerifiedAt||
       account.verifiedEmail!==request.authorEmail||!Array.isArray(account.linkedPublishingRequestIds)||
       !account.linkedPublishingRequestIds.includes(requestId)||!['linked','active'].includes(account.status)||
       archive.authorSignature.uid!==uid||(request.authorUid&&request.authorUid!==uid))throw fail('Verified linked author identity is required.');
    if(reverse||prior||project){
      if(reverse?.projectId===id&&reverse.agreementId===requestId&&reverse.authorId===authorId&&reverse.revision===revision&&
         prior?.agreementId===requestId&&prior.revision===revision&&project?.id===id&&project.authorId===authorId&&
         project.state==='pending_payment'&&project.financeOnly===true&&prior.bookId===project.bookId)return {projectId:id,agreementId:requestId,linked:true,financeOnly:true};
      throw fail('An existing agreement or project requires reconciliation.');
    }
    assertExpectedRevision(request.revision,input.expectedRevision,'Publishing request');
    if(account.status!=='linked'||account.authorWorkspaceEligible!==false||account.roles?.includes('author')||
       (account.authorizedProjectIds?.length??0)>0||(profile.linkedProjectIds?.length??0)>0||plan||evidence)throw fail('Existing author projects must be reconciled through the standard finance link.');
    const bookId='BOOK-'+sha256Hex(canonicalizeJson([id,'book'])).slice(0,32);
    tx.create('projects/'+id,{id,authorId,bookId,title:request.bookTitle,state:'pending_payment',financeOnly:true,financeAgreementId:requestId,
      stage:'initiated',publishedDemo:false,plan:{name:request.selectedPlanSnapshot?.planName??'Publishing',capturedAt:at,source:'signed_agreement_finance'},
      versions:[],tasks:[],editions:[],proofs:[],events:[],finalManuscriptId:null,milestones:{},workflowRevision:1,progress:0,
      coordinatorUid:actor.uid,staffUids:[actor.uid],departmentAssignments:{},needsIntervention:false,createdAt:at,updatedAt:at,updatedByUid:actor.uid});
    const sandbox=sandboxGateway?.configured===true&&sandboxGateway.environment==='sandbox'&&
      /^\d{4,30}$/.test(sandboxGateway.accountId??'')&&sandboxGateway.allows?.(request.authorEmail)===true;
    tx.create('agreement_finance_bindings/'+id,{id:requestId,agreementId:requestId,projectId:id,bookId,authorId,revision,archiveId:archive.id,
      executed:true,executedAt:archive.executedAt,amountMinor:terms.agreedAmountPaise,currency:'INR',payment:'required',financeOnly:true,
      ...(sandbox?{paymentSource:'zoho_installments',zohoEnvironment:'sandbox',zohoAccountId:sandboxGateway.accountId}:{paymentSource:'unconfigured_online'}),
      includedAuthorCopies:terms.includedAuthorCopies,royaltyTerms:terms.royaltyTerms,
      paymentSchedule:terms.flexiblePaymentSchedule,createdAt:at,createdByUid:actor.uid});
    tx.create('agreement_project_bindings/'+requestId,{projectId:id,agreementId:requestId,revision,authorId,createdAt:at});
    appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:id,action:'agreement.finance_project_reserved',actor,occurredAt:at,metadata:{agreementId:requestId,revision,amountMinor:terms.agreedAmountPaise}});
    return {projectId:id,agreementId:requestId,linked:true,financeOnly:true};
  });
}

export async function financeContract(read,project){
  const binding=await get(read,'agreement_finance_bindings/'+project.id);
  if(!binding)return null;
  const {request,terms,revision}=await readArchivedAgreement(read,binding.agreementId);
  if(binding.projectId!==project.id||binding.authorId!==project.authorId||binding.bookId!==project.bookId||request.authorId!==project.authorId||
     binding.revision!==revision||binding.amountMinor!==terms.agreedAmountPaise)throw fail('Signed commercial binding is inconsistent.');
  const isZeroDueTest=isVerifiedInternalTestRequest(request)&&terms.agreedAmountPaise===0&&
    project.isInternalTestRecord===true&&binding.isInternalTestRecord===true&&
    binding.payment==='zero_due_test'&&binding.paymentSource==='internal_zero_due_test'&&
    binding.zohoEnvironment==null&&binding.zohoAccountId==null&&binding.financeOnly!==true;
  if(isZeroDueTest){
    if(binding.archiveId!==request.executionArchiveId||binding.currency!=='INR'||binding.id!==request.id)throw fail('Signed commercial binding is inconsistent.');
    return {...binding,includedAuthorCopies:terms.includedAuthorCopies,royaltyTerms:terms.royaltyTerms,paymentSchedule:terms.flexiblePaymentSchedule};
  }
  const paymentSource=request.source==='online_request'?'unconfigured_online':'authorized_offline';
  const sandbox=paymentSource==='unconfigured_online'&&project.state==='pending_payment'&&project.financeOnly===true&&
    project.financeAgreementId===request.id&&binding.paymentSource==='zoho_installments'&&binding.zohoEnvironment==='sandbox'&&
    /^\d{4,30}$/.test(binding.zohoAccountId??'');
  const live=paymentSource==='unconfigured_online'&&project.financeAgreementId===request.id&&
    ((project.state==='pending_payment'&&project.financeOnly===true)||(project.state==='active'&&project.financePromotedAt))&&
    binding.paymentSource==='zoho_installments'&&binding.zohoEnvironment==='live'&&/^\d{4,30}$/.test(binding.zohoAccountId??'');
  if((!sandbox&&!live&&(binding.paymentSource!==paymentSource||binding.zohoEnvironment!=null||binding.zohoAccountId!=null))||
     binding.archiveId!==request.executionArchiveId||binding.currency!=='INR'||binding.payment!=='required'||binding.financeOnly!==true||binding.id!==request.id)throw fail('Signed commercial binding is inconsistent.');
  return {...binding,includedAuthorCopies:terms.includedAuthorCopies,royaltyTerms:terms.royaltyTerms,paymentSchedule:terms.flexiblePaymentSchedule};
}

export async function requireVerifiedFinancePromotion(read,project,requestId){
  const [contract,reverse,plan]=await Promise.all([financeContract(read,project),
    get(read,'agreement_project_bindings/'+requestId),get(read,'project_payment_plans/'+project.id)]);
  const zoho=contract?.zohoEnvironment==='live'&&contract.paymentSource==='zoho_installments';
  const razorpay=contract?.paymentSource==='unconfigured_online'&&!contract.zohoEnvironment&&
    /^plink_[a-zA-Z0-9]+$/.test(plan?.razorpayLinkId??'')&&plan.razorpayPaidPaise===contract.amountMinor;
  if(project.state!=='pending_payment'||project.financeOnly!==true||project.financeAgreementId!==requestId||
     contract?.id!==requestId||(!zoho&&!razorpay)||
     reverse?.projectId!==project.id||reverse.agreementId!==requestId||reverse.authorId!==project.authorId||reverse.revision!==contract.revision||
     plan?.id!==project.id||plan.projectId!==project.id||plan.authorId!==project.authorId||plan.agreementId!==requestId||plan.agreementRevision!==contract.revision||
     plan.status!=='settled'||plan.reconciliationStatus!=='balanced'||plan.currency!=='INR'||plan.paymentEnvironment!=='live'||(plan.sandboxPaidPaise??0)!==0||
     plan.agreedTotalPaise!==contract.amountMinor||plan.paidPaise!==contract.amountMinor||plan.gatewayPaidPaise!==contract.amountMinor||plan.outstandingPaise!==0||
     !Array.isArray(plan.installments)||plan.installments.length<1||plan.installments.length>24||
     plan.installments.some(row=>!Number.isSafeInteger(row.amountPaise)||row.amountPaise<1||row.paidPaise!==row.amountPaise)||
     plan.installments.reduce((sum,row)=>sum+row.amountPaise,0)!==contract.amountMinor){
    throw new BackendHttpError(409,'FINANCE_PROJECT_NOT_PROMOTED','Workspace activation requires the full signed amount in verified live payments.');
  }
  return contract;
}

const formats=['paperback','hardcover','ebook'];
const checks=['editorial_review','editing','proofreading'];
const scopeFlags=['isbn','print','publish','distribute'];
const bounded=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():null;
async function linkedProject(read,requestId){
  const {request,archive,terms,revision}=await readArchivedAgreement(read,requestId);
  const reverse=await get(read,'agreement_project_bindings/'+requestId);
  if(!reverse||reverse.agreementId!==requestId||reverse.authorId!==request.authorId||reverse.revision!==revision||!validId(reverse.projectId))throw fail('Link the completed agreement to its book project first.');
  const project=await get(read,'projects/'+reverse.projectId);
  if(!project||project.id!==reverse.projectId||project.authorId!==request.authorId||project.state!=='active'||normalized(project.title)!==normalized(request.bookTitle))throw fail('The linked book project is not available.');
  const binding=await financeContract(read,project);
  if(!binding||binding.agreementId!==requestId)throw fail('The signed finance link is missing.');
  const evidence=await get(read,'ppms_trusted_completion_evidence/'+project.id);
  return {request,archive,terms,revision,project,binding,evidence};
}
const summary=({request,archive,terms,revision,project,evidence})=>({
  agreementId:request.id,projectId:project.id,agreementRevision:revision,projectRevision:project.workflowRevision??null,
  bookTitle:request.bookTitle,includedAuthorCopies:terms.includedAuthorCopies,royaltyTerms:terms.royaltyTerms,
  deliverables:terms.customizedDeliverables,legalText:archive.approvedPayload.legalDocument?.text??'',
  editions:(project.editions??[]).map(e=>({id:e.id,format:e.format,language:e.language})),
  confirmed:Boolean(evidence?.contract?.source==='signed_agreement_staff_review'&&evidence.contract.id===request.id&&evidence.contract.revision===revision),
  alreadyHasContract:Boolean(evidence?.contract),
});
export async function readProductionScope(db,actor,requestId){
  permission(actor);assertAuthorized(actor,'bookstore:manage');
  return summary(await linkedProject(db.getDoc,requestId));
}
// Staff translates the signed text into explicit operational edition scope; no
// delivery, stock, payment, file approval, publication or royalty statement is asserted.
export async function confirmProductionScope(db,actor,requestId,input,clock=()=>new Date()){
  permission(actor);assertAuthorized(actor,'bookstore:manage');
  if(input?.confirmed!==true)throw fail('Confirm that every selected service and edition is covered by the signed agreement.');
  const excerpt=bounded(input.excerpt,4000);
  if(!excerpt||excerpt.length<20)throw fail('Copy the relevant signed clause (at least 20 characters).');
  if(!Array.isArray(input.editions)||input.editions.length<1||input.editions.length>30||
     !Array.isArray(input.manuscriptChecks)||input.manuscriptChecks.some(c=>!checks.includes(c))||new Set(input.manuscriptChecks).size!==input.manuscriptChecks.length)throw fail('Review the edition and manuscript services.');
  const at=new Date(clock()).toISOString();
  return db.runTransaction(async tx=>{
    const data=await linkedProject(tx.get,requestId);
    const {request,archive,terms,revision,project,binding,evidence}=data;
    if(input.agreementRevision!==revision)throw fail('The agreement has changed. Reload.');
    if(!archive.approvedPayload.legalDocument?.text?.includes(excerpt))throw fail('The cited clause must appear exactly in the signed document.');
    const existing=project.editions??[];
    if(!Array.isArray(existing)||existing.length>30)throw fail('Review the existing edition records.');
    const editions=[],newEditions=[];
    for(const row of input.editions){
      if(!row||!formats.includes(row.format)||!scopeFlags.every(flag=>typeof row[flag]==='boolean')||
         !Number.isSafeInteger(row.authorCopies)||row.authorCopies<0||row.authorCopies>100000||
         (row.format==='ebook'&&(row.print||row.authorCopies))||(row.authorCopies>0&&!row.print)||
         !scopeFlags.some(flag=>row[flag]))throw fail('Choose valid services and copy quantities for every edition.');
      let id,language;
      if(row.id){
        const edition=existing.find(e=>e.id===row.id);
        if(!validId(row.id)||!edition||edition.format!==row.format)throw fail('Edition does not belong to this book.');
        id=edition.id;language=bounded(edition.language,60);
      }else{
        language=bounded(row.language,60);
        if(!language)throw fail('Enter the edition language.');
        id='ED-'+sha256Hex(canonicalizeJson([project.id,row.format,normalized(language)])).slice(0,32);
        const same=existing.find(e=>e.id===id||(e.format===row.format&&normalized(e.language)===normalized(language)));
        if(same){if(same.id!==id)throw fail('Select the existing edition rather than creating a duplicate.');}
        else newEditions.push({id,format:row.format,language,isbnStatus:'not_recorded'});
      }
      if(!language||editions.some(e=>e.id===id))throw fail('An edition was duplicated or lacks a language.');
      editions.push({id,format:row.format,language,...Object.fromEntries(scopeFlags.map(flag=>[flag,row[flag]])),authorCopies:row.authorCopies});
    }
    if(editions.reduce((n,e)=>n+e.authorCopies,0)!==terms.includedAuthorCopies)throw fail('Allocated complimentary copies must exactly match the signed allowance.');
    const manuscriptChecks=[...input.manuscriptChecks].sort(),scopeDigest=sha256Hex(canonicalizeJson({editions:editions.slice().sort((a,b)=>a.id.localeCompare(b.id)),manuscriptChecks,excerpt}));
    if(evidence?.contract){
      const old=evidence.contract;
      if(old.source==='signed_agreement_staff_review'&&old.id===requestId&&old.revision===revision&&old.scopeDigest===scopeDigest)return summary(data);
      throw fail('Production scope already exists. Changes require separately authorized reconciliation or amendment.');
    }
    if((project.workflowRevision??null)!==(input.projectRevision??null))throw fail('Book project changed. Reload before confirming.');
    if(existing.some(e=>!editions.some(row=>row.id===e.id)))throw fail('Review every existing edition; do not silently omit an edition.');
    if(newEditions.length&&(evidence?.editions?.length??0)>0)throw fail('Reconcile existing production evidence before creating editions.');
    const contract={id:requestId,projectId:project.id,authorId:project.authorId,bookId:project.bookId,revision,executed:true,
      executedAt:binding.executedAt,amountMinor:binding.amountMinor,currency:'INR',payment:'required',paymentSource:binding.paymentSource,
      ...(binding.zohoEnvironment==='live'?{zohoEnvironment:'live',zohoAccountId:binding.zohoAccountId}:{}),
      source:'signed_agreement_staff_review',archiveId:archive.id,scopeDigest,scopeExcerpt:excerpt,scopeReviewedAt:at,scopeReviewedByUid:actor.uid,
      editions,manuscriptChecks,includedAuthorCopies:terms.includedAuthorCopies,royaltyTerms:terms.royaltyTerms};
    const nextEvidence={...(evidence??{}),state:evidence?.state??project.state,editions:evidence?.editions??[],contract};
    // Only create missing project edition metadata; actual ISBN and file approvals remain separate.
    const nextProject=newEditions.length?{...project,editions:[...existing,...newEditions],...(Number.isSafeInteger(project.workflowRevision)?{workflowRevision:project.workflowRevision+1,workflowUpdatedAt:at}:{}),updatedAt:at,updatedByUid:actor.uid}:project;
    if(newEditions.length)tx.set('projects/'+project.id,nextProject);
    tx.set('ppms_trusted_completion_evidence/'+project.id,nextEvidence);
    appendAuditEventInTransaction(tx,{collection:'commercial_audit_logs',entityType:'commercial',entityId:project.id,action:'agreement.production_scope_confirmed',actor,occurredAt:at,metadata:{agreementId:requestId,revision,scopeDigest,editionIds:editions.map(e=>e.id),includedAuthorCopies:terms.includedAuthorCopies}});
    return summary({...data,project:nextProject,evidence:nextEvidence});
  });
}
export async function readSignedCommercialTerms(read,project){
  const binding=await financeContract(read,project);
  if(!binding)return null;
  const evidence=await get(read,'ppms_trusted_completion_evidence/'+project.id);
  if(evidence?.contract&&(evidence.contract.id!==binding.id||evidence.contract.revision!==binding.revision||evidence.contract.authorId!==binding.authorId||evidence.contract.bookId!==binding.bookId||evidence.contract.amountMinor!==binding.amountMinor))throw fail('Production contract conflicts with the signed financial agreement.');
  const confirmed=evidence?.contract?.source==='signed_agreement_staff_review';
  return {agreementId:binding.id,includedAuthorCopies:binding.includedAuthorCopies,royaltyTerms:binding.royaltyTerms,
    productionScopeConfirmed:confirmed,editions:confirmed?evidence.contract.editions.map(e=>({format:e.format,language:e.language,authorCopies:e.authorCopies})):[]};
}
