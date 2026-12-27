import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparisonVersions,commercialComparison,legalLineDiff} from '../src/features/commercial/components/agreementRevisionComparison.ts';
import type {PublishingRequestDocumentV1,AgreementRevisionSnapshotV1,AgreementTermsV1} from '../src/backend/contracts.ts';

const terms={standardTermsRef:'T1',additionalServices:[],negotiatedDiscountPaise:0,customizedDeliverables:['Cover'],includedAuthorCopies:5,royaltyTerms:'75%',publishingTimeline:'30 days',specialConditions:'',flexiblePaymentSchedule:{mode:'full',summary:'Full',installments:[]},agreedTotalPaise:10000,currency:'INR',updatedAt:'2026-12-08',updatedByUid:'admin',updatedByName:'Admin'} satisfies AgreementTermsV1;
const old={revision:2,at:'2026-12-07',actorUid:'admin',actorName:'Admin',summary:'Approved',stage:'awaiting_signature',agreedTotalPaise:10000,approved:true,approvedCanonicalSha256:'old',approvedLegalText:'Clause A\nClause B',terms} satisfies AgreementRevisionSnapshotV1;
const request={id:'R1',revision:4,stage:'revised_agreement',agreementExecuted:false,approvedCanonicalSha256:null,approvedLegalText:null,legalDraft:{text:'Clause A\nClause C',version:2,updatedAt:'2026-12-08',updatedByUid:'admin'},selectedPlanSnapshot:{planId:'new',planName:'New plan',version:'2',basePricePaise:20000},agreementTerms:{...terms,royaltyTerms:'80%',agreedTotalPaise:20000},agreedTotalPaise:20000,updatedAt:'2026-12-08',agreementRevisions:[old]} as PublishingRequestDocumentV1;
test('comparison uses actual captured history and never substitutes current plan for missing history',()=>{
 const [current,history]=comparisonVersions(request);
 assert.equal(history.plan,null);
 assert.equal(history.legalText,'Clause A\nClause B');
 assert.equal(current.legalSource,'saved_draft');
 const changes=commercialComparison(history,current);
 assert.equal(changes.find(r=>r.label==='Publishing plan')?.state,'unknown');
 assert.equal(changes.find(r=>r.label==='Royalty terms')?.state,'changed');
 assert.equal(changes.find(r=>r.label==='Author copies')?.state,'same');
});
test('older draft without captured text remains unknown and approved current ignores stale draft',()=>{
 const [current,history]=comparisonVersions({...request,approvedCanonicalSha256:'new',approvedRevision:4,approvedLegalText:'Approved',agreementRevisions:[{...old,approvedLegalText:undefined}]});
 assert.equal(current.legalText,'Approved');
 assert.equal(history.legalText,null);
});
test('line redline preserves both original documents including blank lines and repeated Unicode',()=>{
 const a='हिंदी\n\nClause\nClause\nEnd',b='हिंदी\nमराठी\nClause\nEnd';
 const result=legalLineDiff(a,b);
 assert.equal(result.rows.filter(r=>r.kind!=='added').map(r=>r.text).join('\n'),a);
 assert.equal(result.rows.filter(r=>r.kind!=='removed').map(r=>r.text).join('\n'),b);
 assert.equal(result.coarse,false);
});
test('large diff is bounded and preserves both exact documents',()=>{
 const a=Array.from({length:500},(_,i)=>'A'+i).join('\n'),b=Array.from({length:500},(_,i)=>'B'+i).join('\n');
 const result=legalLineDiff(a,b);
 assert.equal(result.coarse,true);
 assert.equal(result.rows.filter(r=>r.kind!=='added').map(r=>r.text).join('\n'),a);
 assert.equal(result.rows.filter(r=>r.kind!=='removed').map(r=>r.text).join('\n'),b);
});
