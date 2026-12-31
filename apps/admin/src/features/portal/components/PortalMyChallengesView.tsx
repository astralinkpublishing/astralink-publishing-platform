import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  PenTool,
  Receipt,
  Send,
  Sparkles,
  Truck,
} from 'lucide-react';
import { buildPublicVerificationUrl } from '../../certificates/certificateModel';
import type { CertificateMasterSettings } from '../../certificates/certificateModel';
import { downloadPublishingCertificatePdf } from '../../certificates/certificateRenderer';
import type {
  FinanceGstInvoiceRecord,
  FinanceInvoiceSettings,
} from '../../finance/financeBillingModel';
import { downloadGstInvoicePdf } from '../../finance/gstInvoicePdf';
import { formatInrPaise } from '../../finance/financeModel';
import {
  computeChallengeFeeBreakdown,
  countChallengeWords,
  toCoAuthorCertificateRecord,
} from '../../challenges/challengeModel';
import type {
  ChallengeParticipantEntry,
  WritingChallengeRecord,
} from '../../challenges/challengeModel';
import { Button, Input, Status } from '@/design-system';
import { cn } from '@/lib/utils';

export interface PortalMyChallengesViewProps {
  entries: readonly ChallengeParticipantEntry[];
  openChallenges: readonly WritingChallengeRecord[];
  invoices: readonly FinanceGstInvoiceRecord[];
  invoiceSettings: FinanceInvoiceSettings;
  certificateMaster: CertificateMasterSettings;
  hasSoloBooks?: boolean;
  isAdminPreview?: boolean;
  onBackToSoloBooks?: () => void;
  onSubmitWriteup: (
    entryId: string,
    payload: {
      penName: string;
      writeupTitle: string;
      writeupBody: string;
      authorShortBio: string;
    },
  ) => Promise<void>;
  onStartSoloBook?: () => void;
}

const STEP_TITLES = [
  '1. Seat & Receipt',
  '2. Write-up Submitted',
  '3. Editorial Selection',
  '4. Book & Certificate',
] as const;

function resolveChallengeStepIndex(entry: ChallengeParticipantEntry): number {
  if (entry.certificateId || entry.liveStoreUrl) return 4;
  if (entry.submissionState === 'approved') return 3;
  if (entry.submissionState === 'submitted') return 2;
  return 1;
}

