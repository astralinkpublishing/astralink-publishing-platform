import { useMemo, useState } from 'react';
import {
  Award,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileSignature,
  FolderOpen,
  IndianRupee,
  Receipt,
} from 'lucide-react';
import type { CommercialOperationsAdapter } from '../../../backend/commercialOperations';
import type {
  AgreementReviewSummary,
  PublishingOperationsAdapter,
} from '../../../backend/publishingOperations';
import { ConnectedPayments } from '../../commercial/components/ConnectedCommercial';
import AgreementPaymentSummaryPanel from '../../commercial/components/AgreementPaymentSummaryPanel';
import AgreementFinancialRecords from '../../commercial/components/AgreementFinancialRecords';
import type { AuthorDocumentItem } from '../authorAccountModel';
import type { DemoAgreement } from '../../agreements/agreementModel';
import type { Project } from '../../projects/projectModel';
import {
  RECEIVABLE_STATUS_LABELS,
  formatInrPaise,
} from '../../finance/financeModel';
import type { deriveAuthorPortalFinance } from '../../finance/financeModel';
import type {
  FinanceGstInvoiceRecord,
  FinancePaymentTransaction,
} from '../../finance/financeBillingModel';
import { buildPublicVerificationUrl } from '../../certificates/certificateModel';
import type {
  BookCertificateRecord,
  CertificateMasterSettings,
} from '../../certificates/certificateModel';
import { Button, Select, Status } from '@/design-system';
import { cn } from '@/lib/utils';

type AuthorFinanceRow = ReturnType<typeof deriveAuthorPortalFinance>[number];
type DocCategoryTab = 'all' | 'agreements' | 'invoices' | 'certificates';

interface VaultRow {
  key: string;
  category: Exclude<DocCategoryTab, 'all'>;
  title: string;
  subtitle: string;
  badge?: string;
  verifyUrl?: string;
  busyKey: string;
  onDownload?: () => void;
}

export interface PortalMinimalPaymentsDocsProps {
  connected: boolean;
  isAdminPreview?: boolean;
  unifiedShell?: boolean;
  publishingApi?: PublishingOperationsAdapter;
  commercialApi?: CommercialOperationsAdapter;
  connectedPaymentOptions: Array<{ value: string; label: string }>;
  connectedPaymentSelection?: string;
  onSelectPaymentTarget: (val: string) => void;
  selectedPaymentReview?: AgreementReviewSummary;
  selectedConnectedPaymentBook?: Project;
  executedConnectedReviews: readonly AgreementReviewSummary[];
  authorFinanceRecords: readonly AuthorFinanceRow[];
  selectedFinance?: AuthorFinanceRow;
  documents: readonly AuthorDocumentItem[];
  authorCertificates: readonly BookCertificateRecord[];
  authorCertMaster: CertificateMasterSettings;
  authorGstInvoices?: readonly FinanceGstInvoiceRecord[];
  authorFinanceTransactions?: readonly FinancePaymentTransaction[];
  packageOverridesPaise?: Record<string, number>;
  razorpayConfigured?: boolean;
  payingOnline?: boolean;
  onPayPackageDue?: (params: {
    projectId: string;
    amountPaise: number;
    packageAgreedPaise?: number;
  }) => Promise<void>;
  onDownloadGstInvoice?: (invoice: FinanceGstInvoiceRecord) => void;
  downloadingId: string;
  onDownloadLocalAgreement: (agreement: DemoAgreement) => void;
  onDownloadConnectedAgreement: (agreementId: string, revision: number) => void;
  onDownloadIsbnCertificate: (doc: AuthorDocumentItem) => void;
  onDownloadPublishingCertificate: (cert: BookCertificateRecord) => void;
}

function classifyDocumentCategory(
  doc: AuthorDocumentItem,
): Exclude<DocCategoryTab, 'all'> | 'exclude' {
  const raw = `${(doc as { category?: string }).category ?? ''} ${(doc as { kind?: string }).kind ?? ''} ${doc.id} ${doc.title}`.toLowerCase();
  if (raw.includes('royalt') || raw.includes('voucher')) return 'exclude';
  if (raw.includes('isbn') || raw.includes('certificate')) return 'certificates';
  if (
    raw.includes('invoice') ||
    raw.includes('receipt') ||
    raw.includes('gst') ||
    raw.includes('payment')
  ) {
    return 'invoices';
  }
  return 'agreements';
}

