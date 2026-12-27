import { useState } from 'react';
import { Edit3, Plus, Tag } from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Progress as DsProgress,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
} from '../../../design-system';
import { formatInr, getPermissionsForRole } from '../bookstoreStore';
import type {
  ActionResult,
  BookstoreState,
  DiscountCoupon,
  DiscountEligibility,
  DiscountType,
} from '../types';

export default function DiscountsModule({
  state,
  loading,
  onSaveDiscount,
}: {
  state: BookstoreState;
  loading: boolean;
  onSaveDiscount: (
    coupon: Omit<DiscountCoupon, 'id' | 'usedCount'> & { id?: string },
  ) => ActionResult<DiscountCoupon>;
}) {
  const perms = getPermissionsForRole(state.role);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | undefined>(undefined);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DiscountType>('percentage');
  const [valueInput, setValueInput] = useState('10');
  const [minOrderRupees, setMinOrderRupees] = useState('500');
  const [startsAt, setStartsAt] = useState('2026-12-01');
  const [endsAt, setEndsAt] = useState('2027-02-28');
  const [usageLimit, setUsageLimit] = useState('250');
  const [eligibility, setEligibility] = useState<DiscountEligibility>('all');
  const [eligibleIds, setEligibleIds] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [error, setError] = useState('');

  const openModal = (coupon?: DiscountCoupon) => {
    setEditId(coupon?.id);
    setCode(coupon?.code ?? '');
    setTitle(coupon?.title ?? '');
    setType(coupon?.type ?? 'percentage');
    setValueInput(
      coupon
        ? String(coupon.type === 'fixed' ? Math.round(coupon.value / 100) : coupon.value)
        : '10',
    );
    setMinOrderRupees(coupon ? String(Math.round(coupon.minOrderPaise / 100)) : '500');
    setStartsAt(coupon?.startsAt ?? '2026-12-01');
    setEndsAt(coupon?.endsAt ?? '2027-02-28');
    setUsageLimit(String(coupon?.usageLimit ?? 250));
    setEligibility(coupon?.eligibility ?? 'all');
    setEligibleIds(coupon?.eligibleIds ?? []);
    setActive(coupon?.active ?? true);
    setError('');
    setOpen(true);
  };

  const handleSubmit = () => {
    const numericVal = Number(valueInput);
    const res = onSaveDiscount({
      id: editId,
      code,
      title,
      type,
      value: type === 'fixed' ? Math.round(numericVal * 100) : numericVal,
      minOrderPaise: Math.max(0, Math.round(Number(minOrderRupees) * 100)),
      startsAt,
      endsAt,
      usageLimit: Math.max(1, Number(usageLimit)),
      eligibility,
      eligibleIds: eligibility === 'all' ? [] : eligibleIds,
      active,
    });
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setOpen(false);
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="PROMOTIONS & COUPONS"
        title="Discounts & Promotions"
        subtitle="Configure percentage and fixed INR coupons with validity dates, redemption caps, and book or collection eligibility."
        meta={[
          `${state.discounts.filter((d) => d.active).length} active coupons`,
          `${state.discounts.reduce((s, d) => s + d.usedCount, 0)} total redemptions`,
        ]}
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageDiscounts}
            leadingIcon={<Plus size={14} />}
            onClick={() => openModal()}
          >
            Create Coupon
          </DsButton>
        }
      />

      <DsSection
        title="Coupon Directory"
        icon={<Tag size={18} />}
        loading={loading}
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] uppercase tracking-wide text-[var(--ds-text-muted)]">
                <th className="px-4 py-2.5">Code & Campaign</th>
                <th className="px-4 py-2.5">Discount Value</th>
                <th className="px-4 py-2.5">Validity Window</th>
                <th className="px-4 py-2.5">Eligibility</th>
                <th className="px-4 py-2.5">Usage</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ds-border-subtle)]">
              {state.discounts.map((coupon) => {
                const pctUsed = Math.min(
                  100,
                  Math.round((coupon.usedCount / Math.max(1, coupon.usageLimit)) * 100),
                );
                return (
                  <tr key={coupon.id} className="hover:bg-[var(--ds-surface-hover)]">
                    <td className="px-4 py-3">
                      <code className="font-mono text-[13px] font-bold text-[var(--ds-navy)]">
                        {coupon.code}
                      </code>
                      <div className="text-[12px] text-[var(--ds-text-muted)]">{coupon.title}</div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <div className="font-semibold text-[var(--ds-text)]">
                        {coupon.type === 'percentage'
                          ? `${coupon.value}% off`
                          : `${formatInr(coupon.value)} flat off`}
                      </div>
                      <div className="text-[11px] text-[var(--ds-text-muted)]">
                        Min order {formatInr(coupon.minOrderPaise)}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[var(--ds-slate)]">
                      {coupon.startsAt} → {coupon.endsAt}
                    </td>
                    <td className="px-4 py-3 text-[12px] text-[var(--ds-slate)]">
                      {coupon.eligibility === 'all'
                        ? 'Entire catalogue'
                        : coupon.eligibility === 'collections'
                          ? `${coupon.eligibleIds.length} collection(s)`
                          : `${coupon.eligibleIds.length} book(s)`}
                    </td>
                    <td className="px-4 py-3 min-w-[130px]">
                      <div className="mb-1 flex justify-between text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                        <span>{coupon.usedCount} used</span>
                        <span>/ {coupon.usageLimit}</span>
                      </div>
                      <DsProgress value={pctUsed} label={`${coupon.code} usage`} />
                    </td>
                    <td className="px-4 py-3">
                      <DsStatus
                        tone={coupon.active ? 'success' : 'neutral'}
                        label={coupon.active ? 'Active' : 'Inactive'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <DsButton
                          size="sm"
                          variant="ghost"
                          disabled={!perms.canManageDiscounts}
                          onClick={() =>
                            onSaveDiscount({
                              id: coupon.id,
                              code: coupon.code,
                              title: coupon.title,
                              type: coupon.type,
                              value: coupon.value,
                              minOrderPaise: coupon.minOrderPaise,
                              startsAt: coupon.startsAt,
                              endsAt: coupon.endsAt,
                              usageLimit: coupon.usageLimit,
                              eligibility: coupon.eligibility,
                              eligibleIds: coupon.eligibleIds,
                              active: !coupon.active,
                            })
                          }
                        >
                          {coupon.active ? 'Pause' : 'Activate'}
                        </DsButton>
                        <DsButton
                          size="sm"
                          variant="secondary"
                          disabled={!perms.canManageDiscounts}
                          leadingIcon={<Edit3 size={13} />}
                          onClick={() => openModal(coupon)}
                        >
                          Edit
                        </DsButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </DsSection>

      <DsDialog
        open={open}
        onOpenChange={setOpen}
        title={editId ? 'Edit Coupon Rule' : 'Create Promotion Coupon'}
        maxWidth="lg"
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={handleSubmit}>
              Save Coupon
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {error && (
            <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
              {error}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DsInput
              label="Coupon Code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="WINTER15"
            />
            <DsInput
              label="Campaign Title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Winter Reading 15% Off"
            />
            <DsSelect
              label="Discount Type"
              value={type}
              onValueChange={(v) => setType(v as DiscountType)}
              options={[
                { value: 'percentage', label: 'Percentage (%)' },
                { value: 'fixed', label: 'Fixed Amount (₹ INR)' },
              ]}
            />
            <DsInput
              label={type === 'percentage' ? 'Percentage Off (1–90%)' : 'Discount Amount (₹)'}
              type="number"
              min={1}
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
            />
            <DsInput
              label="Minimum Order Value (₹)"
              type="number"
              min={0}
              value={minOrderRupees}
              onChange={(e) => setMinOrderRupees(e.target.value)}
            />
            <DsInput
              label="Total Usage Limit"
              type="number"
              min={1}
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
            />
            <DsInput
              label="Valid From"
              type="date"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
            <DsInput
              label="Valid Until"
              type="date"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>

          <DsSelect
            label="Product / Collection Eligibility"
            value={eligibility}
            onValueChange={(v) => {
              setEligibility(v as DiscountEligibility);
              setEligibleIds([]);
            }}
            options={[
              { value: 'all', label: 'Entire Published Catalogue' },
              { value: 'collections', label: 'Specific Curated Collections' },
              { value: 'books', label: 'Specific Book Titles' },
            ]}
          />

          {eligibility !== 'all' && (
            <div className="max-h-36 space-y-1 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--ds-border)] p-2.5">
              {(eligibility === 'collections'
                ? state.collections.map((c) => ({ id: c.id, label: c.title }))
                : state.books.map((b) => ({ id: b.id, label: b.title }))
              ).map((item) => (
                <label
                  key={item.id}
                  className="flex cursor-pointer items-center gap-2 text-[12px]"
                >
                  <input
                    type="checkbox"
                    checked={eligibleIds.includes(item.id)}
                    onChange={() =>
                      setEligibleIds((prev) =>
                        prev.includes(item.id)
                          ? prev.filter((id) => id !== item.id)
                          : [...prev, item.id],
                      )
                    }
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="size-4 accent-[var(--ds-navy)]"
            />
            Coupon active immediately
          </label>
        </div>
      </DsDialog>
    </div>
  );
}
