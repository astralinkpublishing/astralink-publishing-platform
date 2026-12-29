import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Hash,
  Image as ImageIcon,
  Send,
  Truck,
  Upload,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { Button, InlineFeedback, Input, Select } from '../../design-system';
import type { Author } from '../authors/crmModel';
import type { OpsState } from '../books/distributionModel';
import ConnectedSubmissions from '../submissions/components/ConnectedSubmissions';
import { reviewManuscript, submitManuscript } from '../submissions/submissionsStore';
import type { AuthorSubmissionsState } from '../submissions/types';
import { formatFileSize } from '../submissions/validation';
import {
  AUTHOR_COPIES_TRACKER_LABELS,
  COVER_SLOT_IDS,
  COVER_SLOT_LABELS,
  ISBN_TRACKER_LABELS,
  PLATFORM_DEFINITIONS,
  ensureEditionIsbnRecord,
  formatShortDate,
  getAvailableCoverSamples,
  getPrimaryFormattedProof,
  normalizeAuthorCopiesStatus,
  resolveFormattedProofRoundInfo,
  sendCoverSamplesToAuthor,
  uploadCoverSampleSlot,
  uploadDraftPartFile,
  validateAllotmentFile,
  validateIsbn13,
  validatePlatformUrl,
} from './bookProductionModel';
import type {
  AuthorCopiesDispatchStatus,
  BookCoverState,
  BookDraftPart,
  BookProductionNotification,
  BookProductionState,
  BookProductionSummary,
  BookStageId,
  CoverSlotId,
  EditionIsbnRecord,
  PlatformLinkKey,
  PublishingProgressState,
} from './bookProductionModel';
import { readFileAsDataUrl } from './imageCompression';
import { addEdition, currentVersion, formats } from './projectModel';
import type { Format, Project, ProjectState } from './projectModel';

export function BookCoverArt({
  title,
  imageUrl,
  fileName,
  size = 'md',
}: {
  title: string;
  authorName: string;
  imageUrl?: string | null;
  fileName?: string | null;
  version?: number;
  size?: 'thumb' | 'sm' | 'md' | 'lg' | 'option';
}) {
  const sizeClass =
    size === 'thumb'
      ? 'book-cover-art book-cover-art--thumb'
      : size === 'sm'
        ? 'book-cover-art book-cover-art--sm'
        : size === 'option'
          ? 'book-cover-art book-cover-art--option'
          : 'book-cover-art book-cover-art--md';
  if (imageUrl) {
    return (
      <div className={sizeClass} aria-label={`${title} cover`}>
        <img src={imageUrl} alt={title} className="h-full w-full object-cover" />
      </div>
    );
  }
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <div className={`${sizeClass} book-cover-art--placeholder`}>
      {size === 'thumb' ? <span>{initials || 'BK'}</span> : <span>{fileName || 'No cover'}</span>}
    </div>
  );
}

type PushNotifFn = (
  input: Omit<BookProductionNotification, 'id' | 'read' | 'readAt' | 'createdAt'>,
) => void;

