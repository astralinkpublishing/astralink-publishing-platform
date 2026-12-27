import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoProjects, addVersion, currentVersion } from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements, agreementTemplates } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { derivePpmsWorkQueue } from '../src/features/dashboard/workQueue.ts';
import { publishingJourney, workflowProgress } from '../src/features/projects/publishingJourney.ts';
import { createFinalReviewer, reviewStatus, collections } from '../server/ppms/final-review.mjs';
import { reconcileInvoice, reconcilePayment } from '../server/ppms/integrations.mjs';

const at = '2026-12-05T09:30:00.000Z';
const version = 'a'.repeat(64);
const replacement = 'b'.repeat(64);
const receipt = (revision = version) => ({ revision, recordId: 'approved-record', approved: true, approvedAt: at });

test('journey isolates author and book, and an updated current manuscript resets previously recorded editing', () => {
  const state = createDemoProjects();
  const p = state[0];
  const agreement = createStarterDemoAgreements()[0];
  const a = { ...agreement, authorId: p.authorId, projectId: p.id, bookId: p.bookId };
  const ops = createDemoOps();
  const steps = (project = p, agreements = [a]) => publishingJourney(project, agreements, ops, true).flatMap(m => m.steps);
  assert.equal(steps().find(step => step.id === 'manuscript-editing')?.done, true);
  const updated = addVersion(state, p.id, { kind: 'manuscript', editionId: null, name: 'updated.pdf' }, at)[0];
  assert.notEqual(currentVersion(updated, 'manuscript', null)?.id, p.finalManuscriptId);
  assert.equal(steps(updated).find(step => step.id === 'manuscript-editing')?.done, false);
  assert.equal(steps(updated).find(step => step.id === 'manuscript-final')?.done, false);
  assert.equal(steps(p, [{ ...a, bookId: 'another-book' }]).find(step => step.id === 'contract-executed')?.done, false);
  assert.equal(workflowProgress([]).percent, 0);
});

test('digital-only agreements omit print and delivery and live mode cannot count simulated decisions', () => {
  const p = createDemoProjects()[0];
  const a = createStarterDemoAgreements()[0];
  const ebook = { ...p.editions[0], format: 'ebook' as const, isbnStatus: 'reviewed_demo' as const };
  const edition = { ...p, editions: [ebook, { ...p.editions[0], id: 'extra-print' }] };
  const agreements = [{ ...a, authorId: p.authorId, projectId: p.id, bookId: p.bookId,
    snapshot: { ...a.snapshot, terms: { ...agreementTemplates[2].terms } } }];
  const steps = (demo: boolean) => publishingJourney(edition, agreements, createDemoOps(), demo).flatMap(m => m.steps);
  assert.ok(!steps(true).some(step => step.id.startsWith('extra-print') || step.id.endsWith('-print') || step.id.endsWith('-delivery')));
  assert.equal(steps(true).find(step => step.id === ebook.id + '-isbn')?.done, true);
  assert.equal(steps(false).find(step => step.id === ebook.id + '-isbn')?.done, false);
});

test('queue shows contract-linked evidence gaps without duplicate entries', () => {
  const projects = createDemoProjects();
  const p = projects[0];
  const a = createStarterDemoAgreements()[0];
  const input = { demo: true, crm: createDemoCrm(), projects, ops: createDemoOps(), royalties: { statements: [], events: [] }, support: [],
    agreements: [{ ...a, authorId: p.authorId, projectId: p.id, bookId: p.bookId }] };
  const queue = derivePpmsWorkQueue(input, new Date(at));
  assert.equal(new Set(queue.map(item => item.id)).size, queue.length);
  assert.ok(queue.some(item => item.id === 'payment:' + p.id && item.tab === 'overview'));
  assert.ok(queue.some(item => item.id.startsWith('isbn:' + p.id) && item.tab === 'editions'));
  assert.ok(queue.some(item => item.id === 'manuscript:' + p.id && item.tab === 'tasks'));
});

