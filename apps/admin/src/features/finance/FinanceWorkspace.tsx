import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { AstralinkLoader, AstralinkBusyIcon } from '../../../../main/src/components/common/AstralinkLoader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  IndianRupee,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  InlineFeedback,
  Select,
  Status,
} from '@/design-system';
import type { StatusTone } from '@/design-system';
import { AdminModuleHeader, AdminModuleStrip } from '../../components/AdminModuleHeader';
import type {
  CommercialDashboard,
  CommercialOperationsAdapter,
  CommercialPlan,
} from '../../backend/commercialOperations';
import type { ExternalToolsConfig } from '../../domain/externalTools';
import type { AgreementState } from '../agreements/agreementModel';
import type { CrmState } from '../authors/crmModel';
import { updatePaymentRecordStatus } from '../commercial/commercialStore';
import type { CommercialState } from '../commercial/types';
import type { Project } from '../projects/projectModel';
import FinanceRecordWorkspace from './components/FinanceRecordWorkspace';
import RecordOfflinePaymentDialog from './components/RecordOfflinePaymentDialog';
import {
  FINANCE_TABS,
  RECEIVABLE_STATUS_LABELS,
  buildFinanceRecordHash,
  buildFinanceTabHash,
  deriveConnectedFinanceData,
  derivePreviewFinanceData,
  filterAndSortReceivables,
  formatInrPaise,
  formatMethodLabel,
} from './financeModel';
import type {
  FinanceInvoiceRow,
  FinanceReceivableRecord,
  FinanceTab,
  ReceivableFilterStatus,
  ReceivableSortKey,
} from './financeModel';
import { cn } from '@/lib/utils';

export interface FinanceWorkspaceProps {
  tab: FinanceTab;
  recordProjectId: string;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  projects: readonly Project[];
  crm: CrmState;
  agreements: AgreementState;
  externalTools: ExternalToolsConfig;
  isConnectedAdmin: boolean;
  previewMode: boolean;
  commercialApi?: CommercialOperationsAdapter;
  publishingApi?: PublishingOperationsAdapter;
  defaultActor: string;
}

type ConnectedReceiptItem = {
  id: string;
  method: string;
  status: string;
  amountPaise: number;
  recordedAt: string;
};

const STATUS_FILTER_OPTIONS: readonly { id: ReceivableFilterStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unpaid', label: 'Unpaid' },
  { id: 'partially_paid', label: 'Partially paid' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'paid', label: 'Paid' },
];

function receivableStatusTone(status: FinanceReceivableRecord['status']): StatusTone {
  if (status === 'paid') return 'success';
  if (status === 'overdue') return 'danger';
  if (status === 'partially_paid') return 'warning';
  return 'neutral';
}

function invoiceStatusTone(status: FinanceInvoiceRow['status']): StatusTone {
  if (status === 'Paid') return 'success';
  if (status === 'Partially paid') return 'warning';
  if (status === 'Issued' || status === 'Review recorded') return 'info';
  return 'neutral';
}

function txStatusTone(status: string): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'recorded') return 'info';
  if (status === 'reversed' || status === 'refunded' || status === 'failed') return 'danger';
  return 'warning';
}

function txStatusLabel(status: string, verified: boolean): string {
  if (status === 'verified' || verified) return 'Verified';
  if (status === 'recorded') return 'Recorded (unverified)';
  if (status === 'reversed') return 'Reversed';
  if (status === 'refunded') return 'Refunded';
  if (status === 'failed') return 'Failed';
  return 'Pending';
}

