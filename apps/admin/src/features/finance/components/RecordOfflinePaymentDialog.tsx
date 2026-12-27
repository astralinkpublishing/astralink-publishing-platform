import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Button,
  Dialog,
  InlineFeedback,
  Input,
  Select,
  Textarea,
} from '@/design-system';
import type { CommercialOperationsAdapter, CommercialPlan } from '../../../backend/commercialOperations';
import { recordFlexiblePayment } from '../../commercial/commercialStore';
import { inrToPaise, paiseToInr } from '../../commercial/money';
import type { CommercialState, PaymentMethod } from '../../commercial/types';
import { formatInrPaise } from '../financeModel';
import type { FinanceReceivableRecord } from '../financeModel';

export interface RecordOfflinePaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receivables: readonly FinanceReceivableRecord[];
  defaultProjectId?: string;
  isConnectedAdmin: boolean;
  previewMode: boolean;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  commercialApi?: CommercialOperationsAdapter;
  defaultActor: string;
  todayIso: string;
  onConnectedSuccess?: (updatedPlan: CommercialPlan) => void;
  onPreviewSuccess?: (projectId: string, receiptNumber: string) => void;
}

const PREVIEW_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cash', label: 'Cash' },
  { value: 'online_reference', label: 'Online reference' },
];

const CONNECTED_METHODS: readonly { value: 'upi' | 'bank_transfer' | 'cash'; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cash', label: 'Cash' },
];

