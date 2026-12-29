import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Hash,
  Image as ImageIcon,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { Button, InlineFeedback, Input, Select } from '../../design-system';
import type { Author } from '../authors/crmModel';
import type { OpsState } from '../books/distributionModel';
import ConnectedSubmissions from '../submissions/components/ConnectedSubmissions';
import { reviewManuscript, submitManuscript } from '../submissions/submissionsStore';
import type { AuthorSubmissionsState, ManuscriptSubmission } from '../submissions/types';
import { formatFileSize, validateAuthorUploadFile } from '../submissions/validation';
import ConnectedProjectWorkflow from './ConnectedProjectWorkflow';
import {
  COVER_APPROVAL_LABELS,
  COVER_SLOT_IDS,
  COVER_SLOT_LABELS,
  DRAFT_PART_STATUS_LABELS,
  ISBN_STATUS_LABELS,
  PLATFORM_DEFINITIONS,
  addDraftPart,
  ensureEditionIsbnRecord,
  formatShortDate,
  getAvailableCoverSamples,
  recordAuthorCoverResponse,
  recordDraftPartDecision,
  removeDraftPart,
  sendCoverSamplesToAuthor,
  sendDraftPartForApproval,
  summarizeDraftParts,
  updateDraftPartMeta,
  uploadCoverSampleSlot,
  uploadDraftPartFile,
  validateAllotmentFile,
  validateIsbn13,
  validatePlatformUrl,
} from './bookProductionModel';
import type {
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
import {
  addEdition,
  currentVersion,
  formats,
  pendingProofs,
  reviewIsbn,
  selectFinal,
  simulateProofDecision,
} from './projectModel';
import type { Format, Project, ProjectState } from './projectModel';

/* -------------------------------------------------------------------------- */
/* Shared Book Cover Artwork Frame & Lightbox                                 */
/* -------------------------------------------------------------------------- */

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
        : size === 'lg'
          ? 'book-cover-art book-cover-art--lg'
          : size === 'option'
            ? 'book-cover-art book-cover-art--option'
            : 'book-cover-art book-cover-art--md';

  if (imageUrl) {
    return (
      <div className={sizeClass} aria-label={`${title} book cover`}>
        <img
          src={imageUrl}
          alt={`${title} cover artwork`}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (size !== 'thumb') {
    return <div className={sizeClass + ' book-cover-art--placeholder'} aria-label={fileName ? 'Cover preview unavailable' : 'No cover uploaded'}>
      <ImageIcon className="size-7" aria-hidden="true" />
      {size !== 'sm' && <span>{fileName ? 'Preview unavailable' : 'No cover uploaded'}</span>}
    </div>;
  }

  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className={sizeClass + ' book-cover-art--placeholder'} aria-label={`${title} — no cover preview`}>
      <span>{initials || 'BK'}</span>
    </div>
  );
}

function ImagePreviewModal({
  title,
  imageUrl,
  caption,
  onClose,
}: {
  title: string;
  imageUrl: string | null;
  caption?: string;
  onClose: () => void;
}) {
  if (!imageUrl) return null;
  return (
    <div
      className="book-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div className="book-lightbox__panel" onClick={(e) => e.stopPropagation()}>
        <div className="book-lightbox__head">
          <div>
            <strong className="text-[16px] font-semibold text-[#242A30]">{title}</strong>
            {caption && <p className="text-[13px] text-[#606B75]">{caption}</p>}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close preview"
            onClick={onClose}
          >
            <X className="size-4.5" />
          </button>
        </div>
        <div className="book-lightbox__body">
          <img src={imageUrl} alt={title} className="max-h-[72vh] w-auto rounded-[8px] object-contain" />
        </div>
      </div>
    </div>
  );
}

function StageStatusText({
  tone,
  label,
}: {
  tone: 'done' | 'attention' | 'waiting' | 'active' | 'muted';
  label: string;
}) {
  const color =
    tone === 'done'
      ? 'text-[#1E6B42]'
      : tone === 'attention'
        ? 'text-[#B2491F]'
        : tone === 'waiting'
          ? 'text-[#8C521A]'
          : tone === 'active'
            ? 'text-[#0A2A66]'
            : 'text-[#606B75]';
  return (
    <span className={`inline-flex items-center gap-1.5 text-[14px] font-medium ${color}`}>
      {tone === 'done' ? (
        <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
      ) : tone === 'attention' ? (
        <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
      ) : tone === 'waiting' ? (
        <Clock className="size-4 shrink-0" aria-hidden="true" />
      ) : null}
      {label}
    </span>
  );
}

function downloadRecordFile(fileName: string, lines: string[]) {
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName.replace(/\.[^.]+$/, '')}-copy.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function openDataOrBlobUrl(url: string, fileName: string) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

type PushNotifFn = (
  input: Omit<BookProductionNotification, 'id' | 'read' | 'readAt' | 'createdAt'>,
) => void;

/* -------------------------------------------------------------------------- */
/* Stage 1: Manuscript                                                        */
/* -------------------------------------------------------------------------- */

interface ManuscriptStageProps {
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
}

export function ManuscriptStageView({
  project,
  author,
  projects,
  submissions,
  summary,
  active,
  demo,
  publishingApi,
  onUpdateProjects,
  onUpdateSubmissions,
  onPersistedProject,
}: ManuscriptStageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadSize, setUploadSize] = useState(0);
  const [uploadNote, setUploadNote] = useState('');
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionNote, setCorrectionNote] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const canMutateDemo = active && demo;
  const projectManuscripts = submissions.manuscripts
    .filter((m) => m.projectId === project.id)
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const manuscriptVersions = project.versions.filter((v) => v.kind === 'manuscript');
  const latestSubmission = projectManuscripts[0];
  const latestVersion = currentVersion(project, 'manuscript', null);
  const isApproved = summary.stages.manuscript.status === 'done';

  const currentFileLabel =
    latestSubmission?.fileName ?? latestVersion?.name ?? 'No manuscript uploaded yet';
  const currentVersionNum = latestSubmission?.versionNumber ?? latestVersion?.number ?? 0;

  const previousSubmissions = projectManuscripts.slice(1);
  const previousVersions = manuscriptVersions.slice(0, -1).reverse();

  function pickLocalFile(file: File) {
    setError('');
    setFeedback('');
    const check = validateAuthorUploadFile(file.name, file.size, 'manuscript');
    if (!check.valid) {
      setError(check.error ?? 'Choose a DOCX, PDF, or TXT file under 20 MB.');
      return;
    }
    setUploadName(file.name);
    setUploadSize(file.size);
  }

  function handleUploadManuscript(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!canMutateDemo) return;
    const trimmed = uploadName.trim();
    if (!trimmed) {
      setError('Choose a file or enter a manuscript filename.');
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      const result = submitManuscript(
        submissions,
        projects,
        {
          projectId: project.id,
          authorId: project.authorId,
          method: 'direct_upload',
          fileName: trimmed,
          sizeBytes: uploadSize || 128000,
          submissionNotes: uploadNote.trim(),
          assignedEditor: 'Publisher',
          previewExcerpt: `Manuscript file "${trimmed}" ready for review.`,
        },
        nowIso,
        { mode: 'preview' },
      );
      onUpdateSubmissions(result.submissions, result.projects);
      setUploadName('');
      setUploadSize(0);
      setUploadNote('');
      setFeedback(`Uploaded ${trimmed} (version ${result.created.versionNumber}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload manuscript.');
    }
  }

  function handleApproveFinal() {
    setError('');
    setFeedback('');
    if (!canMutateDemo) return;
    const nowIso = new Date().toISOString();
    try {
      if (latestSubmission && latestSubmission.reviewStatus !== 'approved') {
        const res = reviewManuscript(
          submissions,
          projects,
          {
            manuscriptId: latestSubmission.id,
            decision: 'approved',
            reviewNotes: 'Final manuscript approved.',
            reviewer: 'Publisher',
          },
          nowIso,
          { mode: 'preview' },
        );
        onUpdateSubmissions(res.submissions, res.projects);
        setFeedback('Final manuscript approved.');
        return;
      }
      if (latestVersion) {
        onUpdateProjects(selectFinal(projects, project.id, latestVersion.id, nowIso));
        setFeedback('Final manuscript approved.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve manuscript.');
    }
  }

  function handleRequestCorrections(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (!canMutateDemo) return;
    if (!correctionNote.trim()) {
      setError('Add a short note explaining what needs to be updated.');
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      if (latestSubmission) {
        const res = reviewManuscript(
          submissions,
          projects,
          {
            manuscriptId: latestSubmission.id,
            decision: 'revision_requested',
            reviewNotes: correctionNote.trim(),
            reviewer: 'Publisher',
          },
          nowIso,
          { mode: 'preview' },
        );
        onUpdateSubmissions(res.submissions, res.projects);
      }
      setCorrectionOpen(false);
      setCorrectionNote('');
      setFeedback('Correction request recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request corrections.');
    }
  }

  function handleOpenOrDownload(item?: ManuscriptSubmission) {
    if (item?.method === 'external_link' && item.externalUrl) {
      const a = document.createElement('a');
      a.href = item.externalUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }
    const name = item?.fileName ?? latestVersion?.name ?? `${project.title}-manuscript.txt`;
    downloadRecordFile(name, [
      `Book: ${project.title}`,
      `Author: ${author?.name ?? project.authorId}`,
      `Manuscript file: ${name}`,
      `Version: v${item?.versionNumber ?? latestVersion?.number ?? 1}`,
      `Status: ${summary.stages.manuscript.statusLabel}`,
      item?.submissionNotes ? `Notes: ${item.submissionNotes}` : '',
      item?.previewExcerpt ? `\n${item.previewExcerpt}` : '',
    ]);
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Current manuscript</h2>
          </div>
          <StageStatusText
            tone={
              isApproved
                ? 'done'
                : summary.stages.manuscript.status === 'attention'
                  ? 'attention'
                  : summary.stages.manuscript.status === 'active'
                    ? 'active'
                    : 'muted'
            }
            label={summary.stages.manuscript.statusLabel}
          />
        </div>

        <div className="book-file-feature">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="book-file-feature__icon" aria-hidden="true">
              <FileText className="size-5 text-[#0A2A66]" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-[16px] font-semibold text-[#242A30] break-words">
                {currentFileLabel}
              </div>
              <div className="text-[14px] text-[#606B75]">
                {currentVersionNum > 0
                  ? `Version ${currentVersionNum}${latestSubmission?.sizeBytes ? ` · ${formatFileSize(latestSubmission.sizeBytes)}` : ''}`
                  : 'Upload the first manuscript file below to begin.'}
              </div>
              {latestSubmission?.submissionNotes && (
                <p className="text-[15px] text-[#242A30] pt-1">
                  Author note: {latestSubmission.submissionNotes}
                </p>
              )}
              {latestSubmission?.reviewNotes && (
                <p className="text-[14px] text-[#606B75]">
                  Review note: {latestSubmission.reviewNotes}
                </p>
              )}
            </div>
          </div>

          {(latestSubmission || latestVersion) && (
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                leadingIcon={
                  latestSubmission?.method === 'external_link' ? (
                    <ExternalLink className="size-4" />
                  ) : (
                    <Download className="size-4" />
                  )
                }
                onClick={() => handleOpenOrDownload(latestSubmission)}
              >
                {latestSubmission?.method === 'external_link' ? 'Open link' : 'Download'}
              </Button>
              {canMutateDemo && !isApproved && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    leadingIcon={<RotateCcw className="size-4" />}
                    onClick={() => setCorrectionOpen((open) => !open)}
                  >
                    Request corrections
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    leadingIcon={<CheckCircle2 className="size-4" />}
                    onClick={handleApproveFinal}
                  >
                    Approve final manuscript
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {correctionOpen && canMutateDemo && (
          <form onSubmit={handleRequestCorrections} className="book-inline-form">
            <Input
              label="Corrections needed"
              placeholder="List the chapters, wording, or formatting changes needed"
              value={correctionNote}
              onChange={(e) => setCorrectionNote(e.target.value)}
              required
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCorrectionOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Send correction request
              </Button>
            </div>
          </form>
        )}

        {error && <InlineFeedback tone="danger" message={error} onDismiss={() => setError('')} />}
        {feedback && (
          <InlineFeedback tone="success" message={feedback} onDismiss={() => setFeedback('')} />
        )}
      </section>

      {!demo && publishingApi ? (
        <section className="book-stage-section">
          <ConnectedSubmissions
            projectId={project.id}
            kind="manuscript"
            author={false}
            api={publishingApi}
            onReviewed={() => onPersistedProject?.(project)}
          />
          <ConnectedProjectWorkflow
            project={project}
            scope="editing"
            api={publishingApi}
            onUpdate={(nextProject) => onPersistedProject?.(nextProject)}
          />
        </section>
      ) : (
        canMutateDemo && (
          <section className="book-stage-section">
            <div className="book-stage-section__head">
              <div>
                <h2>{currentVersionNum > 0 ? 'Upload revised manuscript' : 'Upload manuscript'}</h2>
                <p className="book-stage-muted">
                  Uploading a new manuscript keeps earlier versions in history and requires fresh
                  final approval.
                </p>
              </div>
            </div>

            <form onSubmit={handleUploadManuscript} className="book-upload-grid">
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.pdf,.txt"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) pickLocalFile(file);
                  e.target.value = '';
                }}
              />
              <Input
                label="Manuscript filename"
                placeholder="manuscript-v2.docx"
                value={uploadName}
                onChange={(e) => setUploadName(e.target.value)}
              />
              <Input
                label="Note (optional)"
                placeholder="Summary of revisions or author notes"
                value={uploadNote}
                onChange={(e) => setUploadNote(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2">
                <Button
                  type="button"
                  variant="secondary"
                  leadingIcon={<Upload className="size-4" />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose file
                </Button>
                <Button type="submit" variant="primary">
                  Upload file
                </Button>
              </div>
            </form>
          </section>
        )
      )}

      {(previousSubmissions.length > 0 || previousVersions.length > 0) && (
        <details className="book-history-disclosure">
          <summary>
            <ChevronDown className="size-4" aria-hidden="true" />
            Previous manuscript submissions ({previousSubmissions.length || previousVersions.length})
          </summary>
          <ul className="book-history-list">
            {previousSubmissions.length > 0
              ? previousSubmissions.map((item) => (
                  <li key={item.id} className="book-history-row">
                    <div>
                      <strong>
                        {item.fileName} · v{item.versionNumber}
                      </strong>
                      <p className="text-[13px] text-[#606B75]">
                        {formatShortDate(item.submittedAt)} · {item.reviewStatus.replace(/_/g, ' ')}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Download className="size-3.5" />}
                      onClick={() => handleOpenOrDownload(item)}
                    >
                      Download
                    </Button>
                  </li>
                ))
              : previousVersions.map((ver) => (
                  <li key={ver.id} className="book-history-row">
                    <div>
                      <strong>
                        {ver.name} · v{ver.number}
                      </strong>
                      <p className="text-[13px] text-[#606B75]">{formatShortDate(ver.at)}</p>
                    </div>
                  </li>
                ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Stage 2: Book Cover (Author Preferences + Three Cover Design Options)      */
/* -------------------------------------------------------------------------- */

interface BookCoverStageProps {
  project: Project;
  author: Author | undefined;
  coverState: BookCoverState;
  onChangeCoverState: (next: BookCoverState) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}

export function BookCoverStageView({
  project,
  author,
  coverState,
  onChangeCoverState,
  onProductionUpdated,
  onPushNotification,
  active,
  demo,
  publishingApi,
}: BookCoverStageProps) {
  const [busySlot, setBusySlot] = useState<CoverSlotId | 'send' | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    title: string;
    url: string;
    caption?: string;
  } | null>(null);
  const [previewUrlsByFileId, setPreviewUrlsByFileId] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const availableSamples = getAvailableCoverSamples(coverState);
  const coverApproved = coverState.approvalStatus === 'approved' || project.publishedDemo;
  const canSendSamples =
    active &&
    availableSamples.length > 0 &&
    coverState.approvalStatus !== 'awaiting_selection' &&
    coverState.approvalStatus !== 'approved';

  async function handleUploadSlotFile(slot: CoverSlotId, file: File) {
    setError('');
    setFeedback('');
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) {
      setError('Upload a JPG, JPEG, PNG, WebP, or PDF file for the cover option.');
      return;
    }

    if (!demo && publishingApi) {
      setBusySlot(slot);
      try {
        const cleared = await publishingApi.uploadAndClearStaffFile(project.id, file, 'cover_sample');
        const updated = await publishingApi.updateCover(project.id, {
          action: 'upload_sample',
          slot,
          fileId: cleared.id,
        });
        if (file.type.startsWith('image/')) {
          const url = URL.createObjectURL(file);
          setPreviewUrlsByFileId((prev) => ({ ...prev, [cleared.id]: url }));
        }
        onProductionUpdated?.(updated);
        setFeedback(`Uploaded ${file.name} to ${COVER_SLOT_LABELS[slot]}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to upload cover option.');
      } finally {
        setBusySlot(null);
      }
      return;
    }

    try {
      const previewUrl = file.type.startsWith('image/') ? await readFileAsDataUrl(file) : null;
      const next = uploadCoverSampleSlot(
        coverState,
        slot,
        { fileName: file.name, previewUrl },
        new Date().toISOString(),
      );
      onChangeCoverState(next);
      setFeedback(`Uploaded ${file.name} to ${COVER_SLOT_LABELS[slot]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload cover option.');
    }
  }

  async function handleSendSamples() {
    setError('');
    setFeedback('');
    if (!demo && publishingApi) {
      setBusySlot('send');
      try {
        const updated = await publishingApi.updateCover(project.id, { action: 'send_samples' });
        onProductionUpdated?.(updated);
        setFeedback('Cover options sent to the author for review.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send cover options.');
      } finally {
        setBusySlot(null);
      }
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      const next = sendCoverSamplesToAuthor(coverState, nowIso);
      onChangeCoverState(next);
      const sig = getAvailableCoverSamples(next)
        .map((s) => `${s.slot}:v${s.version}`)
        .join(',');
      onPushNotification?.({
        dedupeKey: `cover_samples_ready:${project.id}:${sig}`,
        eventType: 'cover_samples_ready',
        recipientRole: 'author',
        projectId: project.id,
        authorId: project.authorId,
        bookTitle: project.title,
        targetStage: 'cover',
        title: 'Cover options are ready for your review',
        message: `${getAvailableCoverSamples(next).length} cover design option${getAvailableCoverSamples(next).length === 1 ? '' : 's'} for "${project.title}" are ready to review.`,
      });
      setFeedback('Cover options sent to the author for review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send cover options.');
    }
  }

  async function handleOpenLargePreview(slot: CoverSlotId) {
    const sample = coverState.samples[slot];
    if (!sample.fileName) return;
    const directUrl = sample.previewUrl || (sample.fileId ? previewUrlsByFileId[sample.fileId] : null);
    if (directUrl) {
      setPreviewModal({
        title: sample.label,
        url: directUrl,
        caption: `${sample.fileName} · Version ${sample.version}`,
      });
      return;
    }
    if (!demo && publishingApi && sample.fileId) {
      try {
        const blob = await publishingApi.readApprovedFile(project.id, sample.fileId);
        const url = URL.createObjectURL(blob);
        setPreviewUrlsByFileId((prev) => ({ ...prev, [sample.fileId!]: url }));
        if (blob.type === 'application/pdf') {
          openDataOrBlobUrl(url, sample.fileName);
        } else {
          setPreviewModal({
            title: sample.label,
            url,
            caption: `${sample.fileName} · Version ${sample.version}`,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to open cover preview.');
      }
    }
  }

  function handlePreviewApproveCover(slot: CoverSlotId) {
    if (!demo) return;
    const next = recordAuthorCoverResponse(
      coverState,
      { action: 'approve', selectedSlot: slot, feedback: '' },
      new Date().toISOString(),
    );
    onChangeCoverState(next);
    setFeedback(`${COVER_SLOT_LABELS[slot]} marked approved (Preview).`);
  }

  const prefs = coverState.preferences;
  const hasPrefs = Boolean(
    prefs.concept ||
      prefs.style ||
      prefs.colors ||
      prefs.suggestions ||
      prefs.backCoverBlurb ||
      prefs.authorBio ||
      prefs.referenceImages.length > 0,
  );

  return (
    <div className="book-stage-content">
      {/* Three Cover Design Options */}
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Cover design options</h2>
            <p className="book-stage-muted">
              Upload up to three cover samples, preview them at full size, and send the available
              options together for author selection and final approval.
            </p>
          </div>
          <StageStatusText
            tone={
              coverApproved
                ? 'done'
                : coverState.approvalStatus === 'changes_requested' ||
                    coverState.approvalStatus === 'approval_needed_again'
                  ? 'attention'
                  : coverState.approvalStatus === 'awaiting_selection' ||
                      coverState.approvalStatus === 'concept_selected'
                    ? 'waiting'
                    : availableSamples.length > 0
                      ? 'active'
                      : 'muted'
            }
            label={COVER_APPROVAL_LABELS[coverState.approvalStatus]}
          />
        </div>

        <div className="book-cover-options-grid">
          {COVER_SLOT_IDS.map((slot) => {
            const sample = coverState.samples[slot];
            const isSelected = coverState.selectedSlot === slot;
            const isApprovedSlot = coverState.approvedSlot === slot && coverApproved;
            const imgUrl =
              sample.previewUrl || (sample.fileId ? previewUrlsByFileId[sample.fileId] : null);
            const hasFile = Boolean(sample.fileName);

            return (
              <article
                key={slot}
                className="book-cover-option-card"
                data-selected={isSelected ? 'true' : 'false'}
                data-approved={isApprovedSlot ? 'true' : 'false'}
              >
                <div className="book-cover-option-card__head">
                  <strong className="text-[15px] font-semibold text-[#242A30]">
                    {sample.label}
                  </strong>
                  {isApprovedSlot ? (
                    <span className="text-[13px] font-medium text-[#1E6B42]">Approved</span>
                  ) : isSelected ? (
                    <span className="text-[13px] font-medium text-[#0A2A66]">Author preferred</span>
                  ) : null}
                </div>

                <div className="book-cover-option-card__preview">
                  <BookCoverArt
                    title={project.title}
                    authorName={author?.name ?? 'Author'}
                    imageUrl={imgUrl}
                    fileName={sample.fileName}
                    version={sample.version}
                    size="option"
                  />
                </div>

                <div className="space-y-1 min-w-0">
                  <div className="truncate text-[14px] font-medium text-[#242A30]">
                    {hasFile ? sample.fileName : 'No design uploaded yet'}
                  </div>
                  <div className="text-[13px] text-[#606B75]">
                    {hasFile
                      ? `Version ${sample.version}${sample.uploadedAt ? ` · ${formatShortDate(sample.uploadedAt)}` : ''}`
                      : 'Optional · JPG, PNG, WebP, or PDF'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {active && (
                    <label className="book-file-picker book-file-picker--sm">
                      <ImageIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                      {busySlot === slot
                        ? 'Uploading…'
                        : hasFile
                          ? 'Replace'
                          : 'Upload cover'}
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf"
                        className="sr-only"
                        disabled={busySlot !== null}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadSlotFile(slot, file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}

                  {hasFile && (imgUrl || (!demo && sample.fileId)) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      leadingIcon={<Eye className="size-3.5" />}
                      onClick={() => void handleOpenLargePreview(slot)}
                    >
                      Preview
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {/* Author Selection & Feedback Summary */}
        {(coverState.selectedSlot || coverState.authorFeedback || coverState.approvalStatus === 'awaiting_selection') && (
          <div className="book-feedback-box" data-tone={coverState.approvalStatus === 'changes_requested' ? 'attention' : coverApproved ? 'done' : 'info'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-[15px] font-semibold text-[#242A30]">
                {coverApproved && coverState.approvedSlot
                  ? `Final cover approved: ${COVER_SLOT_LABELS[coverState.approvedSlot]}`
                  : coverState.approvalStatus === 'changes_requested' && coverState.selectedSlot
                    ? `Changes requested on ${COVER_SLOT_LABELS[coverState.selectedSlot]}`
                    : coverState.approvalStatus === 'concept_selected' && coverState.selectedSlot
                      ? `Author preferred ${COVER_SLOT_LABELS[coverState.selectedSlot]} (final approval still pending)`
                      : 'Waiting for the author to review cover options'}
              </strong>
              {coverState.respondedAt && (
                <span className="text-[13px] text-[#606B75]">
                  {formatShortDate(coverState.respondedAt)}
                </span>
              )}
            </div>
            {coverState.authorFeedback && (
              <p className="mt-1.5 text-[15px] text-[#242A30]">
                “{coverState.authorFeedback}”
              </p>
            )}
            {!demo && coverState.approvalStatus === 'awaiting_selection' && (
              <p className="mt-1 text-[14px] text-[#606B75]">
                The author can view all uploaded options, share suggestions, and approve the final
                cover from their Author Portal.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {canSendSamples && (
              <Button
                type="button"
                variant="primary"
                loading={busySlot === 'send'}
                leadingIcon={<Send className="size-4" />}
                onClick={() => void handleSendSamples()}
              >
                Send {availableSamples.length === 1 ? 'cover option' : `${availableSamples.length} cover options`} to author
              </Button>
            )}
            {demo && coverState.approvalStatus === 'awaiting_selection' && availableSamples[0] && (
              <Button
                type="button"
                variant="secondary"
                leadingIcon={<CheckCircle2 className="size-4" />}
                onClick={() => handlePreviewApproveCover(availableSamples[0].slot)}
              >
                Approve {availableSamples[0].label} (Preview)
              </Button>
            )}
          </div>

          {demo && (
            <a
              href={`#/portal/${encodeURIComponent(project.authorId)}`}
              className="text-link text-[14px]"
            >
              Review as author in Author Portal →
            </a>
          )}
        </div>

        {error && (
          <p role="alert" className="text-[14px] text-[#B2491F]">
            {error}
          </p>
        )}
        {feedback && (
          <p role="status" className="text-[14px] text-[#1E6B42]">
            {feedback}
          </p>
        )}
      </section>

      {/* Author Cover Preferences (Optional) */}
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Author cover preferences</h2>
            <p className="book-stage-muted">
              Optional reference images and creative ideas shared by the author.
            </p>
          </div>
          {prefs.updatedAt && (
            <span className="text-[13px] text-[#606B75]">
              Updated {formatShortDate(prefs.updatedAt)}
            </span>
          )}
        </div>

        {hasPrefs ? (
          <div className="space-y-5">
            {prefs.referenceImages.length > 0 && (
              <div className="space-y-2.5">
                <div className="text-[14px] font-medium text-[#242A30]">
                  Author reference images ({prefs.referenceImages.length})
                </div>
                <div className="book-ref-grid">
                  {prefs.referenceImages.map((img) => {
                    const thumbUrl = img.previewUrl || (img.fileId ? previewUrlsByFileId[img.fileId] : null);
                    return (
                      <button
                        key={img.id}
                        type="button"
                        className="book-ref-thumb"
                        onClick={async () => {
                          if (thumbUrl) {
                            setPreviewModal({
                              title: img.fileName,
                              url: thumbUrl,
                              caption: `${Math.ceil(img.sizeBytes / 1000)} KB reference image`,
                            });
                          } else if (!demo && publishingApi && img.fileId) {
                            try {
                              const blob = await publishingApi.readApprovedFile(project.id, img.fileId);
                              const url = URL.createObjectURL(blob);
                              setPreviewUrlsByFileId((prev) => ({ ...prev, [img.fileId!]: url }));
                              setPreviewModal({ title: img.fileName, url });
                            } catch {
                              setError('Unable to load reference image preview.');
                            }
                          }
                        }}
                      >
                        {thumbUrl ? (
                          <img src={thumbUrl} alt={img.fileName} />
                        ) : (
                          <div className="book-ref-thumb__placeholder">
                            <ImageIcon className="size-5 text-[#606B75]" />
                          </div>
                        )}
                        <span className="truncate text-[12px] text-[#242A30]">{img.fileName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <dl className="book-kv-grid">
              {prefs.concept && (
                <div className="sm:col-span-2">
                  <dt>Cover idea</dt>
                  <dd>{prefs.concept}</dd>
                </div>
              )}
              {prefs.style && (
                <div>
                  <dt>Preferred style</dt>
                  <dd>{prefs.style}</dd>
                </div>
              )}
              {prefs.colors && (
                <div>
                  <dt>Colour preferences</dt>
                  <dd>{prefs.colors}</dd>
                </div>
              )}
              {prefs.suggestions && (
                <div className="sm:col-span-2">
                  <dt>Additional suggestions</dt>
                  <dd>{prefs.suggestions}</dd>
                </div>
              )}
              {prefs.backCoverBlurb && (
                <div className="sm:col-span-2">
                  <dt>Back-cover blurb</dt>
                  <dd className="whitespace-pre-wrap">{prefs.backCoverBlurb}</dd>
                </div>
              )}
              {prefs.authorBio && (
                <div className="sm:col-span-2">
                  <dt>Author bio (for back cover)</dt>
                  <dd className="whitespace-pre-wrap">{prefs.authorBio}</dd>
                </div>
              )}
            </dl>
          </div>
        ) : (
          <p className="book-stage-muted">
            The author has not shared cover preferences yet. Cover preferences are optional — you
            can upload cover design options directly above.
          </p>
        )}
      </section>

      {coverState.history.length > 0 && (
        <details className="book-history-disclosure">
          <summary>
            <ChevronDown className="size-4" aria-hidden="true" />
            Previous cover designs ({coverState.history.length})
          </summary>
          <ul className="book-history-list">
            {[...coverState.history].reverse().map((item, idx) => (
              <li key={`${item.slot}-${item.version}-${idx}`} className="book-history-row">
                <div>
                  <strong>
                    {COVER_SLOT_LABELS[item.slot]} · {item.fileName} (v{item.version})
                  </strong>
                  <p className="text-[13px] text-[#606B75]">
                    {formatShortDate(item.at)} · {COVER_APPROVAL_LABELS[item.status]}
                    {item.feedback ? ` · “${item.feedback}”` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      <ImagePreviewModal
        title={previewModal?.title ?? ''}
        imageUrl={previewModal?.url ?? null}
        caption={previewModal?.caption}
        onClose={() => setPreviewModal(null)}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Stage 3: Book Draft (Complete Part-Wise Approval Experience)               */
/* -------------------------------------------------------------------------- */

interface BookDraftStageProps {
  project: Project;
  draftParts: BookDraftPart[];
  onChangeDraftParts: (next: BookDraftPart[]) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}

export function BookDraftStageView({
  project,
  draftParts,
  onChangeDraftParts,
  onProductionUpdated,
  onPushNotification,
  active,
  demo,
  publishingApi,
}: BookDraftStageProps) {
  const [addingPart, setAddingPart] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newRange, setNewRange] = useState('');
  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editRange, setEditRange] = useState('');
  const [uploadingPartId, setUploadingPartId] = useState<string | null>(null);
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const [uploadFileName, setUploadFileName] = useState('');
  const [busyPartId, setBusyPartId] = useState<string | null>(null);
  const [feedbackPartId, setFeedbackPartId] = useState<string | null>(null);
  const [previewFeedback, setPreviewFeedback] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const summary = summarizeDraftParts(draftParts);

  async function handleAddPart(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const label = newLabel.trim() || `Part ${draftParts.length + 1}`;
    const pageRange = newRange.trim() || 'Custom pages';

    if (!demo && publishingApi) {
      setBusyPartId('new');
      try {
        const updated = await publishingApi.updateDraftParts(project.id, {
          action: 'add_part',
          label,
          pageRange,
        });
        onProductionUpdated?.(updated);
        setAddingPart(false);
        setNewLabel('');
        setNewRange('');
        setNotice(`Added ${label}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to add part.');
      } finally {
        setBusyPartId(null);
      }
      return;
    }

    const next = addDraftPart(draftParts, project.id, label, pageRange, project.authorId);
    onChangeDraftParts(next);
    setAddingPart(false);
    setNewLabel('');
    setNewRange('');
    setNotice(`Added ${label}.`);
  }

  async function handleSavePartMeta(partId: string) {
    setError('');
    if (!demo && publishingApi) {
      setBusyPartId(partId);
      try {
        const updated = await publishingApi.updateDraftParts(project.id, {
          action: 'update_meta',
          partId,
          label: editLabel,
          pageRange: editRange,
        });
        onProductionUpdated?.(updated);
        setEditingPartId(null);
        setNotice('Part details updated.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update part.');
      } finally {
        setBusyPartId(null);
      }
      return;
    }

    const next = updateDraftPartMeta(draftParts, partId, editLabel, editRange);
    onChangeDraftParts(next);
    setEditingPartId(null);
    setNotice('Part details updated.');
  }

  async function handleRemovePart(partId: string) {
    setError('');
    if (!demo && publishingApi) {
      setBusyPartId(partId);
      try {
        const updated = await publishingApi.updateDraftParts(project.id, {
          action: 'remove_part',
          partId,
        });
        onProductionUpdated?.(updated);
        setNotice('Part removed.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to remove part.');
      } finally {
        setBusyPartId(null);
      }
      return;
    }
    onChangeDraftParts(removeDraftPart(draftParts, partId));
  }

  async function handleUploadPart(partId: string, sendImmediately: boolean) {
    setError('');
    setNotice('');
    const part = draftParts.find((p) => p.id === partId);
    if (!part) return;

    if (!demo && publishingApi) {
      if (!selectedPdfFile) {
        setError('Choose a PDF file to upload for this part.');
        return;
      }
      if (!selectedPdfFile.name.toLowerCase().endsWith('.pdf')) {
        setError('Book draft files must be uploaded as PDF.');
        return;
      }
      setBusyPartId(partId);
      try {
        const cleared = await publishingApi.uploadAndClearStaffFile(
          project.id,
          selectedPdfFile,
          'book_draft',
        );
        const updated = await publishingApi.updateDraftParts(project.id, {
          action: 'attach_file',
          partId,
          fileId: cleared.id,
          sendImmediately,
        });
        onProductionUpdated?.(updated);
        setUploadingPartId(null);
        setSelectedPdfFile(null);
        setUploadFileName('');
        setNotice(
          sendImmediately
            ? `${part.label} uploaded and sent to the author for approval.`
            : `${part.label} uploaded. Send it to the author when ready.`,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to upload draft PDF.');
      } finally {
        setBusyPartId(null);
      }
      return;
    }

    const fileName = selectedPdfFile?.name ?? uploadFileName.trim();
    if (!fileName) {
      setError('Choose a PDF file or enter a filename.');
      return;
    }
    try {
      const fileUrl = selectedPdfFile ? await readFileAsDataUrl(selectedPdfFile) : null;
      const nowIso = new Date().toISOString();
      const next = uploadDraftPartFile(draftParts, partId, fileName, nowIso, {
        fileUrl,
        sendImmediately,
      });
      onChangeDraftParts(next);
      if (sendImmediately) {
        const updatedPart = next.find((p) => p.id === partId);
        onPushNotification?.({
          dedupeKey: `draft_sent:${project.id}:${partId}:v${updatedPart?.version ?? 1}`,
          eventType: 'draft_sent_for_approval',
          recipientRole: 'author',
          projectId: project.id,
          authorId: project.authorId,
          bookTitle: project.title,
          targetStage: 'draft',
          targetItemId: partId,
          title: `${part.label} is ready for your review`,
          message: `${part.label} (${part.pageRange}) of "${project.title}" has been sent for your approval.`,
        });
      }
      setUploadingPartId(null);
      setSelectedPdfFile(null);
      setUploadFileName('');
      setNotice(
        sendImmediately
          ? `${part.label} uploaded and sent to the author for approval.`
          : `${part.label} uploaded.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload draft PDF.');
    }
  }

  async function handleSendPart(partId: string) {
    setError('');
    setNotice('');
    const part = draftParts.find((p) => p.id === partId);
    if (!part) return;

    if (!demo && publishingApi) {
      setBusyPartId(partId);
      try {
        const updated = await publishingApi.updateDraftParts(project.id, {
          action: 'send_for_approval',
          partId,
        });
        onProductionUpdated?.(updated);
        setNotice(`${part.label} sent to the author for approval.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send draft part.');
      } finally {
        setBusyPartId(null);
      }
      return;
    }

    try {
      const next = sendDraftPartForApproval(draftParts, partId, new Date().toISOString());
      onChangeDraftParts(next);
      onPushNotification?.({
        dedupeKey: `draft_sent:${project.id}:${partId}:v${part.version}`,
        eventType: 'draft_sent_for_approval',
        recipientRole: 'author',
        projectId: project.id,
        authorId: project.authorId,
        bookTitle: project.title,
        targetStage: 'draft',
        targetItemId: partId,
        title: `${part.label} is ready for your review`,
        message: `${part.label} (${part.pageRange}) of "${project.title}" has been sent for your approval.`,
      });
      setNotice(`${part.label} sent to the author for approval.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send draft part.');
    }
  }

  async function handleOpenPdf(part: BookDraftPart) {
    setError('');
    if (!demo && publishingApi && part.fileId) {
      try {
        const blob = await publishingApi.readApprovedFile(project.id, part.fileId);
        const url = URL.createObjectURL(blob);
        openDataOrBlobUrl(url, part.fileName);
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to open PDF.');
      }
      return;
    }
    if (part.fileUrl) {
      openDataOrBlobUrl(part.fileUrl, part.fileName);
      return;
    }
    downloadRecordFile(part.fileName || `${part.label}.pdf`, [
      `Book: ${project.title}`,
      `${part.label} (${part.pageRange})`,
      `File: ${part.fileName}`,
      `Version: v${part.version}`,
      `Status: ${DRAFT_PART_STATUS_LABELS[part.status]}`,
    ]);
  }

  function handlePreviewPartDecision(
    partId: string,
    decision: 'approved' | 'changes_requested',
    note = '',
  ) {
    if (!demo) return;
    setError('');
    try {
      const next = recordDraftPartDecision(
        draftParts,
        partId,
        decision,
        note,
        new Date().toISOString(),
      );
      onChangeDraftParts(next);
      setFeedbackPartId(null);
      setPreviewFeedback('');
      setNotice(
        decision === 'approved'
          ? 'Part marked approved (Preview).'
          : 'Author suggestions recorded (Preview). Upload a revised draft to request fresh approval.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record response.');
    }
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Book draft parts</h2>
            <p className="book-stage-muted">
              Upload formatted PDFs part by part and send each section to the author for clear
              approval or suggestions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[15px] font-semibold text-[#242A30] tabular-nums">
              {summary.summaryText}
            </span>
            {active && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Plus className="size-4" />}
                onClick={() => {
                  setNewLabel(`Part ${draftParts.length + 1}`);
                  setNewRange('');
                  setAddingPart((v) => !v);
                }}
              >
                Add part
              </Button>
            )}
          </div>
        </div>

        <div
          className="book-part-meter"
          role="meter"
          aria-label="Book draft parts approved"
          aria-valuemin={0}
          aria-valuemax={summary.totalCount}
          aria-valuenow={summary.approvedCount}
        >
          {draftParts.map((part) => (
            <span
              key={part.id}
              data-state={
                part.status === 'approved'
                  ? 'done'
                  : part.status === 'awaiting_approval' ||
                      part.status === 'changes_requested' ||
                      part.status === 'approval_needed_again'
                    ? 'current'
                    : 'pending'
              }
            />
          ))}
        </div>

        {addingPart && active && (
          <form onSubmit={(e) => void handleAddPart(e)} className="book-inline-form">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Part name"
                placeholder="Part 4"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                required
              />
              <Input
                label="Page range"
                placeholder="Pages 91–120"
                value={newRange}
                onChange={(e) => setNewRange(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAddingPart(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={busyPartId === 'new'}>
                Save part
              </Button>
            </div>
          </form>
        )}

        {error && (
          <p role="alert" className="text-[14px] text-[#B2491F]">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[14px] text-[#1E6B42]">
            {notice}
          </p>
        )}

        <div className="book-parts-list">
          {draftParts.map((part) => {
            const isEditing = editingPartId === part.id;
            const isUploading = uploadingPartId === part.id;
            const isEnteringFeedback = feedbackPartId === part.id;
            const statusTone =
              part.status === 'approved'
                ? 'done'
                : part.status === 'changes_requested' || part.status === 'approval_needed_again'
                  ? 'attention'
                  : part.status === 'awaiting_approval'
                    ? 'waiting'
                    : part.status === 'ready_to_send'
                      ? 'active'
                      : 'muted';

            return (
              <article key={part.id} className="book-part-row">
                <div className="book-part-row__top">
                  <div className="min-w-0 space-y-1">
                    {isEditing ? (
                      <div className="flex flex-wrap items-end gap-2">
                        <Input
                          label="Part"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          wrapperClassName="w-36"
                        />
                        <Input
                          label="Pages"
                          value={editRange}
                          onChange={(e) => setEditRange(e.target.value)}
                          wrapperClassName="w-40"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          loading={busyPartId === part.id}
                          onClick={() => void handleSavePartMeta(part.id)}
                        >
                          Save
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingPartId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold text-[#242A30]">
                          {part.label} ({part.pageRange})
                        </h3>
                        {active && (
                          <button
                            type="button"
                            className="book-icon-btn"
                            aria-label={`Edit ${part.label}`}
                            onClick={() => {
                              setEditingPartId(part.id);
                              setEditLabel(part.label);
                              setEditRange(part.pageRange);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </button>
                        )}
                        {active && draftParts.length > 1 && part.status === 'not_started' && (
                          <button
                            type="button"
                            className="book-icon-btn"
                            aria-label={`Remove ${part.label}`}
                            onClick={() => void handleRemovePart(part.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="text-[14px] text-[#606B75]">
                      {part.fileName ? (
                        <span>
                          {part.fileName} · v{part.version}
                          {part.updatedAt ? ` · ${formatShortDate(part.updatedAt)}` : ''}
                        </span>
                      ) : (
                        <span>No PDF uploaded yet</span>
                      )}
                    </div>
                  </div>

                  <StageStatusText tone={statusTone} label={DRAFT_PART_STATUS_LABELS[part.status]} />
                </div>

                {/* Author feedback directly beneath the file */}
                {part.feedback && (
                  <div className="book-feedback-box" data-tone="attention">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#606B75]">
                      <strong className="font-semibold text-[#B2491F]">Author suggestions</strong>
                      {part.respondedAt && <span>{formatShortDate(part.respondedAt)}</span>}
                    </div>
                    <p className="mt-1 text-[15px] text-[#242A30]">“{part.feedback}”</p>
                  </div>
                )}

                {part.status === 'approved' && part.respondedAt && (
                  <p className="text-[14px] text-[#1E6B42]">
                    Approved by author on {formatShortDate(part.respondedAt)}.
                  </p>
                )}

                {part.status === 'awaiting_approval' && !demo && (
                  <p className="text-[14px] text-[#606B75]">
                    Sent to the author{part.sentAt ? ` on ${formatShortDate(part.sentAt)}` : ''}.
                    Waiting for their approval in the Author Portal.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {part.fileName && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Eye className="size-3.5" />}
                      onClick={() => void handleOpenPdf(part)}
                    >
                      Open PDF
                    </Button>
                  )}

                  {active && (
                    <Button
                      type="button"
                      size="sm"
                      variant={
                        part.status === 'not_started' ||
                        part.status === 'changes_requested'
                          ? 'primary'
                          : 'secondary'
                      }
                      leadingIcon={<Upload className="size-3.5" />}
                      onClick={() => {
                        setUploadingPartId(isUploading ? null : part.id);
                        setSelectedPdfFile(null);
                        setUploadFileName(
                          part.fileName ? '' : `${part.label.toLowerCase().replace(/\s+/g, '-')}.pdf`,
                        );
                      }}
                    >
                      {part.status === 'changes_requested'
                        ? 'Upload revised draft'
                        : part.fileName
                          ? 'Replace draft'
                          : 'Upload PDF'}
                    </Button>
                  )}

                  {active &&
                    part.fileName &&
                    (part.status === 'ready_to_send' || part.status === 'approval_needed_again') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={busyPartId === part.id}
                        leadingIcon={<Send className="size-3.5" />}
                        onClick={() => void handleSendPart(part.id)}
                      >
                        Send for approval
                      </Button>
                    )}

                  {/* Preview-only convenience controls (NEVER shown in connected mode) */}
                  {demo && active && part.status === 'awaiting_approval' && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        leadingIcon={<CheckCircle2 className="size-3.5" />}
                        onClick={() => handlePreviewPartDecision(part.id, 'approved')}
                      >
                        Approve (Preview)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setFeedbackPartId(isEnteringFeedback ? null : part.id);
                          setPreviewFeedback('');
                        }}
                      >
                        Not approved (Preview)
                      </Button>
                    </>
                  )}
                </div>

                {isUploading && active && (
                  <div className="book-inline-form">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="book-file-picker">
                        <Upload className="mr-2 size-4" aria-hidden="true" />
                        {selectedPdfFile ? selectedPdfFile.name : 'Choose PDF file'}
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              setSelectedPdfFile(f);
                              setUploadFileName(f.name);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {demo && (
                        <Input
                          label="Or filename"
                          placeholder="part-1-v1.pdf"
                          value={uploadFileName}
                          onChange={(e) => setUploadFileName(e.target.value)}
                          wrapperClassName="flex-1 min-w-[180px]"
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setUploadingPartId(null);
                          setSelectedPdfFile(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        loading={busyPartId === part.id}
                        onClick={() => void handleUploadPart(part.id, false)}
                      >
                        Upload PDF
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={busyPartId === part.id}
                        leadingIcon={<Send className="size-3.5" />}
                        onClick={() => void handleUploadPart(part.id, true)}
                      >
                        Upload &amp; send for approval
                      </Button>
                    </div>
                  </div>
                )}

                {demo && isEnteringFeedback && active && (
                  <div className="book-inline-form">
                    <Input
                      label="Author suggestions (required)"
                      placeholder="Please correct the chapter heading on page 42."
                      value={previewFeedback}
                      onChange={(e) => setPreviewFeedback(e.target.value)}
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setFeedbackPartId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          handlePreviewPartDecision(part.id, 'changes_requested', previewFeedback)
                        }
                      >
                        Submit suggestions (Preview)
                      </Button>
                    </div>
                  </div>
                )}

                {part.history.length > 0 && (
                  <details className="book-history-disclosure book-history-disclosure--compact">
                    <summary>
                      <ChevronDown className="size-3.5" aria-hidden="true" />
                      Previous versions ({part.history.length})
                    </summary>
                    <ul className="book-history-list">
                      {[...part.history].reverse().map((h) => (
                        <li key={`${part.id}-v${h.version}`} className="book-history-row">
                          <span>
                            <strong>
                              {h.fileName} · v{h.version}
                            </strong>
                            {h.feedback ? ` — “${h.feedback}”` : ''}
                          </span>
                          <span className="text-[13px] text-[#606B75]">
                            {DRAFT_PART_STATUS_LABELS[h.status]} · {formatShortDate(h.at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Stage 4: ISBN (Government Application Tracking & Allotment Letter)         */
/* -------------------------------------------------------------------------- */

interface IsbnStageProps {
  project: Project;
  author: Author | undefined;
  projects: ProjectState;
  isbnRecords: Record<string, EditionIsbnRecord>;
  onChangeIsbnRecords: (next: Record<string, EditionIsbnRecord>) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  onUpdateProjects: (next: ProjectState) => void;
  active: boolean;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
}

export function IsbnStageView({
  project,
  author,
  projects,
  isbnRecords,
  onChangeIsbnRecords,
  onProductionUpdated,
  onPushNotification,
  onUpdateProjects,
  active,
  demo,
  publishingApi,
}: IsbnStageProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [addingEdition, setAddingEdition] = useState(false);
  const [newFormat, setNewFormat] = useState<Format>('paperback');
  const [newLanguage, setNewLanguage] = useState('English');
  const [appDateDrafts, setAppDateDrafts] = useState<Record<string, string>>({});
  const [appRefDrafts, setAppRefDrafts] = useState<Record<string, string>>({});
  const [isbnDrafts, setIsbnDrafts] = useState<Record<string, string>>({});
  const [allotmentFiles, setAllotmentFiles] = useState<Record<string, File | null>>({});
  const [busyEditionId, setBusyEditionId] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{ title: string; url: string } | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const canMutateDemo = active && demo;

  function updateEditionRecord(
    editionId: string,
    updater: (current: EditionIsbnRecord) => EditionIsbnRecord,
  ) {
    const edition = project.editions.find((e) => e.id === editionId);
    if (!edition) return;
    const current = ensureEditionIsbnRecord(isbnRecords, edition, project.publishedDemo);
    onChangeIsbnRecords({
      ...isbnRecords,
      [editionId]: updater(current),
    });
  }

  function handleAddEdition(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!canMutateDemo) return;
    try {
      const next = addEdition(
        projects,
        project.id,
        { format: newFormat, language: newLanguage },
        new Date().toISOString(),
      );
      onUpdateProjects(next);
      setAddingEdition(false);
      setNotice(`Added ${formats[newFormat]} edition.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add edition.');
    }
  }

  async function handleMarkApplied(editionId: string) {
    setError('');
    setNotice('');
    const applicationDate = appDateDrafts[editionId] || todayIso;
    const applicationRef = (appRefDrafts[editionId] ?? '').trim();

    if (!demo && publishingApi) {
      setBusyEditionId(editionId);
      try {
        const updated = await publishingApi.updateIsbn(project.id, {
          action: 'mark_applied',
          editionId,
          applicationDate,
          applicationRef,
        });
        onProductionUpdated?.(updated);
        setNotice('Marked as applied. Waiting for official government ISBN allotment.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save ISBN application status.');
      } finally {
        setBusyEditionId(null);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    updateEditionRecord(editionId, (cur) => ({
      ...cur,
      bookInfoPrepared: true,
      status: 'awaiting_allotment',
      applicationStatus: 'submitted',
      applicationDate,
      applicationRef,
      updatedAt: nowIso,
    }));
    setNotice('Marked as applied. Awaiting ISBN allotment.');
  }

  async function handleMarkNotRequired(editionId: string) {
    setError('');
    setNotice('');
    if (!demo && publishingApi) {
      setBusyEditionId(editionId);
      try {
        const updated = await publishingApi.updateIsbn(project.id, {
          action: 'mark_not_required',
          editionId,
        });
        onProductionUpdated?.(updated);
        setNotice('Edition marked as ISBN not required.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update ISBN status.');
      } finally {
        setBusyEditionId(null);
      }
      return;
    }

    updateEditionRecord(editionId, (cur) => ({
      ...cur,
      status: 'not_required',
      applicationStatus: 'not_started',
      updatedAt: new Date().toISOString(),
    }));
    setNotice('Edition marked as ISBN not required.');
  }

  async function handleSaveReceivedIsbn(editionId: string) {
    setError('');
    setNotice('');
    const raw = isbnDrafts[editionId] ?? '';
    const check = validateIsbn13(raw);
    if (!check.valid) {
      setError(check.error ?? 'Enter a valid 13-digit ISBN.');
      return;
    }

    const file = allotmentFiles[editionId];
    const existing = isbnRecords[editionId];
    if (!file && !existing?.allotmentFileName) {
      setError('Upload the official ISBN allotment letter (PDF or image) before saving.');
      return;
    }
    if (file) {
      const fileCheck = validateAllotmentFile(file.name, file.size, file.type);
      if (!fileCheck.valid) {
        setError(fileCheck.error ?? 'Choose a valid allotment letter file.');
        return;
      }
    }

    if (!demo && publishingApi) {
      setBusyEditionId(editionId);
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
        setAllotmentFiles((prev) => ({ ...prev, [editionId]: null }));
        setNotice(`Saved ISBN ${check.normalized} and notified the author.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save ISBN record.');
      } finally {
        setBusyEditionId(null);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    const previewUrl = file ? await readFileAsDataUrl(file) : existing?.allotmentPreviewUrl ?? null;
    updateEditionRecord(editionId, (rec) => ({
      ...rec,
      bookInfoPrepared: true,
      status: 'isbn_received',
      applicationStatus: 'received',
      isbnNumber: check.normalized,
      allotmentFileName: file?.name ?? rec.allotmentFileName,
      allotmentMime: file?.type ?? rec.allotmentMime,
      allotmentPreviewUrl: previewUrl,
      allotmentUploadedAt: nowIso,
      authorNotified: true,
      authorNotifiedAt: nowIso,
      updatedAt: nowIso,
    }));

    const edition = project.editions.find((e) => e.id === editionId);
    if (canMutateDemo && edition && edition.isbnStatus === 'not_recorded') {
      try {
        onUpdateProjects(reviewIsbn(projects, project.id, editionId, nowIso));
      } catch {
        // Keep local ISBN update if already reviewed
      }
    }

    onPushNotification?.({
      dedupeKey: `isbn_received:${project.id}:${editionId}:${check.normalized}`,
      eventType: 'isbn_received',
      recipientRole: 'author',
      projectId: project.id,
      authorId: project.authorId,
      bookTitle: project.title,
      targetStage: 'isbn',
      targetItemId: editionId,
      title: 'Your book’s ISBN has been received',
      message: "Your book's ISBN has been received. You can view it in your publishing workspace.",
    });

    setAllotmentFiles((prev) => ({ ...prev, [editionId]: null }));
    setNotice(`Saved ISBN ${check.normalized} and notified the author.`);
  }

  async function handleViewAllotmentLetter(rec: EditionIsbnRecord) {
    setError('');
    if (!demo && publishingApi && rec.allotmentFileId) {
      try {
        const blob = await publishingApi.readApprovedFile(project.id, rec.allotmentFileId);
        const url = URL.createObjectURL(blob);
        if (blob.type.startsWith('image/')) {
          setPreviewModal({ title: rec.allotmentFileName, url });
        } else {
          openDataOrBlobUrl(url, rec.allotmentFileName);
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to open allotment letter.');
      }
      return;
    }
    if (rec.allotmentPreviewUrl) {
      if (rec.allotmentMime.startsWith('image/')) {
        setPreviewModal({ title: rec.allotmentFileName, url: rec.allotmentPreviewUrl });
      } else {
        openDataOrBlobUrl(rec.allotmentPreviewUrl, rec.allotmentFileName);
      }
      return;
    }
    downloadRecordFile(rec.allotmentFileName || 'isbn-allotment-letter.txt', [
      `Official ISBN Allotment Record`,
      `Book: ${project.title}`,
      `ISBN: ${rec.isbnNumber}`,
      `Document: ${rec.allotmentFileName}`,
    ]);
  }

  const languages = Array.from(new Set(project.editions.map((e) => e.language))).join(', ') || 'English';
  const editionFormats =
    project.editions.length > 0
      ? project.editions.map((e) => formats[e.format]).join(', ')
      : 'None added yet';

  return (
    <div className="book-stage-content">
      {/* Book Information Summary */}
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Book information for ISBN application</h2>
            <p className="book-stage-muted">
              ISBNs are issued by the government ISBN agency. Use these book details when applying,
              then record the allotted ISBN and official allotment letter below.
            </p>
          </div>
          {canMutateDemo && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<Plus className="size-4" />}
              onClick={() => setAddingEdition((v) => !v)}
            >
              Add edition
            </Button>
          )}
        </div>

        <dl className="book-kv-grid">
          <div>
            <dt>Book title</dt>
            <dd>{project.title}</dd>
          </div>
          <div>
            <dt>Author</dt>
            <dd>{author?.name ?? project.authorId}</dd>
          </div>
          <div>
            <dt>Publisher</dt>
            <dd>Astralink Publishing</dd>
          </div>
          <div>
            <dt>Language</dt>
            <dd>{languages}</dd>
          </div>
          <div>
            <dt>Book format</dt>
            <dd>{editionFormats}</dd>
          </div>
          <div>
            <dt>Edition</dt>
            <dd>
              {project.editions.length > 0
                ? `${project.editions.length} edition${project.editions.length === 1 ? '' : 's'} configured`
                : 'First edition'}
            </dd>
          </div>
        </dl>

        {addingEdition && canMutateDemo && (
          <form onSubmit={handleAddEdition} className="book-inline-form">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Format"
                value={newFormat}
                onValueChange={(v) => setNewFormat(v as Format)}
                options={[
                  { value: 'paperback', label: 'Paperback' },
                  { value: 'hardcover', label: 'Hardcover' },
                  { value: 'ebook', label: 'Ebook' },
                ]}
              />
              <Input
                label="Language"
                value={newLanguage}
                onChange={(e) => setNewLanguage(e.target.value)}
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAddingEdition(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Add edition
              </Button>
            </div>
          </form>
        )}

        {error && (
          <p role="alert" className="text-[14px] text-[#B2491F]">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[14px] text-[#1E6B42]">
            {notice}
          </p>
        )}
      </section>

      {/* Per-Edition 3-State Government Application Tracker */}
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Government ISBN tracking by edition</h2>
            <p className="book-stage-muted">
              Track each edition separately: Not applied → Awaiting allotment → ISBN received.
            </p>
          </div>
        </div>

        {project.editions.length === 0 ? (
          <p className="book-stage-muted">
            No editions added yet. Add a Paperback, Hardcover, or Ebook edition above to start ISBN
            tracking.
          </p>
        ) : (
          <div className="book-parts-list">
            {project.editions.map((edition) => {
              const rec = ensureEditionIsbnRecord(isbnRecords, edition, project.publishedDemo);
              const isbnInput = isbnDrafts[edition.id] ?? rec.isbnNumber;
              const pickedFile = allotmentFiles[edition.id] ?? null;

              return (
                <article key={edition.id} className="book-part-row">
                  <div className="book-part-row__top">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Hash className="size-4 text-[#0A2A66]" aria-hidden="true" />
                        <h3 className="text-[16px] font-semibold text-[#242A30]">
                          {formats[edition.format]} · {edition.language}
                        </h3>
                      </div>
                      <p className="text-[14px] text-[#606B75]">
                        {rec.status === 'isbn_received'
                          ? rec.isbnNumber
                            ? `Official ISBN: ${rec.isbnNumber}`
                            : 'ISBN recorded'
                          : rec.status === 'awaiting_allotment'
                            ? `Awaiting ISBN allotment${rec.applicationDate ? ` · Applied ${formatShortDate(rec.applicationDate)}` : ''}${rec.applicationRef ? ` · Ref: ${rec.applicationRef}` : ''}`
                            : rec.status === 'not_required'
                              ? 'ISBN marked not required for this edition.'
                              : 'Not applied yet. Submit the application on the government ISBN portal, then mark as applied.'}
                      </p>
                    </div>

                    <StageStatusText
                      tone={
                        rec.status === 'isbn_received'
                          ? 'done'
                          : rec.status === 'awaiting_allotment'
                            ? 'waiting'
                            : 'muted'
                      }
                      label={ISBN_STATUS_LABELS[rec.status]}
                    />
                  </div>

                  {/* State 1: Not applied */}
                  {active && rec.status === 'not_applied' && (
                    <div className="book-inline-form">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                          label="Application date"
                          type="date"
                          value={appDateDrafts[edition.id] ?? todayIso}
                          onChange={(e) =>
                            setAppDateDrafts((prev) => ({ ...prev, [edition.id]: e.target.value }))
                          }
                        />
                        <Input
                          label="Application reference (optional)"
                          placeholder="e.g., ISBN-IND-2026-4410"
                          value={appRefDrafts[edition.id] ?? ''}
                          onChange={(e) =>
                            setAppRefDrafts((prev) => ({ ...prev, [edition.id]: e.target.value }))
                          }
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {(demo || project.id === 'TEST-722c4164a278707547d909088276') && <button
                          type="button"
                          className="text-link text-[13px]"
                          onClick={() => void handleMarkNotRequired(edition.id)}
                        >
                          Mark ISBN not required
                        </button>}
                        <Button
                          type="button"
                          variant="primary"
                          loading={busyEditionId === edition.id}
                          onClick={() => void handleMarkApplied(edition.id)}
                        >
                          Mark as applied
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* State 2: Awaiting allotment */}
                  {active && rec.status === 'awaiting_allotment' && (
                    <div className="book-inline-form">
                      <div className="text-[14px] font-medium text-[#242A30]">
                        Record ISBN-13 and share the official letter in the author’s My Documents
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                          label="ISBN-13"
                          placeholder="978-93-12345-67-2"
                          value={isbnInput}
                          onChange={(e) =>
                            setIsbnDrafts((prev) => ({ ...prev, [edition.id]: e.target.value }))
                          }
                        />
                        <div className="space-y-1.5">
                          <span className="block text-[13px] font-medium text-[#242A30]">
                            Official allotment letter (PDF or image)
                          </span>
                          <label className="book-file-picker w-full justify-start">
                            <Upload className="mr-2 size-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {pickedFile?.name || rec.allotmentFileName || 'Upload allotment letter'}
                            </span>
                            <input
                              type="file"
                              accept=".pdf,.jpg,.jpeg,.png,.webp"
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) {
                                  const check = validateAllotmentFile(f.name, f.size, f.type);
                                  if (!check.valid) {
                                    setError(check.error ?? 'Choose a valid allotment letter.');
                                  } else {
                                    setError('');
                                    setAllotmentFiles((prev) => ({ ...prev, [edition.id]: f }));
                                  }
                                }
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="primary"
                          loading={busyEditionId === edition.id}
                          onClick={() => void handleSaveReceivedIsbn(edition.id)}
                        >
                          Save ISBN &amp; share letter
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* State 3: ISBN received */}
                  {rec.status === 'isbn_received' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[#EAEAEA] bg-[#FFFFFF] px-4 py-3">
                      <div className="space-y-0.5">
                        <div className="text-[15px] font-semibold text-[#242A30] tabular-nums">
                          {rec.isbnNumber || 'ISBN recorded'}
                        </div>
                        <div className="text-[13px] text-[#606B75]">
                          {rec.allotmentFileName
                            ? `Allotment letter: ${rec.allotmentFileName}`
                            : 'Official allotment record saved'}
                          {rec.authorNotifiedAt
                            ? ` · Author notified ${formatShortDate(rec.authorNotifiedAt)}`
                            : ''}
                        </div>
                      </div>
                      {(rec.allotmentFileName || rec.allotmentFileId) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Download className="size-3.5" />}
                          onClick={() => void handleViewAllotmentLetter(rec)}
                        >
                          View allotment letter
                        </Button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ImagePreviewModal
        title={previewModal?.title ?? ''}
        imageUrl={previewModal?.url ?? null}
        onClose={() => setPreviewModal(null)}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Stage 5: Final Approval                                                    */
/* -------------------------------------------------------------------------- */

interface FinalApprovalStageProps {
  project: Project;
  author: Author | undefined;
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
}

export function FinalApprovalStageView({
  project,
  author,
  projects,
  summary,
  draftParts,
  coverState,
  onPushNotification,
  active,
  demo,
  publishingApi,
  onUpdateProjects,
  onJumpToStage,
  onPersistedProject,
}: FinalApprovalStageProps) {
  const [sentLocalFinal, setSentLocalFinal] = useState(false);
  const [finalPdf, setFinalPdf] = useState<File | null>(null);
  const [sendingFinal, setSendingFinal] = useState(false);
  const proofStep = Array.isArray(project.milestones)
    ? project.milestones.find((item) => item.id === 'author_proof')
    : project.milestones?.author_proof;
  const isAwaitingFinal = proofStep?.state === 'awaiting_author' && summary.finalProofCurrent;
  const currentProofApproved = proofStep?.state === 'approved' && summary.finalProofCurrent;
  const canRequestFinal = demo ? summary.allSafeguardsSatisfied : summary.finalReviewReady;
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const approvedSlotSample = coverState.approvedSlot && coverState.approvalStatus === 'approved'
    ? coverState.samples[coverState.approvedSlot]
    : undefined;
  const latestInterior = project.versions
    .filter((v) => v.kind === 'interior' || v.kind === 'ebook_asset')
    .at(-1);
  const latestManuscript = currentVersion(project, 'manuscript', null);
  const partsSummary = summarizeDraftParts(draftParts);
  const openProofs = pendingProofs(project);
  const isApproved = summary.stages['final-approval'].status === 'done';

  async function handleSendFinalBook() {
    setError('');
    setNotice('');
    if (!canRequestFinal) {
      setError('Complete the remaining book steps before sending the final PDF.');
      return;
    }
    if (!demo) {
      if (!publishingApi?.configured || !onPersistedProject) {
        setError('The approval service is unavailable.');
        return;
      }
      if (!finalPdf || !/\.pdf$/i.test(finalPdf.name)) {
        setError('Choose the complete book PDF first.');
        return;
      }
      setSendingFinal(true);
      try {
        const saved = await publishingApi.uploadAndClearStaffFile(project.id, finalPdf, 'proof');
        const next = await publishingApi.updateProject(project.id, 'advance', {
          milestone: 'author_proof', decision: 'awaiting_author',
          fileId: saved.id, expectedRevision: project.workflowRevision ?? 1,
        }, crypto.randomUUID());
        onPersistedProject(next);
        setFinalPdf(null);
        setNotice('Final book sent to the author for review.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send the final book.');
      } finally {
        setSendingFinal(false);
      }
      return;
    }
    setSentLocalFinal(true);
    onPushNotification?.({
      dedupeKey: `final_book_ready:${project.id}`,
      eventType: 'final_book_ready_for_review',
      recipientRole: 'author',
      projectId: project.id,
      authorId: project.authorId,
      bookTitle: project.title,
      targetStage: 'final-approval',
      title: 'Final book is ready for your approval',
      message: `The complete cover and formatted draft for "${project.title}" are ready for your final approval.`,
    });
    setNotice('Final book sent in demo mode.');
  }

  function handlePreviewApproveOpenProofs() {
    if (!demo || !active) return;
    setError('');
    try {
      let next = projects;
      const nowIso = new Date().toISOString();
      for (const proof of openProofs) {
        next = simulateProofDecision(next, project.id, proof.versionId, 'approved_demo', nowIso);
      }
      onUpdateProjects(next);
      setNotice('Pending approval confirmed (Preview).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm approval.');
    }
  }

  return (
    <div className="book-stage-content">
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Final book package</h2>
            <p className="book-stage-muted">
              Confirm the approved cover, complete book draft, and required checks before final
              author sign-off.
            </p>
          </div>
          <StageStatusText
            tone={
              isApproved
                ? 'done'
                : summary.stages['final-approval'].status === 'attention'
                  ? 'attention'
                  : summary.stages['final-approval'].status === 'waiting' || sentLocalFinal
                    ? 'waiting'
                    : 'active'
            }
            label={
              sentLocalFinal && !isApproved
                ? 'Awaiting approval'
                : summary.stages['final-approval'].statusLabel
            }
          />
        </div>

        <div className="book-final-grid">
          <div className="book-final-card">
            <div className="flex items-start gap-4">
              <BookCoverArt
                title={project.title}
                authorName={author?.name ?? 'Author'}
                imageUrl={approvedSlotSample?.previewUrl}
                fileName={approvedSlotSample?.fileName}
                version={approvedSlotSample?.version}
                size="sm"
              />
              <div className="space-y-1.5 min-w-0">
                <span className="text-[13px] font-medium text-[#606B75]">Final cover</span>
                <div className="text-[16px] font-semibold text-[#242A30] break-words">
                  {approvedSlotSample?.fileName || 'No cover uploaded'}
                </div>
                <StageStatusText
                  tone={summary.stages.cover.status === 'done' ? 'done' : 'attention'}
                  label={summary.stages.cover.statusLabel}
                />
                {summary.stages.cover.status !== 'done' && (
                  <div>
                    <button
                      type="button"
                      className="text-link text-[14px]"
                      onClick={() => onJumpToStage('cover')}
                    >
                      Open Book Cover
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="book-final-card">
            <div className="space-y-1.5">
              <span className="text-[13px] font-medium text-[#606B75]">Complete book draft</span>
              <div className="text-[16px] font-semibold text-[#242A30] break-words">
                {partsSummary.approvedCount > 0
                  ? partsSummary.summaryText
                  : latestInterior?.name ?? latestManuscript?.name ?? 'No book PDF uploaded yet'}
              </div>
              <StageStatusText
                tone={summary.stages.draft.status === 'done' ? 'done' : 'attention'}
                label={summary.stages.draft.statusLabel}
              />
              {summary.stages.draft.status !== 'done' && (
                <div>
                  <button
                    type="button"
                    className="text-link text-[14px]"
                    onClick={() => onJumpToStage('draft')}
                  >
                    Open Book Draft
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Required checks before publishing</h2>
            <p className="book-stage-muted">
              Every item below must be complete before the book can move to printing and publishing.
            </p>
          </div>
        </div>

        <ul className="book-checklist">
          {summary.safeguards.map((item) => (
            <li key={item.id} className="book-checklist__row">
              <div className="flex items-start gap-3 min-w-0">
                {item.satisfied ? (
                  <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-[#1E6B42]" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 size-4.5 shrink-0 text-[#B2491F]" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="text-[15px] font-medium text-[#242A30]">{item.label}</div>
                  <p className="text-[14px] text-[#606B75]">{item.detail}</p>
                </div>
              </div>
              {!item.satisfied && item.externalHref && (
                <a href={item.externalHref} className="text-link text-[14px] shrink-0">
                  {item.externalLabel}
                </a>
              )}
            </li>
          ))}
        </ul>

        <div className="book-final-action-row">
          <div className="space-y-1">
            <div className="text-[15px] font-semibold text-[#242A30]">
              Author&apos;s final approval
            </div>
            <p className="text-[14px] text-[#606B75]">
              {isApproved
                ? 'Author has approved the complete book for publishing.'
                : sentLocalFinal || isAwaitingFinal
                  ? 'Final book sent — waiting for author confirmation.'
                  : currentProofApproved
                    ? 'Author approved the PDF. Complete the final file check.'
                    : canRequestFinal
                    ? 'Everything is ready to send to the author for final sign-off.'
                    : 'Complete the remaining checks above before sending the final book.'}
            </p>
          </div>
          {active && !isApproved && (
            <div className="flex flex-wrap gap-2.5">
              {demo && openProofs.length > 0 && (
                <Button type="button" variant="secondary" onClick={handlePreviewApproveOpenProofs}>
                  Approve open items (Preview)
                </Button>
              )}
              {!demo && !isAwaitingFinal && !currentProofApproved && (
                <label className="book-file-picker">
                  <Upload className="size-4" aria-hidden="true" />
                  {finalPdf?.name || 'Choose complete book PDF'}
                  <input type="file" accept=".pdf,application/pdf" className="sr-only"
                    disabled={sendingFinal} onChange={(event) => setFinalPdf(event.target.files?.[0] ?? null)} />
                </label>
              )}
              {(demo || (!isAwaitingFinal && !currentProofApproved)) && <Button
                type="button"
                variant="primary"
                leadingIcon={<Send className="size-4" />}
                loading={sendingFinal}
                disabled={!canRequestFinal || (!demo && (!finalPdf || !publishingApi?.configured || !onPersistedProject))}
                onClick={() => void handleSendFinalBook()}
              >
                Send final book for approval
              </Button>}
              {!demo && isAwaitingFinal && <span className="text-[14px] text-[#606B75]">Awaiting author approval</span>}
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="text-[14px] text-[#B2491F]">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[14px] text-[#1E6B42]">
            {notice}
          </p>
        )}
      </section>

      {!demo && publishingApi && (
        <details className="book-stage-section">
          <summary className="cursor-pointer text-[15px] font-medium">File checks and final release</summary>
          <ConnectedProjectWorkflow
            project={project}
            scope="author_proof"
            api={publishingApi}
            onUpdate={(nextProject) => onPersistedProject?.(nextProject)}
          />
          <ConnectedProjectWorkflow
            project={project}
            scope="quality"
            api={publishingApi}
            onUpdate={(nextProject) => onPersistedProject?.(nextProject)}
          />
        </details>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Stage 6: Publishing (Vertical Checklist + Dedicated Online Availability)   */
/* -------------------------------------------------------------------------- */

interface PublishingStageProps {
  project: Project;
  ops: OpsState;
  summary: BookProductionSummary;
  publishingProgress: PublishingProgressState;
  onChangePublishingProgress: (next: PublishingProgressState) => void;
  onProductionUpdated?: (next: BookProductionState) => void;
  onPushNotification?: PushNotifFn;
  demo: boolean;
  publishingApi?: PublishingOperationsAdapter;
  onPersistedProject?: (project: Project) => void;
}

export function PublishingStageView({
  project,
  summary,
  publishingProgress,
  onChangePublishingProgress,
  onProductionUpdated,
  onPushNotification,
  demo,
  publishingApi,
  onPersistedProject,
}: PublishingStageProps) {
  const linksSectionRef = useRef<HTMLElement>(null);
  const [editingPlatform, setEditingPlatform] = useState<PlatformLinkKey | null>(null);
  const [urlDrafts, setUrlDrafts] = useState<Partial<Record<PlatformLinkKey, string>>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const initialDispatch = publishingProgress.authorCopiesDispatch ?? {
    count: 0,
    courier: '',
    trackingId: '',
    dispatchedAt: null,
    status: 'pending' as const,
  };
  const [copyCount, setCopyCount] = useState(String(initialDispatch.count ?? 0));
  const [copyStatus, setCopyStatus] = useState<'pending' | 'packing' | 'dispatched' | 'delivered'>(
    initialDispatch.status ?? 'pending',
  );
  const [copyCourier, setCopyCourier] = useState(initialDispatch.courier ?? '');
  const [copyTrackingId, setCopyTrackingId] = useState(initialDispatch.trackingId ?? '');

  async function handleSaveAuthorCopies() {
    setError('');
    setNotice('');
    const count = Number.parseInt(copyCount || '0', 10);
    if (!Number.isInteger(count) || count < 0 || count > 100000) {
      setError('Enter a valid non-negative copy count.');
      return;
    }
    const payload = {
      count,
      status: copyStatus,
      courier: copyCourier.trim(),
      trackingId: copyTrackingId.trim(),
    };
    if (!demo && publishingApi) {
      setBusyKey('author_copies');
      try {
        const updated = await publishingApi.updatePublishing(project.id, {
          action: 'save_author_copies',
          ...payload,
        });
        onProductionUpdated?.(updated);
        setNotice('Author copies dispatch updated.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save author copies dispatch.');
      } finally {
        setBusyKey(null);
      }
      return;
    }
    onChangePublishingProgress({
      ...publishingProgress,
      authorCopiesDispatch: {
        ...payload,
        dispatchedAt:
          copyStatus === 'dispatched' || copyStatus === 'delivered'
            ? initialDispatch.dispatchedAt ?? new Date().toISOString()
            : null,
      },
    });
    setNotice('Author copies dispatch updated.');
  }

  async function handleToggleStep(
    step: 'ready_for_printing' | 'printing_completed' | 'published',
    nextDone: boolean,
  ) {
    setError('');
    setNotice('');

    if (nextDone && !summary.allSafeguardsSatisfied) {
      setError(
        'Complete all required checks in Final Approval (cover, draft, ISBN, agreement, and payment) before marking this step complete.',
      );
      return;
    }

    if (!demo && publishingApi) {
      setBusyKey(step);
      try {
        const updated = await publishingApi.updatePublishing(project.id, {
          action: 'update_step',
          step,
          completed: nextDone,
        });
        onProductionUpdated?.(updated);
        setNotice(
          step === 'published' && nextDone
            ? 'Book marked as published and author notified.'
            : 'Publishing progress updated.',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update publishing progress.');
      } finally {
        setBusyKey(null);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    if (step === 'printing_completed' && nextDone && !publishingProgress.readyForPrintingAt) {
      setError('Mark Ready for printing first.');
      return;
    }
    if (step === 'published' && nextDone && !publishingProgress.printingCompletedAt) {
      setError('Mark Printing completed first.');
      return;
    }

    const next: PublishingProgressState = {
      ...publishingProgress,
      readyForPrintingAt:
        step === 'ready_for_printing' ? (nextDone ? nowIso : null) : publishingProgress.readyForPrintingAt,
      printingCompletedAt:
        step === 'printing_completed' ? (nextDone ? nowIso : null) : publishingProgress.printingCompletedAt,
      publishedAt: step === 'published' ? (nextDone ? nowIso : null) : publishingProgress.publishedAt,
    };
    onChangePublishingProgress(next);

    if (step === 'published' && nextDone) {
      onPushNotification?.({
        dedupeKey: `book_published:${project.id}`,
        eventType: 'book_published',
        recipientRole: 'author',
        projectId: project.id,
        authorId: project.authorId,
        bookTitle: project.title,
        targetStage: 'publishing',
        title: 'Your book has been published',
        message: `"${project.title}" has been marked as published.`,
      });
      setNotice('Book marked as published and author notified.');
    } else {
      setNotice('Publishing progress updated.');
    }
  }

  async function handleSavePlatformLink(platform: PlatformLinkKey) {
    setError('');
    setNotice('');
    const raw = urlDrafts[platform] ?? publishingProgress.platformLinks[platform]?.url ?? '';
    const check = validatePlatformUrl(platform, raw);
    if (!check.valid) {
      setError(check.error ?? 'Enter a valid public bookstore link.');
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
        setEditingPlatform(null);
        setNotice(
          check.normalized
            ? `Saved ${PLATFORM_DEFINITIONS.find((d) => d.key === platform)?.label} link and notified the author.`
            : 'Cleared publication link.',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to save publication link.');
      } finally {
        setBusyKey(null);
      }
      return;
    }

    const nowIso = new Date().toISOString();
    const label = PLATFORM_DEFINITIONS.find((d) => d.key === platform)?.label ?? platform;
    const prevUrl = publishingProgress.platformLinks[platform]?.url ?? '';
    const updatedLinks = {
      ...publishingProgress.platformLinks,
      [platform]: {
        platform,
        label,
        url: check.normalized,
        status: (check.normalized ? 'live' : 'not_listed') as 'live' | 'not_listed',
        updatedAt: nowIso,
      },
    };
    const anyLive = Object.values(updatedLinks).some((l) => l.status === 'live');
    onChangePublishingProgress({
      ...publishingProgress,
      platformLinks: updatedLinks,
      availableOnlineAt: anyLive ? publishingProgress.availableOnlineAt ?? nowIso : null,
    });

    if (check.normalized && check.normalized !== prevUrl) {
      onPushNotification?.({
        dedupeKey: `purchase_link:${project.id}:${platform}:${check.normalized}`,
        eventType: 'new_purchase_link_available',
        recipientRole: 'author',
        projectId: project.id,
        authorId: project.authorId,
        bookTitle: project.title,
        targetStage: 'publishing',
        targetItemId: platform,
        title: `Your book is now listed on ${label}`,
        message: `"${project.title}" is now available on ${label}. You can open the store link from your workspace.`,
      });
    }

    setEditingPlatform(null);
    setNotice(check.normalized ? `Saved ${label} link.` : `Cleared ${label} link.`);
  }

  return (
    <div className="book-stage-content">
      {/* Clean Vertical 4-Step Publishing Checklist */}
      <section className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Publishing progress</h2>
            <p className="book-stage-muted">
              Update each milestone as printing and online listings are completed. Required
              approvals, ISBN, and payment checks remain protected automatically.
            </p>
          </div>
          <StageStatusText
            tone={summary.stages.publishing.status === 'done' ? 'done' : 'active'}
            label={summary.stages.publishing.statusLabel}
          />
        </div>

        <ol className="book-publishing-checklist">
          {summary.publishingSteps.map((step, index) => (
            <li
              key={step.id}
              className="book-publishing-checkrow"
              data-done={step.done ? 'true' : 'false'}
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="book-publishing-step__badge" aria-hidden="true">
                  {step.done ? <Check className="size-4" /> : index + 1}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-semibold text-[#242A30]">{step.label}</span>
                    {step.done && step.completedAt && (
                      <span className="text-[13px] text-[#1E6B42]">
                        Completed {formatShortDate(step.completedAt)}
                      </span>
                    )}
                  </div>
                  <p className="text-[14px] text-[#606B75]">{step.detail}</p>
                </div>
              </div>

              <div className="shrink-0">
                {step.id === 'available_online' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => linksSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  >
                    {step.actionLabel}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant={step.done ? 'ghost' : 'secondary'}
                    loading={busyKey === step.id}
                    onClick={() =>
                      void handleToggleStep(
                        step.id as 'ready_for_printing' | 'printing_completed' | 'published',
                        !step.done,
                      )
                    }
                  >
                    {step.done ? 'Undo' : step.actionLabel}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ol>

        {error && (
          <p role="alert" className="text-[14px] text-[#B2491F]">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[14px] text-[#1E6B42]">
            {notice}
          </p>
        )}
      </section>

      {/* Dedicated Online Availability Section */}
      <section ref={linksSectionRef} className="book-stage-section">
        <div className="book-stage-section__head">
          <div>
            <h2>Online availability</h2>
            <p className="book-stage-muted">
              Add public bookstore links where readers can view or buy this book. All platforms are
              optional and appear directly in the Author Portal once saved.
            </p>
          </div>
        </div>

        <ul className="book-platform-list">
          {PLATFORM_DEFINITIONS.map((def) => {
            const record = publishingProgress.platformLinks[def.key] ?? {
              platform: def.key,
              label: def.label,
              url: '',
              status: 'not_listed',
              updatedAt: null,
            };
            const isEditing = editingPlatform === def.key;
            const draftValue = urlDrafts[def.key] ?? record.url;
            const isLive = record.status === 'live' && Boolean(record.url);

            return (
              <li key={def.key} className="book-platform-row">
                <div className="book-platform-row__main">
                  <div className="flex items-start gap-3 min-w-0">
                    <Globe className="mt-0.5 size-4.5 shrink-0 text-[#0A2A66]" aria-hidden="true" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <strong className="text-[15px] font-semibold text-[#242A30]">
                          {def.label}
                        </strong>
                        <StageStatusText
                          tone={isLive ? 'done' : 'muted'}
                          label={isLive ? 'Live' : 'Not listed'}
                        />
                      </div>
                      <p className="text-[14px] text-[#606B75] break-all">
                        {isLive ? record.url : 'No public store link added yet'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isLive && (
                      <a
                        href={record.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-link inline-flex items-center gap-1 text-[14px] px-2 py-1"
                      >
                        Open link <ExternalLink className="size-3.5" />
                      </a>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setError('');
                        setEditingPlatform(isEditing ? null : def.key);
                        setUrlDrafts((prev) => ({ ...prev, [def.key]: record.url }));
                      }}
                    >
                      {isEditing ? 'Close' : isLive ? 'Edit' : 'Add link'}
                    </Button>
                  </div>
                </div>

                {isEditing && (
                  <div className="book-inline-form mt-3">
                    <Input
                      label={`${def.label} public URL`}
                      type="url"
                      placeholder={def.placeholder}
                      value={draftValue}
                      onChange={(e) =>
                        setUrlDrafts((prev) => ({ ...prev, [def.key]: e.target.value }))
                      }
                    />
                    {def.key === 'kindle_kdp' && (
                      <p className="text-[13px] text-[#606B75]">
                        Enter the public Kindle store link (amazon.in or amazon.com) — never a
                        private KDP bookshelf or publisher dashboard URL.
                      </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingPlatform(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={busyKey === def.key}
                        onClick={() => void handleSavePlatformLink(def.key)}
                      >
                        Save link
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="book-stage-section space-y-4">
        <div className="book-stage-section__head">
          <div>
            <h2>Author copies dispatch</h2>
            <p className="book-stage-muted">
              Record complimentary author copy count, courier, and tracking ID. Updates appear in the Author Portal.
            </p>
          </div>
          <StageStatusText
            tone={copyStatus === 'delivered' ? 'done' : copyStatus === 'dispatched' ? 'active' : 'muted'}
            label={
              copyStatus === 'delivered'
                ? 'Delivered'
                : copyStatus === 'dispatched'
                  ? 'Dispatched'
                  : copyStatus === 'packing'
                    ? 'Packing'
                    : 'Pending'
            }
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-[13px] font-medium text-[#242A30]">
            Copies count
            <input
              type="number"
              min={0}
              max={100000}
              value={copyCount}
              onChange={(e) => setCopyCount(e.target.value)}
              className="mt-1 block min-h-[40px] w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-[14px]"
            />
          </label>
          <label className="space-y-1 text-[13px] font-medium text-[#242A30]">
            Dispatch status
            <select
              value={copyStatus}
              onChange={(e) =>
                setCopyStatus(e.target.value as 'pending' | 'packing' | 'dispatched' | 'delivered')
              }
              className="mt-1 block min-h-[40px] w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-[14px]"
            >
              <option value="pending">Pending</option>
              <option value="packing">Packing</option>
              <option value="dispatched">Dispatched</option>
              <option value="delivered">Delivered</option>
            </select>
          </label>
          <label className="space-y-1 text-[13px] font-medium text-[#242A30]">
            Courier
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. BlueDart, Delhivery"
              value={copyCourier}
              onChange={(e) => setCopyCourier(e.target.value)}
              className="mt-1 block min-h-[40px] w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-[14px]"
            />
          </label>
          <label className="space-y-1 text-[13px] font-medium text-[#242A30]">
            Tracking ID
            <input
              type="text"
              maxLength={120}
              placeholder="AWB / Tracking number"
              value={copyTrackingId}
              onChange={(e) => setCopyTrackingId(e.target.value)}
              className="mt-1 block min-h-[40px] w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-[14px]"
            />
          </label>
        </div>
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="primary"
            loading={busyKey === 'author_copies'}
            onClick={() => void handleSaveAuthorCopies()}
          >
            Save dispatch details
          </Button>
        </div>
      </section>

      <section className="book-stage-section">
        <div className="book-handoff-row">
          <div className="flex items-start gap-3 min-w-0">
            <BookOpen className="mt-0.5 size-5 shrink-0 text-[#0A2A66]" aria-hidden="true" />
            <div>
              <div className="text-[15px] font-semibold text-[#242A30]">
                Printing, stock &amp; author copies
              </div>
              <p className="text-[14px] text-[#606B75]">
                Physical print runs, inventory counts, author copy orders, and dispatch remain in
                the Books module.
              </p>
            </div>
          </div>
          <a
            href={`#/books/${encodeURIComponent(project.bookId)}`}
            className="quiet-project-primary-link shrink-0"
          >
            Open in Books
          </a>
        </div>
      </section>

      {!demo && publishingApi && (
        <section className="book-stage-section">
          <ConnectedProjectWorkflow
            project={project}
            scope="quality"
            api={publishingApi}
            onUpdate={(nextProject) => onPersistedProject?.(nextProject)}
          />
        </section>
      )}
    </div>
  );
}
