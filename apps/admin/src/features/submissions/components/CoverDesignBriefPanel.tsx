import { useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Palette,
  Paperclip,
  Upload,
} from 'lucide-react';
import { Button, EmptyState, Input, Section, Select, Status } from '../../../design-system';
import type { Project, ProjectState } from '../../projects/projectModel';
import { TEAM_MEMBERS } from '../syntheticData';
import {
  addCoverBriefAttachments,
  addCoverBriefExternalLink,
  assignCoverBriefDesigner,
  reviewCoverBrief,
  upsertCoverDesignBrief,
} from '../submissionsStore';
import { AUTHOR_MAX_UPLOAD_BYTES } from '../types';
import type { AuthorSubmissionsState } from '../types';
import { formatFileSize, validateAuthorUploadFile, validateExternalHttpsLink } from '../validation';

interface Props {
  project: Project;
  projects: ProjectState;
  submissions: AuthorSubmissionsState;
  active: boolean;
  previewMode?: boolean;
  onUpdate: (nextSubmissions: AuthorSubmissionsState, nextProjects?: ProjectState) => void;
  onOpenDiscussions: () => void;
}

export default function CoverDesignBriefPanel({
  project,
  projects,
  submissions,
  active,
  previewMode = true,
  onUpdate,
  onOpenDiscussions,
}: Props) {
  const canMutate = active && previewMode;
  const existing = submissions.coverBriefs.find((b) => b.projectId === project.id) ?? null;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editingBrief, setEditingBrief] = useState(!existing && canMutate);
  const [conceptDescription, setConceptDescription] = useState(existing?.conceptDescription ?? '');
  const [preferredStyle, setPreferredStyle] = useState(existing?.preferredStyle ?? '');
  const [preferredColors, setPreferredColors] = useState(existing?.preferredColors ?? '');
  const [typographyPreferences, setTypographyPreferences] = useState(
    existing?.typographyPreferences ?? '',
  );
  const [coverTitleRequirement, setCoverTitleRequirement] = useState(
    existing?.coverTitleRequirement ?? project.title,
  );
  const [coverSubtitleRequirement, setCoverSubtitleRequirement] = useState(
    existing?.coverSubtitleRequirement ?? '',
  );
  const [frontCoverInstructions, setFrontCoverInstructions] = useState(
    existing?.frontCoverInstructions ?? '',
  );
  const [backCoverInstructions, setBackCoverInstructions] = useState(
    existing?.backCoverInstructions ?? '',
  );
  const [additionalInstructions, setAdditionalInstructions] = useState(
    existing?.additionalInstructions ?? '',
  );
  const [assignedDesigner, setAssignedDesigner] = useState<string>(
    existing?.assignedDesigner ?? TEAM_MEMBERS.designers[0],
  );

  const [dragging, setDragging] = useState(false);
  const [refLinkLabel, setRefLinkLabel] = useState('');
  const [refLinkUrl, setRefLinkUrl] = useState('');
  const [designerNote, setDesignerNote] = useState(existing?.designerNotes ?? '');
  const [clarifyOpen, setClarifyOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function handleSaveBrief(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!canMutate) {
      setError('Preview only — backend submission storage is not connected yet.');
      return;
    }
    try {
      const result = upsertCoverDesignBrief(
        submissions,
        projects,
        {
          projectId: project.id,
          authorId: project.authorId,
          assignedDesigner,
          conceptDescription,
          preferredStyle,
          preferredColors,
          typographyPreferences,
          coverTitleRequirement,
          coverSubtitleRequirement,
          frontCoverInstructions,
          backCoverInstructions,
          additionalInstructions,
        },
        new Date().toISOString(),
      );
      onUpdate(result.submissions, result.projects);
      setEditingBrief(false);
      setNotice('Changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save cover brief.');
    }
  }

  function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || !existing || !canMutate) return;
    setError('');
    setNotice('');
    const filesArray = Array.from(fileList);

    for (const f of filesArray) {
      const check = validateAuthorUploadFile(f.name, f.size, 'cover_reference');
      if (!check.valid) {
        setError(check.error ?? `Rejected "${f.name}".`);
        return;
      }
    }

    try {
      const result = addCoverBriefAttachments(
        submissions,
        projects,
        existing.id,
        filesArray.map((f) => ({
          fileName: f.name,
          sizeBytes: f.size,
          caption: 'Local reference metadata (preview)',
        })),
        new Date().toISOString(),
      );
      onUpdate(result.submissions, result.projects);
      setNotice(`Attached ${result.added.length} reference file(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach reference files.');
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (!canMutate) return;
    handleFilesSelected(e.dataTransfer.files);
  }

  function handleAddExternalLink(e: FormEvent) {
    e.preventDefault();
    if (!existing || !canMutate) return;
    setError('');
    setNotice('');
    const check = validateExternalHttpsLink(refLinkUrl);
    if (!check.valid) {
      setError(check.error ?? 'Enter a valid HTTPS link.');
      return;
    }
    try {
      const result = addCoverBriefExternalLink(
        submissions,
        projects,
        existing.id,
        { label: refLinkLabel, url: refLinkUrl },
        new Date().toISOString(),
      );
      onUpdate(result.submissions, result.projects);
      setRefLinkLabel('');
      setRefLinkUrl('');
      setNotice('Reference link added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add reference link.');
    }
  }

  function handleBriefReview(action: 'acknowledge' | 'request_clarification') {
    if (!existing || !canMutate) return;
    setError('');
    setNotice('');
    try {
      const result = reviewCoverBrief(
        submissions,
        projects,
        {
          briefId: existing.id,
          action,
          designerNotes: designerNote,
          actor: existing.assignedDesigner,
        },
        new Date().toISOString(),
      );
      onUpdate(result.submissions, result.projects);
      setClarifyOpen(false);
      setNotice(action === 'acknowledge' ? 'Brief acknowledged.' : 'Clarification requested.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cover brief status.');
    }
  }

  const briefStatusTone =
    existing?.status === 'acknowledged'
      ? 'success'
      : existing?.status === 'clarification_requested'
        ? 'danger'
        : 'warning';

  const briefStatusLabel =
    existing?.status === 'acknowledged'
      ? 'Acknowledged'
      : existing?.status === 'clarification_requested'
        ? 'Clarification requested'
        : 'Pending review';

  return (
    <Section
      title="Cover design brief"
      description="Optional creative preferences and reference files kept separate from final cover proofs."
      icon={<Palette className="size-4" aria-hidden="true" />}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {existing && <Status inline tone={briefStatusTone} label={`${briefStatusLabel} · v${existing.version}`} />}
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<MessageSquare className="size-3.5" />}
            onClick={onOpenDiscussions}
          >
            Discussions
          </Button>
          {canMutate && existing && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEditingBrief((v) => !v)}
            >
              {editingBrief ? 'Close' : 'Edit'}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {!previewMode && (
          <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
            Preview only — backend submission storage is not connected yet.
          </p>
        )}

        <p className="text-[12px] text-[var(--ds-text-muted)]">
          Author references (≤ 20 MB / {AUTHOR_MAX_UPLOAD_BYTES.toLocaleString()} bytes each) inform
          direction only. Final covers and approvals remain in Proof approvals below.
        </p>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12px] text-[var(--ds-danger-text)]"
          >
            {error}
          </div>
        )}
        {notice && (
          <div role="status">
            <Status tone="success" label={notice} inline />
          </div>
        )}

        {editingBrief && canMutate ? (
          <form onSubmit={handleSaveBrief} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <Input
                label="Cover title"
                required
                value={coverTitleRequirement}
                onChange={(e) => setCoverTitleRequirement(e.target.value)}
                placeholder="Exact title text"
              />
              <Input
                label="Subtitle"
                value={coverSubtitleRequirement}
                onChange={(e) => setCoverSubtitleRequirement(e.target.value)}
                placeholder="Optional"
              />
              <Input
                label="Design style"
                value={preferredStyle}
                onChange={(e) => setPreferredStyle(e.target.value)}
                placeholder="e.g. Minimalist, botanical, typographic"
              />
              <Input
                label="Colors"
                value={preferredColors}
                onChange={(e) => setPreferredColors(e.target.value)}
                placeholder="e.g. Navy, copper, warm cream"
              />
              <Input
                label="Typography"
                value={typographyPreferences}
                onChange={(e) => setTypographyPreferences(e.target.value)}
                placeholder="e.g. Classic serif title"
              />
              <Select
                label="Assigned designer"
                value={assignedDesigner}
                onValueChange={setAssignedDesigner}
                options={TEAM_MEMBERS.designers.map((name) => ({ value: name, label: name }))}
              />
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
                  Cover concept *
                </label>
                <textarea
                  required
                  rows={3}
                  value={conceptDescription}
                  onChange={(e) => setConceptDescription(e.target.value)}
                  placeholder="Describe mood, imagery, or genre cues..."
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus:border-[var(--ds-navy)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
                    Front cover notes
                  </label>
                  <textarea
                    rows={2}
                    value={frontCoverInstructions}
                    onChange={(e) => setFrontCoverInstructions(e.target.value)}
                    placeholder="Title placement, focal point..."
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus:border-[var(--ds-navy)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
                    Back cover notes
                  </label>
                  <textarea
                    rows={2}
                    value={backCoverInstructions}
                    onChange={(e) => setBackCoverInstructions(e.target.value)}
                    placeholder="Blurb, testimonials, author bio..."
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus:border-[var(--ds-navy)] focus:outline-none"
                  />
                </div>
              </div>

              <Input
                label="Additional notes"
                value={additionalInstructions}
                onChange={(e) => setAdditionalInstructions(e.target.value)}
                placeholder="Elements to avoid, print finish notes..."
              />
            </div>

            <div className="flex justify-end gap-2">
              {existing && (
                <Button type="button" variant="ghost" onClick={() => setEditingBrief(false)}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="primary">
                {existing ? 'Save changes' : 'Submit brief'}
              </Button>
            </div>
          </form>
        ) : existing ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-[13px]">
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3 sm:col-span-2 lg:col-span-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Concept
                </dt>
                <dd className="mt-1 text-[var(--ds-text)]">{existing.conceptDescription}</dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Title &amp; subtitle
                </dt>
                <dd className="mt-1 font-semibold text-[var(--ds-text)]">
                  {existing.coverTitleRequirement || project.title}
                </dd>
                {existing.coverSubtitleRequirement && (
                  <dd className="text-[12px] text-[var(--ds-text-muted)]">
                    {existing.coverSubtitleRequirement}
                  </dd>
                )}
              </div>
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Style &amp; colors
                </dt>
                <dd className="mt-1 text-[var(--ds-text)]">{existing.preferredStyle || '—'}</dd>
                <dd className="text-[12px] text-[var(--ds-text-muted)]">
                  {existing.preferredColors || 'Designer discretion'}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Typography
                </dt>
                <dd className="mt-1 text-[var(--ds-text)]">
                  {existing.typographyPreferences || 'Designer discretion'}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] p-3 sm:col-span-1 lg:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Front &amp; back notes
                </dt>
                <dd className="mt-1 text-[12px] text-[var(--ds-text)]">
                  <strong>Front:</strong> {existing.frontCoverInstructions || 'None'}
                </dd>
                <dd className="mt-1 text-[12px] text-[var(--ds-text)]">
                  <strong>Back:</strong> {existing.backCoverInstructions || 'None'}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Additional notes
                </dt>
                <dd className="mt-1 text-[12px] text-[var(--ds-text)]">
                  {existing.additionalInstructions || 'None'}
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ds-text)]">
                    <ImageIcon className="size-4 text-[var(--ds-navy)]" />
                    References ({existing.attachments.length})
                  </h4>
                  <span className="text-[11px] text-[var(--ds-text-muted)]">
                    JPG, PNG, WebP, PDF · ≤ 20 MB
                  </span>
                </div>

                {existing.attachments.length > 0 ? (
                  <ul className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
                    {existing.attachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-[12px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--ds-text)]">
                            <Paperclip className="size-3.5 shrink-0 text-[var(--ds-text-muted)]" />
                            <span className="truncate">{att.fileName}</span>
                          </div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            {att.format.toUpperCase()} · {formatFileSize(att.sizeBytes)} · Preview only
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    No reference files attached.
                  </p>
                )}

                {canMutate && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleDrop}
                    className={
                      'rounded-[var(--radius-control)] border border-dashed p-3 text-center ' +
                      (dragging
                        ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)]/35'
                        : 'border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]')
                    }
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".jpg,.jpeg,.png,.webp,.pdf"
                      className="sr-only"
                      onChange={(e) => {
                        handleFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Upload className="size-3.5" />}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Attach reference files
                    </Button>
                  </div>
                )}
              </div>

              <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-4 space-y-3">
                <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ds-text)]">
                  <Link2 className="size-4 text-[var(--ds-navy)]" />
                  Reference links ({existing.externalLinks.length})
                </h4>

                {existing.externalLinks.length > 0 ? (
                  <ul className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
                    {existing.externalLinks.map((lnk) => (
                      <li
                        key={lnk.id}
                        className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-[12px]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[var(--ds-text)]">
                            {lnk.label}
                          </div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            {lnk.provider} · {new Date(lnk.addedAt).toLocaleDateString()}
                          </div>
                        </div>
                        <a
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--ds-border)] px-2.5 text-[11px] font-semibold text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)] shrink-0"
                        >
                          Open <ExternalLink className="size-3" />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    No external reference links added.
                  </p>
                )}

                {canMutate && (
                  <form onSubmit={handleAddExternalLink} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      label="Label"
                      placeholder="Sample cover folder"
                      value={refLinkLabel}
                      onChange={(e) => setRefLinkLabel(e.target.value)}
                    />
                    <Input
                      label="HTTPS URL"
                      type="url"
                      required
                      placeholder="https://drive.google.com/..."
                      value={refLinkUrl}
                      onChange={(e) => setRefLinkUrl(e.target.value)}
                    />
                    <div className="sm:col-span-2 flex justify-end">
                      <Button type="submit" size="sm" variant="secondary">
                        Add link
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 border-t border-[var(--ds-border-subtle)] pt-4">
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
                  <Select
                    label="Designer"
                    disabled={!canMutate}
                    value={existing.assignedDesigner}
                    onValueChange={(val) => {
                      if (!canMutate) return;
                      onUpdate(assignCoverBriefDesigner(submissions, existing.id, val));
                    }}
                    options={TEAM_MEMBERS.designers.map((name) => ({ value: name, label: name }))}
                  />
                  {canMutate && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        leadingIcon={<CheckCircle2 className="size-3.5" />}
                        onClick={() => handleBriefReview('acknowledge')}
                      >
                        Acknowledge
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<HelpCircle className="size-3.5" />}
                        onClick={() => setClarifyOpen((v) => !v)}
                      >
                        Clarify
                      </Button>
                    </div>
                  )}
                </div>

                {clarifyOpen && canMutate && (
                  <div className="rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3 space-y-2">
                    <Input
                      label="Clarification note"
                      placeholder="Ask about typography, imagery, or copy..."
                      value={designerNote}
                      onChange={(e) => setDesignerNote(e.target.value)}
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setClarifyOpen(false)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleBriefReview('request_clarification')}
                      >
                        Send request
                      </Button>
                    </div>
                  </div>
                )}

                {existing.designerNotes && (
                  <p className="text-[12px] text-[var(--ds-slate)]">
                    <strong>Designer notes:</strong> {existing.designerNotes}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-[12px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  Revision history
                </h4>
                <ol className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-3 py-1">
                  {[...existing.revisions].reverse().map((rev) => (
                    <li key={`${rev.version}-${rev.at}`} className="py-2 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-[var(--ds-text)]">
                          v{rev.version} · {rev.actor}
                        </strong>
                        <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                          {new Date(rev.at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[var(--ds-text-muted)]">{rev.summary}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState
            title="No cover design brief"
            description="Authors may optionally submit cover concepts and reference samples before design starts."
            action={
              canMutate ? (
                <Button variant="primary" size="sm" onClick={() => setEditingBrief(true)}>
                  Add brief
                </Button>
              ) : undefined
            }
          />
        )}
      </div>
    </Section>
  );
}
