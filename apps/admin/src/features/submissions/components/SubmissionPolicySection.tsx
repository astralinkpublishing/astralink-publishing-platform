import { ShieldCheck } from 'lucide-react';
import { Section, Status } from '../../../design-system';
import { SUBMISSION_POLICY_CONFIG } from '../types';

export default function SubmissionPolicySection() {
  const policy = SUBMISSION_POLICY_CONFIG;

  return (
    <Section
      id="submission-settings-heading"
      title="Submission policy"
      description="Upload limits, accepted file types, and manual review rules."
      icon={<ShieldCheck size={20} />}
      action={<Status inline tone="info" label="Policy governed" />}
    >
      <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
        <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium text-[var(--ds-text-muted)]">Direct upload limit</dt>
          <dd className="font-semibold text-[var(--ds-text)]">
            {policy.authorMaxUploadLabel}
            <span className="block text-[12px] font-normal text-[var(--ds-text-muted)]">
              Larger files must use an external HTTPS link. Server-side validation is required when
              storage is connected.
            </span>
          </dd>
        </div>

        <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium text-[var(--ds-text-muted)]">Manuscript formats</dt>
          <dd className="text-[var(--ds-text)]">
            {policy.supportedManuscriptFormats.map((f) => f.toUpperCase()).join(', ')}
          </dd>
        </div>

        <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium text-[var(--ds-text-muted)]">External links</dt>
          <dd className="text-[var(--ds-text)]">
            HTTPS only (Google Drive, Dropbox, OneDrive)
            <span className="block text-[12px] text-[var(--ds-text-muted)]">
              Stored as links only and never automatically downloaded.
            </span>
          </dd>
        </div>

        <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium text-[var(--ds-text-muted)]">Profile photo</dt>
          <dd className="text-[var(--ds-text)]">
            Optional ·{' '}
            {policy.supportedProfilePhotoFormats
              .filter((f) => f !== 'jpeg')
              .map((f) => f.toUpperCase())
              .join(', ')}{' '}
            (≤ 20 MB)
          </dd>
        </div>

        <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium text-[var(--ds-text-muted)]">Cover references</dt>
          <dd className="text-[var(--ds-text)]">
            Optional ·{' '}
            {policy.supportedCoverReferenceFormats
              .filter((f) => f !== 'jpeg')
              .map((f) => f.toUpperCase())
              .join(', ')}{' '}
            (≤ 20 MB each) or HTTPS links
            <span className="block text-[12px] text-[var(--ds-text-muted)]">
              Kept separate from final publisher cover proofs.
            </span>
          </dd>
        </div>

        <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
          <dt className="font-medium text-[var(--ds-text-muted)]">Approval rule</dt>
          <dd className="text-[var(--ds-text)]">
            Manual editorial and design approval required. Automation never auto-approves
            manuscripts, covers, or publication.
          </dd>
        </div>
      </dl>
    </Section>
  );
}
