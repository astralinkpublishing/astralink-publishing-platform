import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import {
  BOOK_STAGES,
  addDraftPart,
  computeBookProductionSummary,
  createDefaultDraftParts,
  createInitialIsbnRecords,
  recordDraftPartDecision,
  removeDraftPart,
  resolveBookStage,
  sendDraftPartForApproval,
  summarizeDraftParts,
  updateDraftPartMeta,
  uploadDraftPartFile,
  validateIsbn13,
} from '../src/features/projects/bookProductionModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';

test('defines exactly six primary book production stages with clean labels', () => {
  assert.deepEqual(
    BOOK_STAGES.map((s) => s.id),
    ['manuscript', 'cover', 'draft', 'isbn', 'final-approval', 'publishing'],
  );
  assert.deepEqual(
    BOOK_STAGES.map((s) => s.label),
    ['Manuscript', 'Book Cover', 'Book Draft', 'ISBN', 'Final Approval', 'Publishing'],
  );
});

test('maps every legacy project tab slug safely to one of the six primary stages', () => {
  assert.equal(resolveBookStage('overview'), 'manuscript');
  assert.equal(resolveBookStage('files'), 'manuscript');
  assert.equal(resolveBookStage('editing'), 'manuscript');
  assert.equal(resolveBookStage('proofreading'), 'manuscript');
  assert.equal(resolveBookStage('tasks'), 'manuscript');
  assert.equal(resolveBookStage('cover-brief'), 'cover');
  assert.equal(resolveBookStage('cover-design'), 'cover');
  assert.equal(resolveBookStage('proofs'), 'cover');
  assert.equal(resolveBookStage('typesetting'), 'draft');
  assert.equal(resolveBookStage('editions'), 'isbn');
  assert.equal(resolveBookStage('quality'), 'final-approval');
  assert.equal(resolveBookStage('blockers'), 'final-approval');
  assert.equal(resolveBookStage('agreements'), 'final-approval');
  assert.equal(resolveBookStage('payment'), 'final-approval');
  assert.equal(resolveBookStage('printing'), 'publishing');
  assert.equal(resolveBookStage('publication-links'), 'publishing');
  assert.equal(resolveBookStage('copies'), 'publishing');
  assert.equal(resolveBookStage(undefined), 'manuscript');
});

test('computes actual progress from completed stages without invented percentages', () => {
  const projects = createDemoProjects();
  const agreements = createDemoAgreements();
  const ops = createDemoOps();

  // DEMO-P01 has approved final manuscript, pending cover proof, unrecorded ISBN
  const p01 = computeBookProductionSummary(projects[0], agreements, ops, true);
  assert.equal(p01.totalStages, 6);
  assert.equal(p01.stages.manuscript.status, 'done');
  assert.equal(p01.stages.cover.status, 'waiting');
  assert.equal(p01.currentStage, 'cover');
  assert.equal(p01.completedStages, 1);

  // DEMO-P02 is published
  const p02 = computeBookProductionSummary(projects[1], agreements, ops, true);
  assert.equal(p02.completedStages, 6);
  assert.equal(p02.stages.publishing.status, 'done');

  // DEMO-P03 has no manuscript yet
  const p03 = computeBookProductionSummary(projects[2], agreements, ops, true);
  assert.equal(p03.completedStages, 0);
  assert.equal(p03.currentStage, 'manuscript');
  assert.equal(p03.allSafeguardsSatisfied, false);
});

test('supports single full-manuscript formatted proof and invalidates prior approval on revision upload', () => {
  const project = createDemoProjects()[0];
  let parts = createDefaultDraftParts(project);
  assert.equal(parts.length, 1);
  assert.equal(summarizeDraftParts(parts).summaryText, '0 of 1 parts approved');

  // Add custom part and rename
  parts = addDraftPart(parts, project.id, 'Part 2', 'Pages 91–120');
  assert.equal(parts.length, 2);
  parts = updateDraftPartMeta(parts, parts[1].id, 'Part 2 (Appendix)', 'Pages 91–115');
  assert.equal(parts[1].label, 'Part 2 (Appendix)');
  assert.equal(parts[1].pageRange, 'Pages 91–115');

  // Remove empty part
  parts = removeDraftPart(parts, parts[1].id);
  assert.equal(parts.length, 1);

  // Upload -> Send -> Approve Formatted Proof
  const now = '2026-12-08T10:00:00.000Z';
  parts = uploadDraftPartFile(parts, parts[0].id, 'formatted-proof-v1.pdf', now);
  assert.equal(parts[0].status, 'ready_to_send');
  parts = sendDraftPartForApproval(parts, parts[0].id, now);
  assert.equal(parts[0].status, 'awaiting_approval');
  parts = recordDraftPartDecision(parts, parts[0].id, 'approved', '', now);
  assert.equal(parts[0].status, 'approved');
  assert.equal(summarizeDraftParts(parts).summaryText, '1 of 1 parts approved');

  // Upload revised proof -> MUST invalidate approval and archive v1 in history
  parts = uploadDraftPartFile(parts, parts[0].id, 'formatted-proof-v2.pdf', '2026-12-08T11:00:00.000Z');
  assert.equal(parts[0].status, 'approval_needed_again');
  assert.equal(parts[0].version, 2);
  assert.equal(parts[0].history.length, 1);
  assert.equal(parts[0].history[0].fileName, 'formatted-proof-v1.pdf');
  assert.equal(summarizeDraftParts(parts).summaryText, '0 of 1 parts approved');
});

test('validates ISBN-13 inputs cleanly with mod-10 checksum and initializes per-edition ISBN records', () => {
  const ok = validateIsbn13('9789312345672');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, '978-93-12345-67-2');

  const badChecksum = validateIsbn13('9789312345670');
  assert.equal(badChecksum.valid, false);

  const short = validateIsbn13('978-123');
  assert.equal(short.valid, false);

  const wrongPrefix = validateIsbn13('1234567890123');
  assert.equal(wrongPrefix.valid, false);

  const project = createDemoProjects()[0];
  const initial = createInitialIsbnRecords(project);
  assert.equal(initial['DEMO-P01-E01']?.status, 'not_applied');
});
