import {describe,it,expect,vi} from 'vitest';
import {loadCanonicalPlans,loadCanonicalRequestStatuses,submitCanonicalRequest,validateCanonicalRequestTarget} from '../../src/features/agreements/canonicalRequestClient';
const cfg={stagedAgreementsEnabled:true,combinedStaging:false,productionAgreementsEnabled:false,apiUrl:'https://api.staging-fixture.org',authorPortalUrl:'https://author.staging-fixture.org'};
const target=validateCanonicalRequestTarget(cfg);
const input={planId:'galaxy_v1',planVersion:'1',authorName:'Synthetic Writer',authorPhone:'9999999999',bookTitle:'Test',language:'Hindi',genre:'Fiction',pageCount:120,requirements:''};
describe('canonical website request handoff',()=>{
 it('fails closed outside isolated staged mode',()=>{
  for(const change of [{stagedAgreementsEnabled:false},{combinedStaging:true},{productionAgreementsEnabled:true},{apiUrl:'http://api.staging-fixture.org'},{authorPortalUrl:'https://user:password@portal.staging-fixture.org'},{apiUrl:cfg.authorPortalUrl}])expect(()=>validateCanonicalRequestTarget({...cfg,...change})).toThrow();
 });
 it('loads authoritative plans and sends only request details, token and retry key',async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({plans:[{planId:'galaxy_v1',version:'1',planName:'Fixture',currency:'INR',basePricePaise:100}]}),{status:200}));
  expect(await loadCanonicalPlans(target,'token',fetcher as typeof fetch)).toHaveLength(1);
  const post=vi.fn(async()=>new Response(JSON.stringify({request:{id:'REQ1',bookTitle:'Test',planName:'Fixture',status:'received'}}),{status:201}));
  expect(await submitCanonicalRequest(target,'token',input,'retry-key',post as typeof fetch)).toEqual({id:'REQ1',bookTitle:'Test',planName:'Fixture',status:'received'});
  expect(post).toHaveBeenCalledWith(target.apiUrl+'/api/v1/website-publishing-requests',expect.objectContaining({method:'POST',credentials:'omit',redirect:'error',headers:expect.objectContaining({'Authorization':'Bearer token','Idempotency-Key':'retry-key'}),body:JSON.stringify(input)}));
 });
 it('does not claim success when duplicate, stale or invalid response occurs',async()=>{
  for(const code of ['DUPLICATE_ACTIVE_REQUEST','PLAN_VERSION_STALE']){
   const fetcher=async()=>new Response(JSON.stringify({code}),{status:409});
   await expect(submitCanonicalRequest(target,'token',input,'retry-key',fetcher as typeof fetch)).rejects.toMatchObject({code});
  }
  const invalid=async()=>new Response('{}',{status:200});
  await expect(submitCanonicalRequest(target,'token',input,'retry-key',invalid as typeof fetch)).rejects.toMatchObject({code:'INVALID_RESPONSE'});
 });
 it('reads the authenticated status projection and rejects unknown states',async()=>{
  const row={agreementId:'REQ1',bookTitle:'Test',planName:'Fixture',status:'invitation_required'};
  const fetcher=vi.fn(async()=>Response.json({requests:[{...row,internalNotes:'private'}],truncated:false}));
  await expect(loadCanonicalRequestStatuses(target,'token',fetcher as typeof fetch)).resolves.toEqual({requests:[row],truncated:false});
  expect(fetcher).toHaveBeenCalledWith(target.apiUrl+'/api/v1/my-agreement-requests',expect.objectContaining({cache:'no-store',credentials:'omit',headers:expect.objectContaining({Authorization:'Bearer token'})}));
  await expect(loadCanonicalRequestStatuses(target,'token',async()=>Response.json({requests:[{...row,status:'unknown'}],truncated:false}))).rejects.toMatchObject({code:'INVALID_RESPONSE'});
  await expect(loadCanonicalRequestStatuses(target,'',fetcher as typeof fetch)).rejects.toMatchObject({code:'UNAUTHENTICATED'});
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
});

