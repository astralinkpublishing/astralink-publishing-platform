import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createPrivateFileService} from '../server/submissions/private-files.mjs';
import {createSubmissionService} from '../server/submissions/repository.mjs';

test('private manuscript correction, resubmission and approval stay with the assigned author',async()=>{
  const admin = {uid:'staff',role:'admin',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
  const author = {...admin,uid:'one',role:'author',authorId:'first'};
  const other = {...author,uid:'two',authorId:'second'};
  const seed:Record<string,unknown> = {'projects/book':{authorId:'first',bookId:'title',state:'active'}};
  for (const {uid,authorId} of [author,other]) {
    seed['author_accounts/'+uid] = {firebaseUid:uid,authorId,status:'active',roles:['author'],
      authorWorkspaceEligible:true,authorizedProjectIds:uid==='one'?['book']:[]};
    seed['author_uid_links/'+uid] = {authorId,status:'active'};
  }
  const db = createTransactionalFirestoreAdapter(seed);
  const objects = new Map<string,Buffer>();
  const files = createPrivateFileService({db,privateStorage:{
    async putImmutable(key:string,bytes:Buffer){objects.set(key,bytes);return '1';},
    async get(key:string){return objects.get(key);},
  }});
  const service = createSubmissionService({db});
  const kind = 'manuscript';
  const declaration = {name:'chapter.txt',category:kind};
  const list = () => service.list(author,'book',kind,{limit:20,after:null});
  await assert.rejects(files.reserve(author,'book',{...declaration,size:20_000_001},'oversized-file'));
  const upload = async (version:number,previousFileId?:string) => {
    const bytes = Buffer.from('Sample chapter '+version);
    const file = await files.reserve(author,'book',{...declaration,size:bytes.length,previousFileId},'reserve-v'+version);
    return files.upload(author,'book',file.id,bytes);
  };
  const review = (entry:{id:string;revision:number},status:string,authorFeedback='') =>
    service.review(admin,'book',kind,entry.id,{expectedRevision:entry.revision,status,authorFeedback,
      internalNotes:'Private editorial note'},'staff-'+status+'-'+entry.id);
  const first = await upload(1);
  const submitted = await service.submit(author,'book',kind,{fileId:first.id},'submit-v1');
  assert.equal(submitted.workflowStatus,'pending_review');
  const reviewing = await review(submitted,'under_review');
  const revise = await review(reviewing,'corrections_requested','Update chapter one');
  const visible = (await list()).latest;
  assert.equal(visible.authorFeedback,'Update chapter one');
  assert.ok(!('internalNotes' in visible));
  const second = await upload(2,first.id);
  const revision = {fileId:second.id,previousVersionId:revise.id,expectedRevision:revise.revision};
  await assert.rejects(service.submit(author,'book',kind,{...revision,expectedRevision:1},'stale-revision'));
  const resubmitted = await service.submit(author,'book',kind,revision,'submit-v2');
  assert.equal(resubmitted.workflowStatus,'resubmitted');
  assert.equal(resubmitted.versionNumber,2);
  const latest = await review(resubmitted,'under_review');
  await assert.rejects(files.downloadGrant(author,'book',second.id));
  await files.review(admin,'book',second.id,{status:'approved',expectedRevision:second.revision},'clear-file-v2');
  await review(latest,'approved');
  const history = await list();
  assert.equal(history.items.length,2);
  assert.equal(history.approvedVersionId,resubmitted.id);
  assert.equal(history.latest.workflowStatus,'approved');
  const {grant} = await files.downloadGrant(author,'book',second.id);
  assert.equal((await files.download(author,'book',second.id,grant)).bytes.toString(),'Sample chapter 2');
  await assert.rejects(files.download(other,'book',second.id,grant),{status:403});
  await assert.rejects(service.list(other,'book',kind,{limit:20,after:null}),{status:403});
});
