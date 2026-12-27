import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  Package,
  Truck,
} from 'lucide-react';
import { AstralinkBusyIcon } from '../common/AstralinkLoader';
import {
  buildDistributionChannelList,
  decideAuthorProof,
  type ConnectedPrivateFile,
  type ProjectProductionSnapshot,
  type ProjectPaymentAcknowledgment,
  type WorkspaceAgreement,
  type WorkspaceDetailGroup,
  type WorkspaceProject,
  type WorkspaceRoyaltyStatement,
} from '../../features/account/authorProjectWorkspaceClient';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

const inputClass =
  'block w-full min-w-0 rounded-lg border border-astral-ice bg-white px-3 py-2 text-sm text-astral-navy placeholder:text-astral-slate/70 focus:border-astral-navy focus:outline-none';
const primaryBtnClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-astral-navy px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-astral-matte-navy disabled:cursor-not-allowed disabled:opacity-50';
const secondaryBtnClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-astral-ice bg-white px-3 py-2 text-xs font-semibold text-astral-navy transition hover:bg-astral-mist disabled:cursor-not-allowed disabled:opacity-50';

function formatInrFromPaise(paise: number): string {
  return inrFormatter.format(paise / 100);
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.valueOf())) return iso;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatWorkflowLabel(status: string): string {
  switch (status) {
    case 'approved':
    case 'done':
    case 'completed':
      return 'Approved';
    case 'awaiting_author':
      return 'Awaiting your approval';
    case 'changes_requested':
      return 'Changes requested';
    case 'isbn_received':
      return 'ISBN issued';
    case 'applied':
      return 'Application submitted';
    case 'not_started':
      return 'Not started';
    case 'not_required':
      return 'Not required';
    case 'pending':
      return 'Pending';
    default:
      return status.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
}

function workflowToneClass(status: string): string {
  if (['approved', 'done', 'completed', 'isbn_received', 'verified', 'settled', 'Paid', 'delivered'].includes(status)) {
    return 'text-[#166534]';
  }
  if (['awaiting_author', 'changes_requested', 'pending', 'applied'].includes(status)) {
    return 'text-astral-copper-ink';
  }
  if (['rejected', 'cancelled'].includes(status)) return 'text-[#B42318]';
  return 'text-astral-slate';
}

/* -------------------------------------------------------------------------- */
/* 4. BOOK PRODUCTION TAB — Milestones, Final Proof Approval & ISBN Tracking  */
/* -------------------------------------------------------------------------- */

export function BookProductionPanel({
  user,
  apiOrigin,
  project,
  production,
  files,
  includesIsbn,
  productionError,
  busyDownloadId,
  onDownloadFile,
  onRefreshGroups,
  onRefreshWorkspace,
  onNotify,
}: {
  user: User;
  apiOrigin: string | null;
  project: WorkspaceProject | null;
  production: ProjectProductionSnapshot | null;
  files: ConnectedPrivateFile[];
  includesIsbn: boolean;
  productionError: boolean;
  busyDownloadId: string | null;
  onDownloadFile: (fileId: string, name: string) => void;
  onRefreshGroups: (groups: readonly WorkspaceDetailGroup[]) => Promise<void>;
  onRefreshWorkspace?: () => void;
  onNotify: (tone: 'success' | 'error', message: string) => void;
}) {
  const [proofFeedback, setProofFeedback] = useState('');
  const [proofBusy, setProofBusy] = useState<'approved' | 'changes_requested' | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);

  const authorProofMilestone = project?.milestones.find((m) => m.id === 'author_proof') ?? null;
  const awaitingProofApproval =
    Boolean(apiOrigin && project) &&
    (authorProofMilestone?.state === 'awaiting_author' || authorProofMilestone?.actionRequired === true);

  // Decisions belong to the file explicitly assigned to this milestone.
  const resolvedProofFileId = authorProofMilestone?.fileId ?? null;

  const isbnEntries = Object.values(production?.isbnByEdition ?? {}).filter(
    (entry): entry is NonNullable<typeof entry> => Boolean(entry),
  );

  const handleProofDecision = async (decision: 'approved' | 'changes_requested') => {
    if (!apiOrigin || !project || !resolvedProofFileId || proofBusy) return;
    if (decision === 'changes_requested' && proofFeedback.trim().length < 5) {
      setProofError('Describe the corrections needed on the final proof (at least 5 characters).');
      return;
    }
    setProofError(null);
    setProofBusy(decision);
    try {
      const token = await user.getIdToken();
      await decideAuthorProof({
        apiOrigin,
        token,
        projectId: project.id,
        expectedRevision: project.workflowRevision ?? 1,
        decision,
        fileId: resolvedProofFileId,
        authorFeedback: proofFeedback.trim() || undefined,
      });
      setProofFeedback('');
      onNotify(
        'success',
        decision === 'approved'
          ? 'Final book proof approved for production.'
          : 'Final proof revision notes sent to production.',
      );
      await onRefreshGroups(['production', 'files']);
      onRefreshWorkspace?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update final proof decision.';
      setProofError(msg);
      onNotify('error', msg);
    } finally {
      setProofBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-astral-navy">Book Production &amp; ISBN</h4>
          <p className="text-xs text-astral-slate">
            Track live production milestones, ISBN allotment, final proof sign-off, and printing readiness.
          </p>
        </div>
        {typeof project?.progress === 'number' && (
          <span className="text-xs font-semibold text-astral-navy tabular-nums">
            {project.progress}% complete
          </span>
        )}
      </div>

      {productionError && (
        <p role="alert" className="rounded-lg border border-[#F5C2C7] bg-[#FDF2F2] p-3 text-xs text-[#B42318]">
          Production records could not be refreshed right now.
        </p>
      )}

      {authorProofMilestone?.state === 'changes_requested' && (
        <div role="status" className="rounded-lg border border-astral-ice p-3 text-sm">
          <strong>Proof changes requested</strong>
          <p className="whitespace-pre-wrap break-words">{authorProofMilestone.feedback}</p>
        </div>
      )}

      {/* Inline Final Book Proof Action (when milestone awaits author) */}
      {awaitingProofApproval && (
        <div className="space-y-3 rounded-lg border border-[#CE6C2F]/40 bg-[#FFF8F2] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-astral-navy">Final proof awaiting your sign-off</p>
              <p className="text-xs text-astral-slate">
                Review the final print/digital proof before printing and distribution lock in.
              </p>
            </div>
            {resolvedProofFileId && (
              <button
                type="button"
                disabled={busyDownloadId === resolvedProofFileId}
                onClick={() => onDownloadFile(resolvedProofFileId, 'Final-Book-Proof.pdf')}
                className={secondaryBtnClass}
              >
                {busyDownloadId === resolvedProofFileId ? <AstralinkBusyIcon /> : <Download size={13} aria-hidden="true" />}
                Download final proof
              </button>
            )}
          </div>

          {resolvedProofFileId ? (
            <>
              <textarea
                rows={2}
                maxLength={1500}
                value={proofFeedback}
                onChange={(ev) => setProofFeedback(ev.target.value)}
                placeholder="Optional sign-off note, or list any last-minute fixes required."
                className={inputClass}
              />
              {proofError && (
                <p role="alert" className="text-xs font-medium text-[#B42318]">
                  {proofError}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={Boolean(proofBusy)}
                  onClick={() => void handleProofDecision('changes_requested')}
                  className={secondaryBtnClass}
                >
                  {proofBusy === 'changes_requested' ? <AstralinkBusyIcon /> : null}
                  Request proof changes
                </button>
                <button
                  type="button"
                  disabled={Boolean(proofBusy)}
                  onClick={() => void handleProofDecision('approved')}
                  className={primaryBtnClass}
                >
                  {proofBusy === 'approved' ? <AstralinkBusyIcon /> : <Check size={12} aria-hidden="true" />}
                  Approve final proof
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-astral-slate">
              Proof file is being cleared for download by production. Refresh shortly to review.
            </p>
          )}
        </div>
      )}

      {/* Real Milestones */}
      {project && project.milestones.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
            Production milestones
          </p>
          <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
            {project.milestones.filter(m => (m.state ?? m.status) !== 'not_required').map((m) => {
              const st = m.state || m.status || 'pending';
              const done = st === 'approved' || st === 'done' || st === 'completed';
              return (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    {done ? (
                      <CheckCircle2 size={15} className="text-[#166534]" aria-hidden="true" />
                    ) : (
                      <Clock size={15} className="text-astral-slate" aria-hidden="true" />
                    )}
                    <span className="font-medium text-astral-navy">
                      {m.label || m.title || m.id.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())}
                    </span>
                  </div>
                  <span className={`text-xs font-semibold ${workflowToneClass(st)}`}>
                    {formatWorkflowLabel(st)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ISBN & Printing Status */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-astral-ice bg-white p-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
            ISBN Allotment
          </p>
          {!includesIsbn && isbnEntries.length === 0 ? (
            <p className="text-xs text-astral-slate">
              ISBN allocation is not part of this package scope.
            </p>
          ) : isbnEntries.length > 0 ? (
            <div className="divide-y divide-astral-ice">
              {isbnEntries.map((isbn, idx) => (
                <div key={isbn.editionId ?? idx} className="space-y-1 py-2 first:pt-0 last:pb-0 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold capitalize text-astral-navy">
                      {isbn.format || 'Edition'} {isbn.language ? `(${isbn.language})` : ''}
                    </span>
                    <span className={`font-semibold ${workflowToneClass(isbn.status || 'not_started')}`}>
                      {formatWorkflowLabel(isbn.status || 'not_started')}
                    </span>
                  </div>
                  {isbn.isbnNumber && (
                    <p className="font-mono text-astral-navy">ISBN: {isbn.isbnNumber}</p>
                  )}
                  {isbn.allotmentFileId && (
                    <button
                      type="button"
                      disabled={busyDownloadId === isbn.allotmentFileId}
                      onClick={() =>
                        onDownloadFile(
                          isbn.allotmentFileId!,
                          isbn.allotmentFileName || `ISBN-Allotment-${isbn.format || 'edition'}.pdf`,
                        )
                      }
                      className="inline-flex items-center gap-1 font-semibold text-astral-navy underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      {busyDownloadId === isbn.allotmentFileId ? <AstralinkBusyIcon /> : <Download size={12} aria-hidden="true" />}
                      Download allotment letter
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-astral-slate">
              ISBN application status will appear here once submitted by production.
            </p>
          )}
        </div>

        <div className="space-y-2 rounded-lg border border-astral-ice bg-white p-3.5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
            Printing &amp; Publication
          </p>
          <dl className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-astral-slate">Printing status</dt>
              <dd className="font-semibold text-astral-navy">
                {production?.publishing?.printingStatus
                  ? formatWorkflowLabel(production.publishing.printingStatus)
                  : 'Pending final proof'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-astral-slate">Published date</dt>
              <dd className="font-semibold text-astral-navy">
                {formatShortDate(production?.publishing?.publishedAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-astral-slate">Editions in scope</dt>
              <dd className="font-semibold capitalize text-astral-navy">
                {project && project.editions.length > 0
                  ? project.editions.map((e) => `${e.format} (${e.language})`).join(', ')
                  : 'Confirmed in agreement'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. DISTRIBUTION TAB — Platform-Wise Listings & Edition Details             */
/* -------------------------------------------------------------------------- */

export function DistributionPanel({
  project,
  production,
  ebookOnly,
  productionError,
}: {
  project: WorkspaceProject | null;
  production: ProjectProductionSnapshot | null;
  ebookOnly: boolean;
  productionError: boolean;
}) {
  const channels = useMemo(
    () => buildDistributionChannelList(production, ebookOnly),
    [production, ebookOnly],
  );
  const liveCount = channels.filter((c) => c.status === 'live').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-astral-navy">Distribution &amp; Store Listings</h4>
          <p className="text-xs text-astral-slate">
            Verified store links across {ebookOnly ? 'digital eBook' : 'print and eBook'} distribution channels.
          </p>
        </div>
        <span className="text-xs font-semibold text-astral-navy tabular-nums">
          {liveCount} of {channels.length} live
        </span>
      </div>

      {productionError && (
        <p role="alert" className="rounded-lg border border-[#F5C2C7] bg-[#FDF2F2] p-3 text-xs text-[#B42318]">
          Distribution listings could not be loaded right now.
        </p>
      )}

      {project && project.editions.length > 0 && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-b border-astral-ice pb-3 text-xs text-astral-slate">
          {project.editions.map((ed) => (
            <span key={ed.id}>
              <strong className="capitalize text-astral-navy">{ed.format}</strong> · {ed.language}
            </span>
          ))}
        </div>
      )}

      <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
        {channels.map((ch) => (
          <div key={ch.key} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
            <div>
              <p className="font-medium text-astral-navy">{ch.label}</p>
              <p className="text-[11px] text-astral-slate">
                {ch.editionScope}
                {ch.updatedAt ? ` · Verified ${formatShortDate(ch.updatedAt)}` : ''}
              </p>
            </div>
            {ch.url ? (
              <a
                href={ch.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#166534] underline-offset-2 hover:underline"
              >
                Live store page <ExternalLink size={12} aria-hidden="true" />
              </a>
            ) : (
              <span className="text-xs text-astral-slate">Pending listing</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. ROYALTIES TAB — Project-Specific Sales & Royalty Statements             */
/* -------------------------------------------------------------------------- */

export function RoyaltiesPanel({
  royalties,
  royaltyTerms,
  isInternalTestRecord,
}: {
  royalties: WorkspaceRoyaltyStatement[];
  royaltyTerms?: string | null;
  isInternalTestRecord: boolean;
}) {
  const totals = useMemo(() => {
    let earnedPaise = 0;
    let paidPaise = 0;
    let units = 0;
    const seen = new Set<string>();
    for (const row of royalties) {
      if (!row.id || seen.has(row.id) || !Number.isSafeInteger(row.amount) || row.amount < 0 ||
          !Number.isSafeInteger(row.units) || row.units < 0 || !['Pending','Processing','Paid'].includes(row.status)) return null;
      seen.add(row.id);
      const amt = row.amount;
      earnedPaise += amt;
      units += row.units;
      if (!Number.isSafeInteger(earnedPaise) || !Number.isSafeInteger(units)) return null;
      if (row.status === 'Paid') {
        paidPaise += amt;
      }
    }
    return {
      earnedPaise,
      paidPaise,
      outstandingPaise: Math.max(0, earnedPaise - paidPaise),
      units,
    };
  }, [royalties]);

  if (!totals) return (
    <p role="alert" className="rounded-lg border border-astral-ice p-3 text-sm">
      Royalty totals could not be verified. Refresh the book to reload statements.
    </p>
  );

  return (
    <div className="space-y-4">
      <div>
        <h4 className="text-sm font-semibold text-astral-navy">Sales &amp; Royalties</h4>
        <p className="text-xs text-astral-slate">
          {royaltyTerms || 'Royalties are calculated per your executed publishing agreement.'}
        </p>
      </div>

      {isInternalTestRecord && (
        <p className="rounded-lg border border-astral-ice bg-astral-mist/70 p-3 text-xs text-astral-slate">
          Internal Test Plan record — excluded from commercial revenue and real royalty payouts.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-astral-ice bg-astral-paper/60 p-3.5 tabular-nums sm:grid-cols-3 [overflow-wrap:anywhere]">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-astral-slate">Total earned</p>
          <p className="mt-0.5 text-base font-semibold text-astral-navy">
            {formatInrFromPaise(totals.earnedPaise)}
          </p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wider text-astral-slate">Paid</p>
          <p className="mt-0.5 text-base font-semibold text-[#166534]">
            {formatInrFromPaise(totals.paidPaise)}
          </p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wider text-astral-slate">Outstanding</p>
          <p className="mt-0.5 text-base font-semibold text-astral-copper-ink">
            {formatInrFromPaise(totals.outstandingPaise)}
          </p>
        </div>
      </div>

      {royalties.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-astral-ice bg-white">
          <table className="block w-full text-left text-xs sm:table">
            <thead className="sr-only border-b sm:not-sr-only border-astral-ice bg-astral-paper/70 text-astral-slate">
              <tr>
                <th className="px-3 py-2 font-semibold">Period</th>
                <th className="px-3 py-2 font-semibold">Channel</th>
                <th className="px-3 py-2 text-right font-semibold">Units</th>
                <th className="px-3 py-2 text-right font-semibold">Royalty</th>
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="block sm:table-row-group divide-y divide-astral-ice tabular-nums">
              {royalties.map((row) => (
                <tr key={row.id} className="grid grid-cols-2 [overflow-wrap:anywhere] sm:table-row">
                  <td className="px-3 py-2 font-medium text-astral-navy">{row.period}</td>
                  <td className="px-3 py-2 text-right sm:text-left text-astral-slate">{row.channel}</td>
                  <td className="px-3 py-2 sm:text-right text-astral-navy">{row.units}<span className="sm:hidden"> units</span></td>
                  <td className="px-3 py-2 text-right font-semibold text-astral-navy">
                    {formatInrFromPaise(row.amount)}
                  </td>
                  <td className={`col-span-2 px-3 py-2 font-semibold ${workflowToneClass(row.status)}`}>
                    {formatWorkflowLabel(row.status)}
                    {row.status === 'Paid' && row.paymentDate && (
                      <span className="block text-xs font-normal">{formatShortDate(row.paymentDate)}</span>
                    )}
                    {row.status === 'Paid' && row.utrReference ? (
                      <span className="block font-mono text-[10px] font-normal text-astral-slate">
                        UTR: {row.utrReference}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-astral-ice p-4 text-xs text-astral-slate">
          No royalty statements have been published for this book yet. Verified statements will appear here once sales are reconciled.
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. DOCUMENTS TAB — Agreement PDF, Invoices, Payment Ack, ISBN & Files      */
/* -------------------------------------------------------------------------- */

export function DocumentsPanel({
  agreementId,
  agreement,
  agreementPdfRevision,
  invoices,
  invoiceError,
  onRetryInvoices,
  paymentAcknowledgments,
  production,
  files,
  isInternalTestRecord,
  busyDownloadId,
  onDownloadAgreementPdf,
  onDownloadFile,
}: {
  agreementId?: string;
  agreement: WorkspaceAgreement | null;
  agreementPdfRevision: number | null;
  invoices: ConnectedPrivateFile[];
  invoiceError?: boolean;
  onRetryInvoices: () => void;
  paymentAcknowledgments: ProjectPaymentAcknowledgment[];
  production: ProjectProductionSnapshot | null;
  files: ConnectedPrivateFile[];
  isInternalTestRecord: boolean;
  busyDownloadId: string | null;
  onDownloadAgreementPdf: () => void;
  onDownloadFile: (fileId: string, name: string) => void;
}) {
  const approvedFiles = files.filter((f) => f.status === 'approved' && f.category !== 'publishing_invoice');
  const isbnLetters = Object.values(production?.isbnByEdition ?? {}).filter(
    (entry): entry is NonNullable<typeof entry> => Boolean(entry?.allotmentFileId),
  );

  return (
    <div className="space-y-5">
      <div>
        <h4 className="text-sm font-semibold text-astral-navy">Project Documents &amp; Records</h4>
        <p className="text-xs text-astral-slate">
          Executed publishing agreement, verified invoices, payment acknowledgments, ISBN allotment letters, and cleared files.
        </p>
      </div>

      {/* Signed Agreement */}
      <div className="rounded-lg border border-astral-ice bg-white p-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 size={16} className="text-astral-navy" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-astral-navy">Signed Publishing Agreement</p>
              <p className="text-astral-slate">
                {agreementId ? `Reference: ${agreementId}` : 'Executed agreement record'}
                {agreement?.execution?.publisherApprovedAt
                  ? ` · Countersigned ${formatShortDate(agreement.execution.publisherApprovedAt)}`
                  : ''}
              </p>
            </div>
          </div>
          {agreementId && agreementPdfRevision ? (
            <button
              type="button"
              disabled={busyDownloadId === `agreement:${agreementId}`}
              onClick={onDownloadAgreementPdf}
              className={secondaryBtnClass}
            >
              {busyDownloadId === `agreement:${agreementId}` ? <AstralinkBusyIcon /> : <Download size={13} aria-hidden="true" />}
              Download PDF
            </button>
          ) : (
            <span className="text-astral-slate">PDF archive unavailable</span>
          )}
        </div>
      </div>

      {/* Invoices & Payment Acknowledgments */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
          Invoices &amp; Payment Acknowledgments
        </p>
        {isInternalTestRecord ? (
          <p className="rounded-lg border border-astral-ice bg-astral-mist/70 p-3 text-xs text-astral-slate">
            Internal Test Plan (₹0 zero-due settlement) — no commercial gateway payment or GST invoice is generated for test records.
          </p>
        ) : invoiceError || invoices.length > 0 || paymentAcknowledgments.length > 0 ? (
          <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white text-xs">
            {invoiceError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 p-3">
              GST invoices could not be loaded.
              <button type="button" className={secondaryBtnClass} onClick={onRetryInvoices}>Retry</button>
            </div>}
            {invoices.map(file => (
              <div key={file.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="min-w-0 break-all font-semibold text-astral-navy">GST invoice · {file.name}</span>
                <button type="button" className={secondaryBtnClass} disabled={Boolean(busyDownloadId)}
                  onClick={() => onDownloadFile(file.id, file.name)}>
                  {busyDownloadId === file.id ? <AstralinkBusyIcon /> : <Download size={12} aria-hidden="true" />}
                  Download PDF
                </button>
              </div>
            ))}
            {paymentAcknowledgments.map((ack) => (
              <div key={ack.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div>
                  <p className="font-semibold text-astral-navy">
                    Payment Acknowledgment · {formatInrFromPaise(ack.amountPaise)}
                  </p>
                  <p className="text-astral-slate">
                    {formatWorkflowLabel(ack.method)} · {formatShortDate(ack.recordedAt)} (non-tax receipt)
                  </p>
                </div>
                <span className={`font-semibold ${workflowToneClass(ack.status)}`}>
                  {formatWorkflowLabel(ack.status)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-astral-ice p-3.5 text-xs text-astral-slate">
            No verified GST invoices or payment acknowledgments are recorded for this project yet.
          </p>
        )}
      </div>

      {/* ISBN Allotment Letters */}
      {isbnLetters.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
            ISBN Allotment Letters
          </p>
          <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white text-xs">
            {isbnLetters.map((isbn, idx) => (
              <div key={isbn.editionId ?? idx} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div>
                  <p className="font-semibold capitalize text-astral-navy">
                    {isbn.format || 'Edition'} ISBN {isbn.isbnNumber || ''}
                  </p>
                  <p className="text-astral-slate">{isbn.allotmentFileName || 'ISBN Allotment Letter'}</p>
                </div>
                <button
                  type="button"
                  disabled={busyDownloadId === isbn.allotmentFileId}
                  onClick={() =>
                    onDownloadFile(
                      isbn.allotmentFileId!,
                      isbn.allotmentFileName || 'ISBN-Allotment-Letter.pdf',
                    )
                  }
                  className={secondaryBtnClass}
                >
                  {busyDownloadId === isbn.allotmentFileId ? <AstralinkBusyIcon /> : <Download size={12} aria-hidden="true" />}
                  Download
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cleared Project Files */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
          Authorized Project Files
        </p>
        {approvedFiles.length > 0 ? (
          <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white text-xs">
            {approvedFiles.map((file) => (
              <div key={file.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-astral-navy">{file.name}</p>
                  <p className="text-astral-slate">
                    {formatWorkflowLabel(file.category)} · v{file.version} · {formatFileSize(file.size)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyDownloadId === file.id}
                  onClick={() => onDownloadFile(file.id, file.name)}
                  className={secondaryBtnClass}
                >
                  {busyDownloadId === file.id ? <AstralinkBusyIcon /> : <Download size={12} aria-hidden="true" />}
                  Download
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-astral-ice p-3.5 text-xs text-astral-slate">
            Cleared project deliverables and approved manuscript/proof files will appear here as they are finalized.
          </p>
        )}
      </div>
    </div>
  );
}
