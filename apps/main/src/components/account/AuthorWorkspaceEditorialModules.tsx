import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Upload,
} from 'lucide-react';
import { AstralinkBusyIcon, AstralinkLoader } from '../common/AstralinkLoader';
import {
  COVER_REFERENCE_ALLOWED_EXTENSIONS,
  MANUSCRIPT_ALLOWED_EXTENSIONS,
  canSubmitNewManuscript,
  decideDraftPart,
  isSafeExternalHttpsUrl,
  loadProjectFilePreviewBlobUrl,
  reserveAndUploadProjectFile,
  respondToCoverConcepts,
  saveCoverPreferences,
  submitProjectSubmission,
  validateClientUploadFile,
  validateExternalManuscriptUrl,
  type ConnectedPrivateFile,
  type ConnectedSubmissionRecord,
  type ProjectProductionSnapshot,
  type WorkspaceDetailGroup,
  type WorkspaceProject,
} from '../../features/account/authorProjectWorkspaceClient';

/* -------------------------------------------------------------------------- */
/* Shared Formatting & Calm Input Tokens                                      */
/* -------------------------------------------------------------------------- */

const inputClass =
  'block w-full min-w-0 rounded-lg border border-astral-ice bg-white px-3 py-2 text-sm text-astral-navy placeholder:text-astral-slate/70 focus:border-astral-navy focus:outline-none';
const primaryBtnClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-astral-navy px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-astral-matte-navy disabled:cursor-not-allowed disabled:opacity-50';
const secondaryBtnClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-astral-ice bg-white px-3 py-2 text-xs font-semibold text-astral-navy transition hover:bg-astral-mist disabled:cursor-not-allowed disabled:opacity-50';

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
      return 'Approved';
    case 'corrections_requested':
    case 'changes_requested':
      return 'Changes requested';
    case 'under_review':
      return 'Under review';
    case 'pending_review':
      return 'Pending review';
    case 'resubmitted':
      return 'Resubmitted';
    case 'awaiting_approval':
      return 'Awaiting your approval';
    case 'awaiting_selection':
      return 'Concepts ready for review';
    case 'concept_selected':
      return 'Concept selected';
    case 'rejected':
      return 'Rejected';
    default:
      return status.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
}

function workflowToneClass(status: string): string {
  if (['approved', 'done', 'completed'].includes(status)) return 'text-[#166534]';
  if (['corrections_requested', 'changes_requested', 'awaiting_approval', 'awaiting_selection', 'concept_selected'].includes(status)) {
    return 'text-astral-copper-ink';
  }
  if (status === 'rejected') return 'text-[#B42318]';
  return 'text-astral-slate';
}

/* -------------------------------------------------------------------------- */
/* 1. MANUSCRIPT TAB — Inline Upload, External Link & Version History         */
/* -------------------------------------------------------------------------- */

