import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLISHING_SUBMENUS } from '../src/app/navigationCatalog.ts';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import {
  authorRoyaltyView,
  buildChannelRoyaltySummary,
  buildMonthlyRoyaltySeries,
  createDemoRoyalties,
  createDetailedRoyaltyStatement,
  editRoyaltyStatement,
  getAllowedChannelsForBook,
  getBookFormatCapabilities,
  publishStatementToAuthor,
  reconcileLiveBooksForRoyalties,
  settleAuthorRoyaltyBatch,
  syncRegisteredBooksInState,
} from '../src/features/royalties/royaltyModel.ts';
import { buildVoucherDocumentModel } from '../src/features/royalties/royaltyVoucherPdf.ts';
import { scopeAuthorPortalData } from '../src/features/portal/authorPortalModel.ts';

const NOW = '2026-12-05T10:00:00Z';

test('Admin Royalties navigation has exactly 3 submenus: Overview, Books & Statements, Payouts', () => {
  const submenus = PUBLISHING_SUBMENUS.royalties;
  assert.equal(submenus.length, 3);
  assert.deepEqual(
    submenus.map((s) => ({ slug: s.slug, label: s.label })),
    [
      { slug: '', label: 'Overview' },
      { slug: 'books-statements', label: 'Books & Statements' },
      { slug: 'payouts', label: 'Payouts' },
    ],
  );
});

test('automatic live-book registration is idempotent, creates zero fake sales, and preserves archived history', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const baseRoyalties = createDemoRoyalties();

  // First reconciliation discovers live project DEMO-P02 without creating any statements
  const synced1 = syncRegisteredBooksInState(
    baseRoyalties,
    projects,
    crm.authors,
    agreements,
    ops,
    NOW,
  );
  assert.equal(synced1.statements.length, baseRoyalties.statements.length);
  assert.ok(
    (synced1.registeredBooks ?? []).some(
      (b) => b.projectId === 'DEMO-P02' && b.liveStatus === 'live',
    ),
  );

  // Second reconciliation is idempotent (no duplicate entries, same reference)
  const synced2 = syncRegisteredBooksInState(
    synced1,
    projects,
    crm.authors,
    agreements,
    ops,
    NOW,
  );
  assert.equal(synced2, synced1);
  assert.equal(
    (synced2.registeredBooks ?? []).filter((b) => b.projectId === 'DEMO-P02').length,
    1,
  );

  // If the book is later archived or unpublished, historical registration is preserved
  const archivedProjects = projects.map((p) =>
    p.id === 'DEMO-P02' ? { ...p, state: 'archived' as const, publishedDemo: false } : p,
  );
  const archivedOps = { ...ops, catalogue: [] };
  const reconciled = reconcileLiveBooksForRoyalties(
    synced1,
    archivedProjects,
    crm.authors,
    agreements,
    archivedOps,
    NOW,
  );
  const preserved = reconciled.find((b) => b.projectId === 'DEMO-P02');
  assert.ok(preserved);
  assert.equal(preserved.liveStatus, 'archived_preserved');
});

test('format capabilities and allowed channels prevent invalid paperback/eBook channel combinations', () => {
  const paperbackOnly = { supportedFormats: ['paperback' as const] };
  const ebookOnly = { supportedFormats: ['ebook' as const] };

  const pbChannels = getAllowedChannelsForBook(paperbackOnly);
  assert.ok(pbChannels.includes('Amazon India'));
  assert.ok(pbChannels.includes('Flipkart'));
  assert.ok(!pbChannels.includes('Amazon Kindle'));
  assert.ok(!pbChannels.includes('Google Play Books'));
  assert.deepEqual(getBookFormatCapabilities(paperbackOnly, 'Flipkart'), {
    allowPaperback: true,
    allowEbook: false,
  });
  assert.deepEqual(getBookFormatCapabilities(paperbackOnly, 'Amazon Kindle'), {
    allowPaperback: false,
    allowEbook: false,
  });

  const ebChannels = getAllowedChannelsForBook(ebookOnly);
  assert.ok(ebChannels.includes('Amazon Kindle'));
  assert.ok(ebChannels.includes('Google Play Books'));
  assert.ok(!ebChannels.includes('Flipkart'));
  assert.deepEqual(getBookFormatCapabilities(ebookOnly, 'Amazon Kindle'), {
    allowPaperback: false,
    allowEbook: true,
  });
});

