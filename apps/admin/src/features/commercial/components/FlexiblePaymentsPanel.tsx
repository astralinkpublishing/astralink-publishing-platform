import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Dialog, Input, Section, Select, Status, Table } from '../../../design-system';
import type { StatusTone, TableColumn } from '../../../design-system';
import {
  netPlanTotal,
  recordFlexiblePayment,
  saveProjectPaymentPlan,
  updatePaymentRecordStatus,
} from '../commercialStore';
import { inrToPaise, paiseToInr } from '../money';
import { PAYMENT_STATUS_LABELS } from '../types';
import type {
  CommercialState,
  PaymentMethod,
  PaymentMode,
  PaymentRecord,
  PaymentRecordStatus,
} from '../types';

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function recordTone(status: PaymentRecordStatus): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'recorded') return 'info';
  if (status === 'pending') return 'warning';
  return 'danger';
}

interface DraftInstallment {
  id?: string;
  label: string;
  milestone: string;
  amountInr: string;
  dueDate: string;
}

export interface FlexiblePaymentsPanelProps {
  projectId: string;
  authorId: string;
  defaultDealInr?: number;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  defaultActor?: string;
  previewMode?: boolean;
}

export default function FlexiblePaymentsPanel({
  projectId,
  authorId,
  defaultDealInr = 18500,
  commercial,
  onCommercialChange,
  defaultActor = 'Rohan Kulkarni',
  previewMode = true,
}: FlexiblePaymentsPanelProps) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const isReadOnly = !previewMode;
  const plan = commercial.paymentPlans.find((p) => p.projectId === projectId) ?? null;
  const payments = commercial.payments.filter((p) => p.projectId === projectId);
  const todayIso = new Date().toISOString().slice(0, 10);

  const [syncedKey, setSyncedKey] = useState('');
  const [mode, setMode] = useState<PaymentMode>('installments');
  const [agreedDeal, setAgreedDeal] = useState(String(defaultDealInr));
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [approvedDiscount, setApprovedDiscount] = useState('0');
  const [exceptionNote, setExceptionNote] = useState('');
  const [coordinator, setCoordinator] = useState(defaultActor);
  const [rows, setRows] = useState<DraftInstallment[]>([
    { label: 'Full payment', milestone: 'Agreement signed', amountInr: String(defaultDealInr), dueDate: todayIso },
  ]);

  const [recordOpen, setRecordOpen] = useState(false);
  const [payInstallmentId, setPayInstallmentId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payStatus, setPayStatus] = useState<PaymentRecordStatus>('recorded');
  const [payRef, setPayRef] = useState('');
  const [payZohoRef, setPayZohoRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const syncKey = `${projectId}:${plan?.updatedAt ?? 'none'}:${plan?.installments.length ?? 0}`;
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    if (plan) {
      setMode(plan.mode);
      setAgreedDeal(String(plan.agreedDealInr));
      setAdditionalCharges(String(plan.additionalChargesInr));
      setApprovedDiscount(String(plan.approvedDiscountInr));
      setExceptionNote(plan.authorizedExceptionNote);
      setCoordinator(plan.coordinator);
      setRows(
        plan.installments.map((i) => ({
          id: i.id,
          label: i.label,
          milestone: i.milestone,
          amountInr: String(i.amountInr),
          dueDate: i.dueDate,
        })),
      );
    } else {
      setMode('full');
      setAgreedDeal(String(defaultDealInr));
      setAdditionalCharges('0');
      setApprovedDiscount('0');
      setExceptionNote('');
      setRows([
        {
          label: 'Full payment',
          milestone: 'Agreement signed',
          amountInr: String(defaultDealInr),
          dueDate: todayIso,
        },
      ]);
    }
  }

  const netTarget = netPlanTotal({
    agreedDealInr: Number(agreedDeal) || 0,
    additionalChargesInr: Number(additionalCharges) || 0,
    approvedDiscountInr: Number(approvedDiscount) || 0,
  });

  const rowsSumPaise = rows.reduce((sum, r) => {
    const val = Number(r.amountInr);
    if (!Number.isFinite(val) || val < 0) return sum;
    return sum + inrToPaise(val);
  }, 0);
  const netTargetPaise = inrToPaise(Math.max(0, netTarget));
  const rowsSum = paiseToInr(rowsSumPaise);
  const isBalanced = rowsSumPaise === netTargetPaise;

  const totalPaidPaise = plan
    ? plan.installments.reduce((s, i) => s + inrToPaise(i.paidInr), 0)
    : 0;
  const totalPaid = paiseToInr(totalPaidPaise);
  const totalOutstanding = plan
    ? paiseToInr(Math.max(0, inrToPaise(netPlanTotal(plan)) - totalPaidPaise))
    : netTarget;

  function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const next = saveProjectPaymentPlan(
        commercial,
        {
          projectId,
          authorId,
          mode,
          agreedDealInr: Number(agreedDeal),
          additionalChargesInr: Number(additionalCharges),
          approvedDiscountInr: Number(approvedDiscount),
          installments: rows.map((r) => ({
            id: r.id,
            label: r.label,
            milestone: r.milestone,
            amountInr: Number(r.amountInr),
            dueDate: r.dueDate,
          })),
          authorizedExceptionNote: exceptionNote,
          coordinator,
        },
        new Date().toISOString(),
        todayIso,
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNotice('Changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule.');
    }
  }

  function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    if (!plan) return;
    setError('');
    setNotice('');
    try {
      const { state } = recordFlexiblePayment(
        commercial,
        {
          planId: plan.id,
          installmentId: payInstallmentId || null,
          amountInr: Number(payAmount),
          method: payMethod,
          status: payStatus,
          referenceNumber: payRef,
          zohoInvoiceRef: payZohoRef,
          recordedBy: coordinator || defaultActor,
          notes: payNotes,
        },
        new Date().toISOString(),
        todayIso,
        { mode: runtimeMode },
      );
      onCommercialChange(state);
      setRecordOpen(false);
      setPayAmount('');
      setPayRef('');
      setPayZohoRef('');
      setPayNotes('');
      setNotice('Payment recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    }
  }

  function handlePaymentStatusUpdate(paymentId: string, nextStatus: PaymentRecordStatus) {
    setError('');
    setNotice('');
    try {
      const next = updatePaymentRecordStatus(commercial, paymentId, nextStatus, todayIso, {
        mode: runtimeMode,
      });
      onCommercialChange(next);
      setNotice(`Payment marked ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment status.');
    }
  }

  const paymentColumns: TableColumn<PaymentRecord>[] = [
    {
      key: 'ref',
      header: 'Reference',
      render: (row) => (
        <div>
          <div className="font-mono text-[12px] font-semibold text-[var(--ds-text)]">
            {row.referenceNumber}
          </div>
          <div className="text-[11px] text-[var(--ds-text-muted)]">
            {row.method.replaceAll('_', ' ').toUpperCase()} · {row.receiptNumber}
            {row.syntheticReference !== false ? ' · Preview only' : ''}
            {row.zohoInvoiceRef ? ` · ${row.zohoInvoiceRef}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      numeric: true,
      render: (row) => (
        <span className="font-mono text-[13px] tabular-nums font-medium text-[var(--ds-text)]">
          {formatInr(row.amountInr)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Status inline tone={recordTone(row.status)} label={PAYMENT_STATUS_LABELS[row.status]} />
      ),
    },
    {
      key: 'action',
      header: 'Update',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {row.status === 'recorded' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={isReadOnly}
              onClick={() => handlePaymentStatusUpdate(row.id, 'reversed')}
            >
              Reverse
            </Button>
          )}
          {(row.status === 'recorded' || row.status === 'verified') && (
            <Button
              size="sm"
              variant="secondary"
              disabled={isReadOnly}
              onClick={() => handlePaymentStatusUpdate(row.id, 'refunded')}
            >
              Refund
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Section
        title="Payment schedule"
        action={
          plan ? (
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<Plus size={14} />}
              disabled={isReadOnly}
              onClick={() => {
                setError('');
                const firstUnpaid = plan.installments.find((i) => i.paidInr < i.amountInr);
                setPayInstallmentId(firstUnpaid?.id ?? '');
                setPayAmount(
                  firstUnpaid
                    ? String(paiseToInr(Math.max(0, inrToPaise(firstUnpaid.amountInr) - inrToPaise(firstUnpaid.paidInr))))
                    : '',
                );
                setRecordOpen(true);
              }}
            >
              Record payment
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-5">
          {isReadOnly && (
            <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
              Preview only. Changes are not saved.
            </p>
          )}

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-[var(--ds-border-subtle)] pb-4 text-[13px] sm:grid-cols-4">
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Net agreed</dt>
              <dd className="font-semibold tabular-nums text-[var(--ds-text)]">{formatInr(netTarget)}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Recorded paid</dt>
              <dd className="font-medium tabular-nums text-[var(--ds-text)]">{formatInr(totalPaid)}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Outstanding</dt>
              <dd className="font-semibold tabular-nums text-[var(--ds-text)]">{formatInr(totalOutstanding)}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Accounting</dt>
              <dd className="text-[var(--ds-text-muted)]">Awaiting verification</dd>
            </div>
          </dl>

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

          <form onSubmit={handleSavePlan} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <Select
                label="Payment mode"
                value={mode}
                onValueChange={(v) => setMode(v as PaymentMode)}
                options={[
                  { value: 'full', label: 'Full payment' },
                  { value: 'advance', label: 'Advance + balance' },
                  { value: 'installments', label: 'Custom installments' },
                  { value: 'milestone', label: 'Milestone schedule' },
                ]}
              />
              <Input
                label="Agreed deal (INR)"
                type="number"
                min={0}
                step="0.01"
                disabled={isReadOnly}
                value={agreedDeal}
                onChange={(e) => setAgreedDeal(e.target.value)}
              />
              <Input
                label="Additional charges"
                type="number"
                min={0}
                step="0.01"
                disabled={isReadOnly}
                value={additionalCharges}
                onChange={(e) => setAdditionalCharges(e.target.value)}
              />
              <Input
                label="Approved discount"
                type="number"
                min={0}
                step="0.01"
                disabled={isReadOnly}
                value={approvedDiscount}
                onChange={(e) => setApprovedDiscount(e.target.value)}
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[var(--ds-slate)]">Installments</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isReadOnly}
                  leadingIcon={<Plus size={13} />}
                  onClick={() =>
                    setRows((prev) => [
                      ...prev,
                      {
                        label: `Installment ${prev.length + 1}`,
                        milestone: 'Scheduled',
                        amountInr: String(paiseToInr(Math.max(0, netTargetPaise - rowsSumPaise))),
                        dueDate: todayIso,
                      },
                    ])
                  }
                >
                  Add line
                </Button>
              </div>

              {rows.map((row, idx) => (
                <div key={row.id ?? idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <Input
                    aria-label="Installment label"
                    placeholder="Label"
                    disabled={isReadOnly}
                    value={row.label}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                      )
                    }
                    wrapperClassName="sm:col-span-4"
                  />
                  <Input
                    aria-label="Milestone"
                    placeholder="Milestone"
                    disabled={isReadOnly}
                    value={row.milestone}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, milestone: e.target.value } : item)),
                      )
                    }
                    wrapperClassName="sm:col-span-3"
                  />
                  <Input
                    aria-label="Amount INR"
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={isReadOnly}
                    value={row.amountInr}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, amountInr: e.target.value } : item)),
                      )
                    }
                    wrapperClassName="sm:col-span-2"
                  />
                  <Input
                    aria-label="Due date"
                    type="date"
                    disabled={isReadOnly}
                    value={row.dueDate}
                    onChange={(e) =>
                      setRows((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, dueDate: e.target.value } : item)),
                      )
                    }
                    wrapperClassName="sm:col-span-2"
                  />
                  <div className="flex items-center justify-end sm:col-span-1">
                    {rows.length > 1 && !isReadOnly && (
                      <button
                        type="button"
                        aria-label="Remove installment"
                        onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-md p-2 text-[var(--ds-slate)] hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-danger-text)]"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Coordinator"
                disabled={isReadOnly}
                value={coordinator}
                onChange={(e) => setCoordinator(e.target.value)}
              />
              <Input
                label="Exception note"
                disabled={isReadOnly}
                placeholder="Optional authorized override note"
                value={exceptionNote}
                onChange={(e) => setExceptionNote(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span
                className={
                  'text-[12px] tabular-nums ' +
                  (isBalanced ? 'text-[var(--ds-text-muted)]' : 'font-medium text-[var(--ds-danger-text)]')
                }
              >
                Schedule sum {formatInr(rowsSum)} / Target {formatInr(netTarget)}
                {!isBalanced ? ' · Totals must match' : ''}
              </span>
              <Button type="submit" size="sm" variant="primary" disabled={isReadOnly || !isBalanced}>
                Save schedule
              </Button>
            </div>
          </form>
        </div>
      </Section>

      <Section title="Payment history">
        <Table
          columns={paymentColumns}
          rows={payments}
          rowKey={(p) => p.id}
          emptyTitle="No payments recorded"
          emptyDescription="Manual cash, UPI, bank transfer, or online payment references appear here."
        />
      </Section>

      <Dialog open={recordOpen} onOpenChange={setRecordOpen} title="Record payment" maxWidth="sm">
        <form onSubmit={handleRecordPayment} className="space-y-3.5">
          {plan && (
            <Select
              label="Installment"
              value={payInstallmentId}
              onValueChange={setPayInstallmentId}
              options={[
                { value: '', label: 'Auto-apply to next due' },
                ...plan.installments.map((i) => ({
                  value: i.id,
                  label: `${i.label} (${formatInr(paiseToInr(Math.max(0, inrToPaise(i.amountInr) - inrToPaise(i.paidInr))))} due)`,
                })),
              ]}
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Amount (INR)"
              type="number"
              min={0.01}
              step="0.01"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
            <Select
              label="Method"
              value={payMethod}
              onValueChange={(v) => setPayMethod(v as PaymentMethod)}
              options={[
                { value: 'upi', label: 'UPI' },
                { value: 'bank_transfer', label: 'Bank transfer' },
                { value: 'cash', label: 'Cash' },
                { value: 'online_reference', label: 'Online reference' },
              ]}
            />
          </div>
          <Select
            label="Entry status"
            value={payStatus}
            onValueChange={(v) => setPayStatus(v as PaymentRecordStatus)}
            options={[
              { value: 'recorded', label: 'Recorded (unverified)' },
              { value: 'pending', label: 'Pending' },
              { value: 'failed', label: 'Failed' },
            ]}
          />
          <Input
            label="Reference number"
            required
            placeholder="UTR / UPI / receipt reference"
            value={payRef}
            onChange={(e) => setPayRef(e.target.value)}
          />
          <Input
            label="Invoice reference"
            placeholder="Optional"
            value={payZohoRef}
            onChange={(e) => setPayZohoRef(e.target.value)}
          />
          <Input label="Notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          <p className="text-[12px] text-[var(--ds-text-muted)]">
            Manual entries need verification.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setRecordOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isReadOnly}>
              Save payment
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
