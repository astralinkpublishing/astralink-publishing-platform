import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  BookCheck,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  Search,
  Settings2,
  TrendingUp,
} from 'lucide-react';
import { money } from '../../domain/workspace';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import type { AgreementState } from '../agreements/agreementModel';
import type { Author } from '../authors/crmModel';
import type { PlanCatalogConfig, PlanGstMode } from '../plans/planCatalogModel';
import { computePlanTaxBreakdown } from '../plans/planCatalogModel';
import type { Project } from '../projects/projectModel';
import { CHANNEL_DISPLAY_NAMES, formatPeriodLabel } from '../royalties/royaltyModel';
import type { RoyaltyState } from '../royalties/royaltyModel';
import {
  deriveStatementFinancialSplit,
  resolveBookDisplayPlan,
} from '../royalties/royaltySplitAndExport';
import type { BookRoyaltyConfigMap } from '../royalties/royaltySplitAndExport';
import {
  deriveReceivableBookRows,
  downloadFinanceReportFile,
  isBookCountedAsPublished,
  paymentMethodDisplayLabel,
} from './financeBillingModel';
import type {
  FinanceGstInvoiceRecord,
  FinanceInvoiceSettings,
  FinanceLedgerPayload,
  PaymentChannelMethod,
} from './financeBillingModel';
import { downloadGstInvoicePdf } from './gstInvoicePdf';
import { Button, Dialog, EmptyState, Input, Select, Status } from '@/design-system';
import { cn } from '@/lib/utils';

export type FinanceTopTab = 'receivables' | 'transactions' | 'invoices' | 'other-income';

export interface FinanceHubWorkspaceProps {
  activeTab: FinanceTopTab;
  onSelectTab: (tab: FinanceTopTab) => void;
  projects: readonly Project[];
  authors: readonly Author[];
  agreements: AgreementState;
  royalties: RoyaltyState;
  royaltyBookConfigs?: BookRoyaltyConfigMap;
  planCatalog: PlanCatalogConfig;
  ledger: FinanceLedgerPayload;
  onSaveInvoiceSettings: (next: FinanceInvoiceSettings) => Promise<void> | void;
  onRecordOfflinePayment: (input: {
    projectId: string;
    amountPaise: number;
    packageAgreedPaise?: number;
    method: PaymentChannelMethod;
    referenceId: string;
    paidAt: string;
    buyerGstin?: string;
    notes?: string;
  }) => Promise<FinanceGstInvoiceRecord | void>;
  onAddMiscOtherIncome: (input: {
    title: string;
    category: string;
    amountPaise: number;
    receivedDate: string;
    reference?: string;
  }) => Promise<void> | void;
  onOpenProjectFinanceRecord?: (projectId: string) => void;
}

