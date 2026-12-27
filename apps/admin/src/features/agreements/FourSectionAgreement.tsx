import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  FileText,
  MessageSquare,
  Package,
  Scale,
  Send,
} from 'lucide-react';
import { Button, Select } from '@/design-system';
import { cn } from '@/lib/utils';
import {
  AGREEMENT_CUSTOMIZATION_PLACEHOLDER,
  AGREEMENT_PREAMBLE_TEXT,
  PLAN_CUSTOMIZATION_PLACEHOLDER,
  getAuthoritativePlan,
  resolveAgreementClauses,
  resolveTerms,
  rightsLabels,
} from './agreementModel';
import type {
  AgreementClauseSection,
  AgreementCommentEntry,
  AgreementCommentThreadKey,
  DemoAgreement,
  PublisherAgreementSettings,
} from './agreementModel';

export interface FourSectionAgreementProps {
  role: 'admin' | 'author';
  agreement: DemoAgreement;
  agreementSettings?: PublisherAgreementSettings;
  /** Controlled draft comments for Author review submission */
  planDraftComment?: string;
  onPlanDraftCommentChange?: (value: string) => void;
  agreementDraftComment?: string;
  onAgreementDraftCommentChange?: (value: string) => void;
  draftSavedLabel?: string;
  /** Whether the author can edit the two optional customization boxes */
  authorCanComment?: boolean;
  /** Admin reply / consultation outcome handler */
  onAdminAddComment?: (
    thread: AgreementCommentThreadKey,
    input: {
      body: string;
      kind: AgreementCommentEntry['kind'];
      channel: AgreementCommentEntry['channel'];
    },
  ) => void;
  /** Author follow-up reply handler when replying to an existing thread */
  onAuthorAddReply?: (thread: AgreementCommentThreadKey, body: string) => void;
  /** Optional controlled follow-up draft values so Request Changes can carry unsent notes safely */
  authorPlanFollowUpDraft?: string;
  onAuthorPlanFollowUpDraftChange?: (value: string) => void;
  authorTermsFollowUpDraft?: string;
  onAuthorTermsFollowUpDraftChange?: (value: string) => void;
  /** Optional quick button in Admin Section 01/02 to open contextual settings */
  onOpenSettingsTab?: (tab: 'plan' | 'terms') => void;
  readOnly?: boolean;
  defaultExpanded?: {
    plan?: boolean;
    terms?: boolean;
    planCustom?: boolean;
    agreementCustom?: boolean;
  };
}

function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatInrAmount(amountInr: number): string {
  return `₹${Math.round(amountInr).toLocaleString('en-IN')}`;
}

