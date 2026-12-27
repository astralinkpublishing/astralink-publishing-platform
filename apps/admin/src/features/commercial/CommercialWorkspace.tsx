import { useMemo } from 'react';
import {
  ArrowRight,
  ChevronRight,
  CreditCard,
  FileSignature,
  IndianRupee,
  Layers,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import type { ModuleId } from '../../domain/workspace';
import type { ExternalToolsConfig } from '../../domain/externalTools';
import type { CommercialOperationsAdapter } from '../../backend/commercialOperations';
import type { CrmState } from '../authors/crmModel';
import type { ProjectState } from '../projects/projectModel';
import {
  PAYMENT_STATUS_LABELS,
  PUBLISHING_REQUEST_STAGE_LABELS,
} from './types';
import type { CommercialState, PaymentRecord, PublishingRequest } from './types';
import { deriveReceivablesSummary } from './commercialStore';
import PublishingRequestsPanel from './components/PublishingRequestsPanel';
import ReceivablesPanel from './components/ReceivablesPanel';
import { ConnectedCommercialDashboard } from './components/ConnectedCommercial';
import {
  Button,
  EmptyState,
  Section,
  Status,
  Table,
} from '@/design-system';
import type { StatusTone, TableColumn } from '@/design-system';

export type CommercialTab =
  | 'overview'
  | 'requests'
  | 'quotations'
  | 'payment-plans'
  | 'receivables'
  | 'additional-services'
  | 'payment-history'
  | 'invoices';

export function parseCommercialTab(value: string): CommercialTab {
  switch (value) {
    case 'requests':
    case 'quotations':
    case 'payment-plans':
    case 'receivables':
    case 'additional-services':
    case 'payment-history':
    case 'invoices':
      return value;
    default:
      return 'overview';
  }
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function paymentTone(status: PaymentRecord['status']): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'recorded' || status === 'pending') return 'warning';
  if (status === 'failed' || status === 'reversed' || status === 'refunded') return 'danger';
  return 'neutral';
}

export interface CommercialWorkspaceProps {
  tab: CommercialTab;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  projects: ProjectState;
  crm: CrmState;
  externalTools: ExternalToolsConfig;
  isConnectedAdmin: boolean;
  previewMode: boolean;
  commercialApi?: CommercialOperationsAdapter;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  onNavigate: (id: ModuleId, record?: string, tab?: string) => void;
  onOpenCommercialProject: (projectId: string, tab: string) => void;
}

