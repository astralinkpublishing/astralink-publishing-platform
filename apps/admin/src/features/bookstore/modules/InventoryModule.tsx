import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Boxes,
  MapPin,
  Search,
} from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  EmptyState as DsEmptyState,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
  Tabs as DsTabs,
} from '../../../design-system';
import {
  formatDateTimeShort,
  getPermissionsForRole,
} from '../bookstoreStore';
import type {
  ActionResult,
  BookstoreState,
  InventoryAllocation,
  InventoryMovementType,
} from '../types';

const MOVEMENT_TYPES: InventoryMovementType[] = [
  'Inward Restock',
  'Order Dispatch',
  'Reservation',
  'Release Reserve',
  'Damage Write-Off',
  'Audit Recount',
];

export default function InventoryModule({
  state,
  initialRecordId,
  loading,
  onAdjustStock,
}: {
  state: BookstoreState;
  initialRecordId: string;
  loading: boolean;
  onAdjustStock: (params: {
    allocationId: string;
    type: InventoryMovementType;
    delta: number;
    reference: string;
    note: string;
  }) => ActionResult;
}) {
  const perms = getPermissionsForRole(state.role);
  const [query, setQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('all');
  const [lowStockOnly, setLowStockOnly] = useState(Boolean(initialRecordId));

  // Adjustment modal
  const [adjusting, setAdjusting] = useState<InventoryAllocation | null>(null);
  const [moveType, setMoveType] = useState<InventoryMovementType>('Inward Restock');
  const [qty, setQty] = useState('25');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');

  const bookMap = useMemo(() => new Map(state.books.map((b) => [b.id, b])), [state.books]);
  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.inventory.filter((alloc) => {
      if (locationFilter !== 'all' && alloc.locationId !== locationFilter) return false;
      if (lowStockOnly && alloc.available > alloc.reorderThreshold) return false;
      const book = bookMap.get(alloc.bookId);
      const edition = book?.editions.find((e) => e.id === alloc.editionId);
      if (!q) return true;
      return `${book?.title ?? ''} ${edition?.sku ?? ''} ${edition?.isbn13 ?? ''} ${alloc.binCode}`
        .toLowerCase()
        .includes(q);
    });
  }, [state.inventory, locationFilter, lowStockOnly, query, bookMap]);

  const totalAvailable = state.inventory.reduce((s, i) => s + i.available, 0);
  const totalReserved = state.inventory.reduce((s, i) => s + i.reserved, 0);
  const lowStockCount = state.inventory.filter((i) => i.available <= i.reorderThreshold).length;

  const openAdjust = (alloc: InventoryAllocation) => {
    setAdjusting(alloc);
    setMoveType('Inward Restock');
    setQty('25');
    setReference('GRN-2026-PREVIEW');
    setNote('');
    setErr('');
  };

  const submitAdjustment = () => {
    if (!adjusting) return;
    const raw = parseInt(qty, 10);
    if (!Number.isInteger(raw) || raw === 0) {
      setErr('Enter a valid non-zero integer quantity.');
      return;
    }
    const signedDelta =
      moveType === 'Order Dispatch' || moveType === 'Damage Write-Off'
        ? -Math.abs(raw)
        : moveType === 'Inward Restock'
          ? Math.abs(raw)
          : raw;
    const res = onAdjustStock({
      allocationId: adjusting.id,
      type: moveType,
      delta: signedDelta,
      reference,
      note,
    });
    if (!res.ok) {
      setErr(res.message);
      return;
    }
    setAdjusting(null);
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="WAREHOUSE & EDITION STOCK"
        title="Inventory Management"
        subtitle="Track edition-wise available and reserved quantities across Indian fulfillment nodes, low-stock alerts, and audited stock movements."
        meta={[
          `${totalAvailable.toLocaleString('en-IN')} available`,
          `${totalReserved.toLocaleString('en-IN')} reserved`,
          `${lowStockCount} low-stock alert(s)`,
        ]}
      />

      {/* Location Summary Strip */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {state.locations.map((loc) => {
          const items = state.inventory.filter((i) => i.locationId === loc.id);
          const avail = items.reduce((s, i) => s + i.available, 0);
          const res = items.reduce((s, i) => s + i.reserved, 0);
          return (
            <div
              key={loc.id}
              className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--ds-text)]">
                  <MapPin size={14} className="text-[var(--ds-navy)]" />
                  <span>{loc.name}</span>
                </div>
                {loc.primary && <DsStatus tone="info" label="Primary" inline />}
              </div>
              <p className="mt-1 text-[12px] text-[var(--ds-text-muted)]">
                {loc.code} · {loc.city}, {loc.state}
              </p>
              <p className="mt-2 text-[13px] tabular-nums text-[var(--ds-text)]">
                <strong>{avail}</strong> available ·{' '}
                <span className="text-[var(--ds-text-muted)]">{res} reserved · {items.length} SKU bins</span>
              </p>
            </div>
          );
        })}
      </div>

      <DsTabs
        variant="underline"
        items={[
          {
            value: 'stock',
            label: 'Edition-Wise Stock',
            count: rows.length,
            content: (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5">
                  <DsInput
                    aria-label="Search inventory"
                    placeholder="Search book title, SKU, ISBN, or bin…"
                    leadingIcon={<Search size={14} />}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    wrapperClassName="min-w-[220px] flex-1"
                  />
                  <DsSelect
                    aria-label="Filter by stock location"
                    value={locationFilter}
                    onValueChange={setLocationFilter}
                    options={[
                      { value: 'all', label: 'All stock locations' },
                      ...state.locations.map((l) => ({ value: l.id, label: `${l.code} · ${l.city}` })),
                    ]}
                    wrapperClassName="w-56"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-[var(--ds-text)]">
                    <input
                      type="checkbox"
                      checked={lowStockOnly}
                      onChange={(e) => setLowStockOnly(e.target.checked)}
                      className="size-4 accent-[var(--ds-copper)]"
                    />
                    Low-stock alerts only ({lowStockCount})
                  </label>
                </div>

                {rows.length === 0 ? (
                  <DsEmptyState
                    icon={<Boxes size={18} />}
                    title="No inventory allocations match"
                    description="Clear filters to see all print editions across fulfillment hubs."
                    action={
                      <DsButton
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setQuery('');
                          setLocationFilter('all');
                          setLowStockOnly(false);
                        }}
                      >
                        Show All Stock
                      </DsButton>
                    }
                  />
                ) : (
                  <DsSection
                    title="Print Edition Allocations"
                    description="eBook editions carry unlimited digital fulfillment and are excluded from physical bin counts."
                    loading={loading}
                    bodyClassName="p-0"
                  >
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                            <th className="px-4 py-2.5">Book & Edition</th>
                            <th className="px-4 py-2.5">Location / Bin</th>
                            <th className="px-4 py-2.5 text-right">Available</th>
                            <th className="px-4 py-2.5 text-right">Reserved</th>
                            <th className="px-4 py-2.5 text-right">Reorder At</th>
                            <th className="px-4 py-2.5">Health</th>
                            <th className="px-4 py-2.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                          {rows.map((alloc) => {
                            const book = bookMap.get(alloc.bookId);
                            const edition = book?.editions.find((e) => e.id === alloc.editionId);
                            const loc = locMap.get(alloc.locationId);
                            const isLow = alloc.available <= alloc.reorderThreshold;
                            return (
                              <tr key={alloc.id} className="hover:bg-[var(--ds-surface-hover)]">
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-[var(--ds-text)]">
                                    {book?.title ?? alloc.bookId}
                                  </div>
                                  <div className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                                    {edition?.format ?? 'Print'} · {edition?.sku ?? alloc.editionId}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-medium text-[var(--ds-text)]">
                                    {loc?.code ?? alloc.locationId}
                                  </div>
                                  <div className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                                    Bin {alloc.binCode}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right font-bold tabular-nums text-[var(--ds-text)]">
                                  {alloc.available}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums text-[var(--ds-slate)]">
                                  {alloc.reserved}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums text-[var(--ds-text-muted)]">
                                  {alloc.reorderThreshold}
                                </td>
                                <td className="px-4 py-3">
                                  {isLow ? (
                                    <DsStatus
                                      tone={alloc.available <= 10 ? 'danger' : 'warning'}
                                      label={alloc.available <= 10 ? 'Critical Low' : 'Low Stock'}
                                    />
                                  ) : (
                                    <DsStatus tone="success" label="Healthy" inline />
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <DsButton
                                    size="sm"
                                    variant="secondary"
                                    disabled={!perms.canManageInventory}
                                    leadingIcon={<ArrowDownUp size={13} />}
                                    onClick={() => openAdjust(alloc)}
                                  >
                                    Adjust Stock
                                  </DsButton>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </DsSection>
                )}
              </div>
            ),
          },
          {
            value: 'movements',
            label: 'Movement History',
            count: state.movements.length,
            content: (
              <DsSection
                title="Inventory Movement Ledger"
                description="Chronological log of restocks, dispatches, reservations, damage write-offs, and recounts."
                loading={loading}
                bodyClassName="p-0"
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] uppercase text-[var(--ds-text-muted)]">
                        <th className="px-4 py-2.5">Timestamp</th>
                        <th className="px-4 py-2.5">Type & Reference</th>
                        <th className="px-4 py-2.5">Book / Location</th>
                        <th className="px-4 py-2.5 text-right">Delta</th>
                        <th className="px-4 py-2.5 text-right">Balance</th>
                        <th className="px-4 py-2.5">Actor & Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                      {state.movements.map((mov) => {
                        const book = bookMap.get(mov.bookId);
                        const loc = locMap.get(mov.locationId);
                        return (
                          <tr key={mov.id}>
                            <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-[var(--ds-text-muted)]">
                              {formatDateTimeShort(mov.createdAt)}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-semibold text-[var(--ds-text)]">{mov.type}</div>
                              <div className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                                {mov.reference}
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-[var(--ds-text)]">
                                {book?.title ?? mov.bookId}
                              </div>
                              <div className="text-[11px] text-[var(--ds-text-muted)]">
                                {loc?.code ?? mov.locationId} · {mov.editionId}
                              </div>
                            </td>
                            <td
                              className={
                                'px-4 py-2.5 text-right font-mono font-bold tabular-nums ' +
                                (mov.delta > 0
                                  ? 'text-[var(--ds-success-text)]'
                                  : 'text-[var(--ds-danger-text)]')
                              }
                            >
                              {mov.delta > 0 ? `+${mov.delta}` : mov.delta}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--ds-text)]">
                              {mov.resultingAvailable}
                            </td>
                            <td className="px-4 py-2.5 text-[var(--ds-slate)]">
                              <strong className="text-[var(--ds-text)]">{mov.actor}</strong> ·{' '}
                              {mov.note}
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
        ]}
      />

      {/* Stock Adjustment Modal */}
      <DsDialog
        open={Boolean(adjusting)}
        onOpenChange={(open) => {
          if (!open) setAdjusting(null);
        }}
        title="Adjust Edition Stock"
        description={
          adjusting
            ? `${bookMap.get(adjusting.bookId)?.title ?? adjusting.bookId} · Current available: ${adjusting.available}, reserved: ${adjusting.reserved}`
            : ''
        }
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setAdjusting(null)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={submitAdjustment}>
              Apply Adjustment
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {err && (
            <p
              role="alert"
              className="flex items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] text-[var(--ds-danger-text)]"
            >
              <AlertTriangle size={14} /> {err}
            </p>
          )}
          <DsSelect
            label="Movement Type"
            value={moveType}
            onValueChange={(v) => setMoveType(v as InventoryMovementType)}
            options={MOVEMENT_TYPES.map((t) => ({ value: t, label: t }))}
          />
          <DsInput
            label={
              moveType === 'Audit Recount'
                ? 'Delta (+/- units)'
                : 'Quantity (units)'
            }
            type="number"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            hint={
              moveType === 'Order Dispatch' || moveType === 'Damage Write-Off'
                ? 'Will subtract from available inventory.'
                : moveType === 'Reservation'
                  ? 'Moves units from Available to Reserved.'
                  : moveType === 'Release Reserve'
                    ? 'Returns units from Reserved to Available.'
                    : 'Adds units to Available (or signed delta for recount).'
            }
          />
          <DsInput
            label="Reference Document / GRN / Order #"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
          <DsInput
            label="Reason / Audit Note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Second print run received from Noida printer"
          />
        </div>
      </DsDialog>
    </div>
  );
}
