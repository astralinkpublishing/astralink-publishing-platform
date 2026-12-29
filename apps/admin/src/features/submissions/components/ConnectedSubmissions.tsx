import { AstralinkLoader } from '../../../../../main/src/components/common/AstralinkLoader';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Download, ExternalLink, FileText, Info } from 'lucide-react';
import { Button, Input, Section, Status } from '@/design-system';
import type {
  ConnectedSubmission,
  PrivateFile,
  PublishingOperationsAdapter,
  SubmissionKind,
} from '../../../backend/publishingOperations';

const labels: Record<SubmissionKind, string> = {
  manuscript: 'Manuscript',
  cover_brief: 'Cover Idea',
  profile_update: 'Author biography',
  author_correction: 'Author corrections',
};

type ManuscriptInputMethod = 'docx' | 'pdf' | 'gdrive';

const statusLabel = (value: string) => value.replaceAll('_', ' ');
const summarize = (item: ConnectedSubmission) =>
  item.externalUrl
    ? 'Google Drive Link'
    : item.fileName ||
      item.conceptDescription ||
      item.proposedBio ||
      item.correctionText ||
      labels[item.kind];

export default function ConnectedSubmissions({
  api,
  projectId,
  kind,
  author,
  manuscriptApproved = false,
  onReviewed,
}: {
  api: PublishingOperationsAdapter;
  projectId: string;
  kind: SubmissionKind;
  author: boolean;
  manuscriptApproved?: boolean;
  onReviewed?: () => void;
}) {
  const [items, setItems] = useState<ConnectedSubmission[]>([]);
  const [latest, setLatest] = useState<ConnectedSubmission | null>(null);
  const [approvedVersionId, setApprovedVersionId] = useState<string | null>(null);
  const [files, setFiles] = useState<PrivateFile[]>([]);
  const [load, setLoad] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [requestCorrectionOpen, setRequestCorrectionOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const [msMethod, setMsMethod] = useState<ManuscriptInputMethod>('docx');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [driveUrl, setDriveUrl] = useState('');
  const [commentText, setCommentText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const attempt = useRef({ key: crypto.randomUUID(), uploads: new Map<File, PrivateFile>() });

  useEffect(() => {
    let current = true;
    if (!api.configured) return;
    setLoading(true);
    setLoadFailed(false);
    setError('');
    setSelectedFile(null);
    Promise.all([
      api.submissions(projectId, kind),
      kind === 'manuscript' ? api.manuscriptFiles(projectId) : api.files(projectId),
    ]).then(
      ([rows, attachments]) => {
        if (!current) return;
        setItems(rows.items);
        setLatest(rows.latest);
        setApprovedVersionId(rows.approvedVersionId);
        setFiles(attachments.items);
        setLoading(false);
      },
      (failure) => {
        if (!current) return;
        setLoadFailed(true);
        setError(
          failure instanceof Error && failure.message
            ? failure.message
            : 'Unable to load manuscript details.',
        );
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [api, projectId, kind, load]);

  if (!api.configured) {
    return (
      <Section title={labels[kind]}>
        <p className="text-sm text-[#64748B]">Submission service unavailable.</p>
      </Section>
    );
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to complete this action.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function upload(
    file: File,
    category: Parameters<PublishingOperationsAdapter['reserve']>[2],
  ) {
    const cache = attempt.current.uploads;
    let reserved = cache.get(file);
    if (!reserved) {
      reserved = await api.reserve(
        projectId,
        file,
        category,
        attempt.current.key + '-file-main',
        category === 'manuscript' ? latest?.fileId ?? undefined : undefined,
      );
      cache.set(file, reserved);
    }
    if (reserved.status === 'awaiting_upload') {
      setProgress(0);
      reserved = await api.upload(projectId, reserved, file, setProgress);
      cache.set(file, reserved);
    }
    return reserved.id;
  }

  function resetAttempt() {
    attempt.current = { key: crypto.randomUUID(), uploads: new Map() };
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    void run(async () => {
      const payload: Record<string, unknown> = {
        submissionNotes: commentText.trim(),
        supportingFileIds: [],
        externalLinks: [],
        previousVersionId: latest?.id,
        expectedRevision: latest?.revision,
      };

      if (kind === 'manuscript') {
        if (msMethod === 'gdrive') {
          const cleanUrl = driveUrl.trim();
          if (!cleanUrl.startsWith('https://')) {
            throw new Error('Enter a valid Google Drive link starting with https://');
          }
          payload.externalUrl = cleanUrl;
          payload.fileName = 'Google-Drive-Manuscript.docx';
        } else {
          if (!selectedFile) {
            throw new Error(
              msMethod === 'pdf'
                ? 'Choose a PDF file (up to 20 MB).'
                : 'Choose a DOCX / Word file (up to 20 MB).',
            );
          }
          if (!selectedFile.size || selectedFile.size > 20_000_000) {
            throw new Error('File size must be 20 MB or smaller.');
          }
          const ext = selectedFile.name.split('.').pop()?.toLowerCase() ?? '';
          if (msMethod === 'pdf' && ext !== 'pdf') {
            throw new Error('Please choose a valid .pdf file.');
          }
          if (msMethod === 'docx' && !['doc', 'docx'].includes(ext)) {
            throw new Error('Please choose a valid Word (.docx or .doc) file.');
          }
          payload.fileId = await upload(selectedFile, 'manuscript');
        }
      } else {
        payload[kind === 'cover_brief' ? 'conceptDescription' : 'correctionText'] =
          values.get('content') ?? '';
      }

      await api.submit(projectId, kind, payload, attempt.current.key);
      resetAttempt();
      form.reset();
      setSelectedFile(null);
      setDriveUrl('');
      setCommentText('');
      setLoad((n) => n + 1);
      onReviewed?.();
    });
  }

  async function adminDownloadFile(fileId: string, fallbackName: string) {
    await run(async () => {
      const matched = files.find((f) => f.id === fileId);
      if (matched && matched.status === 'quarantined') {
        await api.clearFile(projectId, matched, crypto.randomUUID());
      }
      await api.download(projectId, fileId, matched?.name || fallbackName);
      if (matched?.status === 'quarantined') {
        setLoad((n) => n + 1);
      }
    });
  }

  async function adminApproveSubmission(item: ConnectedSubmission) {
    await run(async () => {
      let currentItem = item;
      if (item.fileId) {
        const matchedFile = files.find((f) => f.id === item.fileId);
        if (matchedFile && matchedFile.status === 'quarantined') {
          await api.clearFile(projectId, matchedFile, crypto.randomUUID());
        }
      }
      if (['pending_review', 'resubmitted'].includes(currentItem.workflowStatus)) {
        await api.review(
          projectId,
          currentItem,
          { status: 'under_review' },
          crypto.randomUUID(),
        );
        const refreshed = await api.submissions(projectId, kind);
        if (refreshed.latest) currentItem = refreshed.latest;
      }
      await api.review(
        projectId,
        currentItem,
        {
          status: 'approved',
          externalLinkVerified: Boolean(currentItem.externalUrl),
        },
        crypto.randomUUID(),
      );
      setLoad((n) => n + 1);
      onReviewed?.();
    });
  }

  async function adminRequestCorrection(item: ConnectedSubmission) {
    if (!feedback.trim()) return;
    await run(async () => {
      let currentItem = item;
      if (['pending_review', 'resubmitted'].includes(currentItem.workflowStatus)) {
        await api.review(
          projectId,
          currentItem,
          { status: 'under_review' },
          crypto.randomUUID(),
        );
        const refreshed = await api.submissions(projectId, kind);
        if (refreshed.latest) currentItem = refreshed.latest;
      }
      await api.review(
        projectId,
        currentItem,
        {
          status: 'corrections_requested',
          authorFeedback: feedback.trim(),
        },
        crypto.randomUUID(),
      );
      setFeedback('');
      setRequestCorrectionOpen(false);
      setLoad((n) => n + 1);
      onReviewed?.();
    });
  }

  if (loadFailed) {
    return (
      <Section title={labels[kind]}>
        <p role="alert" className="mb-3 text-sm text-[var(--ds-danger-text)]">
          {error}
        </p>
        <Button variant="secondary" onClick={() => setLoad((n) => n + 1)}>
          Retry
        </Button>
      </Section>
    );
  }

  const isApproved =
    manuscriptApproved ||
    Boolean(approvedVersionId) ||
    latest?.workflowStatus === 'approved' ||
    items.some((item) => item.workflowStatus === 'approved');

  const isCorrectionPhase = Boolean(
    !isApproved && latest && ['corrections_requested', 'rejected'].includes(latest.workflowStatus),
  );

  const canSubmit = !isApproved && (!latest || isCorrectionPhase);
  const canReview =
    !isApproved &&
    latest &&
    ['pending_review', 'resubmitted', 'under_review'].includes(latest.workflowStatus);
  const visibleItems = [
    ...new Map([...(latest ? [latest] : []), ...items].map((item) => [item.id, item])).values(),
  ].sort((a, b) => b.versionNumber - a.versionNumber);

  /* ------------------------------------------------------------------------ */
  /* ADMIN VIEW: Filled Header Card (Received / Not Received + Download)      */
  /* ------------------------------------------------------------------------ */
  if (!author) {
    const hasReceived = visibleItems.length > 0 || files.some((f) => f.category === 'manuscript');
    const latestEntry = visibleItems[0] ?? null;
    const fallbackMsFile = files.find((f) => f.category === 'manuscript') ?? null;

    return (
      <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
          <div className="relative flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <FileText className="size-4" />
            </span>
            <h3 className="text-sm font-semibold text-[#0F172A]">Author Manuscript</h3>
            <button
              type="button"
              aria-label="Manuscript info"
              onClick={() => setInfoOpen((v) => !v)}
              className="grid size-5 place-items-center rounded-full text-[#475569] hover:bg-white/80 hover:text-[#0A2A66]"
            >
              <Info className="size-3.5" />
            </button>
            {infoOpen && (
              <div className="absolute left-0 top-8 z-20 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs text-[#334155] shadow-lg">
                Shows the manuscript file (DOCX / PDF up to 20 MB) or Google Drive link submitted from the Author Portal.
              </div>
            )}
          </div>

          <span
            className={
              isApproved
                ? 'inline-flex items-center gap-1.5 rounded-full bg-[#DCFCE7] px-3 py-1 text-xs font-semibold text-[#166534] ring-1 ring-[#BBF7D0]'
                : hasReceived
                  ? 'inline-flex items-center gap-1.5 rounded-full bg-[#DBEAFE] px-3 py-1 text-xs font-semibold text-[#1E40AF] ring-1 ring-[#BFDBFE]'
                  : 'inline-flex items-center gap-1.5 rounded-full bg-[#E2E8F0] px-3 py-1 text-xs font-semibold text-[#475569]'
            }
          >
            {isApproved
              ? 'Manuscript Approved'
              : hasReceived
                ? 'Manuscript Received'
                : 'Not Received'}
          </span>
        </div>

        <div className="p-4 space-y-3">
          {error && (
            <p role="alert" className="rounded-lg border border-[#F5C2C7] bg-[#FFF5F5] px-3 py-2 text-xs text-[#B42318]">
              {error}
            </p>
          )}

          {loading ? (
            <AstralinkLoader label="Checking manuscript…" />
          ) : !hasReceived ? (
            <div className="flex items-center justify-between gap-3 text-sm text-[#64748B]">
              <span>Awaiting manuscript upload from author.</span>
              <Button size="sm" variant="ghost" onClick={() => setLoad((n) => n + 1)}>
                Refresh
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm font-semibold text-[#0F172A]">
                      {latestEntry
                        ? `${summarize(latestEntry)} (v${latestEntry.versionNumber})`
                        : fallbackMsFile?.name}
                    </strong>
                    {latestEntry && !isApproved && (
                      <Status label={statusLabel(latestEntry.workflowStatus)} tone="info" />
                    )}
                  </div>
                  {latestEntry?.submissionNotes && (
                    <p className="whitespace-pre-wrap text-xs text-[#475569]">
                      Author comment: {latestEntry.submissionNotes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {latestEntry?.externalUrl && (
                    <a
                      href={latestEntry.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0A2A66] px-3.5 text-xs font-semibold text-white hover:bg-[#14377A]"
                    >
                      <span>Open Drive Link</span>
                      <ExternalLink className="size-3.5" />
                    </a>
                  )}
                  {(latestEntry?.fileId || fallbackMsFile?.id) && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      leadingIcon={<Download className="size-3.5" />}
                      onClick={() =>
                        void adminDownloadFile(
                          (latestEntry?.fileId || fallbackMsFile?.id)!,
                          latestEntry?.fileName || fallbackMsFile?.name || 'Manuscript',
                        )
                      }
                    >
                      Download Manuscript
                    </Button>
                  )}
                  {canReview && latestEntry && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        leadingIcon={<CheckCircle2 className="size-3.5" />}
                        onClick={() => void adminApproveSubmission(latestEntry)}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setRequestCorrectionOpen((v) => !v)}
                      >
                        Request Correction
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {requestCorrectionOpen && latestEntry && (
                <div className="flex flex-col gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Reason / note for author..."
                    className="min-h-9 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs text-[#0F172A]"
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy || !feedback.trim()}
                    onClick={() => void adminRequestCorrection(latestEntry)}
                  >
                    Send Request
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* AUTHOR PORTAL VIEW (Untouched)                                           */
  /* ------------------------------------------------------------------------ */
  return (
    <div className="space-y-4">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-[#F5C2C7] bg-[#FFF5F5] px-3.5 py-2.5 text-sm text-[#B42318]"
        >
          {error}
        </p>
      )}

      {loading ? (
        <AstralinkLoader label="Loading manuscript…" />
      ) : (
        <>
          {isApproved && visibleItems.length === 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-sm font-semibold text-[#116344]">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>Manuscript approved.</span>
            </div>
          )}

          {visibleItems.length > 0 && (
            <ul className="divide-y divide-[#EEF2F6] rounded-xl border border-[#E5E9F0] bg-white px-4">
              {(isApproved ? visibleItems.slice(0, 1) : visibleItems).map((item) => {
                const rowApproved =
                  isApproved &&
                  (item.id === approvedVersionId ||
                    item.workflowStatus === 'approved' ||
                    item.id === visibleItems[0]?.id);
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-semibold text-[#0F172A]">
                          {summarize(item)} (v{item.versionNumber})
                        </strong>
                        <Status
                          label={rowApproved ? 'Approved' : statusLabel(item.workflowStatus)}
                          tone={rowApproved ? 'success' : 'neutral'}
                        />
                      </div>
                      {item.submissionNotes && (
                        <p className="whitespace-pre-wrap text-xs text-[#475569]">
                          Comment: {item.submissionNotes}
                        </p>
                      )}
                      {!rowApproved && item.authorFeedback && (
                        <p className="text-xs font-medium text-[#AD5528]">
                          Admin feedback: {item.authorFeedback}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.externalUrl && (
                        <a
                          href={item.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D4DAE3] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#F8FAFC]"
                        >
                          <span>Open Google Drive Link</span>
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                      {item.fileId && rowApproved && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          leadingIcon={<Download className="size-3.5" />}
                          onClick={() =>
                            void run(() =>
                              api.download(projectId, item.fileId!, item.fileName || 'Manuscript'),
                            )
                          }
                        >
                          Download
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {canSubmit && (
            <form
              className="space-y-3.5 rounded-xl border border-[#E5E9F0] bg-white p-4"
              onSubmit={handleSubmit}
            >
              {kind === 'manuscript' ? (
                <>
                  <div className="text-sm font-semibold text-[#0F172A]">
                    {isCorrectionPhase ? 'Upload Correction File' : 'Upload Manuscript / Correction File'}
                  </div>

                  <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                    <span>Select File Type / Link</span>
                    <select
                      value={msMethod}
                      disabled={busy}
                      onChange={(e) => {
                        resetAttempt();
                        setSelectedFile(null);
                        setDriveUrl('');
                        setError('');
                        setMsMethod(e.target.value as ManuscriptInputMethod);
                      }}
                      className="block min-h-11 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-medium text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    >
                      <option value="docx">DOCX / Word File (Max 20 MB)</option>
                      <option value="pdf">PDF File (Max 20 MB)</option>
                      <option value="gdrive">Google Drive Link</option>
                    </select>
                  </label>

                  {msMethod === 'gdrive' ? (
                    <div className="space-y-1.5">
                      <Input
                        label="Google Drive Link"
                        type="url"
                        required
                        disabled={busy}
                        value={driveUrl}
                        onChange={(e) => setDriveUrl(e.target.value)}
                        placeholder="https://drive.google.com/file/d/..."
                      />
                      <p className="text-xs text-[#64748B]">
                        Enable link sharing access before submitting.
                      </p>
                    </div>
                  ) : (
                    <label className="block rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-sm">
                      <span className="block font-semibold text-[#0F172A]">
                        {isCorrectionPhase
                          ? 'Upload Correction File'
                          : msMethod === 'pdf'
                            ? 'Upload Manuscript / Correction File (PDF)'
                            : 'Upload Manuscript / Correction File (DOCX / Word)'}
                      </span>
                      <span className="mt-0.5 block text-xs text-[#64748B]">
                        Maximum file size: 20 MB
                      </span>
                      <input
                        type="file"
                        accept={msMethod === 'pdf' ? '.pdf,application/pdf' : '.doc,.docx'}
                        required
                        disabled={busy}
                        className="mt-3 block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-[#0A2A66] file:px-4 file:py-2.5 file:text-xs file:font-semibold file:text-white"
                        onChange={(e) => {
                          resetAttempt();
                          setSelectedFile(e.target.files?.[0] ?? null);
                        }}
                      />
                    </label>
                  )}

                  <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                    <span>Corrections / Comments (Optional)</span>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      disabled={busy}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Enter any corrections or comments here..."
                      className="block w-full rounded-lg border border-[#D4DAE3] bg-white px-3 py-2 text-sm font-normal text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>
                </>
              ) : (
                <textarea
                  className="block w-full rounded-lg border border-[#D4DAE3] p-3 text-sm"
                  name="content"
                  rows={3}
                  placeholder={labels[kind]}
                  required
                />
              )}

              {progress !== null && (
                <div role="status" className="space-y-1 text-xs text-[#0A2A66]">
                  <progress className="block w-full" max={100} value={progress} />
                  <span>{progress === 100 ? 'Verifying file…' : `Uploading ${progress}%`}</span>
                </div>
              )}

              <Button type="submit" variant="primary" className="min-h-11" disabled={busy}>
                {busy
                  ? 'Uploading…'
                  : isCorrectionPhase
                    ? 'Upload Correction File'
                    : 'Upload File'}
              </Button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

export function ConnectedSubmissionWorkspace({
  api,
  projectId,
  kinds,
  author,
  manuscriptApproved = false,
  onReviewed,
}: {
  api: PublishingOperationsAdapter;
  projectId: string;
  kinds: readonly SubmissionKind[];
  author: boolean;
  manuscriptApproved?: boolean;
  onReviewed?: () => void;
}) {
  return (
    <ConnectedSubmissions
      key={projectId + ':' + (kinds[0] ?? 'manuscript')}
      api={api}
      projectId={projectId}
      kind={kinds[0] ?? 'manuscript'}
      author={author}
      manuscriptApproved={manuscriptApproved}
      onReviewed={onReviewed}
    />
  );
}
