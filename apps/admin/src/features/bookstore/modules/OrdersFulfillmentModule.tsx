import { useEffect, useMemo, useState } from 'react';
import {
  BookDown,
  CheckCircle2,
  Package,
  RotateCcw,
  Search,
  ShoppingBag,
  Truck,
  XCircle,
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
} from '../../../design-system';
import type { StatusTone } from '../../../design-system';
import {
  formatDateTimeShort,
  formatInr,
  getPermissionsForRole,
} from '../bookstoreStore';
import type { ActionResult, BookstoreState, StoreOrder } from '../types';

function physicalTone(status: StoreOrder['physicalStatus']): StatusTone {
  switch (status) {
    case 'Delivered':
      return 'success';
    case 'Dispatched':
    case 'Packed':
      return 'info';
    case 'Unfulfilled':
      return 'warning';
    case 'Cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

function digitalTone(status: StoreOrder['digitalStatus']): StatusTone {
  switch (status) {
    case 'Access Issued':
      return 'success';
    case 'Pending Issue':
      return 'warning';
    case 'Revoked':
      return 'danger';
    default:
      return 'neutral';
  }
}

export default function OrdersFulfillmentModule({
  state,
  initialRecordId,
  loading,
  onOrderAction,
}: {
  state: BookstoreState;
  initialRecordId: string;
  loading: boolean;
  onOrderAction: (
    params:
      | { orderId: string; action: 'pack' }
      | { orderId: string; action: 'dispatch'; courierName: string; trackingNumber: string }
      | { orderId: string; action: 'deliver' }
      | { orderId: string; action: 'issue_digital' }
      | { orderId: string; action: 'cancel'; reason: string }
      | { orderId: string; action: 'request_refund'; amountPaise: number; reason: string }
      | { orderId: string; action: 'resolve_refund'; approve: boolean },
  ) => ActionResult<StoreOrder>;
}) {
  const perms = getPermissionsForRole(state.role);
  const [query, setQuery] = useState('');
  const [workflowFilter, setWorkflowFilter] = useState<'all' | 'physical' | 'digital' | 'refunds'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    initialRecordId || state.orders[0]?.id || '',
  );

  // Dispatch modal
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [courier, setCourier] = useState('BlueDart Express');
  const [tracking, setTracking] = useState('');

  // Cancel modal
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  // Refund request modal
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundRupees, setRefundRupees] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const [modalError, setModalError] = useState('');

  useEffect(() => {
    if (initialRecordId && state.orders.some((o) => o.id === initialRecordId)) {
      setSelectedOrderId(initialRecordId);
    }
  }, [initialRecordId, state.orders]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (workflowFilter === 'physical' && o.physicalStatus === 'Not Applicable') return false;
      if (workflowFilter === 'digital' && o.digitalStatus === 'Not Applicable') return false;
      if (workflowFilter === 'refunds' && !o.refundRequest) return false;
      if (!q) return true;
      return `${o.orderNumber} ${o.customerName} ${o.customerEmail} ${o.trackingNumber ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [state.orders, query, workflowFilter]);

  const selectedOrder =
    state.orders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0];

  const handleDispatch = () => {
    if (!selectedOrder) return;
    const res = onOrderAction({
      orderId: selectedOrder.id,
      action: 'dispatch',
      courierName: courier,
      trackingNumber: tracking,
    });
    if (!res.ok) {
      setModalError(res.message);
      return;
    }
    setDispatchOpen(false);
    setModalError('');
  };

  const handleCancel = () => {
    if (!selectedOrder) return;
    const res = onOrderAction({
      orderId: selectedOrder.id,
      action: 'cancel',
      reason: cancelReason,
    });
    if (!res.ok) {
      setModalError(res.message);
      return;
    }
    setCancelOpen(false);
    setModalError('');
  };

  const handleRefundRequest = () => {
    if (!selectedOrder) return;
    const res = onOrderAction({
      orderId: selectedOrder.id,
      action: 'request_refund',
      amountPaise: Math.round(Number(refundRupees) * 100),
      reason: refundReason,
    });
    if (!res.ok) {
      setModalError(res.message);
      return;
    }
    setRefundOpen(false);
    setModalError('');
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="COMMERCE FULFILLMENT"
        title="Orders & Fulfillment"
        subtitle="Process physical print shipments and digital eBook license deliveries independently, with shipment tracking, cancellations, and refund approvals."
        meta={[
          `${state.orders.length} total orders`,
          `${state.orders.filter((o) => o.physicalStatus === 'Unfulfilled' || o.physicalStatus === 'Packed').length} physical pending`,
          `${state.orders.filter((o) => o.digitalStatus === 'Pending Issue').length} digital pending`,
        ]}
      />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5">
        <DsInput
          aria-label="Search orders"
          placeholder="Search order #, customer, email, AWB…"
          leadingIcon={<Search size={14} />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          wrapperClassName="min-w-[220px] flex-1"
        />
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All Orders' },
              { id: 'physical', label: 'Physical Print' },
              { id: 'digital', label: 'Digital eBook' },
              { id: 'refunds', label: 'Refund Requests' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setWorkflowFilter(f.id)}
              className={
                'rounded-[var(--radius-control)] border px-3 py-1.5 text-[12px] font-semibold ' +
                (workflowFilter === f.id
                  ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
                  : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]')
              }
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Orders List */}
        <DsSection
          title={`Orders (${filteredOrders.length})`}
          loading={loading}
          className="lg:col-span-5"
          bodyClassName="p-0"
        >
          {filteredOrders.length === 0 ? (
            <div className="p-4">
              <DsEmptyState
                icon={<ShoppingBag size={18} />}
                title="No matching orders"
                description="Change filter criteria to inspect orders."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {filteredOrders.map((ord) => {
                const active = selectedOrder?.id === ord.id;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={
                      'flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors ' +
                      (active
                        ? 'bg-[var(--ds-navy-tint)]'
                        : 'hover:bg-[var(--ds-surface-hover)]')
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] font-bold text-[var(--ds-navy)]">
                        {ord.orderNumber}
                      </span>
                      <span className="text-[13px] font-bold tabular-nums text-[var(--ds-text)]">
                        {formatInr(ord.totalPaise)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-[var(--ds-text)]">{ord.customerName}</span>
                      <span className="text-[11px] text-[var(--ds-text-muted)] tabular-nums">
                        {formatDateTimeShort(ord.createdAt)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                      <DsStatus
                        tone={ord.paymentStatus === 'Paid' ? 'success' : 'warning'}
                        label={ord.paymentStatus}
                        inline
                      />
                      {ord.physicalStatus !== 'Not Applicable' && (
                        <>
                          <span className="text-[var(--ds-text-muted)]">·</span>
                          <DsStatus
                            tone={physicalTone(ord.physicalStatus)}
                            label={`Print: ${ord.physicalStatus}`}
                            inline
                          />
                        </>
                      )}
                      {ord.digitalStatus !== 'Not Applicable' && (
                        <>
                          <span className="text-[var(--ds-text-muted)]">·</span>
                          <DsStatus
                            tone={digitalTone(ord.digitalStatus)}
                            label={`eBook: ${ord.digitalStatus}`}
                            inline
                          />
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </DsSection>

        {/* Order Detail & Dual Fulfillment Workbench */}
        <div className="space-y-5 lg:col-span-7">
          {selectedOrder ? (
            <>
              <DsSection
                title={`${selectedOrder.orderNumber} · ${selectedOrder.customerName}`}
                description={`Placed ${formatDateTimeShort(selectedOrder.createdAt)} · ${selectedOrder.customerEmail} · Payment via ${selectedOrder.paymentMethod}`}
                action={
                  <DsStatus
                    tone={selectedOrder.paymentStatus === 'Paid' ? 'success' : 'warning'}
                    label={selectedOrder.paymentStatus}
                  />
                }
              >
                <div className="space-y-4">
                  {/* Line Items */}
                  <div className="overflow-x-auto rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] uppercase text-[var(--ds-text-muted)]">
                          <th className="px-3 py-2">Book & Format</th>
                          <th className="px-3 py-2">SKU</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2 text-right">Line Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                        {selectedOrder.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-[var(--ds-text)]">
                                {item.bookTitle}
                              </div>
                              <div className="text-[11px] text-[var(--ds-text-muted)]">
                                {item.format} · {item.format === 'eBook' ? 'Digital fulfillment' : 'Physical shipment'}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--ds-slate)]">
                              {item.sku}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{item.quantity}</td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                              {formatInr(item.lineTotalPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Financial Totals */}
                  <div className="flex flex-wrap justify-between gap-4 rounded-[var(--radius-control-lg)] bg-[var(--ds-surface-subtle)] p-3.5 text-[12px]">
                    <div>
                      <p className="font-semibold text-[var(--ds-slate)]">Delivery Destination</p>
                      <p className="mt-0.5 text-[var(--ds-text)]">
                        {selectedOrder.shippingAddressSummary}
                      </p>
                      {selectedOrder.couponCode && (
                        <p className="mt-1 font-mono text-[11px] text-[var(--ds-copper-shadow)]">
                          Coupon applied: {selectedOrder.couponCode}
                        </p>
                      )}
                    </div>
                    <dl className="min-w-[190px] space-y-1 tabular-nums">
                      <div className="flex justify-between">
                        <dt className="text-[var(--ds-text-muted)]">Subtotal</dt>
                        <dd>{formatInr(selectedOrder.subtotalPaise)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--ds-text-muted)]">Discount</dt>
                        <dd className="text-[var(--ds-success-text)]">
                          −{formatInr(selectedOrder.discountPaise)}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-[var(--ds-text-muted)]">Shipping</dt>
                        <dd>
                          {selectedOrder.shippingPaise === 0
                            ? 'Free'
                            : formatInr(selectedOrder.shippingPaise)}
                        </dd>
                      </div>
                      <div className="flex justify-between border-t border-[var(--ds-border)] pt-1 text-[13px] font-bold text-[var(--ds-navy)]">
                        <dt>Total Paid</dt>
                        <dd>{formatInr(selectedOrder.totalPaise)}</dd>
                      </div>
                    </dl>
                  </div>

                  {/* Separate Physical & Digital Workflows */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* Physical Fulfillment Card */}
                    <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--ds-navy)]">
                          <Truck size={14} /> Physical Fulfillment
                        </span>
                        <DsStatus
                          tone={physicalTone(selectedOrder.physicalStatus)}
                          label={selectedOrder.physicalStatus}
                        />
                      </div>
                      {selectedOrder.physicalStatus === 'Not Applicable' ? (
                        <p className="text-[12px] text-[var(--ds-text-muted)]">
                          Order contains digital eBooks only; no parcel shipment needed.
                        </p>
                      ) : (
                        <>
                          {selectedOrder.courierName && (
                            <p className="text-[12px] text-[var(--ds-slate)]">
                              Courier: <strong>{selectedOrder.courierName}</strong> · AWB{' '}
                              <code className="font-mono">{selectedOrder.trackingNumber}</code>
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2 pt-1">
                            {selectedOrder.physicalStatus === 'Unfulfilled' && (
                              <DsButton
                                size="sm"
                                variant="secondary"
                                disabled={!perms.canManageOrders}
                                leadingIcon={<Package size={13} />}
                                onClick={() =>
                                  onOrderAction({ orderId: selectedOrder.id, action: 'pack' })
                                }
                              >
                                Mark Packed
                              </DsButton>
                            )}
                            {(selectedOrder.physicalStatus === 'Unfulfilled' ||
                              selectedOrder.physicalStatus === 'Packed') && (
                              <DsButton
                                size="sm"
                                variant="primary"
                                disabled={!perms.canManageOrders}
                                leadingIcon={<Truck size={13} />}
                                onClick={() => {
                                  setTracking(`AST${Math.floor(10000000 + Math.random() * 89999999)}IN`);
                                  setModalError('');
                                  setDispatchOpen(true);
                                }}
                              >
                                Dispatch Shipment
                              </DsButton>
                            )}
                            {selectedOrder.physicalStatus === 'Dispatched' && (
                              <DsButton
                                size="sm"
                                variant="primary"
                                disabled={!perms.canManageOrders}
                                leadingIcon={<CheckCircle2 size={13} />}
                                onClick={() =>
                                  onOrderAction({ orderId: selectedOrder.id, action: 'deliver' })
                                }
                              >
                                Confirm Delivered
                              </DsButton>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Digital Fulfillment Card */}
                    <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--ds-navy)]">
                          <BookDown size={14} /> Digital eBook Fulfillment
                        </span>
                        <DsStatus
                          tone={digitalTone(selectedOrder.digitalStatus)}
                          label={selectedOrder.digitalStatus}
                        />
                      </div>
                      {selectedOrder.digitalStatus === 'Not Applicable' ? (
                        <p className="text-[12px] text-[var(--ds-text-muted)]">
                          No eBook line items in this order.
                        </p>
                      ) : (
                        <>
                          {selectedOrder.digitalLicenseKey && (
                            <p className="text-[12px] text-[var(--ds-slate)]">
                              License Key:{' '}
                              <code className="font-mono font-semibold text-[var(--ds-navy)]">
                                {selectedOrder.digitalLicenseKey}
                              </code>
                            </p>
                          )}
                          <div className="pt-1">
                            {selectedOrder.digitalStatus === 'Pending Issue' && (
                              <DsButton
                                size="sm"
                                variant="primary"
                                disabled={!perms.canManageOrders}
                                leadingIcon={<BookDown size={13} />}
                                onClick={() =>
                                  onOrderAction({
                                    orderId: selectedOrder.id,
                                    action: 'issue_digital',
                                  })
                                }
                              >
                                Issue eBook License
                              </DsButton>
                            )}
                            {selectedOrder.digitalStatus === 'Access Issued' && (
                              <p className="text-[11px] text-[var(--ds-success-text)]">
                                Issued {formatDateTimeShort(selectedOrder.digitalIssuedAt ?? '')}
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Cancellation & Refund Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-3">
                    {selectedOrder.refundRequest ? (
                      <div className="flex flex-1 flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-3 py-2 text-[12px]">
                        <div>
                          <strong className="text-[var(--ds-warning-text)]">
                            Refund {selectedOrder.refundRequest.status} (
                            {formatInr(selectedOrder.refundRequest.amountPaise)})
                          </strong>
                          <p className="text-[var(--ds-text)]">
                            {selectedOrder.refundRequest.reason}
                          </p>
                        </div>
                        {selectedOrder.refundRequest.status === 'Requested' && (
                          <div className="flex gap-1.5">
                            <DsButton
                              size="sm"
                              variant="primary"
                              disabled={!perms.canManageOrders}
                              onClick={() =>
                                onOrderAction({
                                  orderId: selectedOrder.id,
                                  action: 'resolve_refund',
                                  approve: true,
                                })
                              }
                            >
                              Approve Refund
                            </DsButton>
                            <DsButton
                              size="sm"
                              variant="destructive"
                              disabled={!perms.canManageOrders}
                              onClick={() =>
                                onOrderAction({
                                  orderId: selectedOrder.id,
                                  action: 'resolve_refund',
                                  approve: false,
                                })
                              }
                            >
                              Reject
                            </DsButton>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <DsButton
                          size="sm"
                          variant="secondary"
                          disabled={!perms.canManageOrders || selectedOrder.paymentStatus === 'Refunded'}
                          leadingIcon={<RotateCcw size={13} />}
                          onClick={() => {
                            setRefundRupees(String(Math.round(selectedOrder.totalPaise / 100)));
                            setRefundReason('');
                            setModalError('');
                            setRefundOpen(true);
                          }}
                        >
                          Request Refund
                        </DsButton>
                        <DsButton
                          size="sm"
                          variant="destructive"
                          disabled={
                            !perms.canManageOrders ||
                            selectedOrder.physicalStatus === 'Delivered' ||
                            selectedOrder.physicalStatus === 'Cancelled'
                          }
                          leadingIcon={<XCircle size={13} />}
                          onClick={() => {
                            setCancelReason('');
                            setModalError('');
                            setCancelOpen(true);
                          }}
                        >
                          Cancel Order
                        </DsButton>
                      </div>
                    )}
                  </div>
                </div>
              </DsSection>
            </>
          ) : (
            <DsEmptyState
              icon={<ShoppingBag size={18} />}
              title="Select an order"
              description="Choose an order from the list to manage physical dispatch, digital eBook delivery, or refunds."
            />
          )}
        </div>
      </div>

      {/* Dispatch Modal */}
      <DsDialog
        open={dispatchOpen}
        onOpenChange={setDispatchOpen}
        title="Dispatch Physical Shipment"
        description={`Assign courier partner and AWB tracking number for ${selectedOrder?.orderNumber ?? ''}.`}
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setDispatchOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={handleDispatch}>
              Confirm Dispatch
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {modalError && (
            <p role="alert" className="text-[12px] text-[var(--ds-danger-text)]">
              {modalError}
            </p>
          )}
          <DsSelect
            label="Courier Partner"
            value={courier}
            onValueChange={setCourier}
            options={[
              { value: 'BlueDart Express', label: 'BlueDart Express' },
              { value: 'Delhivery Surface', label: 'Delhivery Surface' },
              { value: 'India Post Speed Post', label: 'India Post Speed Post' },
            ]}
          />
          <DsInput
            label="AWB / Tracking Number"
            required
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
          />
        </div>
      </DsDialog>

      {/* Cancel Order Modal */}
      <DsDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel Order"
        description="Cancelling revokes pending eBook licenses and marks paid orders for refund in synthetic preview."
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep Order
            </DsButton>
            <DsButton variant="destructive" onClick={handleCancel}>
              Confirm Cancellation
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {modalError && (
            <p role="alert" className="text-[12px] text-[var(--ds-danger-text)]">
              {modalError}
            </p>
          )}
          <DsInput
            label="Cancellation Reason"
            required
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="e.g. Customer requested address change before dispatch"
          />
        </div>
      </DsDialog>

      {/* Refund Request Modal */}
      <DsDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        title="Create Refund Request"
        description={`Order total: ${selectedOrder ? formatInr(selectedOrder.totalPaise) : '—'}`}
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setRefundOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={handleRefundRequest}>
              Submit Refund Request
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {modalError && (
            <p role="alert" className="text-[12px] text-[var(--ds-danger-text)]">
              {modalError}
            </p>
          )}
          <DsInput
            label="Refund Amount (₹)"
            type="number"
            min={1}
            value={refundRupees}
            onChange={(e) => setRefundRupees(e.target.value)}
          />
          <DsInput
            label="Refund Reason"
            required
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
            placeholder="e.g. Damaged spine during courier transit"
          />
        </div>
      </DsDialog>
    </div>
  );
}
