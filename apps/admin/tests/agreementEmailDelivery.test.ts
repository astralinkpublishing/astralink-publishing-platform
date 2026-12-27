import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {computeServerCanonicalAgreementSha256} from '../server/foundation/canonicalVerification.mjs';
import {createAgreementInvitationDelivery,buildAgreementInvitationEmail,createResendStagingDelivery} from '../server/author-identity/agreement-email.mjs';
const row={id:'REQ',authorId:'AUTHOR',authorName:'<Writer>',authorEmail:'writer@example.test',bookTitle:'<Book>',stage:'awaiting_signature',agreementExecuted:false,approvedSignatureOrder:'publisher_first',firstPartyPublisherSignature:{typedName:'Publisher'},approvedRevision:1,revision:1,approvedCanonicalSha256:'',signingWindowExpiresAt:'2099-01-01T00:00:00Z',approvedLegalText:'Synthetic approved legal fixture for the agreement email delivery test only. The publisher and author review the agreed publication terms before signing.',approvedExecutionMode:'first_party',agreedTotalPaise:100,selectedPlanSnapshot:{planId:'test',planName:'Fixture',version:'1',basePricePaise:100}};
row.approvedCanonicalSha256=computeServerCanonicalAgreementSha256(row,{approvedRevision:1});
const staff={uid:'staff',role:'admin',email:'staff@example.test',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
test('invitation email uses escaped template, private code and durable duplicate guard',async()=>{
 const db=createTransactionalFirestoreAdapter({'publishing_requests/REQ':row});
 let sends=0,issues=0,now=Date.now();
 const identity={getAuthorAccountOverview:async()=>({authorEmail:row.authorEmail,account:null}),issueAuthorInvitation:async()=>{issues++;return {invitation:{id:'INV',expiresAt:'2026-12-11'},invitationToken:'private-invitation-code'};}};
 const delivery={allows:()=>true,portalUrl:'https://author.staging-fixture.org',send:async(message:any)=>{sends++;assert.equal(message.to,row.authorEmail);assert.ok(message.html.includes('&lt;Book&gt;'));assert.ok(message.text.includes('private-invitation-code'));return {status:'accepted',providerId:'fixture-id'};}};
 const service=createAgreementInvitationDelivery({db,identity,delivery,clock:()=>new Date(now)});
 const out=await Promise.all([service.send(staff,'REQ',{expectedAttempt:0,resend:false}),service.send(staff,'REQ',{expectedAttempt:0,resend:false})]);
 assert.equal(sends,1);assert.equal(issues,1);assert.equal((await service.status(staff,'REQ')).status,'accepted');
 assert.ok(out.some(v=>v.status==='accepted'));
 assert.ok(!JSON.stringify(db.snapshotAll()).includes('private-invitation-code'));
 await assert.rejects(()=>service.send(staff,'REQ',{expectedAttempt:1,resend:true}),{code:'EMAIL_COOLDOWN'});
 now+=61000;await service.send(staff,'REQ',{expectedAttempt:1,resend:true});assert.equal(sends,2);
 await assert.rejects(()=>service.status({...staff,role:'customer'},'REQ'),{code:'FORBIDDEN'});
});
test('unconfigured, uncertain and invalid provider responses never silently send again',async()=>{
 const db=createTransactionalFirestoreAdapter({'publishing_requests/REQ':row});
 const identity={getAuthorAccountOverview:async()=>({authorEmail:row.authorEmail,account:null}),issueAuthorInvitation:async()=>({invitation:{id:'INV',expiresAt:'2026-12-11'},invitationToken:'private-code'})};
 const disabled=createAgreementInvitationDelivery({db,identity,delivery:null});
 await assert.rejects(()=>disabled.send(staff,'REQ',{expectedAttempt:0,resend:false}),{code:'EMAIL_DISABLED'});
 let calls=0;const delivery={allows:()=>true,portalUrl:'https://author.staging-fixture.org',send:async()=>{calls++;throw Error('provider timeout');}};
 const svc=createAgreementInvitationDelivery({db,identity,delivery});
 assert.equal((await svc.send(staff,'REQ',{expectedAttempt:0,resend:false})).status,'unknown');
 assert.equal((await svc.send(staff,'REQ',{expectedAttempt:1,resend:true})).status,'unknown');assert.equal(calls,1);
 assert.throws(()=>createResendStagingDelivery({emailMode:'staging_resend'},{}));
 assert.equal(createResendStagingDelivery({emailMode:'manual_draft'},{}),null);
 assert.throws(()=>buildAgreementInvitationEmail(row,'http://bad.invalid',null));
});

test('Resend adapter is fixed-target, allowlisted, idempotent and distinguishes acceptance from uncertainty',async()=>{
 const config={emailMode:'staging_resend',authorPortalUrl:'https://author.staging-fixture.org'};
 const env={ASTRALINK_BACKEND_MODE:'staging',ASTRALINK_STAGING_START_CONFIRMED:'true',ASTRALINK_STAGING_EMAIL_CONFIRMED:'true',ASTRALINK_STAGING_EMAIL_FROM:'test@example.test',ASTRALINK_STAGING_RESEND_API_KEY:'re_fixture_only_123456',ASTRALINK_STAGING_EMAIL_ALLOWLIST:'writer@example.test'};
 let calls=0;
 const provider=createResendStagingDelivery(config,env,async(url:any,opts:any)=>{calls++;assert.equal(url,'https://api.resend.com/emails');assert.equal(opts.redirect,'error');assert.equal(opts.headers['Idempotency-Key'],'astralink-staging-fixture-attempt');assert.deepEqual(JSON.parse(opts.body).to,[row.authorEmail]);return new Response(JSON.stringify({id:'fixture-id'}),{status:200});});
 assert.ok(provider);
 const msg=buildAgreementInvitationEmail(row,config.authorPortalUrl,null);
 assert.equal((await provider!.send({...msg,to:'other@example.test'},'fixture-attempt')).status,'failed');assert.equal(calls,0);
 assert.deepEqual(await provider!.send(msg,'fixture-attempt'),{status:'accepted',providerId:'fixture-id'});assert.equal(calls,1);
 const invalid=createResendStagingDelivery(config,env,async()=>new Response('{}',{status:200}));
 assert.equal((await invalid!.send(msg,'fixture-attempt')).status,'unknown');
 assert.throws(()=>createResendStagingDelivery(config,{...env,ASTRALINK_BACKEND_MODE:'production'}));
});
