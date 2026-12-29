import { AstralinkLoader } from '../../../../../main/src/components/common/AstralinkLoader';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Download, ExternalLink } from 'lucide-react';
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
    ? 'Google Drive / External Link'
    : item.fileName || item.conceptDescription || item.proposedBio || item.correctionText || labels[item.kind];

export default function ConnectedSubmissions({
  api,
  projectId,
  kind,
  author,
  onReviewed,
}: {
  api: PublishingOperationsAdapter;
  projectId: string;
  kind: SubmissionKind;
  author: boolean;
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
  const [externalVerified, setExternalVerified] = useState(false);

  const [msMethod, setMsMethod] = useState<ManuscriptInputMethod>('docx');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [driveUrl, setDriveUrl] = useState('');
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

  async function upload(file: File, category: Parameters<PublishingOperationsAdapter['reserve']>[2]) {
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
        submissionNotes: '',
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
      setLoad((n) => n + 1);
      onReviewed?.();
    });
  }

  function review(item: ConnectedSubmission, status: string) {
    void run(async () => {
      await api.review(
        projectId,
        item,
        {
          status,
          authorFeedback: feedback,
          externalLinkVerified: externalVerified,
        },
        crypto.randomUUID(),
      );
      setFeedback('');
      setExternalVerified(false);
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

  const canSubmit =
    !latest || ['corrections_requested', 'approved', 'rejected'].includes(latest.workflowStatus);
  const isUnderReview = latest?.workflowStatus === 'under_review';
  const canReview =
    latest && ['pending_review', 'resubmitted', 'under_review'].includes(latest.workflowStatus);
  const visibleItems = [
    ...new Map([...(latest ? [latest] : []), ...items].map((item) => [item.id, item])).values(),
  ].sort((a, b) => b.versionNumber - a.versionNumber);

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-lg border border-[#F5C2C7] bg-[#FFF5F5] px-3.5 py-2.5 text-sm text-[#B42318]">
          {error}
        </p>
      )}

      {loading ? (
        <AstralinkLoader label="Loading manuscript…" />
      ) : (
        <>
          {visibleItems.length > 0 && (
            <ul className="divide-y divide-[#EEF2F6] rounded-xl border border-[#E5E9F0] bg-white px-4">
              {visibleItems.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-semibold text-[#0F172A]">
                        {summarize(item)} (v{item.versionNumber})
                      </strong>
                      <Status
                        label={
                          item.id === approvedVersionId
                            ? 'Approved'
                            : statusLabel(item.workflowStatus)
                        }
                        tone={item.workflowStatus === 'approved' ? 'success' : 'neutral'}
                      />
                    </div>
                    {item.authorFeedback && (
                      <p className="text-xs text-[#AD5528]">Note: {item.authorFeedback}</p>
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
                    {item.fileId && (item.workflowStatus === 'approved' || !author) && (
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
              ))}
            </ul>
          )}

          {canSubmit && (
            <form className="space-y-3.5 rounded-xl border border-[#E5E9F0] bg-white p-4" onSubmit={handleSubmit}>
              {kind === 'manuscript' ? (
                <>
                  <label className="block space-y-1.5 text-sm font-semibold text-[#0F172A]">
                    <span>Choose upload method</span>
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
                      <option value="docx">DOCX / Word File Upload (Max 20 MB)</option>
                      <option value="pdf">PDF File Upload (Max 20 MB)</option>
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
                        Make sure link sharing access is enabled for Astralink Publishing before submitting.
                      </p>
                    </div>
                  ) : (
                    <label className="block rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-sm">
                      <span className="block font-semibold text-[#0F172A]">
                        {msMethod === 'pdf' ? 'Select PDF Manuscript' : 'Select DOCX / Word Manuscript'}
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
                {busy ? 'Uploading…' : latest ? 'Upload Updated Manuscript' : 'Upload Manuscript'}
              </Button>
            </form>
          )}

          {!author && files.some((f) => f.category === 'manuscript') && (
            <div className="space-y-2 rounded-xl border border-[#E5E9F0] bg-white p-4">
              <h3 className="text-sm font-semibold text-[#0F172A]">Uploaded Manuscript Files</h3>
              {files
                .filter((f) => f.category === 'manuscript')
                .map((file) => (
                  <div key={file.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      {file.name} · v{file.version}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Status label={statusLabel(file.status)} />
                      {file.status === 'quarantined' && (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api.clearFile(projectId, file, crypto.randomUUID());
                              setLoad((n) => n + 1);
                            })
                          }
                        >
                          Verify File
                        </Button>
                      )}
                      {file.status === 'approved' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          leadingIcon={<Download className="size-3.5" />}
                          onClick={() => void run(() => api.download(projectId, file.id, file.name))}
                        >
                          Download
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {!author && canReview && latest && (
            <div className="space-y-3 rounded-xl border border-[#E5E9F0] bg-white p-4">
              <textarea
                className="block w-full rounded-lg border border-[#D4DAE3] p-2.5 text-sm"
                rows={2}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Note for author (required only if requesting re-upload)"
              />
              {isUnderReview && latest.externalUrl && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={externalVerified}
                    onChange={(e) => setExternalVerified(e.target.checked)}
                  />
                  <span>I opened and verified the Google Drive link</span>
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                {!isUnderReview && (
                  <Button size="sm" disabled={busy} onClick={() => review(latest, 'under_review')}>
                    Start Review
                  </Button>
                )}
                {isUnderReview && (
                  <>
                    <Button size="sm" variant="primary" disabled={busy} onClick={() => review(latest, 'approved')}>
                      Approve Manuscript
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !feedback.trim()}
                      onClick={() => review(latest, 'corrections_requested')}
                    >
                      Request Re-upload
                    </Button>
                  </>
                )}
              </div>
            </div>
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
  onReviewed,
}: {
  api: PublishingOperationsAdapter;
  projectId: string;
  kinds: readonly SubmissionKind[];
  author: boolean;
  onReviewed?: () => void;
}) {
  return (
    <ConnectedSubmissions
      key={projectId + ':' + (kinds[0] ?? 'manuscript')}
      api={api}
      projectId={projectId}
      kind={kinds[0] ?? 'manuscript'}
      author={author}
      onReviewed={onReviewed}
    />
  );
}