export default function FinanceWorkspace({
  tab,
  recordProjectId,
  commercial,
  onCommercialChange,
  projects,
  crm,
  agreements,
  externalTools,
  isConnectedAdmin,
  previewMode,
  commercialApi,
  publishingApi,
  defaultActor,
}: FinanceWorkspaceProps) {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Connected data state
  const [connectedDashboard, setConnectedDashboard] = useState<CommercialDashboard | null>(null);
  const [connectedLoading, setConnectedLoading] = useState(false);
  const [connectedError, setConnectedError] = useState('');
  const [loadedPlansByProject, setLoadedPlansByProject] = useState<Map<string, CommercialPlan>>(
    () => new Map(),
  );
  const [receiptsByProject, setReceiptsByProject] = useState<
    Map<string, readonly ConnectedReceiptItem[]>
  >(() => new Map());
  const [loadingAllReceipts, setLoadingAllReceipts] = useState(false);

  // Directory filters
  const [receivablesQuery, setReceivablesQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ReceivableFilterStatus>('all');
  const [sortBy, setSortBy] = useState<ReceivableSortKey>('outstanding');

  const [txQuery, setTxQuery] = useState('');
  const [txMethodFilter, setTxMethodFilter] = useState('all');
  const [txStatusFilter, setTxStatusFilter] = useState('all');

  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('all');

  // Offline payment dialog & feedback
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentDialogProjectId, setPaymentDialogProjectId] = useState<string | undefined>(
    undefined,
  );
  const [banner, setBanner] = useState<{ tone: 'success' | 'info' | 'danger'; message: string } | null>(
    null,
  );

  const loadConnectedDashboard = useCallback(async () => {
    if (!isConnectedAdmin || !commercialApi?.configured) return;
    setConnectedLoading(true);
    setConnectedError('');
    try {
      const dash = await commercialApi.dashboard();
      setConnectedDashboard(dash);
    } catch (err) {
      setConnectedError(
        err instanceof Error ? err.message : 'Unable to load commercial ledger.',
      );
    } finally {
      setConnectedLoading(false);
    }
  }, [isConnectedAdmin, commercialApi]);

  useEffect(() => {
    if (!isConnectedAdmin) return;
    void loadConnectedDashboard();
  }, [isConnectedAdmin, loadConnectedDashboard]);

  // If deep-linked to a specific projectId in connected mode that isn't in dashboard queues (e.g. Paid), fetch its schedule directly
  const deepLinkedFetchRef = useRef<string>('');
  useEffect(() => {
    if (!isConnectedAdmin || !commercialApi?.configured || !recordProjectId) return;
    if (deepLinkedFetchRef.current === recordProjectId) return;
    deepLinkedFetchRef.current = recordProjectId;
    let active = true;
    void commercialApi
      .plan(recordProjectId)
      .then(({ plan }) => {
        if (!active || !plan) return;
        setLoadedPlansByProject((prev) => {
          const next = new Map(prev);
          next.set(plan.projectId, plan);
          return next;
        });
      })
      .catch(() => {
        // Handled cleanly by not-found view if absent
      });
    return () => {
      active = false;
    };
  }, [isConnectedAdmin, commercialApi, recordProjectId]);

  const financeData = useMemo(() => {
    if (isConnectedAdmin) {
      return deriveConnectedFinanceData({
        dashboard: connectedDashboard,
        loadedPlansByProject,
        receiptsByProject,
        projects,
        authors: crm.authors,
        agreements,
        todayIso,
      });
    }
    return derivePreviewFinanceData({
      commercial,
      projects,
      authors: crm.authors,
      agreements,
      todayIso,
    });
  }, [
    isConnectedAdmin,
    connectedDashboard,
    loadedPlansByProject,
    receiptsByProject,
    commercial,
    projects,
    crm.authors,
    agreements,
    todayIso,
  ]);

  // In connected mode, when the Transactions tab is opened, hydrate project receipts for visible plans
  const hydratedProjectsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isConnectedAdmin || !commercialApi?.configured || tab !== 'transactions' || recordProjectId) {
      return;
    }
    const missingProjectIds = financeData.receivables
      .map((r) => r.projectId)
      .filter((id) => !hydratedProjectsRef.current.has(id))
      .slice(0, 15);
    if (missingProjectIds.length === 0) return;

    let active = true;
    setLoadingAllReceipts(true);
    for (const id of missingProjectIds) hydratedProjectsRef.current.add(id);

    Promise.allSettled(
      missingProjectIds.map((pid) =>
        commercialApi.receipts(pid).then((res) => ({ pid, items: res.items })),
      ),
    ).then((results) => {
      if (!active) return;
      setReceiptsByProject((prev) => {
        const next = new Map(prev);
        for (const r of results) {
          if (r.status === 'fulfilled') {
            next.set(r.value.pid, r.value.items);
          }
        }
        return next;
      });
      setLoadingAllReceipts(false);
    });
    return () => {
      active = false;
    };
  }, [isConnectedAdmin, commercialApi, tab, recordProjectId, financeData.receivables]);

  const handleConnectedPlanUpdated = useCallback((plan: CommercialPlan) => {
    setLoadedPlansByProject((prev) => {
      const next = new Map(prev);
      next.set(plan.projectId, plan);
      return next;
    });
  }, []);

  const handleConnectedReceiptsLoaded = useCallback(
    (projectId: string, items: ConnectedReceiptItem[]) => {
      hydratedProjectsRef.current.add(projectId);
      setReceiptsByProject((prev) => {
        const next = new Map(prev);
        next.set(projectId, items);
        return next;
      });
    },
    [],
  );

  const openRecordPayment = (projectId?: string) => {
    setPaymentDialogProjectId(projectId);
    setPaymentDialogOpen(true);
  };

  const navigateToTab = (nextTab: FinanceTab) => {
    location.hash = buildFinanceTabHash(nextTab).replace(/^#/, '');
  };

  const openFinancialRecord = (projectId: string) => {
    location.hash = buildFinanceRecordHash(projectId).replace(/^#/, '');
  };

  const filteredReceivables = useMemo(
    () =>
      filterAndSortReceivables(
        financeData.receivables,
        receivablesQuery,
        statusFilter,
        sortBy,
      ),
    [financeData.receivables, receivablesQuery, statusFilter, sortBy],
  );

  const filteredTransactions = useMemo(() => {
    const q = txQuery.trim().toLowerCase();
    return financeData.transactions.filter((tx) => {
      if (txMethodFilter !== 'all' && String(tx.method) !== txMethodFilter) return false;
      if (txStatusFilter !== 'all' && String(tx.status) !== txStatusFilter) return false;
      if (!q) return true;
      return [
        tx.authorName,
        tx.bookTitle,
        tx.agreementRef,
        tx.reference,
        tx.receiptNumber,
        formatMethodLabel(String(tx.method)),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [financeData.transactions, txQuery, txMethodFilter, txStatusFilter]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceQuery.trim().toLowerCase();
    return financeData.invoices.filter((inv) => {
      if (invoiceStatusFilter !== 'all' && inv.status !== invoiceStatusFilter) return false;
      if (!q) return true;
      return [
        inv.invoiceNumber,
        inv.authorName,
        inv.bookTitle,
        inv.linkedReference,
        inv.linkedKind,
        inv.status,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [financeData.invoices, invoiceQuery, invoiceStatusFilter]);


  // Dedicated full-width Individual Financial Record view (never keeps directory beside it)
  if (recordProjectId) {
    const activeRecord = financeData.receivables.find(
      (rec) => rec.projectId === recordProjectId,
    );

    if (!activeRecord) {
      return (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => navigateToTab('receivables')}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--ds-text-muted)] hover:text-[var(--ds-navy)]"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Receivables</span>
          </button>

          {connectedLoading ? (
            <AstralinkLoader label="Loading finance records…" />
          ) : (
            <EmptyState
              icon={<IndianRupee className="size-4" />}
              title="Financial record not found"
              description={`No publishing payment schedule exists for ${recordProjectId}.`}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigateToTab('receivables')}
                >
                  Back to Receivables
                </Button>
              }
            />
          )}
        </div>
      );
    }

    return (
      <>
        <FinanceRecordWorkspace
          record={activeRecord}
          externalTools={externalTools}
          isConnectedAdmin={isConnectedAdmin}
          previewMode={previewMode}
          commercial={commercial}
          onCommercialChange={onCommercialChange}
          commercialApi={commercialApi}
          publishingApi={publishingApi}
          todayIso={todayIso}
          onBack={() => navigateToTab('receivables')}
          onOpenRecordPayment={() => openRecordPayment(activeRecord.projectId)}
          onConnectedPlanUpdated={handleConnectedPlanUpdated}
          onConnectedReceiptsLoaded={handleConnectedReceiptsLoaded}
        />

        <RecordOfflinePaymentDialog
          open={paymentDialogOpen}
          onOpenChange={setPaymentDialogOpen}
          receivables={financeData.receivables}
          defaultProjectId={activeRecord.projectId}
          isConnectedAdmin={isConnectedAdmin}
          previewMode={previewMode}
          commercial={commercial}
          onCommercialChange={onCommercialChange}
          commercialApi={commercialApi}
          defaultActor={defaultActor}
          todayIso={todayIso}
          onConnectedSuccess={(updatedPlan) => {
            handleConnectedPlanUpdated(updatedPlan);
            void loadConnectedDashboard();
          }}
        />
      </>
    );
  }

  return (
    <div className="space-y-6" data-testid="finance-workspace">
      <AdminModuleHeader
        title="Finance"
        subtitle="Publishing receivables, payment transactions, and GST invoices."
        icon={<IndianRupee size={20} />}
        actions={
          isConnectedAdmin && commercialApi?.configured ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={connectedLoading}
              aria-label="Refresh finance records"
              leadingIcon={
                connectedLoading ? <AstralinkBusyIcon /> : <RefreshCw size={14} />
              }
              onClick={() => {
                hydratedProjectsRef.current.clear();
                void loadConnectedDashboard();
              }}
            >
              Refresh
            </Button>
          ) : undefined
        }
      />

      {isConnectedAdmin && !commercialApi?.configured && (
        <InlineFeedback
          tone="warning"
          message="Payment records are unavailable. Contact the administrator."
        />
      )}

      {connectedError && (
        <InlineFeedback tone="danger" message={connectedError} />
      )}

      {banner && <InlineFeedback tone={banner.tone} message={banner.message} />}

      {/* Minimal 3-Metric Summary Strip */}
      <section
        aria-label="Finance summary"
        className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
      >
        <div className="grid grid-cols-1 divide-y divide-[var(--ds-border-subtle)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Total receivable
            </div>
            <div
              className="mt-1 text-[24px] font-semibold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums"
              data-testid="finance-metric-total"
            >
              {formatInrPaise(financeData.summary.totalReceivablePaise)}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Received
            </div>
            <div
              className="mt-1 text-[24px] font-semibold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums"
              data-testid="finance-metric-received"
            >
              {formatInrPaise(financeData.summary.receivedPaise)}
            </div>
          </div>
          <div className="px-5 py-4">
            <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Outstanding
            </div>
            <div
              className={cn(
                'mt-1 text-[24px] font-semibold tracking-[-0.02em] tabular-nums',
                financeData.summary.overduePaise > 0
                  ? 'text-[var(--ds-danger-text)]'
                  : 'text-[var(--ds-text)]',
              )}
              data-testid="finance-metric-outstanding"
            >
              {formatInrPaise(financeData.summary.outstandingPaise)}
            </div>
          </div>
        </div>
      </section>

      <AdminModuleStrip
        ariaLabel="Finance sections"
        tabs={[
          {
            id: FINANCE_TABS[0].id,
            label: `1. ${FINANCE_TABS[0].label}`,
            count: financeData.receivables.length,
            active: tab === FINANCE_TABS[0].id,
            onSelect: () => navigateToTab(FINANCE_TABS[0].id),
          },
          {
            id: FINANCE_TABS[1].id,
            label: `2. ${FINANCE_TABS[1].label}`,
            count: financeData.transactions.length,
            active: tab === FINANCE_TABS[1].id,
            onSelect: () => navigateToTab(FINANCE_TABS[1].id),
          },
          {
            id: FINANCE_TABS[2].id,
            label: `3. ${FINANCE_TABS[2].label}`,
            count: financeData.invoices.length,
            active: tab === FINANCE_TABS[2].id,
            onSelect: () => navigateToTab(FINANCE_TABS[2].id),
          },
        ]}
        actions={
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Plus className="size-3.5" />}
            onClick={() => openRecordPayment(undefined)}
          >
            Record Offline Payment
          </Button>
        }
      />

      {tab === FINANCE_TABS[0].id && (
              <div className="space-y-4" data-testid="finance-tab-receivables">
            {/* Search, Filter & Sort Toolbar */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter receivables by status">
                {STATUS_FILTER_OPTIONS.map((opt) => {
                  const active = statusFilter === opt.id;
                  const count =
                    opt.id === 'all'
                      ? financeData.receivables.length
                      : financeData.summary.countsByStatus[opt.id];
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusFilter(opt.id)}
                      className={cn(
                        'inline-flex min-h-[32px] items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] font-medium transition-colors duration-[var(--motion-fast)] whitespace-nowrap',
                        active
                          ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
                          : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-text-muted)] hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-text)]',
                      )}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={cn(
                          'tabular-nums text-[11px]',
                          active ? 'text-white/80' : 'text-[var(--ds-text-muted)]',
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px] sm:flex-none sm:w-[220px]">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ds-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={receivablesQuery}
                    onChange={(e) => setReceivablesQuery(e.target.value)}
                    placeholder="Search author or book…"
                    aria-label="Search receivables"
                    className="h-[34px] w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] pl-8 pr-3 text-[13px] text-[var(--ds-text)] outline-none placeholder:text-[var(--ds-text-muted)] focus:border-[var(--ds-navy)]"
                  />
                </div>

                <Select
                  aria-label="Sort receivables"
                  value={sortBy}
                  onValueChange={(v) => setSortBy(v as ReceivableSortKey)}
                  wrapperClassName="w-[160px]"
                  className="!min-h-[34px] !py-1 !text-[12px]"
                  options={[
                    { value: 'outstanding', label: 'Sort: Outstanding' },
                    { value: 'due_date', label: 'Sort: Next due' },
                    { value: 'author', label: 'Sort: Author' },
                    { value: 'progress', label: 'Sort: Progress' },
                  ]}
                />
              </div>
            </div>

            {connectedDashboard?.truncated && (
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                Showing up to 50 records per queue from connected commercial queues.
              </p>
            )}

            {connectedLoading && financeData.receivables.length === 0 ? (
              <AstralinkLoader label="Loading finance records…" />
            ) : filteredReceivables.length === 0 ? (
              <EmptyState
                icon={<IndianRupee className="size-4" />}
                title="No matching receivables"
                description={
                  receivablesQuery || statusFilter !== 'all'
                    ? 'Adjust the search term or status filter.'
                    : 'Publishing payment obligations appear here once an agreement is executed.'
                }
              />
            ) : (
              <div className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
                <ul className="divide-y divide-[var(--ds-border-subtle)]" role="list">
                  {filteredReceivables.map((rec) => (
                    <li key={rec.projectId}>
                      <button
                        type="button"
                        onClick={() => openFinancialRecord(rec.projectId)}
                        data-testid={`receivable-row-${rec.projectId}`}
                        className="group flex w-full flex-col gap-3 px-5 py-4 text-left transition-colors duration-[var(--motion-fast)] hover:bg-[var(--ds-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ds-navy)] sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-[14px] font-semibold text-[var(--ds-text)] group-hover:text-[var(--ds-navy)]">
                              {rec.authorName}
                            </span>
                            <Status
                              tone={receivableStatusTone(rec.status)}
                              label={RECEIVABLE_STATUS_LABELS[rec.status]}
                              inline
                            />
                            {rec.paymentEnvironment === 'sandbox' && (
                              <span className="text-[11px] font-medium text-[var(--ds-warning-text)]">
                                Sandbox
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--ds-text-muted)]">
                            <span className="truncate">{rec.bookTitle}</span>
                            <span aria-hidden="true">·</span>
                            <span>{rec.agreementRef}</span>
                            {rec.nextDueDate && rec.outstandingPaise > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">Due {rec.nextDueDate}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-5 sm:justify-end shrink-0">
                          <div className="hidden w-[112px] md:block">
                            <div
                              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ds-neutral-bg)]"
                              aria-hidden="true"
                            >
                              <div
                                className={cn(
                                  'h-full rounded-full transition-all duration-[var(--motion-progress)] ease-[var(--ease-standard)]',
                                  rec.status === 'paid'
                                    ? 'bg-[var(--ds-success-text)]'
                                    : rec.status === 'overdue'
                                      ? 'bg-[var(--ds-copper)]'
                                      : 'bg-[var(--ds-navy)]',
                                )}
                                style={{ width: `${rec.progressPercent}%` }}
                              />
                            </div>
                            <div className="mt-1 text-right text-[11px] text-[var(--ds-text-muted)] tabular-nums">
                              {rec.progressPercent}%
                            </div>
                          </div>

                          <div className="text-left sm:text-right tabular-nums">
                            <div
                              className={cn(
                                'text-[15px] font-semibold',
                                rec.overduePaise > 0
                                  ? 'text-[var(--ds-danger-text)]'
                                  : 'text-[var(--ds-text)]',
                              )}
                            >
                              {formatInrPaise(rec.outstandingPaise)}
                            </div>
                            <div className="text-[11px] text-[var(--ds-text-muted)]">
                              {formatInrPaise(rec.receivedPaise)} received ·{' '}
                              {formatInrPaise(rec.agreedPaise)} total
                            </div>
                          </div>

                          <ChevronRight
                            size={16}
                            className="shrink-0 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)] group-hover:translate-x-0.5 group-hover:text-[var(--ds-navy)]"
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
              </div>
      )}

      {tab === FINANCE_TABS[1].id && (
              <div className="space-y-4" data-testid="finance-tab-transactions">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] sm:w-[220px]">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ds-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={txQuery}
                    onChange={(e) => setTxQuery(e.target.value)}
                    placeholder="Search reference or author…"
                    aria-label="Search transactions"
                    className="h-[34px] w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] pl-8 pr-3 text-[13px] text-[var(--ds-text)] outline-none placeholder:text-[var(--ds-text-muted)] focus:border-[var(--ds-navy)]"
                  />
                </div>

                <Select
                  aria-label="Filter by payment method"
                  value={txMethodFilter}
                  onValueChange={(v) => setTxMethodFilter(v)}
                  wrapperClassName="w-[148px]"
                  className="!min-h-[34px] !py-1 !text-[12px]"
                  options={[
                    { value: 'all', label: 'All methods' },
                    ...(financeData.transactions.some(tx => tx.method === 'zoho_payments') || txMethodFilter === 'zoho_payments'
                      ? [{ value: 'zoho_payments', label: 'Zoho Payments (past records)' }] : []),
                    { value: 'upi', label: 'UPI' },
                    { value: 'bank_transfer', label: 'Bank transfer' },
                    { value: 'cash', label: 'Cash' },
                    { value: 'online_reference', label: 'Online reference' },
                  ]}
                />

                <Select
                  aria-label="Filter by transaction status"
                  value={txStatusFilter}
                  onValueChange={(v) => setTxStatusFilter(v)}
                  wrapperClassName="w-[144px]"
                  className="!min-h-[34px] !py-1 !text-[12px]"
                  options={[
                    { value: 'all', label: 'All statuses' },
                    { value: 'verified', label: 'Verified' },
                    { value: 'recorded', label: 'Recorded' },
                    { value: 'pending', label: 'Pending' },
                    { value: 'reversed', label: 'Reversed' },
                    { value: 'refunded', label: 'Refunded' },
                  ]}
                />
              </div>

              <Button
                size="sm"
                variant="primary"
                leadingIcon={<Plus size={15} />}
                disabled={
                  !financeData.receivables.some(
                    (r) => r.outstandingPaise > 0 && r.paymentEnvironment !== 'sandbox',
                  )
                }
                onClick={() => openRecordPayment(undefined)}
              >
                Record payment
              </Button>
            </div>

            {loadingAllReceipts && filteredTransactions.length === 0 ? (
              <AstralinkLoader label="Loading finance records…" />
            ) : filteredTransactions.length === 0 ? (
              <EmptyState
                icon={<IndianRupee className="size-4" />}
                title="No transactions found"
                description={
                  txQuery || txMethodFilter !== 'all' || txStatusFilter !== 'all'
                    ? 'Adjust the search or filter selection.'
                    : 'Verified and recorded publishing payments appear here.'
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
                <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--ds-border)] text-[12px] font-medium text-[var(--ds-text-muted)]">
                      <th className="px-5 py-2.5 font-medium">Date</th>
                      <th className="px-4 py-2.5 font-medium">Author &amp; book</th>
                      <th className="px-4 py-2.5 font-medium">Reference</th>
                      <th className="px-4 py-2.5 font-medium">Method</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                      <th className="px-5 py-2.5 text-right font-medium">Record</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                    {filteredTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[var(--ds-surface-hover)]/50">
                        <td className="px-5 py-3 text-[var(--ds-text)] tabular-nums whitespace-nowrap">
                          {tx.date || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[var(--ds-text)]">{tx.authorName}</div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            {tx.bookTitle} · {tx.agreementRef}
                          </div>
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
                          <div className="inline-flex items-center gap-2">
                            {previewMode && !isConnectedAdmin && tx.status === 'recorded' && (
                              <button
                                type="button"
                                onClick={() => {
                                  try {
                                    const next = updatePaymentRecordStatus(
                                      commercial,
                                      tx.id,
                                      'reversed',
                                      todayIso,
                                      { mode: 'preview' },
                                    );
                                    onCommercialChange(next);
                                    setBanner({
                                      tone: 'info',
                                      message: `Reversed ${tx.reference}.`,
                                    });
                                  } catch (err) {
                                    setBanner({
                                      tone: 'danger',
                                      message:
                                        err instanceof Error ? err.message : 'Unable to reverse entry.',
                                    });
                                  }
                                }}
                                className="text-[12px] font-medium text-[var(--ds-text-muted)] hover:text-[var(--ds-danger-text)]"
                              >
                                Reverse
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openFinancialRecord(tx.projectId)}
                              className="text-[12px] font-medium text-[var(--ds-navy)] hover:underline"
                            >
                              Open
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
              </div>
      )}

      {tab === FINANCE_TABS[2].id && (
              <div className="space-y-4" data-testid="finance-tab-invoices">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] sm:w-[220px]">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ds-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={invoiceQuery}
                    onChange={(e) => setInvoiceQuery(e.target.value)}
                    placeholder="Search invoice or author…"
                    aria-label="Search invoices"
                    className="h-[34px] w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] pl-8 pr-3 text-[13px] text-[var(--ds-text)] outline-none placeholder:text-[var(--ds-text-muted)] focus:border-[var(--ds-navy)]"
                  />
                </div>

                <Select
                  aria-label="Filter invoices by status"
                  value={invoiceStatusFilter}
                  onValueChange={(v) => setInvoiceStatusFilter(v)}
                  wrapperClassName="w-[152px]"
                  className="!min-h-[34px] !py-1 !text-[12px]"
                  options={[
                    { value: 'all', label: 'All statuses' },
                    { value: 'Paid', label: 'Paid' },
                    { value: 'Partially paid', label: 'Partially paid' },
                    { value: 'Issued', label: 'Issued' },
                    { value: 'Pending sync', label: 'Pending sync' },
                  ]}
                />
              </div>

              <span className="text-[12px] text-[var(--ds-text-muted)]">
                Share GST invoice PDFs from the book’s payment record.
              </span>
            </div>

            {filteredInvoices.length === 0 ? (
              <EmptyState
                icon={<ReceiptText className="size-4" />}
                title="No invoice references found"
                description="Invoice references appear here when recorded."
              />
            ) : (
              <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
                <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--ds-border)] text-[12px] font-medium text-[var(--ds-text-muted)]">
                      <th className="px-5 py-2.5 font-medium">Invoice</th>
                      <th className="px-4 py-2.5 font-medium">Author</th>
                      <th className="px-4 py-2.5 font-medium">Linked record</th>
                      <th className="px-4 py-2.5 font-medium">Date</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                      <th className="px-4 py-2.5 text-right font-medium">Outstanding</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-5 py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                    {filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-[var(--ds-surface-hover)]/50">
                        <td className="px-5 py-3">
                          <div
                            className={cn(
                              'font-medium',
                              inv.hasZohoReference
                                ? 'text-[var(--ds-text)]'
                                : 'text-[var(--ds-text-muted)]',
                            )}
                          >
                            {inv.invoiceNumber}
                          </div>
                          {inv.receiptNumbers.length > 0 && (
                            <div className="text-[11px] text-[var(--ds-text-muted)]">
                              {inv.receiptNumbers.length} receipt
                              {inv.receiptNumbers.length === 1 ? '' : 's'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[var(--ds-text)]">{inv.authorName}</td>
                        <td className="px-4 py-3">
                          <div className="text-[var(--ds-text)]">{inv.bookTitle}</div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            {inv.linkedKind} · {inv.linkedReference}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[var(--ds-text)] tabular-nums whitespace-nowrap">
                          {inv.invoiceDate || '—'}
                        </td>
                        <td className="px-4 py-3 text-right text-[var(--ds-text)] tabular-nums whitespace-nowrap">
                          {formatInrPaise(inv.totalPaise)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[var(--ds-text)] tabular-nums whitespace-nowrap">
                          {formatInrPaise(inv.outstandingPaise)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Status
                            tone={invoiceStatusTone(inv.status)}
                            label={inv.status}
                            inline
                          />
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2.5">
                            {inv.linkedKind === 'Publishing agreement' ? (
                              <button
                                type="button"
                                onClick={() => openFinancialRecord(inv.projectId)}
                                className="text-[12px] font-medium text-[var(--ds-navy)] hover:underline"
                              >
                                Record
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
              </div>
      )}

      {/* Offline Payment Recording Dialog */}
      <RecordOfflinePaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        receivables={financeData.receivables}
        defaultProjectId={paymentDialogProjectId}
        isConnectedAdmin={isConnectedAdmin}
        previewMode={previewMode}
        commercial={commercial}
        onCommercialChange={onCommercialChange}
        commercialApi={commercialApi}
        defaultActor={defaultActor}
        todayIso={todayIso}
        onConnectedSuccess={(updatedPlan) => {
          handleConnectedPlanUpdated(updatedPlan);
          setBanner({
            tone: 'success',
            message: 'Offline payment recorded (unverified).',
          });
          void loadConnectedDashboard();
        }}
        onPreviewSuccess={(_pid, receiptNumber) => {
          setBanner({
            tone: 'success',
            message: `Payment recorded (${receiptNumber}).`,
          });
        }}
      />
    </div>
  );
}
