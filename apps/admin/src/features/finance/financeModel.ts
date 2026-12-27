import type {
  CommercialDashboard,
  CommercialInstallment,
  CommercialPlan,
} from '../../backend/commercialOperations.ts';
import { getAuthoritativePlan } from '../agreements/agreementModel.ts';
import type { AgreementState, DemoAgreement } from '../agreements/agreementModel.ts';
import type { Author } from '../authors/crmModel.ts';
import {
  netPlanTotal,
  saveProjectPaymentPlan,
} from '../commercial/commercialStore.ts';
import { inrToPaise, paiseToInr } from '../commercial/money.ts';
import type {
  CommercialState,
  PaymentInstallment,
  PaymentMethod,
  PaymentRecord,
  PaymentRecordStatus,
  ProjectPaymentPlan,
} from '../commercial/types.ts';
import type { Project } from '../projects/projectModel.ts';

export type FinanceTab = 'receivables' | 'transactions' | 'invoices';

export type ReceivableFilterStatus =
  | 'all'
  | 'unpaid'
  | 'partially_paid'
  | 'overdue'
  | 'paid';

export type ReceivableStatus = Exclude<ReceivableFilterStatus, 'all'>;

export type ReceivableSortKey = 'outstanding' | 'due_date' | 'author' | 'progress';

export const FINANCE_TABS: readonly { id: FinanceTab; label: string }[] = [
  { id: 'receivables', label: 'Receivables' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'invoices', label: 'Invoices' },
] as const;

export const RECEIVABLE_STATUS_LABELS: Record<ReceivableStatus, string> = {
  unpaid: 'Unpaid',
  partially_paid: 'Partially paid',
  overdue: 'Overdue',
  paid: 'Paid',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  online_reference: 'Online reference',
  zoho_payments: 'Zoho Payments',
};

export interface ParsedFinanceHash {
  isFinance: boolean;
  redirectToAgreements: boolean;
  tab: FinanceTab;
  recordProjectId: string;
}

const AGREEMENT_CONSOLIDATED_SLUGS = new Set([
  'requests',
  'quotations',
  'additional-services',
]);

/**
 * Parses both `#/finance/*` and backward-compatible legacy `#/commercial/*` hashes.
 * Consolidates quotations, requests, and additional-services back to Agreements.
 */