export default function PortalMyChallengesView({
  entries,
  openChallenges,
  invoices,
  invoiceSettings,
  certificateMaster,
  hasSoloBooks = false,
  isAdminPreview = false,
  onBackToSoloBooks,
  onSubmitWriteup,
  onStartSoloBook,
}: PortalMyChallengesViewProps) {
  const [editingEntryId, setEditingEntryId] = useState<string | null>(() => {
    const firstPending = entries.find(
      (e) =>
        e.submissionState === 'awaiting_submission' ||
        e.submissionState === 'revision_requested',
    );
    return firstPending?.id ?? null;
  });

  const [penDraft, setPenDraft] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [bodyDraft, setBodyDraft] = useState('');
  const [bioDraft, setBioDraft] = useState('');
  const [savingId, setSavingId] = useState('');
  const [busyDocId, setBusyDocId] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  function openWriteupEditor(entry: ChallengeParticipantEntry) {
    setEditingEntryId(entry.id);
    setPenDraft(entry.penName || '');
    setTitleDraft(entry.writeupTitle || '');
    setBodyDraft(entry.writeupBody || '');
    setBioDraft(entry.authorShortBio || '');
    setErr('');
    setMsg('');
  }

  async function handleSaveWriteup(e: FormEvent, entry: ChallengeParticipantEntry) {
    e.preventDefault();
    if (!titleDraft.trim() || !bodyDraft.trim()) {
      setErr('Enter both your write-up title and literary text.');
      return;
    }
    setSavingId(entry.id);
    setErr('');
    setMsg('');
    try {
      await onSubmitWriteup(entry.id, {
        penName: penDraft.trim(),
        writeupTitle: titleDraft.trim(),
        writeupBody: bodyDraft.trim(),
        authorShortBio: bioDraft.trim(),
      });
      setEditingEntryId(null);
      setMsg(`Submitted "${titleDraft.trim()}" for editorial compilation.`);
    } catch (submitErr) {
      setErr(submitErr instanceof Error ? submitErr.message : 'Unable to submit write-up.');
    } finally {
      setSavingId('');
    }
  }

  const joinedChallengeIds = new Set(entries.map((e) => e.challengeId));
  const discoverChallenges = openChallenges.filter((c) => !joinedChallengeIds.has(c.id));

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]';

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5" data-testid="portal-challenges-view">
      {/* Top Pill Bar (Seamless Switch Between My Challenges & Solo Books) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0A2A66] px-4 py-2 text-xs font-semibold text-white shadow-xs sm:text-sm">
            <Sparkles className="size-3.5" />
            <span>My Writing Challenges ({entries.length})</span>
          </span>
          {hasSoloBooks && onBackToSoloBooks && (
            <button
              type="button"
              onClick={onBackToSoloBooks}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#334155] transition hover:bg-white cursor-pointer sm:text-sm"
            >
              <BookOpen className="size-3.5" />
              <span>My Solo Books</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/writing-challenges"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]"
          >
            <span>All Challenges</span>
            <ExternalLink className="size-3.5" />
          </a>
          {onStartSoloBook && (
            <Button type="button" size="sm" variant="primary" onClick={onStartSoloBook}>
              Publish Solo Book
            </Button>
          )}
        </div>
      </div>

      {err && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {err}
        </p>
      )}
      {msg && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{msg}</span>
        </p>
      )}

      {entries.length === 0 ? (
        <section className={cn(cardClass, 'p-8 text-center space-y-3')}>
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#EEF3FB] text-[#0A2A66]">
            <Sparkles className="size-6" />
          </span>
          <h2 className="text-lg font-bold text-[#0F172A]">
            No Writing Challenge Participation Yet
          </h2>
          <p className="mx-auto max-w-md text-xs text-[#64748B]">
            Join an open multi-author anthology challenge below or publish your own solo book.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <a
              href="/writing-challenges"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#0A2A66] px-4 py-2 text-xs font-bold text-white hover:bg-[#14377A]"
            >
              <span>Explore Writing Challenges</span>
              <ExternalLink className="size-3.5" />
            </a>
            {onStartSoloBook && (
              <Button type="button" size="sm" variant="secondary" onClick={onStartSoloBook}>
                Publish a Solo Book
              </Button>
            )}
          </div>
        </section>
      ) : (
        <div className="space-y-5">
          {entries.map((entry) => {
            const stepIdx = resolveChallengeStepIndex(entry);
            const linkedInv = entry.invoiceId
              ? invoices.find((i) => i.id === entry.invoiceId)
              : null;
            const isEditorOpen = editingEntryId === entry.id;
            const canEditWriteup =
              !isAdminPreview &&
              entry.submissionState !== 'approved' &&
              entry.submissionState !== 'rejected';
            const liveWords = countChallengeWords(bodyDraft);

            return (
              <article key={entry.id} className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#0A2A66] px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white">
                        Anthology Co-Author
                      </span>
                      <Status
                        tone={
                          entry.submissionState === 'approved'
                            ? 'success'
                            : entry.submissionState === 'revision_requested'
                              ? 'warning'
                              : entry.submissionState === 'submitted'
                                ? 'info'
                                : 'neutral'
                        }
                        label={
                          entry.submissionState === 'approved'
                            ? 'Selected for Publication ✓'
                            : entry.submissionState === 'revision_requested'
                              ? 'Minor Edit Requested'
                              : entry.submissionState === 'submitted'
                                ? 'Submitted · Under Review'
                                : 'Action Needed: Submit Write-up'
                        }
                      />
                    </div>
                    <h2 className="text-base font-bold text-[#0F172A]">{entry.challengeTitle}</h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {entry.expectedPublicationDate && (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] ring-1 ring-[#CBD5E1]">
                        <Calendar className="size-3.5 text-[#CE6C2F]" />
                        <span>Expected Release: {entry.expectedPublicationDate}</span>
                      </span>
                    )}

                    {linkedInv && !isAdminPreview && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        loading={busyDocId === linkedInv.id}
                        leadingIcon={<Receipt className="size-3.5" />}
                        onClick={async () => {
                          setBusyDocId(linkedInv.id);
                          try {
                            await downloadGstInvoicePdf(linkedInv, invoiceSettings);
                          } finally {
                            setBusyDocId('');
                          }
                        }}
                      >
                        {linkedInv.invoiceNumber} PDF
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-4 p-5">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {STEP_TITLES.map((label, idx) => {
                      const done = idx < stepIdx;
                      const current = idx === stepIdx;
                      return (
                        <div key={label} className="space-y-1">
                          <div
                            className={cn(
                              'h-1.5 rounded-full',
                              done
                                ? 'bg-[#166534]'
                                : current
                                  ? 'bg-[#0A2A66]'
                                  : 'bg-[#E2E8F0]',
                            )}
                          />
                          <div
                            className={cn(
                              'flex items-center gap-1 text-[11.5px]',
                              done
                                ? 'font-semibold text-[#166534]'
                                : current
                                  ? 'font-bold text-[#0A2A66]'
                                  : 'text-[#94A3B8]',
                            )}
                          >
                            {done && <Check className="size-3 shrink-0" strokeWidth={2.5} />}
                            <span>{label}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {entry.editorialNote && (
                    <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]">
                      <strong>Editorial Desk Note:</strong> {entry.editorialNote}
                    </div>
                  )}

                  {(entry.certificateId || entry.liveStoreUrl || entry.trackingNumber) && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5]/70 p-4">
                      <div className="space-y-1 text-xs">
                        {entry.certificateId && (
                          <div className="font-bold text-[#166534]">
                            Co-Author Certificate Issued · {entry.certificateId}
                          </div>
                        )}
                        {entry.anthologyIsbn && (
                          <div className="font-mono text-[#334155]">
                            Anthology ISBN: {entry.anthologyIsbn}
                          </div>
                        )}
                        {entry.trackingNumber && (
                          <div className="flex items-center gap-1.5 font-semibold text-[#0A2A66]">
                            <Truck className="size-3.5" />
                            <span>Author Copy Dispatch: {entry.trackingNumber}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {entry.certificateId && certificateMaster.showQrCode && (
                          <a
                            href={buildPublicVerificationUrl(
                              certificateMaster.verificationBaseUrl,
                              entry.certificateId,
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66]"
                          >
                            <span>Verify QR</span>
                            <ExternalLink className="size-3.5" />
                          </a>
                        )}
                        {entry.certificateId && !isAdminPreview && (
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            loading={busyDocId === entry.certificateId}
                            leadingIcon={<Download className="size-3.5" />}
                            onClick={async () => {
                              setBusyDocId(entry.certificateId!);
                              try {
                                const certRecord = toCoAuthorCertificateRecord({
                                  challenge: {
                                    id: entry.challengeId,
                                    title: entry.challengeTitle,
                                    anthologyIsbn: entry.anthologyIsbn,
                                    expectedPublicationDate:
                                      entry.expectedPublicationDate || '',
                                    includesPrintCopy: true,
                                  },
                                  entry,
                                });
                                await downloadPublishingCertificatePdf(
                                  certRecord,
                                  certificateMaster,
                                );
                              } finally {
                                setBusyDocId('');
                              }
                            }}
                          >
                            Download Co-Author Certificate
                          </Button>
                        )}
                        {entry.liveStoreUrl && (
                          <a
                            href={entry.liveStoreUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#0A2A66] bg-white px-3.5 text-xs font-bold text-[#0A2A66]"
                          >
                            <BookOpen className="size-3.5" />
                            <span>View Live Book</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {isEditorOpen && canEditWriteup ? (
                    <form
                      onSubmit={(e) => void handleSaveWriteup(e, entry)}
                      className="space-y-3.5 rounded-2xl border border-[#DCE4EF] bg-[#F8FAFC] p-4"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
                          Submit Your Literary Contribution
                        </strong>
                        <span className="text-xs font-semibold tabular-nums text-[#64748B]">
                          {liveWords} words
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                          label="Poem / Story / Chapter Title"
                          required
                          value={titleDraft}
                          onChange={(e) => setTitleDraft(e.target.value)}
                          placeholder="Enter title of your piece"
                        />
                        <Input
                          label="Pen Name (As it should print in the book)"
                          value={penDraft}
                          onChange={(e) => setPenDraft(e.target.value)}
                          placeholder={entry.authorName}
                        />
                      </div>

                      <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                        <span>Your Literary Work (Hindi or English) *</span>
                        <textarea
                          rows={8}
                          required
                          value={bodyDraft}
                          onChange={(e) => setBodyDraft(e.target.value)}
                          placeholder="Paste or type your complete poem, story, or article here…"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3.5 text-sm font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                        <span>Short Third-Person Author Bio (Printed alongside your work)</span>
                        <textarea
                          rows={2}
                          maxLength={600}
                          value={bioDraft}
                          onChange={(e) => setBioDraft(e.target.value)}
                          placeholder="50-60 words introducing you to readers…"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                        />
                      </label>

                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setEditingEntryId(null)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          variant="primary"
                          loading={savingId === entry.id}
                          leadingIcon={<Send className="size-3.5" />}
                        >
                          Submit for Anthology
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EEF2F6] bg-[#FAFBFD] px-4 py-3.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-bold text-[#0F172A]">
                          {entry.writeupTitle
                            ? `"${entry.writeupTitle}" (${entry.wordCount} words)`
                            : 'Write-up not submitted yet'}
                        </div>
                        <div className="text-xs text-[#64748B]">
                          {entry.writeupBody
                            ? `${entry.writeupBody.slice(0, 140)}${entry.writeupBody.length > 140 ? '…' : ''}`
                            : 'Click the button on the right to submit your poem, story, or essay.'}
                        </div>
                      </div>

                      {canEditWriteup && (
                        <Button
                          type="button"
                          size="sm"
                          variant={entry.writeupBody ? 'secondary' : 'primary'}
                          leadingIcon={<PenTool className="size-3.5" />}
                          onClick={() => openWriteupEditor(entry)}
                        >
                          {entry.writeupBody ? 'Edit Write-up' : 'Submit Write-up'}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {discoverChallenges.length > 0 && (
        <section className={cardClass}>
          <div className="flex items-center gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <Award className="size-4 text-[#0A2A66]" />
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Open Writing Challenges You Can Join
            </h2>
          </div>
          <ul className="divide-y divide-[#EEF2F6]">
            {discoverChallenges.map((ch) => {
              const fee = computeChallengeFeeBreakdown(ch.entryFeePaise, ch.gstMode);
              return (
                <li
                  key={ch.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="space-y-0.5">
                    <strong className="text-sm font-bold text-[#0F172A]">{ch.title}</strong>
                    <p className="text-xs text-[#64748B]">
                      {ch.language} · Deadline: {ch.submissionDeadline} · Expected Release:{' '}
                      {ch.expectedPublicationDate}
                    </p>
                  </div>
                  <a
                    href={`/writing-challenges/${encodeURIComponent(ch.slug)}`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#0A2A66] px-4 py-2 text-xs font-bold text-white hover:bg-[#14377A]"
                  >
                    <span>
                      Join ({ch.entryFeePaise === 0 ? 'Free' : formatInrPaise(fee.payableTotalPaise)})
                    </span>
                    <ExternalLink className="size-3.5" />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
