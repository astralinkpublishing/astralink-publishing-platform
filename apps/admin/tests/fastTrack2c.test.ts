import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createCopiesService} from '../server/commercial/copies.mjs';
import {createFinanceService} from '../server/commercial/finance.mjs';
import {hasCommercialReadiness} from '../server/commercial/readiness.mjs';

const actor=(uid:string,role:string,authorId:string|null=null)=>({uid,role,authorId,emailVerified:true,tokenExpiresAtMs:Date.now()+60_000});
const staff=actor('staff','admin');
const author=actor('writer','author','A');
const other=actor('other','author','B');
const clock=()=>new Date('2026-12-20T04:00:00.000Z');
const bad=(code:string)=>({code});

function setup() {
  const contract={id:'AGR',revision:'f'.repeat(64),executed:true,executedAt:'2026-12-05T00:00:00Z',
    projectId:'P',authorId:'A',bookId:'BOOK',currency:'INR',amountMinor:10_001,
    payment:'required',paymentSource:'authorized_offline',zohoAccountId:'ZA',zohoBooksOrganizationId:'ZB',
    editions:[{id:'E',format:'paperback',print:true,authorCopies:3,medusaVariantId:'variant_test'}]};
  const db=createTransactionalFirestoreAdapter({
    'projects/P':{id:'P',authorId:'A',bookId:'BOOK',state:'active'},
    'author_accounts/writer':{firebaseUid:'writer',authorId:'A',status:'active',authorWorkspaceEligible:true,roles:['author'],authorizedProjectIds:['P']},
    'author_uid_links/writer':{authorId:'A'},'ppms_trusted_completion_evidence/P':{contract},
  });
  const applied=new Map<string,object>();
  let fail=false;
  const financialProviders={
    medusa:{configured:true,async applyAuthorCopyInventory(command:Record<string,unknown>){
      const key=String(command.key);
      if (!applied.has(key)) applied.set(key,{...command,provider:'medusa',idempotencyKey:key,confirmed:true,reference:'MED-'+key});
      if(fail){fail=false;throw new Error('Response lost after the provider operation');}
      return applied.get(key);
    }},
    zohoPayments:{configured:true,async getPayment(input:{reference:string;orderId?:string}){
      return {id:input.reference,provider:'zoho_payments',accountId:'ZA',projectId:'P',authorId:'A',orderId:input.orderId,
        currency:'INR',status:'captured',disputed:false,refundedMinor:0,capturedMinor:input.orderId?(input.reference==='R2'?1000:500):2001};
    },async getRefund(input:{reference:string;orderId?:string}){
      return {id:input.reference,provider:'zoho_payments',accountId:'ZA',projectId:'P',authorId:'A',
        orderId:input.orderId,paymentId:input.orderId?'R2':'CAP',currency:'INR',status:'succeeded',amountMinor:input.orderId?500:2001};
    }},
    zohoBooks:{configured:true,async getProjectBalance(input:{invoiceId:string}){
      return {invoiceId:input.invoiceId,provider:'zoho_books',organizationId:'ZB',projectId:'P',authorId:'A',currency:'INR',
        amountPaise:10001,outstandingPaise:5000,status:'approved',refundReferences:['RF'],creditNoteReferences:['CN']};
    }},
  };
  return {db,contract,applied,simulateLostResponse:()=>{fail=true;},
    copies:createCopiesService({db,financialProviders,clock}),finance:createFinanceService({db,financialProviders,clock})};
}
const request=(complimentaryQuantity:number,paidQuantity=0)=>({editionId:'E',complimentaryQuantity,paidQuantity,deliveryAddress:'Test fixture only'});
const price={editionId:'E',variantId:'variant_test',unitPricePaise:500};
const schedule={mode:'installments',installments:[
  {label:'Advance',dueDate:'2026-12-01',amountPaise:5000},{label:'Balance',dueDate:'2026-12-29',amountPaise:5001},
]};

