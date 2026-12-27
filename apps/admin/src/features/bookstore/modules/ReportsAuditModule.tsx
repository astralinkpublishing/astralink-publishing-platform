import { useMemo, useState } from 'react';
import {
  BarChart3,
  Copy,
  Download,
  FileSpreadsheet,
  ShieldCheck,
} from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
  Tabs as DsTabs,
} from '../../../design-system';
import {
  buildCsvPreview,
  formatDateTimeShort,
  formatInr,
} from '../bookstoreStore';
import type { BookstoreSectionId, BookstoreState } from '../types';

export default function ReportsAuditModule({
  state,
  loading,
  onToast,
}: {
  state: BookstoreState;
  loading: boolean;
  onToast: (msg: string) => void;
}) {
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [auditModuleFilter, setAuditModuleFilter] = useState<'all' | BookstoreSectionId>('all');
  const [auditSeverityFilter, setAuditSeverityFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'csv' | 'json'>('csv');
  const [exportTitle, setExportTitle] = useState('');
  const [exportContent, setExportContent] = useState('');

  const multiplier = dateRange === '7d' ? 0.28 : dateRange === '30d' ? 1 : dateRange === '90d' ? 2.65 : 4.1;

  const salesSummary = useMemo(() => {
    const grossOrdersPaise = state.orders.reduce((s, o) => s + o.subtotalPaise, 0);
    const discountsPaise = state.orders.reduce((s, o) => s + o.discountPaise, 0);
    const shippingPaise = state.orders.reduce((s, o) => s + o.shippingPaise, 0);
    const refundsPaise = state.orders
      .filter((o) => o.paymentStatus === 'Refunded')
      .reduce((s, o) => s + o.totalPaise, 0);
    const netSettledPaise = Math.max(0, grossOrdersPaise - discountsPaise + shippingPaise - refundsPaise);
    const catalogue30dRev = Math.round(
      state.books.reduce((s, b) => s + b.revenue30dPaise, 0) * multiplier,
    );
    const catalogueUnits = Math.round(
      state.books.reduce((s, b) => s + b.unitsSold30d, 0) * multiplier,
    );
    return {
      grossOrdersPaise,
      discountsPaise,
      shippingPaise,
      refundsPaise,
      netSettledPaise,
      catalogue30dRev,
      catalogueUnits,
    };
  }, [state.orders, state.books, multiplier]);

  const bookPerformance = useMemo(
    () =>
      [...state.books]
        .map((b) => {
          const printStock = b.editions
            .filter((e) => e.format !== 'eBook')
            .reduce((s, e) => s + e.stockOnHand, 0);
          return {
            ...b,
            scaledUnits: Math.round(b.unitsSold30d * multiplier),
            scaledRevenue: Math.round(b.revenue30dPaise * multiplier),
            printStock,
          };
        })
        .sort((a, b) => b.scaledRevenue - a.scaledRevenue),
    [state.books, multiplier],
  );

  const filteredAudit = useMemo(
    () =>
      state.auditLogs.filter((log) => {
        if (auditModuleFilter !== 'all' && log.module !== auditModuleFilter) return false;
        if (auditSeverityFilter !== 'all' && log.severity !== auditSeverityFilter) return false;
        return true;
      }),
    [state.auditLogs, auditModuleFilter, auditSeverityFilter],
  );

  const openExportPreview = (report: 'sales' | 'inventory' | 'orders' | 'audit', format: 'csv' | 'json') => {
    setExportFormat(format);
    if (report === 'sales') {
      setExportTitle(`Book Performance & Sales Report (${dateRange.toUpperCase()})`);
      if (format === 'csv') {
        setExportContent(
          buildCsvPreview(
            ['Book ID', 'Title', 'Genre', 'State', 'Units Sold', 'Revenue (INR)', 'Print Stock'],
            bookPerformance.map((b) => [
              b.id,
              b.title,
              b.genre,
              b.publicationState,
              b.scaledUnits,
              (b.scaledRevenue / 100).toFixed(2),
              b.printStock,
            ]),
          ),
        );
      } else {
        setExportContent(
          JSON.stringify({ dataset: state.datasetVersion, dateRange, rows: bookPerformance }, null, 2),
        );
      }
    } else if (report === 'inventory') {
      setExportTitle('Warehouse Inventory Valuation Report');
      const rows = state.inventory.map((inv) => {
        const book = state.books.find((b) => b.id === inv.bookId);
        const ed = book?.editions.find((e) => e.id === inv.editionId);
        const loc = state.locations.find((l) => l.id === inv.locationId);
        return {
          book: book?.title ?? inv.bookId,
          sku: ed?.sku ?? inv.editionId,
          location: loc?.code ?? inv.locationId,
          available: inv.available,
          reserved: inv.reserved,
          reorderThreshold: inv.reorderThreshold,
          retailValueInr: (((ed?.salePricePaise ?? 0) * inv.available) / 100).toFixed(2),
        };
      });
      setExportContent(
        format === 'csv'
          ? buildCsvPreview(
              ['Book', 'SKU', 'Location', 'Available', 'Reserved', 'Reorder At', 'Retail Value (INR)'],
              rows.map((r) => [r.book, r.sku, r.location, r.available, r.reserved, r.reorderThreshold, r.retailValueInr]),
            )
          : JSON.stringify({ dataset: state.datasetVersion, rows }, null, 2),
      );
    } else if (report === 'orders') {
      setExportTitle('Order & Financial Reconciliation Report');
      setExportContent(
        format === 'csv'
          ? buildCsvPreview(
              ['Order #', 'Customer', 'Date', 'Payment', 'Physical', 'Digital', 'Total (INR)'],
              state.orders.map((o) => [
                o.orderNumber,
                o.customerName,
                o.createdAt,
                o.paymentStatus,
                o.physicalStatus,
                o.digitalStatus,
                (o.totalPaise / 100).toFixed(2),
              ]),
            )
          : JSON.stringify({ dataset: state.datasetVersion, reconciliation: salesSummary, orders: state.orders }, null, 2),
      );
    } else {
      setExportTitle('Governance & Activity Audit Log');
      setExportContent(
        format === 'csv'
          ? buildCsvPreview(
              ['Timestamp', 'Module', 'Action', 'Actor', 'Role', 'Severity', 'Summary'],
              filteredAudit.map((l) => [l.timestamp, l.module, l.action, l.actor, l.role, l.severity, l.summary]),
            )
          : JSON.stringify({ dataset: state.datasetVersion, logs: filteredAudit }, null, 2),
      );
    }
    setExportOpen(true);
  };

  const copyExport = async () => {
    try {
      await navigator.clipboard.writeText(exportContent);
      onToast('Export preview copied to clipboard.');
    } catch {
      onToast('Clipboard unavailable in this browser context.');
    }
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="ANALYTICS & GOVERNANCE"
        title="Reports & Audit Logs"
        subtitle="Inspect sales velocity, inventory valuation, order reconciliation, and immutable publication and operational audit trails."
        meta={[
          `${state.auditLogs.length} audit events`,
          `Window: ${dateRange.toUpperCase()}`,
          'Export preview only (no external file writes)',
        ]}
        secondaryActions={
          <div className="inline-flex rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-0.5">
            {(['7d', '30d', '90d', 'all'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setDateRange(w)}
                className={
                  'rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold uppercase ' +
                  (dateRange === w
                    ? 'bg-[var(--ds-navy)] text-white'
                    : 'text-[var(--ds-slate)]')
                }
              >
                {w}
              </button>
            ))}
          </div>
        }
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            leadingIcon={<FileSpreadsheet size={14} />}
            onClick={() => openExportPreview('sales', 'csv')}
          >
            Export Preview (CSV)
          </DsButton>
        }
      />

      <DsTabs
        variant="underline"
        items={[
          {
            value: 'sales',
            label: 'Sales & Book Performance',
            content: (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
                    <p className="text-[12px] font-semibold text-[var(--ds-slate)]">
                      Catalogue Sales ({dateRange.toUpperCase()})
                    </p>
                    <p className="mt-1.5 text-[22px] font-bold tabular-nums text-[var(--ds-navy)]">
                      {formatInr(salesSummary.catalogue30dRev)}
                    </p>
                    <p className="text-[12px] text-[var(--ds-text-muted)] tabular-nums">
                      {salesSummary.catalogueUnits} editions sold
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
                    <p className="text-[12px] font-semibold text-[var(--ds-slate)]">
                      Average Revenue per Copy
                    </p>
                    <p className="mt-1.5 text-[22px] font-bold tabular-nums text-[var(--ds-text)]">
                      {salesSummary.catalogueUnits > 0
                        ? formatInr(Math.round(salesSummary.catalogue30dRev / salesSummary.catalogueUnits))
                        : '₹0'}
                    </p>
                    <p className="text-[12px] text-[var(--ds-text-muted)]">
                      Blended across print & eBook
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
                    <p className="text-[12px] font-semibold text-[var(--ds-slate)]">
                      Active Published Titles
                    </p>
                    <p className="mt-1.5 text-[22px] font-bold tabular-nums text-[var(--ds-text)]">
                      {state.books.filter((b) => b.publicationState === 'Published').length} / {state.books.length}
                    </p>
                    <p className="text-[12px] text-[var(--ds-text-muted)]">
                      Verified on bookstore.v1 feed
                    </p>
                  </div>
                </div>

                <DsSection
                  title="Book Performance Breakdown"
                  icon={<BarChart3 size={18} />}
                  loading={loading}
                  action={
                    <div className="flex gap-1.5">
                      <DsButton
                        size="sm"
                        variant="secondary"
                        onClick={() => openExportPreview('sales', 'csv')}
                      >
                        CSV Preview
                      </DsButton>
                      <DsButton
                        size="sm"
                        variant="ghost"
                        onClick={() => openExportPreview('sales', 'json')}
                      >
                        JSON Preview
                      </DsButton>
                    </div>
                  }
                  bodyClassName="p-0"
                >
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] uppercase text-[var(--ds-text-muted)]">
                          <th className="px-4 py-2.5">Title</th>
                          <th className="px-4 py-2.5">Genre</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Units ({dateRange.toUpperCase()})</th>
                          <th className="px-4 py-2.5 text-right">Revenue</th>
                          <th className="px-4 py-2.5 text-right">Print Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                        {bookPerformance.map((b) => (
                          <tr key={b.id}>
                            <td className="px-4 py-2.5 font-semibold text-[var(--ds-text)]">{b.title}</td>
                            <td className="px-4 py-2.5 text-[var(--ds-slate)]">{b.genre}</td>
                            <td className="px-4 py-2.5">{b.publicationState}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{b.scaledUnits}</td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                              {formatInr(b.scaledRevenue)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{b.printStock}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </DsSection>
              </div>
            ),
          },
          {
            value: 'inventory',
            label: 'Inventory Valuation',
            content: (
              <DsSection
                title="Warehouse Stock & Retail Valuation"
                loading={loading}
                action={
                  <DsButton
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Download size={13} />}
                    onClick={() => openExportPreview('inventory', 'csv')}
                  >
                    Export Preview
                  </DsButton>
                }
                bodyClassName="p-0"
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] uppercase text-[var(--ds-text-muted)]">
                        <th className="px-4 py-2.5">Book & SKU</th>
                        <th className="px-4 py-2.5">Location</th>
                        <th className="px-4 py-2.5 text-right">Available</th>
                        <th className="px-4 py-2.5 text-right">Reserved</th>
                        <th className="px-4 py-2.5 text-right">Retail Stock Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                      {state.inventory.map((inv) => {
                        const book = state.books.find((b) => b.id === inv.bookId);
                        const ed = book?.editions.find((e) => e.id === inv.editionId);
                        const loc = state.locations.find((l) => l.id === inv.locationId);
                        return (
                          <tr key={inv.id}>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-[var(--ds-text)]">
                                {book?.title ?? inv.bookId}
                              </div>
                              <div className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                                {ed?.format} · {ed?.sku}
                              </div>
                            </td>
                            <td className="px-4 py-2.5">{loc?.code ?? inv.locationId}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{inv.available}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{inv.reserved}</td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                              {formatInr((ed?.salePricePaise ?? 0) * inv.available)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </DsSection>
            ),
          },
          {
            value: 'reconciliation',
            label: 'Orders & Financial Reconciliation',
            content: (
              <DsSection
                title="Financial Reconciliation Overview (Preview)"
                description="Reconciles gross order value, promotional discounts, shipping recovery, and refunds prior to Zoho Books export."
                action={
                  <DsButton
                    size="sm"
                    variant="secondary"
                    onClick={() => openExportPreview('orders', 'csv')}
                  >
                    Export Reconciliation CSV
                  </DsButton>
                }
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    { label: 'Gross Merchandise Value', val: salesSummary.grossOrdersPaise },
                    { label: 'Promo Discounts', val: -salesSummary.discountsPaise },
                    { label: 'Shipping Collected', val: salesSummary.shippingPaise },
                    { label: 'Refunds Issued', val: -salesSummary.refundsPaise },
                    { label: 'Net Reconciled (INR)', val: salesSummary.netSettledPaise },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3.5"
                    >
                      <p className="text-[11px] font-semibold text-[var(--ds-text-muted)]">
                        {item.label}
                      </p>
                      <p className="mt-1 text-[17px] font-bold tabular-nums text-[var(--ds-navy)]">
                        {item.val < 0 ? `−${formatInr(Math.abs(item.val))}` : formatInr(item.val)}
                      </p>
                    </div>
                  ))}
                </div>
              </DsSection>
            ),
          },
          {
            value: 'audit',
            label: 'Activity & Publication Audit Logs',
            count: filteredAudit.length,
            content: (
              <DsSection
                title="Operational & Publication Audit History"
                description="Every mutation in this workspace appends an auditable event with actor, role, entity, and timestamp."
                icon={<ShieldCheck size={18} />}
                action={
                  <DsButton
                    size="sm"
                    variant="secondary"
                    onClick={() => openExportPreview('audit', 'json')}
                  >
                    Export Audit JSON
                  </DsButton>
                }
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <DsSelect
                      aria-label="Filter audit logs by module"
                      value={auditModuleFilter}
                      onValueChange={(v) => setAuditModuleFilter(v as typeof auditModuleFilter)}
                      options={[
                        { value: 'all', label: 'All modules' },
                        { value: 'books', label: 'Books & Editions' },
                        { value: 'authors', label: 'Author Catalogue' },
                        { value: 'categories', label: 'Categories & Collections' },
                        { value: 'inventory', label: 'Inventory' },
                        { value: 'orders', label: 'Orders & Fulfillment' },
                        { value: 'discounts', label: 'Discounts' },
                        { value: 'shipping', label: 'Shipping' },
                        { value: 'storefront', label: 'Storefront' },
                        { value: 'publication', label: 'Draft & Publication' },
                        { value: 'settings', label: 'Store Settings' },
                      ]}
                    />
                    <DsSelect
                      aria-label="Filter audit logs by severity"
                      value={auditSeverityFilter}
                      onValueChange={(v) => setAuditSeverityFilter(v as typeof auditSeverityFilter)}
                      options={[
                        { value: 'all', label: 'All severities' },
                        { value: 'info', label: 'Info' },
                        { value: 'warning', label: 'Warning' },
                        { value: 'critical', label: 'Critical' },
                      ]}
                    />
                  </div>

                  <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
                    {filteredAudit.map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-[12px]"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <code className="font-mono text-[11px] font-bold text-[var(--ds-navy)]">
                              {log.action}
                            </code>
                            <span className="text-[var(--ds-text-muted)]">·</span>
                            <span className="capitalize text-[var(--ds-slate)]">{log.module}</span>
                            <DsStatus
                              tone={
                                log.severity === 'critical'
                                  ? 'danger'
                                  : log.severity === 'warning'
                                    ? 'warning'
                                    : 'info'
                              }
                              label={log.severity}
                              inline
                            />
                          </div>
                          <p className="text-[var(--ds-text)]">{log.summary}</p>
                          <p className="text-[11px] text-[var(--ds-text-muted)]">
                            Actor: {log.actor} ({log.role}) · Entity: {log.entityType} ({log.entityId})
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                          {formatDateTimeShort(log.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </DsSection>
            ),
          },
        ]}
      />

      {/* Export Preview Modal */}
      <DsDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title={`Export Preview · ${exportTitle}`}
        description={`Format: ${exportFormat.toUpperCase()} · Synthetic preview payload ready for verification.`}
        maxWidth="lg"
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setExportOpen(false)}>
              Close
            </DsButton>
            <DsButton variant="primary" leadingIcon={<Copy size={13} />} onClick={() => void copyExport()}>
              Copy {exportFormat.toUpperCase()}
            </DsButton>
          </>
        }
      >
        <pre className="max-h-[52vh] overflow-auto rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[#0F172A] p-3.5 font-mono text-[11px] leading-relaxed text-[#E2E8F0]">
          {exportContent}
        </pre>
      </DsDialog>
    </div>
  );
}
