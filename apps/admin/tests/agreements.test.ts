import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {addAgreement,adminApproveWithSignature,adminToggleAgreementLink,adminUpdateAgreementReview,agreementTemplates,authorAgreementView,authorSignAgreement,authorSignWithIdentityAndCanvas,authorSubmitAgreement,authorSubmitDetailedAgreement,computeVerificationCode,currentAgreement,DEFAULT_AGREEMENT_CLAUSES,DEFAULT_AGREEMENT_SETTINGS,evaluateAgreementUrlAccess,invitationActive,issueDemoInvitation,resolveAgreementClauses,resolveTerms,reviseDraft,revokeDemoInvitation,transitionAgreement} from '../src/features/agreements/agreementModel.ts';
const at='2026-11-30T12:00:00Z',p=createDemoProjects()[0],other=createDemoProjects()[1];
test('draft is unique per project and snapshot stays immutable after execution',()=>{
 let s=addAgreement([],p,'Invented services',at);const id=s[0].id;
 assert.throws(()=>addAgreement(s,p,'duplicate',at));
 s=issueDemoInvitation(s,p,id,at);s=transitionAgreement(s,p,id,'submit_demo',at);
 assert.throws(()=>reviseDraft(s,p,id,'different',at));
 s=transitionAgreement(s,p,id,'approve_demo',at);s=transitionAgreement(s,p,id,'sign_demo',at);
 assert.equal(s[0].status,'signed_and_executed');assert.equal(s[0].snapshot.scope,'Invented services');
 assert.throws(()=>transitionAgreement(s,p,id,'cancel',at));assert.throws(()=>addAgreement(s,p,'duplicate',at));
});
test('workflow requires current invitation and preceding state',()=>{
 let s=addAgreement([],p,'Demo',at);const id=s[0].id;
 assert.throws(()=>transitionAgreement(s,p,id,'sign_demo',at));assert.throws(()=>transitionAgreement(s,p,id,'submit_demo',at));
 s=issueDemoInvitation(s,p,id,at);assert.equal(invitationActive(s[0],'2026-12-14T12:00:00Z'),false);
 s=reviseDraft(s,p,id,'Revised demo',at);assert.equal(s[0].snapshot.revision,2);assert.equal(s[0].invitation,null);
 s=issueDemoInvitation(s,p,id,at);s=revokeDemoInvitation(s,p,id,at);assert.throws(()=>transitionAgreement(s,p,id,'submit_demo',at));
});
test('cancelled history preserved, replacement allowed and author projection scoped',()=>{
 let s=addAgreement([],p,'Demo',at);const id=s[0].id;
 assert.throws(()=>issueDemoInvitation(s,other,id,at));
 s=transitionAgreement(s,p,id,'cancel',at);assert.equal(currentAgreement(s,p.id),undefined);
 s=addAgreement(s,p,'Replacement',at);assert.equal(s.length,2);assert.notEqual(s[0].id,s[1].id);
 const view=authorAgreementView(s,p.authorId,p.id);assert.equal(view.length,1);assert.equal(view[0].scope,'Replacement');assert.equal('events' in view[0],false);assert.equal('invitation' in view[0],false);
 assert.deepEqual(authorAgreementView(s,other.authorId,p.id),[]);
});
test('structured templates, revision return, author self-service execution, and verification code',()=>{
 const tpl=agreementTemplates[0];
 let s=addAgreement([],p,tpl.defaultScope,at,{terms:tpl.terms,authorEmail:'author.a@astralink.demo'});
 const id=s[0].id;
 assert.equal(resolveTerms(s[0]).royaltyPrintPct,tpl.terms.royaltyPrintPct);
 assert.equal(s[0].authorEmail,'author.a@astralink.demo');
 // Cannot confirm without active invitation
 assert.throws(()=>authorSubmitAgreement(s,id,p.authorId,'Looks good',at));
 s=issueDemoInvitation(s,p,id,at,30);
 // Wrong author cannot confirm
 assert.throws(()=>authorSubmitAgreement(s,id,other.authorId,'Spoofed',at));
 s=authorSubmitAgreement(s,id,p.authorId,'Reviewed royalty and copies',at);
 assert.equal(s[0].status,'submitted_by_author');
 // Publisher can return draft for revision, clearing invitation
 s=transitionAgreement(s,p,id,'request_revision',at,{note:'Adjusting complimentary copies'});
 assert.equal(s[0].status,'draft_link_created');
 assert.equal(s[0].invitation,null);
 // Revise structured terms, re-invite, confirm, approve, and digitally sign
 s=reviseDraft(s,p,id,tpl.defaultScope,at,{terms:{...tpl.terms,authorCopiesIncluded:25}});
 assert.equal(resolveTerms(s[0]).authorCopiesIncluded,25);
 s=issueDemoInvitation(s,p,id,at,14);
 s=authorSubmitAgreement(s,id,p.authorId,'Approved updated copies',at);
 s=transitionAgreement(s,p,id,'approve_demo',at,{publisherSignerName:'Astralink Publishing Desk'});
 assert.equal(s[0].status,'approved_by_admin');
 // Signing requires explicit consent
 assert.throws(()=>authorSignAgreement(s,id,p.authorId,{signerName:'Sample Author A',signerEmail:'author.a@astralink.demo',consent:false},at));
 const signedAt='2026-12-01T10:00:00Z';
 s=authorSignAgreement(s,id,p.authorId,{signerName:'Sample Author A',signerEmail:'author.a@astralink.demo',consent:true},signedAt);
 assert.equal(s[0].status,'signed_and_executed');
 assert.equal(s[0].invitation,null);
 assert.ok(s[0].execution);
 assert.equal(s[0].execution?.authorConsent,true);
 assert.equal(s[0].execution?.verificationCode,computeVerificationCode(s[0],'Sample Author A',signedAt));
 assert.match(s[0].execution?.verificationCode??'',/^AST-[A-F0-9]{4}-[A-F0-9]{4}$/);
});
test('Phase 2 14-clause e-sign engine: Step 2 author details + unlock, Step 3 admin signature, Step 4 Govt ID + canvas, and 48h auto-expiry',()=>{
 assert.equal(DEFAULT_AGREEMENT_CLAUSES.length,14);
 const tpl=agreementTemplates[0];
 let s=addAgreement([],p,tpl.defaultScope,at,{
  terms:tpl.terms,
  authorEmail:'author.a@astralink.demo',
  allowAuthorPlanSelection:true,
  planPrice:'INR 19,999',
  royaltyRateLabel:'100% Net Profit',
  paymentScheduleNote:'50% upfront, 50% on proof approval',
 });
 const id=s[0].id;
 assert.equal(resolveAgreementClauses(s[0]).length,14);
 s=issueDemoInvitation(s,p,id,at,14);
 // Step 2 Author detailed submission
 s=authorSubmitDetailedAgreement(s,id,p.authorId,{
  authorDetails:{fullName:'Aarav Mehta',penName:'A. Mehta',phone:'+91 9829011111',address:'Jaipur, Rajasthan',language:'English',genre:'Fiction',selectedPlan:'Elite'},
  authorSuggestedPoints:'Please include 5 extra complimentary paperback copies.',
 },at);
 assert.equal(s[0].status,'submitted_by_author');
 assert.equal(s[0].authorDetails?.selectedPlan,'Elite');
 // Author Anti-Tamper Unlock requires >=5 char reason
 assert.throws(()=>authorSubmitDetailedAgreement(s,id,p.authorId,{
  authorDetails:{fullName:'Aarav Mehta'},
  editUnlockReason:'fix',
 },at));
 s=authorSubmitDetailedAgreement(s,id,p.authorId,{
  authorDetails:{fullName:'Aarav Mehta',address:'Malviya Nagar, Jaipur'},
  authorSuggestedPoints:'Updated address and 5 extra copies.',
  editUnlockReason:'Corrected residential dispatch address',
 },at);
 assert.equal(s[0].editAudit?.unlockedBy,'Author');
 // Step 3 Admin Review & 1-click Approve with Publisher Signature
 s=adminApproveWithSignature(s,id,{
  publisherSignerName:DEFAULT_AGREEMENT_SETTINGS.signatoryName,
  publisherSignatoryDesignation:DEFAULT_AGREEMENT_SETTINGS.signatoryDesignation,
  publisherSignatureDataUrl:DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl,
  approvedAddendumPoints:'5 extra complimentary paperback copies approved at zero extra fee.',
  adminReviewNotes:'Verified all clauses and address.',
 },at);
 assert.equal(s[0].status,'approved_by_admin');
 assert.ok((s[0].execution?.publisherSignatureDataUrl??'').startsWith('data:image/'));
 // Admin Anti-Tamper Unlock on approved agreement requires reason >= 5 chars
 assert.throws(()=>adminUpdateAgreementReview(s,id,{adminReviewNotes:'minor edit'},at));
 s=adminUpdateAgreementReview(s,id,{adminReviewNotes:'Clarified print dispatch timeline.',editUnlockReason:'Added courier SLA clarification'},at);
 assert.equal(s[0].editAudit?.unlockedBy,'Admin');
 assert.equal(s[0].snapshot.revision,2);
 assert.equal(s[0].status,'draft_link_created');
 assert.equal(s[0].execution,null);assert.equal(s[0].invitation,null);
 assert.throws(()=>adminApproveWithSignature(s,id,{publisherSignerName:'Publisher'},at));
 s=issueDemoInvitation(s,p,id,at,14);
 s=authorSubmitDetailedAgreement(s,id,p.authorId,{authorDetails:{fullName:'Aarav Mehta'}},at);
 s=adminApproveWithSignature(s,id,{publisherSignerName:'Publisher'},at);
 // Step 4 Author Digital E-Sign with Govt ID + drawn signature data URL
 const fakeCanvasPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
 const signedAt='2026-12-01T08:00:00Z';
 s=authorSignWithIdentityAndCanvas(s,id,p.authorId,{
  signerName:'Aarav Mehta',
  signerEmail:'author.a@astralink.demo',
  govtIdType:'PAN Card',
  govtIdNumber:'ABCDE1234F',
  authorSignatureDataUrl:fakeCanvasPng,
  consent:true,
 },signedAt);
 assert.equal(s[0].status,'signed_and_executed');
 assert.equal(s[0].execution?.govtIdType,'PAN Card');
 assert.equal(s[0].execution?.authorSignatureDataUrl,fakeCanvasPng);
 assert.match(s[0].execution?.certificateHash??'',/^AST-CERT-[A-F0-9]{4}-[A-F0-9]{4}$/);
 assert.throws(()=>adminUpdateAgreementReview(s,id,{scope:'Changed contract',editUnlockReason:'Attempted amendment'},signedAt),/immutable/);
 // 48-hour auto-expiry after execution + manual toggle reactivation
 assert.equal(evaluateAgreementUrlAccess(s[0],Date.parse('2026-12-02T08:00:00Z')).isAccessible,true);
 assert.equal(evaluateAgreementUrlAccess(s[0],Date.parse('2026-12-04T09:00:00Z')).reason,'auto_expired_48h');
 s=adminToggleAgreementLink(s,id,false,'2026-12-04T10:00:00Z');
 assert.equal(evaluateAgreementUrlAccess(s[0],Date.parse('2026-12-04T12:00:00Z')).isAccessible,true);
 s=adminToggleAgreementLink(s,id,true,'2026-12-04T13:00:00Z');
 assert.equal(evaluateAgreementUrlAccess(s[0],Date.parse('2026-12-04T13:30:00Z')).reason,'manually_deactivated');
});


test('revoked or deactivated invitation cannot submit or resubmit author details',()=>{
 let s=addAgreement([],p,'Scope',at);const id=s[0].id;
 s=issueDemoInvitation(s,p,id,at);
 s=adminToggleAgreementLink(s,id,true,at);
 assert.equal(invitationActive(s[0],at),false);
 assert.throws(()=>authorSubmitDetailedAgreement(s,id,p.authorId,{authorDetails:{fullName:'Test Author'}},at));
 s=issueDemoInvitation(s,p,id,at);
 s=authorSubmitDetailedAgreement(s,id,p.authorId,{authorDetails:{fullName:'Test Author'}},at);
 s=revokeDemoInvitation(s,p,id,at);
 assert.throws(()=>authorSubmitDetailedAgreement(s,id,p.authorId,{authorDetails:{fullName:'Test Author'},editUnlockReason:'Correct name'},at));
});