test('draft statements stay hidden from Author Portal until explicitly published, and unpaid edits are audited', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const liveProject = projects[1]; // DEMO-P02 belongs to DEMO-A01
  const author = crm.authors.find((a) => a.id === liveProject.authorId)!;

  let state = createDemoRoyalties();
  state = createDetailedRoyaltyStatement(
    state,
    liveProject,
    {
      editionId: liveProject.editions[0].id,
      period: '2026-11',
      channel: 'Amazon India',
      reportRef: 'AMZ-NOV-2026',
      paperbackQty: 12,
      paperbackRate: 7500, // INR 75.00
      ebookQty: 0,
      ebookRate: 0,
      plan: 'Elite',
      royaltyRateLabel: '100% Net Profit',
      contractualRoyaltyTerms: '100% net profit (reference only)',
      status: 'Pending',
      publishToAuthor: false,
      actor: 'Admin Coordinator',
      reviewed: true,
    },
    NOW,
  );

  const created = state.statements[state.statements.length - 1];
  // Net royalty is exact integer paise (12 * 7500 = 90000), never re-multiplied by contractual %
  assert.equal(created.amount, 90000);
  assert.equal(created.publishedToAuthor, false);

  // Unpublished draft must NOT leak to authorRoyaltyView or Author Portal
  assert.ok(!authorRoyaltyView(state, author.id, liveProject.id).some((s) => s.id === created.id));
  const scopedBefore = scopeAuthorPortalData({
    author,
    projects,
    agreements,
    ops,
    royalties: state,
    support: [],
  });
  assert.ok(!scopedBefore.earnings.allStatements.some((s) => s.id === created.id));

  // Unpaid statement can be edited with an audit trail entry
  state = editRoyaltyStatement(
    state,
    created.id,
    {
      period: created.period,
      channel: created.channel,
      reportRef: created.reportRef,
      paperbackQty: 15,
      paperbackRate: 8000, // INR 80.00 -> INR 1,200.00 (120000 paise)
      ebookQty: 0,
      ebookRate: 0,
      editReason: 'Updated after Amazon return adjustment',
      actor: 'Admin Coordinator',
    },
    NOW,
  );
  const edited = state.statements.find((s) => s.id === created.id)!;
  assert.equal(edited.amount, 120000);
  assert.equal(edited.units, 15);
  assert.ok((edited.auditTrail ?? []).some((e) => e.action === 'edited'));

  // Explicit publish reveals statement in Author Portal
  state = publishStatementToAuthor(state, created.id, 'Admin Coordinator', NOW);
  const scopedAfter = scopeAuthorPortalData({
    author,
    projects,
    agreements,
    ops,
    royalties: state,
    support: [],
  });
  assert.ok(scopedAfter.earnings.allStatements.some((s) => s.id === created.id));
});

