import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPublishingRequestService} from '../publishing-requests/repository.mjs';
import {paidId,testAgreement,testCatalog,stagingPlanUid,checkTestTerms} from '../publishing-requests/paid-test-plan.mjs';
import {project,database} from '../foundation/shared-sandbox.mjs';
const uid='astralink09_author_1234567890123456';
const actor={uid,email:'demo@example.invalid',emailVerified:true,role:'customer'};
const config={stagingProjectId:project,productionProjectId:project,databaseId:database};
const env={ASTRALINK_BACKEND_MODE:'staging',RAZORPAY_TEST_AUTHOR_UID:uid,ASTRALINK_SANDBOX_UIDS:uid,ALLOW_LIVE_PAYMENTS:'false'};
const catalog=testCatalog();
const input={planId:paidId,planVersion:'1',authorName:'Synthetic Author',bookTitle:'भारत की कहानी',language:'Hindi',authorPhone:'0000000000',pageCount:100};
const opts={idempotencyKey:'stage-nine-test-request-001'};
function fixture(paidTestUid){
  const docs=new Map();
  const tx={get:async key=>({exists:docs.has(key),data:()=>docs.get(key)}),
    set:(key,data)=>docs.set(key,data),create:(key,data)=>{assert.ok(!docs.has(key));docs.set(key,data);}};
  const db={getDoc:tx.get,runTransaction:async fn=>fn(tx)};
  return {docs,service:createPublishingRequestService({db,planCatalog:catalog,paidTestUid})};
}
test('paid plan requires the staging sandbox, exact terms and designated author',async()=>{
  assert.equal(stagingPlanUid(config,env,catalog,testAgreement),uid);
  for(const change of [{ALLOW_LIVE_PAYMENTS:'true'},{ASTRALINK_BACKEND_MODE:'production'},{ASTRALINK_SANDBOX_UIDS:''}])
    assert.throws(()=>stagingPlanUid(config,{...env,...change},catalog,testAgreement));
  assert.throws(()=>stagingPlanUid({...config,databaseId:'(default)'},env,catalog,testAgreement));
  assert.throws(()=>stagingPlanUid(config,env,catalog,'other terms'));
  assert.throws(()=>stagingPlanUid(config,env,{[paidId]:{...catalog[paidId],basePricePaise:0}},testAgreement));
  for(const [allowed,who] of [[null,actor],[uid,{...actor,uid:'other'}]]){
    const {service,docs}=fixture(allowed);
    await assert.rejects(service.listWebsitePublishingPlans(who),{code:'PLAN_CATALOG_UNAVAILABLE'});
    await assert.rejects(service.createWebsitePublishingRequest(who,input,opts));
    assert.equal(docs.size,0);
  }
});
test('website request captures the agreed test terms and excludes commercial reporting',async()=>{
  const {service,docs}=fixture(uid);
  const {plans}=await service.listWebsitePublishingPlans(actor);
  assert.equal(plans[0].basePricePaise,100000);
  assert.equal(plans[0].testEnvironmentOnly,true);
  await assert.rejects(service.createWebsitePublishingRequest(actor,{...input,basePricePaise:0},opts));
  await service.createWebsitePublishingRequest(actor,input,opts);
  const doc=[...docs.values()].find(d=>d.selectedPlanSnapshot);
  assert.equal(doc.excludeFromCommercialReporting,true);
  assert.equal(doc.legalDraft.text,testAgreement);
  assert.equal(doc.agreedTotalPaise,100000);
  const terms=doc.agreementTerms;
  assert.equal(terms.includedAuthorCopies,5);
  assert.deepEqual(terms.flexiblePaymentSchedule.installments.map(x=>x.amountPaise),[30000,70000]);
  checkTestTerms(doc.selectedPlanSnapshot,terms,doc.legalDraft.text);
  for(const change of [{includedAuthorCopies:4},{agreedTotalPaise:0},{flexiblePaymentSchedule:{mode:'full'}}])
    assert.throws(()=>checkTestTerms(doc.selectedPlanSnapshot,{...terms,...change}),{code:'TEST_TERMS_CHANGED'});
  assert.throws(()=>checkTestTerms(doc.selectedPlanSnapshot,terms,'changed'));
});
