import {receiptRouter} from '../../server/author-receipts.mjs';
import {verifiedAgreementBlob} from '../../../admin/src/domain/signedAgreementPdf';
import {PublishingOperationsAdapter} from '../../../admin/src/backend/publishingOperations';
import {readVerifiedAgreementArchive} from '../../src/features/account/accountDocumentsClient';
import {createPublishingDbAdapter} from '../../../admin/server/foundation/firebase.mjs';
import {createCrmService} from '../../../admin/server/crm/repository.mjs';
import {createCentralIdentityService} from '../../../admin/server/author-identity/repository.mjs';
import {createPublishingRequestService} from '../../../admin/server/publishing-requests/repository.mjs';
import {loadCanonicalPlans,submitCanonicalRequest,loadCanonicalRequestStatuses} from '../../src/features/agreements/canonicalRequestClient';
import express from 'express';
import {once} from 'node:events';
import {it,expect,vi} from 'vitest';
import {downloadSignedAgreementPdf} from '../../src/features/account/authorProjectWorkspaceClient';
import {authorApi,websitePlans} from '../../server/author-api';
import {ENABLE_PUBLIC_ZERO_TEST_PLAN,PUBLISHING_PLANS} from '../../src/data/publishingData';

it.each(['disabled','publisher_first','author_first'])('verified intake, author review and private PDF with electronic acceptance %s',async(mode)=>{
  const signing=mode!=='disabled';
  const authorFirst=mode==='author_first';
  const docs=new Map<string,unknown>();
  const snap=(path:string)=>({exists:docs.has(path),data:()=>docs.get(path)});
  const native={
    collection:(collection:string)=>{
      const filters=new Map<string,string>();
      const query={
        where:(key:string,_op:string,value:string)=>{filters.set(key,value);return query;},
        orderBy:()=>query,limit:()=>query,
        get:async()=>({docs:[...docs].filter(([path,data])=>path.startsWith(collection+'/') &&
          [...filters].every(([key,value])=>(data as Record<string,unknown>)[key]===value)).map(([path])=>snap(path))}),
      };
      return query;
    },
    doc:(path:string)=>({path,get:async()=>snap(path)}),
    runTransaction:async(fn:Function)=>fn({
      get:async(ref:{path:string})=>snap(ref.path),
      create:(ref:{path:string},value:unknown)=>docs.set(ref.path,value),
      set:(ref:{path:string},value:unknown,options?:{merge:boolean})=>
        docs.set(ref.path,options?.merge?Object.assign({},docs.get(ref.path),value):value),
    }),
  };
  const project='demo-intake';
  const auth={verifyIdToken:async(token:string)=>({
    uid:token==='staff'?'staff':token==='other'?'outsider':'writer',email:'writer@example.test',email_verified:token!=='unverified',suspended:token==='suspended',
    aud:project,iss:'https://securetoken.google.com/'+project,exp:Math.floor(Date.now()/1000)+600,
  })};
  const app=express();
  const files=new Map<string,Buffer>();
  const storage={
    async putImmutable(key:string,bytes:Buffer){
      if(files.has(key))throw Error('Immutable file');
      files.set(key,Buffer.from(bytes));return '1';
    },
    async get(key:string,generation:string){
      expect(generation).toBe('1');return files.get(key)!;
    }
  };
  app.use(receiptRouter({db:createPublishingDbAdapter(native as never),auth,projectId:project},{
    ASTRALINK_RECEIPTS_TEST:'true',RAZORPAY_TEST_AUTHOR_UID:'writer',RAZORPAY_TEST_PAGE_URL:'https://pages.razorpay.com/test-fixture',
    RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_fixture',key_secret:'fixture'}),
    RAZORPAY_TEST_WEBHOOK_SECRET:'local-sandbox-webhook-fixture'
  } as never,async()=>{throw Error('Unexpected provider call');}));
  app.use(express.json(),authorApi(native as never,auth as never,project,storage,signing,undefined,signing));
  const server=app.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();
    if(!address||typeof address==='string')throw Error('Missing listener');
    const call=(token:string,body?:unknown)=>fetch('http://127.0.0.1:'+address.port+'/api/v1/website-publishing-'+(body?'requests':'plans'),{
      method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':'website-test-submit'},
      body:JSON.stringify(body),
    });
    expect((await call('unverified')).status).toBe(403);
    expect((await call('suspended')).status).toBe(403);
    if(mode==='author_first'){
      docs.set('admins/staff',{active:true,role:'admin'});
      const post=(path:string,token:string,data:object)=>fetch('http://127.0.0.1:'+address.port+'/api/v1/'+path,{
        method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(data)});
      const grant={action:'grant',email:'writer@example.test',name:'Previous writer'};
      expect((await post('admin/royalty-access','verified',grant)).status).toBe(403);
      expect((await post('admin/royalty-access','staff',grant)).status).toBe(200);
      const route='account/existing-royalties';
      expect((await post(route,'unverified',{})).status).toBe(403);
      expect(await (await post(route,'verified',{})).json()).toEqual({active:true,statements:[]});
      expect(await (await post(route,'other',grant)).json()).toEqual({active:false});
      expect(docs.has('author_accounts/writer')).toBe(false);
      // The same verified UID continues below through plan selection and new book intake.
    }
    const response=await call('verified');
    expect(response.status).toBe(200);
    const {plans}=await response.json();
    expect(plans).toHaveLength(PUBLISHING_PLANS.length + (ENABLE_PUBLIC_ZERO_TEST_PLAN ? 1 : 0));
    const plan=websitePlans().infinity;
    const body={planId:plan.planId,planVersion:plan.version,authorName:'Writer',authorPhone:'9999999999',
      bookTitle:'Example book',language:'Hindi',pageCount:120};
    expect((await call('verified',{...body,basePricePaise:1})).status).toBe(400);
    expect((await call('verified',{...body,planVersion:'old'})).status).toBe(409);
    expect((await call('verified',body)).status).toBe(201);
    expect((await call('verified',body)).status).toBe(200);
    expect([...docs.keys()].filter(k=>k.startsWith('publishing_requests/'))).toHaveLength(1);
    const target={apiUrl:'http://127.0.0.1:'+address.port,authorPortalUrl:'/account?accountTab=agreements'};
    const orbit=(await loadCanonicalPlans(target,'verified')).find(row=>row.planId==='orbit')!;
    const receipt=await submitCanonicalRequest(target,'verified',{
      planId:orbit.planId,planVersion:orbit.version,authorName:'Writer',authorPhone:'9999999999',
      bookTitle:'Another title',language:'',pageCount:null,requirements:'',agreementCustomizationComment:'Please clarify the timeline.',
    },'second-book-request');
    expect(receipt.status).toBe('received');
    const list=await loadCanonicalRequestStatuses(target,'verified');
    expect(list.requests).toEqual(expect.arrayContaining([expect.objectContaining({agreementId:receipt.id,bookTitle:'Another title',status:'received'})]));
    const db=createPublishingDbAdapter(native as never);
    const deps={db,privateStorage:storage,planCatalog:websitePlans(),firstPartySigningEnabled:true};
    const admin={uid:'staff',role:'admin',email:'staff@example.test',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
    const id=receipt.id;
    const current=()=> (docs.get('publishing_requests/'+id) as {revision:number});
    docs.set('admins/staff',{active:true,role:'admin'});
    const staffCall=(path:string,method='GET',body?:object,token='staff')=>fetch(target.apiUrl+'/api/v1/'+path,{
      method,headers:{authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':crypto.randomUUID()},
      body:JSON.stringify(body)});
    const offers='admin/promo-codes';
    expect((await staffCall(offers,'GET',undefined,'verified')).status).toBe(signing?403:404);
    if(signing){
      const offer={action:'create',code:'SAVE10',planId:plan.planId,kind:'percent',value:10,
        maxUses:2,expiresAt:'2099-01-01T00:00:00Z'};
      const save=(fields:object)=>staffCall(offers,'POST',{...offer,...fields});
      expect((await save({kind:'fixed',value:plan.basePricePaise})).status).toBe(400);
      expect((await save({expiresAt:'2000-01-01'})).status).toBe(400);
      expect((await save({})).status).toBe(200);
      const discounted={...body,bookTitle:'Offer book',promoCode:'save10',promoRevision:1};
      const quote=()=>staffCall('website-promo-quote','POST',discounted,'verified');
      const amount=plan.basePricePaise-Math.floor(plan.basePricePaise/10);
      expect(await (await quote()).json()).toMatchObject({payablePaise:amount,test:false});
      expect((await save({action:'toggle',revision:1,active:false})).status).toBe(200);
      const redeem=(fields:object)=>staffCall('website-publishing-requests','POST',{...discounted,...fields},'verified');
      expect((await redeem({})).status).toBe(409);
      expect((await save({action:'toggle',revision:2,active:true})).status).toBe(200);
      expect((await redeem({})).status).toBe(409);
      discounted.promoRevision=3;
      expect((await redeem({agreedTotalPaise:0})).status).toBe(400);
      const order=await redeem({});
      expect(order.status).toBe(201);
      expect(docs.get('publishing_requests/'+(await order.json()).request.id)).toMatchObject({
        agreedTotalPaise:amount,agreementTerms:{agreedTotalPaise:amount,negotiatedDiscountPaise:plan.basePricePaise-amount}});
      expect((await redeem({bookTitle:'Duplicate use'})).status).toBe(409);
      expect(await (await staffCall(offers)).json()).toMatchObject({testEnabled:true,offers:[{uses:1}]});
      // 100% promo codes work for all authors (blank email), all plans (*), and multiple uses
      expect((await save({code:'ALLFREE100',value:100,planId:'*',maxUses:50,email:''})).status).toBe(200);
      const allFreeQuote=()=>staffCall('website-promo-quote','POST',{...body,promoCode:'ALLFREE100'},'verified');
      expect(await (await allFreeQuote()).json()).toMatchObject({payablePaise:0,originalPaise:999900,test:true});
      // Optional email restriction still isolates codes reserved for another email
      const full={code:'DREAM100',value:100,maxUses:1,email:'writer@example.test'};
      expect((await save({...full,email:'other@example.test'})).status).toBe(200);
      const fullQuote=()=>staffCall('website-promo-quote','POST',{...body,promoCode:full.code},'verified');
      expect((await fullQuote()).status).toBe(409);
      expect((await save({...full,action:'edit',revision:1})).status).toBe(200);
      expect((await save({...full,action:'edit',revision:1})).status).toBe(409);
      expect(await (await fullQuote()).json()).toMatchObject({payablePaise:0,originalPaise:999900});
      const result=await redeem({bookTitle:'Discounted Infinity',promoCode:full.code,promoRevision:2});
      expect(result.status).toBe(201);
      expect(docs.get('publishing_requests/'+(await result.json()).request.id)).toMatchObject({
        selectedPlanSnapshot:{planId:'infinity',basePricePaise:999900},agreedTotalPaise:0,
        agreementTerms:{negotiatedDiscountPaise:999900},excludeFromCommercialReporting:true});
      expect((await fullQuote()).status).toBe(409);
    }
    const item='publishing-requests/'+id;
    expect((await staffCall(item)).status).toBe(signing?200:404);
    expect((await staffCall(item,'GET',undefined,'verified')).status).toBe(signing?403:404);
    expect((await staffCall(item+'/proceed-payment','POST',{})).status).toBe(404);
    if(signing){
      expect((await staffCall('publishing-requests')).status).toBe(200);
      expect((await staffCall('crm/authors')).status).toBe(200);
      expect((await staffCall('publishing-operations/dashboard','GET',undefined,'verified')).status).toBe(403);
    }
    const service=createPublishingRequestService(deps as never);
    const reviewInput={expectedRevision:current().revision,stage:'consultation'};
    if(signing)expect((await staffCall(item+'/review','PATCH',reviewInput)).status).toBe(200);
    else await service.updatePublishingRequestReview(admin,id,reviewInput);
    const preparePath='crm/agreement-authors/'+id;
    const prepareInput={expectedRevision:current().revision};
    if(signing)expect((await staffCall(preparePath,'POST',prepareInput,'verified')).status).toBe(403);
    const prepared=signing?(await (await staffCall(preparePath,'POST',prepareInput)).json()).request:
      await createCrmService(deps as never).prepareAgreementAuthor(admin,id,{expectedRevision:current().revision});
    const invitePath='author-accounts/'+prepared.authorId+'/invitations';
    if(signing)expect((await staffCall(invitePath,'POST',{},'verified')).status).toBe(403);
    const invite=signing?await (await staffCall(invitePath,'POST',{})).json():
      await createCentralIdentityService(deps as never).issueAuthorInvitation(admin,prepared.authorId,{}, {idempotencyKey:'test-invite-writer'});
    const api=(path:string,data?:object,key='test-accept-author')=>fetch(target.apiUrl+'/api/v1/'+path,{
      method:data?'POST':'GET',headers:{authorization:'Bearer verified','content-type':'application/json','idempotency-key':key},
      body:JSON.stringify(data)});
    const base='publishing-requests/'+id+'/';
    const accept='author-invitations/accept';
    const payload={invitationId:invite.invitation.id,invitationToken:invite.invitationToken};
    expect((await api(accept,{...payload,invitationToken:'incorrect-private-test-code'},'test-wrong-invite')).ok).toBe(false);
    const invalidHolder=await fetch(target.apiUrl+'/api/v1/'+accept,{method:'POST',headers:{authorization:'Bearer unverified',
      'content-type':'application/json','idempotency-key':'test-unverified-actor'},body:JSON.stringify(payload)});
    expect(invalidHolder.status).toBe(403);
    const result=await api(accept,payload);
    expect(await result.json()).toEqual({accepted:true,firebaseUid:'writer',authorId:prepared.authorId});
    expect((await api(accept,payload)).ok).toBe(true);
    const reviewed=current();
    const activation='authors/'+prepared.authorId+'/activate-profile-from-agreement';
    if(signing){
      expect((await api(activation,{publishingRequestId:id})).status).toBe(403);
      expect((await staffCall(activation,'POST',{publishingRequestId:id})).status).toBe(409);
    }
    const legalText='A synthetic author agreement for review testing only. No real author has signed these terms and no actual payment is due.';
    const draftBody={text:legalText,expectedRevision:reviewed.revision,expectedDraftVersion:0};
    const draft=signing?(await (await staffCall(item+'/legal-draft','PATCH',draftBody)).json()).request:
      await service.saveLegalDraft(admin,id,draftBody);
    const approval={expectedRevision:reviewed.revision,expectedDraftVersion:draft.legalDraft.version,
      sendForSignature:true,executionMode:'first_party',legalText,publisherSignature:authorFirst?undefined:{typedName:'Test Publisher',consent:true,consentVersion:'1.0.0'}};
    if(signing)expect((await staffCall(item+'/approve','POST',approval)).status).toBe(200);
    else await service.approveAgreementRevision(admin,id,approval);
    const review=async()=> (await (await api(base+'agreement-review')).json()).agreement;
    const ready=await review();
    expect(ready.firstPartySigningAvailable).toBe(signing);
    expect((await api(base+'receipts')).status).toBe(409);
    if(signing){
      const payload={expectedRevision:ready.requestRevision,approvedRevision:ready.approvedRevision,
        approvedCanonicalSha256:ready.approvedCanonicalSha256,typedName:'Writer',consent:true,consentVersion:'1.0.0',acceptReview:true};
      const sign=base+'author-signature';
      const download=base+'agreement-pdf/'+ready.approvedRevision;
      expect((await api(download)).status).toBe(404);
      expect((await api(sign,{...payload,consent:false})).ok).toBe(false);
      expect((await api(sign,{...payload,approvedRevision:0})).ok).toBe(false);
      expect((await api(base+'publisher-signature',payload)).status).toBe(403);
      expect(files.size).toBe(0);
      const portal=new PublishingOperationsAdapter(async()=>'verified');
      Object.defineProperty(portal,'base',{value:target.apiUrl});
      expect(ready.signatureOrder).toBe(mode);
      if(authorFirst) expect((await api(sign,payload)).status).toBe(409);
      await expect(portal.signAgreement(ready,'Writer',false)).rejects.toThrow();
      expect((await review()).authorReview).toBeNull();
      const signed=await portal.signAgreement(ready,'Writer',true);
      if(authorFirst){
        expect(signed.agreement).toMatchObject({executed:false,pdfAvailable:false,authorReview:{decision:'accepted'}});
        expect(files.size).toBe(0);
        expect((await api(download)).status).toBe(404);
        const counter={expectedRevision:signed.agreement.requestRevision,approvedRevision:ready.approvedRevision,
          approvedCanonicalSha256:ready.approvedCanonicalSha256,typedName:'Test Publisher',consent:true,consentVersion:'1.0.0'};
        await expect(service.countersignAgreement(admin,id,{...counter,consent:false})).rejects.toMatchObject({status:400});
        await expect(service.countersignAgreement(admin,id,{...counter,expectedRevision:ready.requestRevision})).rejects.toMatchObject({status:409});
        expect((await staffCall(item+'/publisher-signature','POST',counter)).status).toBe(200);
        await service.countersignAgreement(admin,id,counter);
      }else{
        expect((await api(sign,payload)).status).toBe(200);
      }
      expect(await review()).toMatchObject({executed:true,pdfAvailable:true});
      expect(files.size).toBe(1);
      const activated=await staffCall(activation,'POST',{publishingRequestId:id});
      expect(activated.status,await activated.text()).toBe(200);
      const payment=await api(base+'receipts');
      const summary=await payment.json();
      expect(payment.status,JSON.stringify(summary)).toBe(200);
      expect(summary).toMatchObject({test:true,paidPaise:0,duePaise:summary.totalPaise,url:'https://pages.razorpay.com/test-fixture'});
      expect(summary.totalPaise).toBeGreaterThan(0);
      expect(await readVerifiedAgreementArchive(target.apiUrl,'verified',id)).toBe(ready.approvedRevision);
      const file=await (await api(download)).json();
      const bytes=Buffer.from(file.base64,'base64');
      expect(bytes.toString('ascii',0,5)).toBe('%PDF-');
      expect(bytes).toEqual([...files.values()][0]);
      const blob=await verifiedAgreementBlob(file,id,ready.approvedRevision);
      expect(Buffer.from(await blob.arrayBuffer())).toEqual(bytes);
      await expect(verifiedAgreementBlob(file,id,ready.approvedRevision+1)).rejects.toThrow();
      await expect(verifiedAgreementBlob({...file,sha256:'0'.repeat(64)},id,ready.approvedRevision)).rejects.toThrow();
      expect((await fetch(target.apiUrl+'/api/v1/'+download,{headers:{Authorization:'Bearer other'}})).status).toBe(403);
      const link={href:'',download:'',click:vi.fn()};
      vi.stubGlobal('document',{createElement:()=>link});
      vi.stubGlobal('window',{setTimeout:(callback:()=>void)=>callback()});
      try {
        await portal.downloadAgreementPdf(id,ready.approvedRevision);
        await downloadSignedAgreementPdf(target.apiUrl,'verified',id,ready.approvedRevision);
        expect(link.download).toBe(id+'-rev'+ready.approvedRevision+'.pdf');
        await expect(downloadSignedAgreementPdf(target.apiUrl,'other',id,ready.approvedRevision)).rejects.toThrow();
        expect(link.click).toHaveBeenCalledTimes(2);
      } finally { vi.unstubAllGlobals(); }
      const archive=[...docs].find(([key])=>key.startsWith('agreement_execution_archives/'))![1] as {authorUid:string};
      archive.authorUid='other';
      expect((await api(download)).status).toBe(403);
      archive.authorUid='writer';
      files.set([...files.keys()][0],Buffer.from('altered'));
      expect((await api(download)).status).toBe(409);
      return;
    }
    const comment=await api(base+'customization-comments',{thread:'plan',body:'Please clarify copies.',expectedRevision:ready.requestRevision,actorName:'Spoof',kind:'reply'});
    expect(await comment.json()).toEqual({saved:true});
    const updated=await review();
    expect(updated.planCustomizationThread.at(-1)).toMatchObject({body:'Please clarify copies.',kind:'comment',authorName:'Writer'});
    const change=await api(base+'agreement-review',{decision:'changes_requested',note:'Please revise the timeline.',
      expectedRevision:updated.requestRevision,approvedRevision:updated.approvedRevision,approvedCanonicalSha256:updated.approvedCanonicalSha256});
    expect(change.status).toBe(200);
    expect((await loadCanonicalRequestStatuses(target,'verified')).requests.find(row=>row.agreementId===id)?.status).toBe('changes_requested');
    await service.addCustomizationComment(admin,id,{thread:'agreement',body:'We will revise the timeline.',expectedRevision:current().revision});
    expect((await review()).agreementCustomizationThread.at(-1)).toMatchObject({authorRole:'publisher',body:'We will revise the timeline.'});
    expect((await api(base+'author-signature',{})).status).toBe(404);
    expect((await api(base+'approve',{})).status).toBe(404);
  }finally{server.close();}
});

it('public ₹0 Testing Plan (sandbox-zero) loads from canonical plans and submits into agreement status', async () => {
  if (!ENABLE_PUBLIC_ZERO_TEST_PLAN) return;
  const docs = new Map<string, unknown>();
  const snap = (path: string) => ({ exists: docs.has(path), data: () => docs.get(path) });
  const native = {
    collection: (collection: string) => {
      const filters = new Map<string, string>();
      const query = {
        where: (key: string, _op: string, value: string) => { filters.set(key, value); return query; },
        orderBy: () => query,
        limit: () => query,
        get: async () => ({
          docs: [...docs]
            .filter(([path, data]) => path.startsWith(collection + '/') && [...filters].every(([key, value]) => (data as Record<string, unknown>)[key] === value))
            .map(([path]) => snap(path)),
        }),
      };
      return query;
    },
    doc: (path: string) => ({ path, get: async () => snap(path) }),
    runTransaction: async (fn: Function) => fn({
      get: async (ref: { path: string }) => snap(ref.path),
      create: (ref: { path: string }, value: unknown) => docs.set(ref.path, value),
      set: (ref: { path: string }, value: unknown, options?: { merge: boolean }) =>
        docs.set(ref.path, options?.merge ? Object.assign({}, docs.get(ref.path), value) : value),
    }),
  };
  const project = 'demo-sandbox-zero';
  const auth = {
    verifyIdToken: async () => ({
      uid: 'writer-zero',
      email: 'zero@example.test',
      email_verified: true,
      aud: project,
      iss: 'https://securetoken.google.com/' + project,
      exp: Math.floor(Date.now() / 1000) + 600,
    }),
  };
  const app = express();
  app.use(express.json(), authorApi(native as never, auth as never, project));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing listener');
    const target = { apiUrl: 'http://127.0.0.1:' + address.port, authorPortalUrl: '/account?accountTab=agreements' };
    const plans = await loadCanonicalPlans(target, 'verified');
    const zeroPlan = plans.find((row) => row.planId === 'sandbox-zero');
    expect(zeroPlan).toMatchObject({ planId: 'sandbox-zero', basePricePaise: 0, isInternalTestPlan: true });
    const receipt = await submitCanonicalRequest(target, 'verified', {
      planId: zeroPlan!.planId,
      planVersion: zeroPlan!.version,
      authorName: 'Zero Tester',
      authorPhone: '9999999999',
      bookTitle: 'Sandbox Book',
      language: 'English',
      pageCount: 100,
      requirements: '',
    }, 'sandbox-zero-submit');
    expect(receipt.status).toBe('received');
    const statuses = await loadCanonicalRequestStatuses(target, 'verified');
    expect(statuses.requests).toEqual(expect.arrayContaining([
      expect.objectContaining({
        agreementId: receipt.id,
        planId: 'sandbox-zero',
        isInternalTestRecord: true,
        status: 'received',
      }),
    ]));
  } finally {
    server.close();
  }
});

