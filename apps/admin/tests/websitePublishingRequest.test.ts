import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createPublishingRequestService} from '../server/publishing-requests/repository.mjs';
import {TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog} from './fixtures/publishing-plan-catalog.mjs';
const customer={uid:'website-customer',role:'customer',email:'writer@example.test',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
const code=(c:string)=>(e:{code?:string})=>e.code===c;
const input={planId:'elite_v1',planVersion:'1',authorName:'Writer',authorPhone:'9999999999',bookTitle:'Website fixture',language:'Hindi',pageCount:120,requirements:'Review'};
test('website request is customer-scoped, versioned, authoritative and replay safe',async()=>{
 const db=createTransactionalFirestoreAdapter(),service=createPublishingRequestService({db,planCatalog});
 assert.equal((await service.listWebsitePublishingPlans(customer)).plans.length,2);
 await assert.rejects(()=>service.listWebsitePublishingPlans({...customer,emailVerified:false}),code('EMAIL_NOT_VERIFIED'));
 await assert.rejects(()=>service.createWebsitePublishingRequest(customer,{...input,source:'offline'},{idempotencyKey:'website'}),code('VALIDATION_ERROR'));
 await assert.rejects(()=>service.createWebsitePublishingRequest(customer,{...input,planVersion:'2'},{idempotencyKey:'website'}),code('PLAN_VERSION_STALE'));
 await assert.rejects(()=>service.createPublishingRequest(customer,{...input,authorEmail:customer.email,source:'online_request'},{idempotencyKey:'generic'}),code('FORBIDDEN'));
 const first=await service.createWebsitePublishingRequest(customer,input,{idempotencyKey:'website'});
 const replay=await service.createWebsitePublishingRequest(customer,input,{idempotencyKey:'website'});
 assert.equal(first.created,true);assert.equal(replay.created,false);assert.equal(first.request.id,replay.request.id);
 const stored=(await db.getDoc('publishing_requests/'+first.request.id)).data();
 assert.equal(stored.source,'online_request');assert.equal(stored.authorUid,customer.uid);assert.equal(stored.authorEmail,customer.email);assert.equal(stored.agreedTotalPaise,planCatalog.elite_v1.basePricePaise);
 assert.equal(stored.paymentReady,false);assert.equal((await db.getDoc('author_accounts/'+customer.uid)).exists,false);
 assert.equal((await service.listMyAgreementRequests(customer)).requests[0].status,'received');
 assert.equal((await service.listMyAgreementRequests({...customer,uid:'another'})).requests.length,0);
});

test('website draft submits distinct customization threads without approving or unlocking payment',async()=>{
 const db=createTransactionalFirestoreAdapter(),service=createPublishingRequestService({db,planCatalog});
 const details={...input,bookTitle:'Four block fixture',planCustomizationComment:'Additional author copies',agreementCustomizationComment:'Clarify royalty schedule',manuscriptSummary:'Language: Hindi · Pen name: Test Writer'};
 const first=await service.createWebsitePublishingRequest(customer,details,{idempotencyKey:'four-block'});
 const stored=(await db.getDoc('publishing_requests/'+first.request.id)).data();
 assert.equal(stored.planCustomizationThread[0].body,details.planCustomizationComment);
 assert.equal(stored.agreementCustomizationThread[0].body,details.agreementCustomizationComment);
 assert.equal(stored.manuscriptSummary,details.manuscriptSummary);
 assert.equal(stored.approvedRevision,null);assert.equal(stored.agreementExecuted,false);assert.equal(stored.paymentReady,false);
 const replay=await service.createWebsitePublishingRequest(customer,details,{idempotencyKey:'four-block'});assert.equal(replay.request.id,first.request.id);
 await assert.rejects(()=>service.createWebsitePublishingRequest(customer,{...details,agreementCustomizationComment:'x'.repeat(2001)},{idempotencyKey:'bad-comment'}),code('VALIDATION_ERROR'));
});

import {projectAgreementProgress} from '../server/publishing-requests/agreement-progress.mjs';
test('agreement milestones fail closed for missing, partial or stale signatures',()=>{
 const hash='sha256:'+'a'.repeat(64);
 const doc={agreementExecuted:true,executionMethod:'first_party_electronic_acceptance',executionVerificationId:'ARC1',executionArchiveId:'ARC1',executedAgreementRef:'AGR1-R1',approvedRevision:1,approvedCanonicalSha256:hash,canonicalAgreementSha256:hash,firstPartyAuthorSignature:{uid:'author',approvedRevision:1,approvedCanonicalSha256:hash},firstPartyPublisherSignature:{uid:'publisher',approvedRevision:1,approvedCanonicalSha256:hash}};
 assert.deepEqual(projectAgreementProgress(doc,'completed'),{milestone:'signed',executionVerified:true,executionRef:'AGR1-R1'});
 for(const bad of [{executionVerificationId:null},{firstPartyPublisherSignature:null},{canonicalAgreementSha256:'sha256:'+'b'.repeat(64)},{firstPartyAuthorSignature:{...doc.firstPartyAuthorSignature,approvedRevision:0}},{firstPartyPublisherSignature:{...doc.firstPartyPublisherSignature,uid:'author'}}])assert.deepEqual(projectAgreementProgress({...doc,...bad},'completed'),{milestone:'verification_required',executionVerified:false});
 assert.deepEqual(projectAgreementProgress({...doc,firstPartyPublisherSignature:null},'ready'),{milestone:'signing',executionVerified:false,awaitingParty:'publisher'});
 assert.deepEqual(projectAgreementProgress(doc,'changes_requested'),{milestone:'review',executionVerified:false});
 assert.deepEqual(projectAgreementProgress(doc,'closed'),{milestone:'closed',executionVerified:false});
});

test('website intake stores bounded pen name and billing address without accepting GSTIN or activation fields',async()=>{
 const db=createTransactionalFirestoreAdapter(),service=createPublishingRequestService({db,planCatalog});
 const details={...input,bookTitle:'Billing fixture',penName:' Test Writer ',billingAddress:' Test address, Jaipur '};
 const first=await service.createWebsitePublishingRequest(customer,details,{idempotencyKey:'billing-fields'});
 const stored=(await db.getDoc('publishing_requests/'+first.request.id)).data();
 assert.equal(stored.penName,'Test Writer');assert.equal(stored.billingAddress,'Test address, Jaipur');assert.equal(stored.paymentReady,false);
 assert.equal((await service.createWebsitePublishingRequest(customer,details,{idempotencyKey:'billing-fields'})).request.id,first.request.id);
 for(const invalid of [{penName:'x'.repeat(121)},{billingAddress:'x'.repeat(401)},{billingAddress:123},{gstin:'TEST'},{paymentReady:true}])
  await assert.rejects(()=>service.createWebsitePublishingRequest(customer,{...details,...invalid},{idempotencyKey:'bad-billing'}),code('VALIDATION_ERROR'));
 const other=await service.listMyAgreementRequests({...customer,uid:'another'});
 assert.equal(other.requests.length,0);
 const status=(await service.listMyAgreementRequests(customer)).requests[0];
 assert.equal(Object.hasOwn(status,'billingAddress'),false);
});

test('website plans include sanitized live Annexure B and publisher details from agreement_settings/default',async()=>{
 const db=createTransactionalFirestoreAdapter(),service=createPublishingRequestService({db,planCatalog});
 await db.runTransaction(async tx=>{
  tx.set('agreement_settings/default',{
   publisherName:'Astralink Publishing',
   registeredAddress:'42 MI Road, Jaipur',
   gstin:'08AABCA1234F1Z5',
   publisherEmail:'publishing@astralink.in',
   publisherPhone:'+91 98290 00000',
   publisherWebsite:'astralink.in',
   jurisdiction:'Jaipur, Rajasthan',
   adminSignatureDataUrl:'data:image/png;base64,SECRET_SIGNATURE',
   updatedByUid:'private-admin-uid',
   defaultTermsVersion:4,
   defaultTermsSections:[{id:'clause-1',heading:'1. Rights',body:'Author retains 100% copyright.'}],
  });
 });
 const res=await service.listWebsitePublishingPlans(customer);
 assert.equal(res.agreementTemplate?.publisherName,'Astralink Publishing');
 assert.equal(res.agreementTemplate?.gstin,'08AABCA1234F1Z5');
 assert.equal(res.agreementTemplate?.termsVersion,4);
 assert.equal(res.agreementTemplate?.termsSections[0]?.body,'Author retains 100% copyright.');
 assert.equal(Object.hasOwn(res.agreementTemplate,'adminSignatureDataUrl'),false);
 assert.equal(Object.hasOwn(res.agreementTemplate,'updatedByUid'),false);
});

