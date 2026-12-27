import {readFileSync} from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {test} from 'node:test';
import {createHmac} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,collection,doc,getDoc,getDocs,query,setDoc,terminate,where} from 'firebase/firestore';
import {openPublishingEmulators,validatePersistenceEnvironment,demoProject} from '../server/foundation/firebase.mjs';
import {createPublishingHttpServer} from '../server/publishing-requests/runtime.mjs';
import {createPublishingRequestService} from '../server/publishing-requests/repository.mjs';
import {createZohoCanonicalSandboxAdapter} from '../server/commercial/zoho-canonical-sandbox.mjs';
import {TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog} from '../tests/fixtures/publishing-plan-catalog.mjs';

await test('isolated Auth, Firestore and Storage publishing integration',async t=>{
  const deps=openPublishingEmulators(), clients=[];
  const mailFixture=[];
  const agreementEmailDelivery={allows:email=>email==='asmwebsiteholder@example.test',portalUrl:'https://author.staging-fixture.org',send:async(message)=>{mailFixture.push(message);return {status:'accepted',providerId:'fixture-provider-id'};}};
  const sessions=new Map();
  const sandboxClock=()=>new Date('2026-12-06T10:00:00Z');
  const sandboxAdapter=createZohoCanonicalSandboxAdapter({
    confirmed:true,environment:'sandbox',accountId:'12345678',getSandboxAccessToken:async()=> 'fixture-token',clock:sandboxClock,
    fetcher:async(url,options)=>{
      const path=new URL(url).pathname;
      if(options.method==='POST'){
        const {amount,reference_number}=JSON.parse(options.body);
        const id='SESSION-'+(sessions.size+1);
        const created_time=sandboxClock().getTime()/1000;
        const session={payments_session_id:id,currency:'INR',amount,reference_number,created_time,expiry_time:created_time+900,status:'created',payments:[]};
        sessions.set(id,session);
        return Response.json({code:0,payments_session:session});
      }
      if(path.startsWith('/api/v1/paymentsessions/'))return Response.json({code:0,payments_session:sessions.get(path.split('/').at(-1))});
      const paymentId=path.split('/').at(-1);
      const session=[...sessions.values()].find(row=>row.payments.some(payment=>payment.payment_id===paymentId));
      return Response.json({code:0,payment:session&&{payment_id:paymentId,payments_session_id:session.payments_session_id,reference_number:session.reference_number,
        currency:'INR',status:'succeeded',amount:session.amount,amount_captured:session.amount,amount_refunded:0}});
    },
  });
  const webhookSigningKey='synthetic-webhook-test-key';
  const canonicalSandboxGateway={...sandboxAdapter,allows:email=>email==='asmwebsiteholder@example.test',widgetKey:'fixture-widget-key',
    portalOrigin:'https://author.staging-fixture.org',webhookSigningKey};
  const server=createPublishingHttpServer({...deps,planCatalog,agreementEmailDelivery,canonicalSandboxGateway,firstPartySigningEnabled:true,clock:()=> '2026-12-06T10:00:00.000Z'});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/api/v1/publishing-requests';
  async function actor(uid,staff=false,emailVerified=true) {
    const email=uid.toLowerCase()+'@example.test',password='isolated-test-password';
    await deps.auth.createUser({uid,email,emailVerified,password});
    await deps.native.doc(staff?'admins/'+uid:'author_accounts/'+uid).set(staff?{active:true,role:'admin'}:{firebaseUid:uid,authorId:'A-'+uid,roles:['customer','author'],authorWorkspaceEligible:true,status:'active'});
    const app=initializeApp({projectId:demoProject,apiKey:'fixture'},uid);
    const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
    const firestore=getFirestore(app);connectFirestoreEmulator(firestore,'127.0.0.1',8080);
    clients.push({app,firestore});
    const user=(await signInWithEmailAndPassword(auth,email,password)).user;
    return {uid,email,token:await user.getIdToken(),firestore};
  }
  async function api(who,method,path='',body,key='batch41a-test') {
    const res=await fetch(url+path,{method,headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json','Idempotency-Key':key},body:body&&JSON.stringify(body)});
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    return {status:res.status,data:await res.json()};
  }
  try {
    const a=await actor('authorA'),b=await actor('authorB'),staff=await actor('ops',true);
    const data={authorName:'A',authorEmail:a.email,bookTitle:'Manuscript',source:'online_request',planId:'elite_v1',manuscriptSummary:'one'};
    let id;
    await t.test('parallel creates commit one request, one audit and one replay record',async()=>{
      const responses=await Promise.all(Array.from({length:4},()=>api(a,'POST','',data)));
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,200,200,201]);
      id=responses[0].data.request.id;
      assert.ok(responses.every(r=>r.data.request.id===id && r.data.request.selectedPlanSnapshot.version==='1'));
      assert.equal((await deps.native.collection('publishing_request_audit_logs').where('entityId','==',id).get()).size,1);
      for(const change of [{authorPhone:'5551234'},{manuscriptSummary:'two'}]) assert.equal((await api(a,'POST','',{...data,...change})).status,409);
    });
    await t.test('transaction rollback and persistence on service reinitialization',async()=>{
      await assert.rejects(()=>deps.db.runTransaction(async tx=>{tx.create('publishing_requests/abort',{id:'abort'});tx.create('publishing_request_audit_logs/abort',{id:'abort'});throw Error('injected abort');}));
      assert.equal((await deps.db.getDoc('publishing_requests/abort')).exists,false);
      assert.equal((await deps.db.getDoc('publishing_request_audit_logs/abort')).exists,false);
      const other=openPublishingEmulators();
      try{assert.equal((await other.db.getDoc('publishing_requests/'+id)).get('authorUid'),a.uid);}finally{await other.close();}
      const service=createPublishingRequestService({db:deps.db});
      await assert.rejects(()=>service.createPublishingRequest({uid:a.uid,role:'author',email:a.email,emailVerified:true,tokenExpiresAtMs:Date.now()+60000},data,{idempotencyKey:'missing-catalog'}),e=>e.code==='PLAN_CATALOG_UNAVAILABLE');
    });
    await t.test('staff review, stale revision, ownership, private fields and equal-time pagination',async()=>{
      const patch={stage:'under_review',expectedRevision:1,internalNotes:'staff only'};
      const review=await Promise.all([api(staff,'PATCH','/'+id+'/review',patch),api(staff,'PATCH','/'+id+'/review',patch)]);
      assert.deepEqual(review.map(r=>r.status).sort(),[200,409]);
      assert.equal((await api(a,'GET','/'+id)).data.request.internalNotes,'');
      assert.equal((await api(b,'GET','/'+id)).status,403);
      assert.equal((await api(b,'PATCH','/'+id+'/review',patch)).status,403);
      assert.equal((await api(b,'GET')).data.items.length,0);
      assert.equal((await api(a,'POST','',{...data,bookTitle:'Second'},'second-book')).status,201);
      const first=await api(a,'GET','?limit=1'), next=await api(a,'GET','?limit=1&cursor='+first.data.nextCursor);
      assert.equal(next.data.items.length,1);assert.notEqual(first.data.items[0].id,next.data.items[0].id);
      assert.equal((await api(b,'GET','?cursor='+first.data.nextCursor)).status,400);
      assert.equal((await api(a,'GET','?limit=51')).status,400);
      assert.equal((await api(a,'GET','?cursor=invalid')).status,400);
      assert.equal((await api(a,'GET','?coordinatorName=ops')).status,403);
    });
    await t.test('rules deny private client paths and permit verified CRM/PPMS reads',async()=>{
      const anonymous=initializeApp({projectId:demoProject,apiKey:'fixture'},'anonymous');
      const client=getFirestore(anonymous);connectFirestoreEmulator(client,'127.0.0.1',8080);clients.push({app:anonymous,firestore:client});
      for(const db of [a.firestore,b.firestore,client]) for(const path of ['publishing_requests/'+id,'payment_records/p','author_accounts/authorA','publishing_request_audit_logs/a','catalogue_books/draft','idempotency_keys/k']){
        await assert.rejects(()=>getDoc(doc(db,path)),e=>e.code==='permission-denied');
        await assert.rejects(()=>setDoc(doc(db,path),{value:true}),e=>e.code==='permission-denied');
      }
      await deps.native.doc('leads/lead1').set({name:'Demo'});
      await deps.native.doc('projects/project1').set({authorEmail:a.email,authorId:'A-'+a.uid});
      assert.ok((await getDoc(doc(staff.firestore,'leads/lead1'))).exists());
      await assert.rejects(()=>getDoc(doc(a.firestore,'projects/project1')), {code:'permission-denied'});
      await assert.rejects(()=>getDoc(doc(b.firestore,'projects/project1')),e=>e.code==='permission-denied');
      await assert.rejects(()=>setDoc(doc(a.firestore,'agreements/executed'),{execution:true}),e=>e.code==='permission-denied');
    });
    await t.test('PPMS raw reads are staff-only and author sessions cannot bypass the projection', async () => {
      const authorId = 'A-' + a.uid;
      const ownProject = doc(a.firestore, 'projects/project1');
      const denyRead = ref => assert.rejects(() => getDoc(ref), { code: 'permission-denied' });
      const entitlement = deps.native.doc('author_accounts/' + a.uid);
      const original = (await entitlement.get()).data();

      await deps.native.doc('authors/' + authorId).set({ id: authorId, portalEmail: a.email });
      assert.equal((await deps.native.doc('admins/' + a.uid).get()).exists, false);
      assert.equal((await deps.native.doc('author_accounts/' + staff.uid).get()).exists, false);
      await denyRead(ownProject);
      assert.ok((await getDoc(doc(staff.firestore, 'projects/project1'))).exists());
      const ownedProjects = query(collection(a.firestore, 'projects'),
        where('authorId', '==', authorId), where('authorEmail', '==', a.email));
      await assert.rejects(()=>getDocs(ownedProjects), {code:'permission-denied'});
      await denyRead(doc(a.firestore, 'authors/' + authorId));
      await denyRead(doc(a.firestore, 'leads/lead1'));

      await deps.native.doc('projects/legacy-no-author-id').set({ authorEmail: a.email });
      await denyRead(doc(a.firestore, 'projects/legacy-no-author-id'));
      await entitlement.delete();
      await denyRead(ownProject);

      for (const override of [
        { status: 'pending_invite' }, { status: 'suspended' }, { status: 'revoked' },
        { firebaseUid: b.uid }, { authorId: 'A-' + b.uid }, { roles: ['customer'] },
        { roles: 'author' }, { authorWorkspaceEligible: false },
      ]) {
        await entitlement.set({ ...original, ...override });
        await denyRead(ownProject);
      }
      await entitlement.set(original);
      await denyRead(ownProject);

      const unverified = await actor('unverifiedAuthor', false, false);
      await deps.native.doc('projects/unverified').set({
        authorId: 'A-' + unverified.uid, authorEmail: unverified.email,
      });
      await denyRead(doc(unverified.firestore, 'projects/unverified'));
      const staffDoc = deps.native.doc('admins/' + staff.uid);
      await staffDoc.update({ role: 'unknown' });
      await denyRead(doc(staff.firestore, 'leads/lead1'));
      await staffDoc.update({ role: 'admin' });
    });

    await t.test('untrusted tokens, suspended, revoked, pending and unknown registry roles',async()=>{
      assert.equal((await api({token:'malformed'},'GET')).status,401);
      for (const status of ['suspended','revoked','pending_invite']) {
        await deps.native.doc('author_accounts/'+a.uid).update({status});
        assert.ok([401,403].includes((await api(a,'GET')).status));
      }
      await deps.auth.updateUser(b.uid,{disabled:true});
      assert.ok([401,403].includes((await api(b,'GET')).status));
      await deps.native.doc('admins/'+staff.uid).update({role:'unknown'});assert.equal((await api(staff,'GET')).status,403);
    });
    await t.test('Fast Track 1C central identity, invitation acceptance, activation and UID portal isolation', async () => {
      const baseRoot = 'http://127.0.0.1:' + server.address().port;
      async function apiRoot(who, method, path, body, key = 'ft1c-emu') {
        const res = await fetch(baseRoot + path, {
          method,
          headers: {
            Authorization: 'Bearer ' + who.token,
            'Content-Type': 'application/json',
            'Idempotency-Key': key,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        assert.equal(res.headers.get('cache-control'), 'private, no-store');
        return { status: res.status, data: await res.json() };
      }

      // Restore staff role & create fresh invited author user without pre-existing author_accounts doc
      await deps.native.doc('admins/' + staff.uid).set({ active: true, role: 'admin' });
      const invitedUid = 'invitedAuthorC';
      const invitedEmail = 'invitedauthorc@example.test';
      await deps.auth.createUser({
        uid: invitedUid,
        email: invitedEmail,
        emailVerified: true,
        password: 'isolated-test-password',
      });
      const appC = initializeApp({ projectId: demoProject, apiKey: 'fixture' }, invitedUid);
      const authC = getAuth(appC);
      connectAuthEmulator(authC, 'http://127.0.0.1:9099', { disableWarnings: true });
      const fsC = getFirestore(appC);
      connectFirestoreEmulator(fsC, '127.0.0.1', 8080);
      clients.push({ app: appC, firestore: fsC });
      const userC = (await signInWithEmailAndPassword(authC, invitedEmail, 'isolated-test-password')).user;
      const invitedActor = { uid: invitedUid, email: invitedEmail, token: await userC.getIdToken(), firestore: fsC };

      const authorId = 'AUTH-EMU-1C';
      const asmCreated=await api(staff,'POST','',{authorId,authorName:'Author C',authorEmail:invitedEmail,bookTitle:'ASM agreement emulator',source:'offline',planId:'elite_v1'},'asm-emu-create');
      assert.equal(asmCreated.status,201,JSON.stringify(asmCreated.data));
      const asmId=asmCreated.data.request.id;
      const asmPath='/api/v1/publishing-requests/'+asmId;
      const asmReview=await apiRoot(staff,'PATCH',asmPath+'/review',{stage:'consultation',expectedRevision:asmCreated.data.request.revision});
      assert.equal(asmReview.status,200,JSON.stringify(asmReview.data));
      const asmApproval=await apiRoot(staff,'POST',asmPath+'/approve',{expectedRevision:asmReview.data.request.revision,sendForSignature:true,executionMode:'first_party',legalText:'Synthetic agreement for isolated Firebase emulator testing only. The approved commercial schedule is incorporated and both parties consent electronically.'});
      assert.equal(asmApproval.status,200,JSON.stringify(asmApproval.data));
      await deps.native.doc('crm_authors/' + authorId).set({
        id: authorId,
        name: 'Author C',
        email: invitedEmail,
        phone: '+919999999999',
        registrationSource: 'offline',
        linkedPublishingRequestIds: [asmId],
        linkedProjectIds: ['PROJ-EMU-C'],
        status: 'onboarding',
        revision: 1,
      });
      await deps.native.doc('projects/PROJ-EMU-C').set({
        id: 'PROJ-EMU-C',
        state: 'active',
        authorId,
        title: 'Offline Flexible Book',
        internalNotes: 'CONFIDENTIAL_STAFF_NOTE',
      });
      await deps.native.doc('projects/PROJ-EMU-OTHER').set({
        id: 'PROJ-EMU-OTHER',
        authorId: 'AUTH-OTHER',
        title: 'Another Author Book',
        internalNotes: 'OTHER_SECRET',
      });

      // 1. Staff direct UID linking without holder proof is rejected
      assert.equal(
        (await apiRoot(staff, 'POST', `/api/v1/author-accounts/${authorId}/link-uid`, { firebaseUid: invitedUid })).status,
        403,
      );

      // 2. Staff issues single-use hashed invitation
      const invRes = await apiRoot(
        staff,
        'POST',
        `/api/v1/author-accounts/${authorId}/invitations`,
        { expiresInHours: 48 },
        'ft1c-inv-1',
      );
      assert.equal(invRes.status, 201);
      const { invitation, invitationToken } = invRes.data;
      assert.ok(invitationToken);

      // Candidate rules deny client access to Fast Track 1C private collections
      for (const path of [
        `author_invitations/${invitation.id}`,
        `author_uid_links/${invitedUid}`,
        'author_identity_audit_logs/ev1',
        `approved_authors/${authorId}`,
      ]) {
        await assert.rejects(() => getDoc(doc(invitedActor.firestore, path)), (e) => e.code === 'permission-denied');
        await assert.rejects(() => setDoc(doc(invitedActor.firestore, path), { ok: true }), (e) => e.code === 'permission-denied');
      }

      // 3. Wrong user cannot accept invitation
      const wrongAccept = await apiRoot(
        staff,
        'POST',
        '/api/v1/author-invitations/accept',
        { invitationId: invitation.id, invitationToken },
        'ft1c-accept-wrong',
      );
      assert.equal(wrongAccept.status, 403);

      // 4. Verified account holder accepts invitation (links UID, keeps workspace inactive)
      const acceptRes = await apiRoot(
        invitedActor,
        'POST',
        '/api/v1/author-invitations/accept',
        { invitationId: invitation.id, invitationToken },
        'ft1c-accept-ok',
      );
      assert.equal(acceptRes.status, 200);
      assert.equal(acceptRes.data.account.authorWorkspaceEligible, false);
      assert.equal(acceptRes.data.account.status, 'linked');

      // 5. Replayed invitation acceptance is rejected
      const replayRes = await apiRoot(
        invitedActor,
        'POST',
        '/api/v1/author-invitations/accept',
        { invitationId: invitation.id, invitationToken },
        'ft1c-accept-replay',
      );
      assert.equal(replayRes.status, 409);

      // 6. Portal denied before authorized activation
      assert.equal((await apiRoot(invitedActor, 'GET', '/api/v1/author-portal/workspace')).status, 403);

      // ASM-01: real Auth + invitation + canonical signature + Firestore + immutable Storage.
      const agreementList=await apiRoot(invitedActor,'GET','/api/v1/agreement-reviews');
      assert.equal(agreementList.status,200,JSON.stringify(agreementList.data));
      assert.ok(agreementList.data.agreements.some(row=>row.agreementId===asmId));
      const initialReview=await apiRoot(invitedActor,'GET',asmPath+'/agreement-review');
      assert.equal(initialReview.status,200,JSON.stringify(initialReview.data));
      const bind=view=>({expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256});
      const accepted=await apiRoot(invitedActor,'POST',asmPath+'/agreement-review',{...bind(initialReview.data.agreement),decision:'accepted'});
      assert.equal(accepted.status,200,JSON.stringify(accepted.data));
      const authorInput={...bind(accepted.data.agreement),typedName:'Author C',consent:true,consentVersion:'1.0.0'};
      const authored=await apiRoot(invitedActor,'POST',asmPath+'/author-signature',authorInput);
      assert.equal(authored.status,200,JSON.stringify(authored.data));
      assert.equal(authored.data.agreement.executed,false);
      const publisherInput={...bind(authored.data.agreement),typedName:'Publisher C',consent:true,consentVersion:'1.0.0'};
      assert.equal((await apiRoot(invitedActor,'POST',asmPath+'/publisher-signature',publisherInput)).status,403);
      const executed=await apiRoot(staff,'POST',asmPath+'/publisher-signature',publisherInput);
      assert.equal(executed.status,200,JSON.stringify(executed.data));
      assert.equal(executed.data.request.agreementExecuted,true);
      assert.equal(executed.data.request.executionMethod,'first_party_electronic_acceptance');
      const archiveId=executed.data.request.executionArchiveId;
      const archived=(await deps.native.doc('agreement_execution_archives/'+archiveId).get()).data();
      assert.equal(archived.authorUid,invitedUid);
      assert.equal(archived.artifactStatus,'signed_pdf_archived');
      const downloadPath=asmPath+'/agreement-pdf/'+archived.revision;
      const download=await apiRoot(invitedActor,'GET',downloadPath);
      assert.equal(download.status,200,JSON.stringify(download.data));
      assert.equal(Buffer.from(download.data.base64,'base64').subarray(0,5).toString(),'%PDF-');
      assert.equal(download.data.sha256,archived.artifact.sha256);
      const asmOutsider=await actor('asmOutsider');
      assert.equal((await apiRoot(asmOutsider,'GET',downloadPath)).status,403);
      for(const db of [invitedActor.firestore,staff.firestore,asmOutsider.firestore]){
        await assert.rejects(()=>getDoc(doc(db,'agreement_execution_archives/'+archiveId)),{code:'permission-denied'});
        await assert.rejects(()=>setDoc(doc(db,'agreement_execution_archives/'+archiveId),{tampered:true}),{code:'permission-denied'});
      }
      const directPdf=await fetch('http://127.0.0.1:9199/v0/b/'+demoProject+'.appspot.com/o/'+encodeURIComponent(archived.artifact.objectKey)+'?alt=media',{headers:{Authorization:'Firebase '+invitedActor.token}});
      assert.equal(directPdf.status,403);
      assert.equal((await apiRoot(staff,'POST',asmPath+'/publisher-signature',publisherInput)).data.request.revision,executed.data.request.revision);
      assert.equal((await apiRoot(staff,'POST',asmPath+'/revisions',{expectedRevision:executed.data.request.revision,reason:'Attempt to reopen executed agreement'})).status,409);

      // 7. Staff activates offline flexible-installment workspace without full payment
      const actRes = await apiRoot(
        staff,
        'POST',
        `/api/v1/author-accounts/${authorId}/activate`,
        { expectedRevision: acceptRes.data.account.revision, authorizedProjectId: 'PROJ-EMU-C', paymentArrangementNote:'Approved synthetic installment schedule' },
        'ft1c-activate',
      );
      assert.equal(actRes.status, 200);
      assert.equal(actRes.data.account.status, 'active');
      assert.equal(actRes.data.account.authorWorkspaceEligible, true);

      // 8. UID-based Author Portal returns own project stripped of internalNotes and blocks cross-author project
      const portalRes = await apiRoot(invitedActor, 'GET', '/api/v1/author-portal/workspace');
      assert.equal(portalRes.status, 200, JSON.stringify(portalRes.data));
      assert.equal(portalRes.data.authorId, authorId);
      assert.equal(portalRes.data.projects.length, 1);
      assert.equal(portalRes.data.projects[0].internalNotes, undefined);
      assert.equal(
        (await apiRoot(invitedActor, 'GET', '/api/v1/author-portal/projects/PROJ-EMU-OTHER')).status,
        403,
      );

      if (deps.privateStorage) {
        const root = '/api/v1/publishing-projects/PROJ-EMU-C';
        const reserve = await apiRoot(invitedActor, 'POST', root+'/files',
          {name:'chapter.txt',size:7,category:'manuscript'}, 'ft2-reserve');
        assert.equal(reserve.status, 201, JSON.stringify(reserve.data));
        const p = root+'/files/'+reserve.data.id;
        const res = await fetch(baseRoot+p+'/content', {
          method:'PUT', headers:{Authorization:'Bearer '+invitedActor.token,'Content-Type':'application/octet-stream'},
          body:Buffer.from('Chapter'),
        });
        assert.equal(res.status, 200, await res.clone().text());
        assert.equal((await res.json()).status, 'quarantined');
        const object = await deps.native.doc('private_publishing_files/'+reserve.data.id).get();
        const bucket = demoProject+'.appspot.com';
        const direct = await fetch('http://127.0.0.1:9199/v0/b/'+bucket+'/o/'+encodeURIComponent(object.get('objectKey'))+'?alt=media',
          {headers:{Authorization:'Firebase '+invitedActor.token}});
        assert.equal(direct.status, 403);
        assert.equal((await apiRoot(invitedActor,'POST',p+'/download-grant')).status,403);
        const review = await apiRoot(staff,'PATCH',p+'/review',{status:'approved',expectedRevision:2},'ft2-clear');
        assert.equal(review.status,200,JSON.stringify(review.data));
        const grant = await apiRoot(invitedActor,'POST',p+'/download-grant');
        assert.equal(grant.status,200,JSON.stringify(grant.data));
        const saved = await fetch(baseRoot+p+'/content',{headers:{
          Authorization:'Bearer '+invitedActor.token,'X-Download-Grant':grant.data.grant}});
        assert.equal(saved.status,200);
        assert.equal(await saved.text(),'Chapter');
        const submission = await apiRoot(invitedActor,'POST',root+'/submissions/manuscript',{fileId:reserve.data.id},'ft2-submit');
        assert.equal(submission.status,201,JSON.stringify(submission.data));
        assert.equal(submission.data.workflowStatus,'pending_review');
        const outsider = await actor('storageOutsider');
        assert.equal((await apiRoot(outsider,'GET',root+'/submissions/manuscript')).status,403);
        assert.equal((await deps.native.collection('publishing_tasks').where('sourceId','==',submission.data.id).get()).size,1);

        const projectsPath = '/api/v1/publishing-projects';
        const newProject = {authorId,title:'Emulator workflow',plan:'Infinity'};
        assert.equal((await apiRoot(invitedActor,'POST',projectsPath,newProject,'ft2-unauthorized-project')).status,403);
        const created = await apiRoot(staff,'POST',projectsPath,newProject,'ft2-project-create');
        assert.equal(created.status,201,JSON.stringify(created.data));
        assert.equal((await apiRoot(staff,'POST',projectsPath,newProject,'ft2-project-create')).data.id,created.data.id);
        const reviewPath=root+'/submissions/manuscript/'+submission.data.id;
        const underReview=await apiRoot(staff,'PATCH',reviewPath,{status:'under_review',expectedRevision:1},'ft2-review-start');
        assert.equal(underReview.status,200,JSON.stringify(underReview.data));
        const approvedSubmission=await apiRoot(staff,'PATCH',reviewPath,{status:'approved',expectedRevision:2},'ft2-review-approve');
        assert.equal(approvedSubmission.status,200,JSON.stringify(approvedSubmission.data));
        const dashboard=await apiRoot(staff,'GET','/api/v1/publishing-operations/dashboard');
        assert.equal(dashboard.status,200,JSON.stringify(dashboard.data));
        assert.ok(dashboard.data.open.some(task=>task.projectId==='PROJ-EMU-C'&&task.kind==='editing'));
        const blocked=await apiRoot(staff,'PATCH',root+'/advance',{
          milestone:'proofreading',expectedRevision:1,decision:'approved',
        },'ft2-blocked');
        assert.equal(blocked.status,409,JSON.stringify(blocked.data));
        const editor=await apiRoot(staff,'PATCH',root+'/advance',{
          milestone:'editing',expectedRevision:1,decision:'approved',
        },'ft2-edit');
        assert.equal(editor.status,200,JSON.stringify(editor.data));
        assert.equal(editor.data.milestones.editing.state,'approved');
        const refreshedEntitlement=await deps.db.getDoc('author_accounts/'+invitedUid);
        actRes.data.account.revision=refreshedEntitlement.data().revision;
      }

      // 9. Suspend immediately blocks portal access
      const suspRes = await apiRoot(
        staff,
        'POST',
        `/api/v1/author-accounts/${authorId}/suspend`,
        { expectedRevision: actRes.data.account.revision, reason: 'Emulator suspension check' },
        'ft1c-suspend',
      );
      assert.equal(suspRes.status, 200);
      assert.ok([401, 403].includes((await apiRoot(invitedActor, 'GET', '/api/v1/author-portal/workspace')).status));
    });
    await t.test('Retired copy ordering, offline payment transactions and provider isolation',async()=>{
      const buyer=await actor('commercialBuyer');
      const unrelated=await actor('commercialUnrelated');
      const authorId='A-'+buyer.uid;
      const projectId='P-COMMERCIAL-EMU';
      await deps.native.doc('author_accounts/'+buyer.uid).update({authorizedProjectIds:[projectId]});
      await deps.native.doc('author_uid_links/'+buyer.uid).set({authorId});
      await deps.native.doc('projects/'+projectId).set({id:projectId,authorId,bookId:'BOOK-2C',state:'active'});
      const contract={id:'AGR-2C',projectId,authorId,bookId:'BOOK-2C',revision:'b'.repeat(64),
        executed:true,executedAt:'2026-12-05T10:00:00Z',amountMinor:10000,currency:'INR',payment:'required',paymentSource:'authorized_offline',
        editions:[{id:'PRINT',format:'paperback',print:true,authorCopies:3,medusaVariantId:'variant-fixture'}]};
      await deps.native.doc('ppms_trusted_completion_evidence/'+projectId).set({contract});
      const root='http://127.0.0.1:'+server.address().port+'/api/v1/publishing-projects/'+projectId+'/commercial';
      async function call(who,method,path,body,key='fixture'){
        const result=await fetch(root+path,{method,headers:{Authorization:'Bearer '+who.token,
          'Content-Type':'application/json','Idempotency-Key':key},body:body&&JSON.stringify(body)});
        assert.equal(result.headers.get('cache-control'),'private, no-store');
        return {status:result.status,data:await result.json()};
      }
      for (const who of [buyer,staff,unrelated]) {
        for (const [method,route] of [['PATCH','/pricing'],['GET','/catalog'],['GET','/orders'],
          ['POST','/orders'],['PATCH','/orders/fixture']]) {
          const response=await call(who,method,route,method==='GET'?undefined:{editionId:'PRINT'});
          assert.equal(response.status,410);
          assert.equal(response.data.code,'AUTHOR_COPIES_REMOVED');
        }
      }
      assert.equal((await deps.native.collection('author_copy_orders').limit(1).get()).empty,true);
      const schedule={mode:'full',installments:[{label:'Balance',dueDate:'2026-12-15',amountPaise:10000}]};
      assert.equal((await call(staff,'POST','/schedule',schedule,'plan')).status,200);
      assert.equal((await call(staff,'POST','/payments/zoho',{reference:'Z',expectedRevision:1},'zoho')).status,503);
      const paid=await call(staff,'POST','/payments/offline',{reference:'EMU-CASH',amountPaise:4000,method:'cash',expectedRevision:1},'paid');
      assert.equal(paid.status,200,JSON.stringify(paid.data));
      assert.equal(paid.data.outstandingPaise,6000);
      assert.equal((await call(buyer,'GET','/schedule')).data.plan.paidPaise,4000);
      assert.equal((await call(unrelated,'GET','/schedule')).status,403);
      assert.equal((await call(buyer,'GET','/payments')).status,403);
      for (const path of ['project_payment_plans/'+projectId,'author_copy_orders/fixture','author_copy_inventory_operations/fixture']) {
        await assert.rejects(()=>getDoc(doc(buyer.firestore,path)),{code:'permission-denied'});
        await assert.rejects(()=>setDoc(doc(buyer.firestore,path),{client:true}),{code:'permission-denied'});
      }
      const dashboard=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1/commercial/dashboard',
        {headers:{Authorization:'Bearer '+staff.token}});
      assert.equal(dashboard.status,200);
      assert.ok((await dashboard.json()).dues.some(row=>row.projectId===projectId));
    });
    await t.test('ASM release: manual request, CRM, publisher-first signature, invitation, archive and commercial handoff over HTTP',async()=>{
      const holder=await actor('asmReleaseHolder');
      // Fresh verified Firebase user, not a pre-granted author entitlement.
      await deps.native.doc('author_accounts/'+holder.uid).delete();
      const root='http://127.0.0.1:'+server.address().port+'/api/v1';
      async function call(who,method,path,body,key='asm-release'){
        const res=await fetch(root+path,{method,headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json','Idempotency-Key':key},body:body===undefined?undefined:JSON.stringify(body)});
        assert.equal(res.headers.get('cache-control'),'private, no-store');
        return {status:res.status,data:await res.json()};
      }
      async function ok(who,method,path,body,key,status=200){
        const result=await call(who,method,path,body,key);
        assert.equal(result.status,status,method+' '+path+': '+JSON.stringify(result.data));
        return result.data;
      }
      const title='ASM release synthetic book';
      const {request:created}=await ok(staff,'POST','/publishing-requests',{source:'offline',planId:'elite_v1',authorName:'Release Writer',authorEmail:holder.email,authorPhone:'9999999999',bookTitle:title},'asm-release-create',201);
      const path='/publishing-requests/'+created.id;
      const {request:consulted}=await ok(staff,'PATCH',path+'/review',{stage:'consultation',expectedRevision:created.revision});
      const {request:prepared}=await ok(staff,'POST','/crm/agreement-authors/'+created.id,{expectedRevision:consulted.revision});
      assert.ok(prepared.authorId);
      assert.equal(prepared.authorUid,null);
      const legalText='Synthetic publishing contract for isolated emulator acceptance only. Paperback printing and complimentary author copies follow the approved commercial schedule. Proofreading, ISBN and publication are included in this synthetic fixture.';
      const {request:draft}=await ok(staff,'PATCH',path+'/legal-draft',{expectedRevision:prepared.revision,expectedDraftVersion:0,text:legalText});
      const {request:approved}=await ok(staff,'POST',path+'/approve',{expectedRevision:draft.revision,expectedDraftVersion:draft.legalDraft.version,legalText,sendForSignature:true,executionMode:'first_party',publisherSignature:{typedName:'Release Publisher',consent:true,consentVersion:'1.0.0'}});
      assert.equal(approved.approvedSignatureOrder,'publisher_first');
      assert.equal(approved.agreementExecuted,false);
      assert.equal((await call(holder,'GET',path+'/agreement-review')).status,403);
      const before=await ok(holder,'GET','/my-agreement-requests');
      assert.ok(!before.requests.some(row=>row.agreementId===created.id));
      const invite=await ok(staff,'POST','/author-accounts/'+prepared.authorId+'/invitations',{expiresInHours:72},'asm-release-invite',201);
      const accepted=await ok(holder,'POST','/author-invitations/accept',{invitationId:invite.invitation.id,invitationToken:invite.invitationToken},'asm-release-accept');
      assert.equal(accepted.account.authorWorkspaceEligible,false);
      const ready=await ok(holder,'GET','/my-agreement-requests');
      assert.equal(ready.requests.find(row=>row.agreementId===created.id)?.status,'ready');
      const {agreement:view}=await ok(holder,'GET',path+'/agreement-review');
      assert.equal(view.publisherSignature.typedName,'Release Publisher');
      const signature={expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName:'Release Writer',consent:true,consentVersion:'1.0.0',acceptReview:true};
      const {agreement:executed}=await ok(holder,'POST',path+'/author-signature',signature);
      assert.equal(executed.executed,true);assert.equal(executed.pdfAvailable,true);
      assert.equal((await ok(holder,'POST',path+'/author-signature',signature)).agreement.requestRevision,executed.requestRevision);
      const {request:signed}=await ok(staff,'GET',path);
      const file=await ok(holder,'GET',path+'/agreement-pdf/'+view.approvedRevision);
      assert.equal(Buffer.from(file.base64,'base64').subarray(0,5).toString(),'%PDF-');
      assert.equal((await call(staff,'POST',path+'/revisions',{expectedRevision:signed.revision,reason:'Attempt to reopen executed agreement'})).status,409);
      const completed=await ok(holder,'GET','/my-agreement-requests');
      assert.equal(completed.requests.find(row=>row.agreementId===created.id)?.status,'completed');
      assert.equal((await call(holder,'GET','/author-portal/workspace')).status,403);
      const preFinance=await ok(holder,'GET',path+'/payment-summary');
      assert.equal(preFinance.status,'awaiting_project');assert.equal(preFinance.paidPaise,null);assert.equal(preFinance.paymentCollectionEnabled,false);
      // Offline activation remains explicitly authorized, not a side effect of signature.
      const activatePath='/author-accounts/'+prepared.authorId+'/activate';
      const activationInput={expectedRevision:accepted.account.revision,publishingRequestId:created.id};
      assert.equal((await call(staff,'POST',activatePath,activationInput,'asm-release-activate-missing')).data.code,'OFFLINE_PAYMENT_ARRANGEMENT_REQUIRED');
      await ok(staff,'POST',activatePath,{...activationInput,paymentArrangementNote:'Approved synthetic installment schedule'},'asm-release-activate');
      const project=await ok(staff,'POST','/publishing-projects',{authorId:prepared.authorId,title,plan:'Elite'},'asm-release-project',201);
      const candidates=await ok(staff,'GET',path+'/finance-link');
      assert.ok(candidates.items.some(p=>p.id===project.id));
      await ok(staff,'POST',path+'/finance-link',{projectId:project.id,expectedRevision:signed.revision});
      const commercial='/publishing-projects/'+project.id+'/commercial';
      assert.equal((await call(staff,'GET',commercial+'/catalog')).status,410);
      const scope=await ok(staff,'GET',path+'/production-scope');
      const spec={agreementRevision:scope.agreementRevision,projectRevision:scope.projectRevision,confirmed:true,excerpt:legalText,manuscriptChecks:['proofreading'],editions:[{format:'paperback',language:'English',isbn:true,print:true,publish:true,distribute:false,authorCopies:scope.includedAuthorCopies}]};
      assert.equal((await ok(staff,'POST',path+'/production-scope',spec)).confirmed,true);
      assert.equal((await call(holder,'GET',commercial+'/catalog')).status,410);
      assert.equal((await ok(holder,'GET',commercial+'/signed-terms')).terms.includedAuthorCopies,scope.includedAuthorCopies);
      assert.equal((await ok(holder,'GET',commercial+'/signed-terms')).terms.royaltyTerms,scope.royaltyTerms);
      const beforeSchedule=await ok(staff,'GET',path+'/payment-summary');
      assert.equal(beforeSchedule.status,'awaiting_schedule');assert.equal(beforeSchedule.canPrepare,true);
      assert.equal((await call(staff,'POST',commercial+'/schedule',{mode:'full',installments:[{label:'Publishing fee',dueDate:'2026-12-15',amountPaise:signed.agreedTotalPaise}]},'asm-release-invalid-schedule')).status,409);
      const prepareInput={agreementRevision:beforeSchedule.agreementRevision};
      assert.equal((await call(holder,'POST',path+'/prepare-payment-schedule',prepareInput,'asm-author-denied')).status,403);
      const schedule=await ok(staff,'POST',path+'/prepare-payment-schedule',prepareInput,'asm-release-schedule');
      assert.equal(schedule.paidPaise,0);
      assert.equal(schedule.outstandingPaise,signed.agreedTotalPaise);
      assert.equal(schedule.installments[0].dueDate,'2026-12-06');
      assert.equal((await ok(staff,'POST',path+'/prepare-payment-schedule',prepareInput,'asm-release-schedule')).outstandingPaise,signed.agreedTotalPaise);
      const partial=Math.floor(signed.agreedTotalPaise/2);
      const ledger=(await ok(staff,'GET',commercial+'/schedule')).plan;
      await ok(staff,'POST',commercial+'/payments/offline',{reference:'asm-release-partial',amountPaise:partial,method:'upi',expectedRevision:ledger.revision},'asm-release-partial');
      const balance=await ok(holder,'GET',path+'/payment-summary');
      assert.equal(balance.paidPaise,partial);assert.equal(balance.outstandingPaise,signed.agreedTotalPaise-partial);
      assert.equal(balance.status,'outstanding');assert.equal(balance.paymentCollectionEnabled,false);
      // Exercise new financial record routes with the actual authenticated HTTP
      // and Firestore transaction boundary, not only an in-memory fixture.
      const records=await ok(holder,'GET',path+'/financial-records');
      assert.equal(records.items.length,1);
      const receipt=records.items[0];
      assert.equal(receipt.amountPaise,partial);assert.equal(receipt.status,'recorded');assert.equal(receipt.isTaxDocument,false);
      assert.equal('reference' in receipt,false);assert.equal('recordedBy' in receipt,false);
      // b was deliberately disabled earlier in this same integration suite.
      // Check revoked authentication separately from authenticated cross-author denial.
      assert.equal((await call(b,'GET',path+'/financial-records')).status,401);
      const financeOutsider=await actor('asmFinanceOutsider');
      const deniedList=await call(financeOutsider,'GET',path+'/financial-records');
      assert.equal(deniedList.status,403);assert.equal(deniedList.data.code,'FORBIDDEN');
      const deniedRecord=await call(financeOutsider,'GET',path+'/financial-records/'+receipt.id);
      assert.equal(deniedRecord.status,403);assert.equal(deniedRecord.data.code,'FORBIDDEN');
      assert.equal((await ok(holder,'GET',path+'/financial-records/'+receipt.id)).id,receipt.id);
      const current=(await ok(staff,'GET',commercial+'/schedule')).plan;
      const calculation={expectedRevision:current.revision,taxableInputPaise:signed.agreedTotalPaise,rateBps:0,mode:'inclusive',supply:'intra',classification:'9989'};
      const preview=await ok(staff,'POST',commercial+'/invoice-preview',calculation,'asm-finance-preview');
      assert.equal(preview.totalPaise,signed.agreedTotalPaise);assert.equal(preview.canIssue,false);
      const reviewInput={calculation,confirmed:true,reviewReference:'Emulator-only arithmetic fixture; not tax advice'};
      assert.equal((await call(holder,'POST',commercial+'/invoice-review',reviewInput,'asm-review-denied')).status,403);
      const review=await ok(staff,'POST',commercial+'/invoice-review',reviewInput,'asm-review-saved');
      assert.equal(review.canIssue,false);
      assert.equal((await ok(staff,'POST',commercial+'/invoice-review',reviewInput,'asm-review-saved')).id,review.id);
      const history=await ok(staff,'GET',commercial+'/invoice-review');
      assert.equal(history.items.length,1);assert.equal(history.items[0].id,review.id);
      assert.equal((await call(holder,'GET',commercial+'/invoice-review')).status,403);
      assert.equal((await call(staff,'POST',commercial+'/books-review-check',{reviewId:review.id,expectedRevision:current.revision},'asm-books-unconfigured')).status,409);
      assert.equal((await ok(staff,'GET',commercial+'/schedule')).plan.revision,current.revision);
      for(const clientDb of [holder.firestore,staff.firestore])for(const privatePath of ['commercial_invoice_reviews/'+review.id,'commercial_credit_reviews/fixture','commercial_books_invoice_bindings/'+project.id]){
        await assert.rejects(()=>getDoc(doc(clientDb,privatePath)),{code:'permission-denied'});
        await assert.rejects(()=>setDoc(doc(clientDb,privatePath),{tampered:true}),{code:'permission-denied'});
      }
      await ok(staff,'POST',commercial+'/payments/reverse',{receiptId:receipt.id,expectedRevision:current.revision,reason:'Synthetic correction'},'asm-finance-reverse');
      const corrected=await ok(holder,'GET',path+'/financial-records/'+receipt.id);
      assert.equal(corrected.status,'reversed');assert.equal(corrected.correction.amountPaise,partial);
      assert.equal((await ok(staff,'GET',commercial+'/invoice-review')).items[0].current,false);
      for(const db of [holder.firestore,staff.firestore])for(const privatePath of ['agreement_finance_bindings/'+project.id,'agreement_project_bindings/'+created.id]){
        await assert.rejects(()=>getDoc(doc(db,privatePath)),{code:'permission-denied'});
        await assert.rejects(()=>setDoc(doc(db,privatePath),{tampered:true}),{code:'permission-denied'});
      }
    });
    await t.test('cross-repository website client through verified request, publisher-first invitation, signature and private PDF',async()=>{
      const holder=await actor('asmWebsiteHolder');
      await deps.native.doc('author_accounts/'+holder.uid).delete();
      const root='http://127.0.0.1:'+server.address().port+'/api/v1';
      async function call(who,method,path,body,key='website-fixture'){
        const res=await fetch(root+path,{method,headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json','Idempotency-Key':key},body:body===undefined?undefined:JSON.stringify(body)});
        return {status:res.status,data:await res.json()};
      }
      // Exact MAIN-30 source snapshot (test-only, no deployed dependency).
      const source=readFileSync(process.env.ASTRALINK_MAIN30_CANONICAL_CLIENT_PATH||new URL('../tests/fixtures/main30-canonical-request-client.ts.txt',import.meta.url),'utf8');
      const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
      const client=await import('data:text/javascript;base64,'+Buffer.from(output+'\n//# sourceURL=main30-canonical-request-client.ts').toString('base64'));
      const target={apiUrl:root.replace(/\/api\/v1$/,''),authorPortalUrl:'https://author.staging-fixture.org'};
      const unverified=await actor('asmWebsiteUnverified',false,false);
      await deps.native.doc('author_accounts/'+unverified.uid).delete();
      await assert.rejects(()=>client.loadCanonicalPlans(target,unverified.token),{code:'EMAIL_NOT_VERIFIED'});
      const cors=await fetch(root+'/website-publishing-requests',{method:'OPTIONS',headers:{Origin:'http://127.0.0.1:3000','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type,idempotency-key'}});
      assert.equal(cors.status,204);assert.equal(cors.headers.get('access-control-allow-origin'),'http://127.0.0.1:3000');
      const denied=await fetch(root+'/website-publishing-requests',{method:'OPTIONS',headers:{Origin:'https://unapproved.invalid','Access-Control-Request-Method':'POST'}});
      assert.equal(denied.status,403);
      const plans=await call(holder,'GET','/website-publishing-plans');
      assert.equal(plans.status,200,JSON.stringify(plans.data));
      const plan=plans.data.plans.find(p=>p.planId==='elite_v1');
      const input={planId:plan.planId,planVersion:plan.version,authorName:'Website Writer',authorPhone:'9999999999',bookTitle:'Synthetic website request',language:'Marathi',genre:'Historical fiction',pageCount:120,requirements:'Proofreading enquiry'};
      assert.equal((await call(holder,'POST','/website-publishing-requests',{...input,source:'offline'})).status,400);
      for(const genre of [123,'x'.repeat(101)])assert.equal((await call(holder,'POST','/website-publishing-requests',{...input,genre})).status,400);
      assert.equal((await call(holder,'POST','/website-publishing-requests',{...input,planVersion:'stale'})).status,409);
      const actualPlans=await client.loadCanonicalPlans(target,holder.token);
      assert.deepEqual(actualPlans,plans.data.plans);
      const first=await client.submitCanonicalRequest(target,holder.token,input,'website-fixture');
      const replay=await client.submitCanonicalRequest(target,holder.token,input,'website-fixture');
      assert.deepEqual(replay,first);
      await assert.rejects(()=>client.submitCanonicalRequest(target,holder.token,{...input,planVersion:'stale'},'stale-web'),{code:'PLAN_VERSION_STALE'});
      const id=first.id;
      const stored=(await deps.native.doc('publishing_requests/'+id).get()).data();
      assert.equal(stored.authorUid,holder.uid);assert.equal(stored.authorEmail,holder.email);assert.equal(stored.source,'online_request');
      assert.match(stored.manuscriptSummary,/Genre: Historical fiction/);
      assert.equal(stored.agreedTotalPaise,plan.basePricePaise);assert.equal(stored.paymentReady,false);
      assert.equal((await deps.native.doc('author_accounts/'+holder.uid).get()).exists,false);
      const status=await client.loadCanonicalRequestStatuses(target,holder.token);
      assert.equal(status.requests.find(r=>r.agreementId===id)?.status,'received');
      const statusOutsider=await actor('asmWebsiteStatusOutsider');
      assert.equal((await client.loadCanonicalRequestStatuses(target,statusOutsider.token)).requests.some(r=>r.agreementId===id),false);
      assert.equal((await call(holder,'GET','/author-portal/workspace')).status,403);
      assert.equal((await call(staff,'GET','/publishing-requests/'+id)).data.request.id,id);
      async function ok(who,method,path,body,key,status=200){
        const result=await call(who,method,path,body,key);
        assert.equal(result.status,status,method+' '+path+': '+JSON.stringify(result.data));
        return result.data;
      }
      const path='/publishing-requests/'+id;
      const {request:consulted}=await ok(staff,'PATCH',path+'/review',{stage:'consultation',expectedRevision:stored.revision});
      const underReview=await client.loadCanonicalRequestStatuses(target,holder.token);
      assert.equal(underReview.requests.find(r=>r.agreementId===id)?.status,'preparing');
      const {request:prepared}=await ok(staff,'POST','/crm/agreement-authors/'+id,{expectedRevision:consulted.revision});
      assert.equal(prepared.authorUid,holder.uid);assert.ok(prepared.authorId);
      const legalText='Synthetic publishing agreement for isolated website acceptance only. The reviewed publishing plan includes paperback publication and the stated author copy allowance.';
      const {request:draft}=await ok(staff,'PATCH',path+'/legal-draft',{expectedRevision:prepared.revision,expectedDraftVersion:0,text:legalText});
      const {request:approved}=await ok(staff,'POST',path+'/approve',{expectedRevision:draft.revision,expectedDraftVersion:draft.legalDraft.version,legalText,sendForSignature:true,executionMode:'first_party',publisherSignature:{typedName:'Website Publisher',consent:true,consentVersion:'1.0.0'}});
      assert.equal(approved.approvedSignatureOrder,'publisher_first');
      assert.equal((await call(holder,'GET',path+'/agreement-review')).status,403);
      const pending=await ok(holder,'GET','/my-agreement-requests');
      assert.equal(pending.requests.find(r=>r.agreementId===id)?.status,'invitation_required');
      const invitePath='/author-accounts/'+prepared.authorId+'/invitations';
      const old=await ok(staff,'POST',invitePath,{expiresInHours:72},'website-invite-old',201);
      const emailPath='/author-invitations/agreement/'+id+'/email';
      const beforeEmail=await ok(staff,'GET',emailPath);
      assert.equal(beforeEmail.enabled,true);assert.equal(beforeEmail.status,'not_sent');
      assert.equal((await call(holder,'POST',emailPath,{expectedAttempt:0,resend:false})).status,403);
      const sent=await ok(staff,'POST',emailPath,{expectedAttempt:0,resend:false});
      assert.equal(sent.status,'accepted');assert.equal(sent.attempt,1);
      assert.equal((await ok(staff,'POST',emailPath,{expectedAttempt:0,resend:false})).attempt,1);
      assert.equal(mailFixture.length,1);assert.equal(mailFixture[0].to,holder.email);
      const codes=mailFixture[0].text.match(/Enter invitation ID (\S+) and code (\S+) under/);
      assert.ok(codes);
      const acceptPath='/author-invitations/accept';
      const payload={invitationId:codes[1],invitationToken:codes[2]};
      const deliveryRecords=await deps.native.collection('agreement_email_deliveries').get();
      assert.equal(deliveryRecords.size,1);
      assert.ok(!JSON.stringify(deliveryRecords.docs[0].data()).includes(payload.invitationToken));
      await assert.rejects(()=>getDoc(doc(holder.firestore,deliveryRecords.docs[0].ref.path)),{code:'permission-denied'});
      assert.equal((await call(holder,'POST',acceptPath,{invitationId:old.invitation.id,invitationToken:old.invitationToken},'website-old-accept')).data.code,'INVITATION_SUPERSEDED');
      const wrongHolder=await actor('asmWebsiteWrong');
      await deps.native.doc('author_accounts/'+wrongHolder.uid).delete();
      assert.equal((await call(wrongHolder,'POST',acceptPath,payload,'website-wrong-accept')).data.code,'INVITATION_EMAIL_MISMATCH');
      const accepted=await ok(holder,'POST',acceptPath,payload,'website-accept');
      assert.equal(accepted.account.authorWorkspaceEligible,false);
      assert.equal((await call(holder,'POST',acceptPath,payload,'website-reuse')).status,409);
      const ready=await ok(holder,'GET','/my-agreement-requests');
      assert.equal(ready.requests.find(r=>r.agreementId===id)?.status,'ready');
      assert.equal((await call(wrongHolder,'GET',path+'/agreement-review')).status,403);
      const {agreement:view}=await ok(holder,'GET',path+'/agreement-review');
      assert.equal(view.publisherSignature.typedName,'Website Publisher');
      const {agreement:executed}=await ok(holder,'POST',path+'/author-signature',{expectedRevision:view.requestRevision,approvedRevision:view.approvedRevision,approvedCanonicalSha256:view.approvedCanonicalSha256,typedName:'Website Writer',consent:true,consentVersion:'1.0.0',acceptReview:true});
      assert.equal(executed.executed,true);assert.equal(executed.pdfAvailable,true);
      const pdf=await ok(holder,'GET',path+'/agreement-pdf/'+view.approvedRevision);
      assert.equal(Buffer.from(pdf.base64,'base64').subarray(0,5).toString(),'%PDF-');
      assert.equal((await call(wrongHolder,'GET',path+'/agreement-pdf/'+view.approvedRevision)).status,403);
      assert.equal((await call(wrongHolder,'GET',path+'/payment-summary')).status,403);
      const prePayment=await ok(holder,'GET',path+'/payment-summary');
      assert.equal(prePayment.status,'awaiting_project');assert.equal(prePayment.paymentMode,'gateway_unconfigured');
      const {request:signed}=await ok(staff,'GET',path);
      const migrationPath='/agreement-migration/assess';
      const inventory={items:[{source:'canonical',id},{source:'legacy',id:'synthetic-missing-agreement'}]};
      assert.equal((await call(holder,'POST',migrationPath,inventory)).status,403);
      const migration=await ok(staff,'POST',migrationPath,inventory);
      assert.equal(migration.dryRun,true);
      assert.deepEqual(migration.results.map(row=>row.classification),['canonical_execution_archived','not_found']);
      assert.equal((await ok(staff,'GET',path)).request.revision,signed.revision);
      assert.equal((await call(staff,'POST','/publishing-projects',{authorId:prepared.authorId,title:input.bookTitle,plan:'Elite'},'website-finance-project')).status,403);
      assert.equal((await call(holder,'POST',path+'/reserve-finance-project',{expectedRevision:signed.revision})).status,403);
      const reserved=await ok(staff,'POST',path+'/reserve-finance-project',{expectedRevision:signed.revision});
      assert.equal(reserved.financeOnly,true);
      assert.equal((await ok(staff,'POST',path+'/reserve-finance-project',{expectedRevision:signed.revision})).projectId,reserved.projectId);
      const project={id:reserved.projectId};
      const rawProject=(await deps.native.doc('projects/'+project.id).get()).data();
      assert.equal(rawProject.state,'pending_payment');
      assert.equal((await call(staff,'GET','/publishing-projects/'+project.id)).status,403);
      assert.equal((await call(staff,'GET',path+'/production-scope')).status,409);
      const linkedAccount=(await deps.native.doc('author_accounts/'+holder.uid).get()).data();
      assert.equal(linkedAccount.authorWorkspaceEligible,false);
      assert.ok(!linkedAccount.authorizedProjectIds?.includes(project.id));
      await assert.rejects(()=>getDoc(doc(holder.firestore,'projects/'+project.id)),{code:'permission-denied'});
      assert.equal((await ok(staff,'GET',path+'/finance-link')).financeOnly,true);
      const beforePay=await ok(staff,'GET',path+'/payment-summary');
      const schedule=await ok(staff,'POST',path+'/prepare-payment-schedule',{agreementRevision:beforePay.agreementRevision},'website-finance-schedule');
      assert.equal(schedule.outstandingPaise,signed.agreedTotalPaise);assert.equal(schedule.paymentCollectionEnabled,false);
      const onlineBalance=await ok(holder,'GET',path+'/payment-summary');
      assert.equal(onlineBalance.paidPaise,0);assert.equal(onlineBalance.status,'outstanding');
      const commercial='/publishing-projects/'+project.id+'/commercial';
      const ledger=(await ok(staff,'GET',commercial+'/schedule')).plan;
      assert.equal((await call(staff,'POST',commercial+'/payments/offline',{reference:'website-not-offline',method:'upi',amountPaise:100,expectedRevision:ledger.revision},'website-offline-denied')).status,409);
      assert.equal((await call(staff,'POST',commercial+'/payments/zoho',{reference:'website-unverified',expectedRevision:ledger.revision},'website-zoho-denied')).status,409);
      assert.equal((await ok(holder,'GET',path+'/payment-summary')).paidPaise,0);
      const checkout=path+'/sandbox-checkout';
      assert.equal((await call(wrongHolder,'GET',checkout)).status,404);
      assert.equal((await call(staff,'GET',checkout)).status,403);
      const wrongOrigin=await fetch(root+checkout,{headers:{Authorization:'Bearer '+holder.token,Origin:'http://127.0.0.1:3000'}});
      assert.equal(wrongOrigin.status,403);
      const details=await ok(holder,'GET',checkout);
      assert.equal(details.canStart,true);
      const amount=Math.floor(signed.agreedTotalPaise/2);
      const start={expectedPlanRevision:details.planRevision,amountPaise:amount};
      const [firstAttempt,duplicateAttempt]=await Promise.all([
        ok(holder,'POST',checkout,start,'sandbox-http-first'),ok(holder,'POST',checkout,start,'sandbox-http-first'),
      ]);
      assert.equal(sessions.size,1);assert.equal(firstAttempt.attemptId,duplicateAttempt.attemptId);
      const resumed=await ok(holder,'GET',checkout);
      assert.equal(resumed.canResume,true);
      const webhookPath=root+'/webhooks/zoho/sandbox-payments';
      const notify=(event,{age=0,secret=webhookSigningKey}={})=>{
        const body=JSON.stringify(event),timestamp=sandboxClock().getTime()-age;
        const mac=createHmac('sha256',secret).update(timestamp+'.'+body).digest('hex');
        return fetch(webhookPath,{method:'POST',headers:{'Content-Type':'application/json','X-Zoho-Webhook-Signature':'t='+timestamp+',v='+mac},body});
      };
      const notification={event_id_str:'123456781',event_type:'payment.succeeded',account_id:12345678,live_mode:false,
        event_object:{payment:{payment_id:'PAY-'+resumed.attempt.sessionId,payments_session_id:resumed.attempt.sessionId,
          reference_number:resumed.attempt.attemptId,receipt_email:'private@example.test'}}};
      assert.equal((await notify(notification,{age:601_000})).status,400);
      assert.equal((await notify(notification,{secret:'untrusted'})).status,400);
      assert.equal((await notify({...notification,live_mode:true})).status,400);
      assert.equal((await notify({...notification,account_id:87654321})).status,400);
      assert.equal((await notify(notification)).status,204);
      assert.equal((await notify(notification)).status,204);
      const webhookEvents=await deps.native.collection('canonical_sandbox_webhook_events').get();
      assert.equal(webhookEvents.size,1);
      assert.equal(webhookEvents.docs[0].data().agreementId,id);
      assert.ok(!JSON.stringify(webhookEvents.docs[0].data()).includes('private@example.test'));
      await assert.rejects(()=>getDoc(doc(holder.firestore,webhookEvents.docs[0].ref.path)),{code:'permission-denied'});
      assert.equal((await ok(holder,'POST',checkout+'/recover')).status,'pending');
      assert.equal((await ok(holder,'GET',path+'/payment-summary')).paidPaise,0);
      const capture=sessionId=>Object.assign(sessions.get(sessionId),{status:'succeeded',payments:[{payment_id:'PAY-'+sessionId,status:'succeeded'}]});
      capture(resumed.attempt.sessionId);
      const recovered=await Promise.all([ok(holder,'POST',checkout+'/recover'),ok(holder,'POST',checkout+'/recover')]);
      assert.ok(recovered.every(result=>result.status==='settled'));
      assert.equal((await ok(holder,'GET',path+'/payment-summary')).paidPaise,amount);
      const remaining=await ok(holder,'GET',checkout);
      const next=await ok(holder,'POST',checkout,{expectedPlanRevision:remaining.planRevision},'sandbox-http-rest');
      capture(next.sessionId);
      assert.equal((await ok(holder,'POST',checkout+'/recover')).status,'settled');
      const finalPlan=(await deps.native.doc('project_payment_plans/'+project.id).get()).data();
      assert.equal(finalPlan.outstandingPaise,0);assert.equal(finalPlan.gatewayPaidPaise,0);
      const records=await deps.native.collection('payment_records').where('projectId','==',project.id).get();
      assert.equal(records.size,2);
      assert.ok(records.docs.every(record=>record.data().status==='sandbox_verified'&&record.data().isGatewayVerified===false));
      const history=await ok(holder,'GET',checkout);
      assert.equal(history.payments.length,2);
      const privateTestRecords=await ok(holder,'GET',path+'/financial-records');
      assert.deepEqual(privateTestRecords,{items:[],nextCursor:null});
      assert.equal(history.payments.reduce((total,row)=>total+row.amountPaise,0),signed.agreedTotalPaise);
      assert.ok(history.payments.every(row=>Object.keys(row).length===3&&!('reference' in row)));
      const refundEvent={...notification,event_id_str:'123456782',event_type:'refund.succeeded',
        event_object:{refund:{payment_id:'PAY-'+resumed.attempt.sessionId,refund_id:'REFUND-1'}}};
      assert.equal((await notify(refundEvent)).status,204);
      assert.equal((await notify(refundEvent)).status,204);
      const afterRefund=(await deps.native.doc('project_payment_plans/'+project.id).get()).data();
      assert.equal(afterRefund.reconciliationStatus,'mismatch');
      assert.equal(afterRefund.paidPaise,finalPlan.paidPaise);
      assert.equal(afterRefund.revision,finalPlan.revision+1);
      assert.equal((await deps.native.doc('projects/'+project.id).get()).data().state,'pending_payment');
      const activation=await call(staff,'POST','/author-accounts/'+prepared.authorId+'/activate',
        {publishingRequestId:id,authorizedProjectId:project.id,expectedRevision:linkedAccount.revision},'sandbox-activation-denied');
      assert.equal(activation.status,409);
      assert.equal(activation.data.code,'FINANCE_PROJECT_NOT_PROMOTED');
      const completed=await client.loadCanonicalRequestStatuses(target,holder.token);
      assert.equal(completed.requests.find(r=>r.agreementId===id)?.status,'completed');
      assert.equal((await call(holder,'GET','/author-portal/workspace')).status,403);
    });
    await t.test('Book production: real Firestore transactions, private draft versions, cover samples and ISBN',async()=>{
      const writer=await actor('bookProductionAuthor');
      const outsider=await actor('bookProductionOutsider');
      const projectId='P-BOOK-PRODUCTION-EMU';
      const authorId='A-'+writer.uid;
      await deps.native.doc('author_accounts/'+writer.uid).update({authorizedProjectIds:[projectId]});
      await deps.native.doc('author_uid_links/'+writer.uid).set({authorId});
      await deps.native.doc('projects/'+projectId).set({
        id:projectId,authorId,bookId:'BOOK-PRODUCTION-EMU',title:'Emulator book production',
        state:'active',publishedDemo:false,editions:[{id:'ED-PB',format:'paperback',language:'English'}],
        milestones:{manuscript_review:{state:'approved'}},workflowRevision:1
      });
      const base='http://127.0.0.1:'+server.address().port+'/api/v1';
      const root='/publishing-projects/'+projectId;
      async function call(who,method,path,body,key='book-production-emu'){
        const res=await fetch(base+path,{method,headers:{Authorization:'Bearer '+who.token,
          'Content-Type':'application/json','Idempotency-Key':key},body:body===undefined?undefined:JSON.stringify(body)});
        return {status:res.status,data:await res.json()};
      }
      async function ok(who,method,path,body,key){
        const response=await call(who,method,path,body,key);
        assert.ok([200,201].includes(response.status),JSON.stringify(response));
        return response.data;
      }
      const pdf=Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
      const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
      async function upload(who,category,name,bytes,key,clear=true){
        const reserved=await ok(who,'POST',root+'/files',{name,size:bytes.length,category},key+'-reserve');
        const path=root+'/files/'+reserved.id;
        const res=await fetch(base+path+'/content',{method:'PUT',headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/octet-stream'},body:bytes});
        assert.equal(res.status,200,await res.clone().text());
        const uploaded=await res.json();
        return clear?ok(staff,'PATCH',path+'/review',{status:'approved',expectedRevision:uploaded.revision},key+'-clear'):uploaded;
      }
      const production=root+'/production';
      const partId=projectId+'-part-1';
      assert.equal((await call(outsider,'GET',production)).status,403);
      const draft=await upload(staff,'book_draft','part-1.pdf',pdf,'draft-1');
      let state=await ok(staff,'POST',production+'/draft-parts',{action:'attach_file',partId,fileId:draft.id,sendImmediately:true},'send-draft-1');
      assert.equal(state.draftParts[0].status,'awaiting_approval');
      const sent=await ok(writer,'GET','/publishing-notifications');
      assert.ok(sent.items.some(item=>item.eventType==='draft_sent_for_approval'&&item.targetItemId===partId));
      const decisionPath=production+'/draft-parts/'+partId+'/decision';
      assert.equal((await call(staff,'POST',decisionPath,{decision:'approved',version:1,fileId:draft.id},'staff-approve')).status,403);
      assert.equal((await call(writer,'POST',decisionPath,{decision:'changes_requested',feedback:'',version:1,fileId:draft.id},'missing-feedback')).status,400);
      state=await ok(writer,'POST',decisionPath,{decision:'changes_requested',feedback:'Correct the chapter heading.',version:1,fileId:draft.id},'reject-draft-1');
      assert.equal(state.draftParts[0].status,'changes_requested');
      const revision=await upload(staff,'book_draft','part-1-revised.pdf',pdf,'draft-2');
      state=await ok(staff,'POST',production+'/draft-parts',{action:'attach_file',partId,fileId:revision.id,sendImmediately:true},'send-draft-2');
      assert.equal(state.draftParts[0].version,2);
      assert.equal(state.draftParts[0].history[0].feedback,'Correct the chapter heading.');
      assert.equal((await call(writer,'POST',decisionPath,{decision:'approved',version:1,fileId:draft.id},'stale-draft')).status,409);
      state=await ok(writer,'POST',decisionPath,{decision:'approved',version:2,fileId:revision.id},'approve-draft-2');
      assert.equal(state.draftParts[0].status,'approved');
      const ref=await upload(writer,'cover_reference_image','reference.png',png,'reference',false);
      state=await ok(writer,'POST',production+'/cover',{action:'save_preferences',referenceFileIds:[ref.id],suggestions:'Calm cover'},'preferences');
      assert.equal(state.cover.preferences.referenceImages.length,1);
      const covers=[];
      for(let i=1;i<=3;i++){
        const file=await upload(staff,'cover_sample','cover-'+i+'.png',png,'cover-'+i);
        covers.push(file);
        await ok(staff,'POST',production+'/cover',{action:'upload_sample',slot:'option_'+i,fileId:file.id},'attach-cover-'+i);
      }
      state=await ok(staff,'POST',production+'/cover',{action:'send_samples'},'send-covers');
      assert.equal(state.cover.approvalStatus,'awaiting_selection');
      state=await ok(writer,'POST',production+'/cover',{action:'author_response',responseAction:'approve',selectedSlot:'option_2',version:1,fileId:covers[1].id},'approve-cover');
      assert.equal(state.cover.approvedFileId,covers[1].id);
      await ok(staff,'POST',production+'/isbn',{action:'mark_applied',editionId:'ED-PB'},'isbn-apply');
      const letter=await upload(staff,'isbn_allotment','allotment.pdf',pdf,'isbn-letter');
      state=await ok(staff,'POST',production+'/isbn',{action:'record_received',editionId:'ED-PB',isbnNumber:'9789312345672',allotmentFileId:letter.id},'isbn-received');
      assert.equal(state.isbnByEdition['ED-PB'].status,'isbn_received');
      const authorState=await ok(writer,'GET',production);
      assert.equal(authorState.isbnByEdition['ED-PB'].allotmentFileId,letter.id);
      const grant=await ok(writer,'POST',root+'/files/'+letter.id+'/download-grant');
      assert.ok(grant.grant);
      assert.equal((await call(outsider,'POST',root+'/files/'+letter.id+'/download-grant')).status,403);
      const messages=await ok(writer,'GET','/publishing-notifications');
      assert.equal(messages.items.filter(item=>item.eventType==='isbn_received'&&item.projectId===projectId).length,1);
      assert.equal((await call(staff,'POST',production+'/publishing',{action:'update_step',step:'ready_for_printing',completed:true},'no-final')).status,409);
      for(const index of [2,3]){
        await ok(staff,'POST',production+'/draft-parts',{action:'remove_part',partId:projectId+'-part-'+index},'remove-empty-'+index);
      }
      const proof=await upload(staff,'proof','complete-book.pdf',pdf,'final-proof');
      const request=await ok(staff,'PATCH',root+'/advance',{milestone:'author_proof',decision:'awaiting_author',fileId:proof.id,expectedRevision:1},'request-final');
      assert.equal(request.milestones.author_proof.state,'awaiting_author');
      assert.ok(request.milestones.author_proof.productionSource);
      const response=await ok(writer,'PATCH',root+'/advance',{milestone:'author_proof',decision:'approved',fileId:proof.id,expectedRevision:request.workflowRevision},'approve-final');
      assert.ok(response.milestones.some(item=>item.id==='author_proof'&&item.state==='approved'));
      const finalFile=await upload(staff,'production','complete-production.pdf',pdf,'production-pdf');
      await ok(staff,'PATCH',root+'/advance',{milestone:'final_files',decision:'approved',fileId:finalFile.id,expectedRevision:response.workflowRevision},'clear-final');
      const missingContract=await call(staff,'POST',production+'/publishing',{action:'update_step',step:'ready_for_printing',completed:true},'no-contract');
      assert.equal(missingContract.status,409,JSON.stringify(missingContract));
      assert.equal(missingContract.data.code,'EVIDENCE_REQUIRED');
      await deps.native.doc('ppms_trusted_completion_evidence/'+projectId).set({contract:{
        id:'AGR-PROD-EMU',revision:1,projectId,authorId,bookId:'BOOK-PRODUCTION-EMU',executed:true,
        editions:[{print:true,publish:true}],payment:'required',paymentSource:'authorized_offline',currency:'INR',amountMinor:10000
      }});
      const missingPayment=await call(staff,'POST',production+'/publishing',{action:'update_step',step:'ready_for_printing',completed:true},'no-payment');
      assert.equal(missingPayment.status,409,JSON.stringify(missingPayment));
      await deps.native.doc('project_payment_plans/'+projectId).set({
        agreementId:'AGR-PROD-EMU',agreementRevision:1,authorId,reconciliationStatus:'balanced',
        outstandingPaise:0,agreedTotalPaise:10000,status:'settled',paidPaise:10000
      });
      state=await ok(staff,'POST',production+'/publishing',{action:'update_step',step:'ready_for_printing',completed:true},'print-ready');
      assert.ok(state.publishing.readyForPrintingAt);
      assert.equal((await deps.native.doc('book_production_states/'+projectId).get()).data().draftParts[0].status,'approved');
      await assert.rejects(()=>getDoc(doc(writer.firestore,'book_production_states/'+projectId)),{code:'permission-denied'});
    });
    await t.test('runtime isolation rejects partial and hosted targets',()=>{
      for(const overrides of [{ASTRALINK_BACKEND_MODE:'production'},{ASTRALINK_BACKEND_MODE:'staging'},{ASTRALINK_BACKEND_MODE:'preview'},{ASTRALINK_BACKEND_MODE:'unit'},{FIRESTORE_EMULATOR_HOST:''},{FIREBASE_AUTH_EMULATOR_HOST:''},{GCLOUD_PROJECT:'other'},{ASTRALINK_DATABASE_ID:'hosted'},{GOOGLE_APPLICATION_CREDENTIALS:'credential.json'},
        {FIREBASE_STORAGE_EMULATOR_HOST:'storage.googleapis.com:443'},{ASTRALINK_PRIVATE_BUCKET:'hosted.appspot.com'},
        {STORAGE_EMULATOR_HOST:'https://storage.googleapis.com'}])
        assert.throws(()=>validatePersistenceEnvironment({...process.env,...overrides}));
    });
  } finally {for(const c of clients){await terminate(c.firestore);await deleteApp(c.app);}server.closeAllConnections();await new Promise(r=>server.close(r));await deps.close();}
});
