import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { money } from '../../domain/workspace';
import {
  CHANNEL_DISPLAY_NAMES,
  MONTH_OPTIONS,
  authorRoyaltyView,
  buildChannelRoyaltySummary,
  buildMonthlyRoyaltySeries,
  channels,
  formatPeriodLabel,
  markProcessing,
  publishStatementToAuthor,
  reconcileLiveBooksForRoyalties,
  reverseRoyalty,
  royaltyCsv,
  royaltyTotals,
  settleRoyalty,
} from './royaltyModel';
import type {
  RegisteredRoyaltyBook,
  RoyaltyState,
  Statement,
} from './royaltyModel';
import type { AuthorRef, ProjectState } from '../projects/projectModel';
import type { Author } from '../authors/crmModel';
import type { AgreementState } from '../agreements/agreementModel';
import type { OpsState } from '../books/distributionModel';
import type { AuthorEarningsRow } from '../portal/authorPortalModel';
import {
  bankVerificationLabel,
  hasBankDetailsProvided,
  maskAccountNumber,
  resolveBankVerificationStatus,
} from '../authors/authorProfileModel';
import { downloadStatementVoucherFromRecord } from './royaltyVoucherPdf';
import { ConnectedAuthorIdentityAdapter } from '../../backend/repositories';
import { publishingApiUrl } from '../../backend/publishingOperations';
import { hydrateCanonicalAuthor } from '../../firebase/authorPortalStore';
import MonthlyRoyaltyChart from './MonthlyRoyaltyChart';
import { ChannelLabel } from './ChannelBrandMark';
import AuthorMyRoyaltiesView from './AuthorMyRoyaltiesView';
import RoyaltyStatementForm from './RoyaltyStatementForm';
import RoyaltyPayoutsView from './RoyaltyPayoutsView';
import {
  Button,
  Dialog,
  EmptyState,
  Input,
  Section,
  Select,
  Status,
  Table,
} from '@/design-system';
import type { StatusTone, TableColumn } from '@/design-system';

type RoyaltySectionId = 'overview' | 'books-statements' | 'payouts';

export type RoyaltiesWorkspaceProps = {
  state: RoyaltyState;
  projects: ProjectState;
  authors: Array<AuthorRef & Partial<Author>>;
  agreements?: AgreementState;
  ops?: OpsState;
  previewMode?: boolean;
  getBearerToken?: () => Promise<string | null>;
  focusedAuthorId?: string;
  defaultActor?: string;
  onChange: (s: RoyaltyState) => void | Promise<void>;
  onOpenAuthor?: (authorId: string) => void;
  selected: string;
  navigate: (id: string) => void;
};

const PAGE_SIZE = 10;
const nowIso = () => new Date().toISOString();

function royaltyStatusTone(status: Statement['status']): StatusTone {
  if (status === 'Paid') return 'success';
  if (status === 'Processing') return 'info';
  return 'warning';
}

function resolveRoyaltySubmenu(selected: string): RoyaltySectionId | null {
  if (!selected || selected === 'overview' || selected === 'reconciliation') return 'overview';
  if (
    selected === 'books-statements' ||
    selected === 'sales-statements' ||
    selected === 'sales-import' ||
    selected === 'statements-exports'
  ) {
    return 'books-statements';
  }
  if (selected === 'payouts' || selected === 'payout-approvals' || selected === 'settlements') {
    return 'payouts';
  }
  return null;
}

/**
 * Contextual read-only Author Portal Preview reusing the real AuthorMyRoyaltiesView component.
 * Supports Desktop & Mobile layouts, strictly read-only, never impersonates author session.
 */