export function ManuscriptPanel({
  user,
  apiOrigin,
  project,
  manuscripts,
  files,
  submissionsError,
  busyDownloadId,
  onDownloadFile,
  onRefreshGroups,
  onNotify,
}: {
  user: User;
  apiOrigin: string | null;
  project: WorkspaceProject | null;
  manuscripts: ConnectedSubmissionRecord[];
  files: ConnectedPrivateFile[];
  submissionsError: boolean;
  busyDownloadId: string | null;
  onDownloadFile: (fileId: string, name: string) => void;
  onRefreshGroups: (groups: readonly WorkspaceDetailGroup[]) => Promise<void>;
  onNotify: (tone: 'success' | 'error', message: string) => void;
}) {
  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [externalUrl, setExternalUrl] = useState('');
  const [externalFileName, setExternalFileName] = useState('');
  const [notes, setNotes] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const latest = manuscripts[0] ?? null;
  const gate = useMemo(() => canSubmitNewManuscript(latest), [latest]);
  const manuscriptFiles = useMemo(
    () => files.filter((f) => f.category === 'manuscript'),
    [files],
  );
  const canInteract = Boolean(apiOrigin && project && !submissionsError);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiOrigin || !project || submissionsError || !gate.allowed || submitting) return;
    setFormError(null);

    if (mode === 'file') {
      if (!selectedFile) {
        setFormError('Select a .docx, .pdf, or .txt manuscript file to upload.');
        return;
      }
      const err = validateClientUploadFile(selectedFile, 'manuscript');
      if (err) {
        setFormError(err);
        return;
      }
    } else {
      const urlErr = validateExternalManuscriptUrl(externalUrl);
      if (urlErr) {
        setFormError(urlErr);
        return;
      }
      const cleanName = externalFileName.trim();
      if (!cleanName || !/\.(docx|pdf|txt)$/i.test(cleanName)) {
        setFormError('Enter the manuscript filename ending in .docx, .pdf, or .txt.');
        return;
      }
    }

    setSubmitting(true);
    setUploadProgress(mode === 'file' ? 5 : null);
    try {
      const token = await user.getIdToken();
      let payload: Record<string, unknown>;
      if (mode === 'file' && selectedFile) {
        const uploaded = await reserveAndUploadProjectFile({
          apiOrigin,
          token,
          projectId: project.id,
          file: selectedFile,
          category: 'manuscript',
          previousFileId: latest?.fileId ?? undefined,
          onProgress: (pct) => setUploadProgress(pct),
        });
        payload = {
          fileId: uploaded.id,
          ...(notes.trim() ? { submissionNotes: notes.trim() } : {}),
        };
      } else {
        payload = {
          externalUrl: externalUrl.trim(),
          fileName: externalFileName.trim(),
          ...(notes.trim() ? { submissionNotes: notes.trim() } : {}),
        };
      }

      if (latest) {
        payload.previousVersionId = latest.id;
        payload.expectedRevision = latest.revision;
      }

      await submitProjectSubmission({
        apiOrigin,
        token,
        projectId: project.id,
        kind: 'manuscript',
        payload,
      });

      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setExternalUrl('');
      setExternalFileName('');
      setNotes('');
      onNotify(
        'success',
        latest
          ? 'Revised manuscript submitted for editorial review.'
          : 'Manuscript submitted for editorial review.',
      );
      await onRefreshGroups(['submissions', 'files', 'production']);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not submit manuscript.';
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-astral-navy">Manuscript &amp; Submissions</h4>
          <p className="text-xs text-astral-slate">
            Direct upload ({MANUSCRIPT_ALLOWED_EXTENSIONS.join(', ')}, up to 20 MB) or permitted HTTPS file link for larger manuscripts.
          </p>
        </div>
        {latest && (
          <span className={`text-xs font-semibold ${workflowToneClass(latest.workflowStatus)}`}>
            Latest v{latest.versionNumber} · {formatWorkflowLabel(latest.workflowStatus)}
          </span>
        )}
      </div>

      {submissionsError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#F5C2C7] bg-[#FDF2F2] p-3 text-xs text-[#B42318]">
          <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p>We couldn’t check your last submission. Refresh before uploading another version.</p>
            <button type="button" className="min-h-11 font-semibold underline"
              onClick={() => void onRefreshGroups(['submissions', 'files'])}>Refresh submissions</button>
          </div>
        </div>
      )}

      {/* Inline Upload / Resubmission Form */}
      {canInteract && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-astral-ice bg-astral-paper/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-astral-navy">
              {latest ? `Submit revised manuscript (next version v${latest.versionNumber + 1})` : 'Upload your manuscript'}
            </span>
            <div className="inline-flex rounded-lg border border-astral-ice bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('file');
                  setFormError(null);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'file' ? 'bg-astral-navy text-white' : 'text-astral-slate hover:text-astral-navy'
                }`}
              >
                <Upload size={12} aria-hidden="true" />
                Direct file
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('link');
                  setFormError(null);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  mode === 'link' ? 'bg-astral-navy text-white' : 'text-astral-slate hover:text-astral-navy'
                }`}
              >
                <Link2 size={12} aria-hidden="true" />
                HTTPS link
              </button>
            </div>
          </div>

          {!gate.allowed ? (
            <p className="text-xs text-astral-slate" role="status">
              {gate.reason}
            </p>
          ) : (
            <>
              {mode === 'file' ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-astral-navy">
                    Manuscript file (.docx, .pdf, .txt · max 20 MB)
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".docx,.pdf,.txt"
                      disabled={submitting}
                      onChange={(ev) => {
                        const picked = ev.target.files?.[0] ?? null;
                        setSelectedFile(picked);
                        setFormError(picked ? validateClientUploadFile(picked, 'manuscript') : null);
                      }}
                      className="mt-1 block w-full text-xs text-astral-slate file:mr-3 file:rounded-lg file:border file:border-astral-ice file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-astral-navy hover:file:bg-astral-mist"
                    />
                  </label>
                  {selectedFile && (
                    <p className="text-xs text-astral-slate">
                      Selected: <span className="font-medium text-astral-navy">{selectedFile.name}</span> ({formatFileSize(selectedFile.size)})
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-astral-navy">
                    External HTTPS manuscript link
                    <input
                      type="url"
                      required
                      maxLength={1000}
                      disabled={submitting}
                      value={externalUrl}
                      onChange={(ev) => setExternalUrl(ev.target.value)}
                      placeholder="https://example.com/my-book-manuscript.docx"
                      className={`mt-1 ${inputClass}`}
                    />
                  </label>
                  <label className="block text-xs font-medium text-astral-navy">
                    Document filename (must end in .docx, .pdf, or .txt)
                    <input
                      type="text"
                      required
                      maxLength={180}
                      disabled={submitting}
                      value={externalFileName}
                      onChange={(ev) => setExternalFileName(ev.target.value)}
                      placeholder="Final-Manuscript-v1.docx"
                      className={`mt-1 ${inputClass}`}
                    />
                  </label>
                </div>
              )}

              <label className="block text-xs font-medium text-astral-navy">
                Notes for the editorial team (optional)
                <textarea
                  rows={2}
                  maxLength={1500}
                  disabled={submitting}
                  value={notes}
                  onChange={(ev) => setNotes(ev.target.value)}
                  placeholder="Share chapter counts, special formatting notes, or what changed in this revision."
                  className={`mt-1 ${inputClass}`}
                />
              </label>

              {uploadProgress !== null && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-astral-slate tabular-nums">
                    <span>Uploading manuscript</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-astral-ice">
                    <div
                      className="h-full rounded-full bg-astral-navy transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {formError && (
                <p role="alert" className="text-xs font-medium text-[#B42318]">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="submit" disabled={submitting} className={primaryBtnClass}>
                  {submitting ? <AstralinkBusyIcon /> : <Upload size={13} aria-hidden="true" />}
                  {submitting ? 'Submitting' : latest ? 'Submit revised manuscript' : 'Submit manuscript'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* Submission History & Editorial Feedback */}
      {manuscripts.length > 0 ? (
        <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
          {manuscripts.map((item) => {
            const matchedFile = item.fileId ? manuscriptFiles.find((f) => f.id === item.fileId) : undefined;
            const safeLink = isSafeExternalHttpsUrl(item.externalUrl) ? item.externalUrl : null;
            return (
              <div key={item.id} className="space-y-2 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-astral-navy">
                      v{item.versionNumber} · {item.fileName || matchedFile?.name || 'Manuscript submission'}
                    </span>
                    <span className="ml-2 text-xs text-astral-slate">
                      Submitted {formatShortDate(item.submittedAt)}
                    </span>
                  </div>
                  <span className={`text-xs font-semibold ${workflowToneClass(item.workflowStatus)}`}>
                    {formatWorkflowLabel(item.workflowStatus)}
                  </span>
                </div>

                {item.submissionNotes && (
                  <p className="text-xs text-astral-slate">Your note: {item.submissionNotes}</p>
                )}

                {item.authorFeedback && (
                  <div className="rounded-lg border border-[#F5D6B8] bg-[#FFF8F2] p-2.5 text-xs text-astral-navy">
                    <span className="font-semibold text-astral-copper-ink">Editorial feedback: </span>
                    {item.authorFeedback}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {matchedFile && matchedFile.status === 'approved' && (
                    <button
                      type="button"
                      disabled={busyDownloadId === matchedFile.id}
                      onClick={() => onDownloadFile(matchedFile.id, matchedFile.name)}
                      className="inline-flex items-center gap-1 font-semibold text-astral-navy underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      {busyDownloadId === matchedFile.id ? <AstralinkBusyIcon /> : <Download size={13} aria-hidden="true" />}
                      Download file ({formatFileSize(matchedFile.size)})
                    </button>
                  )}
                  {matchedFile && matchedFile.status === 'quarantined' && (
                    <span className="text-astral-slate">File uploaded — awaiting editorial clearance</span>
                  )}
                  {safeLink && (
                    <a
                      href={safeLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-astral-navy underline-offset-2 hover:underline"
                    >
                      Open linked manuscript <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : project && project.versions.length > 0 ? (
        <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
          {project.versions.map((ver) => (
            <div key={ver.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="font-medium text-astral-navy">
                v{ver.number} · {ver.name}
              </span>
              <span className="text-xs text-astral-slate">{formatShortDate(ver.at)}</span>
            </div>
          ))}
        </div>
      ) : !submissionsError ? (
        <p className="rounded-lg border border-dashed border-astral-ice p-4 text-xs text-astral-slate">
          No manuscript versions have been uploaded yet. Use the form above to submit your first manuscript.
        </p>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. COVER DESIGN TAB — Requirements, Reference Upload, Previews & Approval  */
/* -------------------------------------------------------------------------- */

function CoverSamplePreview({
  user,
  apiOrigin,
  projectId,
  fileId,
  title,
}: {
  user: User;
  apiOrigin: string;
  projectId: string;
  fileId: string;
  title: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let createdUrl: string | null = null;
    setFailed(false);
    setBlobUrl(null);
    void user
      .getIdToken()
      .then((token) =>
        loadProjectFilePreviewBlobUrl({
          apiOrigin,
          token,
          projectId,
          fileId,
          signal: controller.signal,
        }),
      )
      .then((url) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });

    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [user, apiOrigin, projectId, fileId]);

  if (failed) {
    return (
      <div className="flex aspect-[3/4] w-full flex-col items-center justify-center rounded-md border border-astral-ice bg-astral-mist/60 p-3 text-center text-[11px] text-astral-slate">
        <ImageIcon size={20} className="mb-1 opacity-60" aria-hidden="true" />
        <span>Preview unavailable — use download below</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="flex aspect-[3/4] w-full items-center justify-center rounded-md border border-astral-ice bg-astral-paper">
        <AstralinkLoader label={`Loading ${title} preview`} variant="compact" />
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-md border border-astral-ice bg-astral-paper">
      <img
        src={blobUrl}
        alt={title}
        className="aspect-[3/4] w-full object-cover"
      />
    </div>
  );
}

export function CoverDesignPanel({
  user,
  apiOrigin,
  project,
  production,
  coverBriefs,
  files,
  productionError,
  busyDownloadId,
  onDownloadFile,
  onRefreshGroups,
  onNotify,
}: {
  user: User;
  apiOrigin: string | null;
  project: WorkspaceProject | null;
  production: ProjectProductionSnapshot | null;
  coverBriefs: ConnectedSubmissionRecord[];
  files: ConnectedPrivateFile[];
  productionError: boolean;
  busyDownloadId: string | null;
  onDownloadFile: (fileId: string, name: string) => void;
  onRefreshGroups: (groups: readonly WorkspaceDetailGroup[]) => Promise<void>;
  onNotify: (tone: 'success' | 'error', message: string) => void;
}) {
  const cover = production?.cover;
  const prefs = cover?.preferences;
  const samples = useMemo(() => {
    const entries: Array<{ slot: 'option_1' | 'option_2' | 'option_3'; title: string; version: number; fileId: string; fileName: string }> = [];
    for (const slot of ['option_1', 'option_2', 'option_3'] as const) {
      const sample = cover?.samples?.[slot];
      if (sample?.fileId && typeof sample.version === 'number' && sample.version > 0) {
        entries.push({
          slot,
          version: sample.version,
          title: sample.title || sample.label || `Concept ${slot.slice(-1)}`,
          fileId: sample.fileId,
          fileName: sample.fileName || `${slot}.png`,
        });
      }
    }
    return entries;
  }, [cover]);

  const [concept, setConcept] = useState(prefs?.concept ?? '');
  const [style, setStyle] = useState(prefs?.style ?? '');
  const [colors, setColors] = useState(prefs?.colors ?? '');
  const [suggestions, setSuggestions] = useState(prefs?.suggestions ?? '');
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const refInput = useRef<HTMLInputElement | null>(null);

  const [revisionSlot, setRevisionSlot] = useState<'option_1' | 'option_2' | 'option_3'>('option_1');
  const [revisionFeedback, setRevisionFeedback] = useState('');
  const [respondingAction, setRespondingAction] = useState<string | null>(null);
  const [responseError, setResponseError] = useState<string | null>(null);

  useEffect(() => {
    if (prefs) {
      setConcept((prev) => prev || prefs.concept || '');
      setStyle((prev) => prev || prefs.style || '');
      setColors((prev) => prev || prefs.colors || '');
      setSuggestions((prev) => prev || prefs.suggestions || '');
    }
  }, [prefs]);

  useEffect(() => {
    if (cover?.selectedSlot && ['option_1', 'option_2', 'option_3'].includes(cover.selectedSlot)) {
      setRevisionSlot(cover.selectedSlot as 'option_1' | 'option_2' | 'option_3');
    } else if (samples[0]) {
      setRevisionSlot(samples[0].slot);
    }
  }, [cover?.selectedSlot, samples]);

  const referenceFiles = useMemo(
    () => files.filter((f) => f.category === 'cover_reference_image'),
    [files],
  );
  const canRespondToConcepts =
    !productionError &&
    Boolean(apiOrigin && project) &&
    samples.length > 0 &&
    (cover?.approvalStatus === 'awaiting_selection' || cover?.approvalStatus === 'concept_selected');

  const handleSavePreferences = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiOrigin || !project || savingPrefs) return;
    setPrefsError(null);
    if (concept.trim().length < 5) {
      setPrefsError('Describe your cover concept or visual direction (at least 5 characters).');
      return;
    }
    if (referenceFile) {
      const err = validateClientUploadFile(referenceFile, 'cover_reference_image');
      if (err) {
        setPrefsError(err);
        return;
      }
    }

    setSavingPrefs(true);
    try {
      const token = await user.getIdToken();
      const nextRefIds = [...(prefs?.referenceFileIds ?? [])];
      if (referenceFile) {
        const uploaded = await reserveAndUploadProjectFile({
          apiOrigin,
          token,
          projectId: project.id,
          file: referenceFile,
          category: 'cover_reference_image',
        });
        nextRefIds.push(uploaded.id);
      }

      await saveCoverPreferences({
        apiOrigin,
        token,
        projectId: project.id,
        concept,
        style,
        colors,
        suggestions,
        referenceFileIds: nextRefIds,
      });

      setReferenceFile(null);
      if (refInput.current) refInput.current.value = '';
      onNotify('success', 'Cover requirements saved and synced with the design team.');
      await onRefreshGroups(['production', 'files', 'submissions']);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save cover requirements.';
      setPrefsError(msg);
      onNotify('error', msg);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleCoverResponse = async (
    responseAction: 'select_concept' | 'approve' | 'request_changes',
    slot: 'option_1' | 'option_2' | 'option_3',
  ) => {
    if (!apiOrigin || !project || respondingAction) return;
    setResponseError(null);
    const chosenSample = samples.find((s) => s.slot === slot);
    if (!chosenSample) {
      setResponseError('Select a cover concept option first.');
      return;
    }
    if (responseAction === 'request_changes' && revisionFeedback.trim().length < 5) {
      setResponseError('Please enter revision notes (at least 5 characters) before requesting changes.');
      return;
    }

    setRespondingAction(`${responseAction}:${slot}`);
    try {
      const token = await user.getIdToken();
      await respondToCoverConcepts({
        apiOrigin,
        token,
        projectId: project.id,
        responseAction,
        selectedSlot: slot,
        version: chosenSample.version,
        fileId: chosenSample.fileId,
        feedback: revisionFeedback.trim() || undefined,
      });
      if (responseAction === 'request_changes') setRevisionFeedback('');
      onNotify(
        'success',
        responseAction === 'approve'
          ? `Approved ${chosenSample.title} as your book cover.`
          : responseAction === 'select_concept'
            ? `Selected ${chosenSample.title}. You can approve it or request refinements.`
            : 'Cover revision request sent to the design team.',
      );
      await onRefreshGroups(['production']);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update cover decision.';
      setResponseError(msg);
      onNotify('error', msg);
    } finally {
      setRespondingAction(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-astral-navy">Cover Design</h4>
          <p className="text-xs text-astral-slate">
            Share visual direction, upload reference artwork (max 200 KB), and review cover concepts directly here.
          </p>
        </div>
        {cover?.approvalStatus && (
          <span className={`text-xs font-semibold ${workflowToneClass(cover.approvalStatus)}`}>
            {formatWorkflowLabel(cover.approvalStatus)}
          </span>
        )}
      </div>

      {productionError && (
        <p role="alert" className="rounded-lg border border-[#F5C2C7] bg-[#FDF2F2] p-3 text-xs text-[#B42318]">
          Cover production details could not be loaded right now.
        </p>
      )}

      {/* Cover Concepts Preview & Inline Selection / Approval / Revision */}
      {samples.length > 0 && apiOrigin && project && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            {samples.map((sample) => {
              const isSelected = cover?.selectedSlot === sample.slot;
              const isApproved =
                cover?.approvalStatus === 'approved' && cover?.approvedFileId === sample.fileId;
              return (
                <div
                  key={sample.slot}
                  className={`flex min-w-0 flex-col justify-between space-y-2.5 rounded-lg border p-3 ${
                    isApproved
                      ? 'border-[#166534]/40 bg-[#F2FBF5]'
                      : isSelected
                        ? 'border-astral-navy bg-astral-paper/70'
                        : 'border-astral-ice bg-white'
                  }`}
                >
                  <div className="space-y-2">
                    <CoverSamplePreview
                      user={user}
                      apiOrigin={apiOrigin}
                      projectId={project.id}
                      fileId={sample.fileId}
                      title={sample.title}
                    />
                    <div>
                      <p className="text-sm font-semibold text-astral-navy">{sample.title} · v{sample.version}</p>
                      <p className="truncate text-[11px] text-astral-slate">{sample.fileName}</p>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-astral-ice/80 pt-2.5">
                    {isApproved ? (
                      <p className="inline-flex items-center gap-1 text-xs font-semibold text-[#166534]">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        Approved cover
                      </p>
                    ) : canRespondToConcepts ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(respondingAction)}
                          onClick={() => void handleCoverResponse('select_concept', sample.slot)}
                          className={secondaryBtnClass + ' flex-1'}
                        >
                          {respondingAction === `select_concept:${sample.slot}` ? <AstralinkBusyIcon /> : null}
                          {isSelected ? 'Selected' : 'Select'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(respondingAction)}
                          onClick={() => void handleCoverResponse('approve', sample.slot)}
                          className={primaryBtnClass + ' flex-1'}
                        >
                          {respondingAction === `approve:${sample.slot}` ? <AstralinkBusyIcon /> : <Check size={12} aria-hidden="true" />}
                          Approve
                        </button>
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={busyDownloadId === sample.fileId}
                      onClick={() => onDownloadFile(sample.fileId, sample.fileName)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-astral-navy underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      {busyDownloadId === sample.fileId ? <AstralinkBusyIcon /> : <Download size={12} aria-hidden="true" />}
                      Download high-res
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {canRespondToConcepts && (
            <div className="space-y-2.5 rounded-lg border border-astral-ice bg-astral-paper/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-astral-navy" htmlFor={`cover-rev-${project.id}`}>
                  Need refinements? Request cover revisions
                </label>
                <select
                  aria-label="Concept option for revision"
                  value={revisionSlot}
                  onChange={(ev) => setRevisionSlot(ev.target.value as 'option_1' | 'option_2' | 'option_3')}
                  className="rounded-md border border-astral-ice bg-white px-2.5 py-1 text-xs text-astral-navy"
                >
                  {samples.map((s) => (
                    <option key={s.slot} value={s.slot}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                id={`cover-rev-${project.id}`}
                rows={2}
                maxLength={1500}
                value={revisionFeedback}
                onChange={(ev) => setRevisionFeedback(ev.target.value)}
                placeholder="Describe typography, color, imagery, or back-cover changes you would like."
                className={inputClass}
              />
              {responseError && (
                <p role="alert" className="text-xs font-medium text-[#B42318]">
                  {responseError}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={Boolean(respondingAction)}
                  onClick={() => void handleCoverResponse('request_changes', revisionSlot)}
                  className={secondaryBtnClass}
                >
                  {respondingAction?.startsWith('request_changes') ? <AstralinkBusyIcon /> : <MessageSquare size={12} aria-hidden="true" />}
                  Request revision
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cover Requirements & Reference Image Submission */}
      {apiOrigin && project && cover?.approvalStatus !== 'approved' && (
        <form onSubmit={handleSavePreferences} className="space-y-3 rounded-lg border border-astral-ice bg-white p-3.5">
          <p className="text-xs font-semibold text-astral-navy">
            Cover brief &amp; visual requirements
          </p>
          <label className="block text-xs font-medium text-astral-navy">
            Concept &amp; visual idea
            <textarea
              rows={2}
              required
              maxLength={1500}
              disabled={savingPrefs}
              value={concept}
              onChange={(ev) => setConcept(ev.target.value)}
              placeholder="Describe the mood, central imagery, or theme for your cover."
              className={`mt-1 ${inputClass}`}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-astral-navy">
              Preferred style (optional)
              <input
                type="text"
                maxLength={200}
                disabled={savingPrefs}
                value={style}
                onChange={(ev) => setStyle(ev.target.value)}
                placeholder="Minimalist, editorial typography, illustrated…"
                className={`mt-1 ${inputClass}`}
              />
            </label>
            <label className="block text-xs font-medium text-astral-navy">
              Color palette (optional)
              <input
                type="text"
                maxLength={200}
                disabled={savingPrefs}
                value={colors}
                onChange={(ev) => setColors(ev.target.value)}
                placeholder="Deep navy, warm cream, copper accent"
                className={`mt-1 ${inputClass}`}
              />
            </label>
          </div>
          <label className="block text-xs font-medium text-astral-navy">
            Additional notes or back-cover instructions (optional)
            <textarea
              rows={2}
              maxLength={1500}
              disabled={savingPrefs}
              value={suggestions}
              onChange={(ev) => setSuggestions(ev.target.value)}
              placeholder="Author bio placement, endorsement quotes, or spine preferences."
              className={`mt-1 ${inputClass}`}
            />
          </label>
          <label className="block text-xs font-medium text-astral-navy">
            Reference image (optional · {COVER_REFERENCE_ALLOWED_EXTENSIONS.join(', ')} · max 200 KB)
            <input
              ref={refInput}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.avif"
              disabled={savingPrefs}
              onChange={(ev) => {
                const picked = ev.target.files?.[0] ?? null;
                setReferenceFile(picked);
                setPrefsError(picked ? validateClientUploadFile(picked, 'cover_reference_image') : null);
              }}
              className="mt-1 block w-full text-xs text-astral-slate file:mr-3 file:rounded-lg file:border file:border-astral-ice file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-astral-navy hover:file:bg-astral-mist"
            />
          </label>

          {referenceFiles.length > 0 && (
            <p className="text-[11px] text-astral-slate">
              Uploaded references: {referenceFiles.map((f) => f.name).join(', ')}
            </p>
          )}

          {prefsError && (
            <p role="alert" className="text-xs font-medium text-[#B42318]">
              {prefsError}
            </p>
          )}

          <div className="flex justify-end">
            <button type="submit" disabled={savingPrefs} className={primaryBtnClass}>
              {savingPrefs ? <AstralinkBusyIcon /> : null}
              {savingPrefs ? 'Saving' : 'Save cover requirements'}
            </button>
          </div>
        </form>
      )}

      {coverBriefs.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
            Recorded cover briefs
          </p>
          <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
            {coverBriefs.map((brief) => (
              <div key={brief.id} className="space-y-1 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-astral-navy">
                    Brief v{brief.versionNumber} · {formatShortDate(brief.submittedAt)}
                  </span>
                  <span className={`font-semibold ${workflowToneClass(brief.workflowStatus)}`}>
                    {formatWorkflowLabel(brief.workflowStatus)}
                  </span>
                </div>
                {brief.conceptDescription && <p className="text-astral-slate">{brief.conceptDescription}</p>}
                {brief.authorFeedback && (
                  <p className="text-astral-copper-ink">Designer note: {brief.authorFeedback}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. EDITING & FORMATTING TAB — Draft Parts Review, Approval & Corrections   */
/* -------------------------------------------------------------------------- */

export function EditingFormattingPanel({
  user,
  apiOrigin,
  project,
  production,
  corrections,
  submissionsError,
  productionError,
  busyDownloadId,
  onDownloadFile,
  onRefreshGroups,
  onNotify,
}: {
  user: User;
  apiOrigin: string | null;
  project: WorkspaceProject | null;
  production: ProjectProductionSnapshot | null;
  corrections: ConnectedSubmissionRecord[];
  submissionsError: boolean;
  productionError: boolean;
  busyDownloadId: string | null;
  onDownloadFile: (fileId: string, name: string) => void;
  onRefreshGroups: (groups: readonly WorkspaceDetailGroup[]) => Promise<void>;
  onNotify: (tone: 'success' | 'error', message: string) => void;
}) {
  const parts = production?.draftParts ?? [];
  const [feedbackByPart, setFeedbackByPart] = useState<Record<string, string>>({});
  const [decidingPartKey, setDecidingPartKey] = useState<string | null>(null);
  const [partError, setPartError] = useState<Record<string, string>>({});

  const latestCorrection = corrections[0];
  const correctionPending = !canSubmitNewManuscript(latestCorrection).allowed;
  const [correctionText, setCorrectionText] = useState('');
  const [correctionNotes, setCorrectionNotes] = useState('');
  const [submittingCorrection, setSubmittingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const handlePartDecision = async (
    partId: string,
    decision: 'approved' | 'changes_requested',
    version?: number,
    fileId?: string | null,
  ) => {
    if (!apiOrigin || !project || decidingPartKey) return;
    const feedback = (feedbackByPart[partId] ?? '').trim();
    if (decision === 'changes_requested' && feedback.length < 5) {
      setPartError((prev) => ({
        ...prev,
        [partId]: 'Enter specific change notes (at least 5 characters) before requesting edits.',
      }));
      return;
    }
    setPartError((prev) => ({ ...prev, [partId]: '' }));
    setDecidingPartKey(`${partId}:${decision}`);
    try {
      const token = await user.getIdToken();
      await decideDraftPart({
        apiOrigin,
        token,
        projectId: project.id,
        partId,
        decision,
        version,
        fileId: fileId ?? undefined,
        feedback: feedback || undefined,
      });
      setFeedbackByPart((prev) => ({ ...prev, [partId]: '' }));
      onNotify(
        'success',
        decision === 'approved'
          ? 'Draft part approved and synced with the editorial team.'
          : 'Revision feedback submitted for this draft part.',
      );
      await onRefreshGroups(['production']);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not record draft decision.';
      setPartError((prev) => ({ ...prev, [partId]: msg }));
      onNotify('error', msg);
    } finally {
      setDecidingPartKey(null);
    }
  };

  const handleSubmitCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiOrigin || !project || submissionsError || submittingCorrection) return;
    setCorrectionError(null);
    if (correctionText.trim().length < 5) {
      setCorrectionError('Describe the corrections or page references (at least 5 characters).');
      return;
    }

    const latest = latestCorrection;
    if (latest && correctionPending) {
      setCorrectionError(
        `Correction v${latest.versionNumber} is still ${latest.workflowStatus.replace(/_/g, ' ')}. Wait for editorial review before submitting another batch.`,
      );
      return;
    }

    setSubmittingCorrection(true);
    try {
      const token = await user.getIdToken();
      await submitProjectSubmission({
        apiOrigin,
        token,
        projectId: project.id,
        kind: 'author_correction',
        payload: {
          correctionText: correctionText.trim(),
          ...(correctionNotes.trim() ? { submissionNotes: correctionNotes.trim() } : {}),
          ...(latest ? { previousVersionId: latest.id, expectedRevision: latest.revision } : {}),
        },
      });
      setCorrectionText('');
      setCorrectionNotes('');
      onNotify('success', 'Corrections submitted to the editorial & formatting team.');
      await onRefreshGroups(['submissions']);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not submit corrections.';
      setCorrectionError(msg);
      onNotify('error', msg);
    } finally {
      setSubmittingCorrection(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h4 className="text-sm font-semibold text-astral-navy">Editing &amp; Interior Formatting</h4>
        <p className="text-xs text-astral-slate">
          Review formatted proofs part-by-part, approve ready sections, or send page-level corrections.
        </p>
      </div>

      {productionError && (
        <p role="alert" className="rounded-lg border border-[#F5C2C7] bg-[#FDF2F2] p-3 text-xs text-[#B42318]">
          Formatted draft parts could not be loaded right now.
        </p>
      )}

      {/* Formatted Draft Parts */}
      {parts.length > 0 ? (
        <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
          {parts.map((part) => {
            const awaiting = part.status === 'awaiting_approval';
            return (
              <div key={part.id} className="space-y-2.5 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-astral-navy">{part.title}</span>
                    {typeof part.version === 'number' && (
                      <span className="ml-2 text-xs text-astral-slate">v{part.version}</span>
                    )}
                    {part.updatedAt && (
                      <span className="ml-2 text-xs text-astral-slate">
                        Updated {formatShortDate(part.updatedAt)}
                      </span>
                    )}
                  </div>
                  <span className={`text-xs font-semibold ${workflowToneClass(part.status)}`}>
                    {formatWorkflowLabel(part.status)}
                  </span>
                </div>

                {part.fileId && (
                  <button
                    type="button"
                    disabled={busyDownloadId === part.fileId}
                    onClick={() => onDownloadFile(part.fileId!, part.fileName || `${part.title}.pdf`)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-astral-navy underline-offset-2 hover:underline disabled:opacity-50"
                  >
                    {busyDownloadId === part.fileId ? <AstralinkBusyIcon /> : <Download size={13} aria-hidden="true" />}
                    Download proof ({part.fileName || 'Formatted draft'})
                  </button>
                )}

                {part.authorFeedback && (
                  <p className="text-xs text-astral-slate">Previous note: {part.authorFeedback}</p>
                )}

                {awaiting && part.fileId && Boolean(part.version) && !productionError && apiOrigin && project && (
                  <div className="space-y-2 rounded-lg border border-astral-ice bg-astral-paper/60 p-3">
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={feedbackByPart[part.id] ?? ''}
                      onChange={(ev) =>
                        setFeedbackByPart((prev) => ({ ...prev, [part.id]: ev.target.value }))
                      }
                      placeholder="Optional approval note, or list page-wise changes required."
                      className={inputClass}
                    />
                    {partError[part.id] && (
                      <p role="alert" className="text-xs font-medium text-[#B42318]">
                        {partError[part.id]}
                      </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={Boolean(decidingPartKey)}
                        onClick={() =>
                          void handlePartDecision(part.id, 'changes_requested', part.version, part.fileId)
                        }
                        className={secondaryBtnClass}
                      >
                        {decidingPartKey === `${part.id}:changes_requested` ? <AstralinkBusyIcon /> : null}
                        Request changes
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(decidingPartKey)}
                        onClick={() =>
                          void handlePartDecision(part.id, 'approved', part.version, part.fileId)
                        }
                        className={primaryBtnClass}
                      >
                        {decidingPartKey === `${part.id}:approved` ? <AstralinkBusyIcon /> : <Check size={12} aria-hidden="true" />}
                        Approve draft
                      </button>
                    </div>
                  </div>
                )}

                {Array.isArray(part.history) && part.history.length > 0 && (
                  <details className="text-xs text-astral-slate">
                    <summary className="cursor-pointer font-medium text-astral-navy">
                      Revision history ({part.history.length})
                    </summary>
                    <ul className="mt-1.5 space-y-1 border-l border-astral-ice pl-3">
                      {part.history.map((entry, idx) => (
                        <li key={idx}>
                          v{entry.version ?? idx + 1} · {formatWorkflowLabel(entry.status || 'updated')} ·{' '}
                          {formatShortDate(entry.at)}
                          {entry.note ? ` — ${entry.note}` : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      ) : !productionError ? (
        <p className="rounded-lg border border-dashed border-astral-ice p-4 text-xs text-astral-slate">
          No formatted draft parts have been shared yet. Draft chapters and interior proofs will appear here once editing begins.
        </p>
      ) : null}

      {submissionsError ? (
        <div role="alert" className="p-3 text-sm text-[#B42318]">
          Correction history is unavailable.
          <button type="button" className="ml-2 min-h-11 underline"
            onClick={() => void onRefreshGroups(['submissions'])}>Refresh corrections</button>
        </div>
      ) : correctionPending ? (
        <p role="status" className="text-sm text-astral-slate">
          Correction v{latestCorrection.versionNumber} is awaiting editorial review.
        </p>
      ) : apiOrigin && project && (
        <form onSubmit={handleSubmitCorrection} className="space-y-2.5 rounded-lg border border-astral-ice bg-astral-paper/60 p-3.5">
          <p className="text-xs font-semibold text-astral-navy">Send general editing or formatting corrections</p>
          <textarea
            rows={3}
            aria-label="Editing and formatting corrections"
            maxLength={3000}
            disabled={submittingCorrection}
            value={correctionText}
            onChange={(ev) => setCorrectionText(ev.target.value)}
            placeholder="List page numbers, spelling fixes, chapter heading tweaks, or layout adjustments."
            className={inputClass}
          />
          <input
            type="text"
            aria-label="Correction summary"
            maxLength={400}
            disabled={submittingCorrection}
            value={correctionNotes}
            onChange={(ev) => setCorrectionNotes(ev.target.value)}
            placeholder="Short summary note (optional)"
            className={inputClass}
          />
          {correctionError && (
            <p role="alert" className="text-xs font-medium text-[#B42318]">
              {correctionError}
            </p>
          )}
          <div className="flex justify-end">
            <button type="submit" disabled={submittingCorrection} className={primaryBtnClass}>
              {submittingCorrection ? <AstralinkBusyIcon /> : null}
              Submit corrections
            </button>
          </div>
        </form>
      )}

      {/* Corrections History */}
      {corrections.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
            Correction history
          </p>
          <div className="divide-y divide-astral-ice rounded-lg border border-astral-ice bg-white">
            {corrections.map((item) => (
              <div key={item.id} className="space-y-1 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-astral-navy">
                    Correction v{item.versionNumber} · {formatShortDate(item.submittedAt)}
                  </span>
                  <span className={`font-semibold ${workflowToneClass(item.workflowStatus)}`}>
                    {formatWorkflowLabel(item.workflowStatus)}
                  </span>
                </div>
                {item.correctionText && <p className="whitespace-pre-wrap text-astral-slate">{item.correctionText}</p>}
                {item.authorFeedback && (
                  <p className="text-astral-copper-ink">Editorial response: {item.authorFeedback}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
