import { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Link2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import { Button, Input, Section, Status } from '../../../design-system';
import type { StatusTone } from '../../../design-system';
import { updateAuthorActivation } from '../commercialStore';
import {
  ACCOUNT_CAPABILITY_LABELS,
  ACTIVATION_STATE_LABELS,
  REGISTRATION_SOURCE_LABELS,
} from '../types';
import type { ActivationState, CommercialState } from '../types';
import type { AuthorActivationStateV1 } from '../../../backend/contracts';
import { useAuthorIdentityBackend } from '../useAuthorIdentityBackend';

function backendStatusLabel(status: AuthorActivationStateV1): string {
  switch (status) {
    case 'not_invited':
      return 'Not invited';
    case 'invitation_sent':
      return 'Invitation sent';
    case 'account_linked':
      return 'Account linked';
    case 'author_workspace_active':
      return 'Active';
    case 'suspended':
      return 'Suspended';
    case 'revoked':
      return 'Revoked';
  }
}

function statusTone(status: ActivationState | AuthorActivationStateV1): StatusTone {
  switch (status) {
    case 'author_workspace_active':
      return 'success';
    case 'account_linked':
    case 'invitation_sent':
    case 'verification_pending':
      return 'info';
    case 'suspended':
      return 'warning';
    case 'revoked':
      return 'danger';
    default:
      return 'neutral';
  }
}

export interface AuthorAccountActivationPanelProps {
  authorId: string;
  authorEmail: string;
  authorPhone?: string;
  commercial: CommercialState;
  previewMode: boolean;
  onCommercialChange: (next: CommercialState) => void;
  getBearerToken?: () => Promise<string | null>;
}

export default function AuthorAccountActivationPanel({
  authorId,
  authorEmail,
  authorPhone: _authorPhone = '',
  commercial,
  previewMode,
  onCommercialChange,
  getBearerToken,
}: AuthorAccountActivationPanelProps) {
  const [firebaseUidInput, setFirebaseUidInput] = useState('');
  const [paymentRefInput, setPaymentRefInput] = useState('');
  const [inviteEmailInput, setInviteEmailInput] = useState<string | null>(null);
  const [inviteExpiryHours, setInviteExpiryHours] = useState('72');
  const [actionReason, setActionReason] = useState('');
  const [error, setError] = useState('');

  const backend = useAuthorIdentityBackend({
    enabled: !previewMode,
    authorId,
    getBearerToken,
  });

  // =========================================================================
  // CONNECTED MODE — Server-authoritative Fast Track 1C Central Identity
  // =========================================================================
  if (!previewMode) {
    if (!backend.isConnected) {
      return (
        <Section title="Account & access">
          <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-4 text-[13px] text-[var(--ds-text-muted)]">
            Author account management is unavailable. Check the connection or contact your administrator.
          </div>
        </Section>
      );
    }

    const overview = backend.overview;
    const invitationEmail = inviteEmailInput ?? (overview?.authorEmail || authorEmail);
    const account = overview?.account ?? null;
    const latestInvite = overview?.latestInvitation ?? null;
    const state: AuthorActivationStateV1 = overview?.activationState ?? 'not_invited';
    const currentRevision = account?.revision ?? 1;
    const hasVerifiedProof = Boolean(
      account?.firebaseUid && account.identityProofMethod && account.identityProofMethod !== 'none',
    );
    const displayError = error || backend.error;

    const handleIssueInvite = async () => {
      setError('');
      const hours = Number(inviteExpiryHours) || 72;
      await backend.issueInvitation({
        invitedEmail: invitationEmail.trim() || undefined,
        expiresInHours: hours,
      });
    };

    const handleRevokeInvite = async () => {
      if (!latestInvite || latestInvite.status !== 'pending') return;
      if (actionReason.trim().length < 3) {
        setError('Enter a reason (at least 3 characters) to cancel the invitation.');
        return;
      }
      setError('');
      await backend.revokeInvitation(latestInvite.id, actionReason.trim());
      setActionReason('');
    };

    const handleActivate = async () => {
      setError('');
      await backend.activateWorkspace({
        expectedRevision: currentRevision,
        paymentReference: paymentRefInput.trim() || undefined,
        paymentArrangementNote: actionReason.trim() || undefined,
        reason: actionReason.trim() || 'Authorized portal access activation',
      });
      setActionReason('');
    };

    const handleSuspend = async () => {
      if (actionReason.trim().length < 3) {
        setError('Enter a suspension reason.');
        return;
      }
      setError('');
      await backend.suspendWorkspace({
        expectedRevision: currentRevision,
        reason: actionReason.trim(),
      });
      setActionReason('');
    };

    const handleRevoke = async () => {
      if (actionReason.trim().length < 3) {
        setError('Enter a revocation reason.');
        return;
      }
      setError('');
      await backend.revokeWorkspace({
        expectedRevision: currentRevision,
        reason: actionReason.trim(),
      });
      setActionReason('');
    };

    const handleReactivate = async () => {
      if (actionReason.trim().length < 3) {
        setError('Enter a reactivation reason.');
        return;
      }
      setError('');
      await backend.reactivateWorkspace({
        expectedRevision: currentRevision,
        paymentReference: paymentRefInput.trim() || undefined,
        reason: actionReason.trim(),
      });
      setActionReason('');
    };

    const formatPaymentStatus = (raw?: string | null): string => {
      switch (raw) {
        case 'verified':
        case 'settled':
        case 'paid':
          return 'Settled';
        case 'zero_due_test_settled':
          return 'Test settlement verified';
        case 'partially_paid':
          return 'Partially paid';
        case 'offline_approved':
          return 'Offline arrangement approved';
        case 'pending':
        case undefined:
        case null:
          return 'Pending';
        default:
          return raw.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
      }
    };

    const formatAuditAction = (action: string): string => {
      const map: Record<string, string> = {
        'author_invitation.issued': 'Portal invitation sent',
        'author_invitation.accepted': 'Portal invitation accepted by author',
        'author_invitation.revoked': 'Portal invitation cancelled',
        'author_account.activated': 'Author Portal access activated',
        'author_account.suspended': 'Author Portal access paused',
        'author_account.revoked': 'Author Portal access revoked',
        'author_account.reactivated': 'Author Portal access restored',
        'author_profile.unlocked_on_agreement_execution': 'Profile unlocked after agreement execution',
        'author_profile.updated_by_author': 'Profile updated by author',
        'author_profile.updated_by_admin': 'Profile updated by Admin',
        'author_profile.bank_verified': 'Bank details verified by Admin',
        'author_profile.bank_verification_invalidated': 'Bank verification cleared',
        'author_profile.our_authors_enabled': 'Published to Main Website · Our Authors',
        'author_profile.our_authors_disabled': 'Hidden from Main Website · Our Authors',
      };
      return (
        map[action] ??
        action
          .replace(/^[^.]+\./, '')
          .replace(/_/g, ' ')
          .replace(/^\w/, (c) => c.toUpperCase())
      );
    };

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-[var(--ds-text)]">
              Portal Sign-in &amp; Access Status
            </span>
            <Status tone={statusTone(state)} label={backendStatusLabel(state)} />
          </div>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<RefreshCw className="size-3.5" />}
            onClick={() => void backend.refresh()}
            disabled={backend.loading || backend.submitting}
          >
            Refresh
          </Button>
        </div>

        {displayError && (
          <p className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] text-[var(--ds-danger-text)]">
            {displayError}
          </p>
        )}

        {!overview || overview.authorId !== authorId ? (
          <p className="text-[13px] text-[var(--ds-text-muted)]">
            {backend.loading
              ? 'Loading portal access details…'
              : 'No separate portal sign-in link found for this author yet.'}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
                <p className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                  Portal Sign-in
                </p>
                <p className="mt-1 text-[13px] font-semibold text-[var(--ds-text)]">
                  {hasVerifiedProof ? 'Connected' : 'Not linked yet'}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[var(--ds-text-muted)]">
                  {overview.authorEmail || 'Email not linked'}
                </p>
              </div>

              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
                <p className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                  Payment Status
                </p>
                <p className="mt-1 text-[13px] font-semibold text-[var(--ds-text)]">
                  {formatPaymentStatus(account?.paymentStatus)}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--ds-text-muted)]">
                  {account?.paymentPrerequisiteMode === 'online_verified_required'
                    ? 'Online verification'
                    : account
                      ? 'Flexible schedule'
                      : 'Awaiting account link'}
                </p>
              </div>

              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
                <p className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                  Record Sync
                </p>
                <p className="mt-1 text-[13px] font-semibold text-[var(--ds-text)]">
                  {overview?.consistency.consistent ? 'Synced' : 'Needs review'}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--ds-text-muted)]">
                  Admin &amp; Author Portal
                </p>
              </div>
            </div>

            {!hasVerifiedProof && (
              <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-[var(--ds-text)]">
                    Send Author Portal Invitation
                  </p>
                  {latestInvite && (
                    <Status
                      tone={latestInvite.status === 'pending' ? 'info' : 'neutral'}
                      label={latestInvite.status === 'pending' ? 'Invite sent' : latestInvite.status}
                    />
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Input
                      label="Author email"
                      value={invitationEmail}
                      onChange={(e) => setInviteEmailInput(e.target.value)}
                      placeholder="author@example.com"
                    />
                  </div>
                  <Input
                    label="Valid for (hours)"
                    type="number"
                    min={1}
                    max={336}
                    value={inviteExpiryHours}
                    onChange={(e) => setInviteExpiryHours(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    leadingIcon={<KeyRound className="size-3.5" />}
                    onClick={() => void handleIssueInvite()}
                    disabled={backend.submitting || backend.loading}
                  >
                    Generate invite code
                  </Button>
                  {latestInvite?.status === 'pending' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleRevokeInvite()}
                      disabled={backend.submitting || backend.loading}
                    >
                      Cancel invite
                    </Button>
                  )}
                </div>

                {backend.lastIssuedInvite && latestInvite?.status === 'pending' && latestInvite.id === backend.lastIssuedInvite.invitationId && (
                  <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3 text-[12px]">
                    <p className="font-medium text-[var(--ds-text)]">
                      Share privately with the author (My Account → Link an author invitation):
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[var(--ds-text-muted)]">
                      ID: {backend.lastIssuedInvite.invitationId}
                    </p>
                    <p className="mt-0.5 break-all font-mono text-[11px] text-[var(--ds-text)]">
                      Code: {backend.lastIssuedInvite.token}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
              <p className="text-[13px] font-semibold text-[var(--ds-text)]">
                Access Controls
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Reason / note (required for pause, revoke, or manual activation)"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="e.g. Offline payment confirmed or author requested pause"
                />
                <Input
                  label="Payment reference (optional)"
                  value={paymentRefInput}
                  onChange={(e) => setPaymentRefInput(e.target.value)}
                  placeholder="UTR / receipt number if applicable"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {hasVerifiedProof && state === 'account_linked' && (
                  <Button
                    size="sm"
                    variant="primary"
                    leadingIcon={<ShieldCheck className="size-3.5" />}
                    onClick={() => void handleActivate()}
                    disabled={backend.submitting || backend.loading}
                  >
                    Activate Portal Access
                  </Button>
                )}
                {state === 'author_workspace_active' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<ShieldAlert className="size-3.5" />}
                    onClick={() => void handleSuspend()}
                    disabled={backend.submitting || backend.loading}
                  >
                    Pause Access
                  </Button>
                )}
                {(state === 'author_workspace_active' ||
                  state === 'suspended' ||
                  state === 'account_linked') && (
                  <Button
                    size="sm"
                    variant="destructive"
                    leadingIcon={<UserX className="size-3.5" />}
                    onClick={() => void handleRevoke()}
                    disabled={backend.submitting || backend.loading}
                  >
                    Revoke Access
                  </Button>
                )}
                {(state === 'suspended' || state === 'revoked') && (
                  <Button
                    size="sm"
                    variant="primary"
                    leadingIcon={<RotateCcw className="size-3.5" />}
                    onClick={() => void handleReactivate()}
                    disabled={backend.submitting || backend.loading}
                  >
                    Restore Access
                  </Button>
                )}
              </div>
            </div>

            {backend.auditEvents.length > 0 && (
              <details className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-muted)] px-3.5 py-2.5">
                <summary className="cursor-pointer text-[12px] font-medium text-[var(--ds-slate)]">
                  Recent activity ({backend.auditEvents.length})
                </summary>
                <ul className="mt-2 divide-y divide-[var(--ds-border-subtle)] text-[12px]">
                  {backend.auditEvents.slice(0, 10).map((ev) => (
                    <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-medium text-[var(--ds-text)]">
                          {formatAuditAction(ev.action)}
                        </span>
                        {typeof ev.metadata?.reason === 'string' && ev.metadata.reason && (
                          <span className="ml-2 text-[var(--ds-text-muted)]">
                            — {ev.metadata.reason}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                        {ev.occurredAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // PREVIEW MODE — Synthetic local commercial state (preserved intact)
  // =========================================================================
  const account = commercial.accounts.find((a) => a.authorId === authorId);
  const status: ActivationState = account?.activationState ?? 'not_invited';
  const today = new Date().toISOString().slice(0, 10);

  const runPreviewUpdate = (nextState: ActivationState, uid?: string | null) => {
    if (!account) {
      setError('No preview account record exists for this author yet.');
      return;
    }
    setError('');
    try {
      onCommercialChange(
        updateAuthorActivation(commercial, account.id, nextState, today, uid, { mode: 'preview' }),
      );
      if (uid !== undefined) setFirebaseUidInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update preview account.');
    }
  };

  return (
    <div className="space-y-4">
      <Section
        title="Author account & access"
        action={<Status tone={statusTone(status)} label={ACTIVATION_STATE_LABELS[status]} />}
      >
        {error && (
          <p className="mb-3 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] text-[var(--ds-danger-text)]">
            {error}
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ds-text-muted)]">
              Registration source
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[var(--ds-text)]">
              {account ? REGISTRATION_SOURCE_LABELS[account.registrationSource] : 'Not registered'}
            </p>
          </div>
          <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ds-text-muted)]">
              Sign-in account ID
            </p>
            <p className="mt-1 truncate font-mono text-[12px] font-medium text-[var(--ds-text)]">
              {account?.firebaseUid ?? 'Not linked'}
            </p>
          </div>
          <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ds-text-muted)]">
              Customer account
            </p>
            <p className="mt-1 truncate font-mono text-[12px] font-medium text-[var(--ds-text)]">
              {account?.medusaCustomerId ?? 'Not linked'}
            </p>
          </div>
          <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-muted)] p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--ds-text-muted)]">
              Capabilities
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {(account?.capabilities ?? ['registered_member']).map((cap) => (
                <Status
                  key={cap}
                  tone={cap === 'approved_author' || cap === 'customer_and_author' ? 'info' : 'neutral'}
                  label={ACCOUNT_CAPABILITY_LABELS[cap]}
                  showIcon={false}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(status === 'not_invited' || status === 'invitation_sent') && (
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<UserCheck className="size-3.5" />}
              onClick={() => runPreviewUpdate('invitation_sent')}
              disabled={!account}
            >
              {status === 'invitation_sent' ? 'Resend invite' : 'Send invite'}
            </Button>
          )}
          {status === 'account_linked' && (
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<CheckCircle2 className="size-3.5" />}
              onClick={() => runPreviewUpdate('author_workspace_active')}
              disabled={!account}
            >
              Activate workspace
            </Button>
          )}
          {status === 'author_workspace_active' && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<ShieldAlert className="size-3.5" />}
              onClick={() => runPreviewUpdate('suspended')}
              disabled={!account}
            >
              Suspend
            </Button>
          )}
          {status === 'suspended' && (
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<RotateCcw className="size-3.5" />}
              onClick={() => runPreviewUpdate('author_workspace_active')}
              disabled={!account}
            >
              Reactivate
            </Button>
          )}
        </div>

        <div className="mt-4 grid gap-3 border-t border-[var(--ds-border)] pt-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Preview Sign-in account ID"
              value={firebaseUidInput}
              onChange={(e) => setFirebaseUidInput(e.target.value)}
              placeholder="uid_..."
            />
          </div>
          <div className="flex items-end">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Link2 className="size-3.5" />}
              onClick={() => runPreviewUpdate('account_linked', firebaseUidInput)}
              disabled={!account || !firebaseUidInput.trim()}
              className="w-full"
            >
              Link account
            </Button>
          </div>
        </div>
      </Section>
    </div>
  );
}