it('forwards independent initial comment threads and manuscript summary to the canonical request',async()=>{
 const body={...input,planCustomizationComment:'Extra copies',agreementCustomizationComment:'Clarify terms',manuscriptSummary:'Pen name: Example'};
 const post=vi.fn(async()=>Response.json({request:{id:'REQ2',bookTitle:'Test',planName:'Fixture',status:'received'}}));
 await submitCanonicalRequest(target,'token',body,'four-block',post as typeof fetch);
 expect(post).toHaveBeenCalledWith(target.apiUrl+'/api/v1/website-publishing-requests',expect.objectContaining({body:JSON.stringify(body)}));
});

it('validates server milestone projection without treating unsigned status as executed',async()=>{
 const row={agreementId:'REQ1',bookTitle:'Test',planName:'Fixture',status:'ready',progress:{milestone:'signing',executionVerified:false,awaitingParty:'publisher'}};
 await expect(loadCanonicalRequestStatuses(target,'token',async()=>Response.json({requests:[row],truncated:false}))).resolves.toEqual({requests:[row],truncated:false});
 await expect(loadCanonicalRequestStatuses(target,'token',async()=>Response.json({requests:[{...row,progress:{milestone:'signed',executionVerified:true,executionRef:'AGR1'}}],truncated:false}))).rejects.toMatchObject({code:'INVALID_RESPONSE'});
});

it('rejects duplicate plan identities, malformed inclusions and conflicting agreement milestones',async()=>{
 const plan={planId:'orbit',version:'1',planName:'Orbit',currency:'INR',basePricePaise:100};
 for(const plans of [[plan,plan],[{...plan,includedServices:[{label:'Cover'}]}],[{...plan,royaltyTerms:123}],[{...plan,includedAuthorCopies:-1}]])
  await expect(loadCanonicalPlans(target,'token',async()=>Response.json({plans}))).rejects.toMatchObject({code:'INVALID_RESPONSE'});
 const row={agreementId:'REQ1',bookTitle:'Test',planName:'Orbit',status:'closed',progress:{milestone:'approved',executionVerified:false}};
 await expect(loadCanonicalRequestStatuses(target,'token',async()=>Response.json({requests:[row],truncated:false}))).rejects.toMatchObject({code:'INVALID_RESPONSE'});
});

it('forwards customer billing address and pen name without GSTIN or payment fields',async()=>{
 const body={...input,penName:'Test Writer',billingAddress:'Test address'};
 const post=vi.fn(async()=>Response.json({request:{id:'REQ3',bookTitle:'Test',planName:'Fixture',status:'received'}}));
 await submitCanonicalRequest(target,'token',body,'billing-fields',post as typeof fetch);
 expect(post).toHaveBeenCalledWith(target.apiUrl+'/api/v1/website-publishing-requests',expect.objectContaining({body:JSON.stringify(body)}));
});

import {canonicalDraftKey,readCanonicalSessionDraft,writeCanonicalSessionDraft,clearCanonicalSessionDraft} from '../../src/features/agreements/canonicalSessionDraft';
it('resumes an opted-in draft only within its account and target scope; excludes billing and payment data',()=>{
 const values=new Map<string,string>();
 const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
 const key=canonicalDraftKey('writer',target.apiUrl,'orbit');
 const draft={planId:'orbit',name:'Test Writer',phone:'9999999999',title:'Test',language:'Hindi',genre:'Fiction',pages:'120',requirements:'',usesPenName:true,penName:'Pen',planComment:'Copies',agreementComment:'Royalty'};
 expect(writeCanonicalSessionDraft(storage,key,{...draft,billingAddress:'PRIVATE',token:'SECRET',paymentReady:true} as typeof draft,1000)).toBe(true);
 expect(readCanonicalSessionDraft(storage,key,2000)).toEqual(draft);
 expect(values.get(key)).not.toContain('PRIVATE');expect(values.get(key)).not.toContain('SECRET');
 expect(readCanonicalSessionDraft(storage,canonicalDraftKey('other',target.apiUrl,'orbit'),2000)).toBeNull();
 expect(readCanonicalSessionDraft(storage,canonicalDraftKey('writer','https://other.example.org','orbit'),2000)).toBeNull();
 expect(readCanonicalSessionDraft(storage,key,1000+2*60*60*1000)).toBeNull();
 expect(values.has(key)).toBe(false);
 expect(writeCanonicalSessionDraft(null,key,draft,1000)).toBe(false);
 expect(writeCanonicalSessionDraft(storage,key,draft,1000)).toBe(true);
 clearCanonicalSessionDraft(storage,key);expect(values.has(key)).toBe(false);
});