test('own private pricing, duplicate requests, and serialized complimentary allocations',async()=>{
  const {db,copies}=setup();
  await assert.rejects(copies.pricing(author,'P',price,'unauthorized'),bad('FORBIDDEN'));
  await copies.pricing(staff,'P',price,'price');
  await assert.rejects(copies.catalog(other,'P'),bad('FORBIDDEN'));
  assert.deepEqual(await copies.catalog(author,'P'),[
    {editionId:'E',format:'paperback',included:3,allocated:0,remaining:3,unitPricePaise:500},
  ]);
  const one=await copies.request(author,'P',request(2),'one');
  assert.equal((await copies.request(author,'P',request(2),'one')).id,one.id);
  await assert.rejects(copies.request(author,'P',request(3),'one'),bad('IDEMPOTENCY_PAYLOAD_MISMATCH'));
  const two=await copies.request(author,'P',request(2),'two');
  const approved=await Promise.all([one,two].map(order=>copies.workflow(staff,'P',order.id,{action:'approve',expectedRevision:1},'approval')));
  const results=await Promise.allSettled(approved.map(order=>copies.workflow(staff,'P',order.id,
    {action:'allocate',expectedRevision:order.revision,quantity:2},'allocate')));
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.equal((await copies.catalog(author,'P'))[0].remaining,1);
  assert.equal((await db.listCollection('author_copy_orders')).length,2);
  await assert.rejects(copies.list(other,'P',{limit:10,after:null}),bad('FORBIDDEN'));
  const visible=await copies.list(author,'P',{limit:10,after:null});
  assert.equal('deliveryAddress' in visible.items[0],false);
  assert.equal('inventoryReferences' in visible.items[0],false);
});

test('stock recovery, partial dispatch and reversal use provider idempotency',async()=>{
  const {db,copies,applied,simulateLostResponse}=setup();
  const requestOrder=await copies.request(author,'P',request(3),'request');
  let order=await copies.workflow(staff,'P',requestOrder.id,{action:'approve',expectedRevision:1},'approval');
  const move=(action:string,data:Record<string,unknown>={})=>copies.workflow(staff,'P',order.id,
    {action,expectedRevision:order.revision,...data},action);
  await assert.rejects(createCopiesService({db}).workflow(staff,'P',order.id,{action:'allocate',quantity:3,expectedRevision:order.revision},'missing'),bad('PROVIDER_UNAVAILABLE'));
  simulateLostResponse();
  await assert.rejects(move('allocate',{quantity:3}),bad('PROVIDER_UNAVAILABLE'));
  order=await move('resume_inventory');
  assert.equal(applied.size,1);
  assert.equal(order.allocated,3);
  order=await move('pack',{quantity:1});
  order=await move('dispatch',{quantity:1,courier:'Fixture courier',trackingNumber:'TRACK-1'});
  assert.equal(order.dispatched,1);
  order=await move('release',{quantity:2});
  assert.equal(order.cancelled,2);
  order=await move('deliver',{shipmentId:order.shipments[0].id});
  assert.equal(order.status,'delivered');
  assert.equal(order.delivered,1);
  assert.equal((await copies.catalog(author,'P'))[0].remaining,2);
});

test('paid copies need authoritative capture before reservation',async()=>{
  const {copies,db}=setup();
  await copies.pricing(staff,'P',price,'price');
  let order=await copies.request(author,'P',request(0,1),'request');
  order=await copies.workflow(staff,'P',order.id,{action:'approve',expectedRevision:1},'approve');
  assert.equal(order.status,'awaiting_payment');
  await assert.rejects(copies.workflow(staff,'P',order.id,{action:'allocate',expectedRevision:order.revision,quantity:1},'held'),bad('COMMERCIAL_CONFLICT'));
  await assert.rejects(createCopiesService({db}).verifyPaid(staff,'P',order.id,{reference:'R',expectedRevision:order.revision},'verify'),bad('PROVIDER_UNAVAILABLE'));
  order=await copies.verifyPaid(staff,'P',order.id,{reference:'R',expectedRevision:order.revision},'verify');
  assert.equal(order.paymentStatus,'verified');
  assert.equal(order.status,'confirmed');
});

