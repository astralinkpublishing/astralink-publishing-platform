import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createPrivateFileService} from '../server/submissions/private-files.mjs';
import {createSubmissionService} from '../server/submissions/repository.mjs';
import {externalHttpsLink, fileDeclaration, validateFileBytes} from '../server/submissions/file-validation.mjs';

const actor = (uid: string, role: string, authorId: string | null = null) =>
  ({uid, role, authorId, emailVerified:true, tokenExpiresAtMs:Date.now()+600_000});
const admin = actor('staff','admin');
const author = actor('author','author','A');
const other = actor('other','author','B');
const declaration = {name:'original.txt',size:5,category:'manuscript'};
const errorCode = (code: string) => ({code});

function fixtures() {
  const db = createTransactionalFirestoreAdapter({
    'author_accounts/author':{firebaseUid:'author', authorId:'A', status:'active', authorWorkspaceEligible:true, roles:['author'], authorizedProjectIds:['P']},
    'author_uid_links/author':{authorId:'A'},
    'projects/P':{id:'P',authorId:'A',state:'active',staffUids:['designer']},
    'projects/dormant':{id:'dormant',authorId:'A',state:'active'},
    'admins/staff':{active:true,role:'admin'},
  });
  let time = Date.now();
  const objects = new Map<string, {digest:string,bytes:Buffer}>();
  const storage = {
    async putImmutable(key: string, bytes: Buffer, _mime: string, digest: string) {
      if (objects.has(key) && objects.get(key)?.digest !== digest) throw Object.assign(Error('conflict'),{code:'FILE_CONFLICT'});
      objects.set(key,{bytes:Buffer.from(bytes),digest});
      return '1';
    },
    async get(key: string) { return objects.get(key)!.bytes; },
  };
  return {db, objects, files:createPrivateFileService({db,privateStorage:storage,clock:()=>new Date(time)}),
    submissions:createSubmissionService({db}), advance:()=>{time+=120_001;}};
}

test('direct upload cap uses decimal bytes, content beats declared metadata, and links are HTTPS only',()=>{
  assert.equal(fileDeclaration({...declaration,size:20_000_000}).size,20_000_000);
  assert.throws(()=>fileDeclaration({...declaration,size:20_000_001}),errorCode('INVALID_FILE_SIZE'));
  assert.throws(()=>fileDeclaration({...declaration,name:'../file.txt'}),errorCode('INVALID_FILE'));
  assert.throws(()=>validateFileBytes(fileDeclaration({...declaration,name:'fake.pdf'}),Buffer.from('hello')),errorCode('INVALID_FILE'));
  const pdf = Buffer.from('%PDF-1.7\n%%EOF\n');
  assert.equal(validateFileBytes(fileDeclaration({...declaration,name:'file.pdf',size:pdf.length}),pdf),'application/pdf');
  for (const link of ['http://example.com/file','https://bob:pass@drive.google.com/a','https://127.0.0.1/a','https://private.local/a']) {
    assert.throws(()=>externalHttpsLink(link),errorCode('INVALID_EXTERNAL_LINK'));
  }
  assert.equal(externalHttpsLink('https://drive.google.com/file/d/abc'),'https://drive.google.com/file/d/abc');
});

