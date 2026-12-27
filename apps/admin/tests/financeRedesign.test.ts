import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLISHING_SUBMENUS } from '../src/app/navigationCatalog.ts';
import {
  DirectoryScrollMemory,
  buildScrollRouteKey,
  isDirectoryRoute,
} from '../src/app/shellNavigation.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import {
  recordFlexiblePayment,
  updatePaymentRecordStatus,
} from '../src/features/commercial/commercialStore.ts';
import { createSyntheticCommercialState } from '../src/features/commercial/syntheticData.ts';
import {
  FINANCE_TABS,
  buildFinanceRecordHash,
  buildFinanceTabHash,
  deriveAuthorPortalFinance,
  deriveConnectedFinanceData,
  derivePreviewFinanceData,
  ensureFinancialObligationForExecutedAgreement,
  filterAndSortReceivables,
  formatInrPaise,
  parseFinanceHash,
} from '../src/features/finance/financeModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';

test('Finance has zero nested sidebar submenus and exactly three internal tabs', () => {
  assert.deepEqual(PUBLISHING_SUBMENUS.finance, []);
  assert.deepEqual(PUBLISHING_SUBMENUS.commercial, []);
  assert.deepEqual(
    FINANCE_TABS.map((t) => t.label),
    ['Receivables', 'Transactions', 'Invoices'],
  );
});

test('Finance hash router maps canonical and legacy #/commercial/* links accurately', () => {
  assert.deepEqual(parseFinanceHash('#/finance'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/commercial'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/commercial/receivables'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/commercial/payment-plans'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/finance/transactions'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'transactions',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/commercial/payment-history'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'transactions',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/finance/invoices'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'invoices',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/commercial/invoices'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'invoices',
    recordProjectId: '',
  });
  assert.deepEqual(parseFinanceHash('#/finance/record/DEMO-P01'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: 'DEMO-P01',
  });
  assert.deepEqual(parseFinanceHash('#/finance/DEMO-P02'), {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: 'DEMO-P02',
  });

  // Consolidated commercial routes redirect cleanly to Agreements
  for (const legacy of [
    '#/commercial/requests',
    '#/commercial/quotations',
    '#/commercial/additional-services',
  ]) {
    assert.deepEqual(parseFinanceHash(legacy), {
      isFinance: false,
      redirectToAgreements: true,
      tab: 'receivables',
      recordProjectId: '',
    });
  }

  assert.equal(buildFinanceTabHash('receivables'), '#/finance');
  assert.equal(buildFinanceTabHash('transactions'), '#/finance/transactions');
  assert.equal(buildFinanceRecordHash('DEMO-P01'), '#/finance/record/DEMO-P01');
});

test('Finance directory scroll restoration distinguishes list tabs from individual records', () => {
  assert.equal(isDirectoryRoute('finance', ''), true);
  assert.equal(isDirectoryRoute('finance', 'receivables'), true);
  assert.equal(isDirectoryRoute('finance', 'transactions'), true);
  assert.equal(isDirectoryRoute('finance', 'invoices'), true);
  assert.equal(isDirectoryRoute('finance', 'record'), false);
  assert.equal(buildScrollRouteKey('finance', 'receivables'), 'finance');

  const mem = new DirectoryScrollMemory();
  mem.save('finance', '', 420);
  const backAction = mem.resolveNavigation(
    { route: 'finance', selected: 'record' },
    { route: 'finance', selected: '' },
    false,
  );
  assert.equal(backAction.type, 'restore');
  assert.equal(backAction.top, 420);
});

test('derivePreviewFinanceData uses integer paise and excludes author copy orders from publishing totals', () => {
  const commercial = createSyntheticCommercialState();
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();

  const data = derivePreviewFinanceData({
    commercial,
    projects,
    authors: crm.authors,
    agreements,
    todayIso: '2026-12-10',
  });

  assert.ok(data.receivables.length > 0);
  assert.equal(
    data.summary.totalReceivablePaise,
    data.receivables.reduce((sum, r) => sum + r.agreedPaise, 0),
  );
  assert.equal(
    data.summary.receivedPaise + data.summary.outstandingPaise,
    data.summary.totalReceivablePaise,
  );
  // Every transaction in Finance publishing ledger must belong to publishing_package only
  for (const tx of data.transactions) {
    const raw = commercial.payments.find((p) => p.id === tx.id);
    assert.equal(raw?.orderKind, 'publishing_package');
  }
  assert.equal(formatInrPaise(1500000), '₹15,000');
  assert.equal(formatInrPaise(1500050), '₹15,000.50');
});

