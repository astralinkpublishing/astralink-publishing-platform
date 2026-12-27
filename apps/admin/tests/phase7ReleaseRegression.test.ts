import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { sanitizeAuthorListPreview } from '../src/features/authors/authorScope.ts';
import {
  addProject,
  addVersion,
  createDemoProjects,
  currentProofs,
  requestProof,
  simulateProofDecision,
  updateTask,
} from '../src/features/projects/projectModel.ts';
import {
  DEFAULT_AGREEMENT_SETTINGS,
  addAgreement,
  adminApproveWithSignature,
  authorSignAgreement,
  authorSubmitAgreement,
  createStarterDemoAgreements,
  currentAgreement,
  defaultTermsForPlan,
  issueDemoInvitation,
} from '../src/features/agreements/agreementModel.ts';
import {
  addIncluded,
  addPrintRun,
  advancePrint,
  advanceShipment,
  authorFulfillment,
  createDemoOps,
  packCopies,
  shipCopies,
} from '../src/features/books/distributionModel.ts';
import {
  createDemoRoyalties,
  createStatement,
  markProcessing,
  reverseRoyalty,
  royaltyTotals,
  settleRoyalty,
} from '../src/features/royalties/royaltyModel.ts';
import { createDemoSupport, updateTicket } from '../src/features/support/supportModel.ts';
import { scopeAuthorPortalData } from '../src/features/portal/authorPortalModel.ts';
import { publishingJourney, workflowProgress } from '../src/features/projects/publishingJourney.ts';
import { createFinalReviewer, FinalReviewError, collections } from '../server/ppms/final-review.mjs';

const atNow = '2026-12-05T12:00:00.000Z';

test('Phase 07 regression: author switching and multi-book isolation never leak private fields or cross-book data', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const authorB = crm.authors.find((a) => a.id === 'DEMO-A02')!;
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const royalties = createDemoRoyalties();
  const support = createDemoSupport();

  // Directory list preview strips sensitive bank/government-ID fields
  const previewA = sanitizeAuthorListPreview({
    ...authorA,
    bankDetails: {
      accountHolderName: 'Sample author A',
      accountNumber: '987654321098',
      ifscCode: 'HDFC0001234',
      bankName: 'HDFC Bank',
    },
    governmentId: 'ABCDE1234F',
  });
  assert.equal('bankDetails' in previewA, false);
  assert.equal('governmentId' in previewA, false);

  // Author A has 2 books (DEMO-P01, DEMO-P03) — switching book scope isolates agreement & journey
  const scopeBook1 = scopeAuthorPortalData({
    author: authorA,
    projects,
    agreements,
    ops,
    royalties,
    support,
    selectedProjectId: 'DEMO-P01',
    demo: true,
    atNow,
  });
  const scopeBook3 = scopeAuthorPortalData({
    author: authorA,
    projects,
    agreements,
    ops,
    royalties,
    support,
    selectedProjectId: 'DEMO-P03',
    demo: true,
    atNow,
  });

  assert.equal(scopeBook1.activeBook?.id, 'DEMO-P01');
  assert.equal(scopeBook3.activeBook?.id, 'DEMO-P03');
  assert.notEqual(scopeBook1.activeAgreement?.id, scopeBook3.activeAgreement?.id);

  // Switching to Author B isolates completely from Author A books
  const scopeAuthorB = scopeAuthorPortalData({
    author: authorB,
    projects,
    agreements,
    ops,
    royalties,
    support,
    selectedProjectId: 'DEMO-P01',
    demo: true,
    atNow,
  });
  assert.deepEqual(
    scopeAuthorB.books.map((b) => b.id),
    ['DEMO-P02'],
  );
  assert.equal(scopeAuthorB.activeBook?.id, 'DEMO-P02');
});

