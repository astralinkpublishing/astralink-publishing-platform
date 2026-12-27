import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalogueApprovalReviewClient} from '../src/features/catalogue/catalogueApprovalReviewClient.ts';
const preview={digest:'a'.repeat(64),guardRevision:7,capabilities:{publicationApprover:true,storefrontPreview:true},data:{books:[],authors:[]}};
const response=(data:unknown,status=200)=>new Response(JSON.stringify({apiVersion:'bookstore.v1',data}),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
test('catalogue approval review client only sends credentials to isolated Main and preserves exact preview generation',async()=>{
 const calls:{url:string;options?:RequestInit}[]=[];
 const fetcher:typeof fetch=async(input,options)=>{calls.push({url:String(input),options});return response(calls.length===1?preview:{revision:preview.digest});};
 const c=createCatalogueApprovalReviewClient({enabled:true,origin:'http://127.0.0.1:3001',getIdToken:async()=> 'fixture-token'},fetcher);
 const p=await c.preview();assert.equal(p.kind,'ok');if(p.kind!=='ok')throw Error('Preview unavailable');
 assert.deepEqual(await c.approve(p.data),{kind:'ok',data:{revision:preview.digest}});
 assert.equal(calls[0].url,'http://127.0.0.1:3001/api/admin/v1/catalogue/feed/preview');
 assert.deepEqual(JSON.parse(String(calls[1].options?.body)),{digest:preview.digest,guardRevision:7});
 assert.equal(calls[1].options?.redirect,'error');
 const denied=await c.approve({...preview,capabilities:{...preview.capabilities,publicationApprover:false}});
 assert.equal(denied.kind,'denied');assert.equal(calls.length,2);
 for(const origin of ['https://astralink.in','https://other.example','http://127.0.0.1:3002']){
  assert.equal((await createCatalogueApprovalReviewClient({enabled:true,origin,getIdToken:async()=> 'fixture-token'},fetcher).preview()).kind,'disabled');
 }
 assert.equal(calls.length,2);
});
test('approval bridge rejects stale, malformed and unexpected acknowledgement',async()=>{
 const cfg={enabled:true,origin:'http://127.0.0.1:3001',getIdToken:async()=> 'fixture-token'};
 const c=createCatalogueApprovalReviewClient(cfg,async()=>response({},409));
 assert.equal((await c.approve(preview)).kind,'conflict');
 assert.equal((await createCatalogueApprovalReviewClient(cfg,async()=>response({revision:'b'.repeat(64)})).approve(preview)).kind,'unavailable');
 assert.equal((await createCatalogueApprovalReviewClient(cfg,async()=>response({...preview,guardRevision:-1})).preview()).kind,'unavailable');
});