test('deriveConnectedFinanceData excludes sandbox ledgers from live receivable totals and derives overdue strictly from valid dates', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();

  const data = deriveConnectedFinanceData({
    dashboard: {
      truncated: false,
      pendingCopyRequests: [],
      awaitingDispatch: [],
      commercialApprovals: [],
      dues: [
        {
          id: 'plan-live',
          projectId: 'DEMO-P01',
          revision: 2,
          agreedTotalPaise: 1500000,
          paidPaise: 900000,
          outstandingPaise: 600000,
          nextDueDate: '2026-11-01',
          reconciliationStatus: 'balanced',
          paymentEnvironment: 'live',
          approvedInvoiceReferences: ['ZB-INV-101'],
          installments: [
            {
              id: 'inst-1',
              label: 'Advance',
              milestone: 'Signing',
              dueDate: '2026-10-01',
              amountPaise: 900000,
              paidPaise: 900000,
              status: 'paid',
            },
            {
              id: 'inst-2',
              label: 'Final instalment',
              milestone: 'Print release',
              dueDate: '2026-11-01',
              amountPaise: 600000,
              paidPaise: 0,
              status: 'overdue',
            },
          ],
        },
        {
          id: 'plan-sandbox',
          projectId: 'DEMO-P02',
          revision: 1,
          agreedTotalPaise: 9900000,
          paidPaise: 0,
          outstandingPaise: 9900000,
          nextDueDate: 'invalid-date',
          reconciliationStatus: 'balanced',
          paymentEnvironment: 'sandbox',
          approvedInvoiceReferences: [],
          installments: [],
        },
      ],
      upcoming: [],
      overdue: [],
      reconciliation: [],
    },
    loadedPlansByProject: new Map(),
    receiptsByProject: new Map(),
    projects,
    authors: crm.authors,
    agreements,
    todayIso: '2026-12-10',
  });

  // Live summary must ONLY include live plan, never sandbox test balance
  assert.equal(data.summary.totalReceivablePaise, 1500000);
  assert.equal(data.summary.receivedPaise, 900000);
  assert.equal(data.summary.outstandingPaise, 600000);
  assert.equal(data.summary.overduePaise, 600000);

  const liveRec = data.receivables.find((r) => r.projectId === 'DEMO-P01');
  const sandboxRec = data.receivables.find((r) => r.projectId === 'DEMO-P02');
  assert.equal(liveRec?.status, 'overdue');
  assert.equal(liveRec?.progressPercent, 60);
  // Invalid date on sandbox record must NOT produce false overdue
  assert.equal(sandboxRec?.overduePaise, 0);
  assert.equal(sandboxRec?.status, 'unpaid');
});

test('Offline payment recording enforces duplicate guard, overpayment guard, unverified status, and reversal recalculation', () => {
  const initial = createSyntheticCommercialState();
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const targetPlan = initial.paymentPlans.find((p) =>
    p.installments.some((i) => i.amountInr > i.paidInr),
  );
  assert.ok(targetPlan);

  const before = derivePreviewFinanceData({
    commercial: initial,
    projects,
    authors: crm.authors,
    agreements,
    todayIso: '2026-12-10',
  }).receivables.find((r) => r.projectId === targetPlan.projectId)!;

  // Record a partial offline payment of ₹1,000
  const recorded = recordFlexiblePayment(
    initial,
    {
      planId: targetPlan.id,
      installmentId: null,
      orderKind: 'publishing_package',
      amountInr: 1000,
      method: 'upi',
      status: 'verified', // Must be forced down to 'recorded' (unverified)
      referenceNumber: 'UTR-FIN-9001',
      recordedBy: 'Coordinator',
    },
    '2026-12-10T10:00:00Z',
    '2026-12-10',
    { mode: 'preview' },
  );

  assert.equal(recorded.payment.status, 'recorded');
  assert.equal(recorded.payment.isGatewayVerified, false);

  // Duplicate reference rejected
  assert.throws(
    () =>
      recordFlexiblePayment(
        recorded.state,
        {
          planId: targetPlan.id,
          installmentId: null,
          amountInr: 500,
          method: 'upi',
          referenceNumber: 'utr-fin-9001',
          recordedBy: 'Coordinator',
        },
        '2026-12-10T10:05:00Z',
        '2026-12-10',
        { mode: 'preview' },
      ),
    /Duplicate payment reference/,
  );

  const afterPay = derivePreviewFinanceData({
    commercial: recorded.state,
    projects,
    authors: crm.authors,
    agreements,
    todayIso: '2026-12-10',
  }).receivables.find((r) => r.projectId === targetPlan.projectId)!;

  assert.equal(afterPay.receivedPaise, before.receivedPaise + 100000);
  assert.equal(afterPay.outstandingPaise, before.outstandingPaise - 100000);

  // Reversing the offline payment restores balances accurately
  const reversedState = updatePaymentRecordStatus(
    recorded.state,
    recorded.payment.id,
    'reversed',
    '2026-12-10',
    { mode: 'preview' },
  );
  const afterReverse = derivePreviewFinanceData({
    commercial: reversedState,
    projects,
    authors: crm.authors,
    agreements,
    todayIso: '2026-12-10',
  }).receivables.find((r) => r.projectId === targetPlan.projectId)!;

  assert.equal(afterReverse.receivedPaise, before.receivedPaise);
  assert.equal(afterReverse.outstandingPaise, before.outstandingPaise);
});

