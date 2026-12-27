import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createPublishingRequestService } from '../server/publishing-requests/repository.mjs';
import { TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog } from './fixtures/publishing-plan-catalog.mjs';

const NOW='2026-12-08T12:00:00.000Z';
const admin={uid:'asm-admin',role:'admin',email:'admin@example.com',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
const author={uid:'asm-author',role:'author',authorId:'ASM-A1',email:'writer@example.com',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
const linked={...author,role:'customer',authorId:null};
const other={...linked,uid:'other-author'};
const code=(expected:string)=>(e:{code?:string})=>e.code===expected;
let verifiedCalls=0;
const verifier={configured:true,async verifyExecution(req:{executedAgreementRef:string;expectedCanonicalSha256:string}) {
 verifiedCalls++;return {verified:true,verificationSource:'trusted_server',verifiedSignatureStatus:'authoritative_verified',
 serverVerificationId:'verified-asm',executedAgreementRef:req.executedAgreementRef,canonicalAgreementSha256:req.expectedCanonicalSha256,verifiedAt:NOW};
}};
async function setup(firstParty=false) {
 let now=NOW;
 const db=createTransactionalFirestoreAdapter();
 const objects=new Map<string,Buffer>();
 const privateStorage={async putImmutable(key:string,bytes:Buffer,_mime:string,_sha:string){const old=objects.get(key);if(old&&!old.equals(bytes))throw Error('immutable');objects.set(key,Buffer.from(bytes));return '1';},async get(key:string,_generation:string){const bytes=objects.get(key);if(!bytes)throw Error('missing');return Buffer.from(bytes);}};
 const service=createPublishingRequestService({db,planCatalog,signatureVerifier:verifier,clock:()=>now,firstPartySigningEnabled:firstParty,privateStorage});
 const {request}=await service.createPublishingRequest(author,{source:'online_request',planId:'elite_v1',authorName:'Writer',authorEmail:author.email,bookTitle:'Test Agreement'},{idempotencyKey:'asm-create'});
 const reviewed=await service.updatePublishingRequestReview(admin,request.id,{expectedRevision:request.revision,stage:'consultation'});
 await db.runTransaction(async tx=>{tx.set('author_accounts/'+author.uid,{firebaseUid:author.uid,authorId:author.authorId,verifiedEmail:author.email,status:'linked',identityProofMethod:'invitation_acceptance',identityVerifiedAt:NOW,linkedPublishingRequestIds:[request.id],authorWorkspaceEligible:false});});
 const approve=()=>service.approveAgreementRevision(admin,request.id,{expectedRevision:reviewed.revision,sendForSignature:true,signingWindowDays:1,executionMode:firstParty?'first_party':'external',legalText:'This is a synthetic legal document for isolated regression tests only. The parties agree that the approved commercial schedule is part of the test contract.'});
 return {db,service,reviewed,approve,objects,setNow:(v:string)=>{now=v;}};
}
const proof=(revision:number)=>({expectedRevision:revision,executedAgreementRef:'M30-ASM',accountId:'account-asm',purchaseIntentId:'intent-asm'});
test('canonical approval cannot be bypassed via generic metadata stage or stale digest',async()=>{
 const {db,service,reviewed,approve}=await setup();
 await assert.rejects(()=>service.updatePublishingRequestReview(admin,reviewed.id,{expectedRevision:reviewed.revision,stage:'awaiting_signature'}),code('INVALID_TRANSITION'));
 const approved=await approve();
 await db.runTransaction(async tx=>{const path='publishing_requests/'+approved.id;const current=(await tx.get(path)).data();tx.set(path,{...current,bookTitle:'tampered'});});
 const calls=verifiedCalls;
 await assert.rejects(()=>service.verifyAgreementExecution(admin,approved.id,proof(approved.revision)),code('APPROVAL_STALE'));
 assert.equal(verifiedCalls,calls);
});
test('pre-contract access is linked to verified UID, request and approval; changes block verification',async()=>{
 const {db,service,approve}=await setup();const approved=await approve();
 await assert.rejects(()=>service.getAgreementReview(other,approved.id),code('FORBIDDEN'));
 const view=await service.getAgreementReview(linked,approved.id);
 assert.equal(view.approvedRevision,approved.approvedRevision);
 assert.equal('internalNotes' in view,false);
 assert.equal('paymentReady' in view,false);
 const input={decision:'changes_requested',note:'Please include more copies',expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256};
 await assert.rejects(()=>service.submitAgreementReview(linked,approved.id,{...input,approvedRevision:999}),code('APPROVAL_STALE'));
 const result=await service.submitAgreementReview(linked,approved.id,input);
 assert.equal(result.authorReview?.decision,'changes_requested');
 const duplicate=await service.submitAgreementReview(linked,approved.id,input);
 assert.equal(duplicate.requestRevision,result.requestRevision);
 await assert.rejects(()=>service.verifyAgreementExecution(admin,approved.id,proof(result.requestRevision)),code('AUTHOR_CHANGES_PENDING'));
 await db.runTransaction(async tx=>{const path='author_accounts/'+author.uid;const account=(await tx.get(path)).data();tx.set(path,{...account,status:'revoked'});});
 await assert.rejects(()=>service.getAgreementReview(linked,approved.id),code('FORBIDDEN'));
});
test('server signing window expires and accepted review does not execute the agreement',async()=>{
 const {service,approve,setNow}=await setup();const approved=await approve();
 const view=await service.getAgreementReview(linked,approved.id);
 const result=await service.submitAgreementReview(linked,approved.id,{decision:'accepted',expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256});
 assert.equal(result.stage,'awaiting_signature');
 const persisted=await service.getPublishingRequest(admin,approved.id);
 assert.equal(persisted.agreementExecuted,false);
 setNow('2026-12-09T12:00:00.000Z');
 await assert.rejects(()=>service.getAgreementReview(linked,approved.id),code('SIGNING_WINDOW_EXPIRED'));
 await assert.rejects(()=>service.verifyAgreementExecution(admin,approved.id,proof(result.requestRevision)),code('SIGNING_WINDOW_EXPIRED'));
});
test('trusted execution archives the exact approved payload',async()=>{
 const {service,approve}=await setup();const approved=await approve();
 const done=await service.verifyAgreementExecution(admin,approved.id,proof(approved.revision));
 const archived=done.historicalExecutedSnapshots[0];
 assert.equal(archived.revision,approved.approvedRevision);
 assert.equal(archived.approvedCanonicalSha256,approved.approvedCanonicalSha256);
 assert.equal(archived.approvedPayload.bookTitle,'Test Agreement');
 assert.equal(done.agreementExecuted,true);
});

test('limited agreement listing returns only a verified linked account’s own current approvals',async()=>{
 const {db,service,approve}=await setup();const approved=await approve();
 const result=await service.listAgreementReviews(linked);
 assert.deepEqual(result.agreements.map((entry:{agreementId:string})=>entry.agreementId),[approved.id]);
 assert.equal('contract' in result.agreements[0],false);
 await assert.rejects(()=>service.listAgreementReviews(other),code('FORBIDDEN'));
 await db.runTransaction(async tx=>{const path='author_accounts/'+author.uid;const account=(await tx.get(path)).data();tx.set(path,{...account,linkedPublishingRequestIds:[]});});
 assert.deepEqual((await service.listAgreementReviews(linked)).agreements,[]);
});

test('archive is created atomically and preserved across reopening',async()=>{
 const {db,service,approve}=await setup();const approved=await approve();
 db.setFailOnWritePath('agreement_execution_archives/');
 await assert.rejects(()=>service.verifyAgreementExecution(admin,approved.id,proof(approved.revision)),code('TRANSACTION_WRITE_FAILED'));
 assert.equal((await service.getPublishingRequest(admin,approved.id)).agreementExecuted,false);
 db.setFailOnWritePath(null);
 const done=await service.verifyAgreementExecution(admin,approved.id,proof(approved.revision));
 const archive=await service.getExecutionArchive(admin,approved.id,approved.approvedRevision);
 assert.equal(archive.id,done.executionArchiveId);
 assert.equal(archive.artifactStatus,'signed_pdf_not_archived');
 await assert.rejects(()=>service.getExecutionArchive(linked,approved.id,approved.approvedRevision),code('FORBIDDEN'));
 await service.openNewAgreementRevision(admin,approved.id,{expectedRevision:done.revision,reason:'New revision requested'});
 assert.deepEqual(await service.getExecutionArchive(admin,approved.id,approved.approvedRevision),archive);
});
test('migration assessment is dry-run and never promotes legacy signing to canonical verification',async()=>{
 const {db,service,approve}=await setup();const approved=await approve();
 await db.runTransaction(async tx=>{tx.set('agreements/legacy-signed',{id:'legacy-signed',status:'signed_and_executed',execution:{govtIdNumber:'sensitive'}});});
 const before=db.snapshotAll();
 const result=await service.assessAgreementMigration(admin,{items:[{source:'legacy',id:'legacy-signed'},{source:'canonical',id:approved.id},{source:'legacy',id:'missing'}]});
 assert.equal(result.dryRun,true);
 assert.equal(result.results[0].classification,'legacy_execution_unverified');
 assert.equal(result.results[1].classification,'current_approval');
 assert.equal(result.results[2].classification,'not_found');
 assert.equal(JSON.stringify(result).includes('sensitive'),false);
 assert.deepEqual(db.snapshotAll(),before);
 await assert.rejects(()=>service.assessAgreementMigration(linked,{items:[{source:'legacy',id:'legacy-signed'}]}),code('FORBIDDEN'));
});

test('full legal text is required and tampering invalidates the canonical approval',async()=>{
 const {db,service,reviewed,approve}=await setup();
 await assert.rejects(()=>service.approveAgreementRevision(admin,reviewed.id,{expectedRevision:reviewed.revision,sendForSignature:true}),code('LEGAL_DOCUMENT_REQUIRED'));
 const approved=await approve();
 const view=await service.getAgreementReview(linked,approved.id);
 assert.equal(view.contract.legalDocument.text,approved.approvedLegalText);
 await db.runTransaction(async tx=>{const path='publishing_requests/'+approved.id;const current=(await tx.get(path)).data();tx.set(path,{...current,approvedLegalText:current.approvedLegalText+' Changed terms.'});});
 await assert.rejects(()=>service.getAgreementReview(linked,approved.id),code('APPROVAL_STALE'));
});

const signInput=(view:{requestRevision:number;approvedRevision:number;approvedCanonicalSha256:string},typedName:string)=>({expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName,consent:true,consentVersion:'1.0.0'});
test('first-party signatures require separate authenticated consent and immutable PDF before execution',async()=>{
 const {db,service,approve,objects}=await setup(true);const approved=await approve();
 let view=await service.getAgreementReview(linked,approved.id);
 await assert.rejects(()=>service.recordAuthorSignature(linked,approved.id,signInput(view,'Writer')),code('AUTHOR_REVIEW_REQUIRED'));
 view=await service.submitAgreementReview(linked,approved.id,{...signInput(view,'Writer'),decision:'accepted'});
 const input=signInput(view,'Writer');
 await assert.rejects(()=>service.recordAuthorSignature(linked,approved.id,{...input,consent:false}),code('CONSENT_REQUIRED'));
 await assert.rejects(()=>service.recordAuthorSignature(other,approved.id,input),code('FORBIDDEN'));
 await assert.rejects(()=>service.recordAuthorSignature(linked,approved.id,{...input,typedName:'Wrong Name'}),code('SIGNATURE_NAME_MISMATCH'));
 const signed=await service.recordAuthorSignature(linked,approved.id,input);
 assert.equal(signed.executed,false);assert.equal(signed.authorSignature.typedName,'Writer');
 assert.equal((await service.recordAuthorSignature(linked,approved.id,input)).requestRevision,signed.requestRevision);
 await assert.rejects(()=>service.verifyAgreementExecution(admin,approved.id,proof(signed.requestRevision)),code('SIGNING_MODE_MISMATCH'));
 const publisherInput=signInput(signed,'Publisher');
 await assert.rejects(()=>service.countersignAgreement(linked,approved.id,publisherInput),code('FORBIDDEN'));
 db.setFailOnWritePath('agreement_execution_archives/');
 await assert.rejects(()=>service.countersignAgreement(admin,approved.id,publisherInput),code('TRANSACTION_WRITE_FAILED'));
 assert.equal((await service.getPublishingRequest(admin,approved.id)).agreementExecuted,false);
 db.setFailOnWritePath(null);
 const done=await service.countersignAgreement(admin,approved.id,publisherInput);
 assert.equal(done.agreementExecuted,true);assert.equal(done.executionMethod,'first_party_electronic_acceptance');
 assert.equal((await service.countersignAgreement(admin,approved.id,publisherInput)).revision,done.revision);
 const archive=await service.getExecutionArchive(admin,approved.id,approved.approvedRevision);
 assert.equal(archive.verifiedSignatureStatus,'first_party_electronic_acceptance');
 assert.equal(archive.artifactStatus,'signed_pdf_archived');
 assert.equal(archive.authorSignature.uid,linked.uid);assert.equal(archive.publisherSignature.uid,admin.uid);
 const file=await service.downloadAgreementPdf(linked,approved.id,approved.approvedRevision);
 const pdf=Buffer.from(file.base64,'base64');
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 assert.ok(pdf.toString('latin1').includes('ASTRALINK PUBLISHING - ELECTRONIC ACCEPTANCE RECORD'));
 assert.ok(pdf.toString('latin1').includes('synthetic legal document'));
 assert.equal((await service.listAgreementReviews(linked)).agreements[0].executed,true);
 await assert.rejects(()=>service.downloadAgreementPdf(other,approved.id,approved.approvedRevision),code('FORBIDDEN'));
 await assert.rejects(()=>service.openNewAgreementRevision(admin,approved.id,{expectedRevision:done.revision,reason:'Try to reopen signed agreement'}),code('AGREEMENT_IMMUTABLE'));
 const key=archive.artifact.objectKey;const altered=Buffer.from(objects.get(key)!);altered[altered.length-10]^=1;objects.set(key,altered);
 await assert.rejects(()=>service.downloadAgreementPdf(linked,approved.id,approved.approvedRevision),code('AGREEMENT_PDF_TAMPERED'));
});
test('first-party mode must be enabled on server before approval',async()=>{
 const {service,reviewed}=await setup(false);
 await assert.rejects(()=>service.approveAgreementRevision(admin,reviewed.id,{expectedRevision:reviewed.revision,sendForSignature:true,executionMode:'first_party',legalText:'A'.repeat(200)}),code('FIRST_PARTY_SIGNING_DISABLED'));
});
test('unsupported legal script fails closed rather than silently losing PDF text',async()=>{
 const {service,reviewed}=await setup(true);
 const approved=await service.approveAgreementRevision(admin,reviewed.id,{expectedRevision:reviewed.revision,sendForSignature:true,executionMode:'first_party',legalText:'यह हिंदी का परीक्षण है। '.repeat(15)});
 let view=await service.getAgreementReview(linked,approved.id);
 view=await service.submitAgreementReview(linked,approved.id,{...signInput(view,'Writer'),decision:'accepted'});
 await assert.rejects(()=>service.recordAuthorSignature(linked,approved.id,signInput(view,'Writer')),code('PDF_SCRIPT_UNSUPPORTED'));
 assert.equal((await service.getPublishingRequest(admin,approved.id)).agreementExecuted,false);
});


test('supplemental visual signature is normalized, digest-bound, private and immutable',async()=>{
 const {service,approve}=await setup(true);const approved=await approve();
 let view=await service.getAgreementReview(linked,approved.id);
 view=await service.submitAgreementReview(linked,approved.id,{...signInput(view,'Writer'),decision:'accepted'});
 const bytes=Buffer.alloc(3840);bytes.fill(255,200,220);
 const appearance={format:'mono_bitmap_v1',data:bytes.toString('base64')};
 const input={...signInput(view,'Writer'),appearance};
 await assert.rejects(()=>service.recordAuthorSignature(linked,approved.id,{...input,appearance:{format:'mono_bitmap_v1',data:Buffer.alloc(3840).toString('base64')}}),code('INVALID_SIGNATURE_APPEARANCE'));
 const signed=await service.recordAuthorSignature(linked,approved.id,input);
 assert.equal((await service.recordAuthorSignature(linked,approved.id,input)).requestRevision,signed.requestRevision);
 bytes[250]=255;
 await assert.rejects(()=>service.recordAuthorSignature(linked,approved.id,{...input,appearance:{...appearance,data:bytes.toString('base64')}}),code('SIGNATURE_ALREADY_RECORDED'));
 const safe=await service.getPublishingRequest(admin,approved.id);
 assert.equal('data' in safe.firstPartyAuthorSignature.appearance,false);
 const publisher={...signInput(signed,'Publisher'),appearance};
 await service.countersignAgreement(admin,approved.id,publisher);
 const archive=await service.getExecutionArchive(admin,approved.id,approved.approvedRevision);
 assert.equal(archive.authorSignature.appearance.data,appearance.data);
 assert.equal(archive.authorSignature.appearance.sha256,archive.publisherSignature.appearance.sha256);
 const pdf=Buffer.from((await service.downloadAgreementPdf(linked,approved.id,approved.approvedRevision)).base64,'base64').toString('latin1');
 assert.ok(pdf.includes('Execution & Electronic Acceptance'));
 assert.ok(pdf.includes('/BPC 1'));
 assert.ok(!pdf.includes(appearance.data));
});


test('Studio plan switch uses catalog values, explicit reset and immutable history',async()=>{
 const {service,reviewed}=await setup(true);
 const plans=await service.listAgreementPlans(admin);
 const plan=plans.plans.find((entry:{planId:string})=>entry.planId==='infinity_v1');
 const draft=await service.saveLegalDraft(admin,reviewed.id,{text:'Unsaved legal terms now persisted',expectedRevision:reviewed.revision,expectedDraftVersion:0});
 assert.equal(draft.revision,reviewed.revision);
 assert.equal(draft.legalDraft.version,1);
 const input={planId:plan.planId,planVersion:plan.version,expectedRevision:reviewed.revision,expectedDraftVersion:1,confirmReset:true,reason:'Author requested different package',basePricePaise:1};
 await assert.rejects(()=>service.switchAgreementPlan(admin,reviewed.id,{...input,confirmReset:false}),code('RESET_CONFIRMATION_REQUIRED'));
 await assert.rejects(()=>service.switchAgreementPlan(admin,reviewed.id,{...input,expectedDraftVersion:0}),code('DRAFT_CONFLICT'));
 const switched=await service.switchAgreementPlan(admin,reviewed.id,input);
 assert.equal(switched.agreedTotalPaise,plan.basePricePaise);
 assert.equal(switched.originalPlanSnapshot.planId,'elite_v1');
 assert.equal(switched.selectedPlanSnapshot.planId,'infinity_v1');
 assert.equal(switched.legalDraft.text,'');
 assert.equal(switched.agreementRevisions.at(-1).previousPlanSnapshot.planId,'elite_v1');
 await assert.rejects(()=>service.switchAgreementPlan(admin,reviewed.id,input),code('REVISION_CONFLICT'));
});
test('legal draft versions prevent overwrite and author access; approval locks draft',async()=>{
 const {service,reviewed}=await setup(true);
 const input={text:'Draft',expectedRevision:reviewed.revision,expectedDraftVersion:0};
 const saved=await service.saveLegalDraft(admin,reviewed.id,input);
 assert.equal(saved.revision,reviewed.revision);
 await assert.rejects(()=>service.saveLegalDraft(admin,reviewed.id,{...input,text:'Stale editor'}),code('DRAFT_CONFLICT'));
 await assert.rejects(()=>service.saveLegalDraft(linked,reviewed.id,input),code('FORBIDDEN'));
 assert.equal('legalDraft' in await service.getPublishingRequest(author,reviewed.id),false);
 const approval={expectedRevision:reviewed.revision,sendForSignature:true,legalText:'Reviewed legal document for isolated test only. '.repeat(4),executionMode:'first_party',expectedDraftVersion:0};
 await assert.rejects(()=>service.approveAgreementRevision(admin,reviewed.id,approval),code('DRAFT_CONFLICT'));
 const approved=await service.approveAgreementRevision(admin,reviewed.id,{...approval,expectedDraftVersion:1});
 await assert.rejects(()=>service.saveLegalDraft(admin,reviewed.id,{...input,expectedRevision:approved.revision,expectedDraftVersion:1}),code('AGREEMENT_LOCKED'));
});


test('clause proposals require exact approval and all decisions create a fresh unapproved redraft',async()=>{
 const {service,approve}=await setup(true);const approved=await approve();
 let view=await service.getAgreementReview(linked,approved.id);
 const source=view.contract.legalDocument.text;
 const originalText=source.slice(0,20);
 const input={proposalId:'clause-test-1',start:0,end:20,originalText,proposedText:'Revised legal wording',reason:'Clarify the wording',expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256};
 await assert.rejects(()=>service.proposeAgreementClause(other,approved.id,input),code('FORBIDDEN'));
 await assert.rejects(()=>service.proposeAgreementClause(linked,approved.id,{...input,originalText:'Incorrect text'}),code('CLAUSE_STALE'));
 view=await service.proposeAgreementClause(linked,approved.id,input);
 assert.equal(view.authorReview.decision,'changes_requested');assert.equal(view.clauseProposals.length,1);
 assert.equal((await service.proposeAgreementClause(linked,approved.id,input)).requestRevision,view.requestRevision);
 const binding={expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256};
 await assert.rejects(()=>service.submitAgreementReview(linked,approved.id,{...binding,decision:'accepted'}),code('CLAUSE_PROPOSALS_PENDING'));
 await assert.rejects(()=>service.openNewAgreementRevision(admin,approved.id,{expectedRevision:view.requestRevision,reason:'Bypass pending clause'}),code('CLAUSE_PROPOSALS_PENDING'));
 const decision={...binding,expectedDraftVersion:0,decisions:[{id:input.proposalId,decision:'countered',counterText:'Publisher counter wording',note:'Clarify with counter wording'}]};
 await assert.rejects(()=>service.resolveAgreementClauses(linked,approved.id,decision),code('FORBIDDEN'));
 const revised=await service.resolveAgreementClauses(admin,approved.id,decision);
 assert.equal(revised.stage,'revised_agreement');assert.equal(revised.approvedCanonicalSha256,null);
 assert.equal(revised.legalDraft.text,'Publisher counter wording'+source.slice(20));
 assert.equal(revised.clauseProposals[0].status,'countered');assert.equal(revised.agreementExecuted,false);
 const sent=await service.approveAgreementRevision(admin,approved.id,{expectedRevision:revised.revision,expectedDraftVersion:revised.legalDraft.version,legalText:revised.legalDraft.text,sendForSignature:true,executionMode:'first_party'});
 const fresh=await service.getAgreementReview(linked,approved.id);
 assert.notEqual(sent.approvedCanonicalSha256,approved.approvedCanonicalSha256);
 assert.equal(fresh.authorReview,null);assert.equal(fresh.clauseProposals[0].counterText,'Publisher counter wording');
 await assert.rejects(()=>service.submitAgreementReview(linked,approved.id,{...binding,decision:'accepted'}),code('APPROVAL_STALE'));
});


test('publisher-first approval signs exact saved version; linked author Accept & Sign executes and archives once',async()=>{
 const {db,service,reviewed,objects}=await setup(true);
 const legalText='This is a synthetic test document for electronic acceptance. The approved commercial terms remain binding for the isolated test only.';
 const draft=await service.saveLegalDraft(admin,reviewed.id,{text:legalText,expectedRevision:reviewed.revision,expectedDraftVersion:0});
 const input={expectedRevision:reviewed.revision,expectedDraftVersion:draft.legalDraft.version,sendForSignature:true,executionMode:'first_party',legalText,publisherSignature:{typedName:'Publisher Admin',consent:true,consentVersion:'1.0.0'}};
 await assert.rejects(()=>service.approveAgreementRevision(admin,reviewed.id,{...input,publisherSignature:{...input.publisherSignature,consent:false}}),code('CONSENT_REQUIRED'));
 await assert.rejects(()=>service.approveAgreementRevision(admin,reviewed.id,{...input,legalText:legalText+' Changed without saving.'}),code('DRAFT_CONFLICT'));
 const approved=await service.approveAgreementRevision(admin,reviewed.id,input);
 assert.equal(approved.approvedSignatureOrder,'publisher_first');
 assert.equal(approved.firstPartyPublisherSignature.typedName,'Publisher Admin');
 assert.equal(approved.agreementExecuted,false);assert.equal(objects.size,0);
 const view=await service.getAgreementReview(linked,reviewed.id);
 assert.equal(view.signatureOrder,'publisher_first');assert.equal(view.publisherSignature.typedName,'Publisher Admin');
 const signature={expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName:'Writer',consent:true,consentVersion:'1.0.0',acceptReview:true};
 await assert.rejects(()=>service.recordAuthorSignature(other,reviewed.id,signature),code('FORBIDDEN'));
 await assert.rejects(()=>service.recordAuthorSignature(linked,reviewed.id,{...signature,acceptReview:false}),code('AUTHOR_REVIEW_REQUIRED'));
 await assert.rejects(()=>service.countersignAgreement(admin,reviewed.id,{...signature,typedName:'Publisher Admin'}),code('SIGNING_ORDER_MISMATCH'));
 const executed=await service.recordAuthorSignature(linked,reviewed.id,signature);
 assert.equal(executed.executed,true);assert.equal(executed.pdfAvailable,true);assert.equal(objects.size,1);
 const retry=await service.recordAuthorSignature(linked,reviewed.id,signature);
 assert.equal(retry.requestRevision,executed.requestRevision);assert.equal(objects.size,1);
 const file=await service.downloadAgreementPdf(linked,reviewed.id,view.approvedRevision);
 assert.ok(Buffer.from(file.base64,'base64').subarray(0,5).equals(Buffer.from('%PDF-')));
 const stored=await service.getPublishingRequest(admin,reviewed.id);
 assert.equal(stored.agreementExecuted,true);assert.equal(stored.paymentReady,true);
 await assert.rejects(()=>service.openNewAgreementRevision(admin,reviewed.id,{expectedRevision:stored.revision,reason:'Attempt to change executed agreement'}),code('AGREEMENT_IMMUTABLE'));
});
test('reopening invalidates publisher-first consent and old author signing attempts',async()=>{
 const {service,reviewed}=await setup(true);
 const legalText='This is a synthetic test document for electronic acceptance. The approved commercial terms remain binding for the isolated test only.';
 const draft=await service.saveLegalDraft(admin,reviewed.id,{text:legalText,expectedRevision:reviewed.revision,expectedDraftVersion:0});
 const approved=await service.approveAgreementRevision(admin,reviewed.id,{expectedRevision:reviewed.revision,expectedDraftVersion:draft.legalDraft.version,sendForSignature:true,executionMode:'first_party',legalText,publisherSignature:{typedName:'Publisher Admin',consent:true,consentVersion:'1.0.0'}});
 const view=await service.getAgreementReview(linked,reviewed.id);
 const opened=await service.openNewAgreementRevision(admin,reviewed.id,{expectedRevision:approved.revision,reason:'Author requested additional wording'});
 assert.equal(opened.firstPartyPublisherSignature,null);assert.equal(opened.approvedSignatureOrder,null);
 await assert.rejects(()=>service.recordAuthorSignature(linked,reviewed.id,{expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName:'Writer',consent:true,consentVersion:'1.0.0',acceptReview:true}),code('SIGNING_MODE_MISMATCH'));
});

import {createCrmService} from '../server/crm/repository.mjs';
test('agreement author preparation creates one CRM profile, preserves draft and never grants portal access',async()=>{
 const {db,service}=await setup(true);
 const {request}=await service.createPublishingRequest(admin,{source:'offline',planId:'elite_v1',authorName:'Manual Author',authorEmail:'manual@example.com',authorPhone:'9999999999',bookTitle:'Manual book'},{idempotencyKey:'asm-manual'});
 const crm=createCrmService({db,clock:()=>new Date(NOW)});
 const prepared=await crm.prepareAgreementAuthor(admin,request.id,{expectedRevision:request.revision});
 assert.ok(prepared.authorId);assert.equal(prepared.authorUid,null);assert.equal(prepared.agreementExecuted,false);
 const profile=(await db.getDoc('crm_authors/'+prepared.authorId)).data();
 assert.equal(profile.email,'manual@example.com');assert.deepEqual(profile.linkedPublishingRequestIds,[request.id]);
 const mapping=(await db.getDoc('author_identity_mappings/'+prepared.authorId)).data();
 assert.equal(mapping.authorWorkspaceEligible,false);assert.equal(mapping.firebaseUid,null);
 const retry=await crm.prepareAgreementAuthor(admin,request.id,{expectedRevision:prepared.revision});
 assert.equal(retry.revision,prepared.revision);
 await assert.rejects(()=>crm.prepareAgreementAuthor(linked,request.id,{expectedRevision:prepared.revision}),code('FORBIDDEN'));
 const second=await service.createPublishingRequest(admin,{source:'offline',planId:'elite_v1',authorName:'Manual Author',authorEmail:'manual@example.com',bookTitle:'Another book'},{idempotencyKey:'asm-manual-2'});
 const linkedSecond=await crm.prepareAgreementAuthor(admin,second.request.id,{expectedRevision:second.request.revision});
 assert.equal(linkedSecond.authorId,prepared.authorId);
 const mismatch=await service.createPublishingRequest(admin,{source:'offline',planId:'elite_v1',authorName:'Different Name',authorEmail:'manual@example.com',bookTitle:'Third book'},{idempotencyKey:'asm-manual-3'});
 await assert.rejects(()=>crm.prepareAgreementAuthor(admin,mismatch.request.id,{expectedRevision:mismatch.request.revision}),code('AUTHOR_PROFILE_CONFLICT'));
 const synced=await crm.prepareAgreementAuthor(admin,mismatch.request.id,{expectedRevision:mismatch.request.revision,syncNameToExistingProfile:true});
 assert.equal(synced.authorId,prepared.authorId);
 assert.equal(synced.authorName,'Manual Author');
 assert.equal(synced.agreementTerms?.authorLegalName,'Manual Author');
});

test('return-to-author exposes note to author and resubmit restores request to queue with locked CRM identity',async()=>{
 const {db,service}=await setup(true);
 const crm=createCrmService({db,clock:()=>new Date(NOW)});
 const {request}=await service.createWebsitePublishingRequest(linked,{planId:'elite_v1',planVersion:String(planCatalog.elite_v1.version),authorName:'Original Author',authorPhone:'9999999999',bookTitle:'Draft Title'},{idempotencyKey:'ret-1'});
 const prepared=await crm.prepareAgreementAuthor(admin,request.id,{expectedRevision:request.revision});
 const returned=await service.returnRequestToAuthor(admin,request.id,{expectedRevision:prepared.revision,note:'Please confirm the final working title before we prepare the agreement.',actorName:'Editor'});
 assert.equal(returned.stage,'under_review');
 assert.equal(returned.returnedToAuthor?.resolvedAt,null);
 const inboxBefore=await service.listMyAgreementRequests(linked);
 const rowBefore=inboxBefore.requests.find(r=>r.agreementId===request.id);
 assert.equal(rowBefore?.status,'changes_requested');
 assert.equal(rowBefore?.returnedNote,'Please confirm the final working title before we prepare the agreement.');
 assert.equal(rowBefore?.requestRevision,returned.revision);
 assert.equal(rowBefore?.identityLocked,true);
 const resubmitted=await service.resubmitReturnedRequest(linked,request.id,{
  expectedRevision:returned.revision,
  bookTitle:'Updated Final Title',
  authorName:'Spoofed Different Name',
  authorPhone:'8888888888',
  customRequirements:'Hardcover option later',
  authorReply:'Updated the title as requested.',
 });
 assert.equal(resubmitted.stage,'request_received');
 assert.equal(resubmitted.bookTitle,'Updated Final Title');
 assert.equal(resubmitted.authorName,'Original Author');
 const inboxAfter=await service.listMyAgreementRequests(linked);
 const rowAfter=inboxAfter.requests.find(r=>r.agreementId===request.id);
 assert.equal(rowAfter?.status,'received');
 assert.equal(rowAfter?.returnedNote,undefined);
});

test('my agreement request status is scoped to UID or verified invitation, not email alone',async()=>{
 const {db,service,reviewed,approve}=await setup(true);
 const before=await service.listMyAgreementRequests(linked);
 assert.equal(before.requests.find(r=>r.agreementId===reviewed.id)?.status,'preparing');
 assert.equal(Object.hasOwn(before.requests[0],'legalDraft'),false);
 assert.equal((await service.listMyAgreementRequests(other)).requests.length,0);
 const approved=await approve();
 const ready=await service.listMyAgreementRequests(linked);
 assert.equal(ready.requests.find(r=>r.agreementId===reviewed.id)?.status,'ready');
 await assert.rejects(()=>service.listMyAgreementRequests({...linked,emailVerified:false}),code('EMAIL_NOT_VERIFIED'));
 assert.equal(approved.agreementExecuted,false);
});

test('publisher-first change request prevents signing obsolete approval',async()=>{
 const {service,reviewed}=await setup(true);
 const legalText='This is a synthetic test document for electronic acceptance. The approved commercial terms remain binding for the isolated test only.';
 const draft=await service.saveLegalDraft(admin,reviewed.id,{text:legalText,expectedRevision:reviewed.revision,expectedDraftVersion:0});
 await service.approveAgreementRevision(admin,reviewed.id,{expectedRevision:reviewed.revision,expectedDraftVersion:draft.legalDraft.version,sendForSignature:true,executionMode:'first_party',legalText,publisherSignature:{typedName:'Publisher Admin',consent:true,consentVersion:'1.0.0'}});
 const view=await service.getAgreementReview(linked,reviewed.id);
 const changed=await service.submitAgreementReview(linked,reviewed.id,{expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,decision:'changes_requested',note:'Please revise the author copies.'});
 const binding={expectedRevision:changed.requestRevision,approvedRevision:changed.approvedRevision,approvedCanonicalSha256:changed.approvedCanonicalSha256};
 await assert.rejects(()=>service.recordAuthorSignature(linked,reviewed.id,{...binding,typedName:'Writer',consent:true,consentVersion:'1.0.0',acceptReview:true}),code('CHANGES_PENDING'));
 await assert.rejects(()=>service.submitAgreementReview(linked,reviewed.id,{...binding,decision:'accepted',note:''}),code('CHANGES_PENDING'));
 assert.equal((await service.listMyAgreementRequests(linked)).requests.find(r=>r.agreementId===reviewed.id)?.status,'changes_requested');
});

import {bindAgreementFinance,listAgreementProjects,readProductionScope,confirmProductionScope,readSignedCommercialTerms} from '../server/commercial/agreement-binding.mjs';
import {createFinanceService} from '../server/commercial/finance.mjs';
import {createCopiesService} from '../server/commercial/copies.mjs';
test('signed agreement can be explicitly linked once to matching project finance without granting production or copies',async()=>{
 const {db,service,reviewed}=await setup(true);
 const legalText='This is a synthetic test document for electronic acceptance. The approved commercial terms remain binding for the isolated test only.';
 const draft=await service.saveLegalDraft(admin,reviewed.id,{text:legalText,expectedRevision:reviewed.revision,expectedDraftVersion:0});
 await service.approveAgreementRevision(admin,reviewed.id,{expectedRevision:reviewed.revision,expectedDraftVersion:draft.legalDraft.version,sendForSignature:true,executionMode:'first_party',legalText,publisherSignature:{typedName:'Publisher Admin',consent:true,consentVersion:'1.0.0'}});
 const view=await service.getAgreementReview(linked,reviewed.id);
 const signature={expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName:'Writer',consent:true,consentVersion:'1.0.0',acceptReview:true};
 await service.recordAuthorSignature(linked,reviewed.id,signature);
 const signed=await service.getPublishingRequest(admin,reviewed.id);
 await db.runTransaction(async tx=>{for(const [id,authorId] of [['ASM-P1',signed.authorId],['ASM-P2',signed.authorId],['ASM-OTHER','OTHER']])tx.set('projects/'+id,{id,authorId,bookId:'BOOK-'+id,title:signed.bookTitle,state:'active'});});
 assert.equal((await listAgreementProjects(db,admin,signed.id)).items.length,2);
 await assert.rejects(()=>bindAgreementFinance(db,admin,signed.id,{projectId:'ASM-OTHER',expectedRevision:signed.revision}),code('AGREEMENT_BINDING_CONFLICT'));
 const input={projectId:'ASM-P1',expectedRevision:signed.revision};
 assert.equal((await bindAgreementFinance(db,admin,signed.id,input)).linked,true);
 assert.equal((await bindAgreementFinance(db,admin,signed.id,input)).linked,true);
 await assert.rejects(()=>bindAgreementFinance(db,admin,signed.id,{...input,projectId:'ASM-P2'}),code('AGREEMENT_BINDING_CONFLICT'));
 await assert.rejects(()=>bindAgreementFinance(db,linked,signed.id,input),code('FORBIDDEN'));
 const finance=createFinanceService({db,clock:()=>new Date(NOW)});
 await assert.rejects(()=>finance.schedule(admin,'ASM-P1',{mode:'full',installments:[{label:'Publishing fee',dueDate:'2027-01-01',amountPaise:signed.agreedTotalPaise}]},'asm-finance-invalid-schedule'),code('COMMERCIAL_CONFLICT'));
 const schedule=await finance.schedule(admin,'ASM-P1',{mode:'full',installments:[{label:'Full payment',dueDate:'2026-12-08',amountPaise:signed.agreedTotalPaise}]},'asm-finance-schedule');
 assert.equal(schedule.agreedTotalPaise,signed.agreedTotalPaise);assert.equal(schedule.paidPaise,0);
 await assert.rejects(()=>finance.record(admin,'ASM-P1',{reference:'offline-no',method:'upi',amountPaise:100,expectedRevision:schedule.revision},'asm-finance-offline',false),code('COMMERCIAL_CONFLICT'));
 assert.equal((await db.getDoc('ppms_trusted_completion_evidence/ASM-P1')).exists,false);
 const copies=createCopiesService({db});await assert.rejects(()=>copies.catalog(admin,'ASM-P1'),code('COMMERCIAL_CONFLICT'));
 const scope=await readProductionScope(db,admin,signed.id);
 const allocated=scope.includedAuthorCopies;
 const spec={agreementRevision:scope.agreementRevision,projectRevision:scope.projectRevision,confirmed:true,excerpt:legalText,manuscriptChecks:['proofreading'],
   editions:[{format:'paperback',language:'English',isbn:true,print:true,publish:true,distribute:false,authorCopies:allocated}]};
 await assert.rejects(()=>confirmProductionScope(db,admin,signed.id,{...spec,excerpt:'This clause is not part of the signed agreement.'}),code('AGREEMENT_BINDING_CONFLICT'));
 await assert.rejects(()=>confirmProductionScope(db,admin,signed.id,{...spec,editions:[{...spec.editions[0],authorCopies:allocated+1}]}),code('AGREEMENT_BINDING_CONFLICT'));
 await assert.rejects(()=>confirmProductionScope(db,linked,signed.id,spec),code('FORBIDDEN'));
 const approved=await confirmProductionScope(db,admin,signed.id,spec);
 assert.equal(approved.confirmed,true);
 assert.equal((await confirmProductionScope(db,admin,signed.id,spec)).confirmed,true);
 const catalog=await copies.catalog(admin,'ASM-P1');
 assert.equal(catalog.length,1);assert.equal(catalog[0].remaining,allocated);
 const p=(await db.getDoc('projects/ASM-P1')).data();
 const terms=await readSignedCommercialTerms(db.getDoc,p);
 assert.equal(terms.royaltyTerms,signed.agreementTerms.royaltyTerms);
 const evidence=(await db.getDoc('ppms_trusted_completion_evidence/ASM-P1')).data();
 assert.deepEqual(evidence.editions,[]);assert.equal(evidence.zohoPayment,undefined);
 assert.equal(commercialPaymentAllowsReadiness(evidence,await finance.read(admin,'ASM-P1')),false);
 await assert.rejects(()=>finance.record(admin,'ASM-P1',{reference:'offline-no-after-scope',method:'upi',amountPaise:100,expectedRevision:schedule.revision},'asm-finance-offline-after-scope',false),code('COMMERCIAL_CONFLICT'));
 await assert.rejects(()=>confirmProductionScope(db,admin,signed.id,{...spec,editions:[{...spec.editions[0],publish:false}]}),code('AGREEMENT_BINDING_CONFLICT'));
});

import {commercialPaymentAllowsReadiness} from '../server/commercial/readiness.mjs';
