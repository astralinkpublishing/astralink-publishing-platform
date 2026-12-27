import type { PublishingOperationsAdapter } from '../../../backend/publishingOperations';
import ProjectInvoices from '../../commercial/components/ProjectInvoices';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  FileSignature,
  FolderKanban,
  MoreHorizontal,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  Button,
  ContextMenu,
  Dialog,
  InlineFeedback,
  Input,
  Progress,
  Select,
  Status,
} from '@/design-system';
import type { ContextMenuItem, StatusTone } from '@/design-system';
import type {
  CommercialOperationsAdapter,
  CommercialPlan,
  FinancialReviewResult,
} from '../../../backend/commercialOperations';
import type { ExternalToolsConfig } from '../../../domain/externalTools';
import { updatePaymentRecordStatus } from '../../commercial/commercialStore';
import FinancialReviewHistory from '../../commercial/components/FinancialReviewHistory';
import type { CommercialState } from '../../commercial/types';
import {
  RECEIVABLE_STATUS_LABELS,
  formatInrPaise,
  formatMethodLabel,
} from '../financeModel';
import type { FinanceReceivableRecord, FinanceScheduleItem } from '../financeModel';

export interface FinanceRecordWorkspaceProps {
  record: FinanceReceivableRecord;
  externalTools: ExternalToolsConfig;
  isConnectedAdmin: boolean;
  previewMode: boolean;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  commercialApi?: CommercialOperationsAdapter;
  publishingApi?: PublishingOperationsAdapter;
  todayIso: string;
  onBack: () => void;
  onOpenRecordPayment: () => void;
  onConnectedPlanUpdated: (plan: CommercialPlan) => void;
  onConnectedReceiptsLoaded: (
    projectId: string,
    items: { id: string; method: string; status: string; amountPaise: number; recordedAt: string }[],
  ) => void;
}

function statusToneForReceivable(status: FinanceReceivableRecord['status']): StatusTone {
  if (status === 'paid') return 'success';
  if (status === 'overdue') return 'danger';
  if (status === 'partially_paid') return 'warning';
  return 'neutral';
}

function statusToneForScheduleItem(status: FinanceScheduleItem['status']): StatusTone {
  if (status === 'paid') return 'success';
  if (status === 'overdue') return 'danger';
  if (status === 'partial') return 'warning';
  return 'neutral';
}

function scheduleStatusLabel(status: FinanceScheduleItem['status']): string {
  if (status === 'paid') return 'Paid';
  if (status === 'overdue') return 'Overdue';
  if (status === 'partial') return 'Partially paid';
  return 'Pending';
}

function txStatusTone(status: string): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'recorded') return 'info';
  if (status === 'reversed' || status === 'refunded' || status === 'failed') return 'danger';
  return 'warning';
}

function txStatusLabel(status: string, isGatewayVerified: boolean): string {
  if (status === 'verified' || isGatewayVerified) return 'Verified';
  if (status === 'recorded') return 'Recorded (unverified)';
  if (status === 'reversed') return 'Reversed';
  if (status === 'refunded') return 'Refunded';
  if (status === 'failed') return 'Failed';
  return 'Pending';
}