export default function CommercialWorkspace({
  tab,
  commercial,
  onCommercialChange,
  projects,
  crm,
  isConnectedAdmin,
  previewMode,
  commercialApi,
  getBearerToken,
  defaultActor,
  onNavigate,
  onOpenCommercialProject,
}: CommercialWorkspaceProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const authorNameMap = useMemo(
    () => Object.fromEntries(crm.authors.map((a) => [a.id, a.name])),
    [crm.authors],
  );
  const projectTitleMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p.title])),
    [projects],
  );

  const receivables = useMemo(
    () => deriveReceivablesSummary(commercial, todayIso),
    [commercial, todayIso],
  );

  const totalCollectedInr = useMemo(
    () =>
      commercial.payments
        .filter((p) => p.status === 'verified' || p.status === 'recorded')
        .reduce((acc, p) => acc + p.amountInr, 0),
    [commercial.payments],
  );

  const additionalServiceRows = useMemo(() => {
    const rows: {
      id: string;
      requestId: string;
      bookTitle: string;
      authorName: string;
      serviceName: string;
      priceInr: number;
      stage: string;
    }[] = [];
    for (const req of commercial.requests) {
      for (const svc of req.planTerms.additionalServices) {
        rows.push({
          id: `${req.id}:${svc.id}`,
          requestId: req.id,
          bookTitle: req.bookTitle,
          authorName: req.authorName,
          serviceName: svc.name,
          priceInr: svc.priceInr,
          stage: PUBLISHING_REQUEST_STAGE_LABELS[req.stage],
        });
      }
    }
    return rows;
  }, [commercial.requests]);

  const invoiceReferences = useMemo(() => {
    const refs: {
      id: string;
      invoiceRef: string;
      source: 'Publishing payment' | 'Author copy order';
      title: string;
      author: string;
      amountInr: number;
      status: string;
      date: string;
    }[] = [];

    for (const pay of commercial.payments) {
      refs.push({
        id: `pay:${pay.id}`,
        invoiceRef: pay.zohoInvoiceRef || pay.receiptNumber || 'No invoice reference',
        source: 'Publishing payment',
        title: projectTitleMap[pay.projectId] ?? pay.projectId,
        author: authorNameMap[pay.authorId] ?? pay.authorId,
        amountInr: pay.amountInr,
        status: PAYMENT_STATUS_LABELS[pay.status],
        date: pay.recordedAt.slice(0, 10),
      });
    }

    for (const order of commercial.copyOrders) {
      refs.push({
        id: `copy:${order.id}`,
        invoiceRef: order.invoiceRef || 'No invoice reference',
        source: 'Author copy order',
        title: projectTitleMap[order.projectId] ?? order.projectId,
        author: authorNameMap[order.authorId] ?? order.authorId,
        amountInr: order.finalTotalInr,
        status: order.paymentStatus.replace(/_/g, ' '),
        date: order.createdAt.slice(0, 10),
      });
    }
    return refs;
  }, [commercial.payments, commercial.copyOrders, projectTitleMap, authorNameMap]);

  if (tab === 'requests') {
    return (
      <PublishingRequestsPanel
        commercial={commercial}
        onCommercialChange={onCommercialChange}
        previewMode={previewMode}
        getBearerToken={getBearerToken}
        defaultActor={defaultActor}
      />
    );
  }

  if (tab === 'receivables') {
    if (isConnectedAdmin && commercialApi) {
      return (
        <ConnectedCommercialDashboard
          api={commercialApi}
          openProject={onOpenCommercialProject}
        />
      );
    }
    return (
      <ReceivablesPanel
        commercial={commercial}
        previewMode={previewMode}
        onCommercialChange={onCommercialChange}
        authorNameMap={authorNameMap}
        projectTitleMap={projectTitleMap}
        onOpenProjectPayment={(projectId) => onNavigate('projects', projectId, 'payment')}
      />
    );
  }

  if (tab === 'quotations') {
    const columns: TableColumn<PublishingRequest>[] = [
      {
        key: 'title',
        header: 'Title / Request',
        render: (req) => (
          <a href="#/commercial/requests" className="record-link block">
            {req.bookTitle}
            <small>
              {req.authorName} · {req.id} · Rev {req.currentRevision}
            </small>
          </a>
        ),
      },
      {
        key: 'plan',
        header: 'Base plan',
        render: (req) => (
          <span className="tabular-nums text-[var(--ds-text)]">
            {req.planTerms.originalSnapshot.planName} (
            {formatInr(req.planTerms.originalSnapshot.basePriceInr)})
          </span>
        ),
      },
      {
        key: 'adjustments',
        header: 'Add-ons / Discount',
        render: (req) => {
          const addOnTotal = req.planTerms.additionalServices.reduce((s, a) => s + a.priceInr, 0);
          return (
            <span className="tabular-nums text-[var(--ds-text-muted)]">
              +{formatInr(addOnTotal)} / −{formatInr(req.planTerms.negotiatedDiscountInr)}
            </span>
          );
        },
      },
      {
        key: 'agreed',
        header: 'Agreed total',
        align: 'right',
        render: (req) => (
          <strong className="tabular-nums text-[var(--ds-text)]">
            {formatInr(req.planTerms.agreedTotalInr)}
          </strong>
        ),
      },
      {
        key: 'stage',
        header: 'Stage',
        render: (req) => (
          <Status
            tone={req.agreementExecuted ? 'success' : 'info'}
            label={PUBLISHING_REQUEST_STAGE_LABELS[req.stage]}
          />
        ),
      },
    ];

    return (
      <Section
        title="Publishing quotations & negotiated terms"
        description="Review the plan and price agreed for each book."
        action={
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              location.hash = '/commercial/requests';
            }}
          >
            Open Publishing requests
          </Button>
        }
      >
        {commercial.requests.length === 0 ? (
          <EmptyState
            icon={<FileSignature className="size-4" />}
            title="Quotations are managed in Publishing requests"
            description={
              isConnectedAdmin
                ? 'Open Publishing requests to review live negotiated terms, add-on services, and server-verified agreements.'
                : 'No publishing quotations recorded yet.'
            }
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  location.hash = '/commercial/requests';
                }}
              >
                Open Publishing requests
              </Button>
            }
          />
        ) : (
          <Table
            caption="Publishing quotations"
            columns={columns}
            rows={commercial.requests}
            rowKey={(r) => r.id}
          />
        )}
      </Section>
    );
  }

  if (tab === 'payment-plans') {
    if (isConnectedAdmin && commercialApi) {
      return (
        <ConnectedCommercialDashboard
          api={commercialApi}
          openProject={onOpenCommercialProject}
        />
      );
    }

    const columns: TableColumn<CommercialState['paymentPlans'][number]>[] = [
      {
        key: 'project',
        header: 'Project',
        render: (plan) => (
          <button
            type="button"
            className="record-link"
            onClick={() => onNavigate('projects', plan.projectId, 'payment')}
          >
            {projectTitleMap[plan.projectId] ?? plan.projectId}
            <small>
              {authorNameMap[plan.authorId] ?? plan.authorId} · {plan.coordinator}
            </small>
          </button>
        ),
      },
      {
        key: 'mode',
        header: 'Schedule mode',
        render: (plan) => (
          <span className="capitalize text-[var(--ds-text)]">
            {plan.mode.replace(/_/g, ' ')} ({plan.installments.length} installment
            {plan.installments.length === 1 ? '' : 's'})
          </span>
        ),
      },
      {
        key: 'deal',
        header: 'Net deal',
        align: 'right',
        render: (plan) => (
          <strong className="tabular-nums text-[var(--ds-text)]">
            {formatInr(plan.agreedDealInr + plan.additionalChargesInr - plan.approvedDiscountInr)}
          </strong>
        ),
      },
      {
        key: 'reconciliation',
        header: 'Reconciliation',
        render: (plan) => (
          <Status
            tone={plan.reconciliationStatus === 'balanced' ? 'success' : 'warning'}
            label={plan.reconciliationStatus.replace(/_/g, ' ')}
          />
        ),
      },
    ];

    return (
      <Section
        title="Flexible payment plans"
        description="Installment schedules, advances, and milestone billing linked to publishing projects."
        action={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              location.hash = '/commercial/receivables';
            }}
          >
            View receivables
          </Button>
        }
      >
        {commercial.paymentPlans.length === 0 ? (
          <EmptyState
            icon={<CreditCard className="size-4" />}
            title="No payment plans recorded"
            description="Open any publishing project's Payment tab to configure full, advance, or installment schedules."
          />
        ) : (
          <Table
            caption="Flexible payment plans"
            columns={columns}
            rows={commercial.paymentPlans}
            rowKey={(p) => p.id}
          />
        )}
      </Section>
    );
  }

  if (tab === 'additional-services') {
    const columns: TableColumn<(typeof additionalServiceRows)[number]>[] = [
      {
        key: 'service',
        header: 'Additional service',
        render: (row) => (
          <a href="#/commercial/requests" className="record-link block">
            {row.serviceName}
            <small>{row.requestId}</small>
          </a>
        ),
      },
      {
        key: 'project',
        header: 'Title / Author',
        render: (row) => (
          <span>
            {row.bookTitle} · <span className="text-[var(--ds-text-muted)]">{row.authorName}</span>
          </span>
        ),
      },
      {
        key: 'stage',
        header: 'Request stage',
        render: (row) => <Status tone="info" label={row.stage} />,
      },
      {
        key: 'price',
        header: 'Amount',
        align: 'right',
        render: (row) => (
          <strong className="tabular-nums text-[var(--ds-text)]">{formatInr(row.priceInr)}</strong>
        ),
      },
    ];

    return (
      <Section
        title="Additional publishing services"
        description="Editorial, cover, distribution, and marketing add-ons attached to publishing agreements."
        action={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              location.hash = '/commercial/requests';
            }}
          >
            Manage in requests
          </Button>
        }
      >
        {additionalServiceRows.length === 0 ? (
          <EmptyState
            icon={<Layers className="size-4" />}
            title="No additional services listed"
            description="Add-on services added during publishing plan customization appear here."
          />
        ) : (
          <Table
            caption="Additional services"
            columns={columns}
            rows={additionalServiceRows}
            rowKey={(r) => r.id}
          />
        )}
      </Section>
    );
  }

  if (tab === 'payment-history') {
    if (isConnectedAdmin && commercialApi) {
      return (
        <ConnectedCommercialDashboard
          api={commercialApi}
          openProject={onOpenCommercialProject}
        />
      );
    }

    const columns: TableColumn<PaymentRecord>[] = [
      {
        key: 'date',
        header: 'Date',
        render: (row) => (
          <span className="tabular-nums text-[var(--ds-text-muted)]">{row.recordedAt.slice(0, 10)}</span>
        ),
      },
      {
        key: 'project',
        header: 'Project / Reference',
        render: (row) => (
          <button
            type="button"
            className="record-link"
            onClick={() => onNavigate('projects', row.projectId, 'payment')}
          >
            {projectTitleMap[row.projectId] ?? row.projectId}
            <small>
              {authorNameMap[row.authorId] ?? row.authorId} · {row.referenceNumber || row.receiptNumber}
            </small>
          </button>
        ),
      },
      {
        key: 'method',
        header: 'Method',
        render: (row) => (
          <span className="capitalize text-[var(--ds-text)]">{row.method.replace(/_/g, ' ')}</span>
        ),
      },
      {
        key: 'amount',
        header: 'Amount',
        align: 'right',
        render: (row) => (
          <strong className="tabular-nums text-[var(--ds-text)]">{formatInr(row.amountInr)}</strong>
        ),
      },
      {
        key: 'status',
        header: 'Verification',
        render: (row) => (
          <Status tone={paymentTone(row.status)} label={PAYMENT_STATUS_LABELS[row.status]} />
        ),
      },
    ];

    return (
      <Section
        title="Payment history"
        description="Chronological record of recorded and gateway-verified publishing payments."
      >
        {commercial.payments.length === 0 ? (
          <EmptyState
            icon={<Wallet className="size-4" />}
            title="No payments recorded yet"
            description="Recorded UPI, bank transfer, cash, and gateway-verified payments appear here."
          />
        ) : (
          <Table
            caption="Payment history"
            columns={columns}
            rows={commercial.payments}
            rowKey={(r) => r.id}
          />
        )}
      </Section>
    );
  }

  if (tab === 'invoices') {
    const columns: TableColumn<(typeof invoiceReferences)[number]>[] = [
      {
        key: 'ref',
        header: 'Invoice or receipt reference',
        render: (row) => (
          <span className="font-mono text-[12px] font-semibold text-[var(--ds-navy)]">
            {row.invoiceRef}
          </span>
        ),
      },
      {
        key: 'title',
        header: 'Title / Author',
        render: (row) => (
          <div>
            <div className="font-medium text-[var(--ds-text)]">{row.title}</div>
            <div className="text-[12px] text-[var(--ds-text-muted)]">
              {row.author} · {row.source}
            </div>
          </div>
        ),
      },
      {
        key: 'date',
        header: 'Date',
        render: (row) => <span className="tabular-nums text-[var(--ds-text-muted)]">{row.date}</span>,
      },
      {
        key: 'amount',
        header: 'Amount',
        align: 'right',
        render: (row) => (
          <strong className="tabular-nums text-[var(--ds-text)]">{formatInr(row.amountInr)}</strong>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <Status tone="neutral" label={row.status} />,
      },
    ];

    return (
      <div className="flex flex-col gap-6">
        <Section
          title="Linked invoice & receipt references"
          description="Read-only references captured on publishing payments and author copy orders."
        >
          {invoiceReferences.length === 0 ? (
            <EmptyState
              icon={<ReceiptText className="size-4" />}
              title="No linked invoice references"
              description="Invoice numbers recorded against payments or author copy orders appear here."
            />
          ) : (
            <Table
              caption="Invoice references"
              columns={columns}
              rows={invoiceReferences}
              rowKey={(r) => r.id}
            />
          )}
        </Section>
      </div>
    );
  }

  // Default: Commercial Overview
  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Commercial summary"
        className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
      >
        <div className="grid grid-cols-1 divide-y divide-[var(--ds-border-subtle)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <button
            type="button"
            onClick={() => {
              location.hash = '/commercial/requests';
            }}
            className="ds-focusable flex flex-col gap-1 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
          >
            <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Publishing requests
            </span>
            <strong className="text-[26px] font-bold tracking-[-0.03em] tabular-nums text-[var(--ds-text)]">
              {commercial.requests.length}
            </strong>
            <span className="text-[12px] text-[var(--ds-slate)]">
              Agreement-first onboarding pipeline
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              location.hash = '/commercial/payment-history';
            }}
            className="ds-focusable flex flex-col gap-1 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
          >
            <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Payments recorded
            </span>
            <strong className="text-[26px] font-bold tracking-[-0.03em] tabular-nums text-[var(--ds-text)]">
              {formatInr(totalCollectedInr)}
            </strong>
            <span className="text-[12px] text-[var(--ds-slate)] tabular-nums">
              {commercial.payments.length} ledger entr{commercial.payments.length === 1 ? 'y' : 'ies'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              location.hash = '/commercial/receivables';
            }}
            className="ds-focusable flex flex-col gap-1 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
          >
            <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">
              Pending receivables
            </span>
            <strong className="text-[26px] font-bold tracking-[-0.03em] tabular-nums text-[var(--ds-text)]">
              {formatInr(receivables.totalOutstandingInr)}
            </strong>
            <span className="text-[12px] text-[var(--ds-slate)] tabular-nums">
              {formatInr(receivables.overdueInr)} overdue
            </span>
          </button>
        </div>
      </section>

      {isConnectedAdmin && commercialApi && (
        <ConnectedCommercialDashboard
          api={commercialApi}
          openProject={onOpenCommercialProject}
        />
      )}

      <section aria-labelledby="commercial-workflow-heading" className="space-y-3">
        <h2
          id="commercial-workflow-heading"
          className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--ds-text-muted)]"
        >
          Agreement-first commercial workflow
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: 'Publishing requests',
              desc: 'Intake, plan customization, consultations, and agreement handoff.',
              href: '#/commercial/requests',
              icon: IndianRupee,
            },
            {
              title: 'Quotations',
              desc: 'Agreed plans, discounts and totals.',
              href: '#/commercial/quotations',
              icon: FileSignature,
            },
            {
              title: 'Payment plans',
              desc: 'Full, advance, installment, and milestone schedules.',
              href: '#/commercial/payment-plans',
              icon: CreditCard,
            },
            {
              title: 'Receivables',
              desc: 'Due installments, overdue balances, and follow-up logs.',
              href: '#/commercial/receivables',
              icon: Wallet,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.href}
                href={item.href}
                className="group flex flex-col justify-between gap-2 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 transition-colors duration-[var(--motion-fast)] hover:border-[var(--ds-border-strong)] hover:bg-[var(--ds-surface-hover)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--ds-text)] group-hover:text-[var(--ds-navy)]">
                      <Icon className="size-4 text-[var(--ds-navy)]" aria-hidden="true" />
                      <span>{item.title}</span>
                    </span>
                    <ChevronRight
                      className="size-3.5 shrink-0 text-[var(--ds-text-muted)]"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ds-text-muted)]">
                    {item.desc}
                  </p>
                </div>
              </a>
            );
          })}
        </div>
      </section>

      <Section
        title="Additional commercial ledgers"
        description="Services, payments and invoice references."
      >
        <div className="divide-y divide-[var(--ds-border-subtle)] -mx-5 -my-5">
          {[
            {
              title: 'Additional services',
              desc: 'Add-on editorial, cover, and marketing deliverables attached to agreements.',
              href: '#/commercial/additional-services',
              icon: Layers,
            },
            {
              title: 'Payment history',
              desc: 'Chronological ledger of recorded and gateway-verified publishing payments.',
              href: '#/commercial/payment-history',
              icon: Wallet,
            },
            {
              title: 'Invoices & receipts',
              desc: 'View invoice and receipt references.',
              href: '#/commercial/invoices',
              icon: ReceiptText,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.href}
                href={item.href}
                className="flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-[var(--ds-surface-hover)]"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-[var(--ds-canvas)] text-[var(--ds-navy)]">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[13px] font-semibold text-[var(--ds-text)]">
                    {item.title}
                  </strong>
                  <small className="block text-[12px] text-[var(--ds-text-muted)]">
                    {item.desc}
                  </small>
                </span>
                <ChevronRight className="size-4 shrink-0 text-[var(--ds-text-muted)]" aria-hidden="true" />
              </a>
            );
          })}
        </div>
      </Section>

      <div className="flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          trailingIcon={<ArrowRight className="size-3.5" />}
          onClick={() => onNavigate('agreements')}
        >
          Open Agreements directory
        </Button>
      </div>
    </div>
  );
}
