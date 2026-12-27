import { useMemo, useState } from 'react';
import { MapPin, Search, ShoppingBag, Users } from 'lucide-react';
import {
  EmptyState as DsEmptyState,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Status as DsStatus,
} from '../../../design-system';
import { formatDateTimeShort, formatInr } from '../bookstoreStore';
import type { BookstoreState, StoreCustomer } from '../types';

export default function CustomersModule({
  state,
  loading,
  onOpenOrder,
}: {
  state: BookstoreState;
  loading: boolean;
  onOpenOrder: (orderId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState<'all' | StoreCustomer['segment']>('all');
  const [selectedId, setSelectedId] = useState<string>(state.customers[0]?.id ?? '');

  const customerSummaries = useMemo(() => {
    return state.customers.map((customer) => {
      const orders = state.orders.filter((o) => o.customerId === customer.id);
      const totalSpentPaise = orders
        .filter((o) => o.paymentStatus !== 'Refunded')
        .reduce((s, o) => s + o.totalPaise, 0);
      const unitsPurchased = orders.reduce(
        (s, o) => s + o.items.reduce((sum, li) => sum + li.quantity, 0),
        0,
      );
      return { customer, orders, totalSpentPaise, unitsPurchased };
    });
  }, [state.customers, state.orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customerSummaries.filter(({ customer }) => {
      if (segment !== 'all' && customer.segment !== segment) return false;
      if (!q) return true;
      return `${customer.name} ${customer.email} ${customer.phone} ${customer.addresses.map((a) => a.city).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [customerSummaries, query, segment]);

  const activeEntry =
    filtered.find((e) => e.customer.id === selectedId) ?? filtered[0];

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="READERS & BUYERS"
        title="Customers"
        subtitle="Inspect retail readers, institutional libraries, and bookstore partners along with order histories, delivery addresses, and purchase summaries."
        meta={[
          `${state.customers.length} customers`,
          `${state.customers.filter((c) => c.segment === 'Institutional').length} institutional`,
          `${state.customers.filter((c) => c.segment === 'Bookstore Partner').length} bookstore partners`,
        ]}
      />

      <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5">
        <DsInput
          aria-label="Search customers"
          placeholder="Search name, email, phone, or city…"
          leadingIcon={<Search size={14} />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          wrapperClassName="min-w-[220px] flex-1"
        />
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'Retail Reader', 'Institutional', 'Bookstore Partner'] as const).map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSegment(seg)}
              className={
                'rounded-[var(--radius-control)] border px-3 py-1.5 text-[12px] font-semibold ' +
                (segment === seg
                  ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
                  : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]')
              }
            >
              {seg === 'all' ? 'All Segments' : seg}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <DsSection
          title={`Customer Directory (${filtered.length})`}
          loading={loading}
          className="lg:col-span-5"
          bodyClassName="p-0"
        >
          {filtered.length === 0 ? (
            <div className="p-4">
              <DsEmptyState
                icon={<Users size={18} />}
                title="No customers match"
                description="Try clearing your search or segment filter."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {filtered.map(({ customer, orders, totalSpentPaise }) => {
                const isSelected = activeEntry?.customer.id === customer.id;
                return (
                  <button
                    key={customer.id}
                    type="button"
                    onClick={() => setSelectedId(customer.id)}
                    className={
                      'flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ' +
                      (isSelected
                        ? 'bg-[var(--ds-navy-tint)]'
                        : 'hover:bg-[var(--ds-surface-hover)]')
                    }
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-[var(--ds-text)]">
                        {customer.name}
                      </p>
                      <p className="truncate text-[12px] text-[var(--ds-text-muted)]">
                        {customer.email} · {customer.segment}
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-[13px] font-bold text-[var(--ds-text)]">
                        {formatInr(totalSpentPaise)}
                      </p>
                      <p className="text-[11px] text-[var(--ds-text-muted)]">
                        {orders.length} order(s)
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </DsSection>

        <div className="space-y-5 lg:col-span-7">
          {activeEntry ? (
            <>
              <DsSection
                title={activeEntry.customer.name}
                description={`${activeEntry.customer.email} · ${activeEntry.customer.phone} · Joined ${activeEntry.customer.joinedAt}`}
                action={
                  <DsStatus tone="info" label={activeEntry.customer.segment} />
                }
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3">
                      <p className="text-[11px] font-semibold text-[var(--ds-text-muted)]">
                        Lifetime Spend
                      </p>
                      <p className="mt-1 text-[18px] font-bold tabular-nums text-[var(--ds-navy)]">
                        {formatInr(activeEntry.totalSpentPaise)}
                      </p>
                    </div>
                    <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3">
                      <p className="text-[11px] font-semibold text-[var(--ds-text-muted)]">
                        Orders Placed
                      </p>
                      <p className="mt-1 text-[18px] font-bold tabular-nums text-[var(--ds-text)]">
                        {activeEntry.orders.length}
                      </p>
                    </div>
                    <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3">
                      <p className="text-[11px] font-semibold text-[var(--ds-text-muted)]">
                        Books Purchased
                      </p>
                      <p className="mt-1 text-[18px] font-bold tabular-nums text-[var(--ds-text)]">
                        {activeEntry.unitsPurchased}
                      </p>
                    </div>
                  </div>

                  {activeEntry.customer.notes && (
                    <p className="text-[12px] text-[var(--ds-slate)]">
                      <strong>Account Note:</strong> {activeEntry.customer.notes}
                    </p>
                  )}

                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[var(--ds-slate)]">
                      <MapPin size={13} /> Saved Delivery Addresses
                    </h3>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {activeEntry.customer.addresses.map((addr) => (
                        <div
                          key={addr.id}
                          className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-3 text-[12px]"
                        >
                          <div className="flex items-center justify-between">
                            <strong className="text-[var(--ds-text)]">{addr.label}</strong>
                            {addr.isDefault && <DsStatus tone="success" label="Default" inline />}
                          </div>
                          <p className="mt-1 text-[var(--ds-text)]">{addr.recipient}</p>
                          <p className="text-[var(--ds-text-muted)]">
                            {addr.line1}, {addr.city}, {addr.state} — {addr.pincode}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--ds-slate)]">
                            {addr.phone}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[var(--ds-slate)]">
                      <ShoppingBag size={13} /> Order History
                    </h3>
                    {activeEntry.orders.length === 0 ? (
                      <p className="text-[12px] text-[var(--ds-text-muted)]">No orders recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
                        {activeEntry.orders.map((ord) => (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={() => onOpenOrder(ord.id)}
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[12px] hover:bg-[var(--ds-surface-hover)]"
                          >
                            <div>
                              <span className="font-mono font-bold text-[var(--ds-navy)]">
                                {ord.orderNumber}
                              </span>
                              <span className="ml-2 text-[var(--ds-text-muted)]">
                                {formatDateTimeShort(ord.createdAt)} · {ord.items.length} item(s)
                              </span>
                            </div>
                            <div className="flex items-center gap-2.5 tabular-nums">
                              <DsStatus
                                tone={ord.paymentStatus === 'Paid' ? 'success' : 'warning'}
                                label={ord.paymentStatus}
                                inline
                              />
                              <span className="font-bold text-[var(--ds-text)]">
                                {formatInr(ord.totalPaise)}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </DsSection>
            </>
          ) : (
            <DsEmptyState
              icon={<Users size={18} />}
              title="Select a customer"
              description="Choose a customer to inspect purchase summaries and saved addresses."
            />
          )}
        </div>
      </div>
    </div>
  );
}