export default function RecordOfflinePaymentDialog({
  open,
  onOpenChange,
  receivables,
  defaultProjectId,
  isConnectedAdmin,
  previewMode,
  commercial,
  onCommercialChange,
  commercialApi,
  defaultActor,
  todayIso,
  onConnectedSuccess,
  onPreviewSuccess,
}: RecordOfflinePaymentDialogProps) {
  const selectableRecords = useMemo(
    () =>
      receivables.filter(
        (r) => r.outstandingPaise > 0 && r.paymentEnvironment !== 'sandbox',
      ),
    [receivables],
  );

  const [projectId, setProjectId] = useState(defaultProjectId ?? '');
  const [installmentId, setInstallmentId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIso);
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [reference, setReference] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const idempotencyRef = useRef<{ payload: string; key: string } | null>(null);
  const submittingLockRef = useRef(false);

  const selectedRecord = useMemo(
    () =>
      receivables.find((r) => r.projectId === projectId) ??
      selectableRecords[0] ??
      null,
    [receivables, selectableRecords, projectId],
  );

  const unpaidInstallments = useMemo(
    () =>
      (selectedRecord?.installments ?? []).filter(
        (inst) => inst.outstandingPaise > 0,
      ),
    [selectedRecord],
  );

  // Reset form cleanly when dialog opens
  useEffect(() => {
    if (!open) return;
    const initialRec =
      (defaultProjectId
        ? receivables.find((r) => r.projectId === defaultProjectId)
        : undefined) ??
      selectableRecords[0] ??
      null;
    setProjectId(initialRec?.projectId ?? '');
    setInstallmentId('');
    const nextUnpaid = initialRec?.installments.find((i) => i.outstandingPaise > 0);
    const suggestedPaise =
      nextUnpaid?.outstandingPaise ?? initialRec?.outstandingPaise ?? 0;
    setAmountText(suggestedPaise > 0 ? String(paiseToInr(suggestedPaise)) : '');
    setPaymentDate(todayIso);
    setMethod('upi');
    setReference('');
    setInvoiceRef(initialRec?.approvedInvoiceReferences[0] ?? '');
    setNotes('');
    setError('');
    idempotencyRef.current = null;
  }, [open, defaultProjectId, receivables, selectableRecords, todayIso]);

  function handleRecordChange(nextProjectId: string) {
    setProjectId(nextProjectId);
    setInstallmentId('');
    setError('');
    const rec = receivables.find((r) => r.projectId === nextProjectId);
    const nextUnpaid = rec?.installments.find((i) => i.outstandingPaise > 0);
    const suggestedPaise = nextUnpaid?.outstandingPaise ?? rec?.outstandingPaise ?? 0;
    setAmountText(suggestedPaise > 0 ? String(paiseToInr(suggestedPaise)) : '');
    setInvoiceRef(rec?.approvedInvoiceReferences[0] ?? '');
  }

  function handleInstallmentChange(nextInstId: string) {
    setInstallmentId(nextInstId);
    setError('');
    if (!selectedRecord) return;
    if (!nextInstId) {
      setAmountText(
        selectedRecord.outstandingPaise > 0
          ? String(paiseToInr(selectedRecord.outstandingPaise))
          : '',
      );
      return;
    }
    const inst = selectedRecord.installments.find((i) => i.id === nextInstId);
    if (inst && inst.outstandingPaise > 0) {
      setAmountText(String(paiseToInr(inst.outstandingPaise)));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingLockRef.current) return;
    setError('');

    if (!selectedRecord) {
      setError('Select an author payment record.');
      return;
    }

    const parsedAmount = Number(amountText);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid payment amount greater than zero.');
      return;
    }
    const amountPaise = inrToPaise(parsedAmount, 'Payment amount');
    const cleanRef = reference.trim();
    if (!cleanRef) {
      setError('Enter a UTR, bank, or receipt reference.');
      return;
    }

    const targetRemainingPaise = installmentId
      ? (selectedRecord.installments.find((i) => i.id === installmentId)?.outstandingPaise ??
        selectedRecord.outstandingPaise)
      : selectedRecord.outstandingPaise;

    if (amountPaise > targetRemainingPaise) {
      setError(
        `Amount exceeds remaining balance (${formatInrPaise(targetRemainingPaise)}).`,
      );
      return;
    }

    if (isConnectedAdmin) {
      if (!commercialApi?.configured) {
        setError('Payment records are unavailable. Try again later.');
        return;
      }
      if (selectedRecord.revision === null) {
        setError('Payment schedule revision unavailable. Reload the record and try again.');
        return;
      }
      const connectedMethod =
        method === 'cash' || method === 'bank_transfer' ? method : 'upi';
      const payload = {
        expectedRevision: selectedRecord.revision,
        reference: cleanRef,
        method: connectedMethod,
        amountPaise,
        installmentId: installmentId || '',
      };
      const serialized = JSON.stringify([selectedRecord.projectId, payload]);
      if (idempotencyRef.current?.payload !== serialized) {
        idempotencyRef.current = { payload: serialized, key: crypto.randomUUID() };
      }

      submittingLockRef.current = true;
      setSubmitting(true);
      try {
        const updatedPlan = await commercialApi.change<CommercialPlan>(
          selectedRecord.projectId,
          'payments/offline',
          'POST',
          payload,
          idempotencyRef.current.key,
        );
        idempotencyRef.current = null;
        onConnectedSuccess?.(updatedPlan);
        onOpenChange(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to record offline payment.');
      } finally {
        submittingLockRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (!previewMode) {
      setError('Recording offline payments requires an authorized session.');
      return;
    }

    submittingLockRef.current = true;
    setSubmitting(true);
    try {
      const recordedAt = /^\d{4}-\d{2}-\d{2}$/.test(paymentDate)
        ? `${paymentDate}T10:00:00Z`
        : new Date().toISOString();
      const result = recordFlexiblePayment(
        commercial,
        {
          planId: selectedRecord.planId,
          installmentId: installmentId || null,
          orderKind: 'publishing_package',
          amountInr: paiseToInr(amountPaise),
          method,
          status: 'recorded',
          referenceNumber: cleanRef,
          zohoInvoiceRef: invoiceRef.trim(),
          recordedBy: defaultActor,
          notes: notes.trim(),
        },
        recordedAt,
        todayIso,
        { mode: 'preview' },
      );
      onCommercialChange(result.state);
      onPreviewSuccess?.(selectedRecord.projectId, result.payment.receiptNumber);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      submittingLockRef.current = false;
      setSubmitting(false);
    }
  }

  const methods = isConnectedAdmin ? CONNECTED_METHODS : PREVIEW_METHODS;
  const maxRemainingPaise = installmentId
    ? (selectedRecord?.installments.find((i) => i.id === installmentId)?.outstandingPaise ??
      selectedRecord?.outstandingPaise ??
      0)
    : (selectedRecord?.outstandingPaise ?? 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
      title="Record payment"
      maxWidth="md"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {selectableRecords.length === 0 ? (
          <InlineFeedback
            tone="info"
            message="No outstanding balances available for payment recording."
          />
        ) : (
          <>
            {!defaultProjectId && (
              <Select
                label="Author & book"
                value={selectedRecord?.projectId ?? ''}
                onValueChange={(nextVal) => handleRecordChange(nextVal)}
                options={selectableRecords.map((rec) => ({
                  value: rec.projectId,
                  label: `${rec.authorName} · ${rec.bookTitle} (${formatInrPaise(rec.outstandingPaise)} due)`,
                }))}
              />
            )}

            {selectedRecord && defaultProjectId && (
              <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-3.5 py-2.5 text-[13px]">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[var(--ds-text)]">
                    {selectedRecord.authorName}
                  </div>
                  <div className="truncate text-[12px] text-[var(--ds-text-muted)]">
                    {selectedRecord.bookTitle} · {selectedRecord.agreementRef}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="text-[11px] text-[var(--ds-text-muted)]">Outstanding</div>
                  <div className="font-semibold text-[var(--ds-text)]">
                    {formatInrPaise(selectedRecord.outstandingPaise)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Amount (₹)"
                type="number"
                min="0.01"
                step="0.01"
                max={paiseToInr(maxRemainingPaise)}
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                hint={`Remaining: ${formatInrPaise(maxRemainingPaise)}`}
                required
              />
              <Input
                label="Payment date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Method"
                value={method}
                onValueChange={(nextVal) => setMethod(nextVal as PaymentMethod)}
                options={methods.map((m) => ({ value: m.value, label: m.label }))}
              />
              <Input
                label="Transaction / UTR reference"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. UTR-4120987654"
                maxLength={120}
                required
              />
            </div>

            {unpaidInstallments.length > 0 && (
              <Select
                label="Apply to instalment"
                value={installmentId}
                onValueChange={(nextVal) => handleInstallmentChange(nextVal)}
                options={[
                  { value: '', label: 'Earliest outstanding instalment' },
                  ...unpaidInstallments.map((inst) => ({
                    value: inst.id,
                    label: `${inst.label} (${formatInrPaise(inst.outstandingPaise)} remaining)`,
                  })),
                ]}
              />
            )}

            {!isConnectedAdmin && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Invoice reference (optional)"
                  value={invoiceRef}
                  onChange={(e) => setInvoiceRef(e.target.value)}
                  placeholder="Optional reference"
                  maxLength={80}
                />
                <div className="sm:col-span-2">
                  <Textarea
                    label="Note (optional)"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Bank proof or receipt note"
                    maxLength={300}
                  />
                </div>
              </div>
            )}

            <p className="text-[12px] text-[var(--ds-text-muted)]">
              Offline entries are stored as recorded (unverified) until gateway or bank reconciliation.
            </p>

            {error && <InlineFeedback tone="danger" message={error} />}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--ds-border-subtle)]">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                Record payment
              </Button>
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}
