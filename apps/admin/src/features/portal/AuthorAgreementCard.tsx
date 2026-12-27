import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  MessageSquare,
  PenTool,
  Send,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  GOVT_ID_OPTIONS,
  addAgreementComment,
  agreementStates,
  authorRequestAgreementChanges,
  authorSignAgreement,
  authorSignWithIdentityAndCanvas,
  authorSubmitFourSectionReview,
  invitationActive,
  invitationDaysRemaining,
} from '../agreements/agreementModel';
import type {
  AgreementCommentThreadKey,
  AgreementState,
  DemoAgreement,
} from '../agreements/agreementModel';
import FourSectionAgreement from '../agreements/FourSectionAgreement';
import SignaturePadCanvas from '../agreements/SignaturePadCanvas';
import type { Author } from '../authors/crmModel';
import type { Project } from '../projects/projectModel';
import { Button, Dialog, Input, Select, Status } from '@/design-system';

type Props = {
  project: Project;
  agreement: DemoAgreement;
  author: Author;
  agreements: AgreementState;
  atNow: string;
  downloadingId: string;
  onDownloadPdf: (agreement: DemoAgreement) => Promise<void>;
  onConfirmAgreement: (next: AgreementState, updated: DemoAgreement) => void;
  onSignAgreement: (next: AgreementState, updated: DemoAgreement) => void;
  onOpenProfile?: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

const now = () => new Date().toISOString();

function draftStorageKey(agreementId: string): string {
  return `astralink_agreement_draft_v1_${agreementId}`;
}

export default function AuthorAgreementCard({
  project,
  agreement,
  author,
  agreements,
  atNow,
  downloadingId,
  onDownloadPdf,
  onConfirmAgreement,
  onSignAgreement,
  onOpenProfile,
  onError,
  onNotice,
}: Props) {
  // Draft comments for Section 03 & Section 04 (initial draft + post-submission follow-up)
  const [planDraft, setPlanDraft] = useState('');
  const [agreementDraft, setAgreementDraft] = useState('');
  const [followUpPlanDraft, setFollowUpPlanDraft] = useState('');
  const [followUpTermsDraft, setFollowUpTermsDraft] = useState('');
  const [draftSavedLabel, setDraftSavedLabel] = useState('');

  // Request changes dialog (when reviewing publisher-signed agreement)
  const [changesOpen, setChangesOpen] = useState(false);
  const [changesNote, setChangesNote] = useState('');

  // Author signing state (Accept & Sign)
  const [signOpen, setSignOpen] = useState(false);
  const [signerName, setSignerName] = useState(agreement.authorDetails?.fullName ?? author.name);
  const [signerEmail, setSignerEmail] = useState(
    author.portalEmail ?? agreement.authorEmail ?? '',
  );
  const [includeVisualSignature, setIncludeVisualSignature] = useState(false);
  const [includeOptionalId, setIncludeOptionalId] = useState(false);
  const [govtIdType, setGovtIdType] = useState<string>(GOVT_ID_OPTIONS[0]);
  const [govtIdNumber, setGovtIdNumber] = useState('');
  const [authorSignatureDataUrl, setAuthorSignatureDataUrl] = useState('');
  const [consent, setConsent] = useState(false);

  // Restore saved draft comments on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftStorageKey(agreement.id));
      if (raw) {
        const parsed = JSON.parse(raw) as { plan?: string; agreement?: string };
        if (typeof parsed.plan === 'string') setPlanDraft(parsed.plan);
        if (typeof parsed.agreement === 'string') setAgreementDraft(parsed.agreement);
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [agreement.id]);

  // Quietly auto-save draft comments while author types
  useEffect(() => {
    if (agreement.status !== 'draft_link_created') return;
    if (!planDraft && !agreementDraft) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          draftStorageKey(agreement.id),
          JSON.stringify({ plan: planDraft, agreement: agreementDraft }),
        );
        setDraftSavedLabel('Draft saved');
      } catch {
        // Ignore storage errors
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [agreement.id, agreement.status, planDraft, agreementDraft]);

  const activeInvite = invitationActive(agreement, atNow);
  const daysLeft = invitationDaysRemaining(agreement, atNow);
  const isDraft = agreement.status === 'draft_link_created';
  const isUnderReview = agreement.status === 'submitted_by_author';
  const isPublisherSigned = agreement.status === 'approved_by_admin';
  const isExecuted = agreement.status === 'signed_and_executed';

  function clearSavedDraft() {
    try {
      window.localStorage.removeItem(draftStorageKey(agreement.id));
    } catch {
      // Ignore
    }
    setDraftSavedLabel('');
  }

  function handleSubmitForReview(e: FormEvent) {
    e.preventDefault();
    onError('');
    onNotice('');
    try {
      const next = authorSubmitFourSectionReview(
        agreements,
        agreement.id,
        author.id,
        {
          authorName: author.name,
          planCustomizationComment: planDraft,
          agreementCustomizationComment: agreementDraft,
          authorDetails: {
            fullName: author.name,
            penName: author.penName,
            phone: author.whatsappNumber || author.mobileNumber,
            selectedPlan: agreement.snapshot.plan,
          },
        },
        now(),
      );
      const updated = next.find((a) => a.id === agreement.id);
      if (!updated) throw new Error('Agreement update failed.');
      clearSavedDraft();
      setPlanDraft('');
      setAgreementDraft('');
      onConfirmAgreement(next, updated);
      onNotice('Submitted for publisher review. No payment is required during review.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to submit agreement for review.');
    }
  }

  function handleAuthorFollowUpReply(thread: AgreementCommentThreadKey, body: string) {
    onError('');
    onNotice('');
    try {
      const next = addAgreementComment(
        agreements,
        agreement.id,
        thread,
        {
          authorRole: 'author',
          authorName: author.name,
          body,
          kind: 'reply',
          channel: 'Portal',
        },
        now(),
      );
      const updated = next.find((a) => a.id === agreement.id);
      if (!updated) throw new Error('Unable to record reply.');
      onConfirmAgreement(next, updated);
      onNotice('Your reply has been shared with Astralink Publishing.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to add reply.');
    }
  }

  function openRequestChangesDialog() {
    const carriedParts = [
      followUpPlanDraft.trim() ? `Plan: ${followUpPlanDraft.trim()}` : '',
      followUpTermsDraft.trim() ? `Agreement: ${followUpTermsDraft.trim()}` : '',
    ].filter(Boolean);
    if (!changesNote.trim() && carriedParts.length > 0) {
      setChangesNote(carriedParts.join('\n\n'));
    }
    setChangesOpen(true);
  }

  function handleRequestChanges(e: FormEvent) {
    e.preventDefault();
    onError('');
    onNotice('');
    try {
      const next = authorRequestAgreementChanges(
        agreements,
        agreement.id,
        author.id,
        {
          authorName: author.name,
          note: changesNote,
          thread: 'agreement',
        },
        now(),
      );
      const updated = next.find((a) => a.id === agreement.id);
      if (!updated) throw new Error('Unable to submit change request.');
      setChangesNote('');
      setFollowUpPlanDraft('');
      setFollowUpTermsDraft('');
      setChangesOpen(false);
      onConfirmAgreement(next, updated);
      onNotice('Change request recorded. Await publisher revision.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to send change request.');
    }
  }

  function handleAcceptAndSign(e: FormEvent) {
    e.preventDefault();
    onError('');
    onNotice('');
    try {
      const next =
        includeVisualSignature && authorSignatureDataUrl
          ? authorSignWithIdentityAndCanvas(
              agreements,
              agreement.id,
              author.id,
              {
                signerName,
                signerEmail,
                govtIdType: includeOptionalId ? govtIdType : GOVT_ID_OPTIONS[0],
                govtIdNumber: includeOptionalId && govtIdNumber.trim() ? govtIdNumber.trim() : 'Portal Verified',
                authorSignatureDataUrl,
                consent,
              },
              now(),
            )
          : authorSignAgreement(
              agreements,
              agreement.id,
              author.id,
              {
                signerName,
                signerEmail,
                consent,
              },
              now(),
            );
      const updated = next.find((a) => a.id === agreement.id);
      if (!updated) throw new Error('Agreement execution failed.');
      setSignOpen(false);
      onSignAgreement(next, updated);
      onNotice(
        `Signed by both parties. Reference: ${updated.execution?.verificationCode ?? ''}.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to complete electronic signature.');
    }
  }

  return (
    <article className="space-y-5">
      {/* CLEAN AGREEMENT HEADER */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--ds-text)]">
              {agreement.snapshot.title}
            </h2>
            <Status
              tone={
                isExecuted
                  ? 'success'
                  : isPublisherSigned
                    ? 'info'
                    : isUnderReview
                      ? 'warning'
                      : 'neutral'
              }
              label={
                isExecuted
                  ? 'Agreement signed'
                  : isPublisherSigned
                    ? 'Ready for your signature'
                    : isUnderReview
                      ? 'Under publisher review'
                      : agreementStates[agreement.status]
              }
            />
          </div>
          <p className="text-[12px] text-[var(--ds-text-muted)] tabular-nums">
            {agreement.snapshot.plan} Plan · Version {agreement.snapshot.revision} · {agreement.id}
          </p>
        </div>

        <Button
          size="sm"
          variant="secondary"
          loading={downloadingId === agreement.id}
          leadingIcon={<Download className="size-3.5" />}
          onClick={() => void onDownloadPdf(agreement)}
        >
          {isExecuted
            ? 'Download signed agreement'
            : isPublisherSigned
              ? 'Download publisher-signed PDF'
              : 'Download draft PDF'}
        </Button>
      </div>

      {isUnderReview && (
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)]/50 px-4 py-3 text-[13px] text-[var(--ds-text)]">
          <strong>Submitted for publisher review.</strong> You can review replies and sign once shared by Astralink Publishing.
        </div>
      )}

      {isPublisherSigned && (
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ds-text)]">
                <ShieldCheck className="size-4 text-[var(--ds-navy)]" aria-hidden="true" />
                Signed by Astralink Publishing ·{' '}
                {agreement.execution?.publisherSignerName || 'Authorized Signatory'}
              </div>
              <p className="text-[12px] text-[var(--ds-text-muted)]">
                {activeInvite
                  ? `Review all four sections and publisher replies below, then Accept & Sign or Request Changes (${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining).`
                  : 'Your signing window has expired. Contact Astralink Publishing to renew it.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="min-h-[44px]"
                leadingIcon={<MessageSquare className="size-3.5" />}
                onClick={openRequestChangesDialog}
              >
                Request changes
              </Button>
              {activeInvite && (
                <Button
                  size="sm"
                  variant="primary"
                  className="min-h-[44px]"
                  leadingIcon={<PenTool className="size-3.5" />}
                  onClick={() => {
                    setSignerName(agreement.authorDetails?.fullName || author.name);
                    setConsent(false);
                    setIncludeVisualSignature(false);
                    setIncludeOptionalId(false);
                    setSignOpen(true);
                  }}
                >
                  Review &amp; sign
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {isExecuted && agreement.execution && (
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)]/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FileCheck2 className="size-5 text-[var(--ds-success-text)]" aria-hidden="true" />
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--ds-text)]">
                  Signed by both parties.
                </h3>
                <p className="font-mono text-[12px] text-[var(--ds-text-muted)]">
                  Reference {agreement.execution.verificationCode}
                  {agreement.execution.certificateHash
                    ? ` · ${agreement.execution.certificateHash}`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                className="min-h-[44px]"
                loading={downloadingId === agreement.id}
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => void onDownloadPdf(agreement)}
              >
                Download signed agreement
              </Button>
              {onOpenProfile && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-[44px]"
                  leadingIcon={<UserCheck className="size-3.5" />}
                  onClick={onOpenProfile}
                >
                  Complete profile
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3 text-[12px]">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                For Astralink Publishing
              </div>
              {agreement.execution.publisherSignatureDataUrl && (
                <img
                  src={agreement.execution.publisherSignatureDataUrl}
                  alt="Publisher signature"
                  className="my-1.5 h-10 max-w-[160px] object-contain"
                />
              )}
              <div className="font-semibold text-[var(--ds-text)]">
                {agreement.execution.publisherSignerName}
              </div>
              <div className="text-[var(--ds-text-muted)]">
                {agreement.execution.publisherApprovedAt.slice(0, 10)}
              </div>
            </div>

            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3 text-[12px]">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                For the Author
              </div>
              {agreement.execution.authorSignatureDataUrl && (
                <img
                  src={agreement.execution.authorSignatureDataUrl}
                  alt="Author signature"
                  className="my-1.5 h-10 max-w-[160px] object-contain"
                />
              )}
              <div className="font-semibold text-[var(--ds-text)]">
                {agreement.execution.authorSignerName}
              </div>
              <div className="text-[var(--ds-text-muted)]">
                {agreement.execution.authorSignedAt.slice(0, 10)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SHARED FOUR-SECTION AGREEMENT STRUCTURE */}
      <FourSectionAgreement
        role="author"
        agreement={agreement}
        planDraftComment={planDraft}
        onPlanDraftCommentChange={setPlanDraft}
        agreementDraftComment={agreementDraft}
        onAgreementDraftCommentChange={setAgreementDraft}
        draftSavedLabel={draftSavedLabel}
        authorCanComment={isDraft}
        onAuthorAddReply={!isDraft && !isExecuted ? handleAuthorFollowUpReply : undefined}
        authorPlanFollowUpDraft={followUpPlanDraft}
        onAuthorPlanFollowUpDraftChange={setFollowUpPlanDraft}
        authorTermsFollowUpDraft={followUpTermsDraft}
        onAuthorTermsFollowUpDraftChange={setFollowUpTermsDraft}
        readOnly={isExecuted}
      />

      {isDraft && (
        <form
          onSubmit={handleSubmitForReview}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-5 py-4"
        >
          <p className="text-[13px] text-[var(--ds-slate)]">
            No payment is collected while our team reviews your request.
          </p>
          <Button
            type="submit"
            variant="primary"
            className="min-h-[44px]"
            leadingIcon={<Send className="size-4" />}
          >
            Send for review
          </Button>
        </form>
      )}

      {/* REQUEST CHANGES DIALOG */}
      <Dialog
        open={changesOpen}
        onOpenChange={setChangesOpen}
        title="Request Changes"
        description="Your note will be shared with Astralink Publishing and return the agreement for revision."
        maxWidth="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setChangesOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!changesNote.trim()}
              onClick={handleRequestChanges}
            >
              Send request
            </Button>
          </>
        }
      >
        <form onSubmit={handleRequestChanges} className="space-y-3">
          <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)]">
            <span>What would you like us to change?</span>
            <textarea
              rows={4}
              maxLength={2000}
              required
              value={changesNote}
              onChange={(e) => setChangesNote(e.target.value)}
              className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-base sm:text-[13px] text-[var(--ds-text)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)]"
              placeholder="Share the specific plan or term adjustments you would like us to revise."
            />
          </label>
        </form>
      </Dialog>

      {/* ACCEPT & SIGN DIALOG */}
      <Dialog
        open={signOpen}
        onOpenChange={setSignOpen}
        title="Sign your agreement"
        description={`${project.title} · Version ${agreement.snapshot.revision}`}
        maxWidth="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSignOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={
                !consent ||
                signerName.trim().length < 2 ||
                (includeVisualSignature && !authorSignatureDataUrl)
              }
              leadingIcon={<CheckCircle2 className="size-4" />}
              onClick={handleAcceptAndSign}
            >
              Accept &amp; Sign
            </Button>
          </>
        }
      >
        <form onSubmit={handleAcceptAndSign} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Full legal name"
              required
              minLength={2}
              maxLength={120}
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              className="text-base sm:text-[13px]"
            />
            <Input
              label="Email address"
              type="email"
              value={signerEmail}
              onChange={(e) => setSignerEmail(e.target.value)}
              className="text-base sm:text-[13px]"
            />
          </div>

          <label className="flex min-h-11 items-center gap-2.5 text-[13px] text-[var(--ds-text)]">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-[#0A2A66]"
              checked={includeVisualSignature}
              onChange={(e) => {
                setIncludeVisualSignature(e.target.checked);
                if (!e.target.checked) setIncludeOptionalId(false);
              }}
            />
            <span>Draw or upload signature appearance (optional)</span>
          </label>

          {includeVisualSignature && (
            <div className="space-y-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3.5">
              <SignaturePadCanvas
                label="Author signature"
                value={authorSignatureDataUrl}
                onChange={setAuthorSignatureDataUrl}
              />
              <label className="flex min-h-10 items-center gap-2.5 text-[12px] text-[var(--ds-slate)]">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-[#0A2A66]"
                  checked={includeOptionalId}
                  onChange={(e) => setIncludeOptionalId(e.target.checked)}
                />
                <span>Include government ID reference (optional)</span>
              </label>
              {includeOptionalId && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Select
                    label="Government ID type (optional)"
                    value={govtIdType}
                    onValueChange={setGovtIdType}
                    options={GOVT_ID_OPTIONS.map((opt) => ({ value: opt, label: opt }))}
                  />
                  <Input
                    label="ID reference number (optional)"
                    maxLength={60}
                    value={govtIdNumber}
                    onChange={(e) => setGovtIdNumber(e.target.value)}
                    placeholder="Optional reference"
                    className="text-base sm:text-[13px]"
                  />
                </div>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 text-[12px] leading-relaxed text-[var(--ds-text)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              I have read the approved legal document and commercial schedule. I intend to sign this
              exact agreement electronically using my authenticated account and typed name.
            </span>
          </label>

          <p className="text-[11px] text-[var(--ds-text-muted)]">
            Authenticated electronic acceptance (not a certified digital signature or Aadhaar eSign).
          </p>
        </form>
      </Dialog>
    </article>
  );
}

export function PublishingTeamContactCard({
  bookTitle,
  authorName,
}: {
  bookTitle?: string;
  authorName?: string;
}) {
  const message = encodeURIComponent(
    `Hello Astralink Publishing team${authorName ? `, this is ${authorName}` : ''}${bookTitle ? ` regarding "${bookTitle}"` : ''}.`,
  );
  return (
    <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-0.5">
        <div className="text-[14px] font-semibold text-[var(--ds-text)]">
          Astralink Publishing Desk
        </div>
        <p className="text-[12px] text-[var(--ds-text-muted)]">
          Jaipur, Rajasthan · +91 93514 82475 · astralinkpublishing@gmail.com
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={`https://wa.me/919351482475?text=${message}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-medium text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]"
        >
          WhatsApp
        </a>
        <a
          href="mailto:astralinkpublishing@gmail.com"
          className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-medium text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]"
        >
          Email
        </a>
      </div>
    </div>
  );
}