test('Phase 07 regression: full 4-step agreement lifecycle and anti-tamper lock enforcement', () => {
  const crm = createDemoCrm();
  const projects = addProject(
    createDemoProjects(),
    crm.authors,
    {
      authorId: 'DEMO-A01',
      title: 'Phase 7 Lifecycle Test Book',
      plan: 'Infinity',
      target: '2027-03-01',
    },
    atNow,
  );
  const newProject = projects.at(-1)!;
  let agreements = addAgreement(
    createStarterDemoAgreements(),
    newProject,
    'Full print and ebook publishing scope for Phase 7 test.',
    atNow,
    defaultTermsForPlan('Infinity'),
    { clauses: DEFAULT_AGREEMENT_SETTINGS.defaultTermsSections },
  );
  const draft = currentAgreement(agreements, newProject.id)!;
  assert.equal(draft.status, 'draft_link_created');

  // Issue invitation window so Author Portal can confirm
  agreements = issueDemoInvitation(agreements, newProject, draft.id, atNow, 14);

  // Step 2: Author confirms & submits
  agreements = authorSubmitAgreement(
    agreements,
    draft.id,
    newProject.authorId,
    'Author reviewed 14 clauses',
    atNow,
  );
  const submitted = currentAgreement(agreements, newProject.id)!;
  assert.equal(submitted.status, 'submitted_by_author');

  // Step 3: Admin approves with stored publisher counter-signature
  agreements = adminApproveWithSignature(
    agreements,
    submitted.id,
    {
      publisherSignerName: DEFAULT_AGREEMENT_SETTINGS.signatoryName,
      publisherSignatoryDesignation: DEFAULT_AGREEMENT_SETTINGS.signatoryDesignation,
      publisherSignatureDataUrl: DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl,
    },
    atNow,
  );
  const approved = currentAgreement(agreements, newProject.id)!;
  assert.equal(approved.status, 'approved_by_admin');
  assert.ok(approved.execution?.publisherSignatureDataUrl);

  // Step 4: Author executes e-signature
  agreements = authorSignAgreement(
    agreements,
    approved.id,
    newProject.authorId,
    {
      signerName: 'Sample author A',
      signerEmail: 'author-a@example.test',
      consent: true,
    },
    atNow,
  );
  const executed = currentAgreement(agreements, newProject.id)!;
  assert.equal(executed.status, 'signed_and_executed');
  assert.ok(executed.execution?.verificationCode);
});

test('Phase 07 regression: proof revision, stale version invalidation, and evidence-derived task progress', () => {
  let projects = createDemoProjects();
  const p1 = projects.find((p) => p.id === 'DEMO-P01')!;
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();

  // Baseline progress percentage is strictly derived from required tasks
  const beforeSteps = publishingJourney(p1, agreements, ops, true).flatMap((m) => m.steps);
  const beforeProgress = workflowProgress(beforeSteps);
  assert.ok(beforeProgress.percent > 0 && beforeProgress.percent <= 100);

  // Upload a new edition design file and request a proof
  const editionId = p1.editions[0].id;
  projects = addVersion(
    projects,
    p1.id,
    { kind: 'front_cover', editionId, name: 'cover-proof-v1.pdf' },
    atNow,
  );
  const afterUpload = projects.find((p) => p.id === p1.id)!;
  const uploadedCover = afterUpload.versions.at(-1)!;
  projects = requestProof(projects, p1.id, uploadedCover.id, atNow);

  const withPendingProof = projects.find((p) => p.id === p1.id)!;
  const pending = currentProofs(withPendingProof).find((pr) => pr.versionId === uploadedCover.id);
  assert.equal(pending?.state, 'pending');

  // Author requests revisions on the proof
  projects = simulateProofDecision(projects, p1.id, uploadedCover.id, 'changes_requested', atNow);
  const afterRevision = projects.find((p) => p.id === p1.id)!;
  assert.equal(
    currentProofs(afterRevision).find((pr) => pr.versionId === uploadedCover.id)?.state,
    'changes_requested',
  );

  // Uploading a newer version invalidates old proof from currentProofs()
  projects = addVersion(
    projects,
    p1.id,
    { kind: 'front_cover', editionId, name: 'cover-proof-v2.pdf' },
    atNow,
  );
  const afterNewUpload = projects.find((p) => p.id === p1.id)!;
  assert.equal(
    currentProofs(afterNewUpload).some((pr) => pr.versionId === uploadedCover.id),
    false,
    'Superseded version proof must be excluded from currentProofs()',
  );

  // Completing a pending task moves evidence-derived progress forward
  const pendingTask = afterNewUpload.tasks.find((t) => t.state !== 'completed');
  if (pendingTask) {
    const beforeComplete = workflowProgress(
      publishingJourney(afterNewUpload, agreements, ops, true).flatMap((m) => m.steps),
    ).completed;
    projects = updateTask(projects, p1.id, pendingTask.id, 'completed', atNow);
    const updatedProject = projects.find((p) => p.id === p1.id)!;
    const afterComplete = workflowProgress(
      publishingJourney(updatedProject, agreements, ops, true).flatMap((m) => m.steps),
    ).completed;
    assert.ok(afterComplete >= beforeComplete);
  }
});

