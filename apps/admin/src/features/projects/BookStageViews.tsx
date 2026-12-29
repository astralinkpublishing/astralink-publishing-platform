import { useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Hash,
  Image as ImageIcon,
  Info,
  Palette,
  Send,
  Truck,
  Upload,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { Button, InlineFeedback, Input } from '../../design-system';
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
  formatShortDate,
  getAvailableCoverSamples,
  getPrimaryFormattedProof,
  normalizeAuthorCopiesStatus,
  resolveEffectiveIsbnEditions,
  resolveFormattedProofRoundInfo,
  sendCoverSamplesToAuthor,
  uploadCoverSampleSlot,
  uploadDraftPartFile,
  validateAllotmentFile,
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
  IsbnEditionStatus,
  PlatformLinkKey,
  PublishingProgressState,
} from './bookProductionModel';
import { readFileAsDataUrl } from './imageCompression';
import { addEdition, currentVersion, formats } from './projectModel';
import type { Project, ProjectState } from './projectModel';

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

type BadgeTone = 'green' | 'blue' | 'amber' | 'slate';

function StatusPill({ tone, label }: { tone: BadgeTone; label: string }) {
  const cls =
    tone === 'green'
      ? 'bg-[#DCFCE7] text-[#166534] ring-1 ring-[#BBF7D0]'
      : tone === 'amber'
        ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#FDE68A]'
        : tone === 'blue'
          ? 'bg-[#DBEAFE] text-[#1E40AF] ring-1 ring-[#BFDBFE]'
          : 'bg-[#E2E8F0] text-[#475569]';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${cls}`}>
      {label}
    </span>
  );
}

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="More info"
        onClick={() => setOpen((v) => !v)}
        className="grid size-5 place-items-center rounded-full text-[#475569] transition hover:bg-white/90 hover:text-[#0A2A66]"
      >
        <Info className="size-3.5" />
      </button>
      {open && (
        <span className="absolute left-0 top-7 z-30 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#334155] shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
}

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
/* Admin Section 1: Manuscript (Receipt + Working Status + Formatted Proof)   */
/* -------------------------------------------------------------------------- */

export function ManuscriptStageView({
  project,
  projects,
  submissions,
  draftParts = [],
  onChangeDraftParts,
  onProductionUpdated,
  onPushNotification,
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
  draftParts?: BookDraftPart[];
  onChangeDraftParts?: (next: BookDraftPart[]) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
  onUpdateProjects: (next: ProjectState) => void;
  onUpdateSubmissions: (nextSubmissions: AuthorSubmissionsState, nextProjects?: ProjectState) => void;
  onPersistedProject?: (project: Project) => void;
}) {
  const [demoFileName, setDemoFileName] = useState('');
  const [workBusy, setWorkBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [workError, setWorkError] = useState('');

  const part = getPrimaryFormattedProof(draftParts, project);
  const isWorking = part.workStatus === 'working';
  const latest = submissions.manuscripts
    .filter((m) => m.projectId === project.id)
    .sort((a, b) => b.versionNumber - a.versionNumber)[0];
  const latestVer = currentVersion(project, 'manuscript', null);
  const hasDemoMs = Boolean(latest || latestVer);

  async function handleSetWorkStatus(nextStatus: 'not_started' | 'working') {
    setWorkError('');
    setWorkBusy(true);
    try {
      if (!demo && publishingApi) {
        const updated = await publishingApi.updateDraftParts(project.id, {
          action: 'set_work_status',
          partId: part.id,
          workStatus: nextStatus,
        });
        onProductionUpdated?.(updated);
      } else {
        onChangeDraftParts?.([{ ...part, workStatus: nextStatus, updatedAt: new Date().toISOString() }]);
      }
    } catch (err) {
      setWorkError(err instanceof Error ? err.message : 'Unable to update work status.');
    } finally {
      setWorkBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Block 1: Manuscript Receipt & Download */}
      {!demo && publishingApi ? (
        <ConnectedSubmissions
          projectId={project.id}
          kind="manuscript"
          author={false}
          api={publishingApi}
          onReviewed={() => onPersistedProject?.(project)}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <FileText className="size-4" />
              </span>
              <h3 className="text-sm font-semibold text-[#0F172A]">Author Manuscript</h3>
              <InfoTip text="Shows whether the author's manuscript file or Google Drive link has been received." />
            </div>
            <StatusPill
              tone={latest?.reviewStatus === 'approved' ? 'green' : hasDemoMs ? 'blue' : 'slate'}
              label={
                latest?.reviewStatus === 'approved'
                  ? 'Manuscript Approved'
                  : hasDemoMs
                    ? 'Manuscript Received'
                    : 'Not Received'
              }
            />
          </div>

          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <strong className="block text-sm text-[#0F172A]">
                  {latest?.fileName ?? latestVer?.name ?? 'Awaiting manuscript from author'}
                </strong>
                {latest?.sizeBytes && (
                  <span className="text-xs text-[#64748B]">{formatFileSize(latest.sizeBytes)}</span>
                )}
              </div>
              {hasDemoMs && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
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
                    Download Manuscript
                  </Button>
                  {active && latest && latest.reviewStatus !== 'approved' && (
                    <Button
                      size="sm"
                      variant="secondary"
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
                className="flex flex-wrap items-end gap-2 border-t border-[#EEF2F6] pt-3"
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
                }}
              >
                <Input
                  placeholder="Simulate upload (e.g. manuscript.docx)"
                  value={demoFileName}
                  onChange={(e) => setDemoFileName(e.target.value)}
                />
                <Button type="submit" size="sm" variant="secondary">
                  Simulate Receive
                </Button>
              </form>
            )}
            {notice && <InlineFeedback tone="success" message={notice} onDismiss={() => setNotice('')} />}
          </div>
        </div>
      )}

      {/* Block 2: Editorial & Formatting Work Status (Synced to Author Portal) */}
      <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#F1F5F9] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#1E293B] text-white">
              <Briefcase className="size-3.5" />
            </span>
            <h3 className="text-sm font-semibold text-[#0F172A]">Work Status</h3>
            <InfoTip text="Setting status to Working displays a live In-Progress status on the Author Portal so the author knows formatting has started." />
          </div>
          <StatusPill
            tone={part.status === 'approved' ? 'green' : isWorking ? 'amber' : 'slate'}
            label={part.status === 'approved' ? 'Completed' : isWorking ? 'Working' : 'Pending'}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="text-sm font-medium text-[#334155]">
            {part.status === 'approved'
              ? 'Formatted manuscript approved by author.'
              : isWorking
                ? 'Visible on Author Portal: Working'
                : 'Not started'}
          </span>
          {active && part.status !== 'approved' && (
            <div className="inline-flex rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-1">
              <button
                type="button"
                disabled={workBusy}
                onClick={() => void handleSetWorkStatus('not_started')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  !isWorking ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Pending
              </button>
              <button
                type="button"
                disabled={workBusy}
                onClick={() => void handleSetWorkStatus('working')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  isWorking ? 'bg-[#D97706] text-white shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Working
              </button>
            </div>
          )}
        </div>
        {workError && <p role="alert" className="px-4 pb-3 text-xs text-[#B42318]">{workError}</p>}
      </div>

      {/* Block 3: Formatted Proof Approval (3-Round System) */}
      <FormattedProofStageView
        project={project}
        draftParts={draftParts}
        onChangeDraftParts={onChangeDraftParts ?? (() => undefined)}
        onProductionUpdated={onProductionUpdated}
        onPushNotification={onPushNotification}
        active={active}
        demo={demo}
        publishingApi={publishingApi}
      />
    </div>
  );
}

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
      setError('Select a PDF or Word file first.');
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
      setNotice(`Round ${nextSendRound} proof sent to author.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send formatted proof.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white text-xs font-bold">
            R{roundInfo.currentRound}
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A]">Formatted Proof Approval</h3>
          <InfoTip text="3-round system: Rounds 1 & 2 let the author send corrections or a correction file. Round 3 is the final approval file." />
        </div>
        <StatusPill
          tone={
            part.status === 'approved'
              ? 'green'
              : part.status === 'changes_requested'
                ? 'amber'
                : part.status === 'awaiting_approval'
                  ? 'blue'
                  : 'slate'
          }
          label={
            part.status === 'approved'
              ? 'Approved by Author'
              : part.status === 'changes_requested'
                ? `Corrections Received (${roundInfo.attemptsUsed}/2)`
                : part.status === 'awaiting_approval'
                  ? `Round ${roundInfo.currentRound} · Awaiting Author`
                  : 'Not Sent'
          }
        />
      </div>

      <div className="p-4 space-y-4">
        {error && <p role="alert" className="text-xs font-medium text-[#B42318]">{error}</p>}
        {notice && <p role="status" className="text-xs font-medium text-[#166534]">{notice}</p>}

        {part.fileName && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
            <div className="text-sm">
              <strong className="font-semibold text-[#0F172A]">{part.fileName}</strong>
              <span className="ml-2 text-xs text-[#64748B]">Round {roundInfo.currentRound}</span>
            </div>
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
              Download Sent Proof
            </Button>
          </div>
        )}

        {part.feedback && (
          <div className="rounded-xl border border-[#F3D0B8] bg-[#FFF4EC] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#B2491F]">
              <span>Author Corrections (Attempt {roundInfo.attemptsUsed} of 2)</span>
              {part.respondedAt && <span>{formatShortDate(part.respondedAt)}</span>}
            </div>
            <p className="whitespace-pre-wrap text-sm text-[#0F172A]">{part.feedback}</p>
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
                Download Correction File ({part.correctionFileName || 'File'})
              </Button>
            )}
          </div>
        )}

        {active && part.status !== 'approved' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3.5">
            <label className="book-file-picker cursor-pointer">
              <Upload className="mr-2 size-4" />
              <span>{proofFile ? proofFile.name : `Select Round ${nextSendRound} File (PDF / Word)`}</span>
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
              {nextSendRound >= 3 ? 'Send Final Round 3' : `Send Round ${nextSendRound} Proof`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Section 2: Cover (Cover Idea Receipt + Working Status + 3 Covers)    */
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
  const hasIdea =
    Boolean(prefs.concept || prefs.colors || prefs.suggestions || prefs.style) ||
    prefs.referenceImages.length > 0;

  return (
    <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Palette className="size-4" />
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A]">Author Cover Idea</h3>
          <InfoTip text="Cover brief and reference sketch submitted by the author from the Author Portal." />
        </div>
        <StatusPill
          tone={hasIdea ? 'green' : 'slate'}
          label={hasIdea ? 'Cover Idea Received' : 'Not Received'}
        />
      </div>

      <div className="p-4 space-y-3">
        {error && <p role="alert" className="text-xs text-[#B42318]">{error}</p>}
        {!hasIdea ? (
          <p className="text-sm text-[#64748B]">No cover idea submitted by the author yet.</p>
        ) : (
          <div className="space-y-3">
            <dl className="grid grid-cols-1 gap-3 rounded-xl bg-[#F8FAFC] p-3.5 text-sm sm:grid-cols-3">
              <div className="sm:col-span-3">
                <dt className="text-xs font-semibold text-[#64748B]">Cover Idea</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-[#0F172A]">{prefs.concept || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#64748B]">Colour &amp; Mood</dt>
                <dd className="mt-0.5 text-[#0F172A]">{prefs.colors || prefs.style || '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold text-[#64748B]">Special Note</dt>
                <dd className="mt-0.5 text-[#0F172A]">{prefs.suggestions || '—'}</dd>
              </div>
            </dl>

            {prefs.referenceImages.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {prefs.referenceImages.map((img) => (
                  <Button
                    key={img.id}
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
                    Download Idea Image ({img.fileName})
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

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
  const [busySlot, setBusySlot] = useState<CoverSlotId | 'send' | 'work' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const available = getAvailableCoverSamples(coverState);
  const coverApproved = coverState.approvalStatus === 'approved' || project.publishedDemo;
  const isWorking = coverState.workStatus === 'working';

  async function handleSetCoverWorkStatus(nextStatus: 'not_started' | 'working') {
    setError('');
    setBusySlot('work');
    try {
      if (!demo && publishingApi) {
        const updated = await publishingApi.updateCover(project.id, {
          action: 'set_work_status',
          workStatus: nextStatus,
        });
        onProductionUpdated?.(updated);
      } else {
        onChangeCoverState({ ...coverState, workStatus: nextStatus });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cover status.');
    } finally {
      setBusySlot(null);
    }
  }

  async function handleUploadSlot(slot: CoverSlotId, file: File) {
    setError('');
    setNotice('');
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) {
      setError('Upload JPG, PNG, WebP, or PDF.');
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
      setNotice(`Uploaded ${COVER_SLOT_LABELS[slot]}.`);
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
      setNotice('Cover options sent to author.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send cover files.');
    } finally {
      setBusySlot(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Block 1: Cover Idea Receipt */}
      <CoverIdeaStageView
        project={project}
        coverState={coverState}
        demo={demo}
        publishingApi={publishingApi}
      />

      {/* Block 2: Cover Work Status (Synced to Author Portal) */}
      <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#F1F5F9] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#1E293B] text-white">
              <Briefcase className="size-3.5" />
            </span>
            <h3 className="text-sm font-semibold text-[#0F172A]">Cover Work Status</h3>
            <InfoTip text="Setting Working lets the author see on the Author Portal that cover designing has started." />
          </div>
          <StatusPill
            tone={coverApproved ? 'green' : isWorking ? 'amber' : 'slate'}
            label={coverApproved ? 'Completed' : isWorking ? 'Working' : 'Pending'}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="text-sm font-medium text-[#334155]">
            {coverApproved
              ? 'Final cover approved by author.'
              : isWorking
                ? 'Visible on Author Portal: Working'
                : 'Not started'}
          </span>
          {active && !coverApproved && (
            <div className="inline-flex rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-1">
              <button
                type="button"
                disabled={busySlot === 'work'}
                onClick={() => void handleSetCoverWorkStatus('not_started')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  !isWorking ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Pending
              </button>
              <button
                type="button"
                disabled={busySlot === 'work'}
                onClick={() => void handleSetCoverWorkStatus('working')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  isWorking ? 'bg-[#D97706] text-white shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Working
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Block 3: Upload 3 Cover Files & Send for Approval */}
      <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <ImageIcon className="size-4" />
            </span>
            <h3 className="text-sm font-semibold text-[#0F172A]">Cover Approval (3 Options)</h3>
            <InfoTip text="Upload up to 3 cover files (JPG, PNG, WebP, or PDF) and send together. Author downloads all 3 and approves 1." />
          </div>
          <StatusPill
            tone={
              coverApproved
                ? 'green'
                : coverState.approvalStatus === 'awaiting_selection'
                  ? 'blue'
                  : available.length > 0
                    ? 'amber'
                    : 'slate'
            }
            label={
              coverApproved && coverState.approvedSlot
                ? `Approved: ${COVER_SLOT_LABELS[coverState.approvedSlot]}`
                : coverState.approvalStatus === 'awaiting_selection'
                  ? 'Sent · Awaiting Author'
                  : available.length > 0
                    ? `${available.length} Uploaded · Ready to Send`
                    : 'No Covers Uploaded'
            }
          />
        </div>

        <div className="p-4 space-y-4">
          {error && <p role="alert" className="text-xs font-medium text-[#B42318]">{error}</p>}
          {notice && <p role="status" className="text-xs font-medium text-[#166534]">{notice}</p>}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {COVER_SLOT_IDS.map((slot) => {
              const sample = coverState.samples[slot];
              const isApproved = coverApproved && coverState.approvedSlot === slot;
              return (
                <div
                  key={slot}
                  className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 ${
                    isApproved ? 'border-[#86EFAC] bg-[#F0FDF4]' : 'border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm font-semibold text-[#0F172A]">{sample.label}</strong>
                      {isApproved && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#166534]">
                          <CheckCircle2 className="size-3.5" /> Approved
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[#64748B]">
                      {sample.fileName || 'Empty slot'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {active && !coverApproved && (
                      <label className="book-file-picker book-file-picker--sm cursor-pointer bg-white">
                        <Upload className="mr-1.5 size-3.5" />
                        <span>
                          {busySlot === slot ? 'Uploading…' : sample.fileName ? 'Replace' : 'Upload'}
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
            <div className="flex justify-end">
              <Button
                variant="primary"
                loading={busySlot === 'send'}
                leadingIcon={<Send className="size-4" />}
                onClick={() => void handleSendAll()}
              >
                Send {available.length} Cover {available.length === 1 ? 'Option' : 'Options'} to Author
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Section 3: ISBN (Integrated Status Updater + Format Selector)        */
/* -------------------------------------------------------------------------- */

export function IsbnStageView({
  project,
  projects,
  isbnRecords,
  onChangeIsbnRecords,
  onProductionUpdated,
  onUpdateProjects,
  onPersistedProject,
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
  onPersistedProject?: (project: Project) => void;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}) {
  const effectiveEditions = resolveEffectiveIsbnEditions(project, isbnRecords, true);
  const [statusDrafts, setStatusDrafts] = useState<Record<string, IsbnEditionStatus>>({});
  const [isbnDrafts, setIsbnDrafts] = useState<Record<string, string>>({});
  const [allotmentFiles, setAllotmentFiles] = useState<Record<string, File | null>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const pbRow = effectiveEditions.find((r) => r.edition.format === 'paperback');
  const ebRow = effectiveEditions.find((r) => r.edition.format === 'ebook');
  const pbActive = pbRow ? pbRow.record.status !== 'not_required' : false;
  const ebActive = ebRow ? ebRow.record.status !== 'not_required' : false;

  const currentFormatMode: 'both' | 'paperback_only' | 'ebook_only' | 'none' =
    pbActive && ebActive
      ? 'both'
      : pbActive
        ? 'paperback_only'
        : ebActive
          ? 'ebook_only'
          : 'none';

  async function handleFormatModeChange(mode: 'both' | 'paperback_only' | 'ebook_only' | 'none') {
    setError('');
    setNotice('');
    if (!demo && publishingApi) {
      setBusyId('format-mode');
      try {
        const updated = await publishingApi.updateIsbn(project.id, {
          action: 'configure_formats',
          mode,
        });
        onProductionUpdated?.(updated);
        if (onPersistedProject) {
          const refreshed = await publishingApi.getProject(project.id).catch(() => null);
          if (refreshed) onPersistedProject(refreshed);
        }
        setNotice('ISBN format availability updated.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update formats.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    let nextProjects = projects;
    const nowIso = new Date().toISOString();
    const lang = project.editions[0]?.language || 'English';
    if ((mode === 'both' || mode === 'paperback_only') && !project.editions.some((e) => e.format === 'paperback')) {
      nextProjects = addEdition(nextProjects, project.id, { format: 'paperback', language: lang }, nowIso);
    }
    if ((mode === 'both' || mode === 'ebook_only') && !project.editions.some((e) => e.format === 'ebook')) {
      nextProjects = addEdition(nextProjects, project.id, { format: 'ebook', language: lang }, nowIso);
    }
    if (nextProjects !== projects) onUpdateProjects(nextProjects);
    const latestProj = nextProjects.find((p) => p.id === project.id) ?? project;
    const nextMap: Record<string, EditionIsbnRecord> = { ...isbnRecords };
    for (const { edition, record } of resolveEffectiveIsbnEditions(latestProj, nextMap, true)) {
      const enable =
        mode === 'both'
          ? edition.format === 'paperback' || edition.format === 'ebook'
          : mode === 'paperback_only'
            ? edition.format === 'paperback'
            : mode === 'ebook_only'
              ? edition.format === 'ebook'
              : false;
      nextMap[edition.id] = {
        ...record,
        editionId: edition.id,
        format: edition.format,
        language: edition.language,
        status: enable ? (record.status === 'not_required' ? 'not_applied' : record.status) : 'not_required',
      };
    }
    onChangeIsbnRecords(nextMap);
    setNotice('ISBN format availability updated.');
  }

  async function handleSaveEditionIsbn(editionId: string, format: string, language: string, currentRec: EditionIsbnRecord) {
    setError('');
    setNotice('');
    const nextStatus = statusDrafts[editionId] ?? currentRec.status;
    const rawIsbn = (isbnDrafts[editionId] ?? currentRec.isbnNumber ?? '').trim();
    const file = allotmentFiles[editionId] ?? null;

    if (file) {
      const fCheck = validateAllotmentFile(file.name, file.size, file.type);
      if (!fCheck.valid) {
        setError(fCheck.error ?? 'Invalid allotment document.');
        return;
      }
    }

    if (!demo && publishingApi) {
      setBusyId(editionId);
      try {
        let allotmentFileId = currentRec.allotmentFileId ?? null;
        if (file) {
          const cleared = await publishingApi.uploadAndClearStaffFile(
            project.id,
            file,
            'isbn_allotment',
          );
          allotmentFileId = cleared.id;
        }
        const updated = await publishingApi.updateIsbn(project.id, {
          action: 'admin_update_isbn',
          editionId,
          format,
          language,
          status: nextStatus,
          isbnNumber: rawIsbn,
          allotmentFileId,
        });
        onProductionUpdated?.(updated);
        setAllotmentFiles((prev) => ({ ...prev, [editionId]: null }));
        setNotice(`${format.toUpperCase()} ISBN status updated to ${ISBN_TRACKER_LABELS[nextStatus]}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save ISBN update.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    const previewUrl = file ? await readFileAsDataUrl(file) : currentRec.allotmentPreviewUrl;
    onChangeIsbnRecords({
      ...isbnRecords,
      [editionId]: {
        ...currentRec,
        editionId,
        format,
        language,
        status: nextStatus,
        applicationStatus:
          nextStatus === 'isbn_received'
            ? 'received'
            : nextStatus === 'awaiting_allotment'
              ? 'submitted'
              : 'not_started',
        isbnNumber: nextStatus === 'not_required' ? '' : rawIsbn,
        allotmentFileName: file?.name ?? currentRec.allotmentFileName,
        allotmentPreviewUrl: previewUrl,
        updatedAt: new Date().toISOString(),
      },
    });
    setAllotmentFiles((prev) => ({ ...prev, [editionId]: null }));
    setNotice(`${format.toUpperCase()} ISBN status updated to ${ISBN_TRACKER_LABELS[nextStatus]}.`);
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <Hash className="size-4" />
            </span>
            <h3 className="text-sm font-semibold text-[#0F172A]">ISBN Availability &amp; Status</h3>
            <InfoTip text="Select which formats are included in this plan and update status (Awaiting Apply → Applied → Allotted). Updates reflect live on the Author Portal." />
          </div>

          {active && (
            <select
              aria-label="Available ISBN formats"
              value={currentFormatMode}
              disabled={busyId === 'format-mode'}
              onChange={(e) =>
                void handleFormatModeChange(
                  e.target.value as 'both' | 'paperback_only' | 'ebook_only' | 'none',
                )
              }
              className="min-h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A]"
            >
              <option value="both">Paperback &amp; eBook (Both)</option>
              <option value="paperback_only">Paperback Only</option>
              <option value="ebook_only">eBook Only</option>
              <option value="none">Not Applicable (Hide All)</option>
            </select>
          )}
        </div>

        <div className="p-4 space-y-3.5">
          {error && <p role="alert" className="text-xs font-medium text-[#B42318]">{error}</p>}
          {notice && <p role="status" className="text-xs font-medium text-[#166534]">{notice}</p>}

          {effectiveEditions.map(({ edition, record }) => {
            const selectedStatus = statusDrafts[edition.id] ?? record.status;
            const isHidden = record.status === 'not_required';
            const formatLabel = formats[edition.format] ?? edition.format;

            return (
              <div
                key={edition.id}
                className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-4 py-2.5">
                  <strong className="text-sm font-semibold capitalize text-[#0F172A]">
                    {formatLabel} · {edition.language}
                  </strong>
                  <StatusPill
                    tone={
                      record.status === 'isbn_received'
                        ? 'green'
                        : record.status === 'awaiting_allotment'
                          ? 'amber'
                          : isHidden
                            ? 'slate'
                            : 'blue'
                    }
                    label={isHidden ? 'Hidden on Author Portal' : ISBN_TRACKER_LABELS[record.status]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-12 sm:items-end">
                  <label className="space-y-1 text-xs font-semibold text-[#334155] sm:col-span-3">
                    <span>Status</span>
                    <select
                      value={selectedStatus}
                      disabled={!active || busyId === edition.id}
                      onChange={(e) =>
                        setStatusDrafts((prev) => ({
                          ...prev,
                          [edition.id]: e.target.value as IsbnEditionStatus,
                        }))
                      }
                      className="block min-h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-medium text-[#0F172A]"
                    >
                      <option value="not_applied">Awaiting Apply</option>
                      <option value="awaiting_allotment">Applied</option>
                      <option value="isbn_received">Allotted</option>
                      <option value="not_required">Not Applicable (Hide)</option>
                    </select>
                  </label>

                  {selectedStatus === 'isbn_received' ? (
                    <>
                      <div className="sm:col-span-4">
                        <Input
                          label="ISBN Number"
                          placeholder="978-93-XXXXX-XX-X"
                          value={isbnDrafts[edition.id] ?? record.isbnNumber}
                          onChange={(e) =>
                            setIsbnDrafts((prev) => ({ ...prev, [edition.id]: e.target.value }))
                          }
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-3">
                        <span className="block text-xs font-semibold text-[#334155]">
                          Allotment Document
                        </span>
                        <label className="book-file-picker w-full cursor-pointer bg-white">
                          <Upload className="mr-1.5 size-3.5 shrink-0" />
                          <span className="truncate text-xs">
                            {allotmentFiles[edition.id]?.name ||
                              record.allotmentFileName ||
                              'Upload PDF / Image'}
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
                    </>
                  ) : (
                    <div className="sm:col-span-7 text-xs text-[#64748B] pb-2">
                      {selectedStatus === 'not_required'
                        ? 'Hidden from Author Portal'
                        : selectedStatus === 'awaiting_allotment'
                          ? 'Author Portal: Applied'
                          : 'Author Portal: Awaiting Apply'}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 sm:col-span-2">
                    {(record.allotmentFileId || record.allotmentFileName) && (
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<Download className="size-3.5" />}
                        onClick={() =>
                          void downloadStaffOrPreviewFile(
                            demo,
                            publishingApi,
                            project.id,
                            record.allotmentFileId,
                            record.allotmentPreviewUrl,
                            record.allotmentFileName || 'ISBN-Document.pdf',
                          )
                        }
                      >
                        Doc
                      </Button>
                    )}
                    {active && (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busyId === edition.id}
                        onClick={() =>
                          void handleSaveEditionIsbn(
                            edition.id,
                            edition.format,
                            edition.language,
                            record,
                          )
                        }
                      >
                        Update
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Section 4: Author Copies (Preparing -> Prepared -> Dispatched)       */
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
    status: 'preparing' as AuthorCopiesDispatchStatus,
  };
  const normalizedInitial = normalizeAuthorCopiesStatus(initial);
  const [status, setStatus] = useState<AuthorCopiesDispatchStatus>(
    normalizedInitial === 'ready'
      ? 'prepared'
      : normalizedInitial === 'awaiting'
        ? 'preparing'
        : normalizedInitial,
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
    const parsedCount =
      status === 'not_applicable' ? 0 : Math.max(0, Number.parseInt(count || '0', 10) || 0);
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
        setNotice('Author copies status updated.');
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
    setNotice('Author copies status updated.');
  }

  const normalized = normalizeAuthorCopiesStatus({
    count: Number(count) || 0,
    courier,
    trackingId,
    dispatchedAt: null,
    status,
  });

  return (
    <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Truck className="size-4" />
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A]">Author Copies</h3>
          <InfoTip text="Track complimentary copies (Preparing → Prepared → Dispatched) and share courier Tracking ID, or mark Not Applicable." />
        </div>
        <StatusPill
          tone={
            normalized === 'dispatched'
              ? 'green'
              : normalized === 'ready'
                ? 'blue'
                : normalized === 'awaiting'
                  ? 'amber'
                  : 'slate'
          }
          label={AUTHOR_COPIES_TRACKER_LABELS[normalized]}
        />
      </div>

      <div className="p-4 space-y-4">
        {error && <p role="alert" className="text-xs font-medium text-[#B42318]">{error}</p>}
        {notice && <p role="status" className="text-xs font-medium text-[#166534]">{notice}</p>}

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs font-semibold text-[#334155]">
            <span>Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AuthorCopiesDispatchStatus)}
              className="block min-h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0F172A]"
            >
              <option value="not_applicable">Not Applicable</option>
              <option value="preparing">Preparing</option>
              <option value="prepared">Prepared</option>
              <option value="dispatched">Dispatched</option>
            </select>
          </label>

          {status !== 'not_applicable' && (
            <>
              <label className="space-y-1 text-xs font-semibold text-[#334155]">
                <span>Copies Count</span>
                <input
                  type="number"
                  min={0}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                  className="block min-h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-normal"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#334155]">
                <span>Courier</span>
                <input
                  type="text"
                  placeholder="BlueDart / Delhivery / Post"
                  value={courier}
                  onChange={(e) => setCourier(e.target.value)}
                  className="block min-h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-normal"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-[#334155]">
                <span>Tracking ID</span>
                <input
                  type="text"
                  placeholder="AWB / Tracking ID"
                  value={trackingId}
                  onChange={(e) => setTrackingId(e.target.value)}
                  className="block min-h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-normal"
                />
              </label>
            </>
          )}
        </div>

        <div className="flex justify-end">
          <Button variant="primary" size="sm" loading={busy} onClick={() => void handleSave()}>
            Save Status
          </Button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Admin Section 5: Published Links                                           */
/* -------------------------------------------------------------------------- */

export function PublishedLinksStageView({
  project,
  publishingProgress,
  onChangePublishingProgress,
  onProductionUpdated,
  onPushNotification,
  demo,
  publishingApi,
  onPersistedProject,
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

  const liveCount = PLATFORM_DEFINITIONS.filter((d) =>
    Boolean(publishingProgress.platformLinks[d.key]?.url),
  ).length;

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
        if (onPersistedProject) {
          const refreshedProject = await publishingApi.getProject(project.id).catch(() => null);
          if (refreshedProject) onPersistedProject(refreshedProject);
        }
        setNotice('Link saved.');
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
    setNotice(`${label} link saved.`);
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Globe className="size-4" />
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A]">Published Links</h3>
          <InfoTip text="Paste public HTTPS product page URLs. Saved store links appear live on the Author Portal." />
        </div>
        <StatusPill
          tone={liveCount > 0 ? 'green' : 'slate'}
          label={liveCount > 0 ? `${liveCount} Live` : 'No Links Added'}
        />
      </div>

      <div className="p-4 space-y-3">
        {(liveCount > 0 || Boolean(project.publishedAt)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#166534]">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>
                Book is live and registered in Royalties
                {project.isInternalTestRecord ? ' (Internal Test)' : ''}.
              </span>
            </div>
            <a
              href="#royalties"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#166534]/30 bg-white px-3 text-xs font-semibold text-[#166534] hover:bg-[#F0FDF4]"
            >
              Open Royalties
            </a>
          </div>
        )}
        {error && <p role="alert" className="text-xs font-medium text-[#B42318]">{error}</p>}
        {notice && <p role="status" className="text-xs font-medium text-[#166534]">{notice}</p>}

        {PLATFORM_DEFINITIONS.map((def) => {
          const rec = publishingProgress.platformLinks[def.key];
          const val = urlDrafts[def.key] ?? rec?.url ?? '';
          return (
            <div
              key={def.key}
              className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-end"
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
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66]"
                  >
                    <ExternalLink className="size-3.5" />
                    <span>Open</span>
                  </a>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  loading={busyKey === def.key}
                  onClick={() => void saveLink(def.key)}
                >
                  Save
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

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
