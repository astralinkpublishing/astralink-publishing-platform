import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createZohoCanonicalSandboxAdapter,exactMinorUnits} from '../server/commercial/zoho-canonical-sandbox.mjs';
import {verifyApprovedBooksInvoice} from '../server/commercial/books-invoice-verification.mjs';
import {createStagingZohoSandbox,createZohoSandboxTokenSupplier} from '../server/commercial/zoho-staging-oauth.mjs';
const now=Date.parse('2026-12-09T12:00:00Z');
const accountId='123456789';
const request={accountId,reference:'ASM-test',amountMinor:399900,currency:'INR'};
const session={payments_session_id:'SES-1',reference_number:'ASM-test',currency:'INR',amount:'3999.00',created_time:now/1000,expiry_time:now/1000+900};
const payment={payment_id:'PAY-1',payments_session_id:'SES-1',reference_number:'ASM-test',currency:'INR',status:'succeeded',amount:'3999.00',amount_captured:'3999.00',amount_refunded:'0.00'};
const response=(body:unknown)=>new Response(JSON.stringify(body),{status:200});
const config={confirmed:true,environment:'sandbox',accountId,getSandboxAccessToken:async()=> 'synthetic-token',clock:()=>new Date(now)};
test('sandbox adapter uses only India sandbox endpoint and exact documented response fields',async()=>{
 const calls:{url:string,init:RequestInit}[]=[];
 const gateway=createZohoCanonicalSandboxAdapter({...config,fetcher:async(url:string,init:RequestInit)=>{calls.push({url,init});return response(init.method==='POST'?{code:0,payments_session:session}:{code:0,payment});}});
 assert.equal(gateway.configured,true);
 const created=await gateway.createSession(request);
 assert.equal(created.amountMinor,399900);assert.equal(created.sessionId,'SES-1');
 const result=await gateway.retrieveCapture({accountId,reference:request.reference,paymentId:'PAY-1',sessionId:'SES-1'});
 assert.equal(result.amountMinor,399900);assert.equal(result.disputed,false);
 assert.deepEqual(calls.map(x=>x.url),['https://paymentssandbox.zoho.in/api/v1/paymentsessions?account_id='+accountId,'https://paymentssandbox.zoho.in/api/v1/payments/PAY-1?account_id='+accountId]);
 assert.equal(calls[0].init.redirect,'error');assert.equal(JSON.parse(String(calls[0].init.body)).amount,3999);
 assert.equal(createZohoCanonicalSandboxAdapter({...config,environment:'live'}).configured,false);
 assert.equal(createZohoCanonicalSandboxAdapter({...config,confirmed:false}).configured,false);
});
test('reject missing refund evidence, wrong capture, dispute and expired session; no unsafe retry',async()=>{
 for(const changes of [{amount_refunded:undefined},{amount_refunded:'1.00'},{status:'disputed'},{status:'partially_refunded'},{status:'initiated'},{amount_captured:'3998.99'},{currency:'USD'},{reference_number:'wrong'},{payments_session_id:'wrong'}]){
  const gateway=createZohoCanonicalSandboxAdapter({...config,fetcher:async()=>response({code:0,payment:{...payment,...changes}})});
  await assert.rejects(()=>gateway.retrieveCapture({accountId,reference:request.reference,paymentId:'PAY-1',sessionId:'SES-1'}));
 }
 const gateway=createZohoCanonicalSandboxAdapter({...config,fetcher:async()=>response({code:0,payments_session:{...session,expiry_time:now/1000}})});
 await assert.rejects(()=>gateway.createSession(request));
 for(const v of [undefined,null,'1.005','1e2','-1',NaN])assert.throws(()=>exactMinorUnits(v));
});
test('recovers only a matched sandbox session and fails closed on mixed outcomes',async()=>{
 const input={...request,sessionId:'SES-1'};
 let remote={...session,status:'succeeded',payments:[{payment_id:'PAY-1',status:'succeeded'}]};
 const gateway=createZohoCanonicalSandboxAdapter({...config,fetcher:async(url:string)=>{
  assert.equal(url,'https://paymentssandbox.zoho.in/api/v1/paymentsessions/SES-1?account_id='+accountId);
  return response({code:0,payments_session:remote});
 }});
 assert.deepEqual(await gateway.retrieveSession(input),{status:'captured',paymentId:'PAY-1'});
 remote={...remote,payments:[...remote.payments,{payment_id:'PAY-2',status:'pending'}]};
 assert.deepEqual(await gateway.retrieveSession(input),{status:'needs_review'});
 remote={...session,expiry_time:now/1000,status:'expired',payments:[]};
 assert.deepEqual(await gateway.retrieveSession(input),{status:'expired'});
 remote={...remote,reference_number:'OTHER'};
 await assert.rejects(()=>gateway.retrieveSession(input),{code:'ZOHO_SANDBOX_MISMATCH'});
});
test('sandbox OAuth is fixed to India and coalesces concurrent token refresh',async()=>{
 let calls=0, time=0;
 const getToken=createZohoSandboxTokenSupplier({clientId:'fixture-id',clientSecret:'fixture-secret',refreshToken:'fixture-refresh',clock:()=>time,
  fetcher:async(url:string,options:RequestInit)=>{
   calls++;
   assert.equal(url,'https://accounts.zoho.in/oauth/v2/token');
   assert.equal(options.redirect,'error');
   assert.equal(new URLSearchParams(String(options.body)).get('grant_type'),'refresh_token');
   return response({access_token:'fixture-token-'+calls,expires_in:3600});
  },
 });
 assert.deepEqual(await Promise.all([getToken(),getToken()]),['fixture-token-1','fixture-token-1']);
 assert.equal(await getToken(),'fixture-token-1');
 time=3_571_000;
 assert.equal(await getToken(),'fixture-token-2');
 assert.equal(calls,2);
});
test('sandbox gateway requires explicit staging mode, account, confirmation and allowlist',()=>{
 const settings={environment:'staging',gatewayMode:'staging_zoho_sandbox',authorPortalUrl:'https://author.staging-fixture.org'};
 const env={ASTRALINK_BACKEND_MODE:'staging',ASTRALINK_STAGING_ZOHO_CONFIRMED:'true',ASTRALINK_STAGING_ZOHO_ACCOUNT_ID:accountId,
  ASTRALINK_STAGING_ZOHO_WIDGET_KEY:'fixture-widget',ASTRALINK_STAGING_ZOHO_ALLOWLIST:'writer@example.test',
  ASTRALINK_STAGING_ZOHO_CLIENT_ID:'fixture-id',ASTRALINK_STAGING_ZOHO_CLIENT_SECRET:'fixture-secret',ASTRALINK_STAGING_ZOHO_REFRESH_TOKEN:'fixture-refresh'};
 assert.equal(createStagingZohoSandbox({...settings,gatewayMode:'disabled'},{}),null);
 const gateway=createStagingZohoSandbox(settings,env);
 assert.equal(gateway.allows('writer@example.test'),true);
 assert.equal(gateway.allows('another@example.test'),false);
 for(const change of [{ASTRALINK_BACKEND_MODE:'production'},{ASTRALINK_STAGING_ZOHO_CONFIRMED:'false'},{ASTRALINK_STAGING_ZOHO_ACCOUNT_ID:''},{ASTRALINK_STAGING_ZOHO_ALLOWLIST:''}]){
  assert.throws(()=>createStagingZohoSandbox(settings,{...env,...change}),{code:'ZOHO_SANDBOX_UNAVAILABLE'});
 }
});
const contract={id:'AGR-1',revision:'a'.repeat(64),projectId:'P1',authorId:'A1',currency:'INR',executed:true,amountMinor:118000,zohoBooksOrganizationId:'ORG1'};
const plan={projectId:'P1',authorId:'A1',agreementId:'AGR-1',agreementRevision:contract.revision,agreedTotalPaise:118000,paidPaise:50000,outstandingPaise:68000};
const approvedTax={status:'approved',agreementId:'AGR-1',agreementRevision:contract.revision,projectId:'P1',authorId:'A1',organizationId:'ORG1',customerId:'C1',invoiceId:'INV1',reference:'ASM1',mode:'exclusive',supply:'intra',taxablePaise:100000,cgstPaise:9000,sgstPaise:9000,igstPaise:0,totalPaise:118000};
const invoice={invoice_id:'INV1',customer_id:'C1',reference_number:'ASM1',currency_code:'INR',status:'partially_paid',is_inclusive_tax:false,total:1180,tax_total:180,balance:680,payment_made:500,credits_applied:0,tax_amount_withheld:0,write_off_amount:0};
test('invoice verification requires approved signed gross total and exact balance; no GST added implicitly',()=>{
 const base={contract,plan,approvedTax,invoice,organizationId:'ORG1'};
 assert.equal(verifyApprovedBooksInvoice(base).outstandingPaise,68000);
 for(const change of [{invoice:{...invoice,customer_id:'wrong'}},{invoice:{...invoice,tax_total:179}},{invoice:{...invoice,balance:679}},{invoice:{...invoice,credits_applied:1}},{invoice:{...invoice,status:'draft'}},{invoice:{...invoice,payment_made:undefined}},{approvedTax:{...approvedTax,totalPaise:139240}},{plan:{...plan,paymentEnvironment:'sandbox'}},{contract:{...contract,zohoEnvironment:'sandbox'}},{organizationId:'OTHER'}])assert.throws(()=>verifyApprovedBooksInvoice({...base,...change}));
});
