import { commercialPaymentAllowsReadiness } from '../server/commercial/readiness.mjs';
import { createBookProductionService } from '../server/ppms/bookProduction.mjs';
import { createPrivateFileService } from '../server/submissions/private-files.mjs';
import { createSubmissionService } from '../server/submissions/repository.mjs';
import { createProjectWorkflow } from '../server/ppms/workflow.mjs';
import { createPublishingRequestApiHandler } from '../server/publishing-requests/apiHandler.mjs';
import { resolveVerifiedActorFromRequest } from '../server/foundation/auth.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createPublishingRequestService } from '../server/publishing-requests/repository.mjs';
import { TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog } from './fixtures/publishing-plan-catalog.mjs';
import { createCentralIdentityService } from '../server/author-identity/repository.mjs';
import { createAgreementPaymentService } from '../server/commercial/agreement-payments.mjs';
import { createCrmService } from '../server/crm/repository.mjs';
import { createFinanceService } from '../server/commercial/finance.mjs';
import { saveRoyalty } from '../server/author-identity/royalty-writes.mjs';
import { isProjectLiveForRoyalties } from '../src/features/royalties/royaltyModel.ts';

const NOW='2026-12-08T12:00:00.000Z';
const admin={uid:'asm-admin',role:'admin',email:'admin@example.com',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};

import {createRazorpaySandbox} from '../server/commercial/razorpay-sandbox.mjs';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {createCommercialRoutes} from '../server/commercial/apiHandler.mjs';

