import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewSignedInvoice} from '../server/commercial/invoice-review-preview.mjs';
import {createFinanceService} from '../server/commercial/finance.mjs';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
const contract={id:'AGR1',revision:'a'.repeat(64),projectId:'P1',bookId:'B1',authorId:'A1',currency:'INR',executed:true,executedAt:'2026-12-09T10:00:00Z',amountMinor:118000};
const plan={id:'P1',projectId:'P1',authorId:'A1',agreementId:'AGR1',agreementRevision:contract.revision,currency:'INR',agreedTotalPaise:118000,paidPaise:50000,outstandingPaise:68000,reconciliationStatus:'balanced',revision:2};
const input={expectedRevision:2,taxableInputPaise:100000,rateBps:1800,mode:'exclusive',supply:'intra',classification:'9989'};
test('staff review calculates exact tax split without changing the signed payable total',()=>{
 const result=previewSignedInvoice({contract,plan,input});
 assert.equal(result.taxablePaise,100000);assert.equal(result.cgstPaise,9000);assert.equal(result.sgstPaise,9000);assert.equal(result.igstPaise,0);
 assert.equal(result.totalPaise,118000);assert.equal(result.outstandingPaise,68000);assert.equal(result.canIssue,false);
 const other=previewSignedInvoice({contract,plan,input:{...input,mode:'inclusive',taxableInputPaise:118000,supply:'inter'}});
 assert.equal(other.igstPaise,18000);assert.equal(other.taxablePaise,100000);assert.equal(other.cgstPaise,0);
});
test('invoice review refuses stale, sandbox, unauthorized gross or ambiguous input',()=>{
 for(const change of [{input:{...input,expectedRevision:1}},{input:{...input,taxableInputPaise:118000}},{input:{...input,rateBps:undefined}},{input:{...input,classification:''}},{plan:{...plan,paymentEnvironment:'sandbox'}},{contract:{...contract,zohoEnvironment:'sandbox'}},{plan:{...plan,reconciliationStatus:'mismatch'}},{plan:{...plan,authorId:'OTHER'}}])assert.throws(()=>previewSignedInvoice({contract,plan,input,...change}));
});
test('finance service preview is staff-only and performs no writes',async()=>{
 const db=createTransactionalFirestoreAdapter({'projects/P1':{id:'P1',authorId:'A1',bookId:'B1',state:'active'},'ppms_trusted_completion_evidence/P1':{contract},'project_payment_plans/P1':plan});
 const finance=createFinanceService({db});const actor={uid:'finance1',role:'finance',email:'finance@example.test',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
 const before=db.snapshotAll();assert.equal((await finance.invoicePreview(actor,'P1',input)).totalPaise,118000);assert.deepEqual(db.snapshotAll(),before);
 await assert.rejects(()=>finance.invoicePreview({...actor,role:'customer'},'P1',input));assert.deepEqual(db.snapshotAll(),before);
});