function AuthorPortalRoyaltyPreviewDialog({
  open,
  onOpenChange,
  initialAuthorId,
  state,
  projects,
  authors,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialAuthorId?: string;
  state: RoyaltyState;
  projects: ProjectState;
  authors: Array<AuthorRef & Partial<Author>>;
}) {
  const [authorId, setAuthorId] = useState(initialAuthorId || authors[0]?.id || '');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');

  const resolvedAuthorId =
    initialAuthorId && authors.some((a) => a.id === initialAuthorId)
      ? initialAuthorId
      : authorId || authors[0]?.id || '';

  const activeAuthorId = authorId || resolvedAuthorId;
  const selectedAuthor = authors.find((a) => a.id === activeAuthorId) ?? authors[0] ?? null;

  const authorBooks = useMemo(
    () =>
      selectedAuthor
        ? projects
            .filter((p) => p.authorId === selectedAuthor.id)
            .map((p) => ({ id: p.id, title: p.title }))
        : [],
    [projects, selectedAuthor],
  );

  // Enforce exact same author-scoped projection used by Author Portal
  const scopedRows = useMemo<AuthorEarningsRow[]>(() => {
    if (!selectedAuthor) return [];
    return authorBooks.flatMap((book) => {
      const safe = authorRoyaltyView(state, selectedAuthor.id, book.id);
      return safe.map((row) => {
        const raw = state.statements.find(
          (s) =>
            s.id === row.id &&
            s.authorId === selectedAuthor.id &&
            s.projectId === book.id &&
            s.publishedToAuthor !== false,
        );
        const lastPaid =
          row.status === 'Paid'
            ? [...state.events]
                .reverse()
                .find((e) => e.statementId === row.id && e.action === 'settled')
            : undefined;
        return {
          id: row.id,
          projectId: book.id,
          bookTitle: row.title || book.title,
          period: row.period,
          channel: row.channel,
          units: row.units,
          amount: row.amount,
          status: row.status,
          paperbackQty: raw?.paperbackQty,
          paperbackRate: raw?.paperbackRate,
          ebookQty: raw?.ebookQty,
          ebookRate: raw?.ebookRate,
          plan: raw?.plan,
          royaltyRateLabel: raw?.royaltyRateLabel,
          contractualRoyaltyTerms: raw?.contractualRoyaltyTerms,
          editionLabel: raw?.editionLabel,
          isbn: raw?.isbn,
          paymentDate:
            row.status === 'Paid'
              ? raw?.paymentDate ?? lastPaid?.paymentDate ?? lastPaid?.at.slice(0, 10)
              : undefined,
          utrReference:
            row.status === 'Paid' ? raw?.utrReference ?? lastPaid?.reference : undefined,
        };
      });
    });
  }, [selectedAuthor, authorBooks, state]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        selectedAuthor
          ? `Author Portal Preview · ${selectedAuthor.name}`
          : 'Author Portal Royalty Preview'
      }
      description="Inspect the exact published royalty ledger visible to this author. Staff-authorized read-only preview."
      maxWidth="lg"
      footer={
        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
          Close preview
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-3">
          <div className="w-full sm:w-72">
            <Select
              label="Preview author"
              value={activeAuthorId}
              onValueChange={setAuthorId}
              options={authors.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` }))}
            />
          </div>

          <div
            className="inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-1"
            role="group"
            aria-label="Preview viewport size"
          >
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                viewport === 'desktop'
                  ? 'bg-[var(--ds-surface)] text-[#0A2A66] shadow-xs'
                  : 'text-[var(--ds-text-muted)] hover:text-[var(--ds-text)]'
              }`}
            >
              <Monitor className="size-3.5" aria-hidden="true" />
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                viewport === 'mobile'
                  ? 'bg-[var(--ds-surface)] text-[#0A2A66] shadow-xs'
                  : 'text-[var(--ds-text-muted)] hover:text-[var(--ds-text)]'
              }`}
            >
              <Smartphone className="size-3.5" aria-hidden="true" />
              Mobile
            </button>
          </div>
        </div>

        <div className="max-h-[68vh] overflow-y-auto pr-1">
          <div
            className={
              viewport === 'mobile'
                ? 'mx-auto max-w-[390px] rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-canvas)] p-4'
                : 'w-full'
            }
          >
            {selectedAuthor ? (
              <AuthorMyRoyaltiesView
                authorName={selectedAuthor.name}
                authorId={selectedAuthor.id}
                statements={scopedRows}
                books={authorBooks}
                readOnlyPreview
              />
            ) : (
              <EmptyState
                title="No authors available"
                description="Author records will appear here once registered."
              />
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Full-width individual Statement Detail view (no split-screen).
 */
function StatementDetailView({
  statement,
  state,
  projects,
  registeredBooks,
  authors,
  defaultActor = 'Admin',
  onChange,
  onBack,
  onOpenAuthorPreview,
}: {
  statement: Statement;
  state: RoyaltyState;
  projects: ProjectState;
  registeredBooks: RegisteredRoyaltyBook[];
  authors: Array<AuthorRef & Partial<Author>>;
  defaultActor?: string;
  onChange: (next: RoyaltyState) => void | Promise<void>;
  onBack: () => void;
  onOpenAuthorPreview: (authorId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [reference, setReference] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const [reverseDialogOpen, setReverseDialogOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const statementAuthor = authors.find((a) => a.id === statement.authorId) ?? null;
  const authorName = statementAuthor?.name ?? statement.authorId;
  const authorBankStatus = statementAuthor
    ? resolveBankVerificationStatus(statementAuthor)
    : 'not_provided';
  const hasBank = statementAuthor ? hasBankDetailsProvided(statementAuthor.bankDetails) : false;
  const payoutVerificationRequired = authorBankStatus !== 'verified' || !hasBank;

  const pbQty =
    statement.paperbackQty ?? (statement.format !== 'ebook' ? statement.units : 0);
  const pbRate =
    statement.paperbackRate ?? (statement.format !== 'ebook' ? statement.netRate : 0);
  const ebQty = statement.ebookQty ?? (statement.format === 'ebook' ? statement.units : 0);
  const ebRate =
    statement.ebookRate ?? (statement.format === 'ebook' ? statement.netRate : 0);

  const events = [...state.events].reverse().filter((e) => e.statementId === statement.id);
  const auditTrail = [...(statement.auditTrail ?? [])].reverse();

  const applyUpdate = async (fn: () => RoyaltyState, successText: string) => {
    if (savingEntry) return;
    setSavingEntry(true);
    setError('');
    setNotice('');
    try {
      await onChange(fn());
      setReference('');
      setPaymentDate('');
      setConfirmed(false);
      setReason('');
      setReverseDialogOpen(false);
      setNotice(successText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update royalty statement.');
    } finally {
      setSavingEntry(false);
    }
  };

  if (editing) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#0A2A66] hover:underline"
        >
          <ArrowLeft className="size-4" />
          Back to statement {statement.id}
        </button>
        <RoyaltyStatementForm
          state={state}
          projects={projects}
          registeredBooks={registeredBooks}
          editingStatement={statement}
          defaultActor={defaultActor}
          onSave={async (next) => {
            await onChange(next);
            setEditing(false);
            setNotice('Statement updated and logged in audit history.');
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#0A2A66] hover:underline"
        >
          <ArrowLeft className="size-4" />
          Back to Books &amp; Statements
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<Eye className="size-3.5" />}
            onClick={() => onOpenAuthorPreview(statement.authorId)}
          >
            View Author Portal
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<FileText className="size-3.5" />}
            onClick={() => void downloadStatementVoucherFromRecord(statement, authorName)}
          >
            Download Voucher
          </Button>
          {statement.status !== 'Paid' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<Pencil className="size-3.5" />}
              onClick={() => setEditing(true)}
            >
              Edit Statement
            </Button>
          )}
          {statement.publishedToAuthor === false && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              leadingIcon={<Send className="size-3.5" />}
              onClick={() =>
                applyUpdate(
                  () => publishStatementToAuthor(state, statement.id, defaultActor, nowIso()),
                  'Statement published to Author Portal.',
                )
              }
            >
              Publish to Author Portal
            </Button>
          )}
        </div>
      </div>

      {/* Main Statement Card */}
      <Section
        title={statement.title}
        description={`${statement.id} · ${authorName} · ${formatPeriodLabel(statement.period)}`}
        action={
          <div className="flex items-center gap-2">
            {statement.publishedToAuthor === false && (
              <Status tone="neutral" label="Internal draft" />
            )}
            <Status tone={royaltyStatusTone(statement.status)} label={statement.status} />
          </div>
        }
      >
        <div className="space-y-5">
          {/* 4-Metric Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Total copies sold', value: String(statement.units) },
              { label: 'Paperback royalty', value: money(pbQty * pbRate) },
              { label: 'eBook royalty', value: money(ebQty * ebRate) },
              { label: 'Total royalty', value: money(statement.amount) },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-3"
              >
                <div className="text-[11.5px] font-medium text-[var(--ds-text-muted)]">
                  {m.label}
                </div>
                <div className="mt-0.5 text-[18px] font-bold tabular-nums text-[var(--ds-text)]">
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          {/* Paperback + eBook Tabular Breakdown */}
          <div className="overflow-x-auto rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead className="bg-[var(--ds-surface-subtle)] text-[12px] text-[var(--ds-text-muted)]">
                <tr>
                  <th className="border-b border-[var(--ds-border)] px-4 py-2.5 font-semibold">
                    Format
                  </th>
                  <th className="border-b border-[var(--ds-border)] px-4 py-2.5 text-right font-semibold">
                    Copies Sold
                  </th>
                  <th className="border-b border-[var(--ds-border)] px-4 py-2.5 text-right font-semibold">
                    Net Royalty / Copy
                  </th>
                  <th className="border-b border-[var(--ds-border)] px-4 py-2.5 text-right font-semibold">
                    Calculated Royalty
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)] bg-[var(--ds-surface)] tabular-nums">
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[var(--ds-text)]">Paperback</td>
                  <td className="px-4 py-2.5 text-right">{pbQty}</td>
                  <td className="px-4 py-2.5 text-right">{money(pbRate)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{money(pbQty * pbRate)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 font-medium text-[var(--ds-text)]">eBook</td>
                  <td className="px-4 py-2.5 text-right">{ebQty}</td>
                  <td className="px-4 py-2.5 text-right">{money(ebRate)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{money(ebQty * ebRate)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Clean Unboxed Metadata */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-[var(--ds-slate)]">
            <ChannelLabel channel={statement.channel} compact />
            <span aria-hidden="true">·</span>
            <span>Plan: {statement.plan}</span>
            {statement.contractualRoyaltyTerms && (
              <>
                <span aria-hidden="true">·</span>
                <span>Terms: {statement.contractualRoyaltyTerms}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              Report ref: <code className="font-mono text-[12px]">{statement.reportRef}</code>
            </span>
            {statement.status === 'Paid' && statement.utrReference && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  UTR:{' '}
                  <code className="font-mono text-[12px] text-[#0A2A66]">
                    {statement.utrReference}
                  </code>
                </span>
              </>
            )}
            {statement.status === 'Paid' && statement.paymentDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Paid on {statement.paymentDate}</span>
              </>
            )}
          </div>
          {statement.notes && (
            <p className="text-[12.5px] text-[var(--ds-text-muted)]">Notes: {statement.notes}</p>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--ds-danger-text)]"
            >
              {error}
            </p>
          )}
          {notice && (
            <div role="status">
              <Status tone="success" label={notice} inline />
            </div>
          )}

          {/* Manual Payout Recording Panel */}
          {statement.publishedToAuthor === true && statement.status !== 'Paid' && statement.amount > 0 && (
            <div className="space-y-4 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--ds-text)]">
                    Record manual payout
                  </h3>
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    Bank account:{' '}
                    <span className="font-mono">
                      {statementAuthor?.bankDetails?.accountNumber
                        ? `${statementAuthor.bankDetails.bankName ?? 'Bank'} · ${maskAccountNumber(statementAuthor.bankDetails.accountNumber)}`
                        : statementAuthor?.bankDetails?.upiId
                          ? `UPI ${statementAuthor.bankDetails.upiId}`
                          : 'Not provided'}
                    </span>{' '}
                    ({bankVerificationLabel(authorBankStatus)})
                  </p>
                </div>
                {statement.status === 'Pending' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      applyUpdate(
                        () => markProcessing(state, statement.id),
                        'Statement marked as Processing.',
                      )
                    }
                  >
                    Mark as Processing
                  </Button>
                )}
              </div>

              {payoutVerificationRequired && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--ds-danger-text)]"
                >
                  <span>
                    Bank verification status: <strong>{bankVerificationLabel(authorBankStatus)}</strong>. Verify the author&apos;s bank details before marking Paid.
                  </span>
                  <a
                    href={`#/authors/${encodeURIComponent(statement.authorId)}`}
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    Verify in Author Profile <ExternalLink className="size-3" />
                  </a>
                </div>
              )}

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (payoutVerificationRequired) {
                    setError(
                      'Verify the author’s bank details in Authors before recording a payout.',
                    );
                    return;
                  }
                  applyUpdate(
                    () =>
                      settleRoyalty(state, statement.id, reference, confirmed, nowIso(), {
                        paymentDate,
                        actor: defaultActor,
                      }),
                    'Royalty payout recorded and synchronized to Author Portal.',
                  );
                }}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="UTR / Bank Transfer / UPI reference"
                    required
                    maxLength={120}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. UTR42938472910"
                  />
                  <Input
                    label="Payment date"
                    required
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--ds-text)]">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#0A2A66]"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  <span>
                    I confirm {money(statement.amount)} has been transferred to {authorName}.
                  </span>
                </label>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={savingEntry}
                  loadingLabel="Recording…"
                  disabled={payoutVerificationRequired || !confirmed || !reference.trim() || !paymentDate}
                  leadingIcon={<CheckCircle2 className="size-4" />}
                >
                  Mark as Paid
                </Button>
              </form>
            </div>
          )}

          {/* Settled Record Protection & Auditable Reversal */}
          {statement.status === 'Paid' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-4">
              <div>
                <h3 className="text-[13px] font-semibold text-[var(--ds-text)]">
                  Settled financial record locked
                </h3>
                <p className="text-[12px] text-[var(--ds-text-muted)]">
                  Paid statements cannot be deleted or silently altered. Use an auditable reversal if a payout correction is required.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leadingIcon={<RotateCcw className="size-3.5" />}
                onClick={() => {
                  setError('');
                  setReverseDialogOpen(true);
                }}
              >
                Reverse settlement
              </Button>
            </div>
          )}

          {/* Audit & Settlement History */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-2">
              <h3 className="text-[13.5px] font-semibold text-[var(--ds-text)]">
                Settlement history
              </h3>
              {events.length === 0 ? (
                <p className="text-[12.5px] text-[var(--ds-text-muted)]">No payout events recorded yet.</p>
              ) : (
                <ol className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5">
                  {events.map((evt) => (
                    <li key={evt.id} className="py-2.5 text-[12px]">
                      <div className="flex items-baseline justify-between gap-2">
                        <strong className="text-[var(--ds-text)] tabular-nums">
                          {evt.action === 'settled' ? 'Paid' : 'Reversed'} · {money(evt.amount)}
                        </strong>
                        <span className="tabular-nums text-[var(--ds-text-muted)]">
                          {evt.paymentDate || evt.at.slice(0, 10)}
                        </span>
                      </div>
                      <div className="text-[var(--ds-text-muted)]">
                        Ref: <code className="font-mono">{evt.reference}</code> · {evt.reason}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-[13.5px] font-semibold text-[var(--ds-text)]">
                Statement audit log
              </h3>
              {auditTrail.length === 0 ? (
                <p className="text-[12.5px] text-[var(--ds-text-muted)]">
                  Created on {statement.at.slice(0, 10)}.
                </p>
              ) : (
                <ol className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5">
                  {auditTrail.map((entry) => (
                    <li key={entry.id} className="py-2.5 text-[12px]">
                      <div className="flex items-baseline justify-between gap-2">
                        <strong className="capitalize text-[var(--ds-text)]">{entry.action}</strong>
                        <span className="tabular-nums text-[var(--ds-text-muted)]">
                          {entry.at.slice(0, 10)} · {entry.actor}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[var(--ds-slate)]">{entry.note}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </Section>

      {/* Reverse Settlement Confirmation Dialog */}
      <Dialog
        open={reverseDialogOpen}
        onOpenChange={setReverseDialogOpen}
        title="Reverse royalty settlement?"
        description="The original payout event stays permanently in the audit log while this statement returns to Pending."
        maxWidth="sm"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setReverseDialogOpen(false);
                setReason('');
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="reverse-royalty-detail-form" variant="destructive">
              Confirm reversal
            </Button>
          </>
        }
      >
        <form
          id="reverse-royalty-detail-form"
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            applyUpdate(
              () => reverseRoyalty(state, statement.id, reason, nowIso(), defaultActor),
              'Settlement reversed back to Pending and logged.',
            );
          }}
        >
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-semibold text-[var(--ds-slate)]">
              Correction reason <span className="text-[#CE6C2F]">*</span>
            </label>
            <textarea
              required
              maxLength={500}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this payout is being reversed"
              className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:outline-none focus-visible:border-[#0A2A66]"
            />
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export default function RoyaltiesWorkspace(props: RoyaltiesWorkspaceProps) {
  const {
    state,
    projects,
    authors: propAuthors,
    agreements = [],
    ops,
    previewMode = false,
    getBearerToken,
    defaultActor = 'Admin',
    onChange,
    selected,
    focusedAuthorId,
    navigate,
    onOpenAuthor,
  } = props;

  // Hydrate server-authoritative bankVerificationStatus & canonical bankDetails so Verified Payout Accounts
  // stay accurate even right after a browser reload (before opening the Authors tab).
  const [hydratedAuthorsById, setHydratedAuthorsById] = useState<Record<string, Partial<Author>>>({});

  useEffect(() => {
    if (previewMode || !getBearerToken) return;
    const apiBaseUrl = publishingApiUrl();
    if (!apiBaseUrl) return;
    let active = true;
    const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });

    void adapter
      .listAuthorDirectory()
      .then(async (res) => {
        if (!active) return;
        const nextMap: Record<string, Partial<Author>> = {};
        const verifiedOrFocusedIds = new Set<string>();
        for (const item of res.items ?? []) {
          const itemId = typeof item.id === 'string' ? item.id : '';
          if (!itemId) continue;
          const bankStatus =
            typeof item.bankVerificationStatus === 'string'
              ? (item.bankVerificationStatus as Author['bankVerificationStatus'])
              : undefined;
          nextMap[itemId] = {
            id: itemId,
            name: typeof item.name === 'string' ? item.name : itemId,
            penName: typeof item.penName === 'string' ? item.penName : undefined,
            portalEmail: typeof item.email === 'string' ? item.email : undefined,
            mobileNumber: typeof item.phone === 'string' ? item.phone : undefined,
            bankVerificationStatus: bankStatus,
            showOnOurAuthors: item.showOnOurAuthors === true,
            publishedBooksCount:
              typeof item.publishedBooksCount === 'number' ? item.publishedBooksCount : undefined,
          };
          if (bankStatus === 'verified') {
            verifiedOrFocusedIds.add(itemId);
          }
        }
        if (focusedAuthorId) verifiedOrFocusedIds.add(focusedAuthorId);

        // Fetch canonical bankDetails for verified / focused authors (bounded to avoid N+1 floods)
        const toHydrate = Array.from(verifiedOrFocusedIds).slice(0, 25);
        await Promise.all(
          toHydrate.map(async (authorId) => {
            try {
              const profileRes = await adapter.getAdminAuthorProfile(authorId);
              if (profileRes?.author) {
                const existing = propAuthors.find((a) => a.id === authorId) as Author | undefined;
                nextMap[authorId] = hydrateCanonicalAuthor(profileRes.author, existing);
              }
            } catch {
              // Keep directory-level status if single profile fetch fails
            }
          }),
        );
        if (active) {
          setHydratedAuthorsById(nextMap);
        }
      })
      .catch(() => {
        // Fallback to local workspace authors
      });

    return () => {
      active = false;
    };
  }, [previewMode, getBearerToken, focusedAuthorId, propAuthors]);

  const authors = useMemo<Array<AuthorRef & Partial<Author>>>(() => {
    const merged = new Map<string, AuthorRef & Partial<Author>>();
    for (const a of propAuthors) {
      merged.set(a.id, a);
    }
    for (const [id, remote] of Object.entries(hydratedAuthorsById)) {
      const base = merged.get(id);
      merged.set(id, {
        ...(base ?? { id, name: remote.name ?? id, title: remote.title ?? '' }),
        ...remote,
        id,
        name: remote.name || base?.name || id,
        title: base?.title ?? remote.title ?? '',
        bankDetails: remote.bankDetails ?? base?.bankDetails,
        bankVerificationStatus: remote.bankVerificationStatus ?? base?.bankVerificationStatus,
      });
    }
    return Array.from(merged.values());
  }, [propAuthors, hydratedAuthorsById]);

  const activeSection = resolveRoyaltySubmenu(selected);
  const selectedStatement = activeSection
    ? null
    : state.statements.find((s) => s.id === selected) ?? null;

  const [newStatementOpen, setNewStatementOpen] = useState(false);
  const [newStatementProjectId, setNewStatementProjectId] = useState<string | undefined>(undefined);
  const [editingStatementId, setEditingStatementId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewAuthorId, setPreviewAuthorId] = useState<string | undefined>(undefined);

  // Filters for Books & Statements ledger
  const [query, setQuery] = useState('');
  const [authorFilter, setAuthorFilter] = useState('all');
  const [bookFilter, setBookFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  // Authoritative automatic reconciliation of completed / live books (idempotent, zero fictional sales)
  const registeredBooks = useMemo(
    () => reconcileLiveBooksForRoyalties(state, projects, authors, agreements, ops),
    [state, projects, authors, agreements, ops],
  );

  const totals = useMemo(() => royaltyTotals(state), [state]);
  const monthlySeries = useMemo(
    () => buildMonthlyRoyaltySeries(state.statements),
    [state.statements],
  );
  const channelSummary = useMemo(
    () => buildChannelRoyaltySummary(state.statements),
    [state.statements],
  );

  const years = useMemo(
    () => Array.from(new Set(state.statements.map((s) => s.period.slice(0, 4)))).sort().reverse(),
    [state.statements],
  );

  const bookFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of registeredBooks) map.set(b.projectId, b.title);
    for (const s of state.statements) {
      if (!map.has(s.projectId)) map.set(s.projectId, s.title);
    }
    return Array.from(map.entries()).map(([id, title]) => ({ value: id, label: title }));
  }, [registeredBooks, state.statements]);

  const filteredStatements = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.statements
      .filter((s) => {
        if (authorFilter !== 'all' && s.authorId !== authorFilter) return false;
        if (bookFilter !== 'all' && s.projectId !== bookFilter) return false;
        if (yearFilter !== 'all' && s.period.slice(0, 4) !== yearFilter) return false;
        if (monthFilter !== 'all' && s.period.slice(5, 7) !== monthFilter) return false;
        if (channelFilter !== 'all' && s.channel !== channelFilter) return false;
        if (statusFilter !== 'all' && s.status !== statusFilter) return false;
        if (formatFilter === 'paperback') {
          const hasPb = (s.paperbackQty ?? (s.format !== 'ebook' ? s.units : 0)) > 0;
          if (!hasPb) return false;
        } else if (formatFilter === 'ebook') {
          const hasEb = (s.ebookQty ?? (s.format === 'ebook' ? s.units : 0)) > 0;
          if (!hasEb) return false;
        }
        if (q) {
          const authorName = authors.find((a) => a.id === s.authorId)?.name ?? '';
          const haystack = `${s.id} ${s.title} ${authorName} ${s.channel} ${s.period} ${s.utrReference ?? ''} ${s.reportRef}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id));
  }, [
    state.statements,
    authors,
    query,
    authorFilter,
    bookFilter,
    yearFilter,
    monthFilter,
    channelFilter,
    formatFilter,
    statusFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredStatements.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedStatements = filteredStatements.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const openNewStatementForBook = (projectId?: string) => {
    setEditingStatementId(null);
    setNewStatementProjectId(projectId);
    setNewStatementOpen(true);
    if (activeSection !== 'books-statements') {
      navigate('books-statements');
    }
  };

  const openAuthorPreview = (authorId?: string) => {
    setPreviewAuthorId(authorId);
    setPreviewOpen(true);
  };

  const handleDownloadCsv = () => {
    const url = URL.createObjectURL(
      new Blob([royaltyCsv(state)], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'astralink-royalty-statements.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const ledgerColumns: TableColumn<Statement>[] = [
    {
      key: 'authorBook',
      header: 'Author & Book',
      render: (s) => {
        const authorName = authors.find((a) => a.id === s.authorId)?.name ?? s.authorId;
        return (
          <button
            type="button"
            className="group text-left focus-visible:outline-none focus-visible:underline"
            onClick={() => navigate(s.id)}
          >
            <div className="font-semibold text-[#0A2A66] group-hover:underline">{s.title}</div>
            <div className="text-[12px] text-[var(--ds-text-muted)]">
              {authorName} · {s.id}
              {s.publishedToAuthor === false ? ' · Internal draft' : ''}
              {s.isInternalTestRecord ? ' · Internal Test' : ''}
            </div>
          </button>
        );
      },
    },
    {
      key: 'period',
      header: 'Month & Year',
      render: (s) => (
        <span className="whitespace-nowrap tabular-nums text-[13px] text-[var(--ds-text)]">
          {formatPeriodLabel(s.period)}
        </span>
      ),
    },
    {
      key: 'channel',
      header: 'Sales Channel',
      render: (s) => <ChannelLabel channel={s.channel} compact />,
    },
    {
      key: 'paperback',
      header: 'Paperback',
      numeric: true,
      render: (s) => {
        const qty = s.paperbackQty ?? (s.format !== 'ebook' ? s.units : 0);
        const rate = s.paperbackRate ?? (s.format !== 'ebook' ? s.netRate : 0);
        return qty > 0 ? (
          <div className="tabular-nums">
            <div className="text-[13px] font-medium text-[var(--ds-text)]">{money(qty * rate)}</div>
            <div className="text-[11px] text-[var(--ds-text-muted)]">{qty} copies</div>
          </div>
        ) : (
          <span className="text-[var(--ds-text-muted)]">—</span>
        );
      },
    },
    {
      key: 'ebook',
      header: 'eBook',
      numeric: true,
      render: (s) => {
        const qty = s.ebookQty ?? (s.format === 'ebook' ? s.units : 0);
        const rate = s.ebookRate ?? (s.format === 'ebook' ? s.netRate : 0);
        return qty > 0 ? (
          <div className="tabular-nums">
            <div className="text-[13px] font-medium text-[var(--ds-text)]">{money(qty * rate)}</div>
            <div className="text-[11px] text-[var(--ds-text-muted)]">{qty} copies</div>
          </div>
        ) : (
          <span className="text-[var(--ds-text-muted)]">—</span>
        );
      },
    },
    {
      key: 'total',
      header: 'Total Royalty',
      numeric: true,
      render: (s) => <strong className="tabular-nums text-[var(--ds-text)]">{money(s.amount)}</strong>,
    },
    {
      key: 'status',
      header: 'Payment & UTR',
      render: (s) => (
        <div className="space-y-0.5">
          <Status tone={royaltyStatusTone(s.status)} label={s.status} />
          {s.status === 'Paid' && s.utrReference && (
            <div className="font-mono text-[11px] text-[var(--ds-text-muted)]">
              {s.utrReference}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => {
        const authorName = authors.find((a) => a.id === s.authorId)?.name ?? s.authorId;
        return (
          <div className="inline-flex items-center justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => navigate(s.id)}
              aria-label={`View statement ${s.id}`}
            >
              View
            </Button>
            {s.status !== 'Paid' && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Edit statement ${s.id}`}
                onClick={() => {
                  setNewStatementOpen(false);
                  setEditingStatementId(s.id);
                }}
              >
                <Pencil className="size-3.5" />
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Download voucher for ${s.id}`}
              onClick={() => void downloadStatementVoucherFromRecord(s, authorName)}
            >
              <FileText className="size-3.5" />
            </Button>
          </div>
        );
      },
    },
  ];

  // Full-width individual statement view
  if (selectedStatement) {
    return (
      <>
        <AuthorPortalRoyaltyPreviewDialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          initialAuthorId={previewAuthorId}
          state={state}
          projects={projects}
          authors={authors}
        />
        <StatementDetailView
          key={selectedStatement.id}
          statement={selectedStatement}
          state={state}
          projects={projects}
          registeredBooks={registeredBooks}
          authors={authors}
          defaultActor={defaultActor}
          onChange={onChange}
          onBack={() => navigate('books-statements')}
          onOpenAuthorPreview={openAuthorPreview}
        />
      </>
    );
  }

  // Unknown statement ID fallback
  if (selected && !activeSection) {
    return (
      <EmptyState
        title="Royalty statement not found"
        description="The selected statement could not be found in the royalty ledger."
        action={
          <Button type="button" variant="secondary" size="sm" onClick={() => navigate('books-statements')}>
            Back to Books &amp; Statements
          </Button>
        }
      />
    );
  }

  const editingStatement = editingStatementId
    ? state.statements.find((s) => s.id === editingStatementId) ?? null
    : null;

  return (
    <div className="space-y-6">
      <AuthorPortalRoyaltyPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        initialAuthorId={previewAuthorId}
        state={state}
        projects={projects}
        authors={authors}
      />

      {/* Quiet Top 3-Section Switcher + Contextual Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-3">
        <div
          className="inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-1"
          role="tablist"
          aria-label="Royalties sections"
        >
          {(
            [
              { id: 'overview', slug: '', label: 'Overview' },
              { id: 'books-statements', slug: 'books-statements', label: 'Books & Statements' },
              { id: 'payouts', slug: 'payouts', label: 'Payouts' },
            ] as const
          ).map((tab) => {
            const isActive = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => navigate(tab.slug)}
                className={`rounded-[6px] px-3.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] ${
                  isActive
                    ? 'bg-[var(--ds-surface)] text-[#0A2A66] shadow-xs'
                    : 'text-[var(--ds-text-muted)] hover:text-[var(--ds-text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<Eye className="size-4" />}
            onClick={() => openAuthorPreview(authorFilter !== 'all' ? authorFilter : undefined)}
          >
            View Author Portal
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leadingIcon={<Plus className="size-4" />}
            onClick={() => openNewStatementForBook(registeredBooks[0]?.projectId)}
          >
            New Statement
          </Button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: OVERVIEW                                                   */}
      {/* ================================================================= */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          {/* Quiet 4-KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              {
                label: 'Total copies sold',
                value: totals.units.toLocaleString('en-IN'),
                sub: `${registeredBooks.filter((b) => b.liveStatus === 'live').length} live registered ${registeredBooks.filter((b) => b.liveStatus === 'live').length === 1 ? 'book' : 'books'}`,
                accent: 'text-[var(--ds-text)]',
              },
              {
                label: 'Total royalty earned',
                value: money(totals.earned),
                sub: `${state.statements.length} recorded ${state.statements.length === 1 ? 'statement' : 'statements'}`,
                accent: 'text-[var(--ds-text)]',
              },
              {
                label: 'Paid royalty',
                value: money(totals.paid),
                sub: `${state.statements.filter((s) => s.status === 'Paid').length} settled with UTR`,
                accent: 'text-[#0A2A66]',
              },
              {
                label: 'Pending royalty',
                value: money(totals.pending),
                sub: `${state.statements.filter((s) => s.status !== 'Paid' && s.amount > 0).length} awaiting settlement`,
                accent: 'text-[#CE6C2F]',
              },
            ].map((metric) => (
              <div
                key={metric.label}
                className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-4"
              >
                <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
                  {metric.label}
                </div>
                <div
                  className={`mt-1 text-[24px] font-bold tracking-[-0.02em] tabular-nums ${metric.accent}`}
                >
                  {metric.value}
                </div>
                <div className="mt-1 text-[11.5px] text-[var(--ds-text-muted)]">{metric.sub}</div>
              </div>
            ))}
          </div>

          {/* Monthly Earnings Graph */}
          <Section title="Monthly earnings">
            <MonthlyRoyaltyChart series={monthlySeries} />
          </Section>

          {/* Channel-wise Sales Summary */}
          <Section
            title="Channel-wise sales summary"
            action={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => navigate('books-statements')}
              >
                Open ledger
              </Button>
            }
          >
            {channelSummary.length === 0 ? (
              <EmptyState
                icon={<Wallet className="size-4" />}
                title="No sales recorded yet"
                description="Select a registered live book in Books & Statements to record your first manual monthly royalty statement."
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => openNewStatementForBook(registeredBooks[0]?.projectId)}
                  >
                    New Statement
                  </Button>
                }
              />
            ) : (
              <Table
                caption="Channel-wise royalty summary"
                rows={channelSummary}
                rowKey={(row) => row.channel}
                columns={[
                  {
                    key: 'channel',
                    header: 'Sales Channel',
                    render: (row) => <ChannelLabel channel={row.channel} />,
                  },
                  {
                    key: 'statements',
                    header: 'Statements',
                    numeric: true,
                    render: (row) => row.statements,
                  },
                  {
                    key: 'copies',
                    header: 'Copies (PB / eB)',
                    numeric: true,
                    render: (row) => (
                      <span className="tabular-nums">
                        {row.units}{' '}
                        <span className="text-[var(--ds-text-muted)]">
                          ({row.paperbackUnits} / {row.ebookUnits})
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: 'earned',
                    header: 'Total Royalty',
                    numeric: true,
                    render: (row) => <strong className="tabular-nums">{money(row.earned)}</strong>,
                  },
                  {
                    key: 'paid',
                    header: 'Paid',
                    numeric: true,
                    render: (row) => <span className="tabular-nums text-[#0A2A66]">{money(row.paid)}</span>,
                  },
                  {
                    key: 'pending',
                    header: 'Pending',
                    numeric: true,
                    render: (row) => <span className="tabular-nums text-[#CE6C2F]">{money(row.pending)}</span>,
                  },
                  {
                    key: 'share',
                    header: 'Share',
                    numeric: true,
                    render: (row) => <span className="tabular-nums">{row.sharePct}%</span>,
                  },
                ]}
              />
            )}
          </Section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: BOOKS & STATEMENTS                                         */}
      {/* ================================================================= */}
      {activeSection === 'books-statements' && (
        <div className="space-y-6">
          {/* Manual New / Edit Statement Panel */}
          {(newStatementOpen || editingStatement) && (
            <RoyaltyStatementForm
              key={editingStatement?.id ?? `new-${newStatementProjectId ?? 'default'}`}
              state={state}
              projects={projects}
              registeredBooks={registeredBooks}
              initialProjectId={newStatementProjectId}
              editingStatement={editingStatement}
              defaultActor={defaultActor}
              onSave={async (next, savedId) => {
                await onChange(next);
                setNewStatementOpen(false);
                setEditingStatementId(null);
                if (savedId) navigate(savedId);
              }}
              onCancel={() => {
                setNewStatementOpen(false);
                setEditingStatementId(null);
              }}
            />
          )}

          {/* Automatically Registered Live Books */}
          <Section
            title="Registered live books"
            icon={<BookOpen className="size-5" aria-hidden="true" />}
          >
            {registeredBooks.length === 0 ? (
              <EmptyState
                title="No live books registered yet"
                description="When a book completes publishing and goes Live in Projects, it automatically registers here ready for manual royalty entry."
              />
            ) : (
              <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
                {registeredBooks.map((book) => {
                  const bookStatements = state.statements.filter(
                    (s) => s.projectId === book.projectId,
                  );
                  const bookEarned = bookStatements.reduce((sum, s) => sum + s.amount, 0);
                  const bookPending = bookStatements
                    .filter((s) => s.status !== 'Paid')
                    .reduce((sum, s) => sum + s.amount, 0);

                  return (
                    <div
                      key={book.projectId}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-[14px] font-semibold text-[var(--ds-text)]">
                            {book.title}
                          </strong>
                          <Status
                            tone={book.liveStatus === 'live' ? 'success' : 'neutral'}
                            label={book.liveStatus === 'live' ? 'Live' : 'Archived · History preserved'}
                          />
                          {book.isInternalTestRecord && (
                            <Status tone="info" label="Internal Test" />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-[var(--ds-text-muted)]">
                          <span>{book.authorName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{book.bookId}</span>
                          <span aria-hidden="true">·</span>
                          <span>Plan: {book.planName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{book.contractualRoyaltyTerms}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">
                            {book.supportedFormats.join(' & ')}
                          </span>
                          {book.editions[0]?.isbn && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">ISBN {book.editions[0].isbn}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                        <div className="text-right tabular-nums">
                          <div className="text-[14px] font-bold text-[var(--ds-text)]">
                            {money(bookEarned)}
                          </div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            {bookStatements.length}{' '}
                            {bookStatements.length === 1 ? 'statement' : 'statements'}
                            {bookPending > 0 ? ` · ${money(bookPending)} pending` : ''}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          leadingIcon={<Plus className="size-3.5" />}
                          onClick={() => openNewStatementForBook(book.projectId)}
                        >
                          New Statement
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>

          {/* Statement History Ledger */}
          <Section
            title="Statement history"
            action={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={handleDownloadCsv}
              >
                Export CSV
              </Button>
            }
          >
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                  aria-label="Search royalty statements"
                  placeholder="Search book, author, UTR or ID…"
                  leadingIcon={<Search className="size-4" />}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                />
                <Select
                  aria-label="Filter by author"
                  value={authorFilter}
                  onValueChange={(v) => {
                    setAuthorFilter(v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All authors' },
                    ...authors.map((a) => ({ value: a.id, label: a.name })),
                  ]}
                />
                <Select
                  aria-label="Filter by book"
                  value={bookFilter}
                  onValueChange={(v) => {
                    setBookFilter(v);
                    setPage(1);
                  }}
                  options={[{ value: 'all', label: 'All books' }, ...bookFilterOptions]}
                />
                <Select
                  aria-label="Filter by payment status"
                  value={statusFilter}
                  onValueChange={(v) => {
                    setStatusFilter(v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All statuses' },
                    { value: 'Pending', label: 'Pending' },
                    { value: 'Processing', label: 'Processing' },
                    { value: 'Paid', label: 'Paid' },
                  ]}
                />
                <Select
                  aria-label="Filter by month"
                  value={monthFilter}
                  onValueChange={(v) => {
                    setMonthFilter(v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All months' },
                    ...MONTH_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
                  ]}
                />
                <Select
                  aria-label="Filter by year"
                  value={yearFilter}
                  onValueChange={(v) => {
                    setYearFilter(v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All years' },
                    ...years.map((y) => ({ value: y, label: y })),
                  ]}
                />
                <Select
                  aria-label="Filter by sales channel"
                  value={channelFilter}
                  onValueChange={(v) => {
                    setChannelFilter(v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All channels' },
                    ...channels.map((c) => ({ value: c, label: CHANNEL_DISPLAY_NAMES[c] })),
                  ]}
                />
                <Select
                  aria-label="Filter by format"
                  value={formatFilter}
                  onValueChange={(v) => {
                    setFormatFilter(v);
                    setPage(1);
                  }}
                  options={[
                    { value: 'all', label: 'All formats' },
                    { value: 'paperback', label: 'Paperback' },
                    { value: 'ebook', label: 'eBook' },
                  ]}
                />
              </div>

              {/* Desktop Ledger Table */}
              <div className="hidden md:block">
                <Table
                  columns={ledgerColumns}
                  rows={paginatedStatements}
                  rowKey={(s) => s.id}
                  caption="Royalty statement ledger"
                  emptyTitle="No matching royalty statements"
                  emptyDescription="Adjust your filters or record a new manual statement for a registered live book."
                />
              </div>

              {/* Mobile Compact Cards */}
              <div className="space-y-2.5 md:hidden">
                {paginatedStatements.length === 0 ? (
                  <EmptyState
                    title="No matching royalty statements"
                    description="Adjust your filters or record a new manual statement."
                  />
                ) : (
                  paginatedStatements.map((s) => {
                    const authorName =
                      authors.find((a) => a.id === s.authorId)?.name ?? s.authorId;
                    return (
                      <div
                        key={s.id}
                        className="space-y-2.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--ds-text)]">{s.title}</div>
                            <div className="text-[12px] text-[var(--ds-text-muted)]">
                              {authorName} · {formatPeriodLabel(s.period)} ·{' '}
                              {CHANNEL_DISPLAY_NAMES[s.channel] ?? s.channel}
                            </div>
                          </div>
                          <Status tone={royaltyStatusTone(s.status)} label={s.status} />
                        </div>
                        <div className="flex items-center justify-between text-[13px] tabular-nums">
                          <span className="text-[var(--ds-slate)]">{s.units} copies</span>
                          <strong className="text-[15px] text-[var(--ds-text)]">
                            {money(s.amount)}
                          </strong>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            onClick={() => navigate(s.id)}
                          >
                            View statement
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            leadingIcon={<FileText className="size-3.5" />}
                            onClick={() => void downloadStatementVoucherFromRecord(s, authorName)}
                          >
                            Voucher
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-[var(--ds-border-subtle)] pt-3 text-[12px] text-[var(--ds-text-muted)]">
                  <span className="tabular-nums">
                    Showing {(safePage - 1) * PAGE_SIZE + 1}–
                    {Math.min(safePage * PAGE_SIZE, filteredStatements.length)} of{' '}
                    {filteredStatements.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={safePage <= 1}
                      leadingIcon={<ChevronLeft className="size-3.5" />}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={safePage >= totalPages}
                      trailingIcon={<ChevronRight className="size-3.5" />}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </Section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: PAYOUTS                                                    */}
      {/* ================================================================= */}
      {activeSection === 'payouts' && (
        <RoyaltyPayoutsView
          state={state}
          authors={authors}
          defaultActor={defaultActor}
          focusedAuthorId={focusedAuthorId}
          onChange={onChange}
          onOpenStatement={(id) => navigate(id)}
          onOpenAuthor={onOpenAuthor}
        />
      )}
    </div>
  );
}