import {testCatalog,paidId,testAgreement} from '../server/publishing-requests/paid-test-plan.mjs';
async function signedWebsiteRequest(paid=false,staged=false) {
 const linked={uid:'website-writer',role:'customer',email:'writer@example.test',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
 const outsider={...linked,uid:'other-writer',email:'other@example.test'};
 const db=createTransactionalFirestoreAdapter();
 const internalTestPlan={enabled:true,environment:'test',env:{},allowedEmails:[linked.email]};
 const clock=()=>new Date(NOW);
 const objects=new Map<string,Buffer>();
 const privateStorage={async putImmutable(key:string,bytes:Buffer,_mime:string,_sha:string){const old=objects.get(key);if(old&&!old.equals(bytes))throw Error('immutable');objects.set(key,Buffer.from(bytes));return '1';},async get(key:string,_generation:string){const bytes=objects.get(key);if(!bytes)throw Error('missing');return Buffer.from(bytes);}};
 const deps={db,clock,internalTestPlan,privateStorage,planCatalog:staged?testCatalog():planCatalog,firstPartySigningEnabled:true,
   ...(staged?{paidTestUid:linked.uid,agreementPdfRenderer:async()=>Buffer.from('%PDF-1.7\n'+'synthetic '.repeat(20)+'%%EOF')}:{})};
 const service=createPublishingRequestService(deps);
 const identity=createCentralIdentityService(deps);
 const payments=createAgreementPaymentService({...deps,finance:createFinanceService(deps)});

 // Website plan selection and duplicate submission.
 const input={planId:staged?paidId:paid?'infinity_v1':'internal_test_v1',planVersion:paid?'1':'1.0.0',authorName:'Writer',authorPhone:'9999999999',bookTitle:'First book',language:'Hindi',pageCount:120};
 if(!paid) await assert.rejects(()=>service.createWebsitePublishingRequest(outsider,input,{idempotencyKey:'outsider-create'}),{code:'VALIDATION_ERROR'});
 const auth={verifyIdToken:async()=>({...linked,exp:Math.floor(Date.now()/1000)+3600})};
 const headers={authorization:'Bearer synthetic','idempotency-key':'test-book-create'};
 const website=createPublishingRequestApiHandler({...deps,auth});
 const catalogue=await website({headers,url:'/api/v1/website-publishing-plans'});
 assert.equal(catalogue.status,200);
 assert.ok(catalogue.body.plans.some(plan=>plan.planId===input.planId && plan.basePricePaise===(staged?100000:paid?1850000:0)));
 const submit=()=>website({headers,url:'/api/v1/website-publishing-requests',method:'POST',body:input});
 const receipt=await submit();
 assert.equal(receipt.status,201);
 const {request}=receipt.body;
 assert.equal((await submit()).body.request.id,request.id);

 // Staff preparation and account-holder invitation acceptance.
 const prepared=await createCrmService(deps).prepareAgreementAuthor(admin,request.id,{expectedRevision:request.revision});
 const invite=await identity.issueAuthorInvitation(admin,prepared.authorId,{}, {idempotencyKey:'test-book-invite'});
 await identity.acceptAuthorInvitation(linked,{invitationId:invite.invitation.id,invitationToken:invite.invitationToken},{idempotencyKey:'test-book-link'});
 const current=(await db.getDoc('publishing_requests/'+request.id)).data();
 const reviewed=await service.updatePublishingRequestReview(admin,request.id,{expectedRevision:current.revision,stage:'consultation'});
 const legalText=staged?testAgreement:'This is a synthetic test document for electronic acceptance. The approved commercial terms remain binding for the isolated test only.';
 const draft=await service.saveLegalDraft(admin,reviewed.id,{text:legalText,expectedRevision:reviewed.revision,expectedDraftVersion:staged?1:0});
 const approval={expectedRevision:reviewed.revision,expectedDraftVersion:draft.legalDraft.version,sendForSignature:true,executionMode:'first_party',legalText,publisherSignature:{typedName:'Publisher Admin',consent:true,consentVersion:'1.0.0'}};
 const approved=await service.approveAgreementRevision(admin,reviewed.id,approval);
 assert.equal(approved.approvedSignatureOrder,"publisher_first");
 const view=await service.getAgreementReview(linked,reviewed.id);
 await assert.rejects(()=>payments.settleZeroDueTest(linked,request.id));
 assert.equal((await db.listCollection('projects')).length,0);

 // Only the approved revision can be signed and settled.
 const signature={expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName:'Writer',consent:true,consentVersion:'1.0.0',acceptReview:true};
 const executed=await service.recordAuthorSignature(linked,reviewed.id,signature);
 assert.equal(executed.executed,true);
 assert.equal(executed.pdfAvailable,true);
 const status=await website({headers,url:'/api/v1/my-agreement-requests'});
 assert.equal(status.body.requests[0].progress.executionVerified,true);
 return {auth,clock,db,deps,headers,identity,input,internalTestPlan,linked,outsider,payments,request};
}

test('website intake through ₹0 activation, proof approval and isolated publication', async () => {
 const {auth,clock,db,deps,headers,identity,input,internalTestPlan,linked,outsider,payments,request}=await signedWebsiteRequest();
 assert.equal((await payments.summary(linked,request.id)).canSettleZeroDueTest,true);
 await assert.rejects(()=>identity.getAuthorPortalWorkspace(linked),{code:'FORBIDDEN'});
 const settlement=await payments.settleZeroDueTest(linked,request.id);
 assert.equal(settlement.settled,true);
 assert.equal((await payments.settleZeroDueTest(linked,request.id)).replayed,true);
 assert.equal(settlement.excludeFromCommercialReporting,true);
 assert.equal((await db.listCollection('projects')).length,1);

 // Resolve the role from persisted identity records after sign-in.
 const nextSession=createCentralIdentityService(deps);
 const actor=await resolveVerifiedActorFromRequest({db,headers,auth});
 assert.equal(actor.role,"author");
 const workspace=await nextSession.getAuthorPortalWorkspace(actor);
 assert.deepEqual(workspace.projects.map(project=>project.id),[settlement.projectId]);
 assert.equal(workspace.projects[0].title,input.bookTitle);
 assert.equal(workspace.projects[0].isInternalTestRecord,true);
 await assert.rejects(()=>nextSession.getAuthorPortalWorkspace(outsider),{code:'FORBIDDEN'});

 // Author submits, editorial staff approve and the author reads back the milestone.
 const workflow=createProjectWorkflow(deps);
 const submissions=createSubmissionService({db,clock,onApproved:workflow.onApproved});
 const id=settlement.projectId;
 const manuscript=await submissions.submit(actor,id,'manuscript',{fileName:'first.txt',externalUrl:'https://drive.google.com/file/d/synthetic'},'upload-first');
 assert.equal(manuscript.workflowStatus,'pending_review');
 await submissions.review(admin,id,'manuscript',manuscript.id,{expectedRevision:1,status:'under_review'},'review-first');
 await submissions.review(admin,id,'manuscript',manuscript.id,{expectedRevision:2,status:'approved',externalLinkVerified:true},'approve-first');
 const refreshed=await nextSession.getAuthorPortalWorkspace(actor);
 assert.equal(refreshed.projects[0].finalManuscriptId,manuscript.id);
 assert.equal(refreshed.projects[0].milestones.find(step=>step.id==='manuscript_review')?.state,'approved');

 const files=createPrivateFileService(deps);
 const production=createBookProductionService(deps);
 const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 async function upload(category:string,key:string,bytes=pdf) {
   const name=key+(bytes===png?'.png':'.pdf');
   const reserved=await files.reserve(admin,id,{name,size:bytes.length,category},key+'-reserve');
   const file=await files.upload(admin,id,reserved.id,bytes);
   await files.review(admin,id,file.id,{status:'approved',expectedRevision:file.revision},key+'-clear');
   return file.id;
 }
 async function advance(milestone:string, fileId?:string, decision='approved', who=admin) {
   const project=(await db.getDoc('projects/'+id)).data();
   return workflow.update(who,id,'advance',{milestone,decision,expectedRevision:project.workflowRevision,
     ...(fileId?{fileId}:{})},milestone+'-'+decision+'-'+who.uid);
 }
 const publishStep=(step:string)=>production.updatePublishing(admin,id,{action:'update_step',step,completed:true},step);
 await advance('editing');
 await advance('proofreading');
 await advance('interior_layout',await upload('design','layout'));
 await advance('cover_design',await upload('design','cover'));
 const initial=await production.getState(actor,id);
 for (const part of initial.draftParts) {
   const fileId=await upload('book_draft',part.id);
   await production.updateDraftParts(admin,id,{action:'attach_file',partId:part.id,fileId,sendImmediately:true},'send-'+part.id);
   await production.decideDraftPart(actor,id,part.id,{decision:'approved',version:1,fileId},'approve-'+part.id);
 }
 const cover=await upload('cover_sample','cover-a',png);
 await production.updateCover(admin,id,{action:'upload_sample',slot:'option_1',fileId:cover},'option-a');
 await production.updateCover(admin,id,{action:'upload_sample',slot:'option_2',fileId:await upload('cover_sample','cover-b',png)},'option-b');
 await production.updateCover(admin,id,{action:'send_samples'},'share-options');
 await production.updateCover(actor,id,{action:'author_response',responseAction:'approve',selectedSlot:'option_1',version:1,fileId:cover},'select-cover');
 const proof=await upload('proof','book-proof');
 await assert.rejects(advance('author_proof',proof,'awaiting_author'),{code:'EVIDENCE_REQUIRED'});
 const editions=refreshed.projects[0].editions;
 assert.equal(editions.length,2);
 for (const [index,edition] of editions.entries()) {
   const editionId=edition.id;
   await production.updateIsbn(admin,id,{action:'mark_applied',editionId,referenceNumber:'TEST-'+index},'apply-'+index);
   const allotmentFileId=await upload('isbn_allotment','allotment-'+index);
   await production.updateIsbn(admin,id,{action:'record_received',editionId,allotmentFileId,
     isbnNumber:['9789312345672','9789312345689'][index]},'receive-'+index);
 }
 await advance('author_proof',proof,'awaiting_author');
 await assert.rejects(advance('author_proof',proof),{code:'EVIDENCE_REQUIRED'});
 await assert.rejects(publishStep('published'),{code:'PRODUCTION_CONFLICT'});
 await advance('author_proof',proof,'approved',actor);
 await advance('final_files',await upload('production','final'));
 // The commercial release gate must still reject the test receipt.
 const evidence=(await db.getDoc('ppms_trusted_completion_evidence/'+id)).data();
 const plan=(await db.getDoc('project_payment_plans/'+id)).data();
 assert.equal(commercialPaymentAllowsReadiness(evidence,plan),false);
 const ready={action:'update_step',step:'ready_for_printing',completed:true};
 for (const options of [{enabled:false,environment:'test'}, {enabled:true,environment:'production'}]) {
   const blocked=createBookProductionService({...deps,internalTestPlan:{...options,env:{}}});
   await assert.rejects(blocked.updatePublishing(admin,id,ready,'blocked-print'),{code:'EVIDENCE_REQUIRED'});
 }
 const configPath='system_config/internal_test_plan';
 await db.runTransaction(async tx=>tx.set(configPath,{enabled:false}));
 await assert.rejects(publishStep('ready_for_printing'),{code:'EVIDENCE_REQUIRED'});
 await db.runTransaction(async tx=>tx.set(configPath,{enabled:true}));
 const receiptPath='zero_due_test_settlements/'+settlement.settlementId;
 const stored=(await db.getDoc(receiptPath)).data();
 await db.runTransaction(async tx=>tx.set(receiptPath,{...stored,agreementRevision:'wrong'}));
 await assert.rejects(advance('print_readiness'),{code:'EVIDENCE_REQUIRED'});
 await db.runTransaction(async tx=>tx.set(receiptPath,stored));
 await advance('print_readiness');
 await publishStep('ready_for_printing');
 await assert.rejects(publishStep('published'),{code:'PRODUCTION_CONFLICT'});
 await publishStep('printing_completed');
 await advance('publication_readiness');
 await publishStep('published');
 const reloaded=createBookProductionService(deps);
 await assert.rejects(reloaded.getState(outsider,id),{code:'FORBIDDEN'});
 const published=await reloaded.getState(actor,id);
 assert.ok(published.publishing.publishedAt);
 assert.equal(published.publishing.isInternalTestRecord,true);
 const withLink=await production.updatePublishing(admin,id,{
   action:'save_platform_link',platform:'amazon',url:'https://www.amazon.in/dp/1234567890',
 },'test-listing');
 assert.ok(withLink.publishing.availableOnlineAt);
 assert.ok(withLink.publishing.publishedAt);
 assert.equal(withLink.publishing.isInternalTestRecord,true);
 assert.equal(withLink.publishing.excludeFromCommercialReporting,true);
 const savedProject=(await db.getDoc('projects/'+id)).data();
 assert.ok(savedProject.publishedAt);
 assert.equal(isProjectLiveForRoyalties(savedProject),true);
 const royaltyResult=await saveRoyalty({
   db,
   actor:admin,
   authorId:savedProject.authorId,
   nowMs:Date.parse(NOW),
   body:{
     action:'create',
     expected:[],
     input:{
       proposedId:'DEMO-ROY-001',
       projectId:id,
       editionId:editions[0].id,
       period:'2026-12',
       channel:'Amazon India',
       reportRef:'TEST-REPORT-01',
       paperbackQty:2,
       paperbackRate:5000,
       ebookQty:0,
       ebookRate:0,
       reviewed:true,
       publishToAuthor:true,
     },
   },
 });
 assert.equal(royaltyResult.statements.length,1);
 assert.equal(royaltyResult.statements[0].isInternalTestRecord,true);
 assert.equal(royaltyResult.statements[0].excludeFromCommercialReporting,true);
 await publishStep('published');
 const notices=await production.listNotifications(actor);
 const publishedNotices=notices.items.filter(item=>item.eventType==='book_published');
 assert.equal(publishedNotices.length,1);
 assert.equal(publishedNotices[0].title,'Test publication complete');
 assert.deepEqual((await db.getDoc('project_payment_plans/'+id)).data(),plan);
 const authorWorkspace=await nextSession.getAuthorPortalWorkspace(actor);
 assert.equal(authorWorkspace.projects[0].progress,100);
 assert.ok(authorWorkspace.projects[0].publishedAt);
 assert.equal(authorWorkspace.royalties.length,1);
 assert.equal(authorWorkspace.royalties[0].id,'DEMO-ROY-001');
 assert.equal(authorWorkspace.royalties[0].isInternalTestRecord,true);
});

for(const staged of [false,true]) test('signed website plan through two Razorpay installments and isolated staging author login '+(staged?'₹300 + ₹700':'standard'),async()=>{
 const total=staged?100000:1_850_000,first=staged?30000:500_000;
 const {db,deps,headers,auth,identity,linked,outsider,request}=await signedWebsiteRequest(true,staged);
 const secret='synthetic-razorpay-test-webhook';
 const env={ASTRALINK_BACKEND_MODE:'staging',RAZORPAY_TEST_ENABLED:'true',RAZORPAY_TEST_AUTHOR_UID:linked.uid,
   RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_fixture',key_secret:'fixture'}),
   RAZORPAY_TEST_INVOICE_ID:'inv_old',RAZORPAY_TEST_TOTAL_PAISE:'1000000',RAZORPAY_TEST_WEBHOOK_SECRET:secret};
 let posts=0,paid=0,notes={};
 function invoice(){return {id:'inv_new',type:'invoice',amount:total,amount_paid:paid,amount_due:total-paid,
   currency:'INR',status:paid===0?'issued':paid===total?'paid':'partially_paid',short_url:'https://rzp.io/rzp/test',notes};}
 const provider=async(url:string,options:any)=>{
   if(options.method==='POST'){
     posts++;
     const input=JSON.parse(options.body);
     assert.equal(input.line_items[0].amount,total);
     assert.equal(input.sms_notify,false);
     assert.equal(input.email_notify,false);
     assert.equal(options.body.includes(linked.email),false);
     notes=input.notes;
   }else assert.ok(url.endsWith('/inv_new'));
   return Response.json(invoice());
 };
 const receiver=createRazorpaySandbox(db,env,provider);
 const service=createAgreementPaymentService({...deps,razorpaySandbox:createRazorpaySandbox(db,env,provider)});
 const info=()=>service.summary(linked,request.id);
 const routes=createCommercialRoutes({...deps,auth,razorpaySandbox:receiver});
 const {agreementRevision,razorpayTestAction}=await info();
 const post=async (body:object)=>{
   const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method:'POST',headers:{...headers,'content-type':'application/json'}});
   let status=0;
   const url=new URL('https://fixture.invalid/api/v1/publishing-requests/'+request.id+'/razorpay-test-checkout');
   assert.equal(await routes(req,url,(code:number)=>{status=code;}),true);
   return status;
 };
 assert.equal(await post({agreementRevision,action:'create',amount:0}),400);
 assert.equal(razorpayTestAction,'create');
 const submit=(action:string)=>service.checkoutTest(linked,request.id,{agreementRevision,action});
 await assert.rejects(service.checkoutTest(outsider,request.id,{agreementRevision,action:'create'}));
 await assert.rejects(service.checkoutTest(linked,request.id,{agreementRevision,action:'create',amount:1}));
 await assert.rejects(service.checkoutTest(linked,request.id,{agreementRevision:'stale',action:'create'}));
 assert.equal(posts,0);
 const attempts=await Promise.all([post({agreementRevision,action:'create'}),post({agreementRevision,action:'create'})]);
 assert.ok(attempts.includes(200));
 await submit('create');
 assert.equal(posts,1);
 assert.equal((await info()).razorpayTestBalance.checkoutUrl,invoice().short_url);
 const send=async()=>{
   const raw=Buffer.from(JSON.stringify({entity:'event',event:'invoice.'+invoice().status,payload:{invoice:{entity:invoice()}}}));
   await receiver.receive(raw,{'x-razorpay-event-id':'evt_'+paid,'x-razorpay-signature':createHmac('sha256',secret).update(raw).digest('hex')});
 };
 paid=first;
 await send();
 assert.equal((await info()).razorpayTestBalance.outstandingPaise,total-first);
 await assert.rejects(submit('activate'));
 await assert.rejects(identity.getAuthorPortalWorkspace(linked));
 paid=total;
 await submit('refresh');
 assert.equal((await info()).razorpayTestAction,'refresh');
 await assert.rejects(submit('activate'),/signed full payment/);
 await send();await send();
 assert.equal((await info()).razorpayTestAction,'activate');
 await Promise.all([submit('activate'),submit('activate')]);
 assert.equal((await db.listCollection('projects')).length,1);
 assert.equal((await db.listCollection('payment_records')).length,0);
 assert.equal((await db.listCollection('razorpay_test_events')).length,2);
 const actor=await resolveVerifiedActorFromRequest({db,headers,auth});
 assert.equal(actor.role,'author');
 const workspace=await identity.getAuthorPortalWorkspace(actor);
 const signed=(await db.getDoc('publishing_requests/'+request.id)).data();
 assert.ok(signed.executedAgreementRef);
 assert.ok(workspace.author.executedAgreementIds.includes(signed.executedAgreementRef));
 assert.equal((await info()).razorpayTestAction,'active');
 assert.equal(workspace.projects.length,1);
 assert.equal(workspace.projects[0].isInternalTestRecord,true);
 assert.equal(workspace.projects[0].title,'First book');
 await assert.rejects(identity.getAuthorPortalWorkspace(outsider));
});

