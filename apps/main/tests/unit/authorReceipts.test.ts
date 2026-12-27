import {it,expect} from 'vitest';
import {createHmac} from 'node:crypto';
import express from 'express';
import {once} from 'node:events';
import {paymentReference,receiptRouter} from '../../server/author-receipts.mjs';
import {sha256Hex,canonicalizeJson} from '../../../admin/server/foundation/canonicalVerification.mjs';

const secret='local-sandbox-webhook-fixture';
const env={ASTRALINK_RECEIPTS_TEST:'true',RAZORPAY_TEST_AUTHOR_UID:'writer',
 RAZORPAY_TEST_PAGE_URL:'https://pages.razorpay.com/test-fixture',
 RAZORPAY_TEST_KEYS:JSON.stringify({key_id:'rzp_test_fixture',key_secret:'fixture'}),
 RAZORPAY_TEST_WEBHOOK_SECRET:secret};
it('refuses live mode',()=>{
 expect(()=>receiptRouter({},{...env,ALLOW_LIVE_PAYMENTS:'true'} as never)).toThrow();
});
it('records verified test slips once per payment and isolates refunds from GST files',async()=>{
 const approvedPayload={agreementId:'A',authorId:'W',bookTitle:'Test',negotiatedTerms:{currency:'INR',agreedAmountPaise:1000000}};
 const hash=sha256Hex(canonicalizeJson(approvedPayload));
 const receipt=paymentReference('A',hash);
 const executionMethod='first_party_electronic_acceptance';
 const request={authorId:'W',bookTitle:'Test',authorEmail:'writer@example.test',authorUid:'writer',executionMethod,
  agreementExecuted:true,executionArchiveId:'X',approvedRevision:1,canonicalAgreementSha256:'sha256:'+hash,agreedTotalPaise:1000000};
 const docs=new Map<string,any>([['publishing_requests/A',request],['agreement_execution_archives/X',{
  approvedPayload,approvedCanonicalSha256:'sha256:'+hash,authorId:'W',agreementId:'A',revision:1,executionMethod,
  agreedAmountPaise:1000000,artifactStatus:'signed_pdf_archived',artifact:{sha256:'x'},authorUid:'writer',
  authorSignature:{uid:'writer'},publisherSignature:{uid:'publisher'}}]]);
 const getDoc=async(path:string)=>({data:()=>docs.get(path)});
 const db={getDoc,runTransaction:(fn:Function)=>fn({get:getDoc,create:(p:string,v:unknown)=>{expect(docs.has(p)).toBe(false);docs.set(p,v);},set:(p:string,v:unknown)=>docs.set(p,v)})};
 const projectId='demo-invoice';
 const auth={verifyIdToken:async(uid:string)=>({uid,email:'writer@example.test',email_verified:true,aud:projectId,
  iss:'https://securetoken.google.com/'+projectId,exp:Date.now()/1000+600})};
 const row={entity:'payment',id:'pay_ABC',notes:{agreement_reference:receipt},currency:'INR',amount:500000,amount_refunded:0,
  email:request.authorEmail,status:'captured',captured:true,created_at:1790000000};
 let calls=0;
 const provider=async(url:unknown)=>{
   calls++;
   expect(url).toBe('https://api.razorpay.com/v1/payments/'+row.id);
   return Response.json(row);
 };
 const server=express().use(receiptRouter({db,auth,projectId},env as never,provider as typeof fetch)).listen(0,'127.0.0.1');
 try{
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error();
  const root='http://127.0.0.1:'+address.port+'/api/v1/';
  const read=(uid='writer')=>fetch(root+'publishing-requests/A/receipts',{headers:{Authorization:'Bearer '+uid}});
  const verify=(paymentId=row.id,uid='writer')=>fetch(root+'publishing-requests/A/receipts/verify',{
    method:'POST',headers:{Authorization:'Bearer '+uid,'Content-Type':'application/json'},
    body:JSON.stringify({paymentId,amount:1,status:'captured'})});
  const hook=(valid=true)=>{
   const body=JSON.stringify(row.amount_refunded?
    {event:'refund.processed',payload:{refund:{entity:{payment_id:row.id}}}}:
    {event:'payment.captured',payload:{payment:{entity:{id:row.id,amount:999999}}}});
   return fetch(root+'webhooks/author-receipts-test',{method:'POST',body,headers:{'content-type':'application/json',
    'x-razorpay-signature':createHmac('sha256',valid?secret:'wrong').update(body).digest('hex')}});
  };
  expect((await read('other')).status).toBe(404);
  request.agreementExecuted=false;
  expect((await read()).status).toBe(409);
  expect((await verify()).status).toBe(409);
  request.agreementExecuted=true;
  expect((await verify(row.id,'other')).status).toBe(404);
  expect((await verify('invalid')).status).toBe(400);
  expect(calls).toBe(0);
  const summary=async()=> (await read()).json();
  expect(await summary()).toMatchObject({reference:receipt,paidPaise:0,url:env.RAZORPAY_TEST_PAGE_URL});
  expect((await hook(false)).status).toBe(400);
  row.notes.agreement_reference=paymentReference('other',hash);
  expect((await verify()).status).toBe(409);
  row.notes.agreement_reference=receipt;
  row.captured=false;
  expect((await verify()).status).toBe(409);
  row.captured=true;
  row.email='wrong@example.test';
  expect((await verify()).status).toBe(409);
  await hook();
  expect((await summary()).transactions).toHaveLength(0);
  row.email=request.authorEmail;
  expect(await (await verify()).json()).toEqual({verified:true});
  expect((await verify()).status).toBe(200);
  expect(await summary()).toMatchObject({paidPaise:500000,duePaise:500000,transactions:[{id:'pay_ABC'}]});
  expect((await hook()).status).toBe(204);
  expect((await hook()).status).toBe(204);
  expect(await summary()).toMatchObject({paidPaise:500000,duePaise:500000,transactions:[{id:'pay_ABC'}]});
  row.id='pay_DEF';
  await hook();
  expect(await summary()).toMatchObject({paidPaise:1000000,duePaise:0,url:null});
  row.amount_refunded=100000;
  expect((await verify()).status).toBe(200);
  await hook();await hook();
  expect(await summary()).toMatchObject({paidPaise:900000,duePaise:100000,url:null});
  expect([...docs.keys()].some(p=>p.startsWith('project_payment_plans/')||p.startsWith('private_publishing_files/'))).toBe(false);
 }finally{server.close();}
});
