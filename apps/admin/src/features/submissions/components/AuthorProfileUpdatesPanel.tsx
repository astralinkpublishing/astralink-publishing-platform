import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  Crop,
  Eye,
  EyeOff,
  History,
  RotateCcw,
  ShieldCheck,
  UserCircle2,
  XCircle,
} from 'lucide-react';
import { Button, EmptyState, Input, Section, Select, Status } from '../../../design-system';
import type { Author, CrmState } from '../../authors/crmModel';
import type { ProjectState } from '../../projects/projectModel';
import {
  reviewAuthorProfileUpdate,
  submitAuthorProfileUpdate,
} from '../submissionsStore';
import { AUTHOR_MAX_UPLOAD_BYTES } from '../types';
import type { AuthorSubmissionsState, PhotoCropSpec } from '../types';
import { formatFileSize, validateAuthorUploadFile } from '../validation';

interface Props {
  author: Author;
  crm: CrmState;
  projects: ProjectState;
  submissions: AuthorSubmissionsState;
  previewMode?: boolean;
  onCrmChange: (next: CrmState) => void;
  onSubmissionsChange: (next: AuthorSubmissionsState) => void;
}

const DEFAULT_CROP: PhotoCropSpec = {
  zoom: 1.1,
  offsetX: 0,
  offsetY: 0,
  aspectRatio: '1:1',
};

