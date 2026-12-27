import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {saveRoyalty} from '../server/author-identity/royalty-writes.mjs';
import {createDemoProjects} from '../src/features/projects/projectModel.ts';
import {applyLedgerPatch,royaltyWrite} from '../src/features/royalties/royaltyWrite.ts';
import {createDetailedRoyaltyStatement,editRoyaltyStatement,markProcessing,settleAuthorRoyaltyBatch,
  settleRoyalty,reverseRoyalty,publishStatementToAuthor,type RoyaltyState} from '../src/features/royalties/royaltyModel.ts';

const nowMs = Date.parse('2026-12-15T01:00:00Z');
const at = new Date(nowMs).toISOString();
const actor = {uid:'staff',role:'admin',tokenExpiresAtMs:nowMs+60000,emailVerified:true};
const project = createDemoProjects()[1];
const input = {editionId:project.editions[0].id, period:'2026-09', channel:'Amazon India' as const,
  reportRef:'fixture',paperbackQty:2,paperbackRate:1200,ebookQty:0,ebookRate:0,
  status:'Pending' as const,reviewed:true,publishToAuthor:false};
function setup(verified=true) {
  const db = createTransactionalFirestoreAdapter({
    ['authors/'+project.authorId]:{id:project.authorId,name:'Fixture author',
      bankDetails:{upiId:'fixture@example'},bankVerificationStatus:verified?'verified':'pending_verification'},
    ['projects/'+project.id]:project,
  });
  let state:RoyaltyState = {statements:[],events:[]};
  const save = async (next:RoyaltyState) => {
    const patch = await saveRoyalty({actor,nowMs,db,...royaltyWrite(state,next)});
    state = applyLedgerPatch(state,patch);
    return state;
  };
  return {db, save, first:createDetailedRoyaltyStatement(state,project,input,at)};
}

test('royalty amounts recomputed on server, stale edits and unverified payouts denied',async()=>{
  const {save,first,db}=setup(false);
  const request=royaltyWrite({statements:[],events:[]},first);
  await assert.rejects(saveRoyalty({db,actor:{...actor,role:'customer'},nowMs,...request}),{status:403});
  first.statements[0].amount=100000;
  const saved=await save(first);
  const id=saved.statements[0].id;
  assert.equal(saved.statements[0].amount,2400);
  const changed=editRoyaltyStatement(saved,id,{...input,paperbackQty:4,editReason:'corrected'},at);
  const stale=royaltyWrite(saved,changed);
  const edited=await save(changed);
  assert.equal(edited.statements[0].amount,4800);
  await assert.rejects(saveRoyalty({db,actor,nowMs,...stale}),{status:409});
  const shared=await save(publishStatementToAuthor(edited,id,actor.uid,at));
  const processing=await save(markProcessing(shared,id));
  await assert.rejects(save(settleRoyalty(processing,id,'TEST-UTR',true,at)),{status:409,code:'PAYOUT_REVIEW_REQUIRED'});
  assert.equal((await db.getDoc('royalty_statements/'+id)).data().status,'Processing');
});

test('manual settlement and reversal keep an append-only event history',async()=>{
  const {save,first}=setup();
  const saved=await save(first);
  const id=saved.statements[0].id;
  await assert.rejects(save(settleRoyalty(saved,id,'TEST-UTR',true,at)),{status:409,code:'STATEMENT_NOT_SHARED'});
  const shared=await save(publishStatementToAuthor(saved,id,actor.uid,at));
  const paid=await save(settleRoyalty(shared,id,'TEST-UTR',true,at));
  assert.equal(paid.statements[0].status,'Paid');
  const reversed=await save(reverseRoyalty(paid,id,'Correction',at));
  assert.equal(reversed.statements[0].status,'Pending');
  assert.equal(reversed.events[1].previousEventId,reversed.events[0].id);
  assert.equal(reversed.events[1].actor,actor.uid);
});

test('batch records one voucher and two allocations together',async()=>{
  const {save,first}=setup();
  const draft=await save(first);
  const one=await save(publishStatementToAuthor(draft,draft.statements[0].id,actor.uid,at));
  const two=await save(createDetailedRoyaltyStatement(one,project,{...input,publishToAuthor:true,period:'2026-10'},at));
  const proposed=settleAuthorRoyaltyBatch(two,{authorId:project.authorId,authorName:'Fixture author',
    statementIds:two.statements.map(item=>item.id),utrReference:'BATCH-UTR',paymentDate:'2026-12-14',
    confirmed:true,bankVerified:true},at);
  const result=await save(proposed.state);
  assert.equal(result.settlementBatches?.[0].totalAmount,4800);
  assert.equal(result.events.length,2);
  assert.ok(result.statements.every(item=>item.status==='Paid'));
});
