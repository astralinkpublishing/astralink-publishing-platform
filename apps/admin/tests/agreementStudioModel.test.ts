import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PublishingRequestDocumentV1} from '../src/backend/contracts.ts';
import {agreementStudioDocument} from '../src/features/commercial/components/agreementStudioModel.ts';
const base={id:'TEST',stage:'consultation',bookTitle:'Example',authorName:'Writer',selectedPlanSnapshot:{planName:'Test',deliverables:['Cover'],includedAuthorCopies:5,royaltyTerms:'75%',publishingTimeline:'30 days'},agreedTotalPaise:399900,revision:3,agreementExecuted:false,requestedChanges:[]} as PublishingRequestDocumentV1;
test('working document distinguishes local draft from saved commercial schedule',()=>{
 const preview=agreementStudioDocument(base,'Unapproved local draft');
 assert.equal(preview.legalSource,'local_draft');assert.equal(preview.locked,false);
 assert.equal(preview.agreedTotalPaise,399900);assert.equal(preview.authorCopies,5);
});
test('approved and executed previews never show unsaved legal text',()=>{
 const approved={...base,stage:'awaiting_signature' as const,approvedRevision:3,approvedCanonicalSha256:'sha256:test',approvedLegalText:'Approved legal text'};
 assert.equal(agreementStudioDocument(approved,'Changed').legalText,'Approved legal text');
 const executed=agreementStudioDocument({...approved,agreementExecuted:true,executedAgreementRef:'EXEC'},'Changed');
 assert.equal(executed.locked,true);assert.equal(executed.executionRef,'EXEC');assert.equal(executed.legalSource,'approved');
});
test('closed records never substitute a local draft for missing legal text',()=>{
 const preview=agreementStudioDocument({...base,stage:'cancelled'},'Local text');
 assert.equal(preview.legalText,'');assert.equal(preview.legalSource,'missing');assert.equal(preview.locked,true);
});
