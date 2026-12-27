import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Dialog, Input, Select } from '../../../design-system';
import type { CrmState } from '../../authors/crmModel';
import { prepareAtomicPreviewOfflineRegistration } from '../commercialStore';
import { REGISTRATION_SOURCE_LABELS } from '../types';
import type { CommercialState, RegistrationSource } from '../types';
import type {
  CreateOfflineAuthorRegistrationInputV1,
  OfflineAuthorRegistrationResultV1,
  OfflineRegistrationAgreementStatusV1,
  OfflineRegistrationModeV1,
  PaymentScheduleModeV1,
} from '../../../backend/contracts';

export interface OfflineAuthorRegistrationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  crmState: CrmState;
  commercial: CommercialState;
  previewMode?: boolean;
  backendConnected?: boolean;
  defaultCoordinator?: string;
  onSubmitConnectedRegistration?: (
    input: CreateOfflineAuthorRegistrationInputV1,
  ) => Promise<OfflineAuthorRegistrationResultV1>;
  onConnectedRegistrationSuccess?: (result: OfflineAuthorRegistrationResultV1) => void;
  onCommitAtomicRegistration: (committed: {
    nextCrm: CrmState;
    nextCommercial: CommercialState;
    authorId: string;
  }) => void;
}

function buildInstallmentsPaise(
  mode: PaymentScheduleModeV1,
  negotiatedPaise: number,
  advancePaise: number,
) {
  if (mode === 'full' || advancePaise === 0 || advancePaise === negotiatedPaise) {
    return [
      {
        label: 'Full publishing fee',
        amountPaise: negotiatedPaise,
        trigger: 'Agreement execution',
      },
    ];
  }
  const balancePaise = negotiatedPaise - advancePaise;
  if (mode === 'installments' && balancePaise >= 2) {
    const first = Math.floor(balancePaise / 2);
    const second = balancePaise - first;
    return [
      { label: 'Advance', amountPaise: advancePaise, trigger: 'Onboarding' },
      { label: 'Second installment', amountPaise: first, trigger: 'Editorial approval' },
      { label: 'Final installment', amountPaise: second, trigger: 'Pre-print sign-off' },
    ];
  }
  return [
    { label: 'Advance', amountPaise: advancePaise, trigger: 'Onboarding' },
    {
      label: mode === 'milestone' ? 'Milestone balance' : 'Balance',
      amountPaise: balancePaise,
      trigger: mode === 'milestone' ? 'Final proof approval' : 'Before distribution',
    },
  ];
}