export default function FinanceHubWorkspace({
  activeTab,
  onSelectTab,
  projects,
  authors,
  agreements,
  royalties,
  royaltyBookConfigs = {},
  planCatalog,
  ledger,
  onSaveInvoiceSettings,
  onRecordOfflinePayment,
  onAddMiscOtherIncome,
  onOpenProjectFinanceRecord,
}: FinanceHubWorkspaceProps) {
  const todayIso = useMemo(
    () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10),
    [],
  );

  const [query, setQuery] = useState('');
  const [bookScope, setBookScope] = useState<'all' | 'published' | 'pending_due' | 'settled'>('all');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busyPdfId, setBusyPdfId] = useState('');

  const [setupOpen, setSetupOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<FinanceInvoiceSettings>(ledger.settings);
  const [savingSetup, setSavingSetup] = useState(false);

  const [payOpen, setPayOpen] = useState(false);
  const [payProjectId, setPayProjectId] = useState(projects[0]?.id ?? '');
  const [payAgreedRupees, setPayAgreedRupees] = useState('');
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentChannelMethod>('upi_transfer');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(todayIso);
  const [payBuyerGstin, setPayBuyerGstin] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const [miscOpen, setMiscOpen] = useState(false);
  const [miscTitle, setMiscTitle] = useState('');
  const [miscCat, setMiscCat] = useState('Distribution / Service Fee');
  const [miscRupees, setMiscRupees] = useState('');
  const [miscDate, setMiscDate] = useState(todayIso);
  const [miscRef, setMiscRef] = useState('');
  const [savingMisc, setSavingMisc] = useState(false);

  const authorNameById = useMemo(
    () => new Map(authors.map((a) => [a.id, a.name || a.id])),
    [authors],
  );

  const planGstLookup = useMemo(() => {
    const out: Record<string, { gstMode: PlanGstMode; payableTotalPaise: number }> = {};
    for (const p of planCatalog.plans) {
      const tax = computePlanTaxBreakdown(p.enteredPricePaise, p.gstMode);
      out[p.planName.toLowerCase()] = {
        gstMode: p.gstMode,
        payableTotalPaise: tax.payableTotalPaise,
      };
      out[p.planId.toLowerCase()] = {
        gstMode: p.gstMode,
        payableTotalPaise: tax.payableTotalPaise,
      };
    }
    return out;
  }, [planCatalog.plans]);

  const receivableRows = useMemo(
    () =>
      deriveReceivableBookRows({
        projects,
        authors,
        agreements,
        transactions: ledger.transactions,
        defaultGstMode: ledger.settings.defaultGstMode,
        planGstByPlanName: planGstLookup,
        packageOverridesPaise: ledger.packageOverridesPaise,
      }),
    [
      projects,
      authors,
      agreements,
      ledger.transactions,
      ledger.settings.defaultGstMode,
      planGstLookup,
      ledger.packageOverridesPaise,
    ],
  );

  const royaltyShareRows = useMemo(() => {
    return royalties.statements
      .filter((s) => s.publishedToAuthor === true)
      .map((s) => {
        const split = deriveStatementFinancialSplit(s, royaltyBookConfigs);
        return {
          statement: s,
          split,
          authorName: authorNameById.get(s.authorId) ?? s.authorId,
          planLabel: resolveBookDisplayPlan({
            projectId: s.projectId,
            fallbackPlan: s.plan,
            bookConfigs: royaltyBookConfigs,
          }),
        };
      })
      .sort((a, b) => b.statement.period.localeCompare(a.statement.period));
  }, [royalties.statements, royaltyBookConfigs, authorNameById]);

  const kpis = useMemo(() => {
    const publishedBooksCount = projects.filter(isBookCountedAsPublished).length;
    const packageCollectedPaise = ledger.transactions.reduce((s, t) => s + t.amountPaise, 0);
    const pendingDuesPaise = receivableRows.reduce((s, r) => s + r.remainingDuePaise, 0);
    const royaltyPublisherSharePaise = royaltyShareRows.reduce(
      (s, r) => s + r.split.publisherIncomePaise,
      0,
    );
    const miscIncomePaise = ledger.miscOtherIncome.reduce((s, m) => s + m.amountPaise, 0);
    return {
      publishedBooksCount,
      totalBooksCount: projects.length,
      packageCollectedPaise,
      pendingDuesPaise,
      royaltyPublisherSharePaise,
      miscIncomePaise,
      totalOtherIncomePaise: royaltyPublisherSharePaise + miscIncomePaise,
    };
  }, [projects, ledger.transactions, receivableRows, royaltyShareRows, ledger.miscOtherIncome]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return receivableRows.filter((r) => {
      if (bookScope === 'published' && !r.isPublished) return false;
      if (bookScope === 'pending_due' && r.remainingDuePaise <= 0) return false;
      if (bookScope === 'settled' && r.paymentStatus !== 'paid') return false;
      if (!q) return true;
      return `${r.bookTitle} ${r.authorName} ${r.authorId} ${r.projectId} ${r.planName}`
        .toLowerCase()
        .includes(q);
    });
  }, [receivableRows, bookScope, query]);

  const filteredTransactions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...ledger.transactions]
      .filter((t) => {
        if (!q) return true;
        return `${t.bookTitle} ${t.authorName} ${t.referenceId} ${t.invoiceNumber}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  }, [ledger.transactions, query]);

  const filteredInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...ledger.invoices]
      .filter((inv) => {
        if (!q) return true;
        return `${inv.invoiceNumber} ${inv.bookTitle} ${inv.authorName} ${inv.buyerState} ${inv.paymentReference}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }, [ledger.invoices, query]);

  function openOfflinePaymentModal(targetProjectId?: string) {
    const pid = targetProjectId || receivableRows[0]?.projectId || projects[0]?.id || '';
    const hit = receivableRows.find((r) => r.projectId === pid);
    setPayProjectId(pid);
    setPayAgreedRupees(
      hit && hit.agreedTotalPaise > 0 ? String(Math.round(hit.agreedTotalPaise / 100)) : '',
    );
    setPayAmountRupees(
      hit && hit.remainingDuePaise > 0 ? String(Math.round(hit.remainingDuePaise / 100)) : '',
    );
    setPayRef('');
    setPayBuyerGstin('');
    setPayNotes('');
    setPayDate(todayIso);
    setPayOpen(true);
  }

  async function handleSaveSetup(e: FormEvent) {
    e.preventDefault();
    setSavingSetup(true);
    setError('');
    try {
      await onSaveInvoiceSettings({
        ...settingsDraft,
        gstin: settingsDraft.gstin.trim().toUpperCase(),
        updatedAt: new Date().toISOString(),
      });
      setSetupOpen(false);
      setNotice('Invoice & GST configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save invoice settings.');
    } finally {
      setSavingSetup(false);
    }
  }

  async function handleConfirmOfflinePayment(e: FormEvent) {
    e.preventDefault();
    const amountPaise = Math.round((Number(payAmountRupees) || 0) * 100);
    const agreedPaise = Math.round((Number(payAgreedRupees) || 0) * 100);
    if (!payProjectId || amountPaise <= 0 || !payRef.trim()) return;
    setSavingPay(true);
    setError('');
    try {
      const inv = await onRecordOfflinePayment({
        projectId: payProjectId,
        amountPaise,
        packageAgreedPaise: agreedPaise > 0 ? agreedPaise : undefined,
        method: payMethod,
        referenceId: payRef.trim(),
        paidAt: payDate || todayIso,
        buyerGstin: payBuyerGstin.trim().toUpperCase() || undefined,
        notes: payNotes.trim() || undefined,
      });
      setPayOpen(false);
      setNotice(
        inv
          ? `Payment recorded and ${inv.invoiceNumber} generated.`
          : 'Offline payment recorded and invoice generated.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSavingPay(false);
    }
  }

  async function handleAddMiscSubmit(e: FormEvent) {
    e.preventDefault();
    const amountPaise = Math.round((Number(miscRupees) || 0) * 100);
    if (!miscTitle.trim() || amountPaise <= 0) return;
    setSavingMisc(true);
    try {
      await onAddMiscOtherIncome({
        title: miscTitle.trim(),
        category: miscCat.trim() || 'Other Income',
        amountPaise,
        receivedDate: miscDate || todayIso,
        reference: miscRef.trim() || undefined,
      });
      setMiscOpen(false);
      setMiscTitle('');
      setMiscRupees('');
      setMiscRef('');
      setNotice('Other income entry added.');
    } finally {
      setSavingMisc(false);
    }
  }

  function exportReceivablesBooks(format: 'excel' | 'csv') {
    downloadFinanceReportFile({
      filenameBase: `astralink-books-receivables-${todayIso}`,
      sheetName: 'Books & Receivables',
      format,
      headers: [
        'Project ID',
        'Book Title',
        'Author ID',
        'Author Name',
        'Publication Status',
        'Plan',
        'GST Mode',
        'Total Package (INR)',
        'Paid (INR)',
        'Remaining Due (INR)',
        'Payment Status',
      ],
      rows: filteredBooks.map((r) => [
        r.projectId,
        r.bookTitle,
        r.authorId,
        r.authorName,
        r.publicationStageLabel,
        r.planName,
        r.gstMode,
        Number((r.agreedTotalPaise / 100).toFixed(2)),
        Number((r.paidPaise / 100).toFixed(2)),
        Number((r.remainingDuePaise / 100).toFixed(2)),
        r.paymentStatus.toUpperCase(),
      ]),
    });
  }

  function exportTransactions(format: 'excel' | 'csv') {
    downloadFinanceReportFile({
      filenameBase: `astralink-transactions-${todayIso}`,
      sheetName: 'Transactions',
      format,
      headers: [
        'Date',
        'Transaction ID',
        'Invoice Number',
        'Book Title',
        'Author Name',
        'Method',
        'UTR / Razorpay Payment ID',
        'Amount (INR)',
      ],
      rows: filteredTransactions.map((t) => [
        t.paidAt.slice(0, 10),
        t.id,
        t.invoiceNumber,
        t.bookTitle,
        t.authorName,
        paymentMethodDisplayLabel(t.method),
        t.referenceId,
        Number((t.amountPaise / 100).toFixed(2)),
      ]),
    });
  }

  function exportInvoices(format: 'excel' | 'csv') {
    downloadFinanceReportFile({
      filenameBase: `astralink-gst-invoices-${todayIso}`,
      sheetName: 'GST Invoices',
      format,
      headers: [
        'Invoice No',
        'Date',
        'Type',
        'Author Name',
        'Place of Supply',
        'Buyer GSTIN',
        'Book Title',
        'SAC',
        'Taxable Value (INR)',
        'CGST 9% (INR)',
        'SGST 9% (INR)',
        'IGST 18% (INR)',
        'Total Paid (INR)',
        'Payment Ref',
      ],
      rows: filteredInvoices.map((inv) => [
        inv.invoiceNumber,
        inv.issuedAt.slice(0, 10),
        inv.documentKind === 'tax_invoice' ? 'GST Tax Invoice' : 'Payment Receipt',
        inv.authorName,
        inv.buyerState,
        inv.buyerGstin || '',
        inv.bookTitle,
        inv.sacCode,
        Number((inv.taxablePaise / 100).toFixed(2)),
        Number((inv.cgstPaise / 100).toFixed(2)),
        Number((inv.sgstPaise / 100).toFixed(2)),
        Number((inv.igstPaise / 100).toFixed(2)),
        Number((inv.grandTotalPaise / 100).toFixed(2)),
        inv.paymentReference,
      ]),
    });
  }

  function exportOtherIncome(format: 'excel' | 'csv') {
    const rows: Array<Array<string | number>> = [
      ...royaltyShareRows.map((r) => [
        formatPeriodLabel(r.statement.period),
        'Royalty Publisher Share',
        `${r.statement.title} (${r.authorName})`,
        CHANNEL_DISPLAY_NAMES[r.statement.channel] ?? r.statement.channel,
        Number((r.split.grossPoolPaise / 100).toFixed(2)),
        `${r.split.royaltyPct}% Author / ${r.split.publisherPct}% Astralink`,
        Number((r.split.publisherIncomePaise / 100).toFixed(2)),
      ]),
      ...ledger.miscOtherIncome.map((m) => [
        m.receivedDate,
        m.category,
        m.title,
        m.reference || '-',
        Number((m.amountPaise / 100).toFixed(2)),
        '100% Astralink',
        Number((m.amountPaise / 100).toFixed(2)),
      ]),
    ];
    downloadFinanceReportFile({
      filenameBase: `astralink-other-income-${todayIso}`,
      sheetName: 'Other Income',
      format,
      headers: [
        'Period / Date',
        'Income Source',
        'Book / Description',
        'Platform / Ref',
        'Gross 100% Pool (INR)',
        'Split Terms',
        'Astralink Income (INR)',
      ],
      rows,
    });
  }

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]';

  return (
    <div className="space-y-5 pb-8">
      {/* 1. Always-Visible 4-KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            onSelectTab('receivables');
            setBookScope('published');
          }}
          className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 text-left shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition hover:border-[#0A2A66] cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Total Published Books</span>
            <BookCheck className="size-4 text-[#0A2A66]" />
          </div>
          <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#0F172A]">
            {kpis.publishedBooksCount}
            <span className="ml-1.5 text-xs font-medium text-[#64748B]">
              / {kpis.totalBooksCount} books
            </span>
          </div>
        </button>

        <div className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <div className="text-xs font-medium text-[#64748B]">Package Revenue (Collected)</div>
          <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#0A2A66]">
            {money(kpis.packageCollectedPaise)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <div className="text-xs font-medium text-[#64748B]">Pending Package Dues</div>
          <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#AD5528]">
            {money(kpis.pendingDuesPaise)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onSelectTab('other-income')}
          className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 text-left shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition hover:border-[#166534] cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
            <span>Other Income (Royalty Share)</span>
            <TrendingUp className="size-4 text-[#166534]" />
          </div>
          <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#166534]">
            {money(kpis.totalOtherIncomePaise)}
          </div>
        </button>
      </div>

      {/* 2. Uniform 4-Pill Strip + Setup & Offline Payment Actions */}
      <AdminModuleStrip
        ariaLabel="Finance sections"
        tabs={[
          {
            id: 'receivables',
            label: '1. Receivables & Books',
            count: receivableRows.length,
            active: activeTab === 'receivables',
            onSelect: () => onSelectTab('receivables'),
          },
          {
            id: 'transactions',
            label: '2. Transactions',
            count: ledger.transactions.length,
            active: activeTab === 'transactions',
            onSelect: () => onSelectTab('transactions'),
          },
          {
            id: 'invoices',
            label: '3. GST Invoices',
            count: ledger.invoices.length,
            active: activeTab === 'invoices',
            onSelect: () => onSelectTab('invoices'),
          },
          {
            id: 'other-income',
            label: '4. Other Income',
            count: royaltyShareRows.length + ledger.miscOtherIncome.length,
            active: activeTab === 'other-income',
            onSelect: () => onSelectTab('other-income'),
          },
        ]}
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<Settings2 className="size-3.5" />}
              onClick={() => {
                setSettingsDraft(ledger.settings);
                setSetupOpen(true);
              }}
            >
              Invoice Setup
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-4" />}
              onClick={() => openOfflinePaymentModal()}
            >
              Record Offline Payment
            </Button>
          </>
        }
      />

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      {/* ================================================================= */}
      {/* TAB 1: RECEIVABLES & PUBLISHED BOOKS                              */}
      {/* ================================================================= */}
      {activeTab === 'receivables' && (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <IndianRupee className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Published Books &amp; Package Receivables
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<FileSpreadsheet className="size-3.5" />}
                onClick={() => exportReceivablesBooks('excel')}
              >
                Excel (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => exportReceivablesBooks('csv')}
              >
                CSV
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
            <div className="min-w-[220px] flex-1">
              <Input
                aria-label="Search books and receivables"
                placeholder="Search book title, author, or plan…"
                leadingIcon={<Search className="size-3.5" />}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="inline-flex flex-wrap gap-1 rounded-xl bg-[#EEF2F6] p-1">
              {(
                [
                  { id: 'all', label: `All Books (${receivableRows.length})` },
                  { id: 'published', label: `Published (${kpis.publishedBooksCount})` },
                  { id: 'pending_due', label: 'Pending Due' },
                  { id: 'settled', label: 'Paid' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setBookScope(pill.id)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                    bookScope === pill.id
                      ? 'bg-[#0A2A66] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]',
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {filteredBooks.length === 0 ? (
            <div className="p-8">
              <EmptyState icon={<BookCheck className="size-4" />} title="No matching book records" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#EEF2F6] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    <th className="py-2.5 pl-5 pr-3">Book &amp; Author</th>
                    <th className="px-3 py-2.5">Book Status</th>
                    <th className="px-3 py-2.5">Plan / Tax</th>
                    <th className="px-3 py-2.5 text-right">Package Total</th>
                    <th className="px-3 py-2.5 text-right">Paid</th>
                    <th className="px-3 py-2.5 text-right">Remaining Due</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredBooks.map((row) => (
                    <tr key={row.projectId} className="hover:bg-[#FAFBFD]">
                      <td className="py-3.5 pl-5 pr-3">
                        <div className="text-[13px] font-bold text-[#0F172A]">{row.bookTitle}</div>
                        <div className="text-[#64748B]">
                          {row.authorName} ({row.authorId})
                        </div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <Status
                          tone={row.isPublished ? 'success' : 'info'}
                          label={row.publicationStageLabel}
                        />
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div className="font-semibold text-[#0F172A]">{row.planName}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {row.gstMode === 'non_gst'
                            ? 'Non-GST'
                            : row.gstMode === 'inclusive_18'
                              ? 'Incl. 18% GST'
                              : '+ 18% GST'}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-[#0F172A]">
                        {money(row.agreedTotalPaise)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-[#166534]">
                        {money(row.paidPaise)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-bold text-[#AD5528]">
                        {money(row.remainingDuePaise)}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => openOfflinePaymentModal(row.projectId)}
                          >
                            + Payment
                          </Button>
                          {onOpenProjectFinanceRecord && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => onOpenProjectFinanceRecord(row.projectId)}
                            >
                              Schedule
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: TRANSACTIONS (Online Razorpay + Offline Entries)           */}
      {/* ================================================================= */}
      {activeTab === 'transactions' && (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Verified Payment Transactions
            </h2>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<FileSpreadsheet className="size-3.5" />}
                onClick={() => exportTransactions('excel')}
              >
                Excel (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => exportTransactions('csv')}
              >
                CSV
              </Button>
            </div>
          </div>

          <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
            <Input
              aria-label="Search transactions"
              placeholder="Search by book, author, UTR, Razorpay ID, or invoice number…"
              leadingIcon={<Search className="size-3.5" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<IndianRupee className="size-4" />}
                title="No transactions recorded yet"
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#EEF2F6]">
              {filteredTransactions.map((tx) => {
                const linkedInv = ledger.invoices.find((i) => i.id === tx.invoiceId);
                return (
                  <li
                    key={tx.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#FAFBFD]"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-bold text-[#0F172A]">{tx.bookTitle}</strong>
                        <Status
                          tone={tx.method === 'razorpay_online' ? 'success' : 'info'}
                          label={paymentMethodDisplayLabel(tx.method)}
                        />
                        <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0A2A66]">
                          {tx.invoiceNumber}
                        </span>
                      </div>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        {tx.authorName} · {tx.paidAt.slice(0, 10)} · Ref:{' '}
                        <span className="font-mono">{tx.referenceId}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <strong className="text-base font-bold tabular-nums text-[#166534]">
                        {money(tx.amountPaise)}
                      </strong>
                      {linkedInv && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={busyPdfId === linkedInv.id}
                          leadingIcon={<FileText className="size-3.5" />}
                          onClick={async () => {
                            setBusyPdfId(linkedInv.id);
                            try {
                              await downloadGstInvoicePdf(linkedInv, ledger.settings);
                            } finally {
                              setBusyPdfId('');
                            }
                          }}
                        >
                          Invoice PDF
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: GST INVOICES & RECEIPTS                                    */}
      {/* ================================================================= */}
      {activeTab === 'invoices' && (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <Receipt className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                18% GST Tax Invoices &amp; Receipts
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<FileSpreadsheet className="size-3.5" />}
                onClick={() => exportInvoices('excel')}
              >
                GST Register (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => exportInvoices('csv')}
              >
                CSV
              </Button>
            </div>
          </div>

          <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
            <Input
              aria-label="Search invoices"
              placeholder="Search invoice number, author, state, or book title…"
              leadingIcon={<Search className="size-3.5" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="p-8">
              <EmptyState icon={<Receipt className="size-4" />} title="No invoices issued yet" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#EEF2F6] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    <th className="py-2.5 pl-5 pr-3">Invoice No</th>
                    <th className="px-3 py-2.5">Book &amp; Author</th>
                    <th className="px-3 py-2.5">Supply State</th>
                    <th className="px-3 py-2.5 text-right">Taxable</th>
                    <th className="px-3 py-2.5 text-right">GST (18%)</th>
                    <th className="px-3 py-2.5 text-right">Total Paid</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#FAFBFD]">
                      <td className="py-3.5 pl-5 pr-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-[#0A2A66]">
                          {inv.invoiceNumber}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {inv.issuedAt.slice(0, 10)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="font-semibold text-[#0F172A]">{inv.bookTitle}</div>
                        <div className="text-[#64748B]">{inv.authorName}</div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <div>{inv.buyerState}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {inv.supplyType === 'non_gst'
                            ? 'Non-GST Receipt'
                            : inv.supplyType === 'intra_state'
                              ? 'CGST 9% + SGST 9%'
                              : 'IGST 18%'}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-medium text-[#0F172A]">
                        {money(inv.taxablePaise)}
                      </td>
                      <td className="px-3 py-3.5 text-right text-[#475569]">
                        {money(inv.totalTaxPaise)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-bold text-[#166534]">
                        {money(inv.grandTotalPaise)}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={busyPdfId === inv.id}
                          leadingIcon={<Download className="size-3.5" />}
                          onClick={async () => {
                            setBusyPdfId(inv.id);
                            try {
                              await downloadGstInvoicePdf(inv, ledger.settings);
                            } finally {
                              setBusyPdfId('');
                            }
                          }}
                        >
                          PDF
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 4: OTHER INCOME (Publisher Royalty Share e.g. 25% + Misc)     */}
      {/* ================================================================= */}
      {activeTab === 'other-income' && (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <TrendingUp className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Other Income · Publisher Royalty Share &amp; Ancillary Revenue
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Plus className="size-3.5" />}
                onClick={() => setMiscOpen(true)}
              >
                Add Misc Income
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<FileSpreadsheet className="size-3.5" />}
                onClick={() => exportOtherIncome('excel')}
              >
                Excel (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => exportOtherIncome('csv')}
              >
                CSV
              </Button>
              <a
                href="#/royalties"
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#F8FAFC]"
              >
                <span>Royalties</span>
                <ExternalLink className="size-3" />
              </a>
            </div>
          </div>

          {royaltyShareRows.length === 0 && ledger.miscOtherIncome.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<TrendingUp className="size-4" />}
                title="No other income entries yet"
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#EEF2F6] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    <th className="py-2.5 pl-5 pr-3">Period / Date</th>
                    <th className="px-3 py-2.5">Book / Description</th>
                    <th className="px-3 py-2.5">Source / Channel</th>
                    <th className="px-3 py-2.5 text-right">100% Gross Pool</th>
                    <th className="px-3 py-2.5 text-right">Author Share</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Astralink Other Income</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {royaltyShareRows.map(({ statement: s, split, authorName, planLabel }) => (
                    <tr key={s.id} className="hover:bg-[#FAFBFD]">
                      <td className="py-3 pl-5 pr-3 font-medium text-[#0F172A] whitespace-nowrap">
                        {formatPeriodLabel(s.period)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-[#0F172A]">{s.title}</div>
                        <div className="text-[#64748B]">
                          {authorName} · {planLabel} · {s.units} copies
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {CHANNEL_DISPLAY_NAMES[s.channel] ?? s.channel}
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-[#0F172A]">
                        {money(split.grossPoolPaise)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#0A2A66]">
                        {money(split.authorSharePaise)} ({split.royaltyPct}%)
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right font-bold text-[#166534]">
                        {money(split.publisherIncomePaise)} ({split.publisherPct}%)
                      </td>
                    </tr>
                  ))}

                  {ledger.miscOtherIncome.map((m) => (
                    <tr key={m.id} className="bg-[#FAFBFD]/60">
                      <td className="py-3 pl-5 pr-3 font-medium text-[#0F172A] whitespace-nowrap">
                        {m.receivedDate}
                      </td>
                      <td className="px-3 py-3 font-semibold text-[#0F172A]">{m.title}</td>
                      <td className="px-3 py-3 text-[#475569]">
                        {m.category}
                        {m.reference ? ` (${m.reference})` : ''}
                      </td>
                      <td className="px-3 py-3 text-right">{money(m.amountPaise)}</td>
                      <td className="px-3 py-3 text-right text-[#64748B]">—</td>
                      <td className="py-3 pl-3 pr-5 text-right font-bold text-[#166534]">
                        {money(m.amountPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* MINIMAL GST INVOICE SETUP DIALOG                                  */}
      {/* ================================================================= */}
      <Dialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        title="Minimal GST Invoice Setup"
        maxWidth="md"
      >
        <form onSubmit={(e) => void handleSaveSetup(e)} className="space-y-3.5">
          <div className="flex items-center justify-between rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-[#334155]">Razorpay Online Gateway</span>
            <Status
              tone={ledger.razorpayConfigured ? 'success' : 'neutral'}
              label={
                ledger.razorpayConfigured
                  ? `Connected (${ledger.razorpayKeyId?.slice(0, 12) ?? 'Live'}…)`
                  : 'Set RAZORPAY_KEY_ID on server for live online checkout'
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Legal Business Name"
              required
              value={settingsDraft.legalBusinessName}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, legalBusinessName: e.target.value }))
              }
            />
            <Input
              label="Publisher GSTIN (Blank if Non-GST)"
              placeholder="08AAAAA0000A1Z5"
              value={settingsDraft.gstin}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))
              }
            />
          </div>

          <Input
            label="Registered Address"
            required
            value={settingsDraft.registeredAddress}
            onChange={(e) =>
              setSettingsDraft((p) => ({ ...p, registeredAddress: e.target.value }))
            }
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Home State (For CGST/SGST)"
              required
              value={settingsDraft.homeState}
              onChange={(e) => setSettingsDraft((p) => ({ ...p, homeState: e.target.value }))}
            />
            <Input
              label="Default SAC Code"
              value={settingsDraft.sacCode}
              onChange={(e) => setSettingsDraft((p) => ({ ...p, sacCode: e.target.value }))}
            />
            <Select
              label="Fallback Tax Mode"
              value={settingsDraft.defaultGstMode}
              onValueChange={(v) =>
                setSettingsDraft((p) => ({ ...p, defaultGstMode: v as PlanGstMode }))
              }
              options={[
                { value: 'exclusive_18', label: '+ 18% GST' },
                { value: 'inclusive_18', label: 'Incl. 18% GST' },
                { value: 'non_gst', label: 'Non-GST' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Invoice Prefix"
              required
              value={settingsDraft.invoicePrefix}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, invoicePrefix: e.target.value.toUpperCase() }))
              }
            />
            <Input
              label="Next Serial Number"
              type="number"
              min={1}
              value={String(settingsDraft.nextSequence)}
              onChange={(e) =>
                setSettingsDraft((p) => ({
                  ...p,
                  nextSequence: Math.max(1, Number(e.target.value) || 1),
                }))
              }
            />
            <Input
              label="Signatory Label"
              value={settingsDraft.signatoryName}
              onChange={(e) =>
                setSettingsDraft((p) => ({ ...p, signatoryName: e.target.value }))
              }
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setSetupOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingSetup}>
              Save Invoice Setup
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ================================================================= */}
      {/* RECORD OFFLINE PAYMENT DIALOG                                     */}
      {/* ================================================================= */}
      <Dialog
        open={payOpen}
        onOpenChange={setPayOpen}
        title="Record Offline Payment & Generate Invoice"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleConfirmOfflinePayment(e)} className="space-y-3.5">
          <Select
            label="Book Project"
            value={payProjectId}
            onValueChange={(val) => {
              setPayProjectId(val);
              const hit = receivableRows.find((r) => r.projectId === val);
              if (hit) {
                setPayAgreedRupees(
                  hit.agreedTotalPaise > 0 ? String(Math.round(hit.agreedTotalPaise / 100)) : '',
                );
                setPayAmountRupees(
                  hit.remainingDuePaise > 0 ? String(Math.round(hit.remainingDuePaise / 100)) : '',
                );
              }
            }}
            options={receivableRows.map((r) => ({
              value: r.projectId,
              label: `${r.bookTitle} · ${r.authorName}`,
            }))}
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Total Agreed Package (₹)"
              type="number"
              min={0}
              value={payAgreedRupees}
              onChange={(e) => setPayAgreedRupees(e.target.value)}
            />
            <Input
              label="Amount Received Now (₹)"
              type="number"
              min={1}
              required
              value={payAmountRupees}
              onChange={(e) => setPayAmountRupees(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Payment Method"
              value={payMethod}
              onValueChange={(v) => setPayMethod(v as PaymentChannelMethod)}
              options={[
                { value: 'upi_transfer', label: 'UPI Transfer' },
                { value: 'bank_neft_imps', label: 'Bank NEFT / IMPS' },
                { value: 'cheque_cash', label: 'Cheque / Offline' },
              ]}
            />
            <Input
              label="Payment Date"
              type="date"
              required
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="UTR / Reference ID"
              placeholder="UTR / UPI Ref"
              required
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
            <Input
              label="Author GSTIN (Optional)"
              placeholder="Optional"
              value={payBuyerGstin}
              onChange={(e) => setPayBuyerGstin(e.target.value.toUpperCase())}
            />
          </div>

          <Input
            label="Note (Optional)"
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPayOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingPay}>
              Save &amp; Issue Invoice
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ================================================================= */}
      {/* ADD MISC OTHER INCOME DIALOG                                      */}
      {/* ================================================================= */}
      <Dialog
        open={miscOpen}
        onOpenChange={setMiscOpen}
        title="Add Ancillary / Other Income"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleAddMiscSubmit(e)} className="space-y-3.5">
          <Input
            label="Description"
            placeholder="e.g. Bulk Institutional Order Margin"
            required
            value={miscTitle}
            onChange={(e) => setMiscTitle(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Category"
              value={miscCat}
              onChange={(e) => setMiscCat(e.target.value)}
            />
            <Input
              label="Amount (₹)"
              type="number"
              min={1}
              required
              value={miscRupees}
              onChange={(e) => setMiscRupees(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Date"
              type="date"
              value={miscDate}
              onChange={(e) => setMiscDate(e.target.value)}
            />
            <Input
              label="Reference (Optional)"
              value={miscRef}
              onChange={(e) => setMiscRef(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMiscOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingMisc}>
              Save Entry
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
