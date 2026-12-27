import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTransactionalFirestoreAdapter} from '../server/foundation/transactions.mjs';
import {createPrivateFileService} from '../server/submissions/private-files.mjs';

const admin = {uid:'staff',role:'admin',emailVerified:true,tokenExpiresAtMs:Date.now()+3600000};
const author = {...admin,uid:'writer',role:'author',authorId:'author1'};
const bytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const declaration = {name:'invoice.pdf',category:'publishing_invoice',size:bytes.length};
const plan = {projectId:'book1',authorId:'author1',agreementId:'a1',agreementRevision:'a'.repeat(64),agreedTotalPaise:250000,paidPaise:0};
function fixture(overrides = {}) {
  const db = createTransactionalFirestoreAdapter({
    'projects/book1':{authorId:'author1',bookId:'title1',state:'active'},
    'author_accounts/writer':{firebaseUid:'writer',status:'active',roles:['author'],authorWorkspaceEligible:true,authorId:'author1',authorizedProjectIds:['book1']},
    'author_uid_links/writer':{authorId:'author1',status:'active'},
    'project_payment_plans/book1':{...plan,...overrides},
    'ppms_trusted_completion_evidence/book1':{contract:{id:'a1',projectId:'book1',authorId:'author1',bookId:'title1',executed:true,
      executedAt:'2026-01-01T00:00:00Z',revision:plan.agreementRevision,currency:'INR',amountMinor:250000}},
  });
  const files = createPrivateFileService({db, privateStorage:{async putImmutable(){return '1';}, async get(){return bytes;}}});
  return {db,files};
}
test('only approved project invoice PDFs are shared, without changing the payment plan', async () => {
  const {db,files} = fixture();
  const list = () => files.list(author,'book1',{limit:25,after:null},null,'publishing_invoice');
  const file = await files.reserve(admin,'book1',declaration,'invoice-reserve');
  const uploaded = await files.upload(admin,'book1',file.id,bytes);
  assert.equal((await list()).items.length,0);
  await assert.rejects(files.downloadGrant(author,'book1',file.id));
  await assert.rejects(files.review(admin,'book1',file.id,{status:'approved',expectedRevision:uploaded.revision},'ordinary-review'));
  await files.review(admin,'book1',file.id,{status:'approved',shareInvoiceWithAuthor:true,expectedRevision:uploaded.revision},'invoice-review');
  assert.equal((await list()).items[0].id,file.id);
  const {grant} = await files.downloadGrant(author,'book1',file.id);
  assert.deepEqual((await files.download(author,'book1',file.id,grant)).bytes,bytes);
  await assert.rejects(files.download({...author,uid:'another'},'book1',file.id,grant));
  await assert.rejects(files.download(author,'other',file.id,grant));
  assert.deepEqual((await db.getDoc('project_payment_plans/book1')).data(),plan);
});
test('blocks author uploads, non-PDFs and test or mismatched invoice plans', async () => {
  const {files} = fixture();
  await assert.rejects(files.reserve(author,'book1',declaration,'author-reserve'));
  await assert.rejects(files.reserve(admin,'book1',{...declaration,name:'invoice.txt'},'wrong-file'));
  for (const change of [{paymentEnvironment:'sandbox'},{isInternalTestRecord:true},{authorId:'author2'},{agreementId:'other'},{agreedTotalPaise:1}]) {
    await assert.rejects(fixture(change).files.reserve(admin,'book1',declaration,'blocked-invoice'));
  }
});
