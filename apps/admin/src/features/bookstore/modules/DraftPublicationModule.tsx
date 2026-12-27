import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  GitCommitHorizontal,
  Lock,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Status as DsStatus,
} from '../../../design-system';
import type { StatusTone } from '../../../design-system';
import {
  ALLOWED_PUBLICATION_TRANSITIONS,
  evaluatePublicationReadiness,
  formatDateTimeShort,
  formatInr,
  getPermissionsForRole,
} from '../bookstoreStore';
import { BookCoverArt } from '../components/BookCoverArt';
import type { ActionResult, BookstoreState, PublicationState, StoreBook } from '../types';

const stateTone: Record<PublicationState, StatusTone> = {
  Draft: 'neutral',
  'In Review': 'warning',
  Approved: 'info',
  Published: 'success',
  Withdrawn: 'danger',
  Archived: 'neutral',
};

const ALL_STATES: PublicationState[] = [
  'Draft',
  'In Review',
  'Approved',
  'Published',
  'Withdrawn',
  'Archived',
];

export default function DraftPublicationModule({
  state,
  initialRecordId,
  loading,
  onTransition,
  onSimulateConflict,
  onReconcileConflict,
}: {
  state: BookstoreState;
  initialRecordId: string;
  loading: boolean;
  onTransition: (params: {
    bookId: string;
    targetState: PublicationState;
    expectedRevision: number;
    expectedDigest: string;
    note: string;
  }) => ActionResult<StoreBook>;
  onSimulateConflict: (bookId: string) => void;
  onReconcileConflict: (bookId: string) => void;
}) {
  const perms = getPermissionsForRole(state.role);
  const [stateFilter, setStateFilter] = useState<'all' | PublicationState>('all');
  const [selectedBookId, setSelectedBookId] = useState<string>(
    initialRecordId ||
      state.books.find((b) => b.publicationState === 'In Review' || b.publicationState === 'Approved')
        ?.id ||
      state.books[0]?.id ||
      '',
  );

  // Confirmation modal
  const [pendingTarget, setPendingTarget] = useState<PublicationState | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmDigestAck, setConfirmDigestAck] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (initialRecordId && state.books.some((b) => b.id === initialRecordId)) {
      setSelectedBookId(initialRecordId);
    }
  }, [initialRecordId, state.books]);

  const queueBooks = useMemo(
    () =>
      state.books.filter((b) =>
        stateFilter === 'all' ? true : b.publicationState === stateFilter,
      ),
    [state.books, stateFilter],
  );

  const selectedBook =
    state.books.find((b) => b.id === selectedBookId) ?? queueBooks[0];

  const readiness = useMemo(
    () => (selectedBook ? evaluatePublicationReadiness(selectedBook, state) : []),
    [selectedBook, state],
  );
  const allChecksPassed = readiness.every((c) => c.passed);

  const serverOverrideRev = selectedBook
    ? state.serverRevisionOverrides[selectedBook.id]
    : undefined;
  const hasConflict = Boolean(
    selectedBook && serverOverrideRev && serverOverrideRev !== selectedBook.revision,
  );

  const allowedTransitions = selectedBook
    ? ALLOWED_PUBLICATION_TRANSITIONS[selectedBook.publicationState]
    : [];

  const openConfirmDialog = (target: PublicationState) => {
    setPendingTarget(target);
    setConfirmNote('');
    setConfirmDigestAck(false);
    setActionError('');
  };

  const executeTransition = () => {
    if (!selectedBook || !pendingTarget) return;
    const res = onTransition({
      bookId: selectedBook.id,
      targetState: pendingTarget,
      expectedRevision: selectedBook.revision,
      expectedDigest: selectedBook.digest,
      note: confirmNote,
    });
    if (!res.ok) {
      setActionError(res.message);
      return;
    }
    setPendingTarget(null);
    setActionError('');
  };

  // Exact public allowlist payload preview (excludes private author/royalty fields)
  const exactRevisionPayload = useMemo(() => {
    if (!selectedBook) return null;
    const authors = state.authors
      .filter((a) => selectedBook.authorIds.includes(a.id) && a.publicVisible)
      .map((a) => ({ id: a.id, name: a.name, slug: a.slug }));
    return {
      apiVersion: 'bookstore.v1',
      guardRevision: selectedBook.revision,
      digest: selectedBook.digest,
      book: {
        id: selectedBook.id,
        slug: selectedBook.slug,
        title: selectedBook.title,
        subtitle: selectedBook.subtitle,
        language: selectedBook.language,
        genre: selectedBook.genre,
        publicationState: selectedBook.publicationState,
        authors,
        editions: selectedBook.editions
          .filter((e) => e.active)
          .map((e) => ({
            format: e.format,
            isbn13: e.isbn13,
            sku: e.sku,
            salePriceInr: formatInr(e.salePricePaise),
            medusaVariantId: e.medusaVariantId,
          })),
      },
    };
  }, [selectedBook, state.authors]);

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="EDITORIAL GOVERNANCE & RELEASE CONTROL"
        title="Draft & Publication Control"
        subtitle="Review readiness checklists, inspect exact SHA-256 revision digests, enforce publisher approvals, and resolve concurrent revision conflicts."
        meta={[
          `${state.books.filter((b) => b.publicationState === 'In Review').length} in review`,
          `${state.books.filter((b) => b.publicationState === 'Approved').length} approved`,
          `${state.books.filter((b) => b.publicationState === 'Published').length} published`,
          'Contract: digest + guardRevision',
        ]}
      />

      {/* Permission Notice when user is not Catalogue Publisher */}
      {!perms.canApprovePublication && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-4 py-3 text-[12px] text-[var(--ds-danger-text)]"
        >
          <div className="flex items-center gap-2">
            <Lock size={15} className="shrink-0" />
            <span>
              <strong>Approval controls locked for role "{state.role}".</strong>{' '}
              {perms.canSubmitReview
                ? 'Catalogue Managers can submit Drafts to Review, but only Catalogue Publishers can Approve, Publish, Withdraw, or Archive.'
                : 'Read-Only Viewers cannot trigger publication state transitions.'}
            </span>
          </div>
        </div>
      )}

      {/* State Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setStateFilter('all')}
          className={
            'rounded-[var(--radius-control)] border px-3 py-1.5 text-[12px] font-semibold ' +
            (stateFilter === 'all'
              ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
              : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]')
          }
        >
          All ({state.books.length})
        </button>
        {ALL_STATES.map((st) => {
          const count = state.books.filter((b) => b.publicationState === st).length;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStateFilter(st)}
              className={
                'rounded-[var(--radius-control)] border px-3 py-1.5 text-[12px] font-semibold ' +
                (stateFilter === st
                  ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
                  : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]')
              }
            >
              {st} ({count})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Review Queue */}
        <DsSection
          title={`Publication Queue (${queueBooks.length})`}
          loading={loading}
          className="lg:col-span-4"
          bodyClassName="p-0"
        >
          <div className="divide-y divide-[var(--ds-border-subtle)]">
            {queueBooks.map((book) => {
              const active = selectedBook?.id === book.id;
              const conflict = Boolean(state.serverRevisionOverrides[book.id]);
              return (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => setSelectedBookId(book.id)}
                  className={
                    'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ' +
                    (active
                      ? 'bg-[var(--ds-navy-tint)]'
                      : 'hover:bg-[var(--ds-surface-hover)]')
                  }
                >
                  <BookCoverArt title={book.title} palette={book.coverPalette} size="xs" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[var(--ds-text)]">
                      {book.title}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                      Rev {book.revision} · {book.digest.slice(0, 10)}…
                    </p>
                    {conflict && (
                      <p className="text-[11px] font-semibold text-[var(--ds-danger-text)]">
                        Revision conflict pending
                      </p>
                    )}
                  </div>
                  <DsStatus
                    tone={stateTone[book.publicationState]}
                    label={book.publicationState}
                    inline
                  />
                </button>
              );
            })}
          </div>
        </DsSection>

        {/* Readiness, Exact Revision Preview & Transitions */}
        <div className="space-y-5 lg:col-span-8">
          {selectedBook && (
            <>
              <DsSection
                title={`${selectedBook.title} · Revision ${selectedBook.revision}`}
                description={`Current state: ${selectedBook.publicationState} · Digest: ${selectedBook.digest.slice(0, 24)}…`}
                action={
                  <DsStatus
                    tone={stateTone[selectedBook.publicationState]}
                    label={selectedBook.publicationState}
                  />
                }
              >
                <div className="space-y-4">
                  {/* Revision Conflict Banner */}
                  {hasConflict && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3.5 text-[12px] text-[var(--ds-danger-text)]"
                    >
                      <div className="flex items-start gap-2">
                        <ShieldAlert size={16} className="mt-0.5 shrink-0" />
                        <div>
                          <strong>Stale Revision Conflict Detected</strong>
                          <p>
                            Your open preview is at <code>guardRevision={selectedBook.revision}</code>, but the authoritative record advanced to{' '}
                            <code>revision={serverOverrideRev}</code>. Approval calls will be rejected with HTTP 409 Conflict until you reload the latest revision.
                          </p>
                        </div>
                      </div>
                      <DsButton
                        size="sm"
                        variant="secondary"
                        leadingIcon={<RefreshCw size={13} />}
                        onClick={() => onReconcileConflict(selectedBook.id)}
                      >
                        Reload Latest Revision
                      </DsButton>
                    </div>
                  )}

                  {/* Publication Readiness Checklist */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-[13px] font-bold text-[var(--ds-text)]">
                        Publication Readiness Checklist
                      </h3>
                      <DsStatus
                        tone={allChecksPassed ? 'success' : 'warning'}
                        label={allChecksPassed ? 'All 5 Checks Passed' : 'Action Required'}
                        inline
                      />
                    </div>
                    <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
                      {readiness.map((chk) => (
                        <div
                          key={chk.id}
                          className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                        >
                          <div className="flex items-start gap-2">
                            {chk.passed ? (
                              <CheckCircle2
                                size={15}
                                className="mt-0.5 shrink-0 text-[var(--ds-success-text)]"
                              />
                            ) : (
                              <XCircle
                                size={15}
                                className="mt-0.5 shrink-0 text-[var(--ds-danger-text)]"
                              />
                            )}
                            <div>
                              <p className="font-semibold text-[var(--ds-text)]">{chk.label}</p>
                              <p className="text-[var(--ds-text-muted)]">{chk.detail}</p>
                            </div>
                          </div>
                          <span
                            className={
                              'shrink-0 font-semibold ' +
                              (chk.passed
                                ? 'text-[var(--ds-success-text)]'
                                : 'text-[var(--ds-danger-text)]')
                            }
                          >
                            {chk.passed ? 'Pass' : 'Missing'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Lifecycle Action Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {allowedTransitions.map((target) => {
                        const needsApprover =
                          target === 'Approved' ||
                          target === 'Published' ||
                          target === 'Withdrawn' ||
                          target === 'Archived';
                        const allowedByRole = needsApprover
                          ? perms.canApprovePublication
                          : perms.canSubmitReview;
                        return (
                          <DsButton
                            key={target}
                            size="sm"
                            variant={
                              target === 'Published' || target === 'Approved'
                                ? 'primary'
                                : target === 'Withdrawn'
                                  ? 'destructive'
                                  : 'secondary'
                            }
                            disabled={!allowedByRole}
                            leadingIcon={<FileCheck2 size={13} />}
                            onClick={() => openConfirmDialog(target)}
                          >
                            Transition to {target}
                          </DsButton>
                        );
                      })}
                    </div>

                    <DsButton
                      size="sm"
                      variant="ghost"
                      onClick={() => onSimulateConflict(selectedBook.id)}
                      title="Simulate a concurrent revision update to test 409 conflict guard"
                    >
                      Simulate Stale Conflict
                    </DsButton>
                  </div>

                  {/* Exact Revision Payload Preview */}
                  <div>
                    <h3 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-[var(--ds-slate)]">
                      Exact Public Revision Preview (bookstore.v1 Allowlist)
                    </h3>
                    <pre className="max-h-56 overflow-auto rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[#0F172A] p-3.5 font-mono text-[11px] leading-relaxed text-[#E2E8F0]">
                      {JSON.stringify(exactRevisionPayload, null, 2)}
                    </pre>
                  </div>
                </div>
              </DsSection>

              {/* Dormant Main 30 Approval Review Client Status */}
              <DsSection
                title="Main 30 Approval Review Bridge (Dormant)"
                description="Preserves src/features/catalogue/catalogueApprovalReviewClient.ts exact digest + guardRevision contract."
                action={<DsStatus tone="neutral" label="Dormant in M04 Preview" />}
              >
                <div className="grid grid-cols-1 gap-2 text-[12px] text-[var(--ds-slate)] sm:grid-cols-3">
                  <div>
                    <span className="font-semibold text-[var(--ds-text)]">Endpoint Contract</span>
                    <p className="font-mono text-[11px]">/api/admin/v1/catalogue/feed/preview</p>
                  </div>
                  <div>
                    <span className="font-semibold text-[var(--ds-text)]">Origin Guard</span>
                    <p className="font-mono text-[11px]">http://127.0.0.1:3001 (no redirect)</p>
                  </div>
                  <div>
                    <span className="font-semibold text-[var(--ds-text)]">Approval Payload</span>
                    <p className="font-mono text-[11px]">{'{ digest (64-hex), guardRevision }'}</p>
                  </div>
                </div>
              </DsSection>

              {/* Publication History */}
              <DsSection
                title="Publication History"
                description="Immutable trail of editorial state transitions, verified digests, and publisher notes."
                icon={<GitCommitHorizontal size={18} />}
              >
                <div className="divide-y divide-[var(--ds-border-subtle)]">
                  {state.publicationHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-[12px]"
                    >
                      <div>
                        <p className="font-semibold text-[var(--ds-text)]">
                          {entry.bookTitle}{' '}
                          <span className="font-normal text-[var(--ds-slate)]">
                            ({entry.fromState} → <strong>{entry.toState}</strong> · rev {entry.revision})
                          </span>
                        </p>
                        <p className="text-[var(--ds-text-muted)]">
                          {entry.actor} ({entry.role}) · {entry.note}
                        </p>
                        <p className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                          digest: {entry.digest.slice(0, 28)}…
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                        {formatDateTimeShort(entry.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </DsSection>
            </>
          )}
        </div>
      </div>

      {/* Approval Confirmation Dialog */}
      <DsDialog
        open={Boolean(pendingTarget && selectedBook)}
        onOpenChange={(open) => {
          if (!open) setPendingTarget(null);
        }}
        title={`Confirm Transition to ${pendingTarget ?? ''}`}
        description={
          selectedBook
            ? `Verify exact revision metadata for "${selectedBook.title}" before applying state transition.`
            : ''
        }
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setPendingTarget(null)}>
              Cancel
            </DsButton>
            <DsButton
              variant={pendingTarget === 'Withdrawn' ? 'destructive' : 'primary'}
              disabled={!confirmDigestAck}
              onClick={executeTransition}
            >
              Confirm {pendingTarget}
            </DsButton>
          </>
        }
      >
        {selectedBook && (
          <div className="space-y-3 text-[12px]">
            {actionError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3 text-[var(--ds-danger-text)]"
              >
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}
            <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3 font-mono text-[11px] space-y-1">
              <div>bookId: {selectedBook.id}</div>
              <div>transition: {selectedBook.publicationState} → {pendingTarget}</div>
              <div>guardRevision: {selectedBook.revision}</div>
              <div className="break-all">digest: {selectedBook.digest}</div>
            </div>
            <DsInput
              label="Editorial / Governance Note"
              value={confirmNote}
              onChange={(e) => setConfirmNote(e.target.value)}
              placeholder="Document verification or withdrawal reason…"
            />
            <label className="flex cursor-pointer items-start gap-2 font-semibold text-[var(--ds-text)]">
              <input
                type="checkbox"
                checked={confirmDigestAck}
                onChange={(e) => setConfirmDigestAck(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--ds-navy)]"
              />
              <span>
                I confirm that I inspected exact revision {selectedBook.revision} and verified no private author/royalty data is included.
              </span>
            </label>
          </div>
        )}
      </DsDialog>
    </div>
  );
}
