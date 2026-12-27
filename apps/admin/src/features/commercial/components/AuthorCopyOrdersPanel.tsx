import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Button, Dialog, Input, Section, Select, Status, Table } from '../../../design-system';
import type { StatusTone, TableColumn } from '../../../design-system';
import {
  COPY_ORDER_TRANSITIONS,
  createAuthorCopyOrder,
  remainingComplimentaryCopies,
  resolveAuthorUnitPrice,
  updateAuthorCopyOrderStatus,
} from '../commercialStore';
import { COPY_ORDER_STATUS_LABELS } from '../types';
import type { AuthorCopyOrder, AuthorCopyOrderStatus, CommercialState } from '../types';

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function statusTone(status: AuthorCopyOrderStatus): StatusTone {
  if (status === 'delivered') return 'success';
  if (status === 'dispatched' || status === 'packed' || status === 'printing_or_allocation') return 'info';
  if (status === 'awaiting_payment' || status === 'received' || status === 'confirmed') return 'warning';
  return 'danger';
}

const NEXT_STATUS: Partial<Record<AuthorCopyOrderStatus, AuthorCopyOrderStatus>> = {
  received: 'confirmed',
  confirmed: 'printing_or_allocation',
  awaiting_payment: 'confirmed',
  printing_or_allocation: 'packed',
  packed: 'dispatched',
  dispatched: 'delivered',
};

export interface AuthorCopyOrdersPanelProps {
  projectId: string;
  authorId: string;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  defaultActor?: string;
  previewMode?: boolean;
}

