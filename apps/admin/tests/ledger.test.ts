import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoBilling,billingTotals,invoiceBalance,issueDemoInvoice,issueCopyOrderInvoice,copyOrderTotal,recordReceipt,reverseReceipt,recordCredit,recordRefund,authorBillingView,parseRupees,ledgerCsv} from '../src/features/billing/ledgerModel.ts';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
const at='2026-11-30T12:00:00Z',id='DEMO-INV-001';
test('issuance is not a receipt; exact integer amounts and project identity',()=>{
 const s=createDemoBilling();assert.equal(billingTotals(s).due,700000);assert.equal(billingTotals(s).received,1300000);
 const p=createDemoProjects()[2];const next=issueDemoInvoice(s,p,{description:'Demo services',amount:123456,dueDate:'2026-12-01'},at);
 assert.equal(billingTotals(next).received,1300000);assert.equal(billingTotals(next).due,823456);
 assert.equal(next.invoices.at(-1)!.authorId,p.authorId);assert.throws(()=>issueDemoInvoice(next,p,{description:'Duplicate',amount:100,dueDate:''},at));
 assert.equal(parseRupees('10.05'),1005);assert.throws(()=>parseRupees('0.001'));assert.throws(()=>parseRupees('-1'));
});
test('installments, duplicate references, overpayment and confirmation',()=>{
 const s=createDemoBilling();assert.throws(()=>recordReceipt(s,id,{amount:100,reference:'A',confirmed:false},at));
 assert.throws(()=>recordReceipt(s,id,{amount:700001,reference:'A',confirmed:true},at));
 const n=recordReceipt(s,id,{amount:700000,reference:'DEMO-NEW',confirmed:true},at);
 assert.equal(invoiceBalance(n,n.invoices[0]).due,0);assert.equal(s.entries.length,4);
 const partial=recordReceipt(s,id,{amount:100000,reference:'DEMO-PARTIAL',confirmed:true},at);
 assert.throws(()=>recordReceipt(partial,id,{amount:100,reference:'demo-partial',confirmed:true},at),/reference already exists/);
});
test('correction appends reversal; refund linked to receipt and bounded',()=>{
 let s=createDemoBilling();const r=s.entries.find(e=>e.kind==='receipt'&&e.invoiceId===id)!;
 s=reverseReceipt(s,id,r.id,'Incorrect entry',at);assert.equal(s.entries.length,5);assert.equal(invoiceBalance(s,s.invoices[0]).received,0);assert.throws(()=>reverseReceipt(s,id,r.id,'Again',at));
 s=recordReceipt(s,id,{amount:400000,reference:'NEW',confirmed:true},at);const fresh=s.entries.at(-1)!;
 s=recordRefund(s,id,fresh.id,{amount:100000,reference:'REFUND-1',reason:'Demo refund',confirmed:true},at);
 assert.equal(invoiceBalance(s,s.invoices[0]).received,300000);assert.throws(()=>reverseReceipt(s,id,fresh.id,'Wrong',at));
 assert.throws(()=>recordRefund(s,id,fresh.id,{amount:300001,reference:'REFUND-2',reason:'Demo',confirmed:true},at));
});
test('credits reduce balance not cash, owner/project projection and CSV formula protection',()=>{
 let s=createDemoBilling();s=recordCredit(s,id,100000,'=DEMO',at);assert.equal(billingTotals(s).due,600000);assert.equal(billingTotals(s).received,1300000);
 assert.throws(()=>recordCredit(s,id,600001,'Too much',at));
 assert.deepEqual(authorBillingView(s,'DEMO-A02','DEMO-P01'),[]);assert.equal(authorBillingView(s,'DEMO-A01','DEMO-P01')[0].due,600000);assert.equal('reference' in authorBillingView(s,'DEMO-A01','DEMO-P01')[0].payments[0],false);
 assert.ok(ledgerCsv(s).includes("'=DEMO"));
});

test('repeat author copy orders get separate invoice and order IDs even after publication',()=>{
 const p=createDemoProjects()[1];let s=createDemoBilling();const input={editionId:p.editions[0].id,reference:'ORDER-A',quantity:20,unitPrice:12500,shipping:15000,dueDate:''};
 s=issueCopyOrderInvoice(s,p,input,at);s=issueCopyOrderInvoice(s,p,{...input,reference:'ORDER-B',quantity:10},at);
 assert.equal(s.invoices.length,4);assert.equal(s.invoices[2].amount,265000);assert.equal(s.invoices[3].amount,140000);
 assert.notEqual(s.invoices[2].copyOrder!.id,s.invoices[3].copyOrder!.id);
 assert.equal(s.invoices[2].category,'author_copies');assert.equal(billingTotals(s).received,1300000);
 const id=s.invoices[2].id;s=recordReceipt(s,id,{amount:100000,reference:'COPY-PAY-A',confirmed:true},at);
 assert.equal(invoiceBalance(s,s.invoices[2]).due,165000);assert.equal(invoiceBalance(s,s.invoices[3]).due,140000);
 assert.equal(invoiceBalance(s,s.invoices[1]).due,0);
 assert.throws(()=>issueCopyOrderInvoice(s,p,{...input,reference:'order-a'},at),/reference already exists/);
 assert.throws(()=>issueCopyOrderInvoice(s,p,{...input,editionId:'wrong',reference:'ORDER-C'},at));
 assert.throws(()=>copyOrderTotal(1.5,10000,0));assert.throws(()=>copyOrderTotal(2,10000,-1));
 assert.equal(authorBillingView(s,p.authorId,p.id)[1].copyOrder?.quantity,20);
 assert.ok(ledgerCsv(s).includes('author_copies'));assert.ok(ledgerCsv(s).includes(s.invoices[2].copyOrder!.id));
});
