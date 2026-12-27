import {createBookProductionService} from '../server/ppms/bookProduction.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createFinanceService} from '../server/commercial/finance.mjs';
import {projectPaymentRecord} from '../server/commercial/financial-review.mjs';
import {digest} from '../server/commercial/core.mjs';
import {royaltyForAuthor} from '../server/author-identity/portal-projections.mjs';

const at='2026-12-14T07:00:00Z';
const actor={uid:'staff',role:'admin',emailVerified:true,tokenExpiresAtMs:Date.now()+60000};
const project={id:'P1',authorId:'A1',bookId:'B1',title:'First novel'};
const contract={...project,id:'AGR',projectId:project.id,revision:'a'.repeat(64),executed:true,executedAt:at,currency:'INR',amountMinor:10000};
const plan={id:'P1',projectId:'P1',authorId:'A1',agreementId:'AGR',agreementRevision:contract.revision,
  currency:'INR',revision:1,agreedTotalPaise:10000,paidPaise:0,outstandingPaise:10000,reconciliationStatus:'balanced',
  installments:[{id:'I-1',amountPaise:10000,paidPaise:0,dueDate:'2026-12-18'}]};
const input={method:'upi',amountPaise:4000,expectedRevision:1,reference:'private-transfer-ref'};
const receiptId=digest(['offline',input.reference]);
function setup(overrides={}){
  const db=createTransactionalFirestoreAdapter({
    'author_accounts/user1':{firebaseUid:'user1',authorId:'A1',status:'active',roles:['author'],authorWorkspaceEligible:true,authorizedProjectIds:['P1']},
    'author_uid_links/user1':{authorId:'A1',status:'active'},
    'author_accounts/user2':{firebaseUid:'user2',authorId:'A2',status:'active',roles:['author'],authorWorkspaceEligible:true,authorizedProjectIds:[]},
    'author_uid_links/user2':{authorId:'A2',status:'active'},
    'projects/P1':project,'ppms_trusted_completion_evidence/P1':{contract},
    'project_payment_plans/P1':{...plan,...overrides}});
  const service=createFinanceService({db,clock:()=>new Date(at)});
  const record=()=>service.record(actor,'P1',input,'phase05-payment-key',false);
  const alerts=()=>db.query('publishing_notifications',{filters:{authorId:'A1'},sort:'__name__',direction:'asc',limit:10});
  return {db,service,record,alerts};
}

test('partial payment, retry, acknowledgment and reversal share one author ledger',async()=>{
  const {db,service,record,alerts}=setup();
  const partial=await record();
  assert.equal(partial.outstandingPaise,6000);
  assert.deepEqual(await record(),partial);
  const messages=await alerts();
  assert.equal(messages.length,1);
  assert.equal(messages[0].targetStage,'payments');
  assert.equal(messages[0].projectId,'P1');
  assert.equal(JSON.stringify(messages).includes(input.reference),false);
  const current=async()=> (await db.getDoc('project_payment_plans/P1')).data();
  const receipt=await projectPaymentRecord(db.getDoc,contract,await current(),receiptId);
  assert.equal(receipt.isTaxDocument,false);
  assert.equal(receipt.status,'recorded');
  assert.equal(receipt.reference,undefined);
  const result=await service.reversePayment(actor,'P1',{receiptId,expectedRevision:2,reason:'Duplicate receipt'},'phase05-reverse-key');
  assert.equal(result.outstandingPaise,10000);
  const updated=await projectPaymentRecord(db.getDoc,contract,await current(),receiptId);
  assert.equal(updated.status,'reversed');
  assert.equal(updated.correction.amountPaise,4000);
  assert.equal((await alerts()).filter(row=>row.eventType==='payment_corrected').length,1);
});

test('test plans and mismatched owners cannot create commercial notices',async()=>{
  for(const flags of [{isInternalTestRecord:true},{paymentEnvironment:'sandbox'},{excludeFromCommercialReporting:true},{authorId:'other'}]){
    const {record,alerts}=setup(flags);
    await assert.rejects(record);
    assert.deepEqual(await alerts(),[]);
  }
});

test('acknowledgment projection rejects test and foreign records independently of the list',async()=>{
  const {db,record}=setup();
  await record();
  for(const flags of [{paymentEnvironment:'internal_test'},{authorId:'foreign'},{agreementId:'stale'}]){
    const read=async path=>{ const data=(await db.getDoc(path)).data(); return {data:()=>({...data,...flags})}; };
    await assert.rejects(projectPaymentRecord(read,contract,plan,receiptId));
  }
});

test('publication date is visible but payout details are withheld until paid',()=>{
  const row={status:'Processing',publishedAt:at,paymentDate:at,utrReference:'transfer',notes:'private'};
  assert.deepEqual(royaltyForAuthor(row),{status:'Processing',publishedAt:at});
  assert.equal(royaltyForAuthor({...row,status:'Paid'}).utrReference,'transfer');
});

test('the author feed can open and mark its own payment alert only',async()=>{
  const {db,record}=setup();
  const feed=createBookProductionService({db});
  const owner={...actor,role:'author',uid:'user1',authorId:'A1'};
  const other={...actor,role:'author',uid:'user2',authorId:'A2'};
  await record();
  const {items}=await feed.listNotifications(owner);
  assert.equal(items.length,1);
  assert.equal(items[0].targetStage,'payments');
  assert.deepEqual((await feed.listNotifications(other)).items,[]);
  await assert.rejects(feed.markNotificationRead(other,items[0].id));
  assert.equal((await feed.markNotificationRead(owner,items[0].id)).read,true);
  assert.equal((await feed.listNotifications(owner)).items[0].read,true);
});