export default function PortalMinimalPaymentsDocs({
  connected,
  isAdminPreview = false,
  unifiedShell = false,
  publishingApi,
  commercialApi,
  connectedPaymentOptions,
  connectedPaymentSelection,
  onSelectPaymentTarget,
  selectedPaymentReview,
  selectedConnectedPaymentBook,
  executedConnectedReviews,
  authorFinanceRecords,
  selectedFinance,
  documents,
  authorCertificates,
  authorCertMaster,
  authorGstInvoices = [],
  authorFinanceTransactions = [],
  packageOverridesPaise = {},
  razorpayConfigured = false,
  payingOnline = false,
  onPayPackageDue,
  onDownloadGstInvoice,
  downloadingId,
  onDownloadLocalAgreement,
  onDownloadConnectedAgreement,
  onDownloadIsbnCertificate,
  onDownloadPublishingCertificate,
}: PortalMinimalPaymentsDocsProps) {
  const [docTab, setDocTab] = useState<DocCategoryTab>('all');
  const [payMode, setPayMode] = useState<'full' | 'partial'>('full');
  const [partialRupees, setPartialRupees] = useState('');
  const [payFieldErr, setPayFieldErr] = useState('');

  // Resolve active book balance incorporating Phase 3B GST Invoices / Transactions
  const activePayBookId =
    selectedConnectedPaymentBook?.id || selectedFinance?.projectId || '';

  const phase3bPaidForBook = useMemo(
    () =>
      activePayBookId
        ? authorFinanceTransactions
            .filter((t) => t.projectId === activePayBookId)
            .reduce((s, t) => s + t.amountPaise, 0)
        : 0,
    [activePayBookId, authorFinanceTransactions],
  );

  const effectiveBalance = useMemo(() => {
    if (!selectedFinance && !activePayBookId) return null;
    const baseAgreed =
      (activePayBookId ? packageOverridesPaise[activePayBookId] : undefined) ??
      selectedFinance?.agreedPaise ??
      0;
    const baseReceived = (selectedFinance?.receivedPaise ?? 0) + phase3bPaidForBook;
    const agreedPaise = Math.max(baseReceived, baseAgreed);
    const outstandingPaise = Math.max(0, agreedPaise - baseReceived);
    return {
      projectId: activePayBookId,
      bookTitle:
        selectedConnectedPaymentBook?.title || selectedFinance?.bookTitle || 'Publishing Package',
      agreementRef: selectedFinance?.agreementRef || '',
      agreedPaise,
      receivedPaise: baseReceived,
      outstandingPaise,
      status:
        agreedPaise > 0 && outstandingPaise === 0
          ? ('paid' as const)
          : baseReceived > 0 && outstandingPaise > 0
            ? ('partially_paid' as const)
            : selectedFinance?.status ?? ('unpaid' as const),
    };
  }, [
    selectedFinance,
    activePayBookId,
    packageOverridesPaise,
    phase3bPaidForBook,
    selectedConnectedPaymentBook,
  ]);

  const vaultRows = useMemo<VaultRow[]>(() => {
    const list: VaultRow[] = [];

    // 1. Auto-Generated 18% GST Tax Invoices & Non-GST Payment Receipts (Phase 3B)
    for (const inv of authorGstInvoices) {
      const taxLabel =
        inv.documentKind === 'payment_receipt'
          ? 'Payment Receipt (Non-GST)'
          : inv.supplyType === 'intra_state'
            ? `18% GST Invoice (CGST 9% + SGST 9%)`
            : `18% GST Invoice (IGST 18%)`;
      list.push({
        key: `gst-inv:${inv.id}`,
        category: 'invoices',
        title: `${inv.documentKind === 'tax_invoice' ? 'GST Tax Invoice' : 'Payment Receipt'} — ${inv.bookTitle}`,
        subtitle: `${taxLabel} · Paid ${formatInrPaise(inv.grandTotalPaise)} on ${inv.issuedAt.slice(0, 10)}`,
        badge: inv.invoiceNumber,
        busyKey: inv.id,
        onDownload:
          !isAdminPreview && onDownloadGstInvoice
            ? () => onDownloadGstInvoice(inv)
            : undefined,
      });
    }

    // 2. Issued Publishing Certificates (Phase 1)
    for (const cert of authorCertificates) {
      list.push({
        key: `pub-cert:${cert.certificateId}`,
        category: 'certificates',
        title: `Publishing Certificate — ${cert.bookDisplayTitle}`,
        subtitle: [
          cert.authorDisplayName,
          cert.isbn ? `ISBN ${cert.isbn}` : '',
          cert.formatLabel,
          cert.publicationYear,
        ]
          .filter(Boolean)
          .join(' · '),
        badge: cert.certificateId,
        verifyUrl: authorCertMaster.showQrCode
          ? buildPublicVerificationUrl(authorCertMaster.verificationBaseUrl, cert.certificateId)
          : undefined,
        busyKey: cert.certificateId,
        onDownload: !isAdminPreview ? () => onDownloadPublishingCertificate(cert) : undefined,
      });
    }

    // 3. Signed Agreements & ISBN Certificates (Excluding Royalties)
    for (const item of documents) {
      const cat = classifyDocumentCategory(item);
      if (cat === 'exclude') continue;

      const anyItem = item as AuthorDocumentItem & {
        connectedAgreementId?: string;
        approvedRevision?: number;
        connectedAgreementRevision?: number;
        bookTitle?: string;
        previewUrl?: string;
      };
      const bookTitle = anyItem.bookTitle ?? '';
      const agreementRev = anyItem.approvedRevision ?? anyItem.connectedAgreementRevision;

      let onDownload: (() => void) | undefined;
      let busyKey = item.id;

      if (!isAdminPreview) {
        if (cat === 'certificates') {
          onDownload = () => onDownloadIsbnCertificate(item);
        } else if (anyItem.connectedAgreementId && agreementRev) {
          busyKey = `conn-ag:${anyItem.connectedAgreementId}`;
          onDownload = () =>
            onDownloadConnectedAgreement(
              anyItem.connectedAgreementId!,
              agreementRev,
            );
        } else if (item.agreement) {
          busyKey = item.agreement.id;
          onDownload = () => onDownloadLocalAgreement(item.agreement!);
        } else if (item.fileId || anyItem.previewUrl) {
          onDownload = () => onDownloadIsbnCertificate(item);
        }
      }

      list.push({
        key: `doc:${item.id}`,
        category: cat,
        title:
          cat === 'certificates' && !item.title.toLowerCase().includes('certificate')
            ? `ISBN Certificate — ${bookTitle || item.title}`
            : `${item.title}${bookTitle && !item.title.includes(bookTitle) ? ` — ${bookTitle}` : ''}`,
        subtitle: item.subtitle || bookTitle || 'Official PDF Record',
        busyKey,
        onDownload,
      });
    }

    return list;
  }, [
    authorGstInvoices,
    authorCertificates,
    authorCertMaster,
    documents,
    isAdminPreview,
    onDownloadGstInvoice,
    onDownloadPublishingCertificate,
    onDownloadIsbnCertificate,
    onDownloadConnectedAgreement,
    onDownloadLocalAgreement,
  ]);

  const counts = useMemo(
    () => ({
      all: vaultRows.length,
      agreements: vaultRows.filter((r) => r.category === 'agreements').length,
      invoices:
        vaultRows.filter((r) => r.category === 'invoices').length +
        (connected && publishingApi?.configured ? executedConnectedReviews.length : 0),
      certificates: vaultRows.filter((r) => r.category === 'certificates').length,
    }),
    [vaultRows, connected, publishingApi, executedConnectedReviews.length],
  );

  const visibleRows = useMemo(
    () => (docTab === 'all' ? vaultRows : vaultRows.filter((r) => r.category === docTab)),
    [vaultRows, docTab],
  );

  const showConnectedPicker =
    connected &&
    (connectedPaymentOptions.length > 1 ||
      (connectedPaymentOptions.length === 1 && !connectedPaymentSelection));

  async function triggerQuickPay() {
    if (!onPayPackageDue || !effectiveBalance || !effectiveBalance.projectId) return;
    setPayFieldErr('');
    const targetPaise =
      payMode === 'full'
        ? effectiveBalance.outstandingPaise
        : Math.round((Number(partialRupees) || 0) * 100);

    if (targetPaise < 100) {
      setPayFieldErr('Enter a valid amount (minimum ₹1).');
      return;
    }
    if (
      effectiveBalance.outstandingPaise > 0 &&
      targetPaise > effectiveBalance.outstandingPaise
    ) {
      setPayFieldErr('Amount cannot exceed the remaining due balance.');
      return;
    }

    await onPayPackageDue({
      projectId: effectiveBalance.projectId,
      amountPaise: targetPaise,
      packageAgreedPaise: effectiveBalance.agreedPaise || undefined,
    });
    setPartialRupees('');
  }

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]';

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5" data-testid="portal-payments-view">
      {/* ================================================================= */}
      {/* BLOCK 1: COMPACT REMAINING DUE & RAZORPAY STRIP (Zero Workflow)   */}
      {/* ================================================================= */}
      <section aria-label="Package balance and remaining due" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <IndianRupee className="size-4" />
            </span>
            <h1 className="text-sm font-semibold text-[#0F172A]">Payment Balance &amp; Dues</h1>
          </div>

          {showConnectedPicker && (
            <div className="w-64">
              <Select
                aria-label="Choose a book or agreement"
                value={connectedPaymentSelection ?? ''}
                onValueChange={onSelectPaymentTarget}
                options={connectedPaymentOptions}
              />
            </div>
          )}

          {!connected && authorFinanceRecords.length > 1 && (
            <div className="w-64">
              <Select
                aria-label="Choose a book"
                value={selectedFinance?.projectId ?? ''}
                onValueChange={onSelectPaymentTarget}
                options={authorFinanceRecords.map((f) => ({
                  value: f.projectId,
                  label: f.bookTitle,
                }))}
              />
            </div>
          )}
        </div>

        <div className="p-5">
          {connected ? (
            <div className="space-y-4">
              {connectedPaymentOptions.length > 0 && !connectedPaymentSelection && (
                <p role="status" className="text-xs font-medium text-[#B45309]">
                  This payment record is unavailable. Choose a record below.
                </p>
              )}

              {selectedPaymentReview && publishingApi?.configured && (
                <div key={selectedPaymentReview.agreementId} className="space-y-3">
                  <div className="text-sm font-semibold text-[#0F172A]">
                    {selectedPaymentReview.bookTitle} · {selectedPaymentReview.planName}
                  </div>
                  <AgreementPaymentSummaryPanel
                    load={() =>
                      publishingApi.getAgreementPaymentSummary(selectedPaymentReview.agreementId)
                    }
                    sandboxApi={publishingApi}
                    compact
                    renderProgress={() => null}
                  />
                </div>
              )}

              {selectedConnectedPaymentBook && commercialApi?.configured && (
                <div key={selectedConnectedPaymentBook.id} className="space-y-3">
                  <div className="text-sm font-semibold text-[#0F172A]">
                    {selectedConnectedPaymentBook.title}
                  </div>
                  <ConnectedPayments
                    key={selectedConnectedPaymentBook.id}
                    api={commercialApi}
                    projectId={selectedConnectedPaymentBook.id}
                    publishingApi={publishingApi}
                    author
                  />
                </div>
              )}

              {/* Razorpay Direct Full / Partial Checkout Bar for Connected Book */}
              {!isAdminPreview &&
                razorpayConfigured &&
                onPayPackageDue &&
                selectedConnectedPaymentBook && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <CreditCard className="size-4 text-[#0A2A66]" />
                      <span className="text-xs font-bold text-[#0F172A]">
                        Pay Online (UPI / Card / NetBanking) &amp; Get Instant GST Invoice:
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        placeholder="Enter ₹ amount"
                        value={partialRupees}
                        onChange={(e) => setPartialRupees(e.target.value)}
                        className="h-9 w-36 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold tabular-nums text-[#0F172A]"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={payingOnline}
                        onClick={async () => {
                          const amt = Math.round((Number(partialRupees) || 0) * 100);
                          if (amt < 100) {
                            setPayFieldErr('Enter at least ₹1 to proceed.');
                            return;
                          }
                          setPayFieldErr('');
                          await onPayPackageDue({
                            projectId: selectedConnectedPaymentBook.id,
                            amountPaise: amt,
                          });
                          setPartialRupees('');
                        }}
                      >
                        Pay via Razorpay
                      </Button>
                    </div>
                  </div>
                )}

              {payFieldErr && (
                <p role="alert" className="text-xs font-semibold text-[#991B1B]">
                  {payFieldErr}
                </p>
              )}

              {!connectedPaymentOptions.length && (
                <p role="status" className="text-sm text-[#64748B]">
                  {publishingApi?.configured || commercialApi?.configured
                    ? 'No pending publishing fee balance right now.'
                    : 'Payment service unavailable.'}
                </p>
              )}
            </div>
          ) : effectiveBalance && selectedFinance ? (
            <div className="space-y-4" data-testid="author-portal-finance">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-base font-bold text-[#0F172A]">
                    {effectiveBalance.bookTitle}
                  </div>
                  <div className="text-xs text-[#64748B]">{effectiveBalance.agreementRef}</div>
                </div>
                <Status
                  tone={
                    effectiveBalance.status === 'paid'
                      ? 'success'
                      : effectiveBalance.status === 'overdue'
                        ? 'danger'
                        : effectiveBalance.status === 'partially_paid'
                          ? 'warning'
                          : 'neutral'
                  }
                  label={RECEIVABLE_STATUS_LABELS[effectiveBalance.status]}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 tabular-nums sm:grid-cols-3">
                <div>
                  <div className="text-xs font-medium text-[#64748B]">Total Package</div>
                  <div className="mt-0.5 text-xl font-bold text-[#0F172A]">
                    {formatInrPaise(effectiveBalance.agreedPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-[#64748B]">Paid</div>
                  <div className="mt-0.5 text-xl font-bold text-[#166534]">
                    {formatInrPaise(effectiveBalance.receivedPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-[#64748B]">Remaining Due</div>
                  <div
                    className={cn(
                      'mt-0.5 text-xl font-bold',
                      effectiveBalance.outstandingPaise > 0 ? 'text-[#AD5528]' : 'text-[#0A2A66]',
                    )}
                  >
                    {formatInrPaise(effectiveBalance.outstandingPaise)}
                  </div>
                </div>
              </div>

              {/* Full or Partial Online Payment Bar */}
              {!isAdminPreview &&
                effectiveBalance.outstandingPaise > 0 &&
                onPayPackageDue && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4EF] bg-[#EEF3FB]/65 p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-xl bg-white p-1 ring-1 ring-[#CBD5E1]">
                        <button
                          type="button"
                          onClick={() => setPayMode('full')}
                          className={cn(
                            'rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer',
                            payMode === 'full'
                              ? 'bg-[#0A2A66] text-white'
                              : 'text-[#475569] hover:text-[#0F172A]',
                          )}
                        >
                          Full Due ({formatInrPaise(effectiveBalance.outstandingPaise)})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayMode('partial')}
                          className={cn(
                            'rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer',
                            payMode === 'partial'
                              ? 'bg-[#0A2A66] text-white'
                              : 'text-[#475569] hover:text-[#0F172A]',
                          )}
                        >
                          Installment / Partial
                        </button>
                      </div>

                      {payMode === 'partial' && (
                        <input
                          type="number"
                          min={1}
                          placeholder="Amount (₹)"
                          value={partialRupees}
                          onChange={(e) => setPartialRupees(e.target.value)}
                          className="h-9 w-36 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold tabular-nums text-[#0F172A]"
                        />
                      )}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      loading={payingOnline}
                      leadingIcon={<CreditCard className="size-3.5" />}
                      onClick={() => void triggerQuickPay()}
                    >
                      Pay Now &amp; Get GST Invoice
                    </Button>
                  </div>
                )}

              {payFieldErr && (
                <p role="alert" className="text-xs font-semibold text-[#991B1B]">
                  {payFieldErr}
                </p>
              )}

              {selectedFinance.installments.length > 0 && (
                <ul className="divide-y divide-[#EEF2F6] text-xs tabular-nums">
                  {selectedFinance.installments.map((inst) => (
                    <li
                      key={inst.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <span className="font-semibold text-[#0F172A]">{inst.label}</span>
                        <span className="ml-2 text-[#64748B]">Due {inst.dueDate}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Status
                          tone={
                            inst.status === 'paid'
                              ? 'success'
                              : inst.status === 'overdue'
                                ? 'danger'
                                : inst.status === 'partial'
                                  ? 'warning'
                                  : 'neutral'
                          }
                          label={
                            inst.status === 'paid'
                              ? 'Paid'
                              : inst.status === 'overdue'
                                ? 'Overdue'
                                : inst.status === 'partial'
                                  ? 'Partially paid'
                                  : 'Pending'
                          }
                          inline
                        />
                        <strong className="text-sm text-[#0F172A]">
                          {formatInrPaise(inst.amountPaise)}
                        </strong>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <p className="text-sm text-[#64748B]">No publishing fee balance due.</p>
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* BLOCK 2: DIRECT 1-CLICK PDF VAULT (Agreements, GST Invoices, Certs)*/}
      {/* ================================================================= */}
      <section aria-label="Signed agreements and documents" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <FolderOpen className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">Documents &amp; Certificates</h2>
          </div>

          {unifiedShell && (
            <a
              href="/account?accountTab=documents"
              className="text-xs font-semibold text-[#0A2A66] hover:underline"
            >
              All GST Invoices →
            </a>
          )}
        </div>

        <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
          <div
            role="tablist"
            aria-label="Filter documents"
            className="inline-flex flex-wrap gap-1.5 rounded-xl bg-[#EEF2F6] p-1"
          >
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'agreements', label: 'Agreements', count: counts.agreements },
                { id: 'invoices', label: 'Invoices & Receipts', count: counts.invoices },
                { id: 'certificates', label: 'Certificates', count: counts.certificates },
              ] as const
            ).map((pill) => {
              const active = docTab === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDocTab(pill.id)}
                  className={cn(
                    'inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer',
                    active
                      ? 'bg-[#0A2A66] text-white shadow-xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0F172A]',
                  )}
                >
                  <span>{pill.label}</span>
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums',
                      active ? 'bg-white/20 text-white' : 'bg-[#E2E8F0] text-[#475569]',
                    )}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {visibleRows.length === 0 &&
        !(
          (docTab === 'all' || docTab === 'invoices') &&
          connected &&
          publishingApi?.configured &&
          executedConnectedReviews.length > 0
        ) ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            No documents in this category yet.
          </div>
        ) : (
          <ul className="divide-y divide-[#EEF2F6]">
            {visibleRows.map((row) => {
              const RowIcon =
                row.category === 'certificates'
                  ? Award
                  : row.category === 'invoices'
                    ? Receipt
                    : row.category === 'agreements'
                      ? FileSignature
                      : FileCheck2;

              return (
                <li
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#FAFBFD]"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[#EEF3FB] text-[#0A2A66]">
                      <RowIcon className="size-4" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="break-words text-sm font-semibold text-[#0F172A]">
                          {row.title}
                        </strong>
                        {row.badge && (
                          <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0A2A66]">
                            {row.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B]">{row.subtitle}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {row.verifyUrl && (
                      <a
                        href={row.verifyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#F8FAFC]"
                      >
                        <span>Verify</span>
                        <ExternalLink className="size-3.5" />
                      </a>
                    )}
                    {row.onDownload && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        loading={downloadingId === row.busyKey}
                        leadingIcon={<Download className="size-3.5" />}
                        onClick={row.onDownload}
                      >
                        Download PDF
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {(docTab === 'all' || docTab === 'invoices') &&
          connected &&
          publishingApi?.configured &&
          executedConnectedReviews.length > 0 && (
            <section
              aria-label="Recorded payment documents"
              className="space-y-3 border-t border-[#EEF2F6] bg-[#FAFBFD] px-5 py-4"
            >
              <div className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Invoices &amp; Payment Records
              </div>
              {executedConnectedReviews.map((rev) => (
                <div
                  key={rev.agreementId}
                  className="rounded-xl border border-[#DCE4EF] bg-white p-3.5 space-y-2"
                >
                  <div className="text-xs font-semibold text-[#0F172A]">{rev.bookTitle}</div>
                  <AgreementFinancialRecords api={publishingApi} agreementId={rev.agreementId} />
                </div>
              ))}
            </section>
          )}
      </section>
    </div>
  );
}
