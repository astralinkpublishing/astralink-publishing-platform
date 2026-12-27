import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import { createDemoRoyalties } from '../src/features/royalties/royaltyModel.ts';
import { createDemoSupport, updateTicket } from '../src/features/support/supportModel.ts';
import {
  buildAuthorEarningsCsv,
  scopeAuthorPortalData,
} from '../src/features/portal/authorPortalModel.ts';

const atNow = '2026-12-05T10:00:00.000Z';

test('Author A cannot see Author B books, royalties, agreements, or internal staff notes', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const authorB = crm.authors.find((a) => a.id === 'DEMO-A02')!;
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const royalties = createDemoRoyalties();
  // Add a private staff-only internal note onto Author B's ticket and verify isolation
  const support = updateTicket(
    createDemoSupport(),
    'DEMO-S01',
    1,
    { text: 'STAFF-ONLY-SECRET: internal vendor delay note', internal: true },
    atNow,
  );

  // Attempt to request Author B's book (DEMO-P02) while logged in as Author A
  const portalA = scopeAuthorPortalData({
    author: authorA,
    projects,
    agreements,
    ops,
    royalties,
    support,
    selectedProjectId: 'DEMO-P02',
    demo: true,
    atNow,
  });

  assert.deepEqual(
    portalA.books.map((b) => b.id),
    ['DEMO-P01', 'DEMO-P03'],
  );
  assert.equal(portalA.activeBook?.id, 'DEMO-P01');
  assert.equal(portalA.earnings.allStatements.length, 0);
  assert.equal(portalA.supportConversations.length, 0);

  // Author B sees their own book, earnings, and public ticket message — never the staff-only internal note
  const portalB = scopeAuthorPortalData({
    author: authorB,
    projects,
    agreements,
    ops,
    royalties,
    support,
    demo: true,
    atNow,
  });

  assert.deepEqual(
    portalB.books.map((b) => b.id),
    ['DEMO-P02'],
  );
  assert.equal(portalB.earnings.allStatements.length, 1);
  assert.ok(portalB.earnings.pendingTotal > 0 || portalB.earnings.paidTotal > 0);
  assert.equal(portalB.supportConversations.length, 1);
  const serializedB = JSON.stringify(portalB.supportConversations);
  assert.ok(!serializedB.includes('STAFF-ONLY-SECRET'));
});

test('multiple books preserve per-book scope and human language without internal IDs', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const royalties = createDemoRoyalties();
  const support = createDemoSupport();

  const book1 = scopeAuthorPortalData({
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
  const book2 = scopeAuthorPortalData({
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

  assert.equal(book1.activeBook?.title, 'The Quiet River');
  assert.equal(book2.activeBook?.title, 'Little Discoveries');
  assert.ok(book1.activeBookProofs.length > 0);
  assert.equal(book2.activeBookProofs.length, 0);

  // Human milestone titles and step labels must not leak raw internal IDs
  const milestoneText = JSON.stringify(book1.milestones.map((m) => ({ title: m.title, steps: m.steps.map((s) => s.label) })));
  assert.ok(!milestoneText.includes('DEMO-P01'));
  assert.ok(!milestoneText.includes('DEMO-A01'));
  assert.ok(milestoneText.includes('Manuscript received'));
});

test('author with no books renders safe empty state and earnings CSV excludes internal references', () => {
  const noBookAuthor = {
    id: 'DEMO-A99',
    name: 'New Author',
    title: 'Upcoming Book',
    status: 'Demo author' as const,
  };

  const emptyPortal = scopeAuthorPortalData({
    author: noBookAuthor,
    projects: createDemoProjects(),
    agreements: createStarterDemoAgreements(),
    ops: createDemoOps(),
    royalties: createDemoRoyalties(),
    support: createDemoSupport(),
    demo: true,
    atNow,
  });

  assert.equal(emptyPortal.books.length, 0);
  assert.equal(emptyPortal.activeBook, null);
  assert.equal(emptyPortal.progressPercent, 0);
  assert.equal(emptyPortal.nextAction.targetTab, 'support');

  const csv = buildAuthorEarningsCsv('Sample author B', [
    {
      id: 'DEMO-R01',
      projectId: 'DEMO-P02',
      bookTitle: 'Pages of Tomorrow',
      period: '2026-11',
      channel: 'Amazon India',
      units: 12,
      amount: 144000,
      status: 'Paid',
      utrReference: 'UTR123456',
    },
  ]);

  assert.ok(csv.includes('Pages of Tomorrow'));
  assert.ok(csv.includes('1440.00'));
  assert.ok(!csv.includes('DEMO-R01'));
  assert.ok(!csv.includes('DEMO-P02'));
});
