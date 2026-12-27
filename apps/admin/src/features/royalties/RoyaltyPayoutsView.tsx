import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Landmark,
  Wallet,
} from 'lucide-react';
import { money } from '../../domain/workspace';
import {
  CHANNEL_DISPLAY_NAMES,
  formatPeriodLabel,
  settleAuthorRoyaltyBatch,
} from './royaltyModel';
import type {
  RoyaltyState,
  SettlementBatch,
  Statement,
} from './royaltyModel';
import type { AuthorRef } from '../projects/projectModel';
import type { Author } from '../authors/crmModel';
import {
  bankVerificationLabel,
  hasBankDetailsProvided,
  maskAccountNumber,
  resolveBankVerificationStatus,
} from '../authors/authorProfileModel';
import {
  downloadBatchSettlementVoucherPdf,
  downloadStatementVoucherFromRecord,
} from './royaltyVoucherPdf';
import { Button, Dialog, EmptyState, Input, Section, Status, Table } from '@/design-system';
import type { StatusTone, TableColumn } from '@/design-system';

export interface RoyaltyPayoutsViewProps {
  state: RoyaltyState;
  authors: Array<AuthorRef & Partial<Author>>;
  focusedAuthorId?: string;
  defaultActor?: string;
  onChange: (next: RoyaltyState) => void | Promise<void>;
  onOpenStatement: (statementId: string) => void;
  onOpenAuthor?: (authorId: string) => void;
}

interface AuthorPendingGroup {
  authorId: string;
  authorName: string;
  author: (AuthorRef & Partial<Author>) | null;
  statements: Statement[];
  totalPending: number;
  bankStatus: ReturnType<typeof resolveBankVerificationStatus>;
  bankSummary: string;
  bankVerified: boolean;
}

function bankStatusTone(
  status: ReturnType<typeof resolveBankVerificationStatus>,
): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'reverification_required') return 'danger';
  if (status === 'pending_verification') return 'warning';
  return 'neutral';
}

function buildCanonicalBankSummary(author: (AuthorRef & Partial<Author>) | null): string {
  if (!author) return 'Author profile not found';
  const bd = author.bankDetails;
  if (bd?.accountNumber) {
    const bank = bd.bankName ? `${bd.bankName} · ` : '';
    return `${bank}${maskAccountNumber(bd.accountNumber)}${bd.ifscCode ? ` (${bd.ifscCode})` : ''}`;
  }
  if (bd?.upiId) {
    return `UPI: ${bd.upiId}`;
  }
  if (author.payoutInfo) {
    return author.payoutInfo;
  }
  return 'Bank details not provided';
}

