import { useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { Button, Dialog, EmptyState, Input, Section, Select, Status } from '../../../design-system';
import type { Project, ProjectState } from '../../projects/projectModel';
import type { Author } from '../../authors/crmModel';
import { TEAM_MEMBERS } from '../syntheticData';
import {
  assignManuscriptEditor,
  reviewManuscript,
  submitManuscript,
  updateManuscriptExternalLinkStatus,
} from '../submissionsStore';
import { AUTHOR_MAX_UPLOAD_BYTES } from '../types';
import type {
  AuthorSubmissionsState,
  ExternalLinkStatus,
  ManuscriptFormat,
  ManuscriptSubmission,
  SubmissionMethod,
} from '../types';
import { formatFileSize, validateAuthorUploadFile, validateExternalHttpsLink } from '../validation';

interface Props {
  project: Project;
  author: Author | undefined;
  projects: ProjectState;
  submissions: AuthorSubmissionsState;
  active: boolean;
  previewMode?: boolean;
  onUpdate: (nextSubmissions: AuthorSubmissionsState, nextProjects?: ProjectState) => void;
  onOpenDiscussions: () => void;
}

const linkStatusLabels: Record<ExternalLinkStatus, string> = {
  accessible: 'Accessible',
  requires_access: 'Requires access',
  unchecked: 'Unchecked',
  broken: 'Broken',
};

const linkStatusTone = (status: ExternalLinkStatus) =>
  status === 'accessible'
    ? 'success'
    : status === 'requires_access' || status === 'broken'
      ? 'danger'
      : 'warning';

const reviewTone = (status: ManuscriptSubmission['reviewStatus']) =>
  status === 'approved'
    ? 'success'
    : status === 'revision_requested'
      ? 'danger'
      : status === 'in_review'
        ? 'info'
        : 'warning';

const reviewLabels: Record<ManuscriptSubmission['reviewStatus'], string> = {
  submitted: 'Pending review',
  in_review: 'In review',
  revision_requested: 'Revision requested',
  approved: 'Approved',
};

export default function ManuscriptSubmissionsPanel({
  project,
  author,
  projects,
  submissions,
  active,
  previewMode = true,
  onUpdate,
  onOpenDiscussions,
}: Props) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const canMutate = active && previewMode;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [method, setMethod] = useState<SubmissionMethod>('direct_upload');
  const [dragging, setDragging] = useState(false);

  const [selectedFileName, setSelectedFileName] = useState('');
  const [selectedFileSize, setSelectedFileSize] = useState<number>(0);
  const [selectedExcerpt, setSelectedExcerpt] = useState('');

  const [externalUrl, setExternalUrl] = useState('');
  const [externalFileName, setExternalFileName] = useState('');
  const [externalFormat, setExternalFormat] = useState<ManuscriptFormat>('pdf');

  const [submissionNotes, setSubmissionNotes] = useState('');
  const [assignedEditor, setAssignedEditor] = useState<string>(TEAM_MEMBERS.editors[0]);
  const [formError, setFormError] = useState('');
  const [suggestExternalSwitch, setSuggestExternalSwitch] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  const [previewItem, setPreviewItem] = useState<ManuscriptSubmission | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [actionError, setActionError] = useState('');

  const projectManuscripts = submissions.manuscripts
    .filter((m) => m.projectId === project.id)
    .sort((a, b) => b.versionNumber - a.versionNumber);

  const projectUnreadDiscussions = submissions.discussions.filter(
    (d) => d.projectId === project.id && d.unreadByAdmin,
  ).length;

  function inspectLocalFile(file: File) {
    if (!canMutate) return;
    setFormError('');
    setSuggestExternalSwitch(false);
    setSuccessMsg('');

    const check = validateAuthorUploadFile(file.name, file.size, 'manuscript');
    if (!check.valid) {
      setFormError(check.error ?? 'File rejected.');
      setSuggestExternalSwitch(check.requiresExternalLink);
      setSelectedFileName('');
      setSelectedFileSize(0);
      return;
    }

    setSelectedFileName(file.name);
    setSelectedFileSize(file.size);
    if (check.normalizedExtension === 'txt') {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        setSelectedExcerpt(text.slice(0, 600));
      };
      reader.readAsText(file);
    } else {
      setSelectedExcerpt(
        `Local preview metadata for "${file.name}" (${formatFileSize(file.size)}). File bytes are not uploaded to cloud storage in preview mode.`,
      );
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (!canMutate) return;
    const file = e.dataTransfer.files?.[0];
    if (file) inspectLocalFile(file);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setActionError('');
    setSuccessMsg('');
    setSuggestExternalSwitch(false);

    if (!previewMode) {
      setFormError('Preview only — backend submission storage is not connected yet.');
      return;
    }

    try {
      if (method === 'direct_upload') {
        if (!selectedFileName) {
          setFormError('Select a DOCX, PDF, or TXT file (max 20 MB / 20,000,000 bytes).');
          return;
        }
        const check = validateAuthorUploadFile(selectedFileName, selectedFileSize, 'manuscript');
        if (!check.valid) {
          setFormError(check.error ?? 'Invalid file.');
          setSuggestExternalSwitch(check.requiresExternalLink);
          return;
        }
      } else {
        const linkCheck = validateExternalHttpsLink(externalUrl);
        if (!linkCheck.valid) {
          setFormError(linkCheck.error ?? 'Invalid external HTTPS link.');
          return;
        }
        if (!externalFileName.trim()) {
          setFormError('Enter a manuscript name (e.g. manuscript-v2.pdf).');
          return;
        }
      }

      const result = submitManuscript(
        submissions,
        projects,
        {
          projectId: project.id,
          authorId: project.authorId,
          method,
          fileName: method === 'direct_upload' ? selectedFileName : externalFileName.trim(),
          sizeBytes: method === 'direct_upload' ? selectedFileSize : null,
          format: method === 'external_link' ? externalFormat : undefined,
          externalUrl: method === 'external_link' ? externalUrl.trim() : undefined,
          submissionNotes,
          assignedEditor,
          previewExcerpt: selectedExcerpt,
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );

      onUpdate(result.submissions, result.projects);
      setSelectedFileName('');
      setSelectedFileSize(0);
      setSelectedExcerpt('');
      setExternalUrl('');
      setExternalFileName('');
      setSubmissionNotes('');
      setSuccessMsg(`Saved manuscript v${result.created.versionNumber}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit manuscript.');
    }
  }

  function handleDownloadReceipt(item: ManuscriptSubmission) {
    const content = [
      `Astralink Publishing — Manuscript Submission Record (Preview)`,
      `Submission ID: ${item.id}`,
      `Project: ${project.title} (${project.id})`,
      `Author: ${author?.name ?? item.authorId}`,
      `File: ${item.fileName} (v${item.versionNumber}, ${item.format.toUpperCase()})`,
      `Method: ${item.method === 'direct_upload' ? `Local metadata (${formatFileSize(item.sizeBytes)})` : `External HTTPS link (${item.externalUrl})`}`,
      `Review Status: ${reviewLabels[item.reviewStatus]}`,
      `Assigned Editor: ${item.assignedEditor}`,
      `Submitted At: ${item.submittedAt}`,
      `Notes: ${item.submissionNotes || 'None'}`,
      ``,
      `Preview Notes:`,
      item.previewExcerpt,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${item.fileName.replace(/\.[^.]+$/, '')}-record.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function runReview(
    manuscriptId: string,
    decision: 'in_review' | 'revision_requested' | 'approved',
  ) {
    setActionError('');
    if (!previewMode) {
      setActionError('Preview only — backend submission storage is not connected yet.');
      return;
    }
    try {
      const result = reviewManuscript(
        submissions,
        projects,
        {
          manuscriptId,
          decision,
          reviewNotes: reviewFeedback,
          reviewer: 'Editorial Lead',
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );
      onUpdate(result.submissions, result.projects);
      setReviewingId(null);
      setReviewFeedback('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update review decision.');
    }
  }

  return (
    <div className="space-y-4">
      <Section
        title="Manuscript submissions"
        description="Direct upload up to 20 MB (DOCX, PDF, TXT) or external HTTPS link for larger files."
        icon={<FileText className="size-4" aria-hidden="true" />}
        action={
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<MessageSquare className="size-3.5" />}
            onClick={onOpenDiscussions}
          >
            Discussions{projectUnreadDiscussions > 0 ? ` (${projectUnreadDiscussions})` : ''}
          </Button>
        }
      >
        {!previewMode && (
          <p role="status" className="mb-4 text-[13px] text-[var(--ds-text-muted)]">
            Preview only — backend submission storage is not connected yet.
          </p>
        )}

        {active && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={method === 'direct_upload' ? 'primary' : 'secondary'}
                leadingIcon={<Upload className="size-3.5" />}
                disabled={!canMutate}
                onClick={() => {
                  setMethod('direct_upload');
                  setFormError('');
                  setSuggestExternalSwitch(false);
                }}
              >
                Direct upload (≤ 20 MB)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={method === 'external_link' ? 'primary' : 'secondary'}
                leadingIcon={<Link2 className="size-3.5" />}
                disabled={!canMutate}
                onClick={() => {
                  setMethod('external_link');
                  setFormError('');
                  setSuggestExternalSwitch(false);
                }}
              >
                External HTTPS link
              </Button>
            </div>

            {method === 'direct_upload' ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (canMutate) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={
                  'rounded-[var(--radius-control-lg)] border-2 border-dashed p-5 text-center transition-colors ' +
                  (dragging
                    ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)]/40'
                    : 'border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]')
                }
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".docx,.pdf,.txt"
                  disabled={!canMutate}
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) inspectLocalFile(f);
                    e.target.value = '';
                  }}
                />
                <Upload className="mx-auto size-6 text-[var(--ds-navy)]" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-semibold text-[var(--ds-text)]">
                  {selectedFileName
                    ? `${selectedFileName} (${formatFileSize(selectedFileSize)})`
                    : 'Drop a manuscript file or choose from device'}
                </p>
                <p className="mt-1 text-[12px] text-[var(--ds-text-muted)]">
                  DOCX, PDF, TXT · Max 20 MB ({AUTHOR_MAX_UPLOAD_BYTES.toLocaleString()} bytes) ·
                  Preview records metadata locally without cloud upload.
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!canMutate}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Choose file
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                  label="External HTTPS link"
                  type="url"
                  required
                  disabled={!canMutate}
                  placeholder="https://drive.google.com/file/d/..."
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  wrapperClassName="sm:col-span-2"
                />
                <Input
                  label="Manuscript name"
                  required
                  disabled={!canMutate}
                  maxLength={120}
                  placeholder="manuscript-v2.pdf"
                  value={externalFileName}
                  onChange={(e) => setExternalFileName(e.target.value)}
                />
                <Select
                  label="Format"
                  value={externalFormat}
                  onValueChange={(v) => setExternalFormat(v as ManuscriptFormat)}
                  options={[
                    { value: 'docx', label: 'DOCX' },
                    { value: 'pdf', label: 'PDF' },
                    { value: 'txt', label: 'TXT' },
                  ]}
                />
                <p className="sm:col-span-2 lg:col-span-4 text-[12px] text-[var(--ds-text-muted)]">
                  Stored as an HTTPS reference only. External files are never auto-downloaded.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 items-end">
              <Input
                label="Notes"
                disabled={!canMutate}
                maxLength={280}
                placeholder="Revision highlights or formatting notes"
                value={submissionNotes}
                onChange={(e) => setSubmissionNotes(e.target.value)}
                wrapperClassName="sm:col-span-2"
              />
              <Select
                label="Editorial reviewer"
                value={assignedEditor}
                onValueChange={setAssignedEditor}
                options={TEAM_MEMBERS.editors.map((name) => ({ value: name, label: name }))}
              />
            </div>

            {formError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--ds-danger-text)]"
              >
                <span>{formError}</span>
                {suggestExternalSwitch && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setMethod('external_link');
                      setFormError('');
                      setSuggestExternalSwitch(false);
                    }}
                  >
                    Use external link
                  </Button>
                )}
              </div>
            )}

            {successMsg && (
              <div role="status">
                <Status tone="success" label={successMsg} inline />
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                disabled={!canMutate}
                leadingIcon={<Upload className="size-4" />}
              >
                {method === 'direct_upload' ? 'Submit manuscript' : 'Submit link'}
              </Button>
            </div>
          </form>
        )}

        {actionError && (
          <div
            role="alert"
            className="mt-4 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--ds-danger-text)]"
          >
            {actionError}
          </div>
        )}

        <div className="mt-5 border-t border-[var(--ds-border-subtle)] pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">
              Version history ({projectManuscripts.length})
            </h4>
            <span className="text-[12px] text-[var(--ds-text-muted)]">
              Manual editorial approval required
            </span>
          </div>

          {projectManuscripts.length === 0 ? (
            <EmptyState
              title="No manuscript submissions"
              description={
                previewMode
                  ? 'Submit a file (≤ 20 MB) or external HTTPS link above.'
                  : 'Connected manuscript submissions will appear here once synced.'
              }
            />
          ) : (
            <div className="space-y-3">
              {projectManuscripts.map((item) => (
                <div
                  key={item.id}
                  className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-[14px] text-[var(--ds-text)]">
                          {item.fileName}
                        </strong>
                        <span className="font-mono text-[12px] text-[var(--ds-text-muted)]">
                          v{item.versionNumber} · {item.format.toUpperCase()}
                        </span>
                        <Status
                          inline
                          tone={reviewTone(item.reviewStatus)}
                          label={reviewLabels[item.reviewStatus]}
                        />
                        {item.method === 'external_link' && (
                          <Status
                            inline
                            tone={linkStatusTone(item.externalLinkStatus)}
                            label={linkStatusLabels[item.externalLinkStatus]}
                          />
                        )}
                      </div>
                      <div className="text-[12px] text-[var(--ds-text-muted)]">
                        {item.method === 'direct_upload'
                          ? `Local metadata (preview) · ${formatFileSize(item.sizeBytes)}`
                          : item.externalProvider ?? 'External HTTPS link'}{' '}
                        · {author?.name ?? item.authorId} ·{' '}
                        {new Date(item.submittedAt).toLocaleDateString()}
                      </div>
                      {item.submissionNotes && (
                        <p className="text-[12px] text-[var(--ds-slate)]">
                          <strong>Author note:</strong> {item.submissionNotes}
                        </p>
                      )}
                      {item.reviewNotes && (
                        <p className="text-[12px] text-[var(--ds-text-muted)]">
                          <strong>Review note:</strong> {item.reviewNotes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<Eye className="size-3.5" />}
                        onClick={() => setPreviewItem(item)}
                      >
                        Preview
                      </Button>
                      {item.method === 'direct_upload' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Download className="size-3.5" />}
                          onClick={() => handleDownloadReceipt(item)}
                        >
                          Export record
                        </Button>
                      ) : (
                        item.externalUrl && (
                          <a
                            href={item.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-semibold text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)]"
                          >
                            <ExternalLink className="size-3.5" /> Open link
                          </a>
                        )
                      )}
                    </div>
                  </div>

                  {active && (
                    <div className="grid grid-cols-1 gap-3 border-t border-[var(--ds-border-subtle)] pt-3 md:grid-cols-3 items-end">
                      <Select
                        label="Reviewer"
                        disabled={!canMutate}
                        value={item.assignedEditor}
                        onValueChange={(val) => {
                          if (!canMutate) return;
                          onUpdate(assignManuscriptEditor(submissions, item.id, val));
                        }}
                        options={TEAM_MEMBERS.editors.map((name) => ({ value: name, label: name }))}
                      />

                      {item.method === 'external_link' ? (
                        <Select
                          label="Link access"
                          disabled={!canMutate}
                          value={item.externalLinkStatus}
                          onValueChange={(val) => {
                            if (!canMutate) return;
                            const res = updateManuscriptExternalLinkStatus(
                              submissions,
                              projects,
                              item.id,
                              val as ExternalLinkStatus,
                              new Date().toISOString(),
                            );
                            onUpdate(res.submissions, res.projects);
                          }}
                          options={[
                            { value: 'accessible', label: 'Accessible' },
                            { value: 'requires_access', label: 'Requires access' },
                            { value: 'unchecked', label: 'Unchecked' },
                            { value: 'broken', label: 'Broken' },
                          ]}
                        />
                      ) : (
                        <div className="text-[12px] text-[var(--ds-text-muted)] pb-1">
                          Preview only · No cloud binary stored
                        </div>
                      )}

                      <div className="flex flex-wrap justify-start gap-2 md:justify-end">
                        {item.reviewStatus === 'submitted' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!canMutate}
                            onClick={() => runReview(item.id, 'in_review')}
                          >
                            Start review
                          </Button>
                        )}
                        {item.reviewStatus !== 'approved' && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!canMutate}
                              leadingIcon={<RotateCcw className="size-3.5" />}
                              onClick={() => {
                                setReviewingId(reviewingId === item.id ? null : item.id);
                                setReviewFeedback(item.reviewNotes);
                              }}
                            >
                              Request revision
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={!canMutate}
                              leadingIcon={<CheckCircle2 className="size-3.5" />}
                              onClick={() => runReview(item.id, 'approved')}
                            >
                              Approve final
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {reviewingId === item.id && canMutate && (
                    <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3 space-y-2.5">
                      <Input
                        label="Revision notes"
                        placeholder="Describe required corrections..."
                        value={reviewFeedback}
                        onChange={(e) => setReviewFeedback(e.target.value)}
                      />
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setReviewingId(null)}>
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => runReview(item.id, 'revision_requested')}
                        >
                          Send revision request
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>

      <Dialog
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null);
        }}
        title={previewItem ? `Preview · ${previewItem.fileName}` : 'Preview'}
        description={
          previewItem
            ? `v${previewItem.versionNumber} · ${previewItem.format.toUpperCase()} · ${
                previewItem.method === 'direct_upload'
                  ? `Local metadata (${formatFileSize(previewItem.sizeBytes)})`
                  : previewItem.externalProvider ?? 'External HTTPS link'
              }`
            : undefined
        }
        footer={
          previewItem ? (
            <div className="flex flex-wrap justify-end gap-2">
              {previewItem.method === 'direct_upload' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Download className="size-3.5" />}
                  onClick={() => handleDownloadReceipt(previewItem)}
                >
                  Export record
                </Button>
              ) : (
                previewItem.externalUrl && (
                  <a
                    href={previewItem.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-semibold text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)]"
                  >
                    <ExternalLink className="size-3.5" /> Open link
                  </a>
                )
              )}
              <Button size="sm" variant="primary" onClick={() => setPreviewItem(null)}>
                Close
              </Button>
            </div>
          ) : null
        }
      >
        {previewItem && (
          <div className="space-y-3 text-[13px]">
            {previewItem.method === 'external_link' && (
              <div className="flex items-start gap-2 rounded-[var(--radius-control)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] p-3 text-[12px] text-[var(--ds-warning-text)]">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <span>
                  Hosted on <strong>{previewItem.externalProvider}</strong>. Astralink never
                  auto-downloads external URLs.
                </span>
              </div>
            )}
            <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3.5 font-mono text-[12px] leading-relaxed text-[var(--ds-text)] whitespace-pre-wrap">
              {previewItem.previewExcerpt}
            </div>
            {previewItem.submissionNotes && (
              <p className="text-[12px] text-[var(--ds-slate)]">
                <strong>Author note:</strong> {previewItem.submissionNotes}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