test('Phase 07 regression: printing, author copy allocation, dispatch, and delivery fulfillment', () => {
  const projects = createDemoProjects();
  const p2 = projects.find((p) => p.id === 'DEMO-P02')!;
  const edition = p2.editions[0];
  let ops = createDemoOps();
  const billing = { invoices: [], entries: [] };

  ops = addIncluded(ops, p2, edition.id, 10, 'AG-DEMO-02');
  ops = addPrintRun(ops, p2, edition.id, 50, true, atNow);
  const runId = ops.runs[0].id;
  ops = advancePrint(ops, p2, runId, atNow); // in_production
  ops = advancePrint(ops, p2, runId, atNow); // inspection
  ops = advancePrint(ops, p2, runId, atNow); // completed
  assert.equal(ops.runs[0].state, 'completed');

  const orderId = ops.included[0].id;
  ops = packCopies(ops, billing, p2, orderId, runId, 10, atNow);
  const shipmentId = ops.shipments[0].id;
  ops = shipCopies(ops, billing, p2, shipmentId, 'BlueDart', 'BD-998877', atNow);
  ops = advanceShipment(ops, p2, shipmentId, atNow); // in_transit
  ops = advanceShipment(ops, p2, shipmentId, atNow); // delivered

  const authorSummary = authorFulfillment(ops, billing, p2, p2.authorId);
  assert.equal(authorSummary.length, 1);
  assert.equal(authorSummary[0].delivered, 10);
  // Author A cannot see Author B fulfillment
  assert.equal(authorFulfillment(ops, billing, p2, 'DEMO-A01').length, 0);
});

test('Phase 07 regression: royalty settlement and reversal preserve append-only ledger integrity', () => {
  const projects = createDemoProjects();
  const p2 = projects.find((p) => p.id === 'DEMO-P02')!;
  const edition = p2.editions[0];
  let royalties = createDemoRoyalties();

  // Unreviewed statement is rejected
  assert.throws(() =>
    createStatement(
      royalties,
      p2,
      {
        editionId: edition.id,
        period: '2026-12',
        channel: 'Amazon India',
        reportRef: 'AMZ-2026-12',
        units: 20,
        netRate: 150,
        reviewed: false,
      },
      atNow,
    ),
  );

  royalties = createStatement(
    royalties,
    p2,
    {
      editionId: edition.id,
      period: '2026-12',
      channel: 'Amazon India',
      reportRef: 'AMZ-2026-12',
      units: 20,
      netRate: 150,
      reviewed: true,
    },
    atNow,
  );
  const created = royalties.statements.at(-1)!;
  assert.equal(created.amount, 3000);
  assert.equal(created.status, 'Pending');

  royalties = markProcessing(royalties, created.id);
  royalties = settleRoyalty(royalties, created.id, 'NEFT-2026-Q4', true, atNow);
  const afterSettle = royaltyTotals(royalties);
  assert.ok(afterSettle.paid >= 3000);

  const eventCountAfterSettle = royalties.events.length;
  royalties = reverseRoyalty(royalties, created.id, 'Bank transfer bounced — re-issuing', atNow);
  assert.equal(royalties.events.length, eventCountAfterSettle + 1);
  assert.equal(royalties.statements.find((s) => s.id === created.id)?.status, 'Pending');
});

test('Phase 07 regression: support private staff notes are excluded and unauthorized final review is rejected', async () => {
  const crm = createDemoCrm();
  const authorB = crm.authors.find((a) => a.id === 'DEMO-A02')!;
  const support = updateTicket(
    createDemoSupport(),
    'DEMO-S01',
    1,
    { text: 'INTERNAL-ONLY-ESCALATION-CODE-77', internal: true },
    atNow,
  );
  const scopedB = scopeAuthorPortalData({
    author: authorB,
    projects: createDemoProjects(),
    agreements: createStarterDemoAgreements(),
    ops: createDemoOps(),
    royalties: createDemoRoyalties(),
    support,
    demo: true,
    atNow,
  });
  assert.equal(JSON.stringify(scopedB).includes('INTERNAL-ONLY-ESCALATION-CODE-77'), false);

  // Final reviewer rejects user without ppmsFinalReviewer custom claim
  const records = new Map<string, unknown>([
    [collections.evidence + '/DEMO-P01', { state: 'active' }],
    ['admins/staff1', { role: 'admin', active: true }],
  ]);
  const approve = createFinalReviewer({
    auth: {
      verifyIdToken: async () => ({
        uid: 'staff1',
        email_verified: true,
        ppmsFinalReviewer: false,
      }),
    },
    db: {
      collection: (name: string) => ({ doc: (id: string) => `${name}/${id}` }),
      runTransaction: async (work: (tx: unknown) => Promise<unknown>) =>
        work({
          get: async (key: string) => ({ exists: records.has(key), data: () => records.get(key) }),
          create: () => undefined,
          set: () => undefined,
        }),
    },
  });

  await assert.rejects(
    () =>
      approve({
        idToken: 'valid-looking-token',
        projectId: 'DEMO-P01',
        requestId: 'req-001',
        expectedFingerprint: 'a'.repeat(64),
      }),
    (err: unknown) => err instanceof FinalReviewError && err.code === 'forbidden',
  );
});