it('locks linked CRM author identity on intake and supports return-to-author + resubmit through authorApi', async () => {
  const docs = new Map<string, unknown>();
  const snap = (path: string) => ({ exists: docs.has(path), data: () => docs.get(path) });
  const native = {
    collection: (collection: string) => {
      const filters = new Map<string, string>();
      const query = {
        where: (key: string, _op: string, value: string) => { filters.set(key, value); return query; },
        orderBy: () => query,
        limit: () => query,
        get: async () => ({
          docs: [...docs]
            .filter(([path, data]) => path.startsWith(collection + '/') && [...filters].every(([key, value]) => (data as Record<string, unknown>)[key] === value))
            .map(([path]) => snap(path)),
        }),
      };
      return query;
    },
    doc: (path: string) => ({ path, get: async () => snap(path) }),
    runTransaction: async (fn: Function) => fn({
      get: async (ref: { path: string }) => snap(ref.path),
      create: (ref: { path: string }, value: unknown) => docs.set(ref.path, value),
      set: (ref: { path: string }, value: unknown, options?: { merge: boolean }) =>
        docs.set(ref.path, options?.merge ? Object.assign({}, docs.get(ref.path), value) : value),
    }),
  };
  const project = 'demo-identity-lock';
  docs.set('admins/staff', { active: true, role: 'admin' });
  docs.set('crm_authors/AUTH-LOCKED', {
    id: 'AUTH-LOCKED',
    name: 'Canonical Author Name',
    email: 'locked@example.test',
    phone: '9876543210',
  });
  docs.set('author_accounts/writer-locked', {
    firebaseUid: 'writer-locked',
    authorId: 'AUTH-LOCKED',
    status: 'active',
    verifiedEmail: 'locked@example.test',
    identityProofMethod: 'invitation_acceptance',
    identityVerifiedAt: '2026-12-20T00:00:00.000Z',
    linkedPublishingRequestIds: [],
  });
  const auth = {
    verifyIdToken: async (token: string) => ({
      uid: token === 'staff' ? 'staff' : 'writer-locked',
      email: token === 'staff' ? 'staff@example.test' : 'locked@example.test',
      email_verified: true,
      aud: project,
      iss: 'https://securetoken.google.com/' + project,
      exp: Math.floor(Date.now() / 1000) + 600,
    }),
  };
  const app = express();
  app.use(express.json(), authorApi(native as never, auth as never, project, undefined, false, undefined, true));
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing listener');
    const base = 'http://127.0.0.1:' + address.port + '/api/v1/';
    const plansRes = await fetch(base + 'website-publishing-plans', {
      headers: { Authorization: 'Bearer writer' },
    });
    expect(plansRes.status).toBe(200);
    const plansJson = await plansRes.json();
    expect(plansJson.linkedAuthor).toMatchObject({
      authorId: 'AUTH-LOCKED',
      name: 'Canonical Author Name',
      email: 'locked@example.test',
    });
    const inf = plansJson.plans.find((p: { planId: string }) => p.planId === 'infinity');
    const submitRes = await fetch(base + 'website-publishing-requests', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer writer',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'locked-submit-1',
      },
      body: JSON.stringify({
        planId: inf.planId,
        planVersion: inf.version,
        authorName: 'Wrong Typed Name',
        authorPhone: '9876543210',
        bookTitle: 'Locked Identity Book',
        language: 'English',
        pageCount: 120,
      }),
    });
    expect(submitRes.status).toBe(201);
    const { request: created } = await submitRes.json();
    const stored = docs.get('publishing_requests/' + created.id) as { authorId: string; authorName: string; revision: number };
    expect(stored.authorId).toBe('AUTH-LOCKED');
    expect(stored.authorName).toBe('Canonical Author Name');

    const returnRes = await fetch(base + 'publishing-requests/' + created.id + '/return-to-author', {
      method: 'POST',
      headers: { Authorization: 'Bearer staff', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: stored.revision, note: 'Please clarify subtitle.' }),
    });
    expect(returnRes.status).toBe(200);
    const { request: returned } = await returnRes.json();
    expect(returned.returnedToAuthor.note).toBe('Please clarify subtitle.');

    const resubmitRes = await fetch(base + 'publishing-requests/' + created.id + '/author-resubmit', {
      method: 'POST',
      headers: { Authorization: 'Bearer writer', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: returned.revision,
        bookTitle: 'Locked Identity Book Revised',
        authorName: 'Still Wrong Name',
        authorReply: 'Clarified.',
      }),
    });
    expect(resubmitRes.status).toBe(200);
    const { request: resubmitted } = await resubmitRes.json();
    expect(resubmitted.bookTitle).toBe('Locked Identity Book Revised');
    expect(resubmitted.authorName).toBe('Canonical Author Name');
    expect(resubmitted.stage).toBe('request_received');
  } finally {
    server.close();
  }
});
