import { useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, RotateCcw, Save } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button, Dialog, Input, Select, Status } from '@/design-system';
import { cn } from '@/lib/utils';
import {
  AUTHORITATIVE_PUBLISHING_PLANS,
  DEFAULT_AGREEMENT_CLAUSES,
  clausesToAnnexureBText,
  createDefaultAdminSignatureSvg,
  getAuthoritativePlan,
  parseAnnexureBTextToClauses,
  resolveAgreementClauses,
  resolveTerms,
  updateDefaultPublishingTerms,
} from './agreementModel';
import type {
  AgreementClauseSection,
  DemoAgreement,
  PublisherAgreementSettings,
} from './agreementModel';
import SignaturePadCanvas from './SignaturePadCanvas';

export type AgreementSettingsTab = 'plan' | 'terms' | 'defaults' | 'signature';

export interface AgreementSettingsPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: AgreementSettingsTab;
  agreement: DemoAgreement;
  settings: PublisherAgreementSettings;
  onApplyAgreementUpdate: (input: {
    planName?: 'Infinity' | 'Elite';
    agreedTotalInr?: number;
    includedServices?: string[];
    deliverables?: string[];
    royaltyPrintPct?: number;
    royaltyEbookPct?: number;
    authorCopiesIncluded?: number;
    publishingTimeline?: string;
    packageConditions?: string;
    paymentScheduleNote?: string;
    specialClauses?: string;
    approvedAddendumPoints?: string;
    termsSections?: AgreementClauseSection[];
    revisionReason?: string;
  }) => void;
  preview?: boolean;
  onSaveSettings: (next: PublisherAgreementSettings) => void | Promise<void>;
}

const textareaClass =
  'w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)] focus-visible:shadow-[var(--focus-ring)]';

