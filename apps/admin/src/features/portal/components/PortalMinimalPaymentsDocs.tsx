import { useEffect, useMemo, useState } from 'react';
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
  PaymentAcknowledgment,
  PublishingOperationsAdapter,
} from '../../../backend/publishingOperations';
import { downloadPaymentAcknowledgmentPdf } from '../../../../../main/src/lib/accountDocumentPdf';
import type { AuthorDocumentItem } from '../authorAccountModel';
import type { DemoAgreement } from '../../agreements/agreementModel';
import type { Project } from '../../projects/projectModel';
import { formatInrPaise } from '../../finance/financeModel';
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
  razorpayMode?: 'test' | 'live' | 'unconfigured';
  planGstMode?: 'exclusive_18' | 'inclusive_18' | 'non_gst';
  payingOnline?: boolean;
  onPayPackageDue?: (params: {
    projectId?: string;
    agreementId?: string;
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
  razorpayMode = 'unconfigured',
  planGstMode = 'exclusive_18',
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
  const [ackBusyId, setAckBusyId] = useState('');

  const [liveSummary, setLiveSummary] = useState<{
    loading: boolean;
    bookTitle: string;
    projectId: string;
    agreedPaise: number;
    paidPaise: number;
    outstandingPaise: number;
    checkoutUrl?: string;
  } | null>(null);

  const [liveAcknowledgments, setLiveAcknowledgments] = useState<
    Array<{ record: PaymentAcknowledgment; bookTitle: string }>
  >([]);

  useEffect(() => {
    if (!connected) {
      setLiveSummary(null);
      return;
    }
    let alive = true;

    async function loadBalance() {
      if (selectedConnectedPaymentBook && commercialApi?.configured) {
        setLiveSummary((prev) => ({
          loading: true,
          bookTitle: selectedConnectedPaymentBook.title,
          projectId: selectedConnectedPaymentBook.id,
          agreedPaise: prev?.agreedPaise ?? 0,
          paidPaise: prev?.paidPaise ?? 0,
          outstandingPaise: prev?.outstandingPaise ?? 0,
        }));
        try {
          const { plan } = await commercialApi.plan(selectedConnectedPaymentBook.id);
          if (!alive) return;
          setLiveSummary({
            loading: false,
            bookTitle: selectedConnectedPaymentBook.title,
            projectId: selectedConnectedPaymentBook.id,
            agreedPaise: plan?.agreedTotalPaise ?? 0,
            paidPaise: plan?.paidPaise ?? 0,
            outstandingPaise: plan?.outstandingPaise ?? 0,
          });
          return;
        } catch {
          if (alive) setLiveSummary(null);
          return;
        }
      }

      if (selectedPaymentReview && publishingApi?.configured) {
        setLiveSummary((prev) => ({
          loading: true,
          bookTitle: selectedPaymentReview.bookTitle,
          projectId: prev?.projectId ?? '',
          agreedPaise: prev?.agreedPaise ?? 0,
          paidPaise: prev?.paidPaise ?? 0,
          outstandingPaise: prev?.outstandingPaise ?? 0,
        }));
        try {
          const sum = await publishingApi.getAgreementPaymentSummary(
            selectedPaymentReview.agreementId,
          );
          if (!alive) return;
          const paid = sum.razorpayTestBalance?.paidPaise ?? sum.paidPaise ?? 0;
          const agreed = sum.agreedTotalPaise ?? 0;
          const due =
            sum.razorpayTestBalance?.outstandingPaise ??
            sum.outstandingPaise ??
            Math.max(0, agreed - paid);
          setLiveSummary({
            loading: false,
            bookTitle: selectedPaymentReview.bookTitle,
            projectId: sum.projectId || '',
            agreedPaise: agreed,
            paidPaise: paid,
            outstandingPaise: Math.max(0, due),
            checkoutUrl:
              sum.razorpayLink?.checkoutUrl || sum.razorpayTestBalance?.checkoutUrl,
          });
          return;
        } catch {
          if (alive) setLiveSummary(null);
          return;
        }
      }

      if (alive) setLiveSummary(null);
    }

    void loadBalance();
    return () => {
      alive = false;
    };
  }, [
    connected,
    selectedConnectedPaymentBook,
    selectedPaymentReview,
    commercialApi,
    publishingApi,
    authorGstInvoices.length,
  ]);

  useEffect(() => {
    if (!connected || !publishingApi?.configured || executedConnectedReviews.length === 0) {
      setLiveAcknowledgments([]);
      return;
    }
    let alive = true;
    void Promise.all(
      executedConnectedReviews.slice(0, 8).map(async (rev) => {
        try {
          const res = await publishingApi.financialRecords(rev.agreementId);
          return (res.items ?? []).map((item) => ({
            record: item,
            bookTitle: rev.bookTitle,
          }));
        } catch {
          return [];
        }
      }),
    ).then((groups) => {
      if (alive) setLiveAcknowledgments(groups.flat());
    });
    return () => {
      alive = false;
    };
  }, [connected, publishingApi, executedConnectedReviews]);

  const activePayBookId =
    (connected
      ? liveSummary?.projectId ||
        selectedConnectedPaymentBook?.id ||
        (selectedPaymentReview?.agreementId
          ? `PRJ-${selectedPaymentReview.agreementId.replace(/^(?:REQ|AGR)-/i, '')}`.slice(0, 64)
          : '')
      : undefined) ||
    selectedFinance?.projectId ||
    '';

  const activeAgreementId = connected ? selectedPaymentReview?.agreementId || '' : '';

  const phase3bPaidForBook = useMemo(
    () =>
      activePayBookId || activeAgreementId
        ? authorFinanceTransactions
            .filter(
              (t) =>
                (activePayBookId && t.projectId === activePayBookId) ||
                (activeAgreementId && t.agreementId === activeAgreementId),
            )
            .reduce((s, t) => s + t.amountPaise, 0)
        : authorFinanceTransactions.reduce((s, t) => s + t.amountPaise, 0),
    [activePayBookId, activeAgreementId, authorFinanceTransactions],
  );

  const displayBalance = useMemo(() => {
    if (connected) {
      if (!liveSummary && authorFinanceTransactions.length === 0) return null;
      const overrideGross = activePayBookId ? packageOverridesPaise[activePayBookId] : undefined;
      const rawAgreed = liveSummary?.agreedPaise ?? 0;
      const grossFromAgreement =
        !liveSummary?.projectId && rawAgreed > 0 && planGstMode === 'exclusive_18'
          ? rawAgreed + Math.round(rawAgreed * 0.18)
          : rawAgreed;
      const baseAgreed = overrideGross ?? grossFromAgreement;
      const paid = Math.max(liveSummary?.paidPaise ?? 0, phase3bPaidForBook);
      const total = Math.max(baseAgreed, paid);
      const due = Math.max(0, total - paid);
      return {
        loading: Boolean(liveSummary?.loading),
        projectId: liveSummary?.projectId || selectedConnectedPaymentBook?.id || '',
        agreementId: activeAgreementId,
        bookTitle:
          liveSummary?.bookTitle ||
          selectedConnectedPaymentBook?.title ||
          selectedPaymentReview?.bookTitle ||
          'Publishing Package',
        totalPaise: total,
        paidPaise: paid,
        duePaise: due,
        checkoutUrl: liveSummary?.checkoutUrl,
      };
    }

    if (!selectedFinance && !activePayBookId) return null;
    const baseAgreed =
      (activePayBookId ? packageOverridesPaise[activePayBookId] : undefined) ??
      selectedFinance?.agreedPaise ??
      0;
    const paid = (selectedFinance?.receivedPaise ?? 0) + phase3bPaidForBook;
    const total = Math.max(paid, baseAgreed);
    const due = Math.max(0, total - paid);
    return {
      loading: false,
      projectId: activePayBookId,
      agreementId: '',
      bookTitle: selectedFinance?.bookTitle || 'Publishing Package',
      totalPaise: total,
      paidPaise: paid,
      duePaise: due,
      checkoutUrl: undefined,
    };
  }, [
    connected,
    liveSummary,
    authorFinanceTransactions.length,
    activePayBookId,
    activeAgreementId,
    planGstMode,
    packageOverridesPaise,
    phase3bPaidForBook,
    selectedConnectedPaymentBook,
    selectedPaymentReview,
    selectedFinance,
  ]);

  const vaultRows = useMemo<VaultRow[]>(() => {
    const list: VaultRow[] = [];

    for (const inv of authorGstInvoices) {
      list.push({
        key: `gst-inv:${inv.id}`,
        category: 'invoices',
        title: `${inv.documentKind === 'tax_invoice' ? 'GST Tax Invoice' : 'Payment Receipt'} — ${inv.bookTitle}`,
        subtitle: `${formatInrPaise(inv.grandTotalPaise)} · ${inv.issuedAt.slice(0, 10)}`,
        badge: inv.invoiceNumber,
        busyKey: inv.id,
        onDownload:
          !isAdminPreview && onDownloadGstInvoice
            ? () => onDownloadGstInvoice(inv)
            : undefined,
      });
    }

    for (const { record, bookTitle } of liveAcknowledgments) {
      list.push({
        key: `ack:${record.id}`,
        category: 'invoices',
        title: `Payment Receipt — ${bookTitle}`,
        subtitle: `${formatInrPaise(record.amountPaise)} · ${record.recordedAt.slice(0, 10)}`,
        busyKey: `ack:${record.id}`,
        onDownload:
          !isAdminPreview && publishingApi
            ? () => {
                setAckBusyId(`ack:${record.id}`);
                void publishingApi
                  .financialRecord(record.agreementId, record.id)
                  .then((fresh) =>
                    downloadPaymentAcknowledgmentPdf(fresh, record.agreementId, record.id),
                  )
                  .finally(() => setAckBusyId(''));
              }
            : undefined,
      });
    }

    for (const cert of authorCertificates) {
      list.push({
        key: `pub-cert:${cert.certificateId}`,
        category: 'certificates',
        title: `Publishing Certificate — ${cert.bookDisplayTitle}`,
        subtitle: [cert.authorDisplayName, cert.isbn ? `ISBN ${cert.isbn}` : '', cert.publicationYear]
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
            onDownloadConnectedAgreement(anyItem.connectedAgreementId!, agreementRev);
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
        subtitle: item.subtitle || bookTitle || 'PDF Document',
        busyKey,
        onDownload,
      });
    }

    return list;
  }, [
    authorGstInvoices,
    liveAcknowledgments,
    authorCertificates,
    authorCertMaster,
    documents,
    isAdminPreview,
    publishingApi,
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
      invoices: vaultRows.filter((r) => r.category === 'invoices').length,
      certificates: vaultRows.filter((r) => r.category === 'certificates').length,
    }),
    [vaultRows],
  );

  const visibleRows = useMemo(
    () => (docTab === 'all' ? vaultRows : vaultRows.filter((r) => r.category === docTab)),
    [vaultRows, docTab],
  );

  const pickerOptions = connected
    ? connectedPaymentOptions
    : authorFinanceRecords.map((f) => ({ value: f.projectId, label: f.bookTitle }));
  const pickerValue = connected
    ? (connectedPaymentSelection ?? '')
    : (selectedFinance?.projectId ?? '');

  async function triggerQuickPay() {
    if (!onPayPackageDue || !displayBalance) return;
    const targetProjectId =
      displayBalance.projectId || selectedConnectedPaymentBook?.id || '';
    const targetAgreementId =
      displayBalance.agreementId || selectedPaymentReview?.agreementId || '';
    if (!targetProjectId && !targetAgreementId) return;

    setPayFieldErr('');
    const targetPaise =
      payMode === 'full' && displayBalance.duePaise > 0
        ? displayBalance.duePaise
        : Math.round((Number(partialRupees) || 0) * 100);

    if (targetPaise < 100) {
      setPayFieldErr('Enter at least ₹1.');
      return;
    }
    if (displayBalance.duePaise > 0 && targetPaise > displayBalance.duePaise) {
      setPayFieldErr('Amount cannot exceed pending dues.');
      return;
    }

    await onPayPackageDue({
      projectId: targetProjectId || undefined,
      agreementId: targetAgreementId || undefined,
      amountPaise: targetPaise,
      packageAgreedPaise: displayBalance.totalPaise || undefined,
    });
    setPartialRupees('');
  }

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]';

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5" data-testid="portal-payments-view">
      {/* BLOCK 1: CLEAN 3-NUMBER SUMMARY (Total Amount · Paid · Pending Dues) */}
      <section aria-label="Payment balance" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <IndianRupee className="size-4" />
            </span>
            <h1 className="text-sm font-semibold text-[#0F172A]">
              {displayBalance ? displayBalance.bookTitle : 'Payments'}
            </h1>
            {razorpayMode === 'test' && (
              <span className="rounded-full border border-[#FDBA74] bg-[#FFF4EC] px-2.5 py-0.5 text-[11px] font-bold text-[#9A3412]">
                Razorpay Test Mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {displayBalance && !displayBalance.loading && (
              <Status
                tone={
                  displayBalance.duePaise === 0 && displayBalance.totalPaise > 0
                    ? 'success'
                    : displayBalance.duePaise > 0
                      ? 'warning'
                      : 'neutral'
                }
                label={
                  displayBalance.duePaise === 0 && displayBalance.totalPaise > 0
                    ? 'Paid'
                    : displayBalance.duePaise > 0
                      ? 'Payment Due'
                      : 'No Dues'
                }
              />
            )}
            {pickerOptions.length > 1 && (
              <div className="w-56">
                <Select
                  aria-label="Select book"
                  value={pickerValue}
                  onValueChange={onSelectPaymentTarget}
                  options={pickerOptions}
                />
              </div>
            )}
          </div>
        </div>

        <div className="p-5 space-y-4" data-testid="author-portal-finance">
          {razorpayMode === 'test' && (
            <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-2.5 text-xs text-[#9A3412]">
              <strong>Test Mode Active (All Accounts):</strong> In the Razorpay popup, choose UPI and enter{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">
                success@razorpay
              </code>{' '}
              (or use a test card) to verify online checkout and GST invoice generation without real charges.
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-3">
            <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3.5">
              <div className="text-xs font-medium text-[#64748B]">Total Amount</div>
              <div className="mt-1 text-2xl font-bold text-[#0F172A]">
                {formatInrPaise(displayBalance?.totalPaise ?? 0)}
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3.5">
              <div className="text-xs font-medium text-[#64748B]">Paid</div>
              <div className="mt-1 text-2xl font-bold text-[#166534]">
                {formatInrPaise(displayBalance?.paidPaise ?? 0)}
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3.5">
              <div className="text-xs font-medium text-[#64748B]">Pending Dues</div>
              <div
                className={cn(
                  'mt-1 text-2xl font-bold',
                  (displayBalance?.duePaise ?? 0) > 0 ? 'text-[#B45309]' : 'text-[#0A2A66]',
                )}
              >
                {formatInrPaise(displayBalance?.duePaise ?? 0)}
              </div>
            </div>
          </div>

          {!isAdminPreview &&
            displayBalance &&
            displayBalance.duePaise > 0 &&
            (((!connected || razorpayConfigured) &&
              onPayPackageDue &&
              Boolean(displayBalance.projectId || displayBalance.agreementId)) ||
              Boolean(displayBalance.checkoutUrl)) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4EF] bg-[#EEF3FB]/60 p-3.5">
                {(!connected || razorpayConfigured) &&
                onPayPackageDue &&
                (displayBalance.projectId || displayBalance.agreementId) ? (
                  <>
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
                          Full ({formatInrPaise(displayBalance.duePaise)})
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
                          Partial
                        </button>
                      </div>

                      {payMode === 'partial' && (
                        <input
                          type="number"
                          min={1}
                          placeholder="₹ Amount"
                          value={partialRupees}
                          onChange={(e) => setPartialRupees(e.target.value)}
                          className="h-9 w-32 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold tabular-nums text-[#0F172A]"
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
                      {razorpayMode === 'test' ? 'Pay Now (Test Mode)' : 'Pay Now'}
                    </Button>
                  </>
                ) : displayBalance.checkoutUrl ? (
                  <a
                    href={displayBalance.checkoutUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#0A2A66] px-4 py-2 text-xs font-bold text-white hover:bg-[#14377A]"
                  >
                    <CreditCard className="size-3.5" />
                    <span>Pay {formatInrPaise(displayBalance.duePaise)}</span>
                  </a>
                ) : null}
              </div>
            )}

          {payFieldErr && (
            <p role="alert" className="text-xs font-semibold text-[#991B1B]">
              {payFieldErr}
            </p>
          )}
        </div>
      </section>

      {/* BLOCK 2: DIRECT PDF RECORDS (Agreements · Invoices · Certificates) */}
      <section aria-label="Documents and certificates" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <FolderOpen className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">Documents &amp; Certificates</h2>
          </div>

          <div
            role="tablist"
            aria-label="Filter documents"
            className="inline-flex flex-wrap gap-1 rounded-xl bg-white p-1 ring-1 ring-[#DCE4EF]"
          >
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'agreements', label: 'Agreements', count: counts.agreements },
                { id: 'invoices', label: 'Invoices', count: counts.invoices },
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
                    'inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer',
                    active
                      ? 'bg-[#0A2A66] text-white'
                      : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]',
                  )}
                >
                  <span>{pill.label}</span>
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums',
                      active ? 'bg-white/20 text-white' : 'bg-[#EEF2F6] text-[#475569]',
                    )}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {visibleRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">No documents available yet.</div>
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
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#FAFBFD]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#EEF3FB] text-[#0A2A66]">
                      <RowIcon className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="break-words text-sm font-semibold text-[#0F172A]">
                          {row.title}
                        </strong>
                        {row.badge && (
                          <span className="rounded-full bg-[#EEF3FB] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0A2A66]">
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
                        loading={downloadingId === row.busyKey || ackBusyId === row.busyKey}
                        leadingIcon={<Download className="size-3.5" />}
                        onClick={row.onDownload}
                      >
                        PDF
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
