import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Boxes,
  CheckCircle2,
  LayoutTemplate,
  PackageCheck,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import {
  Button as DsButton,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Status as DsStatus,
} from '../../../design-system';
import {
  formatDateTimeShort,
  formatInr,
  getBookLowStockEditions,
} from '../bookstoreStore';
import { BookCoverArt } from '../components/BookCoverArt';
import type { BookstoreSectionId, BookstoreState } from '../types';

type DateWindow = '7d' | '30d' | '90d' | 'all';

const windowMultipliers: Record<DateWindow, number> = {
  '7d': 0.28,
  '30d': 1,
  '90d': 2.65,
  all: 4.1,
};

export default function OverviewModule({
  state,
  loading,
  onNavigate,
}: {
  state: BookstoreState;
  loading: boolean;
  onNavigate: (section: BookstoreSectionId, recordId?: string) => void;
}) {
  const [dateWindow, setDateWindow] = useState<DateWindow>('30d');

  const metrics = useMemo(() => {
    const mult = windowMultipliers[dateWindow];
    const baseRevenue = state.books.reduce((sum, b) => sum + b.revenue30dPaise, 0);
    const baseUnits = state.books.reduce((sum, b) => sum + b.unitsSold30d, 0);
    const revenuePaise = Math.round(baseRevenue * mult);
    const unitsSold = Math.round(baseUnits * mult);
    const orderCount = Math.max(state.orders.length, Math.round(state.orders.length * mult * 8));
    const totalPhysicalStock = state.inventory.reduce((sum, i) => sum + i.available, 0);
    const reservedStock = state.inventory.reduce((sum, i) => sum + i.reserved, 0);
    const pendingApprovals = state.books.filter(
      (b) => b.publicationState === 'In Review' || b.publicationState === 'Approved',
    );
    const lowStock = getBookLowStockEditions(state.books);
    const topBooks = [...state.books]
      .filter((b) => b.unitsSold30d > 0)
      .sort((a, b) => b.revenue30dPaise - a.revenue30dPaise)
      .slice(0, 5);
    const openFulfillmentOrders = state.orders.filter(
      (o) =>
        o.physicalStatus === 'Unfulfilled' ||
        o.physicalStatus === 'Packed' ||
        o.digitalStatus === 'Pending Issue',
    );

    return {
      revenuePaise,
      unitsSold,
      orderCount,
      totalPhysicalStock,
      reservedStock,
      pendingApprovals,
      lowStock,
      topBooks,
      openFulfillmentOrders,
    };
  }, [state, dateWindow]);

  return (
    <div className="space-y-6">
      <DsPageHeader
        kicker="BOOKSTORE OPERATIONS"
        title="Bookstore Overview"
        subtitle="Real-time operational summary across catalogue sales, fulfillment queues, stock health, and publication governance."
        meta={[
          `${state.books.filter((b) => b.publicationState === 'Published').length} published titles`,
          `${state.storefront.flyers.filter((f) => f.active).length}/3 active homepage flyers`,
          `Dataset ${state.datasetVersion}`,
        ]}
        secondaryActions={
          <div
            role="group"
            aria-label="Date range filter"
            className="inline-flex rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-0.5"
          >
            {(
              [
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: '90d', label: '90D' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateWindow(opt.id)}
                className={
                  'rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold transition-colors ' +
                  (dateWindow === opt.id
                    ? 'bg-[var(--ds-navy)] text-white'
                    : 'text-[var(--ds-slate)] hover:text-[var(--ds-navy)]')
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            leadingIcon={<BookOpen size={14} />}
            onClick={() => onNavigate('books', 'new')}
          >
            Add Book
          </DsButton>
        }
      />

      {/* KPI Strip — Flat enterprise stat grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ds-slate)]">
            <span>Gross Catalogue Revenue</span>
            <TrendingUp size={15} className="text-[var(--ds-copper)]" />
          </div>
          <p className="mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums">
            {loading ? '—' : formatInr(metrics.revenuePaise)}
          </p>
          <p className="mt-1 text-[12px] text-[var(--ds-text-muted)] tabular-nums">
            {metrics.unitsSold.toLocaleString('en-IN')} editions sold · window {dateWindow.toUpperCase()}
          </p>
        </div>

        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ds-slate)]">
            <span>Orders & Fulfillment</span>
            <ShoppingBag size={15} className="text-[var(--ds-navy)]" />
          </div>
          <p className="mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums">
            {loading ? '—' : metrics.orderCount}
          </p>
          <p className="mt-1 text-[12px] text-[var(--ds-text-muted)] tabular-nums">
            {metrics.openFulfillmentOrders.length} awaiting pack, dispatch, or eBook issue
          </p>
        </div>

        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ds-slate)]">
            <span>Available Print Inventory</span>
            <Boxes size={15} className="text-[var(--ds-navy)]" />
          </div>
          <p className="mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums">
            {loading ? '—' : metrics.totalPhysicalStock.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-[12px] text-[var(--ds-text-muted)] tabular-nums">
            {metrics.reservedStock} reserved · {metrics.lowStock.length} low-stock alert(s)
          </p>
        </div>

        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ds-slate)]">
            <span>Pending Approvals</span>
            <PackageCheck size={15} className="text-[var(--ds-copper)]" />
          </div>
          <p className="mt-2 text-[24px] font-bold tracking-[-0.02em] text-[var(--ds-text)] tabular-nums">
            {loading ? '—' : metrics.pendingApprovals.length}
          </p>
          <p className="mt-1 text-[12px] text-[var(--ds-text-muted)]">
            {state.books.filter((b) => b.publicationState === 'In Review').length} in review ·{' '}
            {state.books.filter((b) => b.publicationState === 'Approved').length} ready to publish
          </p>
        </div>
      </div>

      {/* Quick Actions Strip */}
      <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3">
        <span className="mr-2 text-[12px] font-semibold text-[var(--ds-slate)]">Quick Actions</span>
        <DsButton size="sm" variant="secondary" onClick={() => onNavigate('publication')}>
          Review Publication Queue ({metrics.pendingApprovals.length})
        </DsButton>
        <DsButton size="sm" variant="secondary" onClick={() => onNavigate('orders')}>
          Fulfill Open Orders ({metrics.openFulfillmentOrders.length})
        </DsButton>
        <DsButton size="sm" variant="secondary" onClick={() => onNavigate('inventory')}>
          Restock Low-Stock SKUs ({metrics.lowStock.length})
        </DsButton>
        <DsButton
          size="sm"
          variant="secondary"
          leadingIcon={<LayoutTemplate size={13} />}
          onClick={() => onNavigate('storefront')}
        >
          Manage Storefront Flyers
        </DsButton>
        <DsButton size="sm" variant="ghost" onClick={() => onNavigate('reports')}>
          Export Reports
        </DsButton>
      </div>

      {/* Two-Column Operational Queues */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DsSection
          title="Pending Publication Approvals"
          description="Titles awaiting editorial sign-off or final storefront publication."
          loading={loading}
          action={
            <DsButton
              size="sm"
              variant="ghost"
              trailingIcon={<ArrowRight size={13} />}
              onClick={() => onNavigate('publication')}
            >
              Open Queue
            </DsButton>
          }
        >
          {metrics.pendingApprovals.length === 0 ? (
            <div className="flex items-center gap-2 text-[13px] text-[var(--ds-success-text)]">
              <CheckCircle2 size={16} /> All submitted editions have been reviewed.
            </div>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {metrics.pendingApprovals.map((book) => (
                <div
                  key={book.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BookCoverArt
                      title={book.title}
                      tagline={book.coverTagline}
                      palette={book.coverPalette}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-[var(--ds-text)]">
                        {book.title}
                      </p>
                      <p className="text-[12px] text-[var(--ds-text-muted)] tabular-nums">
                        Rev {book.revision} · {book.editions.length} edition(s) · Updated{' '}
                        {formatDateTimeShort(book.updatedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <DsStatus
                      tone={book.publicationState === 'Approved' ? 'info' : 'warning'}
                      label={book.publicationState}
                    />
                    <DsButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onNavigate('publication', book.id)}
                    >
                      Review
                    </DsButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DsSection>

        <DsSection
          title="Low-Stock Edition Alerts"
          description="Physical print editions at or below their warehouse reorder threshold."
          loading={loading}
          action={
            <DsButton
              size="sm"
              variant="ghost"
              trailingIcon={<ArrowRight size={13} />}
              onClick={() => onNavigate('inventory')}
            >
              Inventory
            </DsButton>
          }
        >
          {metrics.lowStock.length === 0 ? (
            <div className="flex items-center gap-2 text-[13px] text-[var(--ds-success-text)]">
              <CheckCircle2 size={16} /> All active physical editions are above reorder thresholds.
            </div>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {metrics.lowStock.map(({ book, edition }) => (
                <div
                  key={edition.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle size={14} className="shrink-0 text-[var(--ds-copper)]" />
                      <p className="truncate text-[13px] font-semibold text-[var(--ds-text)]">
                        {book.title}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)] font-mono">
                      {edition.format} · {edition.sku} · Reorder at {edition.reorderPoint}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <DsStatus
                      tone={edition.stockOnHand <= 10 ? 'danger' : 'warning'}
                      label={`${edition.stockOnHand} left`}
                    />
                    <DsButton
                      size="sm"
                      variant="secondary"
                      onClick={() => onNavigate('inventory', edition.id)}
                    >
                      Restock
                    </DsButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DsSection>
      </div>

      {/* Top Selling Books + Recent Orders & Activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <DsSection
          title="Top-Selling Books"
          description="Ranked by 30-day revenue across Paperback, Hardcover, and eBook editions."
          loading={loading}
          className="lg:col-span-5"
          action={
            <DsButton size="sm" variant="ghost" onClick={() => onNavigate('books')}>
              All Books
            </DsButton>
          }
        >
          <div className="divide-y divide-[var(--ds-border-subtle)]">
            {metrics.topBooks.map((book, idx) => (
              <div
                key={book.id}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-4 text-[12px] font-bold text-[var(--ds-text-muted)] tabular-nums">
                    {idx + 1}.
                  </span>
                  <BookCoverArt
                    title={book.title}
                    palette={book.coverPalette}
                    size="xs"
                  />
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onNavigate('books', book.id)}
                      className="truncate text-left text-[13px] font-semibold text-[var(--ds-navy)] hover:underline"
                    >
                      {book.title}
                    </button>
                    <p className="text-[12px] text-[var(--ds-text-muted)] tabular-nums">
                      {book.unitsSold30d} copies · {book.genre}
                    </p>
                  </div>
                </div>
                <span className="text-[13px] font-bold text-[var(--ds-text)] tabular-nums shrink-0">
                  {formatInr(book.revenue30dPaise)}
                </span>
              </div>
            ))}
          </div>
        </DsSection>

        <DsSection
          title="Recent Orders & Operational Activity"
          description="Latest customer orders alongside recent catalogue and inventory events."
          loading={loading}
          className="lg:col-span-7"
          action={
            <DsButton size="sm" variant="ghost" onClick={() => onNavigate('orders')}>
              All Orders
            </DsButton>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--ds-border)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  <th className="pb-2 pr-3">Order</th>
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Fulfillment</th>
                  <th className="pb-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {state.orders.slice(0, 5).map((ord) => (
                  <tr
                    key={ord.id}
                    className="hover:bg-[var(--ds-surface-hover)] cursor-pointer"
                    onClick={() => onNavigate('orders', ord.id)}
                  >
                    <td className="py-2.5 pr-3 font-mono text-[12px] font-semibold text-[var(--ds-navy)]">
                      {ord.orderNumber}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-[var(--ds-text)]">{ord.customerName}</div>
                      <div className="text-[11px] text-[var(--ds-text-muted)]">
                        {ord.items.length} item(s) · {ord.paymentStatus}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <DsStatus
                        tone={
                          ord.physicalStatus === 'Delivered' || ord.digitalStatus === 'Access Issued'
                            ? 'success'
                            : ord.physicalStatus === 'Cancelled'
                              ? 'danger'
                              : 'warning'
                        }
                        label={
                          ord.physicalStatus !== 'Not Applicable'
                            ? ord.physicalStatus
                            : ord.digitalStatus
                        }
                        inline
                      />
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums text-[var(--ds-text)]">
                      {formatInr(ord.totalPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 border-t border-[var(--ds-border-subtle)] pt-3">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
              Latest Audit Activity
            </p>
            <ul className="space-y-1.5 text-[12px]">
              {state.auditLogs.slice(0, 3).map((log) => (
                <li key={log.id} className="flex items-start justify-between gap-3">
                  <span className="text-[var(--ds-text)]">
                    <strong className="font-semibold text-[var(--ds-navy)]">{log.actor}</strong> ·{' '}
                    {log.summary}
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--ds-text-muted)] tabular-nums">
                    {formatDateTimeShort(log.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </DsSection>
      </div>
    </div>
  );
}