test('private file retry, quarantine, review, version lineage and revocable download grants',async()=>{
  const {db, files, objects, advance} = fixtures();
  const file = await files.reserve(author,'P',declaration,'reserve');
  assert.deepEqual(await files.reserve(author,'P',declaration,'reserve'),file);
  const designer=actor('designer','design');
  const designFile=await files.reserve(designer,'P',{name:'cover.pdf',size:20,category:'design'},'design-file');
  assert.equal((await files.list(designer,'P',{limit:10,after:null},null,'design')).items[0].id,designFile.id);
  await assert.rejects(files.list(designer,'P',{limit:10,after:null},null,'manuscript'),errorCode('FORBIDDEN'));
  assert.equal(Object.hasOwn(file,'objectKey'),false);
  await assert.rejects(files.reserve(author,'dormant',declaration,'unentitled-project'),errorCode('FORBIDDEN'));
  await assert.rejects(files.prepareUpload(other,'P',file.id),errorCode('FORBIDDEN'));
  await assert.rejects(files.upload(author,'P',file.id,Buffer.from([0,0,0,0,0])),errorCode('INVALID_FILE'));
  db.setFailOnWritePath('publishing_operations_audit/');
  await assert.rejects(files.upload(author,'P',file.id,Buffer.from('hello')),errorCode('TRANSACTION_WRITE_FAILED'));
  assert.equal(objects.size,1);
  db.setFailOnWritePath(null);
  const uploaded = await files.upload(author,'P',file.id,Buffer.from('hello'));
  assert.equal(uploaded.status,'quarantined');
  await assert.rejects(files.downloadGrant(author,'P',file.id),errorCode('FORBIDDEN'));
  await assert.rejects(files.review(author,'P',file.id,{status:'approved',expectedRevision:2},'approval'),errorCode('FORBIDDEN'));
  const approved = await files.review(admin,'P',file.id,{status:'approved',expectedRevision:2},'approval');
  assert.equal(approved.status,'approved');
  const next = await files.reserve(author,'P',{...declaration,previousFileId:file.id},'version-2');
  assert.equal(next.version,2);
  assert.equal(next.seriesId,file.id);
  assert.equal((await files.reserve(author,'P',{...declaration,previousFileId:file.id},'version-2-recovered')).id,next.id);
  const {grant} = await files.downloadGrant(author,'P',file.id);
  assert.equal((await files.download(author,'P',file.id,grant)).bytes.toString(),'hello');
  await assert.rejects(files.download(admin,'P',file.id,grant),errorCode('FORBIDDEN'));
  advance();
  await assert.rejects(files.download(author,'P',file.id,grant),errorCode('FORBIDDEN'));
  const fresh = await files.downloadGrant(author,'P',file.id);
  await db.runTransaction(async tx=>{
    const path='author_accounts/author';
    tx.set(path,{...(await tx.get(path)).data(),status:'suspended'});
  });
  await assert.rejects(files.download(author,'P',file.id,fresh.grant),errorCode('FORBIDDEN'));
  await assert.rejects(createPrivateFileService({db}).reserve(author,'P',declaration,'other'),errorCode('STORAGE_UNAVAILABLE'));
});

test('review task, versions, reviewer feedback, rejected transitions and atomic retries',async()=>{
  const {db, submissions} = fixtures();
  const payload = {fileName:'draft.pdf',externalUrl:'https://drive.google.com/file/d/first'};
  const received = await submissions.submit(author,'P','manuscript',payload,'submit');
  assert.equal(received.workflowStatus,'pending_review');
  assert.equal((await submissions.submit(author,'P','manuscript',payload,'submit')).id,received.id);
  assert.equal((await db.listCollection('publishing_tasks')).length,1);
  await assert.rejects(submissions.review(admin,'P','manuscript',received.id,{expectedRevision:1,status:'approved'},'skip'),errorCode('INVALID_SUBMISSION_TRANSITION'));
  const review = await submissions.review(admin,'P','manuscript',received.id,{expectedRevision:1,status:'under_review',internalNotes:'Private'},'review');
  const corrections = await submissions.review(admin,'P','manuscript',review.id,{expectedRevision:2,status:'corrections_requested',authorFeedback:'Please revise.'},'corrections');
  const revision = {...payload, externalUrl:'https://drive.google.com/file/d/second',previousVersionId:received.id,expectedRevision:corrections.revision};
  db.setFailOnWritePath('automationEvents/');
  await assert.rejects(submissions.submit(author,'P','manuscript',revision,'resubmit'),errorCode('TRANSACTION_WRITE_FAILED'));
  assert.equal((await db.listCollection('author_submissions')).length,1);
  db.setFailOnWritePath(null);
  const next = await submissions.submit(author,'P','manuscript',revision,'resubmit');
  assert.equal(next.workflowStatus,'resubmitted');
  assert.equal(next.versionNumber,2);
  assert.equal((await db.listCollection('publishing_tasks')).length,1);
  await submissions.review(admin,'P','manuscript',next.id,{expectedRevision:1,status:'under_review'},'review-next');
  await assert.rejects(submissions.review(admin,'P','manuscript',next.id,{expectedRevision:2,status:'approved'},'unverified'),errorCode('INVALID_SUBMISSION'));
  await submissions.review(admin,'P','manuscript',next.id,{expectedRevision:2,status:'approved',externalLinkVerified:true},'approve');
  const history = await submissions.list(author,'P','manuscript',{limit:50,after:null});
  const original = history.items.find(item=>item.id===received.id);
  assert.equal(original.externalUrl,payload.externalUrl);
  assert.equal(original.authorFeedback,'Please revise.');
  assert.equal(Object.hasOwn(original,'internalNotes'),false);
  await assert.rejects(submissions.list(other,'P','manuscript',{limit:50,after:null}),errorCode('FORBIDDEN'));
});