export default function RoyaltyPayoutsView({
  state,
  authors,
  focusedAuthorId,
  defaultActor = 'Admin',
  onChange,
  onOpenStatement,
  onOpenAuthor,
}: RoyaltyPayoutsViewProps) {
  const [activeAuthorId, setActiveAuthorId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [utrReference, setUtrReference] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastSettledBatch, setLastSettledBatch] = useState<SettlementBatch | null>(null);

  const pendingGroups = useMemo<AuthorPendingGroup[]>(() => {
    const byAuthor = new Map<string, Statement[]>();
    for (const st of state.statements) {
      if (st.publishedToAuthor !== true || st.status === 'Paid' || st.amount <= 0) continue;
      const list = byAuthor.get(st.authorId) ?? [];
      list.push(st);
      byAuthor.set(st.authorId, list);
    }

    return Array.from(byAuthor.entries())
      .map(([authorId, statements]) => {
        const author = authors.find((a) => a.id === authorId) ?? null;
        const bankStatus = author ? resolveBankVerificationStatus(author) : 'not_provided';
        const hasBank = author ? hasBankDetailsProvided(author.bankDetails) : false;
        const bankVerified = bankStatus === 'verified' && hasBank;
        return {
          authorId,
          authorName: author?.name ?? authorId,
          author,
          statements: statements.sort((a, b) => b.period.localeCompare(a.period)),
          totalPending: statements.reduce((sum, s) => sum + s.amount, 0),
          bankStatus,
          bankSummary: buildCanonicalBankSummary(author),
          bankVerified,
        };
      })
      .sort((a, b) => b.totalPending - a.totalPending);
  }, [state.statements, authors]);

  const activeGroup = useMemo(
    () => pendingGroups.find((g) => g.authorId === activeAuthorId) ?? null,
    [pendingGroups, activeAuthorId],
  );

  const selectedStatements = useMemo(() => {
    if (!activeGroup) return [];
    const set = new Set(selectedIds);
    return activeGroup.statements.filter((s) => set.has(s.id));
  }, [activeGroup, selectedIds]);

  const selectedTotal = selectedStatements.reduce((sum, s) => sum + s.amount, 0);

  const settledBatches = useMemo(
    () => [...(state.settlementBatches ?? [])].reverse(),
    [state.settlementBatches],
  );

  const settledStatements = useMemo(
    () =>
      state.statements
        .filter((s) => s.status === 'Paid')
        .sort((a, b) => (b.paymentDate ?? b.period).localeCompare(a.paymentDate ?? a.period)),
    [state.statements],
  );

  const openPayoutModal = (group: AuthorPendingGroup) => {
    setActiveAuthorId(group.authorId);
    setSelectedIds(group.statements.map((s) => s.id));
    setUtrReference('');
    setPaymentDate('');
    setNotes('');
    setConfirmed(false);
    setError('');
  };

  const toggleStatementSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleRecordBatchPayout = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const outcome = settleAuthorRoyaltyBatch(
        state,
        {
          authorId: activeGroup.authorId,
          authorName: activeGroup.authorName,
          statementIds: selectedIds,
          utrReference,
          paymentDate,
          confirmed,
          bankVerified: activeGroup.bankVerified,
          bankSummary: activeGroup.bankSummary,
          notes,
          actor: defaultActor,
        },
        new Date().toISOString(),
      );
      await onChange(outcome.state);
      setLastSettledBatch(outcome.batch);
      setNotice(
        `Recorded ${money(outcome.batch.totalAmount)} settlement for ${activeGroup.authorName} (UTR: ${outcome.batch.utrReference}).`,
      );
      setActiveAuthorId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record royalty settlement.');
    } finally {
      setSaving(false);
    }
  };

  const settledColumns: TableColumn<Statement>[] = [
    {
      key: 'book',
      header: 'Author & Book',
      render: (s) => {
        const authorName = authors.find((a) => a.id === s.authorId)?.name ?? s.authorId;
        return (
          <button
            type="button"
            onClick={() => onOpenStatement(s.id)}
            className="group text-left focus-visible:outline-none focus-visible:underline"
          >
            <div className="font-semibold text-[#0A2A66] group-hover:underline">{s.title}</div>
            <div className="text-[12px] text-[var(--ds-text-muted)]">
              {authorName} · {formatPeriodLabel(s.period)} ·{' '}
              {CHANNEL_DISPLAY_NAMES[s.channel] ?? s.channel}
            </div>
          </button>
        );
      },
    },
    {
      key: 'utr',
      header: 'Payment Date & UTR',
      render: (s) => (
        <div className="space-y-0.5 tabular-nums">
          <div className="font-mono text-[12px] font-medium text-[var(--ds-text)]">
            {s.utrReference || 'Recorded'}
          </div>
          <div className="text-[11.5px] text-[var(--ds-text-muted)]">
            {s.paymentDate || s.at.slice(0, 10)}
            {s.settlementBatchId ? ` · ${s.settlementBatchId}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Settled Amount',
      numeric: true,
      render: (s) => <strong className="tabular-nums">{money(s.amount)}</strong>,
    },
    {
      key: 'voucher',
      header: 'Voucher',
      align: 'right',
      render: (s) => {
        const authorName = authors.find((a) => a.id === s.authorId)?.name ?? s.authorId;
        return (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            leadingIcon={<FileText className="size-3.5" />}
            onClick={() => void downloadStatementVoucherFromRecord(s, authorName)}
          >
            Voucher
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] px-4 py-3 text-[13px] text-[var(--ds-success-text)]"
        >
          <span>{notice}</span>
          {lastSettledBatch && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<FileText className="size-3.5" />}
              onClick={() => void downloadBatchSettlementVoucherPdf(lastSettledBatch)}
            >
              Download settlement voucher
            </Button>
          )}
        </div>
      )}

      {/* Pending Author-Wise Royalties */}
      <Section
        title="Pending author payouts"
        description="Check the bank details on the author’s profile before recording a payment."
        icon={<Wallet className="size-5" aria-hidden="true" />}
      >
        {pendingGroups.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="size-4" />}
            title="No pending royalty payouts"
            description="Only shared statements with an unpaid balance appear here."
          />
        ) : (
          <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
            {pendingGroups.map((group) => (
              <div
                key={group.authorId}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[14.5px] font-semibold text-[var(--ds-text)]">
                      {group.authorName}
                    </strong>
                    <span className="text-[12px] text-[var(--ds-text-muted)]">
                      {group.authorId}
                    </span>
                    <Status
                      tone={bankStatusTone(group.bankStatus)}
                      label={bankVerificationLabel(group.bankStatus)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--ds-text-muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Landmark className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-mono text-[12px]">{group.bankSummary}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {group.statements.length} pending{' '}
                      {group.statements.length === 1 ? 'statement' : 'statements'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                  <div className="text-right">
                    <div className="text-[18px] font-bold tabular-nums text-[#CE6C2F]">
                      {money(group.totalPending)}
                    </div>
                    <div className="text-[11px] text-[var(--ds-text-muted)]">Outstanding due</div>
                  </div>
                  {!group.bankVerified && (
                    <a
                      href={`#/authors/${encodeURIComponent(group.authorId)}`}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-medium text-[#0A2A66] hover:bg-[var(--ds-surface-hover)] whitespace-nowrap"
                    >
                      Verify bank <ExternalLink className="size-3.5" />
                    </a>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => openPayoutModal(group)}
                  >
                    Record payment
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* Consolidated Batch Vouchers (when present) */}
      {settledBatches.length > 0 && (
        <Section
          title="Consolidated payout batches"
          description="Payments by author, with statements and UTRs."
        >
          <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
            {settledBatches.map((batch) => (
              <div
                key={batch.id}
                className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[14px] font-semibold text-[var(--ds-text)]">
                      {batch.authorName}
                    </strong>
                    <span className="font-mono text-[12px] text-[#0A2A66]">{batch.id}</span>
                    <Status tone="success" label="Paid" />
                  </div>
                  <div className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
                    Payment date: {batch.paymentDate} · UTR:{' '}
                    <span className="font-mono text-[var(--ds-text)]">{batch.utrReference}</span> ·{' '}
                    {batch.allocations.length}{' '}
                    {batch.allocations.length === 1 ? 'statement' : 'statements'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <strong className="text-[16px] font-bold tabular-nums text-[var(--ds-text)]">
                    {money(batch.totalAmount)}
                  </strong>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leadingIcon={<FileText className="size-3.5" />}
                    onClick={() => void downloadBatchSettlementVoucherPdf(batch)}
                  >
                    Settlement voucher
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Individual Settled Statements History */}
      <Section
        title="Settlement history"
        description="Completed royalty payments with UTR references and printable payment vouchers."
      >
        {settledStatements.length === 0 ? (
          <EmptyState
            title="No completed settlements yet"
            description="Record a manual payment with a verified UTR reference to see completed settlements here."
          />
        ) : (
          <Table
            columns={settledColumns}
            rows={settledStatements}
            rowKey={(s) => s.id}
            caption="Settled royalty statements"
          />
        )}
      </Section>

      {/* Verified Payout Accounts (Synced Live from Admin Authors Bank Verification) */}
      <Section
        title="Verified payout accounts"
        description="Authors with verified bank or UPI details ready for royalty settlements."
      >
        {(() => {
          const verifiedAuthors = authors
            .filter(
              (a) =>
                resolveBankVerificationStatus(a) === 'verified' &&
                hasBankDetailsProvided(a.bankDetails),
            )
            .sort((a, b) => {
              if (focusedAuthorId && a.id === focusedAuthorId) return -1;
              if (focusedAuthorId && b.id === focusedAuthorId) return 1;
              return a.name.localeCompare(b.name);
            });

          if (verifiedAuthors.length === 0) {
            return (
              <p className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-3 text-[13px] text-[var(--ds-text-muted)]">
                No verified author payout accounts yet. Verify bank details in Authors to make an author payout-ready here.
              </p>
            );
          }

          return (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {verifiedAuthors.map((author) => {
                const isFocused = focusedAuthorId === author.id;
                const pendingGroup = pendingGroups.find((g) => g.authorId === author.id);
                const pendingAmt = pendingGroup?.totalPending ?? 0;
                return (
                  <div
                    key={author.id}
                    className={`flex flex-col justify-between gap-3 rounded-[var(--radius-control-lg)] border p-4 transition-colors ${
                      isFocused
                        ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)]/35 ring-1 ring-[var(--ds-navy)]/30'
                        : 'border-[var(--ds-border)] bg-[var(--ds-surface)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-[14px] text-[var(--ds-text)]">
                            {author.name}
                          </strong>
                          <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                            {author.id}
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] text-[var(--ds-slate)]">
                          {buildCanonicalBankSummary(author)}
                        </p>
                      </div>
                      <Status tone="success" label="Bank Verified" />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-2.5 text-[12px]">
                      <span className="text-[var(--ds-slate)]">
                        Pending:{' '}
                        <strong className="tabular-nums text-[var(--ds-text)]">
                          {money(pendingAmt)}
                        </strong>
                      </span>
                      <div className="flex items-center gap-2">
                        {onOpenAuthor && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onOpenAuthor(author.id)}
                          >
                            Author Profile
                          </Button>
                        )}
                        {pendingGroup && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => openPayoutModal(pendingGroup)}
                          >
                            Settle ({money(pendingAmt)})
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </Section>

      {/* Append-Only Settlement & Reversal Audit Log */}
      {state.events.length > 0 && (
        <Section
          title="Settlement & reversal log"
          description="Payment and reversal history."
          collapsible
          defaultOpen={false}
        >
          <ol className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4">
            {[...state.events].reverse().map((evt) => (
              <li key={evt.id} className="py-3 text-[12.5px]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="text-[var(--ds-text)] tabular-nums">
                    {evt.action === 'settled' ? 'Payout recorded' : 'Settlement reversed'} ·{' '}
                    {money(evt.amount)}
                  </strong>
                  <span className="text-[11.5px] tabular-nums text-[var(--ds-text-muted)]">
                    {evt.paymentDate || evt.at.slice(0, 10)}
                  </span>
                </div>
                <div className="mt-0.5 text-[var(--ds-text-muted)]">
                  Statement {evt.statementId} · Ref:{' '}
                  <code className="font-mono text-[11.5px]">{evt.reference}</code>
                  {evt.reason ? ` · ${evt.reason}` : ''}
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {/* Manual Payout Recording Dialog (Single or Consolidated Author Settlement) */}
      <Dialog
        open={Boolean(activeGroup)}
        onOpenChange={(open) => {
          if (!open) setActiveAuthorId(null);
        }}
        title={
          activeGroup ? `Record Royalty Payout · ${activeGroup.authorName}` : 'Record Royalty Payout'
        }
        description="Manual payout recording only. Complete the bank or UPI transfer externally first, then enter the verified UTR reference below."
        maxWidth="lg"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setActiveAuthorId(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="consolidated-payout-form"
              variant="primary"
              loading={saving}
              loadingLabel="Recording…"
              disabled={!activeGroup?.bankVerified || selectedIds.length === 0 || !confirmed || !utrReference.trim() || !paymentDate}
              leadingIcon={<CheckCircle2 className="size-4" />}
            >
              Confirm &amp; Mark Paid ({money(selectedTotal)})
            </Button>
          </>
        }
      >
        {activeGroup && (
          <form
            id="consolidated-payout-form"
            onSubmit={handleRecordBatchPayout}
            className="space-y-4"
          >
            {/* Canonical Bank Verification Readout */}
            <div
              className={`rounded-[var(--radius-control-lg)] border px-4 py-3 text-[12.5px] ${
                activeGroup.bankVerified
                  ? 'border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]'
                  : 'border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Author bank details ({bankVerificationLabel(activeGroup.bankStatus)})
                </span>
                {!activeGroup.bankVerified && (
                  <a
                    href={`#/authors/${encodeURIComponent(activeGroup.authorId)}`}
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    Open Author Profile <ExternalLink className="size-3.5" />
                  </a>
                )}
              </div>
              <div className="mt-1 font-mono text-[12px]">{activeGroup.bankSummary}</div>
              {!activeGroup.bankVerified && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[12px]">
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Bank details must be verified in the Author Profile before recording a payout.
                  </span>
                </p>
              )}
            </div>

            {/* Statement Allocations Checkboxes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ds-slate)]">
                <span>Select pending statements included in this transfer</span>
                <span className="tabular-nums text-[#0A2A66]">
                  {selectedIds.length} of {activeGroup.statements.length} selected ·{' '}
                  {money(selectedTotal)}
                </span>
              </div>
              <div className="max-h-52 divide-y divide-[var(--ds-border-subtle)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--ds-border)]">
                {activeGroup.statements.map((st) => {
                  const checked = selectedIds.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px] hover:bg-[var(--ds-surface-hover)]"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          className="size-4 accent-[#0A2A66]"
                          checked={checked}
                          onChange={() => toggleStatementSelection(st.id)}
                        />
                        <span className="min-w-0">
                          <strong className="block truncate text-[var(--ds-text)]">
                            {st.title}
                          </strong>
                          <span className="text-[11.5px] text-[var(--ds-text-muted)]">
                            {st.id} · {formatPeriodLabel(st.period)} ·{' '}
                            {CHANNEL_DISPLAY_NAMES[st.channel] ?? st.channel}
                          </span>
                        </span>
                      </span>
                      <strong className="shrink-0 tabular-nums text-[var(--ds-text)]">
                        {money(st.amount)}
                      </strong>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* UTR, Payment Date & Notes */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="UTR / Bank / UPI reference"
                required
                maxLength={120}
                value={utrReference}
                onChange={(e) => setUtrReference(e.target.value)}
                placeholder="e.g. UTR53418920341"
              />
              <Input
                label="Payment date"
                required
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </div>

            <Input
              label="Settlement note (optional)"
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional payout remark"
            />

            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--ds-text)]">
              <input
                type="checkbox"
                className="size-4 accent-[#0A2A66]"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>
                I confirm that {money(selectedTotal)} has been transferred to {activeGroup.authorName}&apos;s verified payout account.
              </span>
            </label>

            {error && (
              <p
                role="alert"
                className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] font-medium text-[var(--ds-danger-text)]"
              >
                {error}
              </p>
            )}
          </form>
        )}
      </Dialog>
    </div>
  );
}