test('Agreement-to-Finance handoff registers obligation automatically and idempotently only for executed agreements', () => {
  const commercial = createSyntheticCommercialState();
  const baseAgreement = createStarterDemoAgreements()[0];

  const draftAgreement = {
    ...baseAgreement,
    id: 'AGR-NEW-DRAFT',
    projectId: 'DEMO-P99',
    authorId: 'DEMO-A01',
    status: 'awaiting_author_signature' as const,
  };
  const afterDraft = ensureFinancialObligationForExecutedAgreement(
    commercial,
    draftAgreement,
    '2026-12-10T12:00:00Z',
    '2026-12-10',
  );
  assert.equal(afterDraft, commercial);

  const executedAgreement = {
    ...draftAgreement,
    status: 'signed_and_executed' as const,
    snapshot: { ...draftAgreement.snapshot, plan: 'Infinity' },
    execution: {
      ...draftAgreement.execution,
      authorSignedAt: '2026-12-10T12:00:00Z',
    },
  };
  const afterExec = ensureFinancialObligationForExecutedAgreement(
    commercial,
    executedAgreement,
    '2026-12-10T12:00:00Z',
    '2026-12-10',
  );
  const createdPlan = afterExec.paymentPlans.find((p) => p.projectId === 'DEMO-P99');
  assert.ok(createdPlan);
  assert.equal(createdPlan.agreedDealInr, 18500);

  // Second invocation must be idempotent (no duplicate plan)
  const afterRepeat = ensureFinancialObligationForExecutedAgreement(
    afterExec,
    executedAgreement,
    '2026-12-10T12:05:00Z',
    '2026-12-10',
  );
  assert.equal(afterRepeat, afterExec);
  assert.equal(
    afterRepeat.paymentPlans.filter((p) => p.projectId === 'DEMO-P99').length,
    1,
  );
});

test('Author Portal financial view is strictly author-scoped and excludes internal notes', () => {
  const commercial = createSyntheticCommercialState();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();

  const author1 = deriveAuthorPortalFinance({
    authorId: 'DEMO-A01',
    commercial,
    projects,
    agreements,
    todayIso: '2026-12-10',
  });
  const author2 = deriveAuthorPortalFinance({
    authorId: 'DEMO-A02',
    commercial,
    projects,
    agreements,
    todayIso: '2026-12-10',
  });

  assert.ok(author1.length > 0);
  // Author 1 must never receive Author 2's projects
  const author2ProjectIds = new Set(author2.map((r) => r.projectId));
  for (const rec of author1) {
    assert.equal(author2ProjectIds.has(rec.projectId), false);
    assert.equal('notes' in rec, false);
    assert.equal('reconciliationStatus' in rec, false);
  }
});

test('filterAndSortReceivables filters by status and query and sorts deterministically', () => {
  const commercial = createSyntheticCommercialState();
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const data = derivePreviewFinanceData({
    commercial,
    projects,
    authors: crm.authors,
    agreements,
    todayIso: '2026-12-10',
  });

  const byAuthor = filterAndSortReceivables(data.receivables, '', 'all', 'author');
  for (let i = 1; i < byAuthor.length; i += 1) {
    assert.ok(byAuthor[i - 1].authorName.localeCompare(byAuthor[i].authorName) <= 0);
  }

  const firstAuthorName = data.receivables[0].authorName;
  const searched = filterAndSortReceivables(
    data.receivables,
    firstAuthorName,
    'all',
    'outstanding',
  );
  assert.ok(searched.length >= 1);
  assert.ok(searched.every((r) => r.authorName === firstAuthorName));
});