test('authorized PPMS activation, dependent milestones and actor-specific proof decisions', async()=>{
  const {db} = fixtures();
  const {createProjectWorkflow}=await import('../server/ppms/workflow.mjs');
  const {readOperationsDashboard}=await import('../server/ppms/operations.mjs');
  const workflow=createProjectWorkflow({db});
  const submissions=createSubmissionService({db,onApproved:workflow.onApproved});
  const input={authorId:'A',title:'New project',plan:'Infinity'};
  await assert.rejects(workflow.createProject(author,input,'author-project'),errorCode('FORBIDDEN'));
  await assert.rejects(workflow.createProject(admin,input,'inactive'),errorCode('FORBIDDEN'));
  const seed=async(path:string,data:object)=>db.runTransaction(async tx=>tx.set(path,data));
  await seed('crm_authors/A',{id:'A',name:'Author',revision:1,linkedProjectIds:['P']});
  await seed('author_identity_mappings/A',{firebaseUid:'author',firebaseUidVerified:true});
  db.setFailOnWritePath('publishing_notifications/');
  await assert.rejects(workflow.createProject(admin,input,'create'),errorCode('TRANSACTION_WRITE_FAILED'));
  assert.equal((await db.listCollection('projects')).length,2);
  db.setFailOnWritePath(null);
  let project=await workflow.createProject(admin,input,'create');
  assert.equal((await workflow.createProject(admin,input,'create')).id,project.id);
  const id=project.id;
  const progress=async(milestone:string,key:string,extras:Record<string,unknown>={}) =>
    workflow.update(admin,id,'advance',{expectedRevision:project.workflowRevision,milestone,decision:'approved',...extras},key);
  await assert.rejects(progress('editing','premature'),errorCode('EVIDENCE_REQUIRED'));
  const initial=await submissions.submit(author,id,'manuscript',{fileName:'draft.txt',externalUrl:'https://drive.google.com/file/d/test'},'draft');
  await submissions.review(admin,id,'manuscript',initial.id,{expectedRevision:1,status:'under_review'},'review');
  await submissions.review(admin,id,'manuscript',initial.id,{expectedRevision:2,status:'approved',externalLinkVerified:true},'accept');
  project=(await db.getDoc('projects/'+id)).data();
  assert.equal(project.finalManuscriptId,initial.id);
  assert.equal(project.progress,11);
  const dashboard=await readOperationsDashboard(db,admin);
  assert.equal(dashboard.open.filter(row=>row.projectId===id).length,2);
  project=await progress('editing','editing');
  project=await progress('proofreading','proofreading');
  for (const [fileId,category] of [['interior','design'],['cover','design'],['proof','proof'],['final','production']]) {
    await seed('private_publishing_files/'+fileId,{id:fileId,projectId:id,authorId:'A',category,status:'approved',sha256:'fixture',revision:2});
  }
  project=await progress('interior_layout','interior',{fileId:'interior'});
  project=await progress('cover_design','cover',{fileId:'cover'});
  await assert.rejects(progress('author_proof','staff-proof'),errorCode('EVIDENCE_REQUIRED'));
  project=await progress('author_proof','request',{decision:'awaiting_author',fileId:'proof'});
  await assert.rejects(workflow.update(other,id,'advance',{
    expectedRevision:project.workflowRevision,milestone:'author_proof',decision:'approved',fileId:'proof',
  },'other-proof'),errorCode('FORBIDDEN'));
  const proof=await workflow.update(author,id,'advance',{
    expectedRevision:project.workflowRevision,milestone:'author_proof',decision:'approved',fileId:'proof',
  },'author-proof');
  assert.equal(Object.hasOwn(proof,'coordinatorUid'),false);
  project=(await db.getDoc('projects/'+id)).data();
  project=await progress('final_files','final',{fileId:'final'});
  await assert.rejects(progress('print_readiness','print'),errorCode('EVIDENCE_REQUIRED'));
  const contract={projectId:id,authorId:'A',bookId:project.bookId,executed:true,editions:[{print:true}],
    payment:'required',amountMinor:500,currency:'INR',paymentId:'paid',zohoAccountId:'zoho'};
  await seed('ppms_trusted_completion_evidence/'+id,{contract,zohoPayment:{provider:'manual'}});
  await assert.rejects(progress('print_readiness','print'),errorCode('EVIDENCE_REQUIRED'));
  await seed('ppms_trusted_completion_evidence/'+id,{contract,zohoPayment:{provider:'zoho_payments',id:'paid',projectId:id,accountId:'zoho',
    currency:'INR',capturedMinor:500,refundedMinor:0,status:'captured',disputed:false}});
  project=await progress('print_readiness','print');
  await assert.rejects(progress('publication_readiness','publication'),errorCode('EVIDENCE_REQUIRED'));
  assert.equal(project.milestones.print_readiness.state,'approved');
  assert.equal(project.milestones.publication_readiness.state,'not_required');
  assert.equal(project.progress,100);
  assert.equal(project.publishedDemo,false);
  const history=await workflow.history(admin,id,{limit:3,after:null});
  assert.equal(history.items.length,3);
  assert.ok(history.nextCursor);
});