export default function FinanceRecordWorkspace({
  record,
  isConnectedAdmin,
  previewMode,
  commercial,
  onCommercialChange,
  commercialApi,
  publishingApi,
  todayIso,
  onBack,
  onOpenRecordPayment,
  onConnectedPlanUpdated,
  onConnectedReceiptsLoaded,
}: FinanceRecordWorkspaceProps) {
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger' | 'info'; message: string } | null>(
    null,
  );
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [receiptCursor, setReceiptCursor] = useState<string | null>(null);
  const [reconcileDialog, setReconcileDialog] = useState<
    null | 'zoho' | 'books' | 'reverse' | 'refund'
  >(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileError, setReconcileError] = useState('');
  const [reconcileRef, setReconcileRef] = useState('');
  const [reconcileReceiptId, setReconcileReceiptId] = useState('');
  const [reconcileReason, setReconcileReason] = useState('');
  const [reconcileInstallmentId, setReconcileInstallmentId] = useState('');

  const [creditResult, setCreditResult] = useState<FinancialReviewResult | null>(null);
  const [taxBusy, setTaxBusy] = useState(false);
  const [taxError, setTaxError] = useState('');

  const cmdLockRef = useRef(false);
  const attemptRef = useRef<{ payload: string; key: string } | null>(null);

  const isSandbox = record.paymentEnvironment === 'sandbox';

  const loadConnectedReceipts = useCallback(
    async (cursor?: string) => {
      if (!isConnectedAdmin || !commercialApi?.configured) return;
      setLoadingReceipts(true);
      try {
        const page = await commercialApi.receipts(record.projectId, cursor);
        if (cursor) {
          const merged = [
            ...record.transactions.map((t) => ({
              id: t.id,
              method: String(t.method),
              status: String(t.status),
              amountPaise: t.amountPaise,
              recordedAt: t.date,
            })),
            ...page.items,
          ];
          const deduped = Array.from(new Map(merged.map((i) => [i.id, i])).values());
          onConnectedReceiptsLoaded(record.projectId, deduped);
        } else {
          onConnectedReceiptsLoaded(record.projectId, page.items);
        }
        setReceiptCursor(page.nextCursor);
      } catch (err) {
        setFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Unable to load payment receipts.',
        });
      } finally {
        setLoadingReceipts(false);
      }
    },
    [
      isConnectedAdmin,
      commercialApi,
      record.projectId,
      record.transactions,
      onConnectedReceiptsLoaded,
    ],
  );

  // Load connected plan detail & receipts once when entering a connected record
  const fetchedProjectRef = useRef<string>('');
  useEffect(() => {
    if (!isConnectedAdmin || !commercialApi?.configured) return;
    if (fetchedProjectRef.current === record.projectId) return;
    fetchedProjectRef.current = record.projectId;
    let active = true;
    setLoadingReceipts(true);
    Promise.allSettled([
      commercialApi.plan(record.projectId),
      commercialApi.receipts(record.projectId),
    ]).then(([planRes, receiptsRes]) => {
      if (!active) return;
      if (planRes.status === 'fulfilled' && planRes.value.plan) {
        onConnectedPlanUpdated(planRes.value.plan);
      }
      if (receiptsRes.status === 'fulfilled') {
        onConnectedReceiptsLoaded(record.projectId, receiptsRes.value.items);
        setReceiptCursor(receiptsRes.value.nextCursor);
      }
      setLoadingReceipts(false);
    });
    return () => {
      active = false;
    };
  }, [
    isConnectedAdmin,
    commercialApi,
    record.projectId,
    onConnectedPlanUpdated,
    onConnectedReceiptsLoaded,
  ]);

  function openReconcileModal(kind: 'zoho' | 'books' | 'reverse' | 'refund', presetRef = '') {
    setReconcileDialog(kind);
    setReconcileError('');
    setReconcileRef(presetRef);
    setReconcileReceiptId(kind === 'refund' ? presetRef : '');
    setReconcileReason('');
    setReconcileInstallmentId('');
    attemptRef.current = null;
  }

  async function runConnectedMutation<T>(
    route: string,
    payload: unknown,
    onDone: (res: T) => void,
    setBusyFn: (v: boolean) => void,
    setErrFn: (v: string) => void,
  ) {
    if (cmdLockRef.current || !commercialApi?.configured) return;
    const serialized = JSON.stringify([record.projectId, route, payload]);
    if (attemptRef.current?.payload !== serialized) {
      attemptRef.current = { payload: serialized, key: crypto.randomUUID() };
    }
    cmdLockRef.current = true;
    setBusyFn(true);
    setErrFn('');
    try {
      const res = await commercialApi.change<T>(
        record.projectId,
        route,
        'POST',
        payload,
        attemptRef.current.key,
      );
      attemptRef.current = null;
      onDone(res);
    } catch (err) {
      setErrFn(err instanceof Error ? err.message : 'Commercial action unavailable.');
    } finally {
      cmdLockRef.current = false;
      setBusyFn(false);
    }
  }

  function handleReconcileSubmit(e: FormEvent) {
    e.preventDefault();
    if (!reconcileDialog || record.revision === null) return;
    const cleanRef = reconcileRef.trim();
    if (!cleanRef) {
      setReconcileError('Enter the required reference.');
      return;
    }
    const route = reconcileDialog === 'books' ? 'books' : `payments/${reconcileDialog}`;
    const payload = {
      expectedRevision: record.revision,
      reference: cleanRef,
      invoiceId: cleanRef,
      receiptId: reconcileDialog === 'refund' ? reconcileReceiptId.trim() : cleanRef,
      reason: reconcileReason.trim(),
      installmentId: reconcileInstallmentId,
    };
    void runConnectedMutation<CommercialPlan>(
      route,
      payload,
      (updatedPlan) => {
        onConnectedPlanUpdated(updatedPlan);
        setReconcileDialog(null);
        setFeedback({
          tone: 'success',
          message:
            reconcileDialog === 'books'
              ? 'Invoice reference reference synchronized.'
              : reconcileDialog === 'reverse'
                ? 'Offline payment reversed.'
                : reconcileDialog === 'refund'
                  ? 'Zoho refund reconciled.'
                  : 'Zoho payment verified.',
        });
        void loadConnectedReceipts();
      },
      setReconcileBusy,
      setReconcileError,
    );
  }

  function handlePreviewReverse(paymentId: string) {
    if (!previewMode) return;
    setFeedback(null);
    try {
      const next = updatePaymentRecordStatus(
        commercial,
        paymentId,
        'reversed',
        todayIso,
        { mode: 'preview' },
      );
      onCommercialChange(next);
      setFeedback({
        tone: 'info',
        message: 'Payment entry reversed and schedule balance recalculated.',
      });
    } catch (err) {
      setFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to reverse payment.',
      });
    }
  }

  function handleSaveCreditReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (record.revision === null) return;
    setCreditResult(null);
    const values = new FormData(e.currentTarget);
    const payload = {
      refundId: values.get('refundId'),
      invoiceReviewId: values.get('invoiceReviewId'),
      reason: values.get('reason'),
      reviewReference: values.get('reviewReference'),
      confirmed: values.get('confirmed') === 'on',
      expectedRevision: record.revision,
    };
    void runConnectedMutation<FinancialReviewResult>(
      'credit-review',
      payload,
      (res) => setCreditResult(res),
      setTaxBusy,
      setTaxError,
    );
  }

  const hasLegacyPayment = record.transactions.some(tx => tx.method === 'zoho_payments');
  const menuItems: ContextMenuItem[] = [
    ...(isConnectedAdmin && !isSandbox && hasLegacyPayment
      ? [
          {
            id: 'reconcile-zoho',
            label: 'Verify past Zoho payment',
            icon: <RefreshCw size={14} />,
            onSelect: () => openReconcileModal('zoho'),
          },
          {
            id: 'sync-books',
            label: 'Sync Zoho Books',
            icon: <ReceiptText size={14} />,
            onSelect: () => openReconcileModal('books'),
          },
          {
            id: 'reconcile-refund',
            label: 'Reconcile Zoho refund',
            icon: <RotateCcw size={14} />,
            onSelect: () => openReconcileModal('refund'),
            dividerBefore: true,
          },
        ]
      : []),
    {
      id: 'open-agreement',
      label: 'Open Agreement',
      icon: <FileSignature size={14} />,
      dividerBefore: isConnectedAdmin && !isSandbox && hasLegacyPayment,
      onSelect: () => {
        location.hash = record.agreementId
          ? `/agreements/${encodeURIComponent(record.agreementId)}`
          : '/agreements';
      },
    },
    {
      id: 'open-project',
      label: 'Open Project',
      icon: <FolderKanban size={14} />,
      onSelect: () => {
        location.hash = `/projects/${encodeURIComponent(record.projectId)}/overview`;
      },
    },
  ];

  return (
    <div
      className="space-y-7 pb-6"
      data-testid="finance-record-workspace"
      data-project-id={record.projectId}
    >
      {/* Top Bar: Back to Receivables + Record Identity + Contextual Actions */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--ds-text-muted)] transition-colors duration-[var(--motion-fast)] hover:text-[var(--ds-navy)]"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          <span>Receivables</span>
        </button>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="truncate text-[24px] font-semibold tracking-[-0.025em] text-[var(--ds-text)]">
                {record.authorName}
              </h1>
              <Status
                tone={statusToneForReceivable(record.status)}
                label={RECEIVABLE_STATUS_LABELS[record.status]}
              />
            </div>
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              {record.bookTitle} · {record.agreementRef}
              {record.agreementExecuted ? ' · Publishing agreement' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<Plus size={15} />}
              disabled={record.outstandingPaise <= 0 || isSandbox}
              onClick={onOpenRecordPayment}
            >
              Record payment
            </Button>
            <ContextMenu
              ariaLabel="More financial actions"
              trigger={<MoreHorizontal size={16} aria-hidden="true" />}
              items={menuItems}
              align="right"
            />
          </div>
        </div>
      </div>

      {isSandbox && (
        <InlineFeedback
          tone="warning"
          message="Sandbox test ledger — not real payments."
        />
      )}

      {feedback && (
        <InlineFeedback tone={feedback.tone} message={feedback.message} />
      )}

      {/* Financial Summary Strip */}
      <section
        aria-label="Financial summary"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
      >
        <div className="grid grid-cols-1 divide-y divide-[var(--ds-border-subtle)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Agreed amount
            </div>
            <div className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums">
              {formatInrPaise(record.agreedPaise)}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Received
            </div>
            <div className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums">
              {formatInrPaise(record.receivedPaise)}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Outstanding
            </div>
            <div
              className={
                'mt-1 text-[22px] font-semibold tracking-[-0.02em] tabular-nums ' +
                (record.overduePaise > 0
                  ? 'text-[var(--ds-danger-text)]'
                  : 'text-[var(--ds-text)]')
              }
            >
              {formatInrPaise(record.outstandingPaise)}
            </div>
          </div>
        </div>

        {/* Payment Progress */}
        <div className="border-t border-[var(--ds-border-subtle)] px-5 py-4">
          <Progress
            value={record.progressPercent}
            max={100}
            label="Payment progress"
            tone={
              record.status === 'paid'
                ? 'success'
                : record.status === 'overdue'
                  ? 'copper'
                  : 'navy'
            }
          />
        </div>
      </section>

      {/* Payment Schedule (Read-Only from Authoritative Agreement) */}
      <section aria-labelledby="payment-schedule-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="payment-schedule-heading"
            className="text-[15px] font-semibold text-[var(--ds-text)]"
          >
            Payment schedule
          </h2>
          {record.agreementId && (
            <a
              href={`#/agreements/${encodeURIComponent(record.agreementId)}`}
              className="text-[12px] font-medium text-[var(--ds-navy)] hover:underline"
            >
              View agreement terms
            </a>
          )}
        </div>

        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
          {record.installments.length === 0 ? (
            <p className="px-5 py-6 text-[13px] text-[var(--ds-text-muted)]">
              No payment instalments scheduled.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--ds-border-subtle)]">
              {record.installments.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-medium text-[var(--ds-text)]">
                        {item.label}
                      </span>
                      <Status
                        tone={statusToneForScheduleItem(item.status)}
                        label={scheduleStatusLabel(item.status)}
                        inline
                      />
                    </div>
                    <div className="text-[12px] text-[var(--ds-text-muted)]">
                      {item.milestone ? `${item.milestone} · ` : ''}
                      Due {item.dueDate || '—'}
                      {item.paidPaise > 0 && item.outstandingPaise > 0
                        ? ` · ${formatInrPaise(item.paidPaise)} received`
                        : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-left sm:text-right tabular-nums">
                    <div className="text-[14px] font-semibold text-[var(--ds-text)]">
                      {formatInrPaise(item.amountPaise)}
                    </div>
                    {item.outstandingPaise > 0 && item.paidPaise > 0 && (
                      <div className="text-[11px] text-[var(--ds-text-muted)]">
                        {formatInrPaise(item.outstandingPaise)} pending
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Transaction History */}
      <section aria-labelledby="transaction-history-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="transaction-history-heading"
            className="text-[15px] font-semibold text-[var(--ds-text)]"
          >
            Transaction history
          </h2>
          {isConnectedAdmin && commercialApi?.configured && (
            <Button
              size="sm"
              variant="ghost"
              disabled={loadingReceipts}
              leadingIcon={<RefreshCw size={13} className={loadingReceipts ? 'animate-spin' : ''} />}
              onClick={() => void loadConnectedReceipts()}
            >
              Refresh
            </Button>
          )}
        </div>

        <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
          {loadingReceipts && record.transactions.length === 0 ? (
            <div className="space-y-2.5 p-5" aria-busy="true">
              <div className="ds-skeleton h-4 w-40" />
              <div className="ds-skeleton h-10 w-full" />
            </div>
          ) : record.transactions.length === 0 ? (
            <p className="px-5 py-6 text-[13px] text-[var(--ds-text-muted)]">
              No payments recorded yet.
            </p>
          ) : (
            <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--ds-border)] text-[12px] font-medium text-[var(--ds-text-muted)]">
                  <th className="px-5 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Reference</th>
                  <th className="px-4 py-2.5 font-medium">Method</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="px-5 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {record.transactions.map((tx) => {
                  const canReversePreview =
                    previewMode &&
                    !isConnectedAdmin &&
                    tx.status === 'recorded';
                  const canReverseConnected =
                    isConnectedAdmin &&
                    !isSandbox &&
                    tx.status === 'recorded';
                  return (
                    <tr key={tx.id} className="hover:bg-[var(--ds-surface-hover)]/50">
                      <td className="px-5 py-3 text-[var(--ds-text)] tabular-nums whitespace-nowrap">
                        {tx.date || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--ds-text)] break-all">
                          {tx.reference}
                        </div>
                        {tx.receiptNumber && tx.receiptNumber !== tx.reference && (
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            {tx.receiptNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[var(--ds-text)] whitespace-nowrap">
                        {formatMethodLabel(String(tx.method))}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Status
                          tone={txStatusTone(String(tx.status))}
                          label={txStatusLabel(String(tx.status), tx.isGatewayVerified)}
                          inline
                        />
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[var(--ds-text)] tabular-nums whitespace-nowrap">
                        {formatInrPaise(tx.amountPaise)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {canReversePreview && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handlePreviewReverse(tx.id)}
                          >
                            Reverse
                          </Button>
                        )}
                        {canReverseConnected && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openReconcileModal('reverse', tx.id)}
                          >
                            Reverse
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {receiptCursor && isConnectedAdmin && (
            <div className="border-t border-[var(--ds-border-subtle)] px-5 py-3">
              <Button
                size="sm"
                variant="secondary"
                disabled={loadingReceipts}
                onClick={() => void loadConnectedReceipts(receiptCursor)}
              >
                Load more receipts
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Linked Documents */}
      <section aria-labelledby="linked-documents-heading" className="space-y-3">
        <h2
          id="linked-documents-heading"
          className="text-[15px] font-semibold text-[var(--ds-text)]"
        >
          Linked documents
        </h2>
        <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <FileSignature size={16} className="shrink-0 text-[var(--ds-slate)]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--ds-text)]">
                  {record.agreementExecuted ? 'Executed agreement' : 'Publishing agreement'}
                </div>
                <div className="text-[12px] text-[var(--ds-text-muted)]">
                  {record.agreementRef}
                </div>
              </div>
            </div>
            <a
              href={
                record.agreementId
                  ? `#/agreements/${encodeURIComponent(record.agreementId)}`
                  : '#/agreements'
              }
              className="text-[13px] font-medium text-[var(--ds-navy)] hover:underline whitespace-nowrap"
            >
              Open
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <ReceiptText size={16} className="shrink-0 text-[var(--ds-slate)]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--ds-text)]">
                  Invoice reference
                </div>
                <div className="text-[12px] text-[var(--ds-text-muted)]">
                  {record.approvedInvoiceReferences.length > 0
                    ? record.approvedInvoiceReferences.join(', ')
                    : 'No reference recorded'}
                </div>
              </div>
            </div>
          </div>

          {record.receiptNumbers.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <ReceiptText size={16} className="shrink-0 text-[var(--ds-slate)]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--ds-text)]">
                    Payment receipts
                  </div>
                  <div className="text-[12px] text-[var(--ds-text-muted)] break-all">
                    {record.receiptNumbers.join(', ')}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {isConnectedAdmin && !previewMode && publishingApi?.configured && record.paymentEnvironment === 'live'
        && record.agreedPaise > 0 && record.revision !== null && (
          <ProjectInvoices key={record.projectId} api={publishingApi} projectId={record.projectId} author={false} />
        )}
      {isConnectedAdmin && commercialApi?.configured && record.revision !== null && !isSandbox && (
        <section
          aria-label="Accounting reviews"
          className="space-y-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5"
        >
          <h2 className="text-[15px] font-semibold text-[var(--ds-text)]">
            Accounting history and credit reviews
          </h2>
          {taxError && <InlineFeedback tone="danger" message={taxError} />}

          <div className="border-t border-[var(--ds-border-subtle)] pt-3">
            <FinancialReviewHistory
              key={`${record.projectId}:${record.revision}`}
              api={commercialApi}
              projectId={record.projectId}
              revision={record.revision}
            />
          </div>

          <details className="border-t border-[var(--ds-border-subtle)] pt-3">
            <summary className="cursor-pointer text-[13px] font-medium text-[var(--ds-text)]">
              Credit note review
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                Link a verified refund to its saved tax review. Does not issue a credit note.
              </p>
              <form onSubmit={handleSaveCreditReview} className="space-y-2.5">
                <Input name="refundId" label="Verified refund record ID" required />
                <Input name="invoiceReviewId" label="Tax review ID" required />
                <Input name="reason" label="Reason for review" required maxLength={400} />
                <Input
                  name="reviewReference"
                  label="Accounting review reference"
                  required
                  maxLength={160}
                />
                <label className="flex items-center gap-2 text-[12px] text-[var(--ds-text)]">
                  <input type="checkbox" name="confirmed" required />
                  <span>Confirm credit note review request</span>
                </label>
                <Button type="submit" size="sm" variant="secondary" disabled={taxBusy}>
                  Request credit note review
                </Button>
              </form>
              {creditResult && (
                <InlineFeedback
                  tone="info"
                  message={`Review saved · ${creditResult.id} · Accountant decision required`}
                />
              )}
            </div>
          </details>
        </section>
      )}

      {/* Connected Reconciliation Dialog */}
      <Dialog
        open={reconcileDialog !== null}
        onOpenChange={(next) => {
          if (!reconcileBusy && !next) setReconcileDialog(null);
        }}
        title={
          reconcileDialog === 'books'
            ? 'Sync Zoho Books reference'
            : reconcileDialog === 'reverse'
              ? 'Reverse offline payment'
              : reconcileDialog === 'refund'
                ? 'Reconcile Zoho refund'
                : 'Verify Zoho payment'
        }
        maxWidth="sm"
      >
        <form onSubmit={handleReconcileSubmit} className="space-y-4">
          <Input
            label={
              reconcileDialog === 'books'
                ? 'Zoho Books invoice ID'
                : reconcileDialog === 'reverse'
                  ? 'Receipt ID'
                  : reconcileDialog === 'refund'
                    ? 'Zoho refund ID'
                    : 'Zoho payment reference'
            }
            value={reconcileRef}
            onChange={(e) => setReconcileRef(e.target.value)}
            required
          />

          {reconcileDialog === 'refund' && (
            <Input
              label="Original receipt ID"
              value={reconcileReceiptId}
              onChange={(e) => setReconcileReceiptId(e.target.value)}
              required
            />
          )}

          {reconcileDialog === 'reverse' && (
            <Input
              label="Reason for reversal"
              value={reconcileReason}
              onChange={(e) => setReconcileReason(e.target.value)}
              required
            />
          )}

          {reconcileDialog === 'zoho' && record.installments.length > 0 && (
            <Select
              label="Apply to instalment"
              value={reconcileInstallmentId}
              onValueChange={(val) => setReconcileInstallmentId(val)}
              options={[
                { value: '', label: 'Earliest outstanding instalment' },
                ...record.installments
                  .filter((i) => i.outstandingPaise > 0)
                  .map((i) => ({ value: i.id, label: i.label })),
              ]}
            />
          )}

          {reconcileError && <InlineFeedback tone="danger" message={reconcileError} />}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--ds-border-subtle)]">
            <Button
              type="button"
              variant="secondary"
              disabled={reconcileBusy}
              onClick={() => setReconcileDialog(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={reconcileBusy}>
              Apply
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