test('uncertain invoice creation blocks another charge and leaves the author linked',async()=>{
 const {db,deps,linked,request}=await signedWebsiteRequest(true);
 const env={ASTRALINK_BACKEND_MODE:'staging',RAZORPAY_TEST_ENABLED:'true',RAZORPAY_TEST_AUTHOR_UID:linked.uid,
   RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_fixture',key_secret:'fixture'}),
   RAZORPAY_TEST_INVOICE_ID:'inv_old',RAZORPAY_TEST_TOTAL_PAISE:'1000000',RAZORPAY_TEST_WEBHOOK_SECRET:'synthetic-razorpay-test-webhook'};
 let calls=0;
 const service=()=>createAgreementPaymentService({...deps,razorpaySandbox:createRazorpaySandbox(db,env,async()=>{
   calls++;throw Error('timeout');
 })});
 const {agreementRevision}=await service().summary(linked,request.id);
 const attempt=()=>service().checkoutTest(linked,request.id,{agreementRevision,action:'create'});
 await assert.rejects(attempt(),/timeout/);
 await assert.rejects(attempt(),/pending review/);
 assert.equal(calls,1);
 assert.equal((await service().summary(linked,request.id)).razorpayTestAction,'review');
 assert.equal((await db.getDoc('author_accounts/'+linked.uid)).data().status,'linked');
 assert.equal((await db.listCollection('projects')).length,0);
});