export default function AgreementSettingsPanel({
  open,
  onOpenChange,
  initialTab = 'plan',
  agreement,
  settings,
  onApplyAgreementUpdate,
  preview,
  onSaveSettings,
}: AgreementSettingsPanelProps) {
  const [tab, setTab] = useState<AgreementSettingsTab>(initialTab);
  const locked = agreement.status === 'signed_and_executed' || agreement.status === 'cancelled';

  const currentTerms = resolveTerms(agreement);
  const currentPlan = getAuthoritativePlan(agreement.snapshot.plan);

  // Tab 1: Publishing Plan (current agreement only)
  const [selectedPlan, setSelectedPlan] = useState<'Infinity' | 'Elite'>(currentPlan.id);
  const [agreedTotalInr, setAgreedTotalInr] = useState(
    String(agreement.agreedTotalInr ?? currentPlan.basePriceInr),
  );
  const [servicesText, setServicesText] = useState(
    (agreement.includedServices?.length ? agreement.includedServices : [...currentPlan.includedServices]).join('\n'),
  );
  const [deliverablesText, setDeliverablesText] = useState(
    (currentTerms.deliverables.length ? currentTerms.deliverables : [...currentPlan.deliverables]).join('\n'),
  );
  const [authorCopies, setAuthorCopies] = useState(String(currentTerms.authorCopiesIncluded));
  const [royaltyPrint, setRoyaltyPrint] = useState(String(currentTerms.royaltyPrintPct));
  const [royaltyEbook, setRoyaltyEbook] = useState(String(currentTerms.royaltyEbookPct));
  const [timeline, setTimeline] = useState(agreement.publishingTimeline ?? currentPlan.publishingTimeline);
  const [paymentSchedule, setPaymentSchedule] = useState(
    agreement.paymentScheduleNote ?? '50% on agreement execution · 50% prior to final print release',
  );
  const [planRevisionNote, setPlanRevisionNote] = useState('');

  // Tab 2: Annexure B Publishing Terms (current agreement only — single clean box)
  const [agreementTermsText, setAgreementTermsText] = useState(() =>
    clausesToAnnexureBText(resolveAgreementClauses(agreement, settings)),
  );
  const [specialClauses, setSpecialClauses] = useState(currentTerms.specialClauses);
  const [approvedAddendum, setApprovedAddendum] = useState(agreement.approvedAddendumPoints ?? '');
  const [termsRevisionNote, setTermsRevisionNote] = useState('');

  // Tab 3: Master Annexure B Default Terms (future agreements only — single clean box)
  const [defaultTermsText, setDefaultTermsText] = useState(() =>
    clausesToAnnexureBText(settings.defaultTermsSections),
  );
  const [confirmDefaultSaveOpen, setConfirmDefaultSaveOpen] = useState(false);

  // Tab 4: Publisher Profile & Signature Settings
  const [publisherName, setPublisherName] = useState(settings.publisherName);
  const [registeredAddress, setRegisteredAddress] = useState(settings.registeredAddress ?? '');
  const [gstin, setGstin] = useState(settings.gstin ?? '');
  const [publisherEmail, setPublisherEmail] = useState(settings.publisherEmail ?? '');
  const [publisherPhone, setPublisherPhone] = useState(settings.publisherPhone ?? '');
  const [publisherWebsite, setPublisherWebsite] = useState(settings.publisherWebsite ?? '');
  const [jurisdiction, setJurisdiction] = useState(settings.jurisdiction ?? '');
  const [signatoryName, setSignatoryName] = useState(settings.signatoryName);
  const [signatoryDesignation, setSignatoryDesignation] = useState(settings.signatoryDesignation);
  const [signatureDataUrl, setSignatureDataUrl] = useState(settings.adminSignatureDataUrl);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  function handlePlanSwitch(nextPlanId: string) {
    const spec = getAuthoritativePlan(nextPlanId);
    setSelectedPlan(spec.id);
    setAgreedTotalInr(String(spec.basePriceInr));
    setServicesText(spec.includedServices.join('\n'));
    setDeliverablesText(spec.deliverables.join('\n'));
    setAuthorCopies(String(spec.includedAuthorCopies));
    setRoyaltyPrint(String(spec.royaltyPrintPct));
    setRoyaltyEbook(String(spec.royaltyEbookPct));
    setTimeline(spec.publishingTimeline);
    setNotice(`Loaded authoritative ${spec.planName} plan details (${spec.priceLabel}). Save to apply.`);
    setError('');
  }

  function submitPlanUpdate(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const parsedTotal = Number(agreedTotalInr);
      if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
        throw Error('Enter a valid INR fee amount.');
      }
      const services = servicesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const deliverables = deliverablesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      onApplyAgreementUpdate({
        planName: selectedPlan,
        agreedTotalInr: parsedTotal,
        includedServices: services,
        deliverables,
        authorCopiesIncluded: Number(authorCopies),
        royaltyPrintPct: Number(royaltyPrint),
        royaltyEbookPct: Number(royaltyEbook),
        publishingTimeline: timeline,
        paymentScheduleNote: paymentSchedule,
        revisionReason: planRevisionNote.trim() || `Updated publishing plan (${selectedPlan})`,
      });
      setPlanRevisionNote('');
      setNotice('Agreement plan updated for this agreement.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update publishing plan.');
    }
  }

  function submitTermsUpdate(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const cleaned = parseAnnexureBTextToClauses(agreementTermsText);
      onApplyAgreementUpdate({
        termsSections: cleaned,
        specialClauses,
        approvedAddendumPoints: approvedAddendum,
        revisionReason: termsRevisionNote.trim() || 'Updated Annexure B publishing terms for this agreement',
      });
      setTermsRevisionNote('');
      setNotice('Publishing terms updated for this agreement only.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update publishing terms.');
    }
  }

  const [saving, setSaving] = useState(false);
  async function confirmSaveMasterDefaults() {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const parsed = parseAnnexureBTextToClauses(defaultTermsText);
      const updated = updateDefaultPublishingTerms(
        settings,
        parsed,
        true,
        new Date().toISOString(),
      );
      await onSaveSettings(updated);
      setConfirmDefaultSaveOpen(false);
      setNotice(
        preview ? 'Demo terms updated for this session only.' : 'Default Annexure B terms saved for future agreements.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save default publishing terms.');
      setConfirmDefaultSaveOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function submitSignatureSettings(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const cleanPubName = publisherName.trim().slice(0, 120) || 'Astralink Publishing';
      const cleanName = signatoryName.trim().slice(0, 120) || 'Astralink Publishing Desk';
      const cleanDesig =
        signatoryDesignation.trim().slice(0, 140) || 'Authorized Signatory · Astralink Publishing';
      const cleanEmail = publisherEmail.trim().slice(0, 120);
      const cleanPhone = publisherPhone.trim().slice(0, 40);
      const combinedContact =
        [cleanEmail, cleanPhone].filter(Boolean).join(' · ') || settings.publisherContact || '';
      const next: PublisherAgreementSettings = {
        ...settings,
        publisherName: cleanPubName,
        registeredAddress: registeredAddress.trim().slice(0, 300),
        gstin: gstin.trim().slice(0, 20),
        publisherEmail: cleanEmail,
        publisherPhone: cleanPhone,
        publisherWebsite: publisherWebsite.trim().slice(0, 120),
        jurisdiction: jurisdiction.trim().slice(0, 120),
        publisherContact: combinedContact.slice(0, 120),
        signatoryName: cleanName,
        signatoryDesignation: cleanDesig,
        adminSignatureDataUrl:
          signatureDataUrl.trim() || createDefaultAdminSignatureSvg(cleanName, cleanDesig),
        updatedAt: new Date().toISOString(),
      };
      await onSaveSettings(next);
      setNotice(preview ? 'Demo publisher settings updated for this session only.' : 'Publisher details and signature saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save publisher settings.');
    } finally {
      setSaving(false);
    }
  }

  const tabs: { id: AgreementSettingsTab; label: string }[] = [
    { id: 'plan', label: 'Publishing Plan' },
    { id: 'terms', label: 'Annexure B' },
    { id: 'defaults', label: 'Default Terms' },
    { id: 'signature', label: 'Publisher & Sign' },
  ];

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex w-full max-w-[540px] flex-col border-l border-[var(--ds-border)] bg-[var(--ds-surface)] p-0 sm:max-w-[540px]"
        >
          <SheetHeader className="border-b border-[var(--ds-border-subtle)] px-5 py-4">
            <SheetTitle className="text-[16px] font-semibold text-[var(--ds-text)]">
              Agreement Settings
            </SheetTitle>
            <SheetDescription className="text-[12px] text-[var(--ds-text-muted)]">
              {agreement.snapshot.title} · Revision {agreement.snapshot.revision}
            </SheetDescription>
          </SheetHeader>

          <div
            role="tablist"
            aria-label="Agreement settings sections"
            className="flex gap-1 overflow-x-auto border-b border-[var(--ds-border-subtle)] px-4 py-2"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => {
                  setTab(item.id);
                  setError('');
                  setNotice('');
                }}
                className={cn(
                  'whitespace-nowrap rounded-[var(--radius-control)] px-3 py-1.5 text-[12px] font-medium transition-colors',
                  tab === item.id
                    ? 'bg-[var(--ds-navy)] text-white'
                    : 'text-[var(--ds-slate)] hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-text)]',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] text-[var(--ds-danger-text)]"
              >
                {error}
              </div>
            )}
            {notice && (
              <div role="status">
                <Status tone="success" label={notice} inline />
              </div>
            )}

            {/* 1. PUBLISHING PLAN */}
            {tab === 'plan' && (
              <form onSubmit={submitPlanUpdate} className="space-y-4">
                {locked && (
                  <p className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3 text-[12px] text-[var(--ds-text-muted)]">
                    This agreement is locked. Executed and archived agreements cannot be modified.
                  </p>
                )}

                <Select
                  label="Publishing plan (authoritative catalogue)"
                  value={selectedPlan}
                  disabled={locked}
                  onValueChange={handlePlanSwitch}
                  options={AUTHORITATIVE_PUBLISHING_PLANS.map((plan) => ({
                    value: plan.id,
                    label: `${plan.planName} · ${plan.priceLabel}`,
                  }))}
                />

                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Agreed total (INR)"
                    type="number"
                    min={0}
                    disabled={locked}
                    value={agreedTotalInr}
                    onChange={(e) => setAgreedTotalInr(e.target.value)}
                  />
                  <Input
                    label="Author copies"
                    type="number"
                    min={0}
                    max={500}
                    disabled={locked}
                    value={authorCopies}
                    onChange={(e) => setAuthorCopies(e.target.value)}
                  />
                  <Input
                    label="Print royalty (%)"
                    type="number"
                    min={0}
                    max={100}
                    disabled={locked}
                    value={royaltyPrint}
                    onChange={(e) => setRoyaltyPrint(e.target.value)}
                  />
                  <Input
                    label="eBook royalty (%)"
                    type="number"
                    min={0}
                    max={100}
                    disabled={locked}
                    value={royaltyEbook}
                    onChange={(e) => setRoyaltyEbook(e.target.value)}
                  />
                </div>

                <Input
                  label="Publishing timeline"
                  disabled={locked}
                  value={timeline}
                  onChange={(e) => setTimeline(e.target.value)}
                />
                <Input
                  label="Payment schedule"
                  disabled={locked}
                  value={paymentSchedule}
                  onChange={(e) => setPaymentSchedule(e.target.value)}
                />

                <label className="block space-y-1 text-[12px] font-medium text-[var(--ds-slate)]">
                  <span>Included services (one per line)</span>
                  <textarea
                    rows={4}
                    disabled={locked}
                    className={textareaClass}
                    value={servicesText}
                    onChange={(e) => setServicesText(e.target.value)}
                  />
                </label>

                <label className="block space-y-1 text-[12px] font-medium text-[var(--ds-slate)]">
                  <span>Deliverables (one per line)</span>
                  <textarea
                    rows={4}
                    disabled={locked}
                    className={textareaClass}
                    value={deliverablesText}
                    onChange={(e) => setDeliverablesText(e.target.value)}
                  />
                </label>

                <Input
                  label="Revision note (optional)"
                  disabled={locked}
                  placeholder="Reason for plan or pricing update"
                  value={planRevisionNote}
                  onChange={(e) => setPlanRevisionNote(e.target.value)}
                />

                {!locked && (
                  <Button type="submit" variant="primary" leadingIcon={<Save className="size-4" />}>
                    Save plan changes (new revision)
                  </Button>
                )}
              </form>
            )}

            {/* 2. PUBLISHING TERMS (THIS AGREEMENT ONLY) */}
            {tab === 'terms' && (
              <form onSubmit={submitTermsUpdate} className="space-y-4">
                <p className="text-[12px] text-[var(--ds-text-muted)]">
                  Changes here apply to <strong>this agreement only</strong> and create a new revision.
                  The master template remains untouched.
                </p>

                <label className="block space-y-1 text-[12px] font-medium text-[var(--ds-slate)]">
                  <span>Mutually agreed special conditions / addendum</span>
                  <textarea
                    rows={3}
                    disabled={locked}
                    className={textareaClass}
                    value={approvedAddendum}
                    onChange={(e) => setApprovedAddendum(e.target.value)}
                    placeholder="Document any mutually agreed changes from customization threads."
                  />
                </label>

                <label className="block space-y-1 text-[12px] font-medium text-[var(--ds-slate)]">
                  <span>Special clauses</span>
                  <textarea
                    rows={2}
                    disabled={locked}
                    className={textareaClass}
                    value={specialClauses}
                    onChange={(e) => setSpecialClauses(e.target.value)}
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="agreement-annexure-b-single"
                      className="text-[12px] font-semibold text-[var(--ds-text)]"
                    >
                      Annexure B · Publishing conditions
                    </label>
                    {!locked && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        leadingIcon={<RotateCcw className="size-3.5" />}
                        onClick={() =>
                          setAgreementTermsText(clausesToAnnexureBText(settings.defaultTermsSections))
                        }
                      >
                        Load master defaults
                      </Button>
                    )}
                  </div>
                  <textarea
                    id="agreement-annexure-b-single"
                    aria-label="Annexure B publishing conditions for this agreement"
                    rows={14}
                    disabled={locked}
                    maxLength={42000}
                    className={`${textareaClass} font-serif leading-relaxed`}
                    value={agreementTermsText}
                    onChange={(e) => setAgreementTermsText(e.target.value)}
                    placeholder={'1. Grant of Publishing Rights\nCondition details...\n\n2. Royalty & Payouts\nCondition details...'}
                  />
                  <p className="text-[11px] text-[var(--ds-text-muted)]">
                    Separate numbered conditions with a blank line. All text formats cleanly in the PDF.
                  </p>
                </div>

                <Input
                  label="Revision note (optional)"
                  disabled={locked}
                  placeholder="Summary of legal or clause changes"
                  value={termsRevisionNote}
                  onChange={(e) => setTermsRevisionNote(e.target.value)}
                />

                {!locked && (
                  <Button type="submit" variant="primary" leadingIcon={<Save className="size-4" />}>
                    Save terms for this agreement
                  </Button>
                )}
              </form>
            )}

            {/* 3. DEFAULT PUBLISHING TERMS (FUTURE AGREEMENTS ONLY) */}
            {tab === 'defaults' && (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] p-3 text-[12px] text-[var(--ds-warning-text)]">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <div>
                    <strong className="font-semibold">
                      Master Annexure B (v{settings.defaultTermsVersion ?? 1})
                    </strong>
                    <p className="mt-0.5">
                      Updates here apply to <strong>future agreements only</strong>. Existing drafts and
                      executed agreements stay unchanged.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="default-annexure-b-single"
                      className="text-[12px] font-semibold text-[var(--ds-text)]"
                    >
                      Master Annexure B conditions
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      leadingIcon={<RotateCcw className="size-3.5" />}
                      onClick={() =>
                        setDefaultTermsText(clausesToAnnexureBText(DEFAULT_AGREEMENT_CLAUSES))
                      }
                    >
                      Reset standard template
                    </Button>
                  </div>
                  <textarea
                    id="default-annexure-b-single"
                    aria-label="Master Annexure B default terms"
                    rows={16}
                    maxLength={42000}
                    className={`${textareaClass} font-serif leading-relaxed`}
                    value={defaultTermsText}
                    onChange={(e) => setDefaultTermsText(e.target.value)}
                    placeholder="Write or paste your standard Annexure B conditions here..."
                  />
                </div>

                <Button
                  type="button"
                  variant="primary"
                  leadingIcon={<Save className="size-4" />}
                  onClick={() => setConfirmDefaultSaveOpen(true)}
                >
                  Publish Annexure B for future agreements
                </Button>
              </div>
            )}

            {/* 4. PUBLISHER PROFILE & SIGNATURE SETTINGS */}
            {tab === 'signature' && (
              <form onSubmit={submitSignatureSettings} className="space-y-3.5">
                <Input
                  label="Publisher legal name"
                  required
                  maxLength={120}
                  value={publisherName}
                  onChange={(e) => setPublisherName(e.target.value)}
                />
                <label className="block space-y-1 text-[12px] font-medium text-[var(--ds-slate)]">
                  <span>Registered address</span>
                  <textarea
                    rows={2}
                    maxLength={300}
                    className={textareaClass}
                    value={registeredAddress}
                    onChange={(e) => setRegisteredAddress(e.target.value)}
                    placeholder="Office address, City, State, PIN"
                  />
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="GSTIN (optional)"
                    maxLength={20}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    placeholder="08XXXXX0000X1Z5"
                  />
                  <Input
                    label="Governing jurisdiction"
                    maxLength={120}
                    value={jurisdiction}
                    onChange={(e) => setJurisdiction(e.target.value)}
                    placeholder="Jaipur, Rajasthan"
                  />
                  <Input
                    label="Official email"
                    maxLength={120}
                    value={publisherEmail}
                    onChange={(e) => setPublisherEmail(e.target.value)}
                    placeholder="publishing@astralink.in"
                  />
                  <Input
                    label="Official phone"
                    maxLength={40}
                    value={publisherPhone}
                    onChange={(e) => setPublisherPhone(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                  />
                </div>
                <Input
                  label="Website"
                  maxLength={120}
                  value={publisherWebsite}
                  onChange={(e) => setPublisherWebsite(e.target.value)}
                  placeholder="astralink.in"
                />
                <div className="border-t border-[var(--ds-border-subtle)] pt-3 space-y-3">
                  <Input
                    label="Authorized signatory name"
                    required
                    maxLength={120}
                    value={signatoryName}
                    onChange={(e) => setSignatoryName(e.target.value)}
                  />
                  <Input
                    label="Signatory designation"
                    maxLength={140}
                    value={signatoryDesignation}
                    onChange={(e) => setSignatoryDesignation(e.target.value)}
                  />
                </div>
                <div className="space-y-2.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--ds-text)]">
                      Configured publisher signature appearance
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      leadingIcon={<RotateCcw className="size-3.5" />}
                      onClick={() =>
                        setSignatureDataUrl(
                          createDefaultAdminSignatureSvg(signatoryName, signatoryDesignation),
                        )
                      }
                    >
                      Generate seal
                    </Button>
                  </div>
                  <SignaturePadCanvas
                    label="Draw or upload publisher signature (≤ 50 KB)"
                    value={signatureDataUrl}
                    onChange={setSignatureDataUrl}
                  />
                  {signatureDataUrl && (
                    <img
                      src={signatureDataUrl}
                      alt="Configured publisher signature"
                      className="h-12 max-w-[220px] rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-white p-1.5 object-contain"
                    />
                  )}
                </div>
                <p className="text-[11px] text-[var(--ds-text-muted)]">
                  Explicit publisher authorization is still required on every Sign &amp; Share action.
                </p>
                <Button disabled={saving} type="submit" variant="primary" leadingIcon={<Save className="size-4" />}>
                  Save publisher &amp; signature settings
                </Button>
              </form>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog
        open={confirmDefaultSaveOpen}
        onOpenChange={setConfirmDefaultSaveOpen}
        title="Update master Default Publishing Terms?"
        description={`This publishes v${(settings.defaultTermsVersion ?? 1) + 1} for future agreements only.`}
        maxWidth="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDefaultSaveOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} variant="primary" onClick={confirmSaveMasterDefaults}>
              Confirm future-only update
            </Button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[var(--ds-slate)]">
          Existing drafts and executed agreements keep their captured legal terms unchanged. Only
          newly created agreements will use this updated master clause set.
        </p>
      </Dialog>
    </>
  );
}
