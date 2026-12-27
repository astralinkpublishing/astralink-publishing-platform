import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createZohoBooksReadAdapter} from '../server/commercial/zoho-books-read.mjs';
import {verifyApprovedBooksInvoice} from '../server/commercial/books-invoice-verification.mjs';
const organizationId='123456789',invoiceId='234567890',customerId='345678901';
const input={organizationId,invoiceId,customerId,projectId:'P1',authorId:'A1'};
const invoice={invoice_id:invoiceId,customer_id:customerId,reference_number:'ASM1',currency_code:'INR',status:'partially_paid',is_inclusive_tax:false,total:1180,tax_total:180,balance:680,payment_made:500,credits_applied:0,tax_amount_withheld:0,write_off_amount:0,customer_name:'private fixture',notes:'private fixture'};
const config={confirmed:true,environment:'live',organizationId,getAccessToken:async()=> 'fixture-read-token'};
test('Books adapter is disabled by default and cannot read an unapproved organization',async()=>{
 for(const change of [{confirmed:false},{environment:'sandbox'},{organizationId:'bad'},{getAccessToken:undefined}])assert.equal(createZohoBooksReadAdapter({...config,...change}).configured,false);
 let calls=0;
 const gateway=createZohoBooksReadAdapter({...config,fetcher:async()=>{calls++;return Response.json({code:0,invoice});}});
 for(const change of [{organizationId:'987654321'},{invoiceId:'../other'},{customerId:'bad'},{projectId:'a/b'}])await assert.rejects(()=>gateway.getInvoiceEvidence({...input,...change}));
 assert.equal(calls,0);
});
test('Books adapter performs one fixed India GET, excludes unrelated personal data and verifies signed totals',async()=>{
 const gateway=createZohoBooksReadAdapter({...config,fetcher:async(url:string,options:RequestInit)=>{
   assert.equal(url,'https://www.zohoapis.in/books/v3/invoices/'+invoiceId+'?organization_id='+organizationId);
   assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.body,undefined);
   assert.equal((options.headers as Record<string,string>).Authorization,'Zoho-oauthtoken fixture-read-token');
   return Response.json({code:0,invoice});
 }});
 const evidence=await gateway.getInvoiceEvidence(input);
 assert.equal(evidence.environment,'live');assert.equal('customer_name' in evidence.invoice,false);assert.equal('notes' in evidence.invoice,false);
 const contract={id:'AGR1',revision:'a'.repeat(64),projectId:'P1',authorId:'A1',currency:'INR',executed:true,amountMinor:118000,zohoBooksOrganizationId:organizationId};
 const plan={projectId:'P1',authorId:'A1',agreementId:contract.id,agreementRevision:contract.revision,agreedTotalPaise:118000,paidPaise:50000,outstandingPaise:68000};
 const approvedTax={status:'approved',agreementId:contract.id,agreementRevision:contract.revision,projectId:'P1',authorId:'A1',organizationId,customerId,invoiceId,reference:'ASM1',mode:'exclusive',supply:'intra',taxablePaise:100000,cgstPaise:9000,sgstPaise:9000,igstPaise:0,totalPaise:118000};
 assert.equal(verifyApprovedBooksInvoice({contract,plan,approvedTax,invoice:evidence.invoice,organizationId}).status,'matched');
 const incomplete=createZohoBooksReadAdapter({...config,fetcher:async()=>Response.json({code:0,invoice:{...invoice,tax_amount_withheld:undefined}})});
 const missing=await incomplete.getInvoiceEvidence(input);
 assert.throws(()=>verifyApprovedBooksInvoice({contract,plan,approvedTax,invoice:missing.invoice,organizationId}));
});
test('Books adapter rejects provider errors, identity mismatch, wrong currency and token failures',async()=>{
 for(const changed of [{invoice_id:'12345'},{customer_id:'99999'},{currency_code:'USD'},{organization_id:'99999'}]){
   const gateway=createZohoBooksReadAdapter({...config,fetcher:async()=>Response.json({code:0,invoice:{...invoice,...changed}})});
   await assert.rejects(()=>gateway.getInvoiceEvidence(input),{code:'BOOKS_READ_MISMATCH'});
 }
 for(const fetcher of [async()=>Response.json({code:1}),async()=>new Response('fixture',{status:403}),async()=>{throw Error('fixture');}]){
   const gateway=createZohoBooksReadAdapter({...config,fetcher});
   await assert.rejects(()=>gateway.getInvoiceEvidence(input));
 }
 const gateway=createZohoBooksReadAdapter({...config,getAccessToken:async()=>{throw Error('fixture-secret');}});
 await assert.rejects(()=>gateway.getInvoiceEvidence(input),{code:'BOOKS_READ_UNAVAILABLE'});
});