function evidence() {
  return {
    state: 'active',
    contract: { projectId: 'project1', authorId: 'author1', bookId: 'book1', id: 'contract1', revision: version, executed: true,
      executedAt: at, payment: 'required', paymentId: 'payment1', zohoAccountId: 'zoho1', medusaOrderId: 'order1',
      currency: 'INR', amountMinor: 2500, manuscriptChecks: ['proofreading'],
      editions: [{ id: 'ebook1', format: 'ebook', isbn: true, print: false, publish: true, distribute: true, authorCopies: 0 }] },
    zohoPayment: { provider: 'zoho_payments', id: 'payment1', accountId: 'zoho1', projectId: 'project1', currency: 'INR',
      capturedMinor: 2500, refundedMinor: 0, status: 'captured', disputed: false },
    medusaOrder: { provider: 'medusa', id: 'order1', projectId: 'project1', currency: 'INR', amountMinor: 2500, paymentId: 'payment1', paymentStatus: 'captured' },
    manuscript: { revision: version, finalApproval: receipt(), checks: { proofreading: receipt() } },
    editions: [{ id: 'ebook1', format: 'ebook', revision: version, manuscriptRevision: version,
      files: { front_cover: { revision: version, approval: receipt() }, ebook_asset: { revision: version, approval: receipt() } },
      isbn: { ...receipt(), number: '9781234567890' }, finalApproval: receipt(), publication: receipt(), distribution: receipt() }],
  };
}

test('trusted payment is project- and account-scoped, and a Books invoice cannot verify funds', () => {
  const { contract, zohoPayment, medusaOrder } = evidence();
  assert.equal(reconcilePayment(contract, zohoPayment, medusaOrder).status, 'verified');
  assert.equal(reconcilePayment(contract, { ...zohoPayment, accountId: 'other' }, medusaOrder).status, 'reconciliation_required');
  assert.equal(reconcilePayment(contract, zohoPayment, { ...medusaOrder, projectId: 'other' }).status, 'reconciliation_required');
  assert.equal(reconcilePayment(contract, { ...zohoPayment, refundedMinor: 1 }, medusaOrder).status, 'waiting');
  assert.equal(reconcilePayment(contract, { ...zohoPayment, disputed: true }, medusaOrder).status, 'waiting');
  const synced = reconcileInvoice({ projectId: 'project1', invoiceId: 'invoice1', organizationId: 'org1' },
    { provider: 'zoho_books', id: 'invoice1', organizationId: 'org1', projectId: 'project1' });
  assert.equal(synced.status, 'synced');
  assert.equal(reconcilePayment(contract, synced, medusaOrder).status, 'reconciliation_required');
});

test('final approval is transactional, claim-protected, idempotent and invalidated by changed evidence', async () => {
  const current = evidence();
  const key = collections.evidence + '/project1';
  const records = new Map<string, unknown>([[key, current], ['admins/publisher', { role: 'admin', active: true }]]);
  const db = {
    collection: name => ({ doc: id => name + '/' + id }),
    runTransaction: async work => {
      const writes = new Map();
      const result = await work({
        get: async record => ({ exists: records.has(record), data: () => records.get(record) }),
        create: (record, value) => { assert.ok(!records.has(record)); writes.set(record, value); },
        set: (record, value) => writes.set(record, value),
      });
      for (const [record, value] of writes) records.set(record, value);
      return result;
    },
  };
  const auth = {
    verifyIdToken: async (token, checkRevoked) => {
      assert.equal(checkRevoked, true);
      if (token === 'revoked') throw new Error('revoked');
      return { uid: 'publisher', email_verified: token !== 'unverified', ppmsFinalReviewer: token === 'admin' || token === 'unverified' };
    },
  };
  const approve = createFinalReviewer({ auth, db, clock: () => new Date(at) });
  const initial = reviewStatus('project1', current);
  assert.deepEqual(initial.blockers, []);
  const params = { projectId: 'project1', requestId: 'request1', expectedFingerprint: initial.fingerprint };
  await assert.rejects(approve({ ...params, idToken: 'revoked' }), { code: 'unauthenticated' });
  for (const idToken of ['author', 'unverified']) await assert.rejects(approve({ ...params, idToken }), { code: 'forbidden' });
  await assert.rejects(approve({ ...params, idToken: 'admin', expectedFingerprint: replacement }), { code: 'evidence-changed' });
  records.set('admins/publisher', { role: 'admin', active: false });
  await assert.rejects(approve({ ...params, idToken: 'admin' }), { code: 'forbidden' });
  records.set('admins/publisher', { role: 'admin', active: true });
  const decision = await approve({ ...params, idToken: 'admin' });
  assert.deepEqual(await approve({ ...params, idToken: 'admin' }), decision);
  assert.equal([...records.keys()].filter(id => id.startsWith(collections.history)).length, 1);
  assert.equal(reviewStatus('project1', current, decision).approved, true);
  current.editions[0].files.ebook_asset.revision = replacement;
  assert.deepEqual(reviewStatus('project1', current, decision).blockers, ['ebook1:ebook_asset']);
  assert.equal(reviewStatus('project1', current, decision).approved, false);
  await assert.rejects(approve({ ...params, idToken: 'admin' }), { code: 'blocked' });
});