export default function OfflineAuthorRegistrationDialog({
  open,
  onOpenChange,
  crmState,
  commercial,
  previewMode = false,
  backendConnected = false,
  defaultCoordinator = 'Meera Nair',
  onSubmitConnectedRegistration,
  onConnectedRegistrationSuccess,
  onCommitAtomicRegistration,
}: OfflineAuthorRegistrationDialogProps) {
  const [registrationMode, setRegistrationMode] =
    useState<OfflineRegistrationModeV1>('new_author');
  const [existingAuthorId, setExistingAuthorId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState<RegistrationSource>('offline');
  const [packageName, setPackageName] = useState<'Infinity' | 'Elite'>('Infinity');
  const [agreementRef, setAgreementRef] = useState('AGR-OFFLINE-01');
  const [agreementStatus, setAgreementStatus] =
    useState<OfflineRegistrationAgreementStatusV1>('draft');
  const [paymentMode, setPaymentMode] = useState<PaymentScheduleModeV1>('advance');
  const [dealAmount, setDealAmount] = useState('18500');
  const [advanceReceived, setAdvanceReceived] = useState('0');
  const [existingUid, setExistingUid] = useState('');
  const [existingMedusaId, setExistingMedusaId] = useState('');
  const [coordinator, setCoordinator] = useState(defaultCoordinator);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const runtimeMode = previewMode ? 'preview' : 'connected';
  const canSubmit = previewMode || (backendConnected && Boolean(onSubmitConnectedRegistration));

  const authorOptions = useMemo(
    () =>
      crmState.authors.map((a) => ({
        value: a.id,
        label: `${a.name} · ${a.id}`,
      })),
    [crmState.authors],
  );

  function resetForm() {
    setRegistrationMode('new_author');
    setExistingAuthorId('');
    setName('');
    setEmail('');
    setPhone('');
    setTitle('');
    setExistingUid('');
    setExistingMedusaId('');
    setError('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!previewMode) {
      if (!backendConnected || !onSubmitConnectedRegistration) {
        setError('Registration is unavailable. Please try again later.');
        return;
      }
      if (!name.trim() || !email.trim()) {
        setError('Name and email are required.');
        return;
      }
      if (registrationMode === 'existing_author' && !existingAuthorId) {
        setError('Select an existing author profile.');
        return;
      }
      if (registrationMode === 'existing_customer' && !existingMedusaId.trim()) {
        setError('Customer account ID is required for existing bookstore customers.');
        return;
      }

      const negotiatedPaise = Math.round(Number(dealAmount) * 100);
      const advancePaise = Math.round(Number(advanceReceived || '0') * 100);
      if (!Number.isSafeInteger(negotiatedPaise) || negotiatedPaise <= 0) {
        setError('Agreed amount must be greater than zero.');
        return;
      }
      if (!Number.isSafeInteger(advancePaise) || advancePaise < 0 || advancePaise > negotiatedPaise) {
        setError('Advance amount must be between 0 and the agreed amount.');
        return;
      }

      const installments = buildInstallmentsPaise(paymentMode, negotiatedPaise, advancePaise);
      const planId = packageName === 'Elite' ? 'elite_v1' : 'infinity_v1';
      const normalizedSource =
        source === 'online_request' ? 'offline' : source;

      setSubmitting(true);
      try {
        const result = await onSubmitConnectedRegistration({
          registrationMode,
          source: normalizedSource,
          existingAuthorId: registrationMode === 'existing_author' ? existingAuthorId : null,
          customerAccountId: existingMedusaId.trim() || null,
          firebaseUid: existingUid.trim() || null,
          authorName: name.trim(),
          authorEmail: email.trim(),
          authorPhone: phone.trim(),
          bookTitle: title.trim() || 'Untitled manuscript',
          planId,
          negotiatedAmountPaise: negotiatedPaise,
          advanceAmountPaise: advancePaise,
          agreementRef: agreementRef.trim() || 'AGR-OFFLINE-01',
          agreementStatus,
          flexiblePaymentSchedule: {
            mode: paymentMode,
            summary: `${paymentMode} · ${installments.length} installment(s)`,
            installments,
          },
          coordinatorName: coordinator.trim() || defaultCoordinator,
        });
        onConnectedRegistrationSuccess?.(result);
        onOpenChange(false);
        resetForm();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to register author.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!name.trim() || !email.trim()) {
      setError('Name and email are required.');
      return;
    }

    try {
      const { nextCrm, nextCommercial, author } = prepareAtomicPreviewOfflineRegistration(
        crmState,
        commercial,
        {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          title: title.trim() || 'Untitled manuscript',
          registrationSource: source,
          existingFirebaseUid: existingUid.trim() || null,
          existingMedusaCustomerId: existingMedusaId.trim() || null,
          isExistingBookstoreCustomer:
            registrationMode === 'existing_customer' ||
            source === 'existing_member' ||
            Boolean(existingMedusaId.trim()),
          packageName,
          agreementStatus,
          dealAmountInr: Number(dealAmount),
          advanceReceivedInr: Number(advanceReceived),
          coordinator,
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );

      onCommitAtomicRegistration({
        nextCrm,
        nextCommercial,
        authorId: author.id,
      });

      onOpenChange(false);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register author.');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Register author" maxWidth="md">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {!previewMode && !backendConnected && (
          <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
            Registration is unavailable. Contact the administrator.
          </p>
        )}
        {error && (
          <p role="alert" className="text-[13px] font-medium text-[var(--ds-danger-text)]">
            {error}
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Registration type"
            value={registrationMode}
            onValueChange={(v) => {
              const mode = v as OfflineRegistrationModeV1;
              setRegistrationMode(mode);
              if (mode === 'existing_customer') setSource('existing_member');
            }}
            options={[
              { value: 'new_author', label: 'New offline author' },
              { value: 'existing_author', label: 'Existing author profile' },
              { value: 'existing_customer', label: 'Existing bookstore customer' },
            ]}
          />
          <Select
            label="Source"
            value={source}
            onValueChange={(v) => setSource(v as RegistrationSource)}
            options={(Object.keys(REGISTRATION_SOURCE_LABELS) as RegistrationSource[])
              .filter((k) => previewMode || k !== 'online_request')
              .map((k) => ({
                value: k,
                label: REGISTRATION_SOURCE_LABELS[k],
              }))}
          />
          {registrationMode === 'existing_author' && (
            <Select
              label="Existing author"
              value={existingAuthorId || '__select__'}
              onValueChange={(v) => {
                const nextId = v === '__select__' ? '' : v;
                setExistingAuthorId(nextId);
                const found = crmState.authors.find((a) => a.id === nextId);
                if (found) {
                  setName(found.name);
                  if (found.portalEmail) setEmail(found.portalEmail);
                  if (found.mobileNumber) setPhone(found.mobileNumber);
                }
              }}
              options={[
                { value: '__select__', label: 'Select author' },
                ...authorOptions,
              ]}
              wrapperClassName="sm:col-span-2"
            />
          )}
          <Select
            label="Package"
            value={packageName}
            onValueChange={(v) => {
              const nextPkg = v as 'Infinity' | 'Elite';
              setPackageName(nextPkg);
              setDealAmount(nextPkg === 'Elite' ? '34500' : '18500');
            }}
            options={[
              { value: 'Infinity', label: 'Infinity · ₹18,500' },
              { value: 'Elite', label: 'Elite · ₹34,500' },
            ]}
          />
          <Select
            label="Payment arrangement"
            value={paymentMode}
            onValueChange={(v) => setPaymentMode(v as PaymentScheduleModeV1)}
            options={[
              { value: 'full', label: 'Full payment' },
              { value: 'advance', label: 'Advance + balance' },
              { value: 'installments', label: 'Installments' },
              { value: 'milestone', label: 'Milestone based' },
            ]}
          />
          <Input label="Author name" required value={name} onChange={(e) => setName(e.target.value)} />
          <Input
            label="Email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input label="Book title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input
            label="Negotiated amount (INR)"
            type="number"
            min={0}
            value={dealAmount}
            onChange={(e) => setDealAmount(e.target.value)}
          />
          <Input
            label="Advance arrangement (INR)"
            type="number"
            min={0}
            value={advanceReceived}
            onChange={(e) => setAdvanceReceived(e.target.value)}
          />
          <Input
            label="Agreement reference"
            value={agreementRef}
            onChange={(e) => setAgreementRef(e.target.value)}
          />
          <Select
            label="Agreement status"
            value={agreementStatus}
            onValueChange={(v) => setAgreementStatus(v as OfflineRegistrationAgreementStatusV1)}
            options={[
              { value: 'draft', label: 'Draft' },
              { value: 'sent_for_signature', label: 'Sent for signature' },
              { value: 'pending_canonical_verification', label: 'Pending verification' },
            ]}
          />
          <Input
            label="Coordinator"
            value={coordinator}
            onChange={(e) => setCoordinator(e.target.value)}
          />
          <Input
            label="Customer account ID"
            placeholder={registrationMode === 'existing_customer' ? 'Required for existing customer' : 'Optional'}
            value={existingMedusaId}
            onChange={(e) => setExistingMedusaId(e.target.value)}
          />
          <Input
            label="Verified sign-in account ID"
            placeholder="Optional · verified server-side"
            value={existingUid}
            onChange={(e) => setExistingUid(e.target.value)}
            wrapperClassName="sm:col-span-2"
          />
        </div>
        <p className="text-[12px] text-[var(--ds-text-muted)]">
          Registration prepares the author profile and publishing request. Author access, payment confirmation, and project creation stay inactive until authorized.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit || submitting}>
            {submitting ? 'Registering…' : 'Register author'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
