import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createCentralIdentityService} from '../server/author-identity/repository.mjs';
import {createAuthorIdentityApiHandler} from '../server/author-identity/apiHandler.mjs';
import {saveRoyalty} from '../server/author-identity/royalty-writes.mjs';
import {royaltyWrite} from '../src/features/royalties/royaltyWrite.ts';
import {royaltyTotals, settleAuthorRoyaltyBatch, settleRoyalty} from '../src/features/royalties/royaltyModel.ts';

const nowMs = Date.parse('2026-12-22T20:00:00Z');
const at = new Date(nowMs).toISOString();
const staff = {uid:'finance',role:'finance',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
const writer = (uid:string) => ({...staff,uid,role:'author',authorId:'author-'+uid});
const authorId = 'author-one';
const bank = {bankDetails:{upiId:'fixture@example'},bankVerificationStatus:'verified'};
const paymentDate = '2026-12-23'; // Already 23 December in India.
const reference = 'TEST-123456';

for (const batch of [false,true]) test('manual royalty receipt via '+(batch?'batch':'single')+' entry',async()=>{
  const seed:Record<string,unknown> = {
    'admins/finance':{active:true,role:'finance'},
    'projects/book':{id:'book',authorId,bookId:'title',title:'First book',manualPublication:true,state:'active',
      plan:{name:'Orbit'},editions:[{id:'print',format:'paperback'},{id:'digital',format:'ebook'}]},
  };
  for (const uid of ['one','two']) {
    const {authorId} = writer(uid);
    seed['crm_authors/'+authorId] = {name:uid,...bank};
    seed['author_identity_mappings/'+authorId] = {firebaseUidVerified:true,firebaseUid:uid};
    seed['author_accounts/'+uid] = {authorId,firebaseUid:uid,status:'active',roles:['author'],
      authorizedProjectIds:uid==='one'?['book']:[],authorWorkspaceEligible:true};
    seed['author_uid_links/'+uid] = {authorId,status:'active'};
  }
  const db = createTransactionalFirestoreAdapter(seed);
  const portal = createCentralIdentityService({db});
  const history = async(uid:string) => (await portal.getAuthorPortalWorkspace(writer(uid))).royalties;
  const save = (body:unknown,actor=staff) => saveRoyalty({db,actor,authorId,body,nowMs});
  const draft = await save({action:'create',expected:[],input:{projectId:'book',editionId:'print',
    period:'2026-11',channel:'Other',reportRef:'report',paperbackQty:10,paperbackRate:2500,
    ebookQty:4,ebookRate:1250,reviewed:true,publishToAuthor:false,proposedId:'DEMO-ROY-001',notes:'Staff only'}});
  const {id,amount,status,revision} = draft.statements[0];
  const expected = [{id,amount,status,revision}];
  const action = batch?'batch':'settle';
  await assert.rejects(save({action,expected,input:{confirmed:true,reference,paymentDate}}),{code:'STATEMENT_NOT_SHARED'});
  assert.deepEqual(await history('one'),[]);
  const state = await save({action:'publish',expected,input:{}});
  const proposed = batch ? settleAuthorRoyaltyBatch(state,{authorId,authorName:'one',statementIds:[id],
    utrReference:reference,paymentDate,confirmed:true,bankVerified:true,notes:'Private transfer note'},at).state :
    settleRoyalty(state,id,reference,true,at,{paymentDate});
  const {body} = royaltyWrite(state,proposed);
  assert.equal(body.action,action);
  await assert.rejects(save(body,writer('one')),{status:403});
  for (const change of [{confirmed:false},{paymentDate:''},{paymentDate:'2026-12-24'}])
    await assert.rejects(save({...body,input:{...body.input,...change}}));
  const profile = 'crm_authors/'+authorId;
  await db.runTransaction(async tx=>tx.set(profile,{name:'one',bankVerificationStatus:'pending_verification',bankDetails:bank.bankDetails}));
  await assert.rejects(save(body),{code:'PAYOUT_REVIEW_REQUIRED'});
  await db.runTransaction(async tx=>tx.set(profile,seed[profile]));
  assert.deepEqual(royaltyTotals(state),{units:14,earned:30000,paid:0,pending:30000});
  const handle = createAuthorIdentityApiHandler({db,clock:()=>new Date(nowMs),
    auth:{verifyIdToken:async(uid:string)=>({uid,email_verified:true,exp:nowMs/1000+600})}});
  const post = (uid:string) => handle({method:'POST',url:'/api/v1/authors/'+authorId+'/royalties',
    headers:{authorization:'Bearer '+uid},body:JSON.parse(JSON.stringify(body))});
  assert.equal((await post('one')).status,403);
  const result = await post('finance');
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert.equal((await post('finance')).status,409);
  assert.equal((await db.listCollection('royalty_settlements')).length,1);
  const rows = await history('one');
  assert.deepEqual(royaltyTotals({statements:rows,events:[]}),{units:14,earned:30000,paid:30000,pending:0});
  assert.equal(rows[0].paymentDate,paymentDate);
  assert.equal(rows[0].utrReference,reference);
  for(const key of ['notes','auditTrail','bankDetails','reportRef','updatedByUid'])assert.ok(!(key in rows[0]));
  assert.deepEqual(await history('two'),[]);
});