async function downloadStaffOrPreviewFile(
  demo: boolean,
  publishingApi: PublishingOperationsAdapter | undefined,
  projectId: string,
  fileId: string | null | undefined,
  fallbackUrl: string | null | undefined,
  fileName: string,
) {
  if (!demo && publishingApi && fileId) {
    await publishingApi.download(projectId, fileId, fileName);
    return;
  }
  if (fallbackUrl) {
    const a = document.createElement('a');
    a.href = fallbackUrl;
    a.download = fileName;
    a.click();
    return;
  }
  const blob = new Blob([`File record: ${fileName}`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/* -------------------------------------------------------------------------- */
/* Admin Step 1: Manuscript                                                   */
/* -------------------------------------------------------------------------- */

export function ManuscriptStageView({
  project,
  projects,
  submissions,
  summary,
  active,
  demo,
  publishingApi,
  onUpdateSubmissions,
  onPersistedProject,
}: {
  project: Project;
  author: Author | undefined;
  projects: ProjectState;
  submissions: AuthorSubmissionsState;
  summary: BookProductionSummary;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
  onUpdateProjects: (next: ProjectState) => void;
  onUpdateSubmissions: (nextSubmissions: AuthorSubmissionsState, nextProjects?: ProjectState) => void;
  onPersistedProject?: (project: Project) => void;
}) {
  const [demoFileName, setDemoFileName] = useState('');
  const [notice, setNotice] = useState('');

  if (!demo && publishingApi) {
    return (
      <div className="book-stage-content">
        <section className="book-stage-section">
          <div className="book-stage-section__head">
            <div>
              <h2>1. Author Manuscript</h2>
              <p className="book-stage-muted">
                Download the author&apos;s uploaded Word / PDF manuscript or open their Google Drive link.
              </p>
            </div>
          </div>
          <ConnectedSubmissions
            projectId={project.id}
            kind="manuscript"
            author={false}
            api={publishingApi}
            onReviewed={() => onPersistedProject?.(project)}
          />
        </section>
      </div>
    );
  }

  const latest = submissions.manuscripts
    .filter((m) => m.projectId === project.id)
    .sort((a, b) => b.versionNumber - a.versionNumber)[0];
  const latestVer = currentVersion(project, 'manuscript', null);

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>1. Author Manuscript</h2>
            <p className="book-stage-muted">{summary.stages.manuscript.detail}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E9F0] bg-white p-4">
          <div className="flex items-center gap-3">
            <FileText className="size-5 text-[#0A2A66]" />
            <div>
              <strong className="block text-sm text-[#242A30]">
                {latest?.fileName ?? latestVer?.name ?? 'No manuscript uploaded yet'}
              </strong>
              {latest?.sizeBytes && (
                <span className="text-xs text-[#606B75]">{formatFileSize(latest.sizeBytes)}</span>
              )}
            </div>
          </div>
          {(latest || latestVer) && (
            <div className="flex flex-wrap gap-2">
              {latest?.externalUrl ? (
                <a
                  href={latest.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D4DAE3] px-3 text-xs font-semibold text-[#0A2A66]"
                >
                  <span>Open Google Drive Link</span>
                  <ExternalLink className="size-3.5" />
                </a>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Download className="size-3.5" />}
                  onClick={() =>
                    void downloadStaffOrPreviewFile(
                      true,
                      undefined,
                      project.id,
                      null,
                      null,
                      latest?.fileName ?? latestVer?.name ?? 'manuscript.docx',
                    )
                  }
                >
                  Download
                </Button>
              )}
              {active && latest && latest.reviewStatus !== 'approved' && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const res = reviewManuscript(
                      submissions,
                      projects,
                      {
                        manuscriptId: latest.id,
                        decision: 'approved',
                        reviewNotes: 'Approved',
                        reviewer: 'Admin',
                      },
                      new Date().toISOString(),
                      { mode: 'preview' },
                    );
                    onUpdateSubmissions(res.submissions, res.projects);
                    setNotice('Manuscript approved.');
                  }}
                >
                  Approve
                </Button>
              )}
            </div>
          )}
        </div>

        {active && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!demoFileName.trim()) return;
              const res = submitManuscript(
                submissions,
                projects,
                {
                  projectId: project.id,
                  authorId: project.authorId,
                  method: 'direct_upload',
                  fileName: demoFileName.trim(),
                  sizeBytes: 120000,
                  submissionNotes: '',
                  assignedEditor: 'Admin',
                  previewExcerpt: '',
                },
                new Date().toISOString(),
                { mode: 'preview' },
              );
              onUpdateSubmissions(res.submissions, res.projects);
              setDemoFileName('');
              setNotice('Uploaded in preview.');
            }}
          >
            <Input
              label="Preview manuscript filename"
              placeholder="manuscript.docx"
              value={demoFileName}
              onChange={(e) => setDemoFileName(e.target.value)}
            />
            <Button type="submit" size="sm" variant="secondary">
              Simulate Upload
            </Button>
          </form>
        )}
        {notice && <InlineFeedback tone="success" message={notice} onDismiss={() => setNotice('')} />}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Step 2: Cover Idea (Read-Only View of Author's 3 Boxes + Image)      */
/* -------------------------------------------------------------------------- */

export function CoverIdeaStageView({
  project,
  coverState,
  demo,
  publishingApi,
}: {
  project: Project;
  coverState: BookCoverState;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}) {
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const prefs = coverState.preferences;
  const hasAny =
    Boolean(prefs.concept || prefs.colors || prefs.suggestions || prefs.style) ||
    prefs.referenceImages.length > 0;

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>2. Author&apos;s Cover Idea</h2>
            <p className="book-stage-muted">
              Cover description and reference image submitted by the author from the Author Portal.
            </p>
          </div>
          {prefs.updatedAt && (
            <span className="text-xs text-[#606B75]">Updated {formatShortDate(prefs.updatedAt)}</span>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-[#B2491F]">{error}</p>}

        {!hasAny ? (
          <p className="book-stage-muted">The author has not submitted a cover idea yet.</p>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[#E5E9F0] bg-white p-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold text-[#606B75]">1. Cover Idea / Description</dt>
                <dd className="mt-1 whitespace-pre-wrap text-sm text-[#242A30]">
                  {prefs.concept || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#606B75]">2. Colour &amp; Mood Preference</dt>
                <dd className="mt-1 text-sm text-[#242A30]">{prefs.colors || prefs.style || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#606B75]">3. Special Note for Designer</dt>
                <dd className="mt-1 text-sm text-[#242A30]">{prefs.suggestions || '—'}</dd>
              </div>
            </dl>

            {prefs.referenceImages.length > 0 && (
              <div className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-2.5">
                <h3 className="text-sm font-semibold text-[#242A30]">Uploaded Idea Images</h3>
                <ul className="divide-y divide-[#EEF2F6]">
                  {prefs.referenceImages.map((img) => (
                    <li key={img.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <span className="text-sm text-[#242A30]">{img.fileName}</span>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === img.id}
                        leadingIcon={<Download className="size-3.5" />}
                        onClick={async () => {
                          setError('');
                          setBusyId(img.id);
                          try {
                            await downloadStaffOrPreviewFile(
                              demo,
                              publishingApi,
                              project.id,
                              img.fileId,
                              img.previewUrl,
                              img.fileName,
                            );
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to download image.');
                          } finally {
                            setBusyId('');
                          }
                        }}
                      >
                        Download Image
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Step 3: Formatted Proof Approval (Single Full Proof · Max 3 Rounds)  */
/* -------------------------------------------------------------------------- */

export function FormattedProofStageView({
  project,
  draftParts,
  onChangeDraftParts,
  onProductionUpdated,
  onPushNotification,
  active,
  demo,
  publishingApi,
}: {
  project: Project;
  draftParts: BookDraftPart[];
  onChangeDraftParts: (next: BookDraftPart[]) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}) {
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [dlBusy, setDlBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const part = getPrimaryFormattedProof(draftParts, project);
  const roundInfo = resolveFormattedProofRoundInfo(part);
  const nextSendRound =
    part.status === 'changes_requested'
      ? Math.min(3, (part.correctionAttemptsUsed ?? 1) + 1)
      : roundInfo.currentRound;

  async function handleUploadAndSendProof() {
    setError('');
    setNotice('');
    if (!proofFile) {
      setError('Select the formatted manuscript file (PDF or DOCX / Word) first.');
      return;
    }
    const ext = proofFile.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['pdf', 'doc', 'docx'].includes(ext)) {
      setError('Upload a PDF or Word (.docx / .doc) file.');
      return;
    }
    setBusy(true);
    try {
      if (!demo && publishingApi) {
        const cleared = await publishingApi.uploadAndClearStaffFile(
          project.id,
          proofFile,
          'book_draft',
        );
        let latestState: BookProductionState | null = null;
        for (const extra of draftParts.slice(1)) {
          if (extra.status === 'not_started' && !extra.fileId) {
            latestState = await publishingApi.updateDraftParts(project.id, {
              action: 'remove_part',
              partId: extra.id,
            });
          }
        }
        latestState = await publishingApi.updateDraftParts(project.id, {
          action: 'attach_file',
          partId: part.id,
          fileId: cleared.id,
          sendImmediately: true,
        });
        onProductionUpdated?.(latestState);
      } else {
        const fileUrl = await readFileAsDataUrl(proofFile);
        const nowIso = new Date().toISOString();
        const updated = uploadDraftPartFile([part], part.id, proofFile.name, nowIso, {
          fileUrl,
          sendImmediately: true,
        });
        onChangeDraftParts(updated);
        onPushNotification?.({
          dedupeKey: `draft_sent:${project.id}:${part.id}:v${updated[0]?.version ?? 1}`,
          eventType: 'draft_sent_for_approval',
          recipientRole: 'author',
          projectId: project.id,
          authorId: project.authorId,
          bookTitle: project.title,
          targetStage: 'draft',
          targetItemId: part.id,
          title: `Round ${nextSendRound} formatted proof is ready`,
          message: `Download and review your formatted manuscript for "${project.title}".`,
        });
      }
      setProofFile(null);
      setNotice(`Round ${nextSendRound} formatted file uploaded and sent to the author.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send formatted proof.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>3. Formatted Proof Approval (3-Round System)</h2>
            <p className="book-stage-muted">
              Send the ready manuscript to the author. Rounds 1 &amp; 2 allow author suggestions/correction files; Round 3 is the final approval file.
            </p>
          </div>
          <span className="rounded-full bg-[#EEF3FB] px-3 py-1 text-xs font-semibold text-[#0A2A66]">
            {part.status === 'approved'
              ? 'Approved by Author'
              : `Round ${roundInfo.currentRound} of 3 · ${roundInfo.attemptsUsed}/2 corrections used`}
          </span>
        </div>

        {error && <p role="alert" className="text-sm text-[#B2491F]">{error}</p>}
        {notice && <p role="status" className="text-sm text-[#1E6B42]">{notice}</p>}

        <div className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong className="block text-sm font-semibold text-[#242A30]">
                {part.fileName
                  ? `${part.fileName} (Round ${roundInfo.currentRound})`
                  : 'No formatted proof sent yet'}
              </strong>
              <span className="text-xs text-[#606B75]">
                Status:{' '}
                {part.status === 'approved'
                  ? `Approved${part.respondedAt ? ` on ${formatShortDate(part.respondedAt)}` : ''}`
                  : part.status === 'changes_requested'
                    ? 'Author sent corrections — upload revised file below'
                    : part.status === 'awaiting_approval'
                      ? 'Sent to author — awaiting response'
                      : 'Not sent'}
              </span>
            </div>

            {part.fileName && (
              <Button
                size="sm"
                variant="secondary"
                loading={dlBusy === 'proof'}
                leadingIcon={<Download className="size-3.5" />}
                onClick={async () => {
                  setDlBusy('proof');
                  try {
                    await downloadStaffOrPreviewFile(
                      demo,
                      publishingApi,
                      project.id,
                      part.fileId,
                      part.fileUrl,
                      part.fileName,
                    );
                  } finally {
                    setDlBusy('');
                  }
                }}
              >
                Download Sent File
              </Button>
            )}
          </div>

          {part.feedback && (
            <div className="rounded-lg border border-[#F3D0B8] bg-[#FFF4EC] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#B2491F]">
                <span>Author Suggestions (Attempt {roundInfo.attemptsUsed} of 2)</span>
                {part.respondedAt && <span>{formatShortDate(part.respondedAt)}</span>}
              </div>
              <p className="whitespace-pre-wrap text-sm text-[#242A30]">{part.feedback}</p>
              {part.correctionFileId && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={dlBusy === 'corr'}
                  leadingIcon={<Download className="size-3.5" />}
                  onClick={async () => {
                    setDlBusy('corr');
                    try {
                      await downloadStaffOrPreviewFile(
                        demo,
                        publishingApi,
                        project.id,
                        part.correctionFileId,
                        null,
                        part.correctionFileName || 'Author-Corrections.docx',
                      );
                    } finally {
                      setDlBusy('');
                    }
                  }}
                >
                  Download Author Correction File ({part.correctionFileName || 'File'})
                </Button>
              )}
            </div>
          )}
        </div>

        {active && part.status !== 'approved' && (
          <div className="rounded-xl border border-[#E5E9F0] bg-[#F8FAFC] p-4 space-y-3">
            <strong className="block text-sm font-semibold text-[#242A30]">
              {nextSendRound >= 3
                ? 'Send Round 3 Final Manuscript (Approval / Call Only)'
                : `Send Round ${nextSendRound} Formatted Manuscript to Author`}
            </strong>
            <div className="flex flex-wrap items-center gap-3">
              <label className="book-file-picker cursor-pointer">
                <Upload className="mr-2 size-4" />
                <span>{proofFile ? proofFile.name : 'Choose PDF or Word File'}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                disabled={!proofFile}
                leadingIcon={<Send className="size-3.5" />}
                onClick={() => void handleUploadAndSendProof()}
              >
                {nextSendRound >= 3 ? 'Upload & Send Final File' : `Upload & Send Round ${nextSendRound}`}
              </Button>
            </div>
          </div>
        )}

        {part.history.length > 0 && (
          <details className="rounded-xl border border-[#E5E9F0] bg-white p-3.5 text-sm">
            <summary className="cursor-pointer font-semibold text-[#242A30]">
              Previous Rounds ({part.history.length})
            </summary>
            <ul className="mt-2 divide-y divide-[#EEF2F6]">
              {[...part.history].reverse().map((h, idx) => (
                <li key={`${h.version}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <strong>
                      Round {h.round ?? h.version}: {h.fileName}
                    </strong>
                    {h.feedback && <p className="text-[#606B75]">Author note: {h.feedback}</p>}
                  </div>
                  {h.correctionFileId && (
                    <Button
                      size="sm"
                      variant="ghost"
                      leadingIcon={<Download className="size-3.5" />}
                      onClick={() =>
                        void downloadStaffOrPreviewFile(
                          demo,
                          publishingApi,
                          project.id,
                          h.correctionFileId,
                          null,
                          h.correctionFileName || `Round-${h.version}-Corrections`,
                        )
                      }
                    >
                      Correction File
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Step 4: Cover Approval (Upload 3 Cover Files & Send to Author)       */
/* -------------------------------------------------------------------------- */

export function BookCoverStageView({
  project,
  coverState,
  onChangeCoverState,
  onProductionUpdated,
  onPushNotification,
  active,
  demo,
  publishingApi,
}: {
  project: Project;
  author?: Author;
  coverState: BookCoverState;
  onChangeCoverState: (next: BookCoverState) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}) {
  const [busySlot, setBusySlot] = useState<CoverSlotId | 'send' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const available = getAvailableCoverSamples(coverState);
  const coverApproved = coverState.approvalStatus === 'approved' || project.publishedDemo;

  async function handleUploadSlot(slot: CoverSlotId, file: File) {
    setError('');
    setNotice('');
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) {
      setError('Upload JPG, PNG, WebP, or PDF for cover options.');
      return;
    }
    setBusySlot(slot);
    try {
      if (!demo && publishingApi) {
        const cleared = await publishingApi.uploadAndClearStaffFile(project.id, file, 'cover_sample');
        const updated = await publishingApi.updateCover(project.id, {
          action: 'upload_sample',
          slot,
          fileId: cleared.id,
        });
        onProductionUpdated?.(updated);
      } else {
        const previewUrl = file.type.startsWith('image/') ? await readFileAsDataUrl(file) : null;
        onChangeCoverState(
          uploadCoverSampleSlot(coverState, slot, { fileName: file.name, previewUrl }, new Date().toISOString()),
        );
      }
      setNotice(`Uploaded ${file.name} to ${COVER_SLOT_LABELS[slot]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload cover file.');
    } finally {
      setBusySlot(null);
    }
  }

  async function handleSendAll() {
    setError('');
    setNotice('');
    setBusySlot('send');
    try {
      if (!demo && publishingApi) {
        const updated = await publishingApi.updateCover(project.id, { action: 'send_samples' });
        onProductionUpdated?.(updated);
      } else {
        const next = sendCoverSamplesToAuthor(coverState, new Date().toISOString());
        onChangeCoverState(next);
        onPushNotification?.({
          dedupeKey: `cover_samples:${project.id}:${Date.now()}`,
          eventType: 'cover_samples_ready',
          recipientRole: 'author',
          projectId: project.id,
          authorId: project.authorId,
          bookTitle: project.title,
          targetStage: 'cover',
          title: 'Cover options ready for approval',
          message: `Download and approve 1 of the cover options for "${project.title}".`,
        });
      }
      setNotice('Cover files sent to the author for selection and approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send cover files.');
    } finally {
      setBusySlot(null);
    }
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>4. Cover Approval (3 Cover Options)</h2>
            <p className="book-stage-muted">
              Upload 3 cover files and send them to the author. The author downloads all 3 and approves 1 final cover.
            </p>
          </div>
          {coverApproved && coverState.approvedSlot && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#116344]">
              <CheckCircle2 className="size-3.5" />
              <span>Approved: {COVER_SLOT_LABELS[coverState.approvedSlot]}</span>
            </span>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-[#B2491F]">{error}</p>}
        {notice && <p role="status" className="text-sm text-[#1E6B42]">{notice}</p>}

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          {COVER_SLOT_IDS.map((slot) => {
            const sample = coverState.samples[slot];
            const isApproved = coverApproved && coverState.approvedSlot === slot;
            return (
              <div
                key={slot}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E9F0] bg-white p-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm font-semibold text-[#242A30]">{sample.label}</strong>
                    {isApproved && (
                      <span className="text-xs font-semibold text-[#1E6B42]">Approved</span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[#606B75]">
                    {sample.fileName || 'No file uploaded yet'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {active && (
                    <label className="book-file-picker book-file-picker--sm cursor-pointer">
                      <ImageIcon className="mr-1.5 size-3.5" />
                      <span>
                        {busySlot === slot ? 'Uploading…' : sample.fileName ? 'Replace' : 'Upload File'}
                      </span>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf"
                        className="sr-only"
                        disabled={busySlot !== null}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadSlot(slot, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}

                  {sample.fileName && (
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Download className="size-3.5" />}
                      onClick={() =>
                        void downloadStaffOrPreviewFile(
                          demo,
                          publishingApi,
                          project.id,
                          sample.fileId,
                          sample.previewUrl,
                          sample.fileName,
                        )
                      }
                    >
                      Download
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {active && available.length > 0 && !coverApproved && (
          <Button
            variant="primary"
            loading={busySlot === 'send'}
            leadingIcon={<Send className="size-4" />}
            onClick={() => void handleSendAll()}
          >
            Send {available.length} Cover {available.length === 1 ? 'File' : 'Files'} to Author
          </Button>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Step 5: ISBN (Awaiting Apply -> Applied -> Allotted + Document)      */
/* -------------------------------------------------------------------------- */

export function IsbnStageView({
  project,
  projects,
  isbnRecords,
  onChangeIsbnRecords,
  onProductionUpdated,
  onUpdateProjects,
  active,
  demo,
  publishingApi,
}: {
  project: Project;
  author?: Author;
  projects: ProjectState;
  isbnRecords: Record<string, EditionIsbnRecord>;
  onChangeIsbnRecords: (next: Record<string, EditionIsbnRecord>) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  onUpdateProjects: (next: ProjectState) => void;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [isbnDrafts, setIsbnDrafts] = useState<Record<string, string>>({});
  const [allotmentFiles, setAllotmentFiles] = useState<Record<string, File | null>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newFormat, setNewFormat] = useState<Format>('paperback');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function markApplied(editionId: string) {
    setError('');
    setNotice('');
    if (!demo && publishingApi) {
      setBusyId(editionId);
      try {
        const updated = await publishingApi.updateIsbn(project.id, {
          action: 'mark_applied',
          editionId,
          applicationDate: todayIso,
        });
        onProductionUpdated?.(updated);
        setNotice('ISBN status updated to Applied.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to mark applied.');
      } finally {
        setBusyId(null);
      }
      return;
    }
    const ed = project.editions.find((e) => e.id === editionId);
    if (!ed) return;
    const cur = ensureEditionIsbnRecord(isbnRecords, ed, project.publishedDemo);
    onChangeIsbnRecords({
      ...isbnRecords,
      [editionId]: {
        ...cur,
        status: 'awaiting_allotment',
        applicationStatus: 'submitted',
        applicationDate: todayIso,
      },
    });
    setNotice('ISBN status updated to Applied.');
  }

  async function saveAllotted(editionId: string) {
    setError('');
    setNotice('');
    const check = validateIsbn13(isbnDrafts[editionId] ?? '');
    if (!check.valid) {
      setError(check.error ?? 'Enter a valid 13-digit ISBN.');
      return;
    }
    const file = allotmentFiles[editionId];
    const existing = isbnRecords[editionId];
    if (!file && !existing?.allotmentFileName) {
      setError('Upload the ISBN allotment document first.');
      return;
    }
    if (file) {
      const fCheck = validateAllotmentFile(file.name, file.size, file.type);
      if (!fCheck.valid) {
        setError(fCheck.error ?? 'Invalid allotment file.');
        return;
      }
    }

    if (!demo && publishingApi) {
      setBusyId(editionId);
      try {
        let allotmentFileId = existing?.allotmentFileId ?? null;
        if (file) {
          const cleared = await publishingApi.uploadAndClearStaffFile(
            project.id,
            file,
            'isbn_allotment',
          );
          allotmentFileId = cleared.id;
        }
        const updated = await publishingApi.updateIsbn(project.id, {
          action: 'record_received',
          editionId,
          isbnNumber: check.normalized,
          allotmentFileId,
        });
        onProductionUpdated?.(updated);
        setNotice(`ISBN ${check.normalized} marked Allotted and document shared with author.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save ISBN.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    const ed = project.editions.find((e) => e.id === editionId);
    if (!ed) return;
    const cur = ensureEditionIsbnRecord(isbnRecords, ed, project.publishedDemo);
    const previewUrl = file ? await readFileAsDataUrl(file) : cur.allotmentPreviewUrl;
    onChangeIsbnRecords({
      ...isbnRecords,
      [editionId]: {
        ...cur,
        status: 'isbn_received',
        applicationStatus: 'received',
        isbnNumber: check.normalized,
        allotmentFileName: file?.name ?? cur.allotmentFileName,
        allotmentPreviewUrl: previewUrl,
      },
    });
    setNotice(`ISBN ${check.normalized} marked Allotted.`);
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>5. ISBN Tracker</h2>
            <p className="book-stage-muted">
              Update status from Awaiting Apply → Applied → Allotted and attach the downloadable document.
            </p>
          </div>
          {demo && active && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                onUpdateProjects(
                  addEdition(projects, project.id, { format: newFormat, language: 'English' }, new Date().toISOString()),
                );
              }}
            >
              <Select
                value={newFormat}
                onValueChange={(v) => setNewFormat(v as Format)}
                options={[
                  { value: 'paperback', label: 'Paperback' },
                  { value: 'hardcover', label: 'Hardcover' },
                  { value: 'ebook', label: 'Ebook' },
                ]}
              />
              <Button type="submit" size="sm" variant="secondary">
                Add Edition
              </Button>
            </form>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-[#B2491F]">{error}</p>}
        {notice && <p role="status" className="text-sm text-[#1E6B42]">{notice}</p>}

        {project.editions.map((edition) => {
          const rec = ensureEditionIsbnRecord(isbnRecords, edition, project.publishedDemo);
          return (
            <div key={edition.id} className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Hash className="size-4 text-[#0A2A66]" />
                  <strong className="text-sm font-semibold text-[#242A30]">
                    {formats[edition.format]} · {edition.language}
                  </strong>
                </div>
                <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 text-xs font-semibold text-[#0A2A66]">
                  {ISBN_TRACKER_LABELS[rec.status]}
                </span>
              </div>

              {active && rec.status === 'not_applied' && (
                <Button
                  size="sm"
                  variant="primary"
                  loading={busyId === edition.id}
                  onClick={() => void markApplied(edition.id)}
                >
                  Mark as Applied
                </Button>
              )}

              {active && rec.status === 'awaiting_allotment' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input
                    label="Allotted ISBN-13"
                    placeholder="978-93-12345-67-2"
                    value={isbnDrafts[edition.id] ?? rec.isbnNumber}
                    onChange={(e) =>
                      setIsbnDrafts((prev) => ({ ...prev, [edition.id]: e.target.value }))
                    }
                  />
                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-[#242A30]">
                      Allotment Document (PDF / Image)
                    </span>
                    <label className="book-file-picker w-full cursor-pointer">
                      <Upload className="mr-2 size-4" />
                      <span className="truncate">
                        {allotmentFiles[edition.id]?.name || rec.allotmentFileName || 'Choose Document'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp"
                        className="sr-only"
                        onChange={(e) =>
                          setAllotmentFiles((prev) => ({
                            ...prev,
                            [edition.id]: e.target.files?.[0] ?? null,
                          }))
                        }
                      />
                    </label>
                  </div>
                  <div className="flex items-end">
                    <Button
                      size="sm"
                      variant="primary"
                      loading={busyId === edition.id}
                      onClick={() => void saveAllotted(edition.id)}
                    >
                      Mark Allotted &amp; Share Document
                    </Button>
                  </div>
                </div>
              )}

              {rec.status === 'isbn_received' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-mono font-semibold text-[#242A30]">{rec.isbnNumber}</span>
                  {(rec.allotmentFileId || rec.allotmentFileName) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Download className="size-3.5" />}
                      onClick={() =>
                        void downloadStaffOrPreviewFile(
                          demo,
                          publishingApi,
                          project.id,
                          rec.allotmentFileId,
                          rec.allotmentPreviewUrl,
                          rec.allotmentFileName || 'ISBN-Allotment.pdf',
                        )
                      }
                    >
                      Download Document
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Step 6: Author Copies (Not Applicable / Awaiting / Ready / Dispatched)*/
/* -------------------------------------------------------------------------- */

export function AuthorCopiesStageView({
  project,
  publishingProgress,
  onChangePublishingProgress,
  onProductionUpdated,
  demo,
  publishingApi,
}: {
  project: Project;
  publishingProgress: PublishingProgressState;
  onChangePublishingProgress: (next: PublishingProgressState) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}) {
  const initial = publishingProgress.authorCopiesDispatch ?? {
    count: 0,
    courier: '',
    trackingId: '',
    dispatchedAt: null,
    status: 'awaiting' as AuthorCopiesDispatchStatus,
  };
  const [status, setStatus] = useState<AuthorCopiesDispatchStatus>(
    normalizeAuthorCopiesStatus(initial),
  );
  const [count, setCount] = useState(String(initial.count ?? 0));
  const [courier, setCourier] = useState(initial.courier ?? '');
  const [trackingId, setTrackingId] = useState(initial.trackingId ?? '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function handleSave() {
    setError('');
    setNotice('');
    const parsedCount = status === 'not_applicable' ? 0 : Math.max(0, Number.parseInt(count || '0', 10) || 0);
    const payload = {
      status,
      count: parsedCount,
      courier: status === 'not_applicable' ? '' : courier.trim(),
      trackingId: status === 'not_applicable' ? '' : trackingId.trim(),
    };

    if (!demo && publishingApi) {
      setBusy(true);
      try {
        const updated = await publishingApi.updatePublishing(project.id, {
          action: 'save_author_copies',
          ...payload,
        });
        onProductionUpdated?.(updated);
        setNotice('Author copies tracker updated.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update author copies.');
      } finally {
        setBusy(false);
      }
      return;
    }

    onChangePublishingProgress({
      ...publishingProgress,
      authorCopiesDispatch: {
        ...payload,
        dispatchedAt: status === 'dispatched' ? new Date().toISOString() : null,
      },
    });
    setNotice('Author copies tracker updated.');
  }

  const normalized = normalizeAuthorCopiesStatus({ count: Number(count) || 0, courier, trackingId, dispatchedAt: null, status });

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>6. Author Copies</h2>
            <p className="book-stage-muted">
              Set Not Applicable if copies are not included, or update Awaiting → Ready → Dispatched with Tracking ID.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FB] px-3 py-1 text-xs font-semibold text-[#0A2A66]">
            <Truck className="size-3.5" />
            <span>{AUTHOR_COPIES_TRACKER_LABELS[normalized]}</span>
          </span>
        </div>

        {error && <p role="alert" className="text-sm text-[#B2491F]">{error}</p>}
        {notice && <p role="status" className="text-sm text-[#1E6B42]">{notice}</p>}

        <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-[#E5E9F0] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs font-semibold text-[#242A30]">
            <span>Tracker Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AuthorCopiesDispatchStatus)}
              className="block min-h-10 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-normal"
            >
              <option value="not_applicable">Not Applicable</option>
              <option value="awaiting">Awaiting</option>
              <option value="ready">Ready</option>
              <option value="dispatched">Dispatched</option>
            </select>
          </label>

          {status !== 'not_applicable' && (
            <>
              <label className="space-y-1 text-xs font-semibold text-[#242A30]">
                <span>Copies Count</span>
                <input
                  type="number"
                  min={0}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                  className="block min-h-10 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-normal"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#242A30]">
                <span>Courier Name (Optional)</span>
                <input
                  type="text"
                  placeholder="e.g. BlueDart / India Post"
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  className="block min-h-10 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-normal"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#242A30]">
                <span>Tracking ID</span>
                <input
                  type="text"
                  placeholder="Enter Tracking ID"
                  value={trackingId}
                  onChange={(e) => setTrackingId(e.target.value)}
                  className="block min-h-10 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-normal"
                />
              </label>
            </>
          )}
        </div>

        <Button variant="primary" size="sm" loading={busy} onClick={() => void handleSave()}>
          Save Author Copies Status
        </Button>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Step 7: Published Links                                              */
/* -------------------------------------------------------------------------- */

export function PublishedLinksStageView({
  project,
  publishingProgress,
  onChangePublishingProgress,
  onProductionUpdated,
  onPushNotification,
  demo,
  publishingApi,
}: {
  project: Project;
  ops?: OpsState;
  summary?: BookProductionSummary;
  publishingProgress: PublishingProgressState;
  onChangePublishingProgress: (next: PublishingProgressState) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
  onPersistedProject?: (project: Project) => void;
}) {
  const [urlDrafts, setUrlDrafts] = useState<Partial<Record<PlatformLinkKey, string>>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function saveLink(platform: PlatformLinkKey) {
    setError('');
    setNotice('');
    const raw = urlDrafts[platform] ?? publishingProgress.platformLinks[platform]?.url ?? '';
    const check = validatePlatformUrl(platform, raw);
    if (!check.valid) {
      setError(check.error ?? 'Enter a valid public https:// bookstore link.');
      return;
    }
    if (!demo && publishingApi) {
      setBusyKey(platform);
      try {
        const updated = await publishingApi.updatePublishing(project.id, {
          action: 'save_platform_link',
          platform,
          url: check.normalized,
        });
        onProductionUpdated?.(updated);
        setNotice('Store link saved and updated in Author Portal.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save link.');
      } finally {
        setBusyKey(null);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    const label = PLATFORM_DEFINITIONS.find((d) => d.key === platform)?.label ?? platform;
    const nextLinks = {
      ...publishingProgress.platformLinks,
      [platform]: {
        platform,
        label,
        url: check.normalized,
        status: (check.normalized ? 'live' : 'not_listed') as 'live' | 'not_listed',
        updatedAt: nowIso,
      },
    };
    onChangePublishingProgress({
      ...publishingProgress,
      platformLinks: nextLinks,
      availableOnlineAt: Object.values(nextLinks).some((l) => l.status === 'live') ? nowIso : null,
      publishedAt: Object.values(nextLinks).some((l) => l.status === 'live')
        ? publishingProgress.publishedAt ?? nowIso
        : publishingProgress.publishedAt,
    });
    if (check.normalized) {
      onPushNotification?.({
        dedupeKey: `link:${project.id}:${platform}:${check.normalized}`,
        eventType: 'new_purchase_link_available',
        recipientRole: 'author',
        projectId: project.id,
        authorId: project.authorId,
        bookTitle: project.title,
        targetStage: 'publishing',
        targetItemId: platform,
        title: `Live on ${label}`,
        message: `"${project.title}" is now live on ${label}.`,
      });
    }
    setNotice(`${label} link updated.`);
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>7. Published Links</h2>
            <p className="book-stage-muted">
              Add public store URLs. Saved links appear immediately in the Author Portal.
            </p>
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-[#B2491F]">{error}</p>}
        {notice && <p role="status" className="text-sm text-[#1E6B42]">{notice}</p>}

        <div className="space-y-3">
          {PLATFORM_DEFINITIONS.map((def) => {
            const rec = publishingProgress.platformLinks[def.key];
            const val = urlDrafts[def.key] ?? rec?.url ?? '';
            return (
              <div
                key={def.key}
                className="flex flex-col gap-2.5 rounded-xl border border-[#E5E9F0] bg-white p-4 sm:flex-row sm:items-end"
              >
                <div className="flex-1">
                  <Input
                    label={def.label}
                    type="url"
                    placeholder={def.placeholder}
                    value={val}
                    onChange={(e) =>
                      setUrlDrafts((prev) => ({ ...prev, [def.key]: e.target.value }))
                    }
                  />
                </div>
                <div className="flex items-center gap-2">
                  {rec?.url && (
                    <a
                      href={rec.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[#D4DAE3] px-3 text-xs font-semibold text-[#0A2A66]"
                    >
                      <Globe className="size-3.5" />
                      <span>Open</span>
                    </a>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busyKey === def.key}
                    onClick={() => void saveLink(def.key)}
                  >
                    Save Link
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// Backwards-compatible aliases
export const BookDraftStageView = FormattedProofStageView;
export const PublishingStageView = PublishedLinksStageView;
export function FinalApprovalStageView(_props: {
  project: Project;
  author?: Author;
  projects: ProjectState;
  summary: BookProductionSummary;
  draftParts: BookDraftPart[];
  coverState: BookCoverState;
  onPushNotification?: PushNotifFn;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
  onUpdateProjects: (next: ProjectState) => void;
  onJumpToStage: (stage: BookStageId) => void;
  onPersistedProject?: (project: Project) => void;
}) {
  return null;
}
