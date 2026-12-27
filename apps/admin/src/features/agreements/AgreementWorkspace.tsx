import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Lock,
  MessageCircle,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import {
  AUTHORITATIVE_PUBLISHING_PLANS,
  DEFAULT_AGREEMENT_SETTINGS,
  addAgreement,
  addAgreementComment,
  agreementStates,
  applyAgreementSettingsUpdate,
  buildAgreementWhatsappHref,
  currentAgreement,
  getAuthoritativePlan,
  invitationActive,
  invitationDaysRemaining,
  issueDemoInvitation,
  publisherSignAndShare,
  resolveTerms,
  transitionAgreement,
} from './agreementModel';
import type {
  AgreementCommentEntry,
  AgreementCommentThreadKey,
  AgreementState,
  DemoAgreement,
  PublisherAgreementSettings,
} from './agreementModel';
import FourSectionAgreement from './FourSectionAgreement';
import AgreementSettingsPanel from './AgreementSettingsPanel';
import type { AgreementSettingsTab } from './AgreementSettingsPanel';
import type { Project } from '../projects/projectModel';
import { Button, Dialog, Input, Section, Select, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

type Props = {
  project: Project;
  agreement?: DemoAgreement;
  authorName?: string;
  authorEmail?: string;
  authorPhone?: string;
  agreementSettings?: PublisherAgreementSettings;
  onSaveAgreementSettings?: (next: PublisherAgreementSettings) => void | Promise<void>;
  state: AgreementState;
  onChange: (s: AgreementState) => void;
  onBack?: () => void;
  previewMode?: boolean;
};

const now = () => new Date().toISOString();

function statusToneFor(status?: DemoAgreement['status']): StatusTone {
  if (status === 'signed_and_executed') return 'success';
  if (status === 'approved_by_admin') return 'info';
  if (status === 'submitted_by_author') return 'warning';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

function statusLabelFor(a?: DemoAgreement): string {
  if (!a) return 'Not started';
  if (a.status === 'signed_and_executed') return 'Executed';
  if (a.status === 'approved_by_admin') return 'Publisher signed · Awaiting author';
  if (a.status === 'submitted_by_author') return 'Review requested';
  if (a.status === 'cancelled') return 'Archived';
  return agreementStates[a.status];
}

export default function AgreementWorkspace({
  project: p,
  agreement: explicitAgreement,
  authorName,
  authorEmail,
  authorPhone,
  agreementSettings = DEFAULT_AGREEMENT_SETTINGS,
  onSaveAgreementSettings,
  previewMode,
  state,
  onChange,
  onBack,
}: Props) {
  const a = explicitAgreement ?? currentAgreement(state, p.id);
  const atNow = now();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<AgreementSettingsTab>('plan');
  const [signModalOpen, setSignModalOpen] = useState(false);
  const [signatoryName, setSignatoryName] = useState(agreementSettings.signatoryName);
  const [signatoryDesignation, setSignatoryDesignation] = useState(
    agreementSettings.signatoryDesignation,
  );
  const [publisherConsent, setPublisherConsent] = useState(false);
  const [signingWindowDays, setSigningWindowDays] = useState('14');
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [createPlanId, setCreatePlanId] = useState<'Infinity' | 'Elite'>(
    getAuthoritativePlan(p.plan.name).id,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copiedPortal, setCopiedPortal] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const portalUrl = `${window.location.origin}${window.location.pathname}#/portal/${encodeURIComponent(p.authorId)}/agreements`;
  const invited = a ? invitationActive(a, atNow) : false;
  const daysLeft = a ? invitationDaysRemaining(a, atNow) : 0;
  const isExecuted = a?.status === 'signed_and_executed';
  const isArchived = a?.status === 'cancelled';

  function apply(fn: () => AgreementState, successText: string) {
    setError('');
    setNotice('');
    try {
      onChange(fn());
      setNotice(successText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update agreement.');
    }
  }

  function openSettings(tab: AgreementSettingsTab = 'plan') {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }

  function handleStartAgreementForProject() {
    const plan = getAuthoritativePlan(createPlanId);
    apply(
      () => {
        const created = addAgreement(state, { ...p, plan: { ...p.plan, name: plan.planName } }, plan.packageConditions, now(), {
          terms: {
            templateName: `${plan.planName} Publishing Agreement`,
            royaltyPrintPct: plan.royaltyPrintPct,
            royaltyEbookPct: plan.royaltyEbookPct,
            authorCopiesIncluded: plan.includedAuthorCopies,
            rightsType: 'non_exclusive',
            territory: 'Worldwide (Print & Digital)',
            termYears: 5,
            deliverables: [...plan.deliverables],
            specialClauses:
              'Author retains 100% copyright of the work. Royalty statements are published monthly based on net sales proceeds settled by distribution partners.',
          },
          authorEmail,
          termsSections: agreementSettings.defaultTermsSections.map((c) => ({ ...c })),
          planPrice: plan.priceLabel,
          royaltyRateLabel: `${plan.royaltyPrintPct}% Net Profit`,
          paymentScheduleNote: '50% on agreement execution · 50% prior to final print release',
        });
        const newest = created[created.length - 1];
        return created.map((item) =>
          item.id === newest.id
            ? {
                ...item,
                agreedTotalInr: plan.basePriceInr,
                includedServices: [...plan.includedServices],
                publishingTimeline: plan.publishingTimeline,
                packageConditions: plan.packageConditions,
                signatureOrder: 'publisher_first' as const,
                defaultTermsVersionApplied: agreementSettings.defaultTermsVersion ?? 1,
                planCustomizationThread: [],
                agreementCustomizationThread: [],
              }
            : item,
        );
      },
      `Prepared ${plan.planName} publishing agreement for ${p.title}.`,
    );
  }

  function handleAdminComment(
    thread: AgreementCommentThreadKey,
    input: {
      body: string;
      kind: AgreementCommentEntry['kind'];
      channel: AgreementCommentEntry['channel'];
    },
  ) {
    if (!a) return;
    apply(
      () =>
        addAgreementComment(
          state,
          a.id,
          thread,
          {
            authorRole: 'publisher',
            authorName: agreementSettings.signatoryName || 'Astralink Publishing',
            body: input.body,
            kind: input.kind,
            channel: input.channel,
          },
          now(),
        ),
      'Reply added to customization thread.',
    );
  }

  function handleSignAndShareConfirm() {
    if (!a) return;
    apply(
      () =>
        publisherSignAndShare(
          state,
          a.id,
          {
            publisherSignerName: signatoryName,
            publisherSignatoryDesignation: signatoryDesignation,
            publisherSignatureDataUrl: agreementSettings.adminSignatureDataUrl,
            consentConfirmed: publisherConsent,
            signingWindowDays: Number(signingWindowDays) || 14,
          },
          now(),
        ),
      `Publisher signed Revision ${a.snapshot.revision} and shared with ${authorName || 'the author'}.`,
    );
    setSignModalOpen(false);
    setPublisherConsent(false);
  }

  function handleCancelAgreement() {
    if (!a) return;
    apply(
      () => transitionAgreement(state, p, a.id, 'cancel', now(), { note: cancelReason }),
      'Agreement moved to archive.',
    );
    setCancelModalOpen(false);
    setCancelReason('');
  }

  async function handleDownloadPdf() {
    if (!a) return;
    setDownloading(true);
    setError('');
    try {
      const { downloadAgreementPdf } = await import('./agreementPdf');
      await downloadAgreementPdf(a, p, authorName ?? p.authorId, agreementSettings);
    } catch {
      setError('Unable to generate agreement PDF.');
    } finally {
      setDownloading(false);
    }
  }

  async function handleCopyPortalLink() {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopiedPortal(true);
      setTimeout(() => setCopiedPortal(false), 2000);
    } catch {
      setError('Unable to copy link in this browser.');
    }
  }

  if (!a) {
    const plan = getAuthoritativePlan(createPlanId);
    return (
      <div className="space-y-4">
        {onBack && (
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<ArrowLeft className="size-4" />}
            onClick={onBack}
          >
            Back to agreements
          </Button>
        )}
        <Section
          title={p.title}
          description={authorName ? `Author: ${authorName}` : undefined}
        >
          <div className="max-w-xl space-y-4">
            <Select
              label="Publishing plan"
              value={createPlanId}
              onValueChange={(v) => setCreatePlanId(v as 'Infinity' | 'Elite')}
              options={AUTHORITATIVE_PUBLISHING_PLANS.map((pl) => ({
                value: pl.id,
                label: `${pl.planName} · ${pl.priceLabel} (${pl.includedAuthorCopies} copies)`,
              }))}
            />
            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3.5 text-[13px] space-y-1">
              <div className="font-semibold text-[var(--ds-text)]">
                {plan.planName} · <span className="tabular-nums">{plan.priceLabel}</span>
              </div>
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                {plan.royaltyTerms} · {plan.publishingTimeline}
              </p>
            </div>
            <Button variant="primary" onClick={handleStartAgreementForProject}>
              Prepare Agreement
            </Button>
          </div>
        </Section>
      </div>
    );
  }

  const terms = resolveTerms(a);
  const planSpec = getAuthoritativePlan(a.snapshot.plan);
  const priceDisplay =
    a.planPrice ||
    (typeof a.agreedTotalInr === 'number'
      ? `₹${Math.round(a.agreedTotalInr).toLocaleString('en-IN')}`
      : planSpec.priceLabel);
  const whatsappHref = buildAgreementWhatsappHref(a, authorName ?? p.authorId, portalUrl, authorPhone);

  return (
    <div className="mx-auto max-w-[980px] space-y-5">
      {/* MINIMAL WORKSPACE HEADER */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--ds-border-subtle)] pb-4">
        <div className="min-w-0 space-y-1.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-text-muted)] transition-colors hover:text-[var(--ds-text)]"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to agreements
            </button>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ds-text)]">
              {a.snapshot.title}
            </h1>
            <Status tone={statusToneFor(a.status)} label={statusLabelFor(a)} />
          </div>
          <p className="text-[13px] text-[var(--ds-text-muted)] tabular-nums">
            {authorName || a.authorId} · {a.snapshot.plan} ({priceDisplay}) · Rev {a.snapshot.revision} · {a.id}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={downloading}
            leadingIcon={<Download className="size-3.5" />}
            onClick={() => void handleDownloadPdf()}
          >
            {isExecuted ? 'Executed PDF' : a.status === 'approved_by_admin' ? 'Signed PDF' : 'Draft PDF'}
          </Button>

          {/* SINGLE COMPACT AGREEMENT SETTINGS TOGGLE */}
          <Button
            size="sm"
            variant="secondary"
            aria-label="Agreement Settings"
            title="Agreement Settings"
            onClick={() => openSettings('plan')}
          >
            <SlidersHorizontal className="size-4" />
          </Button>

          {!isExecuted && !isArchived && (
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<Send className="size-3.5" />}
              onClick={() => {
                setSignatoryName(agreementSettings.signatoryName);
                setSignatoryDesignation(agreementSettings.signatoryDesignation);
                setPublisherConsent(false);
                setSignModalOpen(true);
              }}
            >
              Sign &amp; Share
            </Button>
          )}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] text-[var(--ds-danger-text)]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div role="status">
          <Status tone="success" label={notice} inline />
        </div>
      )}

      {/* CONTEXTUAL STATUS STRIP — PUBLISHER SIGNED / EXECUTED */}
      {a.status === 'approved_by_admin' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-4 py-3.5">
          <div className="space-y-0.5 text-[13px]">
            <div className="flex items-center gap-2 font-semibold text-[var(--ds-text)]">
              <ShieldCheck className="size-4 text-[var(--ds-navy)]" aria-hidden="true" />
              Signed by {a.execution?.publisherSignerName || agreementSettings.signatoryName} · Shared with author
            </div>
            <p className="text-[12px] text-[var(--ds-text-muted)]">
              {invited
                ? `Author signing window open (${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining). Editing plan or terms creates a new revision and requires re-signing.`
                : 'Author signing window expired. Renew the window to allow author acceptance.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!invited && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  apply(
                    () => issueDemoInvitation(state, p, a.id, now(), 14),
                    'Author signing window renewed for 14 days.',
                  )
                }
              >
                Renew 14d window
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Copy className="size-3.5" />}
              onClick={() => void handleCopyPortalLink()}
            >
              {copiedPortal ? 'Copied link' : 'Copy author link'}
            </Button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-medium text-[var(--ds-text)] transition-colors hover:bg-[var(--ds-surface-hover)]"
            >
              <MessageCircle className="size-3.5" aria-hidden="true" />
              WhatsApp
            </a>
          </div>
        </div>
      )}

      {isExecuted && a.execution && (
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)]/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FileCheck2 className="size-5 text-[var(--ds-success-text)]" aria-hidden="true" />
              <div>
                <h2 className="text-[15px] font-semibold text-[var(--ds-text)]">
                  Executed Agreement (Immutable Record)
                </h2>
                <p className="text-[12px] text-[var(--ds-text-muted)] font-mono">
                  Ref {a.execution.verificationCode}
                  {a.execution.certificateHash ? ` · ${a.execution.certificateHash}` : ''}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-text-muted)]">
              <Lock className="size-3.5" aria-hidden="true" /> Locked
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Publisher Signatory
              </div>
              {a.execution.publisherSignatureDataUrl && (
                <img
                  src={a.execution.publisherSignatureDataUrl}
                  alt="Publisher signature"
                  className="h-11 max-w-[180px] object-contain"
                />
              )}
              <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                {a.execution.publisherSignerName}
              </div>
              <div className="text-[11px] text-[var(--ds-text-muted)]">
                {a.execution.publisherSignatoryDesignation || 'Authorized Signatory'} ·{' '}
                {a.execution.publisherApprovedAt.slice(0, 10)}
              </div>
            </div>

            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Author Signatory
              </div>
              {a.execution.authorSignatureDataUrl && (
                <img
                  src={a.execution.authorSignatureDataUrl}
                  alt="Author signature"
                  className="h-11 max-w-[180px] object-contain"
                />
              )}
              <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                {a.execution.authorSignerName}
              </div>
              <div className="text-[11px] text-[var(--ds-text-muted)]">
                {a.execution.authorSignerEmail} · {a.execution.authorSignedAt.slice(0, 10)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-t border-[var(--ds-border-subtle)] pt-3 text-[12px] sm:grid-cols-3">
            <div className="flex items-center gap-1.5 text-[var(--ds-text)]">
              <CheckCircle2 className="size-3.5 text-[var(--ds-success-text)]" aria-hidden="true" />
              Author profile completion unlocked
            </div>
            <div className="flex items-center gap-1.5 text-[var(--ds-text)]">
              <CheckCircle2 className="size-3.5 text-[var(--ds-success-text)]" aria-hidden="true" />
              Project {p.id} linked to agreement
            </div>
            <div className="flex items-center gap-1.5 text-[var(--ds-text)]">
              <CheckCircle2 className="size-3.5 text-[var(--ds-success-text)]" aria-hidden="true" />
              Billing &amp; payment schedule ready
            </div>
          </div>
        </div>
      )}

      {/* SHARED FOUR-SECTION AGREEMENT WORKSPACE */}
      <FourSectionAgreement
        key={`${a.id}:${a.snapshot.revision}`}
        role="admin"
        agreement={a}
        agreementSettings={agreementSettings}
        onAdminAddComment={handleAdminComment}
        onOpenSettingsTab={(tab) => openSettings(tab)}
        readOnly={isExecuted || isArchived}
      />

      {/* COMPACT FOOTER ACTIONS + COLLAPSIBLE HISTORY */}
      <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <button
          type="button"
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left text-[13px] font-medium text-[var(--ds-slate)] hover:bg-[var(--ds-surface-hover)]"
        >
          <span>Revision &amp; audit trail ({a.events.length})</span>
          <ChevronDown
            className={cn(
              'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
              historyOpen && 'rotate-180',
            )}
          />
        </button>

        {historyOpen && (
          <div className="space-y-4 border-t border-[var(--ds-border-subtle)] px-5 py-4">
            <div className="divide-y divide-[var(--ds-border-subtle)] text-[12px]">
              {[...a.events].reverse().map((ev, idx) => (
                <div key={idx} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium text-[var(--ds-text)]">{ev.action}</span>
                    {ev.note && <span className="ml-2 text-[var(--ds-text-muted)]">— {ev.note}</span>}
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                    {ev.actor || 'System'} · {ev.at.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-3">
              <a
                href={portalUrl}
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-navy)] hover:underline"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                Open in Author Portal preview
              </a>

              {!isExecuted && !isArchived && (
                <Button
                  size="sm"
                  variant="ghost"
                  leadingIcon={<XCircle className="size-3.5" />}
                  onClick={() => setCancelModalOpen(true)}
                >
                  Cancel &amp; archive
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* CONTEXTUAL AGREEMENT SETTINGS PANEL */}
      <AgreementSettingsPanel
        preview={previewMode}
        key={`${a.id}:${a.snapshot.revision}:${settingsTab}:${settingsOpen ? '1' : '0'}`}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialTab={settingsTab}
        agreement={a}
        settings={agreementSettings}
        onApplyAgreementUpdate={(input) =>
          apply(
            () => applyAgreementSettingsUpdate(state, a.id, input, now()),
            'Agreement updated and saved as a new revision.',
          )
        }
        onSaveSettings={(next) => {
          if (!onSaveAgreementSettings) throw new Error('Publisher settings are unavailable here.');
          return onSaveAgreementSettings(next);
        }}
      />

      {/* PUBLISHER-FIRST SIGN & SHARE FINAL PREVIEW MODAL */}
      <Dialog
        open={signModalOpen}
        onOpenChange={setSignModalOpen}
        title="Sign & Share Publishing Agreement"
        description={`${a.snapshot.title} · Revision ${a.snapshot.revision} · ${a.snapshot.plan} (${priceDisplay})`}
        maxWidth="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSignModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!publisherConsent || signatoryName.trim().length < 2}
              leadingIcon={<Send className="size-4" />}
              onClick={handleSignAndShareConfirm}
            >
              Sign &amp; Share with Author
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-[13px]">
          <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3.5 text-[12px]">
            <div>
              <dt className="text-[var(--ds-text-muted)]">Author</dt>
              <dd className="font-semibold text-[var(--ds-text)]">{authorName || a.authorId}</dd>
            </div>
            <div>
              <dt className="text-[var(--ds-text-muted)]">Publishing plan</dt>
              <dd className="font-semibold tabular-nums text-[var(--ds-text)]">
                {a.snapshot.plan} · {priceDisplay}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ds-text-muted)]">Royalties</dt>
              <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                {terms.royaltyPrintPct}% Print / {terms.royaltyEbookPct}% eBook
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ds-text-muted)]">Author copies</dt>
              <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                {terms.authorCopiesIncluded} complimentary
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Authorized signatory name"
              required
              value={signatoryName}
              onChange={(e) => setSignatoryName(e.target.value)}
            />
            <Input
              label="Designation"
              value={signatoryDesignation}
              onChange={(e) => setSignatoryDesignation(e.target.value)}
            />
          </div>

          <Input
            label="Author signing window (days)"
            type="number"
            min={1}
            max={90}
            value={signingWindowDays}
            onChange={(e) => setSigningWindowDays(e.target.value)}
          />

          {agreementSettings.adminSignatureDataUrl && (
            <div className="flex items-center gap-3 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] px-3 py-2">
              <img
                src={agreementSettings.adminSignatureDataUrl}
                alt="Configured publisher signature"
                className="h-10 max-w-[160px] object-contain"
              />
              <span className="text-[11px] text-[var(--ds-text-muted)]">
                Configured signature from Agreement Settings
              </span>
            </div>
          )}

          <label className="flex items-start gap-2.5 text-[12px] leading-relaxed text-[var(--ds-text)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={publisherConsent}
              onChange={(e) => setPublisherConsent(e.target.checked)}
            />
            <span>
              I am authorized to sign on behalf of Astralink Publishing. I approve and sign Revision{' '}
              {a.snapshot.revision} electronically for the author to review and sign.
            </span>
          </label>

          <p className="text-[11px] text-[var(--ds-text-muted)]">
            Authenticated electronic acceptance (not a certified digital signature or Aadhaar eSign).
          </p>
        </div>
      </Dialog>

      {/* ARCHIVE / CANCEL CONFIRMATION */}
      <Dialog
        open={cancelModalOpen}
        onOpenChange={setCancelModalOpen}
        title="Cancel & archive this agreement?"
        description="Cancelled agreements remain preserved in Archive history and cannot be signed."
        maxWidth="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelModalOpen(false)}>
              Keep active
            </Button>
            <Button variant="destructive" onClick={handleCancelAgreement}>
              Archive agreement
            </Button>
          </>
        }
      >
        <Input
          label="Reason (optional)"
          placeholder="e.g. Author requested a different package"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
        />
      </Dialog>
    </div>
  );
}