function ThreadMessages({
  entries,
  emptyText,
}: {
  entries: AgreementCommentEntry[];
  emptyText: string;
}) {
  if (entries.length === 0) {
    return (
      <p className="text-[13px] text-[var(--ds-text-muted)]">
        {emptyText}
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      {entries.map((entry) => {
        const isPublisher = entry.authorRole === 'publisher';
        const kindLabel =
          entry.kind === 'consultation_summary'
            ? `Consultation${entry.channel ? ` · ${entry.channel}` : ''}`
            : entry.kind === 'mutually_agreed_note'
              ? 'Mutually agreed note'
              : isPublisher
                ? 'Publisher reply'
                : 'Author';
        return (
          <div
            key={entry.id}
            className={cn(
              'rounded-[var(--radius-control-lg)] border px-3.5 py-2.5 text-[13px]',
              isPublisher
                ? 'ml-3 sm:ml-5 border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]'
                : 'border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]',
            )}
          >
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ds-text-muted)]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-[var(--ds-text)]">{entry.authorName}</span>
                <span aria-hidden="true">·</span>
                <span className={isPublisher ? 'font-medium text-[var(--ds-navy)]' : undefined}>
                  {kindLabel}
                </span>
                {typeof entry.revision === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Version {entry.revision}</span>
                  </>
                )}
              </div>
              <span className="tabular-nums">
                {formatDateTime(entry.at)}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--ds-text)]">
              {entry.body}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export default function FourSectionAgreement({
  role,
  agreement,
  agreementSettings,
  planDraftComment = '',
  onPlanDraftCommentChange,
  agreementDraftComment = '',
  onAgreementDraftCommentChange,
  draftSavedLabel,
  authorCanComment = false,
  onAdminAddComment,
  onAuthorAddReply,
  authorPlanFollowUpDraft,
  onAuthorPlanFollowUpDraftChange,
  authorTermsFollowUpDraft,
  onAuthorTermsFollowUpDraftChange,
  onOpenSettingsTab,
  readOnly = false,
  defaultExpanded,
}: FourSectionAgreementProps) {
  const [openSections, setOpenSections] = useState({
    plan: defaultExpanded?.plan ?? true,
    terms: defaultExpanded?.terms ?? false,
    planCustom: defaultExpanded?.planCustom ?? true,
    agreementCustom: defaultExpanded?.agreementCustom ?? true,
  });

  // Admin inline reply state
  const [planReplyText, setPlanReplyText] = useState('');
  const [planReplyKind, setPlanReplyKind] = useState<AgreementCommentEntry['kind']>('reply');
  const [planReplyChannel, setPlanReplyChannel] =
    useState<NonNullable<AgreementCommentEntry['channel']>>('Portal');

  const [termsReplyText, setTermsReplyText] = useState('');
  const [termsReplyKind, setTermsReplyKind] = useState<AgreementCommentEntry['kind']>('reply');
  const [termsReplyChannel, setTermsReplyChannel] =
    useState<NonNullable<AgreementCommentEntry['channel']>>('Portal');

  // Author follow-up reply state (uses controlled draft when supplied, or local fallback)
  const [localPlanFollowUp, setLocalPlanFollowUp] = useState('');
  const [localTermsFollowUp, setLocalTermsFollowUp] = useState('');
  const authorPlanFollowUp = authorPlanFollowUpDraft ?? localPlanFollowUp;
  const setAuthorPlanFollowUp = onAuthorPlanFollowUpDraftChange ?? setLocalPlanFollowUp;
  const authorTermsFollowUp = authorTermsFollowUpDraft ?? localTermsFollowUp;
  const setAuthorTermsFollowUp = onAuthorTermsFollowUpDraftChange ?? setLocalTermsFollowUp;

  const terms = resolveTerms(agreement);
  const clauses: AgreementClauseSection[] = resolveAgreementClauses(agreement, agreementSettings);
  const planSpec = getAuthoritativePlan(agreement.snapshot.plan);
  const includedServices = agreement.includedServices?.length
    ? agreement.includedServices
    : [...planSpec.includedServices];
  const deliverables = terms.deliverables.length ? terms.deliverables : [...planSpec.deliverables];
  const displayPrice =
    agreement.planPrice ||
    (typeof agreement.agreedTotalInr === 'number'
      ? formatInrAmount(agreement.agreedTotalInr)
      : planSpec.priceLabel);
  const publishingTimeline = agreement.publishingTimeline || planSpec.publishingTimeline;
  const packageConditions = agreement.packageConditions || planSpec.packageConditions;

  const planThread = agreement.planCustomizationThread ?? [];
  const agreementThread = agreement.agreementCustomizationThread ?? [];
  const isLocked = readOnly || agreement.status === 'signed_and_executed' || agreement.status === 'cancelled';

  const toggle = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  function submitAdminReply(e: FormEvent, thread: AgreementCommentThreadKey) {
    e.preventDefault();
    if (!onAdminAddComment || isLocked) return;
    const text = thread === 'plan' ? planReplyText.trim() : termsReplyText.trim();
    if (!text) return;
    onAdminAddComment(thread, {
      body: text,
      kind: thread === 'plan' ? planReplyKind : termsReplyKind,
      channel: thread === 'plan' ? planReplyChannel : termsReplyChannel,
    });
    if (thread === 'plan') {
      setPlanReplyText('');
    } else {
      setTermsReplyText('');
    }
  }

  function submitAuthorFollowUp(e: FormEvent, thread: AgreementCommentThreadKey) {
    e.preventDefault();
    if (!onAuthorAddReply || isLocked) return;
    const text = thread === 'plan' ? authorPlanFollowUp.trim() : authorTermsFollowUp.trim();
    if (!text) return;
    onAuthorAddReply(thread, text);
    if (thread === 'plan') {
      setAuthorPlanFollowUp('');
    } else {
      setAuthorTermsFollowUp('');
    }
  }

  const textareaClass =
    'w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-base sm:text-[13px] leading-relaxed text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] transition-[border-color,box-shadow] duration-[var(--motion-fast)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)] focus-visible:shadow-[var(--focus-ring)] disabled:opacity-60';

  const isAuthor = role === 'author';
  const hasUnsentPlanNote = Boolean(
    isAuthor && !isLocked && (authorCanComment ? planDraftComment.trim() : authorPlanFollowUp.trim()),
  );
  const hasUnsentTermsNote = Boolean(
    isAuthor && !isLocked && (authorCanComment ? agreementDraftComment.trim() : authorTermsFollowUp.trim()),
  );

  return (
    <div className="space-y-3" aria-label="Four-section publishing agreement">
      {/* SECTION 01 — PUBLISHING PLAN */}
      <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <button
          type="button"
          aria-expanded={openSections.plan}
          onClick={() => toggle('plan')}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
              01
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]">
                {isAuthor ? 'Your publishing plan' : 'Publishing Plan'}
              </h2>
              <p className="text-[12px] text-[var(--ds-text-muted)] tabular-nums">
                {isAuthor ? 'Services, price, and included benefits · ' : ''}
                {agreement.snapshot.plan} · {displayPrice} · {terms.royaltyPrintPct}% Print /{' '}
                {terms.royaltyEbookPct}% eBook Royalty · {terms.authorCopiesIncluded} author copies
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Package className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
            <ChevronDown
              className={cn(
                'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                openSections.plan && 'rotate-180',
              )}
            />
          </div>
        </button>

        {openSections.plan && (
          <div className="space-y-5 border-t border-[var(--ds-border-subtle)] px-5 py-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3">
                <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Selected plan</div>
                <div className="mt-0.5 text-[14px] font-semibold text-[var(--ds-text)]">
                  {agreement.snapshot.plan}
                </div>
              </div>
              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3">
                <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Plan fee</div>
                <div className="mt-0.5 text-[14px] font-semibold tabular-nums text-[var(--ds-text)]">
                  {displayPrice}
                </div>
              </div>
              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3">
                <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Royalty terms</div>
                <div className="mt-0.5 text-[14px] font-semibold tabular-nums text-[var(--ds-text)]">
                  {terms.royaltyPrintPct}% / {terms.royaltyEbookPct}% Net
                </div>
              </div>
              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3">
                <div className="text-[11px] font-medium text-[var(--ds-text-muted)]">Author copies</div>
                <div className="mt-0.5 text-[14px] font-semibold tabular-nums text-[var(--ds-text)]">
                  {terms.authorCopiesIncluded} complimentary
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                  Included services
                </h3>
                <ul className="space-y-1.5 text-[13px] text-[var(--ds-text)]">
                  {includedServices.map((svc, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-navy)]"
                        aria-hidden="true"
                      />
                      <span>{svc}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                  Deliverables
                </h3>
                <ul className="space-y-1.5 text-[13px] text-[var(--ds-text)]">
                  {deliverables.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check
                        className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-copper)]"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-3 border-t border-[var(--ds-border-subtle)] pt-4 text-[13px] sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                  Publishing timeline
                </dt>
                <dd className="mt-0.5 font-medium text-[var(--ds-text)]">{publishingTimeline}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                  {isAuthor ? 'Upcoming payments' : 'Payment schedule'}
                </dt>
                <dd className="mt-0.5 font-medium text-[var(--ds-text)]">
                  {agreement.paymentScheduleNote || 'Confirmed upon agreement approval'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                  Term &amp; territory
                </dt>
                <dd className="mt-0.5 font-medium text-[var(--ds-text)]">
                  {terms.termYears} years · {terms.territory}
                </dd>
              </div>
            </dl>

            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-3.5 py-2.5 text-[12px] leading-relaxed text-[var(--ds-slate)]">
              <strong className="font-semibold text-[var(--ds-text)]">Package conditions:</strong>{' '}
              {packageConditions}
            </div>

            {role === 'admin' && !isLocked && onOpenSettingsTab && (
              <div className="flex justify-end">
                <Button size="sm" variant="secondary" onClick={() => onOpenSettingsTab('plan')}>
                  Edit plan or pricing
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 02 — PUBLISHING TERMS */}
      <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <button
          type="button"
          aria-expanded={openSections.terms}
          onClick={() => toggle('terms')}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
              02
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]">
                {isAuthor ? 'Publishing terms' : 'Publishing Terms'}
              </h2>
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                {isAuthor
                  ? `Copyright, royalties, and responsibilities · ${clauses.length} clauses`
                  : `${clauses.length} standard clauses · ${rightsLabels[terms.rightsType]}`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Scale className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
            <ChevronDown
              className={cn(
                'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                openSections.terms && 'rotate-180',
              )}
            />
          </div>
        </button>

        {openSections.terms && (
          <div className="space-y-5 border-t border-[var(--ds-border-subtle)] px-5 py-5">
            <div className={cn(isAuthor && 'mx-auto max-w-[68ch] space-y-5')}>
              <p
                className={cn(
                  'font-serif text-[var(--ds-slate)]',
                  isAuthor ? 'text-[15px] leading-[1.85] text-[var(--ds-text)]' : 'text-[13.5px] leading-relaxed',
                )}
              >
                {AGREEMENT_PREAMBLE_TEXT}
              </p>

              <ol className="space-y-4">
                {clauses.map((clause) => (
                  <li
                    key={clause.id}
                    className="border-b border-[var(--ds-border-subtle)] pb-4 last:border-b-0 last:pb-0"
                  >
                    <h3 className="font-serif text-[15px] font-semibold text-[var(--ds-text)]">
                      {clause.heading}
                    </h3>
                    <p
                      className={cn(
                        'mt-1.5',
                        isAuthor
                          ? 'font-serif text-[15px] leading-[1.85] text-[var(--ds-text)]'
                          : 'text-[13px] leading-relaxed text-[var(--ds-slate)]',
                      )}
                    >
                      {clause.body}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            {(agreement.approvedAddendumPoints || terms.specialClauses) && (
              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4 space-y-2">
                <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-navy)]">
                  <FileText className="size-3.5" aria-hidden="true" />
                  Special conditions &amp; mutually agreed addendum
                </div>
                {agreement.approvedAddendumPoints && (
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--ds-text)]">
                    {agreement.approvedAddendumPoints}
                  </p>
                )}
                {terms.specialClauses && (
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--ds-slate)]">
                    {terms.specialClauses}
                  </p>
                )}
              </div>
            )}

            {role === 'admin' && !isLocked && onOpenSettingsTab && (
              <div className="flex justify-end">
                <Button size="sm" variant="secondary" onClick={() => onOpenSettingsTab('terms')}>
                  Edit terms for this agreement
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 03 — PLAN CUSTOMIZATION */}
      <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <button
          type="button"
          aria-expanded={openSections.planCustom}
          onClick={() => toggle('planCustom')}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
              03
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]">
                {isAuthor ? 'Changes to your plan' : 'Plan Customization'}
              </h2>
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                {isAuthor
                  ? 'Optional requests and custom services'
                  : 'Optional changes or additions to the publishing plan'}
                {planThread.length > 0
                  ? ` · ${planThread.length} note${planThread.length === 1 ? '' : 's'}`
                  : ''}
                {hasUnsentPlanNote ? ' · Unsent draft' : ''}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <MessageSquare className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
            <ChevronDown
              className={cn(
                'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                openSections.planCustom && 'rotate-180',
              )}
            />
          </div>
        </button>

        {openSections.planCustom && (
          <div className="space-y-4 border-t border-[var(--ds-border-subtle)] px-5 py-5">
            <ThreadMessages
              entries={planThread}
              emptyText={
                role === 'admin'
                  ? 'No plan customization comments.'
                  : 'Optional.'
              }
            />

            {role === 'author' && authorCanComment && !isLocked && onPlanDraftCommentChange && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`plan-customization-box-${agreement.id}`}
                    className="text-[12px] font-medium text-[var(--ds-slate)]"
                  >
                    Plan customization comment (optional)
                  </label>
                  {draftSavedLabel && (
                    <span className="text-[11px] text-[var(--ds-text-muted)]">{draftSavedLabel}</span>
                  )}
                </div>
                <textarea
                  id={`plan-customization-box-${agreement.id}`}
                  rows={3}
                  maxLength={2000}
                  className={textareaClass}
                  value={planDraftComment}
                  onChange={(e) => onPlanDraftCommentChange(e.target.value)}
                  placeholder={PLAN_CUSTOMIZATION_PLACEHOLDER}
                />
              </div>
            )}

            {role === 'author' && !authorCanComment && !isLocked && onAuthorAddReply && (
              <form onSubmit={(e) => submitAuthorFollowUp(e, 'plan')} className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--ds-text-muted)]">
                  <span>Add a follow-up note</span>
                  {authorPlanFollowUp.trim().length > 0 && (
                    <span className="font-medium text-[var(--ds-copper-shadow)]">Unsent draft</span>
                  )}
                </div>
                <textarea
                  rows={2}
                  maxLength={2000}
                  aria-label="Reply to plan customization thread"
                  className={textareaClass}
                  value={authorPlanFollowUp}
                  onChange={(e) => setAuthorPlanFollowUp(e.target.value)}
                  placeholder={PLAN_CUSTOMIZATION_PLACEHOLDER}
                />
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    disabled={!authorPlanFollowUp.trim()}
                    leadingIcon={<Send className="size-3.5" />}
                  >
                    Add comment
                  </Button>
                </div>
              </form>
            )}

            {role === 'admin' && !isLocked && onAdminAddComment && (
              <form
                onSubmit={(e) => submitAdminReply(e, 'plan')}
                className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-3"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Select
                    label="Entry type"
                    value={planReplyKind}
                    onValueChange={(v) => setPlanReplyKind(v as AgreementCommentEntry['kind'])}
                    options={[
                      { value: 'reply', label: 'Publisher reply (visible to author)' },
                      { value: 'consultation_summary', label: 'Consultation outcome summary' },
                    ]}
                  />
                  <Select
                    label="Channel"
                    value={planReplyChannel}
                    onValueChange={(v) =>
                      setPlanReplyChannel(v as NonNullable<AgreementCommentEntry['channel']>)
                    }
                    options={[
                      { value: 'Portal', label: 'Portal' },
                      { value: 'Phone', label: 'Phone' },
                      { value: 'WhatsApp', label: 'WhatsApp' },
                      { value: 'Email', label: 'Email' },
                    ]}
                  />
                </div>
                <textarea
                  rows={2}
                  maxLength={2000}
                  aria-label="Publisher reply on plan customization"
                  className={textareaClass}
                  value={planReplyText}
                  onChange={(e) => setPlanReplyText(e.target.value)}
                  placeholder="Write a reply to the author or record a phone/WhatsApp consultation outcome."
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--ds-text-muted)]">
                    Comments do not alter the contract until incorporated into Publishing Plan or Terms.
                  </span>
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    disabled={!planReplyText.trim()}
                    leadingIcon={<Send className="size-3.5" />}
                  >
                    Post reply
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {/* SECTION 04 — AGREEMENT CUSTOMIZATION */}
      <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <button
          type="button"
          aria-expanded={openSections.agreementCustom}
          onClick={() => toggle('agreementCustom')}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
              04
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]">
                {isAuthor ? 'Changes to your agreement' : 'Agreement Customization'}
              </h2>
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                {isAuthor
                  ? 'Discuss any terms with our team'
                  : 'Optional requested changes or special terms'}
                {agreementThread.length > 0
                  ? ` · ${agreementThread.length} note${agreementThread.length === 1 ? '' : 's'}`
                  : ''}
                {hasUnsentTermsNote ? ' · Unsent draft' : ''}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <MessageSquare className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
            <ChevronDown
              className={cn(
                'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                openSections.agreementCustom && 'rotate-180',
              )}
            />
          </div>
        </button>

        {openSections.agreementCustom && (
          <div className="space-y-4 border-t border-[var(--ds-border-subtle)] px-5 py-5">
            <ThreadMessages
              entries={agreementThread}
              emptyText={
                role === 'admin'
                  ? 'No agreement customization comments.'
                  : 'Optional.'
              }
            />

            {role === 'author' && authorCanComment && !isLocked && onAgreementDraftCommentChange && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`agreement-customization-box-${agreement.id}`}
                    className="text-[12px] font-medium text-[var(--ds-slate)]"
                  >
                    Agreement customization comment (optional)
                  </label>
                  {draftSavedLabel && (
                    <span className="text-[11px] text-[var(--ds-text-muted)]">{draftSavedLabel}</span>
                  )}
                </div>
                <textarea
                  id={`agreement-customization-box-${agreement.id}`}
                  rows={3}
                  maxLength={2000}
                  className={textareaClass}
                  value={agreementDraftComment}
                  onChange={(e) => onAgreementDraftCommentChange(e.target.value)}
                  placeholder={AGREEMENT_CUSTOMIZATION_PLACEHOLDER}
                />
              </div>
            )}

            {role === 'author' && !authorCanComment && !isLocked && onAuthorAddReply && (
              <form onSubmit={(e) => submitAuthorFollowUp(e, 'agreement')} className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--ds-text-muted)]">
                  <span>Add a follow-up note</span>
                  {authorTermsFollowUp.trim().length > 0 && (
                    <span className="font-medium text-[var(--ds-copper-shadow)]">Unsent draft</span>
                  )}
                </div>
                <textarea
                  rows={2}
                  maxLength={2000}
                  aria-label="Reply to agreement customization thread"
                  className={textareaClass}
                  value={authorTermsFollowUp}
                  onChange={(e) => setAuthorTermsFollowUp(e.target.value)}
                  placeholder={AGREEMENT_CUSTOMIZATION_PLACEHOLDER}
                />
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    disabled={!authorTermsFollowUp.trim()}
                    leadingIcon={<Send className="size-3.5" />}
                  >
                    Add comment
                  </Button>
                </div>
              </form>
            )}

            {role === 'admin' && !isLocked && onAdminAddComment && (
              <form
                onSubmit={(e) => submitAdminReply(e, 'agreement')}
                className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-3"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Select
                    label="Entry type"
                    value={termsReplyKind}
                    onValueChange={(v) => setTermsReplyKind(v as AgreementCommentEntry['kind'])}
                    options={[
                      { value: 'reply', label: 'Publisher reply (visible to author)' },
                      { value: 'mutually_agreed_note', label: 'Mutually agreed change note' },
                      { value: 'consultation_summary', label: 'Consultation outcome summary' },
                    ]}
                  />
                  <Select
                    label="Channel"
                    value={termsReplyChannel}
                    onValueChange={(v) =>
                      setTermsReplyChannel(v as NonNullable<AgreementCommentEntry['channel']>)
                    }
                    options={[
                      { value: 'Portal', label: 'Portal' },
                      { value: 'Phone', label: 'Phone' },
                      { value: 'WhatsApp', label: 'WhatsApp' },
                      { value: 'Email', label: 'Email' },
                    ]}
                  />
                </div>
                <textarea
                  rows={2}
                  maxLength={2000}
                  aria-label="Publisher reply on agreement customization"
                  className={textareaClass}
                  value={termsReplyText}
                  onChange={(e) => setTermsReplyText(e.target.value)}
                  placeholder="Reply to the author or log mutually agreed clause adjustments."
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--ds-text-muted)]">
                    Incorporate mutually agreed changes via Agreement Settings before signing.
                  </span>
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    disabled={!termsReplyText.trim()}
                    leadingIcon={<Send className="size-3.5" />}
                  >
                    Post reply
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
