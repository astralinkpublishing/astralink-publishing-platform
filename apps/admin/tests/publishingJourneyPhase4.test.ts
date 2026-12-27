import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addEdition,
  addVersion,
  createDemoProjects,
  requestProof,
  simulateProofDecision,
} from '../src/features/projects/projectModel.ts';
import {
  agreementTemplates,
  createStarterDemoAgreements,
} from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import {
  detectStaleProofs,
  publishingJourney,
  resolveStepStatus,
  summarizePublishingJourney,
  workflowProgress,
} from '../src/features/projects/publishingJourney.ts';

const t1 = '2026-12-05T10:00:00.000Z';
const t2 = '2026-12-05T11:00:00.000Z';
const t3 = '2026-12-05T12:00:00.000Z';

test('zero-task and not-applicable-only cases return 0% cleanly without NaN', () => {
  const empty = workflowProgress([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.completed, 0);
  assert.equal(empty.percent, 0);
  assert.equal(empty.notApplicable, 0);

  const naOnly = workflowProgress([
    {
      id: 'ebook-na',
      label: 'Physical printing',
      done: false,
      required: false,
      status: 'not_applicable',
      href: '#/projects/DEMO-P01/editions',
    },
  ]);
  assert.equal(naOnly.total, 0);
  assert.equal(naOnly.completed, 0);
  assert.equal(naOnly.percent, 0);
  assert.equal(naOnly.notApplicable, 1);
});

test('multi-edition project tracks paperback and ebook separately and marks ebook physical printing not applicable', () => {
  let state = createDemoProjects();
  state = addEdition(state, 'DEMO-P01', { format: 'ebook', language: 'English' }, t1);
  const project = state.find((p) => p.id === 'DEMO-P01')!;
  const starter = createStarterDemoAgreements()[0];
  const executedAgreement = {
    ...starter,
    authorId: project.authorId,
    projectId: project.id,
    bookId: project.bookId,
    snapshot: { ...starter.snapshot, terms: { ...agreementTemplates[0].terms } },
  };

  const milestones = publishingJourney(project, [executedAgreement], createDemoOps(), true);
  const paperbackMilestone = milestones.find((m) => m.label.startsWith('Paperback'));
  const ebookMilestone = milestones.find((m) => m.label.startsWith('Ebook'));

  assert.ok(paperbackMilestone, 'Expected Paperback milestone');
  assert.ok(ebookMilestone, 'Expected Ebook milestone');

  const naStep = ebookMilestone.steps.find((s) => resolveStepStatus(s) === 'not_applicable');
  assert.ok(naStep, 'Expected explicit not_applicable step on eBook edition');

  const ebookProgress = workflowProgress(ebookMilestone.steps);
  assert.equal(ebookProgress.notApplicable, 1);
  assert.equal(
    ebookProgress.total,
    ebookMilestone.steps.filter((s) => s.required !== false).length,
  );
});

test('stale proofs are detected and marked blocked when a newer design file or manuscript supersedes approval', () => {
  let state = createDemoProjects();
  const project0 = state.find((p) => p.id === 'DEMO-P01')!;
  const editionId = project0.editions[0].id;

  // Approve current front_cover v1
  const coverV1 = project0.versions.find((v) => v.kind === 'front_cover')!;
  state = simulateProofDecision(state, 'DEMO-P01', coverV1.id, 'approved_demo', t1);

  // Case A: Upload newer manuscript after proof approval -> stale proof warning
  const afterNewManuscript = addVersion(
    state,
    'DEMO-P01',
    { kind: 'manuscript', editionId: null, name: 'manuscript-v2.pdf' },
    t2,
  );
  const projAfterMs = afterNewManuscript.find((p) => p.id === 'DEMO-P01')!;
  const msWarnings = detectStaleProofs(projAfterMs);
  assert.ok(
    msWarnings.some((w) => w.kind === 'front_cover' && w.reason.includes('manuscript')),
    'Expected stale proof warning when manuscript is updated after approval',
  );

  // Case B: Upload newer front_cover v2 after v1 was approved -> supersedes v1 approval
  const afterNewCover = addVersion(
    state,
    'DEMO-P01',
    { kind: 'front_cover', editionId, name: 'cover-v2.pdf' },
    t2,
  );
  const projAfterCover = afterNewCover.find((p) => p.id === 'DEMO-P01')!;
  const coverV2 = projAfterCover.versions.find((v) => v.name === 'cover-v2.pdf')!;
  const withPendingV2 = requestProof(afterNewCover, 'DEMO-P01', coverV2.id, t3);
  const projPendingV2 = withPendingV2.find((p) => p.id === 'DEMO-P01')!;

  const coverWarnings = detectStaleProofs(projPendingV2);
  assert.ok(
    coverWarnings.some((w) => w.versionId === coverV2.id && w.reason.includes('superseded')),
    'Expected stale proof warning when newer cover version supersedes prior approval',
  );

  const summary = summarizePublishingJourney(
    projPendingV2,
    createStarterDemoAgreements(),
    createDemoOps(),
    true,
  );
  const coverProofStep = summary.milestones
    .flatMap((m) => m.steps)
    .find((s) => s.id === `${editionId}-front_cover-proof`);
  assert.equal(coverProofStep?.done, false);
  assert.equal(coverProofStep?.status, 'blocked');
  assert.ok(coverProofStep?.blockerReason);
});

test('final review remains blocked without authoritative evidence and external providers show honest pending state', () => {
  const projects = createDemoProjects();
  const project = projects.find((p) => p.id === 'DEMO-P01')!;
  const starter = createStarterDemoAgreements()[0];
  const executedAgreement = {
    ...starter,
    authorId: project.authorId,
    projectId: project.id,
    bookId: project.bookId,
  };

  // Both demo and live modes keep final closure locked to trusted backend reviewer
  const demoSummary = summarizePublishingJourney(
    project,
    [executedAgreement],
    createDemoOps(),
    true,
  );
  const liveSummary = summarizePublishingJourney(
    project,
    [executedAgreement],
    createDemoOps(),
    false,
  );

  assert.equal(demoSummary.finalReviewGate.allowed, false);
  assert.equal(demoSummary.finalReviewGate.trustedBackendRequired, true);
  assert.ok(
    demoSummary.finalReviewGate.blockers.some((b) => b.id === 'gate-trusted-backend'),
  );
  assert.ok(
    demoSummary.blockers.some((b) => b.id === 'contract-payment'),
    'Unverified Zoho Payments reconciliation must remain blocked',
  );

  assert.equal(liveSummary.finalReviewGate.allowed, false);
  assert.ok(
    liveSummary.integrations.every((i) => i.status === 'pending_transport'),
    'Zoho Payments, Zoho Books, and Medusa must report pending transport rather than dummy success',
  );
});