import {reserveAgreementFinanceProject,requireVerifiedFinancePromotion} from '../server/commercial/agreement-binding.mjs';
import {livePaymentLinks} from '../server/commercial/razorpay-links.mjs';
test('hosted Razorpay link and finance-verified instalments use signed terms, not browser amounts',async t=>{
 const {db,deps,linked,outsider,request}=await signedWebsiteRequest(true);
 const expectedRevision=(await db.getDoc('publishing_requests/'+request.id)).data().revision;
 const {projectId}=await reserveAgreementFinanceProject(db,admin,request.id,{expectedRevision});
 const env={NODE_ENV:'production',ASTRALINK_BACKEND_MODE:'production',ALLOW_LIVE_PAYMENTS:'true',
   RAZORPAY_LIVE_KEY_ID:'rzp_live_fixture',RAZORPAY_LIVE_KEY_SECRET:'synthetic'};
 assert.equal(livePaymentLinks({...env,ASTRALINK_BACKEND_MODE:'staging'},{}),null);
 assert.equal(livePaymentLinks(env,{razorpaySandbox:{}}),null);
 const link={reference_id:'',amount:1850000,amount_paid:0,currency:'INR',id:'plink_fixture',order_id:'order_fixture',
   status:'created',expire_by:0,short_url:'https://rzp.io/i/example'};
 let order='order_wrong';
 t.mock.method(globalThis,'fetch',async(url:string)=>{
   if(url.includes('/payment_links/'))return Response.json({payment_links:[link]});
   const id=url.split('/').pop();
   return Response.json({id,order_id:order,currency:'INR',status:'captured',captured:true,amount_refunded:0,amount:id==='pay_first'?500000:1350000});
 });
 const previous=process.env;
 process.env=env;
 let payments;
 try{payments=createAgreementPaymentService({...deps,finance:createFinanceService(deps)});}finally{process.env=previous;}
 const {agreementRevision}=await payments.summary(admin,request.id);
 const ready=await payments.prepare(admin,request.id,{agreementRevision},'prepare-payment');
 link.reference_id=ready.razorpayLink.reference;
 assert.equal((await payments.summary(linked,request.id)).razorpayLink.checkoutUrl,link.short_url);
 await assert.rejects(payments.summary(outsider,request.id));
 link.short_url='https://rzp.io.example.org/i/fake';
 assert.equal((await payments.summary(linked,request.id)).razorpayLink,undefined);
 link.short_url='https://rzp.io/i/example';
 link.amount_paid=500000;link.status='partially_paid';
 const verify=(actor:any,paymentId:string,key:string)=>payments.verifyLinkPayment(actor,request.id,{agreementRevision,paymentId},key);
 assert.equal((await payments.summary(linked,request.id)).razorpayLink.awaitingConfirmation,true);
 await assert.rejects(verify(linked,'pay_first','denied-actor'));
 await assert.rejects(verify(admin,'pay_first','wrong-order'));
 order=link.order_id;
 assert.equal((await verify(admin,'pay_first','first-installment')).outstandingPaise,1350000);
 const project=(await db.getDoc('projects/'+projectId)).data();
 await assert.rejects(requireVerifiedFinancePromotion(db.getDoc,project,request.id));
 link.amount_paid=link.amount;link.status='paid';
 await assert.rejects(verify(admin,'pay_first','duplicate-payment'));
 assert.equal((await verify(admin,'pay_second','second-installment')).status,'settled');
 assert.equal((await payments.summary(linked,request.id)).razorpayLink,undefined);
 await requireVerifiedFinancePromotion(db.getDoc,project,request.id);
 assert.equal((await db.listCollection('payment_records')).length,2);
});