test('paise allocation, offline authorization, rollback, immutable receipts and PPMS gate',async()=>{
  const {db,finance,contract}=setup();
  await assert.rejects(finance.schedule(author,'P',schedule,'author-schedule'),bad('FORBIDDEN'));
  await assert.rejects(finance.schedule(staff,'P',{...schedule,installments:schedule.installments.slice(0,1)},'wrong'),bad('COMMERCIAL_INPUT'));
  let plan=await finance.schedule(staff,'P',schedule,'schedule');
  assert.equal(plan.agreedTotalPaise,10001);
  assert.equal(plan.installments[0].status,'overdue');
  const payment={method:'cash',amountPaise:5001,reference:'CASH-1',expectedRevision:1};
  await assert.rejects(finance.record(author,'P',payment,'unauthorized',false),bad('FORBIDDEN'));
  db.setFailOnWritePath('commercial_audit_logs/');
  await assert.rejects(finance.record(staff,'P',payment,'payment',false),bad('TRANSACTION_WRITE_FAILED'));
  assert.equal((await db.listCollection('payment_records')).length,0);
  db.setFailOnWritePath(null);
  plan=await finance.record(staff,'P',payment,'payment',false);
  assert.equal((await finance.record(staff,'P',payment,'payment',false)).outstandingPaise,5000);
  assert.deepEqual(plan.installments.map(row=>row.paidPaise),[5000,1]);
  assert.equal(await hasCommercialReadiness(db.getDoc,'P',{contract}),false);
  assert.equal((await finance.read(author,'P')).reconciliationStatus,undefined);
  await assert.rejects(finance.read(other,'P'),bad('FORBIDDEN'));
  plan=await finance.reconcile(staff,'P',{invoiceId:'INV-1',expectedRevision:plan.revision},'book');
  assert.equal(plan.reconciliationStatus,'balanced');
  assert.deepEqual(plan.approvedInvoiceReferences,['INV-1']);
  const original=(await db.listCollection('payment_records'))[0];
  plan=await finance.reversePayment(staff,'P',{receiptId:original.id,expectedRevision:plan.revision,reason:'Fixture correction'},'reverse');
  assert.equal(plan.outstandingPaise,10001);
  assert.equal((await db.getDoc('payment_records/'+original.id)).data().status,'recorded');
  assert.equal((await db.listCollection('payment_records')).length,2);
  plan=await finance.reconcile(staff,'P',{invoiceId:'INV-1',expectedRevision:plan.revision},'book-mismatch');
  assert.equal(plan.reconciliationStatus,'mismatch');
  assert.deepEqual(plan.approvedInvoiceReferences,[]);
  await assert.rejects(finance.schedule(staff,'P',{...schedule,expectedRevision:plan.revision},'rewrite'),bad('COMMERCIAL_CONFLICT'));
});

test('manual and online evidence cannot impersonate one another or unlock a different agreement',async()=>{
  const {db,finance,contract}=setup();
  await finance.schedule(staff,'P',schedule,'schedule');
  await assert.rejects(createFinanceService({db}).record(staff,'P',{reference:'CAP',expectedRevision:1},'gateway',true),bad('PROVIDER_UNAVAILABLE'));
  const online=await finance.record(staff,'P',{reference:'CAP',expectedRevision:1,amountPaise:1},'capture',true);
  assert.equal(online.paidPaise,2001);
  const settled=await finance.record(staff,'P',{method:'bank_transfer',reference:'BANK',amountPaise:8000,expectedRevision:2},'balance',false);
  assert.equal(settled.outstandingPaise,0);
  assert.equal(await hasCommercialReadiness(db.getDoc,'P',{contract}),true);
  assert.equal(await hasCommercialReadiness(db.getDoc,'P',{contract:{...contract,paymentSource:'online'}}),false);
  assert.equal(await hasCommercialReadiness(db.getDoc,'P',{contract:{...contract,revision:'a'.repeat(64)}}),false);
});

test('trusted refunds reverse undispatched copies and leave original receipts intact',async()=>{
  const {copies,finance,db,contract}=setup();
  await copies.pricing(staff,'P',price,'price');
  let order=await copies.request(author,'P',request(0,2),'copy-paid');
  const move=(action:string,input:Record<string,unknown>={})=>copies.workflow(staff,'P',order.id,
    {action,expectedRevision:order.revision,...input},action);
  order=await move('approve');
  order=await copies.verifyPaid(staff,'P',order.id,{reference:'R2',expectedRevision:order.revision},'verify');
  order=await move('allocate',{quantity:2});
  order=await move('pack',{quantity:1});
  order=await move('dispatch',{quantity:1,courier:'Test',trackingNumber:'T-1'});
  await assert.rejects(move('release',{quantity:1}),bad('COMMERCIAL_CONFLICT'));
  order=await copies.recordRefund(staff,'P',order.id,{reference:'REF-COPY',expectedRevision:order.revision},'refund');
  assert.equal(order.paymentStatus,'partially_refunded');
  order=await move('release',{quantity:1,reason:'remainder'});
  assert.equal(order.cancelled,1);
  order=await move('deliver',{shipmentId:order.shipments[0].id});
  assert.equal(order.status,'delivered');

  await finance.schedule(staff,'P',schedule,'schedule');
  let plan=await finance.record(staff,'P',{reference:'CAP',expectedRevision:1},'captured',true);
  const history=await finance.history(staff,'P',{limit:5,after:null});
  const originalId=history.items[0].id;
  plan=await finance.reversePayment(staff,'P',{receiptId:originalId,reference:'REF-PLAN',expectedRevision:plan.revision},'refund',true);
  assert.equal(plan.outstandingPaise,10001);
  assert.equal((await db.getDoc('payment_records/'+originalId)).data().status,'verified');
  assert.equal(await hasCommercialReadiness(db.getDoc,'P',{contract}),false);
});