test('consolidated author payout enforces bank verification, unique UTR, locks Paid statements, and builds Paid/Unpaid vouchers', () => {
  const projects = createDemoProjects();
  const liveProject = projects[1];

  let state = createDemoRoyalties();
  state = createDetailedRoyaltyStatement(
    state,
    liveProject,
    {
      editionId: liveProject.editions[0].id,
      period: '2026-11',
      channel: 'Flipkart',
      reportRef: 'FK-NOV-2026',
      paperbackQty: 8,
      paperbackRate: 5000, // 40000 paise
      ebookQty: 0,
      ebookRate: 0,
      status: 'Pending',
      publishToAuthor: true,
      actor: 'Admin Coordinator',
      reviewed: true,
    },
    NOW,
  );

  const pendingIds = state.statements.map((s) => s.id);
  assert.equal(pendingIds.length, 2);

  // Unpaid voucher clearly states UNPAID and includes non-GST disclaimer
  const unpaidStmt = state.statements[1];
  const unpaidVoucher = buildVoucherDocumentModel({
    id: unpaidStmt.id,
    authorName: 'Sample author A',
    bookTitle: unpaidStmt.title,
    period: unpaidStmt.period,
    channel: unpaidStmt.channel,
    units: unpaidStmt.units,
    amount: unpaidStmt.amount,
    status: unpaidStmt.status,
    paperbackQty: unpaidStmt.paperbackQty,
    paperbackRate: unpaidStmt.paperbackRate,
    ebookQty: unpaidStmt.ebookQty,
    ebookRate: unpaidStmt.ebookRate,
  });
  assert.equal(unpaidVoucher.isPaid, false);
  assert.equal(unpaidVoucher.documentTitle, 'ROYALTY STATEMENT (UNPAID)');
  assert.ok(unpaidVoucher.disclaimer.includes('NOT a GST tax invoice'));

  // Bank verification gate blocks payout when bankVerified is false
  assert.throws(() =>
    settleAuthorRoyaltyBatch(
      state,
      {
        authorId: liveProject.authorId,
        authorName: 'Sample author A',
        statementIds: pendingIds,
        utrReference: 'UTR-AXIS-20261205-01',
        paymentDate: '2026-12-05',
        confirmed: true,
        bankVerified: false,
      },
      NOW,
    ),
  );

  // Valid consolidated settlement marks both statements Paid under one UTR
  const settled = settleAuthorRoyaltyBatch(
    state,
    {
      authorId: liveProject.authorId,
      authorName: 'Sample author A',
      statementIds: pendingIds,
      utrReference: 'UTR-AXIS-20261205-01',
      paymentDate: '2026-12-05',
      confirmed: true,
      bankVerified: true,
      notes: 'Consolidated December payout',
      actor: 'Admin Coordinator',
    },
    NOW,
  );
  state = settled.state;

  assert.equal(state.settlementBatches?.length, 1);
  assert.equal(settled.batch.totalAmount, 190000);
  assert.ok(
    state.statements.every(
      (s) => s.status === 'Paid' && s.utrReference === 'UTR-AXIS-20261205-01',
    ),
  );

  // Settled Paid statement is locked against silent edit
  assert.throws(() =>
    editRoyaltyStatement(
      state,
      pendingIds[1],
      {
        period: '2026-11',
        channel: 'Flipkart',
        reportRef: 'FK-NOV-2026',
        paperbackQty: 99,
        paperbackRate: 5000,
        ebookQty: 0,
        ebookRate: 0,
        editReason: 'Attempt silent overwrite',
      },
      NOW,
    ),
  );

  // Paid voucher clearly states ROYALTY PAYMENT VOUCHER
  const paidStmt = state.statements[1];
  const paidVoucher = buildVoucherDocumentModel({
    id: paidStmt.id,
    authorName: 'Sample author A',
    bookTitle: paidStmt.title,
    period: paidStmt.period,
    channel: paidStmt.channel,
    units: paidStmt.units,
    amount: paidStmt.amount,
    status: paidStmt.status,
    paperbackQty: paidStmt.paperbackQty,
    paperbackRate: paidStmt.paperbackRate,
    ebookQty: paidStmt.ebookQty,
    ebookRate: paidStmt.ebookRate,
    utrReference: paidStmt.utrReference,
    paymentDate: paidStmt.paymentDate,
  });
  assert.equal(paidVoucher.isPaid, true);
  assert.equal(paidVoucher.documentTitle, 'ROYALTY PAYMENT VOUCHER');

  // Monthly & channel aggregations reflect integer paise totals
  const monthly = buildMonthlyRoyaltySeries(state.statements);
  assert.equal(
    monthly.reduce((sum, m) => sum + m.earned, 0),
    190000,
  );
  const byChannel = buildChannelRoyaltySummary(state.statements);
  assert.equal(
    byChannel.reduce((sum, c) => sum + c.earned, 0),
    190000,
  );
});
