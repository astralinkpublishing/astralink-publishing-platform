import {saveRoyalty} from '../server/author-identity/royalty-writes.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {manageRoyaltyAccess,readExistingRoyalties} from '../server/author-identity/royalty-access.mjs';
import {createProjectWorkflow} from '../server/ppms/workflow.mjs';

const admin={uid:'staff',role:'admin',tokenExpiresAtMs:Date.now()+3600000,emailVerified:true};
const email='writer@example.org';
const reader={...admin,role:'customer',email,uid:'writer'};
const grant={email,action:'grant',authorId:'A'};

test('only verified owner sees explicitly shared statements and never internal notes',async()=>{
  const row={authorId:'A',projectId:'P',bookId:'B',amount:2000,publishedToAuthor:true,notes:'private'};
  const db=createTransactionalFirestoreAdapter({
    'authors/A':{name:'One',portalEmail:email},'authors/B':{name:'Two'},
    'projects/P':{authorId:'A',bookId:'B'},'projects/Q':{authorId:'B'},
    'royalty_statements/one':{...row,id:'one'},'royalty_statements/two':{...row,id:'two',publishedToAuthor:false},
    'royalty_statements/three':{...row,id:'three',projectId:'Q'},'royalty_statements/four':{...row,id:'four',authorId:'B'},
  });
  await assert.rejects(manageRoyaltyAccess(db,reader,grant));
  await assert.rejects(manageRoyaltyAccess(db,admin,{...grant,email:'other@example.org'}));
  await manageRoyaltyAccess(db,admin,{...grant,email:email.toUpperCase()});
  await assert.rejects(manageRoyaltyAccess(db,admin,{...grant,authorId:'B'}));
  await assert.rejects(readExistingRoyalties(db,{...reader,emailVerified:false}));
  await assert.rejects(readExistingRoyalties(db,{...reader,suspended:true}));
  assert.equal((await readExistingRoyalties(db,{...reader,email:'other@example.org'})).active,false);
  const result=await readExistingRoyalties(db,reader);
  assert.deepEqual(result.statements?.map(r=>r.id),['one']);
  assert.equal(result.statements?.[0].notes,undefined);
  assert.equal((await readExistingRoyalties(db,{...reader,uid:'different'})).active,false);
  assert.equal((await manageRoyaltyAccess(db,admin,{email,action:'lookup'})).linked,true);
  await manageRoyaltyAccess(db,admin,{...grant,action:'revoke'});
  assert.equal((await readExistingRoyalties(db,reader)).active,false);
});

test('new private profile and published book need no author workspace and grant no production rights',async()=>{
  const db=createTransactionalFirestoreAdapter();
  const {authorId}=await manageRoyaltyAccess(db,admin,{action:'grant',email,name:'Writer'});
  assert.deepEqual(await readExistingRoyalties(db,reader),{active:true,statements:[]});
  const workflow=createProjectWorkflow({db});
  const input={authorId,title:'Old book',plan:'Orbit',target:'',royaltyOnly:true};
  await assert.rejects(workflow.createProject(admin,input,'not-a-legacy-book'));
  const published={...input,manualPublication:{format:'both',language:'Hindi'}};
  await assert.rejects(workflow.createProject(reader,published,'unauthorized-creation'));
  const book=await workflow.createProject(admin,published,'legacy-publication');
  assert.equal(book.manualPublication,true);
  assert.equal(book.authorId,authorId);
  assert.equal((await workflow.createProject(admin,published,'legacy-publication')).id,book.id);
  assert.equal((await db.getDoc('author_accounts/writer')).exists,false);
  assert.equal((await db.getDoc('author_uid_links/writer')).exists,false);
  await saveRoyalty({db,actor:admin,authorId,nowMs:Date.now(),body:{action:'create',expected:[],input:{
    projectId:book.id,editionId:book.editions[0].id,period:'2026-11',channel:'Other',reportRef:'report',
    paperbackQty:10,paperbackRate:2500,ebookQty:4,ebookRate:1250,reviewed:true,publishToAuthor:true,
    proposedId:'DEMO-ROY-001',notes:'Staff only'}}});
  const view=await readExistingRoyalties(db,reader);
  assert.equal(view.statements?.[0].amount,30000);
  assert.equal(view.statements?.[0].title,'Old book');
  assert.equal(view.statements?.[0].notes,undefined);
  await manageRoyaltyAccess(db,admin,{action:'revoke',email,authorId});
  await assert.rejects(workflow.createProject(admin,published,'revoked-publication'));
});