export default function AuthorCopyOrdersPanel({
  projectId,
  authorId,
  commercial,
  onCommercialChange,
  defaultActor = 'Rohan Kulkarni',
  previewMode = true,
}: AuthorCopyOrdersPanelProps) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const isReadOnly = !previewMode;
  const todayIso = new Date().toISOString().slice(0, 10);

  const rules = commercial.copyPricing.filter((r) => r.projectId === projectId);
  const orders = commercial.copyOrders.filter((o) => o.projectId === projectId);

  const [newOpen, setNewOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orders[0]?.id ?? '');
  const [editionId, setEditionId] = useState(rules[0]?.editionId ?? '');
  const [compQty, setCompQty] = useState('0');
  const [paidQty, setPaidQty] = useState('10');
  const [shippingInr, setShippingInr] = useState('180');
  const [address, setAddress] = useState('');
  const [printingReq, setPrintingReq] = useState<'from_stock' | 'print_on_demand'>('from_stock');
  const [invoiceRef, setInvoiceRef] = useState('');

  // Dispatch metadata for active order
  const [courier, setCourier] = useState('');
  const [tracking, setTracking] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selectedRule = rules.find((r) => r.editionId === (editionId || rules[0]?.editionId)) ?? rules[0] ?? null;
  const activeOrder = orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null;

  const previewResult = useMemo(() => {
    if (!selectedRule) return { totals: null, reason: '' };
    const paid = Number(paidQty);
    const ship = Number(shippingInr);
    if (!Number.isFinite(paid) || paid < 0 || !Number.isFinite(ship) || ship < 0) {
      return { totals: null, reason: 'Enter valid non-negative quantities and shipping.' };
    }
    try {
      const unit = resolveAuthorUnitPrice(selectedRule, Math.floor(paid), authorId, todayIso);
      const subtotal = Math.floor(paid) * unit;
      const tax = Math.round((subtotal * selectedRule.taxPercent) / 100);
      return { totals: { unit, subtotal, tax, total: subtotal + ship + tax }, reason: '' };
    } catch (err) {
      return { totals: null, reason: err instanceof Error ? err.message : 'Unable to quote pricing.' };
    }
  }, [selectedRule, paidQty, shippingInr, authorId, todayIso]);

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!selectedRule) {
      setError('Set author copy pricing for this book first.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const { state, order } = createAuthorCopyOrder(
        commercial,
        {
          authorId,
          projectId,
          editionId: selectedRule.editionId,
          complimentaryQuantity: Number(compQty),
          paidQuantity: Number(paidQty),
          shippingInr: Number(shippingInr),
          deliveryAddress: address,
          printingRequirement: printingReq,
          invoiceRef,
          actor: defaultActor,
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );
      onCommercialChange(state);
      setSelectedOrderId(order.id);
      setNewOpen(false);
      setAddress('');
      setInvoiceRef('');
      setNotice(`Created order ${order.id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create order.');
    }
  }

  function handleUpdateStatus(order: AuthorCopyOrder, nextStatus: AuthorCopyOrderStatus) {
    setError('');
    setNotice('');
    try {
      const next = updateAuthorCopyOrderStatus(
        commercial,
        order.id,
        {
          status: nextStatus,
          actor: defaultActor,
          courier: courier.trim() || order.courier,
          trackingNumber: tracking.trim() || order.trackingNumber,
          paymentStatus:
            order.status === 'awaiting_payment' && nextStatus === 'confirmed'
              ? 'recorded'
              : order.paymentStatus,
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNotice(`Order ${order.id} marked ${COPY_ORDER_STATUS_LABELS[nextStatus].toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update order.');
    }
  }

  const allowedTransitions = activeOrder ? COPY_ORDER_TRANSITIONS[activeOrder.status] : [];
  const nextStatusCandidate = activeOrder ? NEXT_STATUS[activeOrder.status] : undefined;
  const canAdvance = Boolean(nextStatusCandidate && allowedTransitions.includes(nextStatusCandidate));
  const canCancel = allowedTransitions.includes('cancelled');
  const canRefund = Boolean(activeOrder && activeOrder.finalTotalInr > 0 && allowedTransitions.includes('refunded'));

  const columns: TableColumn<AuthorCopyOrder>[] = [
    {
      key: 'id',
      header: 'Order',
      render: (row) => (
        <div>
          <div className="font-mono text-[12px] font-semibold text-[var(--ds-text)]">{row.id}</div>
          <div className="text-[12px] text-[var(--ds-text-muted)]">
            {row.format === 'hardcover' ? 'Hardcover' : 'Paperback'} · {row.printingRequirement === 'from_stock' ? 'Stock' : 'POD'}
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Copies',
      align: 'right',
      numeric: true,
      render: (row) => (
        <div className="tabular-nums text-[13px]">
          <div className="font-medium text-[var(--ds-text)]">{row.totalQuantity}</div>
          <div className="text-[11px] text-[var(--ds-text-muted)]">
            {row.complimentaryQuantity} comp · {row.paidQuantity} paid
          </div>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      numeric: true,
      render: (row) => (
        <span className="font-mono text-[13px] tabular-nums text-[var(--ds-text)]">
          {formatInr(row.finalTotalInr)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Status inline tone={statusTone(row.status)} label={COPY_ORDER_STATUS_LABELS[row.status]} />,
    },
  ];

  return (
    <div className="space-y-5">
      <Section
        title="Author copy orders"
        action={
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Plus size={14} />}
            disabled={isReadOnly || rules.length === 0}
            onClick={() => {
              setError('');
              setNewOpen(true);
            }}
          >
            New order
          </Button>
        }
      >
        <div className="space-y-4">
          {isReadOnly && (
            <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
              Preview only — order creation and fulfillment require backend commerce sync.
            </p>
          )}
          {error && (
            <p role="alert" className="text-[13px] font-medium text-[var(--ds-danger-text)]">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-[13px] font-medium text-[var(--ds-success-text)]">
              {notice}
            </p>
          )}

          <Table
            columns={columns}
            rows={orders}
            rowKey={(o) => o.id}
            onRowClick={(o) => {
              setSelectedOrderId(o.id);
              setCourier(o.courier);
              setTracking(o.trackingNumber);
              setError('');
            }}
            emptyTitle="No author copy orders"
            emptyDescription={
              isReadOnly
                ? 'Connected author copy orders will appear here once synced.'
                : rules.length === 0
                  ? 'Configure author copy pricing first.'
                  : 'Create a complimentary or paid author copy order.'
            }
          />
        </div>
      </Section>

      {activeOrder && (
        <Section
          title={`Order ${activeOrder.id}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {canAdvance && nextStatusCandidate && (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={isReadOnly}
                  onClick={() => handleUpdateStatus(activeOrder, nextStatusCandidate)}
                >
                  Mark {COPY_ORDER_STATUS_LABELS[nextStatusCandidate].toLowerCase()}
                </Button>
              )}
              {canCancel && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={isReadOnly}
                  onClick={() => handleUpdateStatus(activeOrder, 'cancelled')}
                >
                  Cancel
                </Button>
              )}
              {canRefund && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={isReadOnly}
                  onClick={() => handleUpdateStatus(activeOrder, 'refunded')}
                >
                  Refund
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-4">
              <div>
                <dt className="text-[12px] text-[var(--ds-text-muted)]">Payment</dt>
                <dd className="font-medium text-[var(--ds-text)]">
                  {activeOrder.paymentStatus.replaceAll('_', ' ')}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--ds-text-muted)]">Unit price</dt>
                <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                  {formatInr(activeOrder.approvedUnitPriceInr)}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--ds-text-muted)]">Invoice ref</dt>
                <dd className="font-mono text-[12px] text-[var(--ds-text)]">
                  {activeOrder.invoiceRef || 'Pending'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-[var(--ds-text-muted)]">Stock allocated</dt>
                <dd className="tabular-nums text-[var(--ds-text)]">{activeOrder.inventoryAllocated}</dd>
              </div>
              <div className="col-span-2 sm:col-span-4">
                <dt className="text-[12px] text-[var(--ds-text-muted)]">Delivery address</dt>
                <dd className="text-[var(--ds-text)]">{activeOrder.deliveryAddress}</dd>
              </div>
            </dl>

            <div className="grid grid-cols-1 gap-3 border-t border-[var(--ds-border-subtle)] pt-4 sm:grid-cols-2">
              <Input
                label="Courier (required for dispatch)"
                disabled={isReadOnly}
                placeholder="BlueDart, Delhivery, India Post"
                value={courier}
                onChange={(e) => setCourier(e.target.value)}
              />
              <Input
                label="Tracking number (required for dispatch)"
                disabled={isReadOnly}
                placeholder="AWB reference"
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
              />
            </div>

            <div className="border-t border-[var(--ds-border-subtle)] pt-3">
              <div className="mb-1.5 text-[12px] font-semibold text-[var(--ds-text-muted)]">History</div>
              <div className="divide-y divide-[var(--ds-border-subtle)] text-[12px]">
                {activeOrder.history.map((h, i) => (
                  <div key={`${h.at}-${i}`} className="flex flex-wrap justify-between gap-2 py-1.5">
                    <span className="text-[var(--ds-text)]">
                      <strong>{COPY_ORDER_STATUS_LABELS[h.status]}</strong> · {h.note}
                    </span>
                    <span className="text-[var(--ds-text-muted)]">
                      {h.actor} · {h.at.slice(0, 10)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Section>
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen} title="New author copy order" maxWidth="md">
        <form onSubmit={handleCreate} className="space-y-4">
          {selectedRule && (
            <div className="text-[12px] text-[var(--ds-text-muted)] tabular-nums">
              Complimentary left: <strong className="text-[var(--ds-text)]">{remainingComplimentaryCopies(selectedRule)}</strong> · Stock: {selectedRule.stockAvailable} · Min paid qty: {selectedRule.minOrderQty}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Edition"
              value={selectedRule?.editionId ?? ''}
              onValueChange={setEditionId}
              options={rules.map((r) => ({
                value: r.editionId,
                label: `${r.editionId} (${r.format})`,
              }))}
            />
            <Select
              label="Fulfillment"
              value={printingReq}
              onValueChange={(v) => setPrintingReq(v as 'from_stock' | 'print_on_demand')}
              options={[
                { value: 'from_stock', label: 'From stock' },
                { value: 'print_on_demand', label: 'Print on demand' },
              ]}
            />
            <Input
              label="Complimentary copies"
              type="number"
              min={0}
              value={compQty}
              onChange={(e) => setCompQty(e.target.value)}
            />
            <Input
              label="Additional paid copies"
              type="number"
              min={0}
              value={paidQty}
              onChange={(e) => setPaidQty(e.target.value)}
            />
            <Input
              label="Shipping (INR)"
              type="number"
              min={0}
              value={shippingInr}
              onChange={(e) => setShippingInr(e.target.value)}
            />
            <Input
              label="Zoho invoice ref"
              placeholder="Optional"
              value={invoiceRef}
              onChange={(e) => setInvoiceRef(e.target.value)}
            />
            <Input
              label="Delivery address"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              wrapperClassName="sm:col-span-2"
            />
          </div>

          {previewResult.reason && (
            <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
              {previewResult.reason}
            </p>
          )}
          {previewResult.totals && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-3 text-[13px] tabular-nums">
              <span className="text-[var(--ds-text-muted)]">
                Unit {formatInr(previewResult.totals.unit)} · Subtotal {formatInr(previewResult.totals.subtotal)} · Tax {formatInr(previewResult.totals.tax)}
              </span>
              <strong className="text-[var(--ds-text)]">Total {formatInr(previewResult.totals.total)}</strong>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isReadOnly || Boolean(previewResult.reason)}>
              Create order
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