export function parseFinanceHash(hash: string): ParsedFinanceHash {
  const raw = hash.replace(/^#\/?/, '');
  const parts = raw.split('/').map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  const root = parts[0] ?? '';
  if (root !== 'finance' && root !== 'commercial') {
    return {
      isFinance: false,
      redirectToAgreements: false,
      tab: 'receivables',
      recordProjectId: '',
    };
  }

  const seg1 = parts[1] ?? '';
  const seg2 = parts[2] ?? '';

  if (root === 'commercial' && AGREEMENT_CONSOLIDATED_SLUGS.has(seg1)) {
    return {
      isFinance: false,
      redirectToAgreements: true,
      tab: 'receivables',
      recordProjectId: '',
    };
  }

  if (seg1 === 'record' && seg2) {
    return {
      isFinance: true,
      redirectToAgreements: false,
      tab: 'receivables',
      recordProjectId: seg2,
    };
  }

  if (seg1 === 'transactions' || seg1 === 'payment-history') {
    return {
      isFinance: true,
      redirectToAgreements: false,
      tab: 'transactions',
      recordProjectId: '',
    };
  }

  if (seg1 === 'invoices') {
    return {
      isFinance: true,
      redirectToAgreements: false,
      tab: 'invoices',
      recordProjectId: '',
    };
  }

  if (
    !seg1 ||
    seg1 === 'receivables' ||
    seg1 === 'overview' ||
    seg1 === 'payment-plans'
  ) {
    return {
      isFinance: true,
      redirectToAgreements: false,
      tab: 'receivables',
      recordProjectId: '',
    };
  }

  // Deep link `#/finance/<projectId>` opens the dedicated individual financial record
  return {
    isFinance: true,
    redirectToAgreements: false,
    tab: 'receivables',
    recordProjectId: seg1,
  };
}

export function buildFinanceTabHash(tab: FinanceTab): string {
  return tab === 'receivables' ? '#/finance' : `#/finance/${tab}`;
}

export function buildFinanceRecordHash(projectId: string): string {
  return `#/finance/record/${encodeURIComponent(projectId)}`;
}

export function formatInrPaise(paise: number): string {
  const rupees = paiseToInr(Math.round(paise));
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatInrRupees(amount: number): string {
  return formatInrPaise(inrToPaise(Number.isFinite(amount) ? amount : 0));
}

export function formatMethodLabel(method: string): string {
  const key = method.toLowerCase();
  return PAYMENT_METHOD_LABELS[key] ?? method.replace(/_/g, ' ');
}

export interface FinanceScheduleItem {
  id: string;
  label: string;
  milestone: string;
  dueDate: string;
  amountPaise: number;
  paidPaise: number;
  outstandingPaise: number;
  status: 'paid' | 'partial' | 'overdue' | 'pending';
}

export interface FinanceTransactionRow {
  id: string;
  projectId: string;
  planId: string;
  authorId: string;
  authorName: string;
  bookTitle: string;
  agreementRef: string;
  date: string;
  reference: string;
  receiptNumber: string;
  zohoInvoiceRef: string;
  method: PaymentMethod | string;
  amountPaise: number;
  status: PaymentRecordStatus | string;
  isGatewayVerified: boolean;
  syntheticReference: boolean;
  installmentId: string | null;
  notes: string;
}

export interface FinanceInvoiceRow {
  id: string;
  invoiceNumber: string;
  projectId: string;
  authorId: string;
  authorName: string;
  linkedReference: string;
  linkedKind: 'Publishing agreement' | 'Author copy order';
  bookTitle: string;
  invoiceDate: string;
  totalPaise: number;
  receivedPaise: number;
  outstandingPaise: number;
  status: 'Issued' | 'Paid' | 'Partially paid' | 'Pending sync' | 'Review recorded';
  hasZohoReference: boolean;
  receiptNumbers: string[];
}

export interface FinanceReceivableRecord {
  projectId: string;
  planId: string;
  authorId: string;
  authorName: string;
  bookTitle: string;
  agreementId: string | null;
  agreementRef: string;
  agreementExecuted: boolean;
  coordinator: string;
  agreedPaise: number;
  receivedPaise: number;
  outstandingPaise: number;
  overduePaise: number;
  progressPercent: number;
  nextDueDate: string | null;
  status: ReceivableStatus;
  reconciliationStatus: string;
  paymentEnvironment: 'live' | 'sandbox' | 'preview';
  revision: number | null;
  installments: FinanceScheduleItem[];
  approvedInvoiceReferences: string[];
  transactions: FinanceTransactionRow[];
  receiptNumbers: string[];
}

export interface FinanceSummaryStrip {
  currency: 'INR';
  totalReceivablePaise: number;
  receivedPaise: number;
  outstandingPaise: number;
  overduePaise: number;
  recordCount: number;
  countsByStatus: Record<ReceivableStatus, number>;
}

export interface FinanceWorkspaceData {
  summary: FinanceSummaryStrip;
  receivables: FinanceReceivableRecord[];
  transactions: FinanceTransactionRow[];
  invoices: FinanceInvoiceRow[];
}

function isValidIsoDate(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function deriveScheduleItemStatus(
  amountPaise: number,
  paidPaise: number,
  dueDate: string,
  todayIso: string,
): FinanceScheduleItem['status'] {
  const outstanding = Math.max(0, amountPaise - paidPaise);
  if (outstanding === 0 && amountPaise > 0) return 'paid';
  if (isValidIsoDate(dueDate) && dueDate < todayIso) return 'overdue';
  if (paidPaise > 0) return 'partial';
  return 'pending';
}

function deriveReceivableStatus(
  agreedPaise: number,
  receivedPaise: number,
  outstandingPaise: number,
  overduePaise: number,
): ReceivableStatus {
  if (agreedPaise > 0 && outstandingPaise === 0) return 'paid';
  if (overduePaise > 0 && outstandingPaise > 0) return 'overdue';
  if (receivedPaise > 0 && outstandingPaise > 0) return 'partially_paid';
  return 'unpaid';
}

function computeProgressPercent(agreedPaise: number, receivedPaise: number): number {
  if (agreedPaise <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((receivedPaise / agreedPaise) * 100)));
}

function findMatchingAgreement(
  agreements: readonly DemoAgreement[],
  projectId: string,
): DemoAgreement | undefined {
  return agreements.find((ag) => ag.projectId === projectId);
}

function normalizePreviewInstallment(
  inst: PaymentInstallment,
  todayIso: string,
): FinanceScheduleItem {
  const amountPaise = inrToPaise(inst.amountInr);
  const paidPaise = Math.min(amountPaise, inrToPaise(inst.paidInr));
  const outstandingPaise = Math.max(0, amountPaise - paidPaise);
  return {
    id: inst.id,
    label: inst.label,
    milestone: inst.milestone,
    dueDate: inst.dueDate,
    amountPaise,
    paidPaise,
    outstandingPaise,
    status: deriveScheduleItemStatus(amountPaise, paidPaise, inst.dueDate, todayIso),
  };
}

function normalizeConnectedInstallment(
  inst: CommercialInstallment,
  todayIso: string,
): FinanceScheduleItem {
  const amountPaise = Math.max(0, Math.round(inst.amountPaise));
  const paidPaise = Math.min(amountPaise, Math.max(0, Math.round(inst.paidPaise)));
  const outstandingPaise = Math.max(0, amountPaise - paidPaise);
  return {
    id: inst.id,
    label: inst.label,
    milestone: inst.milestone,
    dueDate: inst.dueDate,
    amountPaise,
    paidPaise,
    outstandingPaise,
    status: deriveScheduleItemStatus(amountPaise, paidPaise, inst.dueDate, todayIso),
  };
}

function deriveNextDueDate(items: readonly FinanceScheduleItem[]): string | null {
  let earliest: string | null = null;
  for (const item of items) {
    if (item.outstandingPaise <= 0) continue;
    if (!isValidIsoDate(item.dueDate)) continue;
    if (!earliest || item.dueDate < earliest) {
      earliest = item.dueDate;
    }
  }
  return earliest;
}

function deriveOverduePaise(
  items: readonly FinanceScheduleItem[],
  todayIso: string,
): number {
  let overdue = 0;
  for (const item of items) {
    if (item.outstandingPaise <= 0) continue;
    if (isValidIsoDate(item.dueDate) && item.dueDate < todayIso) {
      overdue += item.outstandingPaise;
    }
  }
  return overdue;
}

function buildSummaryFromReceivables(
  receivables: readonly FinanceReceivableRecord[],
): FinanceSummaryStrip {
  let totalReceivablePaise = 0;
  let receivedPaise = 0;
  let outstandingPaise = 0;
  let overduePaise = 0;
  const countsByStatus: Record<ReceivableStatus, number> = {
    unpaid: 0,
    partially_paid: 0,
    overdue: 0,
    paid: 0,
  };

  for (const rec of receivables) {
    countsByStatus[rec.status] += 1;
    // Exclude sandbox test ledgers from live receivable totals so real accounting never mixes with test data
    if (rec.paymentEnvironment === 'sandbox') continue;
    totalReceivablePaise += rec.agreedPaise;
    receivedPaise += rec.receivedPaise;
    outstandingPaise += rec.outstandingPaise;
    overduePaise += rec.overduePaise;
  }

  return {
    currency: 'INR',
    totalReceivablePaise,
    receivedPaise,
    outstandingPaise,
    overduePaise,
    recordCount: receivables.length,
    countsByStatus,
  };
}

/**
 * Derives the unified Finance workspace state for preview/local mode from authoritative
 * publishing payment plans, publishing payments, and executed agreements.
 * Strictly separates publishing fee receivables from author copy orders and royalties.
 */
export function derivePreviewFinanceData(input: {
  commercial: CommercialState;
  projects: readonly Project[];
  authors: readonly Author[];
  agreements: readonly DemoAgreement[];
  todayIso: string;
}): FinanceWorkspaceData {
  const { commercial, projects, authors, agreements, todayIso } = input;
  const authorById = new Map(authors.map((a) => [a.id, a]));
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const requestByProjectId = new Map(
    commercial.requests
      .filter((r) => Boolean(r.projectId))
      .map((r) => [r.projectId as string, r]),
  );

  const publishingPayments = commercial.payments.filter(
    (p) => p.orderKind === 'publishing_package',
  );

  const transactionRows: FinanceTransactionRow[] = publishingPayments
    .map((pay) => {
      const project = projectById.get(pay.projectId);
      const author = authorById.get(pay.authorId);
      const ag = findMatchingAgreement(agreements, pay.projectId);
      const req = requestByProjectId.get(pay.projectId);
      const amountPaise =
        typeof pay.amountPaise === 'number' ? pay.amountPaise : inrToPaise(pay.amountInr);
      return {
        id: pay.id,
        projectId: pay.projectId,
        planId: pay.planId,
        authorId: pay.authorId,
        authorName: author?.name ?? req?.authorName ?? pay.authorId,
        bookTitle: project?.title ?? req?.bookTitle ?? pay.projectId,
        agreementRef: ag?.id ?? req?.id ?? pay.projectId,
        date: pay.recordedAt.slice(0, 10),
        reference: pay.referenceNumber || pay.receiptNumber,
        receiptNumber: pay.receiptNumber,
        zohoInvoiceRef: pay.zohoInvoiceRef,
        method: pay.method,
        amountPaise,
        status: pay.status,
        isGatewayVerified: pay.isGatewayVerified,
        syntheticReference: pay.syntheticReference !== false,
        installmentId: pay.installmentId,
        notes: pay.notes,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const txByProject = new Map<string, FinanceTransactionRow[]>();
  for (const tx of transactionRows) {
    const list = txByProject.get(tx.projectId) ?? [];
    list.push(tx);
    txByProject.set(tx.projectId, list);
  }

  const receivables: FinanceReceivableRecord[] = commercial.paymentPlans.map((plan) => {
    const project = projectById.get(plan.projectId);
    const author = authorById.get(plan.authorId);
    const ag = findMatchingAgreement(agreements, plan.projectId);
    const req = requestByProjectId.get(plan.projectId);

    const installments = plan.installments.map((inst) =>
      normalizePreviewInstallment(inst, todayIso),
    );
    const agreedPaise = inrToPaise(netPlanTotal(plan));
    const receivedPaise = installments.reduce((sum, item) => sum + item.paidPaise, 0);
    const outstandingPaise = Math.max(0, agreedPaise - receivedPaise);
    const overduePaise = deriveOverduePaise(installments, todayIso);
    const nextDueDate = deriveNextDueDate(installments);
    const status = deriveReceivableStatus(
      agreedPaise,
      receivedPaise,
      outstandingPaise,
      overduePaise,
    );
    const transactions = txByProject.get(plan.projectId) ?? [];
    const invoiceRefs = Array.from(
      new Set(transactions.map((t) => t.zohoInvoiceRef).filter(Boolean)),
    );
    const receiptNumbers = Array.from(
      new Set(transactions.map((t) => t.receiptNumber).filter(Boolean)),
    );

    return {
      projectId: plan.projectId,
      planId: plan.id,
      authorId: plan.authorId,
      authorName: author?.name ?? req?.authorName ?? plan.authorId,
      bookTitle: project?.title ?? req?.bookTitle ?? plan.projectId,
      agreementId: ag?.id ?? null,
      agreementRef: ag?.id ?? req?.id ?? plan.projectId,
      agreementExecuted: Boolean(ag?.status === 'signed_and_executed' || req?.agreementExecuted),
      coordinator: plan.coordinator,
      agreedPaise,
      receivedPaise,
      outstandingPaise,
      overduePaise,
      progressPercent: computeProgressPercent(agreedPaise, receivedPaise),
      nextDueDate,
      status,
      reconciliationStatus: plan.reconciliationStatus,
      paymentEnvironment: 'preview',
      revision: null,
      installments,
      approvedInvoiceReferences: invoiceRefs,
      transactions,
      receiptNumbers,
    };
  });

  // Invoices directory: publishing agreement invoices from receivables/payments (read-only Zoho Books refs)
  const invoices: FinanceInvoiceRow[] = receivables.map((rec) => {
    const primaryInvoiceRef = rec.approvedInvoiceReferences[0] ?? '';
    const latestTxDate = rec.transactions[0]?.date ?? rec.installments[0]?.dueDate ?? todayIso;
    const status: FinanceInvoiceRow['status'] = !primaryInvoiceRef
      ? 'Pending sync'
      : rec.outstandingPaise === 0
        ? 'Paid'
        : rec.receivedPaise > 0
          ? 'Partially paid'
          : 'Issued';
    return {
      id: `inv:${rec.projectId}`,
      invoiceNumber: primaryInvoiceRef || 'No invoice reference',
      projectId: rec.projectId,
      authorId: rec.authorId,
      authorName: rec.authorName,
      linkedReference: rec.agreementRef,
      linkedKind: 'Publishing agreement',
      bookTitle: rec.bookTitle,
      invoiceDate: latestTxDate,
      totalPaise: rec.agreedPaise,
      receivedPaise: rec.receivedPaise,
      outstandingPaise: rec.outstandingPaise,
      status,
      hasZohoReference: Boolean(primaryInvoiceRef),
      receiptNumbers: rec.receiptNumbers,
    };
  });

  // Also include linked Zoho Books references for paid author copy orders (clearly labeled, never aggregated into publishing totals)
  for (const order of commercial.copyOrders) {
    if (order.finalTotalInr <= 0 && !order.invoiceRef) continue;
    const totalPaise = inrToPaise(order.finalTotalInr);
    const isPaid = order.paymentStatus === 'verified' || order.paymentStatus === 'recorded';
    const receivedPaise = isPaid ? totalPaise : 0;
    const outstandingPaise = Math.max(0, totalPaise - receivedPaise);
    const project = projectById.get(order.projectId);
    const author = authorById.get(order.authorId);
    invoices.push({
      id: `copy-inv:${order.id}`,
      invoiceNumber: order.invoiceRef || 'No invoice reference',
      projectId: order.projectId,
      authorId: order.authorId,
      authorName: author?.name ?? order.authorId,
      linkedReference: order.id,
      linkedKind: 'Author copy order',
      bookTitle: project?.title ?? order.projectId,
      invoiceDate: order.createdAt.slice(0, 10),
      totalPaise,
      receivedPaise,
      outstandingPaise,
      status: !order.invoiceRef
        ? 'Pending sync'
        : outstandingPaise === 0
          ? 'Paid'
          : 'Issued',
      hasZohoReference: Boolean(order.invoiceRef),
      receiptNumbers: [],
    });
  }

  return {
    summary: buildSummaryFromReceivables(receivables),
    receivables,
    transactions: transactionRows,
    invoices,
  };
}

/**
 * Derives the unified Finance workspace state for connected mode from the canonical
 * CommercialDashboard backend payload and loaded project receipts.
 */
export function deriveConnectedFinanceData(input: {
  dashboard: CommercialDashboard | null;
  loadedPlansByProject: ReadonlyMap<string, CommercialPlan>;
  receiptsByProject: ReadonlyMap<
    string,
    readonly { id: string; method: string; status: string; amountPaise: number; recordedAt: string }[]
  >;
  projects: readonly Project[];
  authors: readonly Author[];
  agreements: readonly DemoAgreement[];
  todayIso: string;
}): FinanceWorkspaceData {
  const {
    dashboard,
    loadedPlansByProject,
    receiptsByProject,
    projects,
    authors,
    agreements,
    todayIso,
  } = input;

  const authorById = new Map(authors.map((a) => [a.id, a]));
  const projectById = new Map(projects.map((p) => [p.id, p]));

  // Deduplicate canonical plans returned across dashboard queues + individually refreshed plans
  const planMap = new Map<string, CommercialPlan>();
  if (dashboard) {
    for (const queue of [
      dashboard.dues,
      dashboard.upcoming,
      dashboard.overdue,
      dashboard.reconciliation,
    ]) {
      for (const plan of queue) {
        planMap.set(plan.projectId, plan);
      }
    }
  }
  for (const [projectId, plan] of loadedPlansByProject.entries()) {
    planMap.set(projectId, plan);
  }

  const allTransactions: FinanceTransactionRow[] = [];
  const receivables: FinanceReceivableRecord[] = [];

  for (const plan of planMap.values()) {
    const project = projectById.get(plan.projectId);
    const authorId = project?.authorId ?? '';
    const author = authorById.get(authorId);
    const ag = findMatchingAgreement(agreements, plan.projectId);
    const installments = (plan.installments ?? []).map((inst) =>
      normalizeConnectedInstallment(inst, todayIso),
    );
    const agreedPaise = Math.max(0, Math.round(plan.agreedTotalPaise));
    const receivedPaise = Math.max(0, Math.round(plan.paidPaise));
    const outstandingPaise = Math.max(0, Math.round(plan.outstandingPaise));
    const overduePaise =
      installments.length > 0
        ? deriveOverduePaise(installments, todayIso)
        : isValidIsoDate(plan.nextDueDate) && plan.nextDueDate < todayIso
          ? outstandingPaise
          : 0;
    const nextDueDate =
      installments.length > 0 ? deriveNextDueDate(installments) : plan.nextDueDate;
    const status = deriveReceivableStatus(
      agreedPaise,
      receivedPaise,
      outstandingPaise,
      overduePaise,
    );

    const projectReceipts = receiptsByProject.get(plan.projectId) ?? [];
    const txRows: FinanceTransactionRow[] = projectReceipts.map((r) => ({
      id: r.id,
      projectId: plan.projectId,
      planId: plan.id,
      authorId,
      authorName: author?.name ?? authorId ?? 'Author',
      bookTitle: project?.title ?? plan.projectId,
      agreementRef: ag?.id ?? plan.projectId,
      date: (r.recordedAt ?? '').slice(0, 10),
      reference: r.id,
      receiptNumber: r.id,
      zohoInvoiceRef: plan.approvedInvoiceReferences?.[0] ?? '',
      method: r.method,
      amountPaise: Math.max(0, Math.round(r.amountPaise)),
      status: r.status,
      isGatewayVerified: r.status === 'verified',
      syntheticReference: plan.paymentEnvironment === 'sandbox',
      installmentId: null,
      notes: '',
    }));

    allTransactions.push(...txRows);

    receivables.push({
      projectId: plan.projectId,
      planId: plan.id,
      authorId,
      authorName: author?.name ?? (authorId || 'Author'),
      bookTitle: project?.title ?? plan.projectId,
      agreementId: ag?.id ?? null,
      agreementRef: ag?.id ?? plan.projectId,
      agreementExecuted: ag?.status === 'signed_and_executed',
      coordinator: '',
      agreedPaise,
      receivedPaise,
      outstandingPaise,
      overduePaise,
      progressPercent: computeProgressPercent(agreedPaise, receivedPaise),
      nextDueDate,
      status,
      reconciliationStatus: plan.reconciliationStatus,
      paymentEnvironment: plan.paymentEnvironment === 'sandbox' ? 'sandbox' : 'live',
      revision: plan.revision,
      installments,
      approvedInvoiceReferences: plan.approvedInvoiceReferences ?? [],
      transactions: txRows,
      receiptNumbers: txRows.map((t) => t.receiptNumber),
    });
  }

  allTransactions.sort((a, b) => b.date.localeCompare(a.date));

  const invoices: FinanceInvoiceRow[] = receivables.map((rec) => {
    const primaryRef = rec.approvedInvoiceReferences[0] ?? '';
    const status: FinanceInvoiceRow['status'] = !primaryRef
      ? 'Pending sync'
      : rec.outstandingPaise === 0
        ? 'Paid'
        : rec.receivedPaise > 0
          ? 'Partially paid'
          : 'Issued';
    return {
      id: `inv:${rec.projectId}`,
      invoiceNumber: primaryRef || 'No invoice reference',
      projectId: rec.projectId,
      authorId: rec.authorId,
      authorName: rec.authorName,
      linkedReference: rec.agreementRef,
      linkedKind: 'Publishing agreement',
      bookTitle: rec.bookTitle,
      invoiceDate: rec.transactions[0]?.date ?? rec.nextDueDate ?? todayIso,
      totalPaise: rec.agreedPaise,
      receivedPaise: rec.receivedPaise,
      outstandingPaise: rec.outstandingPaise,
      status,
      hasZohoReference: Boolean(primaryRef),
      receiptNumbers: rec.receiptNumbers,
    };
  });

  return {
    summary: buildSummaryFromReceivables(receivables),
    receivables,
    transactions: allTransactions,
    invoices,
  };
}

/**
 * Filters and sorts receivable records deterministically.
 */
export function filterAndSortReceivables(
  records: readonly FinanceReceivableRecord[],
  query: string,
  statusFilter: ReceivableFilterStatus,
  sortBy: ReceivableSortKey,
): FinanceReceivableRecord[] {
  const q = query.trim().toLowerCase();
  const filtered = records.filter((rec) => {
    if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
    if (!q) return true;
    return [
      rec.authorName,
      rec.bookTitle,
      rec.agreementRef,
      rec.projectId,
      RECEIVABLE_STATUS_LABELS[rec.status],
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'author') {
      return a.authorName.localeCompare(b.authorName);
    }
    if (sortBy === 'progress') {
      return b.progressPercent - a.progressPercent;
    }
    if (sortBy === 'due_date') {
      const da = a.nextDueDate ?? '9999-99-99';
      const db = b.nextDueDate ?? '9999-99-99';
      return da.localeCompare(db);
    }
    // Default: overdue first, then highest outstanding descending
    if (a.overduePaise !== b.overduePaise) return b.overduePaise - a.overduePaise;
    return b.outstandingPaise - a.outstandingPaise;
  });
}

/**
 * Idempotent Agreement-to-Finance handoff helper (preview mode).
 * Registers a financial obligation when an agreement is executed if no payment plan exists yet,
 * preventing duplicate financial records and avoiding manual re-entry of agreed terms.
 */
export function ensureFinancialObligationForExecutedAgreement(
  commercial: CommercialState,
  agreement: DemoAgreement,
  atIso: string,
  todayIso: string,
): CommercialState {
  if (agreement.status !== 'signed_and_executed') return commercial;
  const alreadyExists = commercial.paymentPlans.some(
    (p) => p.projectId === agreement.projectId,
  );
  if (alreadyExists) return commercial;

  const matchedRequest = commercial.requests.find(
    (r) => r.projectId === agreement.projectId,
  );
  const agreedInr =
    matchedRequest?.planTerms.agreedTotalInr ??
    getAuthoritativePlan(agreement.snapshot.plan).basePriceInr;
  if (!Number.isFinite(agreedInr) || agreedInr <= 0) return commercial;

  const dueDate =
    agreement.execution?.authorSignedAt?.slice(0, 10) ||
    (isValidIsoDate(todayIso) ? todayIso : '2026-12-10');

  return saveProjectPaymentPlan(
    commercial,
    {
      projectId: agreement.projectId,
      authorId: agreement.authorId,
      mode: 'full',
      agreedDealInr: agreedInr,
      additionalChargesInr: 0,
      approvedDiscountInr: 0,
      installments: [
        {
          label: 'Publishing fee',
          milestone: 'Agreement executed',
          amountInr: agreedInr,
          dueDate,
        },
      ],
      coordinator: 'Publishing Desk',
    },
    atIso,
    todayIso,
    { mode: 'preview' },
  );
}

/**
 * Strictly author-scoped financial view for Author Portal synchronization.
 * Never exposes internal accounting notes, reconciliation exceptions, or other authors' records.
 */
export interface AuthorPortalFinanceRecord {
  projectId: string;
  bookTitle: string;
  agreementRef: string;
  agreedPaise: number;
  receivedPaise: number;
  outstandingPaise: number;
  progressPercent: number;
  status: ReceivableStatus;
  installments: readonly {
    id: string;
    label: string;
    dueDate: string;
    amountPaise: number;
    paidPaise: number;
    status: FinanceScheduleItem['status'];
  }[];
  invoiceReferences: readonly string[];
  receiptNumbers: readonly string[];
}

export function deriveAuthorPortalFinance(input: {
  authorId: string;
  commercial: CommercialState;
  projects: readonly Project[];
  agreements: readonly DemoAgreement[];
  todayIso: string;
}): AuthorPortalFinanceRecord[] {
  const { authorId, commercial, projects, agreements, todayIso } = input;
  if (!authorId) return [];

  const ownedProjectIds = new Set(
    projects.filter((p) => p.authorId === authorId).map((p) => p.id),
  );
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const ownedPlans: ProjectPaymentPlan[] = commercial.paymentPlans.filter(
    (plan) => plan.authorId === authorId && (ownedProjectIds.size === 0 || ownedProjectIds.has(plan.projectId)),
  );

  return ownedPlans.map((plan) => {
    const project = projectById.get(plan.projectId);
    const ag = agreements.find(
      (a) => a.projectId === plan.projectId && a.authorId === authorId,
    );
    const installments = plan.installments.map((inst) =>
      normalizePreviewInstallment(inst, todayIso),
    );
    const agreedPaise = inrToPaise(netPlanTotal(plan));
    const receivedPaise = installments.reduce((s, i) => s + i.paidPaise, 0);
    const outstandingPaise = Math.max(0, agreedPaise - receivedPaise);
    const overduePaise = deriveOverduePaise(installments, todayIso);

    const ownedPayments: PaymentRecord[] = commercial.payments.filter(
      (p) =>
        p.projectId === plan.projectId &&
        p.authorId === authorId &&
        p.orderKind === 'publishing_package' &&
        (p.status === 'recorded' || p.status === 'verified'),
    );

    const invoiceReferences = Array.from(
      new Set(ownedPayments.map((p) => p.zohoInvoiceRef).filter(Boolean)),
    );
    const receiptNumbers = Array.from(
      new Set(ownedPayments.map((p) => p.receiptNumber).filter(Boolean)),
    );

    return {
      projectId: plan.projectId,
      bookTitle: project?.title ?? plan.projectId,
      agreementRef: ag?.id ?? plan.projectId,
      agreedPaise,
      receivedPaise,
      outstandingPaise,
      progressPercent: computeProgressPercent(agreedPaise, receivedPaise),
      status: deriveReceivableStatus(
        agreedPaise,
        receivedPaise,
        outstandingPaise,
        overduePaise,
      ),
      installments: installments.map((inst) => ({
        id: inst.id,
        label: inst.label,
        dueDate: inst.dueDate,
        amountPaise: inst.amountPaise,
        paidPaise: inst.paidPaise,
        status: inst.status,
      })),
      invoiceReferences,
      receiptNumbers,
    };
  });
}