export default function AuthorProfileUpdatesPanel({
  author,
  crm,
  projects,
  submissions,
  previewMode = true,
  onCrmChange,
  onSubmissionsChange,
}: Props) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const isReadOnly = !previewMode;
  const photoInputRef = useRef<HTMLInputElement>(null);

  const authorRequests = submissions.profileUpdates.filter((r) => r.authorId === author.id);
  const authorHistory = submissions.profileHistory.filter((h) => h.authorId === author.id);

  const [penName, setPenName] = useState(author.penName ?? '');
  const [bio, setBio] = useState(author.bio ?? '');
  const [publicIntro, setPublicIntro] = useState(author.testimonial ?? '');
  const [showPublic, setShowPublic] = useState(Boolean(author.showOnOurAuthors));
  const [photoAction, setPhotoAction] = useState<
    'keep_existing' | 'upload_replacement' | 'remove_photo'
  >('keep_existing');
  const [photoFileName, setPhotoFileName] = useState('');
  const [photoSizeBytes, setPhotoSizeBytes] = useState(0);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState<PhotoCropSpec>(DEFAULT_CROP);
  const [authorNote, setAuthorNote] = useState('');

  const [reviewerNote, setReviewerNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function handleSelectPhoto(file: File) {
    if (isReadOnly) return;
    setError('');
    setNotice('');
    const check = validateAuthorUploadFile(file.name, file.size, 'profile_photo');
    if (!check.valid) {
      setError(check.error ?? 'Invalid photograph.');
      return;
    }
    setPhotoFileName(file.name);
    setPhotoSizeBytes(file.size);
    setPhotoAction('upload_replacement');

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleSubmitRequest(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (isReadOnly) {
      setError('Preview only — backend profile sync is not connected yet.');
      return;
    }
    try {
      const result = submitAuthorProfileUpdate(
        submissions,
        projects,
        {
          authorId: author.id,
          proposedPenName: penName,
          proposedBio: bio,
          proposedPublicIntro: publicIntro,
          proposedShowOnOurAuthors: showPublic,
          photoAction,
          photoFile:
            photoAction === 'upload_replacement' && photoFileName
              ? {
                  fileName: photoFileName,
                  sizeBytes: photoSizeBytes,
                  dataUrl: photoDataUrl,
                  crop,
                }
              : null,
          authorNote,
        },
        new Date().toISOString(),
      );
      onSubmissionsChange(result.submissions);
      setAuthorNote('');
      setNotice('Profile update queued for review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit profile update.');
    }
  }

  function handleDecision(
    requestId: string,
    decision: 'approved' | 'rejected' | 'changes_requested',
  ) {
    setError('');
    setNotice('');
    if (isReadOnly) {
      setError('Preview only — backend profile sync is not connected yet.');
      return;
    }
    try {
      const result = reviewAuthorProfileUpdate(
        submissions,
        crm,
        projects,
        {
          requestId,
          decision,
          reviewerNote,
          reviewer: 'Editorial Operations',
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );
      onSubmissionsChange(result.submissions);
      if (decision === 'approved') {
        onCrmChange(result.crm);
      }
      setReviewerNote('');
      setNotice(
        decision === 'approved'
          ? 'Changes saved.'
          : decision === 'rejected'
            ? 'Request rejected.'
            : 'Changes requested.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review profile update.');
    }
  }

  function handleTogglePublicVisibility() {
    if (isReadOnly) {
      setError('Preview only — backend profile sync is not connected yet.');
      return;
    }
    const nextVal = !Boolean(author.showOnOurAuthors);
    onCrmChange({
      ...crm,
      authors: crm.authors.map((a) =>
        a.id === author.id ? { ...a, showOnOurAuthors: nextVal } : a,
      ),
    });
    setShowPublic(nextVal);
    setNotice(nextVal ? 'Public profile enabled.' : 'Public profile hidden.');
  }

  return (
    <div className="space-y-4">
      <Section
        title="Public profile visibility"
        description="Only pen name, biography, intro, and optional photo sync publicly. Contact, bank, and agreement records stay private."
        icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        action={
          <Button
            size="sm"
            variant="secondary"
            disabled={isReadOnly}
            leadingIcon={
              author.showOnOurAuthors ? (
                <EyeOff className="size-3.5" />
              ) : (
                <Eye className="size-3.5" />
              )
            }
            onClick={handleTogglePublicVisibility}
          >
            {author.showOnOurAuthors ? 'Hide public profile' : 'Enable public profile'}
          </Button>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
          <Status
            inline
            tone={author.showOnOurAuthors ? 'success' : 'neutral'}
            label={author.showOnOurAuthors ? 'Visible on Our Authors' : 'Hidden'}
          />
          <span className="text-[var(--ds-text-muted)]">
            {isReadOnly
              ? 'Preview only — backend profile sync is not connected yet.'
              : 'Photo optional · JPG, PNG, WebP ≤ 20 MB'}
          </span>
        </div>
      </Section>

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

      <Section title="Profile update requests">
        {authorRequests.length === 0 ? (
          <EmptyState
            title="No profile update requests"
            description="Submitted author profile updates appear here for editorial approval."
          />
        ) : (
          <div className="space-y-3">
            {authorRequests.map((req) => {
              const statusTone =
                req.status === 'approved'
                  ? 'success'
                  : req.status === 'rejected' || req.status === 'changes_requested'
                    ? 'danger'
                    : 'warning';
              const statusLabel =
                req.status === 'approved'
                  ? 'Approved'
                  : req.status === 'rejected'
                    ? 'Rejected'
                    : req.status === 'changes_requested'
                      ? 'Changes requested'
                      : 'Pending review';

              return (
                <div
                  key={req.id}
                  className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[14px] text-[var(--ds-text)]">{req.id}</strong>
                      <Status inline tone={statusTone} label={statusLabel} />
                    </div>
                    <span className="text-[12px] text-[var(--ds-text-muted)]">
                      {new Date(req.submittedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-[12px]">
                    <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3 space-y-1">
                      <div className="font-semibold text-[var(--ds-text-muted)]">Public fields</div>
                      <div>
                        <strong>Pen name:</strong> {req.proposedPenName || '—'}
                      </div>
                      <div>
                        <strong>Intro:</strong> {req.proposedPublicIntro || '—'}
                      </div>
                      <div>
                        <strong>Biography:</strong> {req.proposedBio || '—'}
                      </div>
                      <div>
                        <strong>Visibility:</strong>{' '}
                        {req.proposedShowOnOurAuthors ? 'Visible' : 'Hidden'}
                      </div>
                    </div>

                    <div className="rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3 space-y-1">
                      <div className="font-semibold text-[var(--ds-text-muted)]">
                        Profile photograph
                      </div>
                      {req.imagePipeline ? (
                        <>
                          <div>
                            <strong>File:</strong> {req.imagePipeline.sourceFileName} (
                            {formatFileSize(req.imagePipeline.sourceSizeBytes)})
                          </div>
                          <div>
                            <strong>Crop:</strong> {req.imagePipeline.crop.aspectRatio} ·{' '}
                            {req.imagePipeline.crop.zoom.toFixed(2)}x
                          </div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">
                            Preview only · WebP resize runs on backend sync
                          </div>
                        </>
                      ) : (
                        <div className="text-[var(--ds-text-muted)]">
                          {req.photoAction === 'remove_photo'
                            ? 'Photo removal requested.'
                            : 'No photo change.'}
                        </div>
                      )}
                    </div>
                  </div>

                  {req.authorNote && (
                    <p className="text-[12px] text-[var(--ds-slate)]">
                      <strong>Author note:</strong> {req.authorNote}
                    </p>
                  )}

                  {req.status === 'pending_review' && (
                    <div className="space-y-2.5 border-t border-[var(--ds-border-subtle)] pt-3">
                      <Input
                        label="Review note"
                        disabled={isReadOnly}
                        placeholder="Optional note for author..."
                        value={reviewerNote}
                        onChange={(e) => setReviewerNote(e.target.value)}
                      />
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isReadOnly}
                          leadingIcon={<XCircle className="size-3.5" />}
                          onClick={() => handleDecision(req.id, 'rejected')}
                        >
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isReadOnly}
                          leadingIcon={<RotateCcw className="size-3.5" />}
                          onClick={() => handleDecision(req.id, 'changes_requested')}
                        >
                          Request changes
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={isReadOnly}
                          leadingIcon={<CheckCircle2 className="size-3.5" />}
                          onClick={() => handleDecision(req.id, 'approved')}
                        >
                          Approve
                        </Button>
                      </div>
                    </div>
                  )}

                  {req.reviewerNote && req.status !== 'pending_review' && (
                    <p className="text-[12px] text-[var(--ds-text-muted)]">
                      <strong>Review note ({req.reviewedBy}):</strong> {req.reviewerNote}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section
        title="Submit profile update"
        icon={<Crop className="size-4" aria-hidden="true" />}
      >
        <form onSubmit={handleSubmitRequest} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Input
              label="Pen name"
              disabled={isReadOnly}
              value={penName}
              onChange={(e) => setPenName(e.target.value)}
              placeholder="Optional"
            />
            <Input
              label="Public intro"
              disabled={isReadOnly}
              value={publicIntro}
              onChange={(e) => setPublicIntro(e.target.value)}
              placeholder="Short introduction"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
              Biography
            </label>
            <textarea
              rows={3}
              disabled={isReadOnly}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Author biography shown publicly once approved..."
              className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus:border-[var(--ds-navy)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-4">
              <span className="block text-[13px] font-semibold text-[var(--ds-text)]">
                Profile photograph (optional)
              </span>

              <Select
                label="Action"
                disabled={isReadOnly}
                value={photoAction}
                onValueChange={(v) =>
                  setPhotoAction(v as 'keep_existing' | 'upload_replacement' | 'remove_photo')
                }
                options={[
                  { value: 'keep_existing', label: 'Keep existing' },
                  { value: 'upload_replacement', label: 'Upload replacement (≤ 20 MB)' },
                  { value: 'remove_photo', label: 'Remove photo' },
                ]}
              />

              {photoAction === 'upload_replacement' && (
                <div className="space-y-3">
                  <input
                    ref={photoInputRef}
                    type="file"
                    disabled={isReadOnly}
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleSelectPhoto(f);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isReadOnly}
                      leadingIcon={<Camera className="size-3.5" />}
                      onClick={() => photoInputRef.current?.click()}
                    >
                      Choose photo
                    </Button>
                    {photoFileName && (
                      <span className="text-[12px] text-[var(--ds-text-muted)]">
                        {photoFileName} ({formatFileSize(photoSizeBytes)})
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--ds-text-muted)]">
                    JPG, PNG, WebP · Max {AUTHOR_MAX_UPLOAD_BYTES.toLocaleString()} bytes (20 MB).
                  </p>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[var(--ds-text)]">
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  className="size-4 accent-[var(--ds-navy)]"
                  checked={showPublic}
                  onChange={(e) => setShowPublic(e.target.checked)}
                />
                <span>Show on Our Authors</span>
              </label>

              <Input
                label="Note"
                disabled={isReadOnly}
                value={authorNote}
                onChange={(e) => setAuthorNote(e.target.value)}
                placeholder="Optional note..."
              />
            </div>

            <div className="space-y-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--ds-text)]">Crop preview</span>
                <div className="flex gap-1.5">
                  {(['1:1', '4:5'] as const).map((ratio) => (
                    <Button
                      key={ratio}
                      type="button"
                      size="sm"
                      disabled={isReadOnly}
                      variant={crop.aspectRatio === ratio ? 'primary' : 'secondary'}
                      onClick={() => setCrop((c) => ({ ...c, aspectRatio: ratio }))}
                    >
                      {ratio}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col items-center gap-3 sm:flex-row">
                <div
                  className={
                    'relative overflow-hidden rounded-[var(--radius-control-lg)] border-2 border-[var(--ds-navy)] bg-[var(--ds-surface)] shrink-0 ' +
                    (crop.aspectRatio === '1:1' ? 'size-32' : 'h-36 w-28')
                  }
                >
                  {photoAction === 'remove_photo' ? (
                    <div className="flex size-full flex-col items-center justify-center text-[11px] text-[var(--ds-text-muted)]">
                      <UserCircle2 className="size-8 opacity-50" />
                      <span>Removed</span>
                    </div>
                  ) : photoDataUrl || author.photo ? (
                    <img
                      src={photoDataUrl || author.photo}
                      alt="Author portrait crop preview"
                      className="size-full object-cover transition-transform"
                      style={{
                        transform: `scale(${crop.zoom}) translate(${crop.offsetX}%, ${crop.offsetY}%)`,
                      }}
                    />
                  ) : (
                    <div className="flex size-full flex-col items-center justify-center px-2 text-center text-[11px] text-[var(--ds-text-muted)]">
                      <UserCircle2 className="size-8 text-[var(--ds-navy)] opacity-60" />
                      <span>Optional photo</span>
                    </div>
                  )}
                </div>

                <div className="w-full space-y-2 text-[12px]">
                  <label className="block">
                    <span className="flex justify-between text-[var(--ds-slate)]">
                      <span>Zoom</span>
                      <span className="tabular-nums">{crop.zoom.toFixed(2)}x</span>
                    </span>
                    <input
                      type="range"
                      disabled={isReadOnly}
                      min={1}
                      max={2.4}
                      step={0.05}
                      value={crop.zoom}
                      onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))}
                      className="w-full accent-[var(--ds-navy)]"
                    />
                  </label>
                  <label className="block">
                    <span className="flex justify-between text-[var(--ds-slate)]">
                      <span>Horizontal</span>
                      <span className="tabular-nums">{crop.offsetX}%</span>
                    </span>
                    <input
                      type="range"
                      disabled={isReadOnly}
                      min={-30}
                      max={30}
                      step={1}
                      value={crop.offsetX}
                      onChange={(e) => setCrop((c) => ({ ...c, offsetX: Number(e.target.value) }))}
                      className="w-full accent-[var(--ds-navy)]"
                    />
                  </label>
                  <label className="block">
                    <span className="flex justify-between text-[var(--ds-slate)]">
                      <span>Vertical</span>
                      <span className="tabular-nums">{crop.offsetY}%</span>
                    </span>
                    <input
                      type="range"
                      disabled={isReadOnly}
                      min={-30}
                      max={30}
                      step={1}
                      value={crop.offsetY}
                      onChange={(e) => setCrop((c) => ({ ...c, offsetY: Number(e.target.value) }))}
                      className="w-full accent-[var(--ds-navy)]"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={isReadOnly}>
              Submit update
            </Button>
          </div>
        </form>
      </Section>

      <Section title="History" icon={<History className="size-4" aria-hidden="true" />}>
        {authorHistory.length === 0 ? (
          <p className="text-[12px] text-[var(--ds-text-muted)]">No profile history yet.</p>
        ) : (
          <ol className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
            {authorHistory.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-[12px]"
              >
                <div>
                  <strong className="text-[var(--ds-text)]">{h.actor}</strong> ·{' '}
                  <span className="text-[var(--ds-slate)]">{h.summary}</span>
                </div>
                <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                  {new Date(h.at).toLocaleDateString()}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}
