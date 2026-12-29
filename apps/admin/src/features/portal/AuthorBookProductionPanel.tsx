import {isPdfCover} from '../../domain/privatePreview.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  ImagePlus,
  MessageSquare,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import type { OpsState } from '../books/distributionModel';
import {
  COVER_SLOT_IDS,
  COVER_SLOT_LABELS,
  DRAFT_PART_STATUS_LABELS,
  ISBN_STATUS_LABELS,
  MAX_AUTHOR_COVER_REF_BYTES,
  PLATFORM_DEFINITIONS,
  ensureEditionIsbnRecord,
  validateAuthorCoverReferenceImage,
  validatePlatformUrl,
} from '../projects/bookProductionModel';
import type {
  AuthorCoverReferenceImage,
  BookDraftPart,
  BookProductionState,
  CoverSampleSlot,
  CoverSlotId,
  EditionIsbnRecord,
} from '../projects/bookProductionModel';
import {
  getPreviewBookProduction,
  pushPreviewNotification,
  subscribePreviewProduction,
  updatePreviewCoverState,
  updatePreviewDraftParts,
} from '../projects/bookProductionPreviewStore';
import { compressCoverReferenceImage, readFileAsDataUrl } from '../projects/imageCompression';
import type { Project } from '../projects/projectModel';
import { Button, Dialog, Section, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

export type AuthorProductionFocus = 'draft' | 'cover' | 'isbn' | 'publishing' | null;

type Props = {
  project: Project;
  ops: OpsState;
  connected: boolean;
  isAdminPreview?: boolean;
  publishingApi?: PublishingOperationsAdapter;
  focusSection?: AuthorProductionFocus;
  embeddedSingleSection?: AuthorProductionFocus;
  coverMode?: 'brief' | 'design' | 'both';
  onChanged?: () => void;
};

type FileViewerState = {
  title: string;
  url: string;
  kind: 'pdf' | 'image';
  fileName: string;
  revokeOnClose?: boolean;
} | null;

function draftTone(status: BookDraftPart['status']): StatusTone {
  if (status === 'approved') return 'success';
  if (status === 'changes_requested') return 'warning';
  if (status === 'awaiting_approval') return 'info';
  return 'neutral';
}

function isbnTone(status: EditionIsbnRecord['status']): StatusTone {
  if (status === 'isbn_received') return 'success';
  if (status === 'awaiting_allotment') return 'info';
  return 'neutral';
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export default function AuthorBookProductionPanel({
  project,
  ops,
  connected,
  isAdminPreview = false,
  publishingApi,
  focusSection = null,
  embeddedSingleSection = null,
  coverMode = 'both',
  onChanged,
}: Props) {
  const isConnected = Boolean(connected && publishingApi?.configured);
  const readOnlyAdminPreview = isConnected && isAdminPreview;

  const [state, setState] = useState<BookProductionState>(() =>
    getPreviewBookProduction(project, ops),
  );
  const [loading, setLoading] = useState(isConnected);
  const [busyKey, setBusyKey] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Draft part rejection form state
  const [rejectingPartId, setRejectingPartId] = useState<string | null>(null);
  const [rejectFeedback, setRejectFeedback] = useState('');

  // Cover preferences form state
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [concept, setConcept] = useState('');
  const [style, setStyle] = useState('');
  const [colors, setColors] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [backCoverBlurb, setBackCoverBlurb] = useState('');
  const [authorBio, setAuthorBio] = useState('');
  const [refImages, setRefImages] = useState<AuthorCoverReferenceImage[]>([]);
  const [oversizedFile, setOversizedFile] = useState<File | null>(null);
  const [refError, setRefError] = useState('');

  // Cover sample selection state
  const [coverChangeOpen, setCoverChangeOpen] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<CoverSlotId | null>(null);
  const [coverFeedback, setCoverFeedback] = useState('');
  const [sampleBlobUrls, setSampleBlobUrls] = useState<Record<string, string>>({});

  // Lightbox / PDF preview modal (no window.open)
  const [viewer, setViewer] = useState<FileViewerState>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pauseRefresh = useRef(false);
  pauseRefresh.current = Boolean(busyKey || prefsOpen || rejectingPartId || coverFeedback !== (state.cover.authorFeedback || ''));

  // Sync production state
  useEffect(() => {
    let cancelled = false;
    if (isConnected && publishingApi) {
      setLoading(true);
      const refresh = (initial = false) => {
        if (!initial && (pauseRefresh.current || document.visibilityState === 'hidden')) return;
        void publishingApi.getProduction(project.id).then((remote) => {
          if (cancelled) return;
          setState(previous => previous.projectId === remote.projectId && previous.revision >= remote.revision && !initial ? previous : remote);
          setLoading(false);
        }).catch((err) => {
          if (cancelled) return;
          if (initial) setError(err instanceof Error ? err.message : 'Unable to load book review details.');
          setLoading(false);
        });
      };
      refresh(true);
      const refreshVisible = () => refresh();
      const timer = window.setInterval(refreshVisible, 20000);
      window.addEventListener('focus', refreshVisible);
      return () => {
        cancelled = true;
        window.clearInterval(timer);
        window.removeEventListener('focus', refreshVisible);
      };
    }

    const syncLocal = () => setState(getPreviewBookProduction(project, ops));
    syncLocal();
    setLoading(false);
    return subscribePreviewProduction(syncLocal);
  }, [isConnected, publishingApi, project, ops]);

  // Hydrate editable preference fields & selected cover option whenever state loads
  useEffect(() => {
    const prefs = state.cover.preferences;
    setConcept(prefs.concept || '');
    setStyle(prefs.style || '');
    setColors(prefs.colors || '');
    setSuggestions(prefs.suggestions || '');
    setBackCoverBlurb(prefs.backCoverBlurb || '');
    setAuthorBio(prefs.authorBio || '');
    setRefImages(prefs.referenceImages || []);
    setSelectedSlot(
      state.cover.selectedSlot ??
        COVER_SLOT_IDS.find((slot) => Boolean(state.cover.samples[slot]?.fileId || state.cover.samples[slot]?.previewUrl)) ??
        null,
    );
    setCoverFeedback(state.cover.authorFeedback || '');
  }, [state.projectId, state.revision]);

  // Keep forms mounted so reviewing another section preserves unfinished feedback.
  const [section, setSection] = useState<AuthorProductionFocus>(focusSection);
  const sectionNav = useRef<HTMLElement>(null);
  useEffect(() => { setSection(focusSection); }, [focusSection]);

  // Smooth scroll when notification jumps to a specific section
  useEffect(() => {
    if (!focusSection || section !== focusSection) return;
    const el = document.getElementById(`author-section-${focusSection}`);
    if (el) {
      el.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }, [focusSection, section]);

  // Fetch approved blob previews for cover samples in connected mode
  useEffect(() => {
    if (!isConnected || !publishingApi) return;
    let cancelled = false;
    const created: string[] = [];

    const loadSamples = async () => {
      const nextMap: Record<string, string> = {};
      for (const slot of COVER_SLOT_IDS) {
        const sample = state.cover.samples[slot];
        if (!sample?.fileId) continue;
        try {
          const blob = await publishingApi.readApprovedFile(project.id, sample.fileId);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          created.push(url);
          nextMap[slot] = url;
        } catch {
          // Ignore individual preview errors; download/open still provides fallback
        }
      }
      if (!cancelled) setSampleBlobUrls(nextMap);
    };

    void loadSamples();
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [
    isConnected,
    publishingApi,
    project.id,
    state.cover.samples.option_1?.fileId,
    state.cover.samples.option_2?.fileId,
    state.cover.samples.option_3?.fileId,
  ]);

  // Cleanup viewer blob URL on unmount or close
  const closeViewer = () => {
    if (viewer?.revokeOnClose && viewer.url.startsWith('blob:')) {
      URL.revokeObjectURL(viewer.url);
    }
    setViewer(null);
  };

  const visibleDraftParts = useMemo(
    () =>
      state.draftParts.filter(
        (part) =>
          part.status === 'awaiting_approval' ||
          part.status === 'approved' ||
          part.status === 'changes_requested' ||
          (part.status === 'approval_needed_again' && Boolean(part.fileName)),
      ),
    [state.draftParts],
  );

  const availableSamples = useMemo(
    () =>
      COVER_SLOT_IDS.map((slot) => state.cover.samples[slot]).filter(
        (sample): sample is CoverSampleSlot =>
          Boolean(sample && (sample.fileId || sample.previewUrl || sample.fileName)),
      ),
    [state.cover.samples],
  );

  const canRespondToCover =
    state.cover.approvalStatus === 'awaiting_selection' ||
    state.cover.approvalStatus === 'concept_selected';

  const editionIsbns = useMemo(
    () =>
      project.editions.map((edition) => ({
        edition,
        record: ensureEditionIsbnRecord(state.isbnByEdition, edition, project.publishedDemo),
      })),
    [project.editions, project.publishedDemo, state.isbnByEdition],
  );

  const publicStoreLinks = useMemo(
    () =>
      PLATFORM_DEFINITIONS.map((def) => ({
        def,
        record: state.publishing.platformLinks[def.key],
      })).filter(({ def, record }) => {
        if (!record?.url) return false;
        return validatePlatformUrl(def.key, record.url).valid;
      }),
    [state.publishing.platformLinks],
  );

  async function openPrivateFile(opts: {
    fileId?: string | null;
    previewUrl?: string | null;
    fileName: string;
    title: string;
    kind: 'pdf' | 'image';
  }) {
    setError('');
    if (isConnected && publishingApi && opts.fileId) {
      setBusyKey(`open:${opts.fileId}`);
      try {
        const blob = await publishingApi.readApprovedFile(project.id, opts.fileId);
        const url = URL.createObjectURL(blob);
        setViewer({
          title: opts.title,
          url,
          kind: opts.kind,
          fileName: opts.fileName,
          revokeOnClose: true,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to open this file right now.');
      } finally {
        setBusyKey('');
      }
      return;
    }

    if (opts.previewUrl) {
      setViewer({
        title: opts.title,
        url: opts.previewUrl,
        kind: opts.kind,
        fileName: opts.fileName,
      });
      return;
    }

    setNotice(`File "${opts.fileName}" is attached in preview mode.`);
  }

  async function downloadPrivateFile(fileId: string | null | undefined, previewUrl: string | null | undefined, fileName: string) {
    setError('');
    if (isConnected && publishingApi && fileId) {
      setBusyKey(`dl:${fileId}`);
      try {
        await publishingApi.download(project.id, fileId, fileName);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to download this file.');
      } finally {
        setBusyKey('');
      }
      return;
    }
    if (previewUrl) {
      const link = document.createElement('a');
      link.href = previewUrl;
      link.download = fileName;
      link.click();
    }
  }

  async function handleDraftDecision(
    part: BookDraftPart,
    decision: 'approved' | 'changes_requested',
    feedbackText = '',
  ) {
    setError('');
    setNotice('');
    if (readOnlyAdminPreview) {
      setError('Author decisions can only be submitted from the author’s own signed-in account.');
      return;
    }
    const trimmed = feedbackText.trim();
    if (decision === 'changes_requested' && trimmed.length < 5) {
      setError('Please share clear feedback (at least 5 characters) explaining what needs to change.');
      return;
    }

    setBusyKey(`draft:${part.id}`);
    try {
      if (isConnected && publishingApi) {
        const next = await publishingApi.decideDraftPart(project.id, part.id, {
          decision,
          feedback: trimmed,
          version: part.version,
          fileId: part.fileId,
        });
        setState(next);
      } else {
        const at = new Date().toISOString();
        const nextParts: BookDraftPart[] = state.draftParts.map((item) =>
          item.id === part.id
            ? {
                ...item,
                status: decision,
                feedback: decision === 'changes_requested' ? trimmed : '',
                respondedAt: at,
                updatedAt: at,
              }
            : item,
        );
        const saved = updatePreviewDraftParts(project, ops, undefined, nextParts);
        setState(saved);
        pushPreviewNotification({
          dedupeKey: `${decision === 'approved' ? 'draft_approved' : 'draft_changes_requested'}:${project.id}:${part.id}:v${part.version}`,
          eventType: decision === 'approved' ? 'draft_approved' : 'draft_changes_requested',
          recipientRole: 'admin',
          projectId: project.id,
          authorId: project.authorId,
          bookTitle: project.title,
          targetStage: 'draft',
          targetItemId: part.id,
          title:
            decision === 'approved'
              ? `${part.label} approved by author`
              : `Changes requested on ${part.label}`,
          message:
            decision === 'approved'
              ? `Author approved ${part.label} (${part.pageRange}) for "${project.title}".`
              : `Author requested changes on ${part.label} for "${project.title}": "${trimmed}"`,
        });
      }
      setRejectingPartId(null);
      setRejectFeedback('');
      setNotice(
        decision === 'approved'
          ? `Thank you — ${part.label} has been marked as approved.`
          : `Your requested changes for ${part.label} have been sent to the publishing team.`,
      );
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your response.');
    } finally {
      setBusyKey('');
    }
  }

  async function addReferenceImageFile(file: File) {
    setRefError('');
    setOversizedFile(null);
    const check = validateAuthorCoverReferenceImage(file.name, file.size, file.type);
    if (!check.valid) {
      setRefError(check.error ?? 'Reference image must be JPG, PNG, or WebP under 200 KB.');
      if (file.size > MAX_AUTHOR_COVER_REF_BYTES && file.type.startsWith('image/')) {
        setOversizedFile(file);
      }
      return;
    }

    if (refImages.length >= 6) {
      setRefError('You can attach up to 6 reference images.');
      return;
    }

    setBusyKey('ref-upload');
    try {
      const previewUrl = await readFileAsDataUrl(file);
      let fileId: string | null = null;
      if (isConnected && publishingApi) {
        const reserved = await publishingApi.reserve(
          project.id,
          file,
          'cover_reference_image',
          crypto.randomUUID(),
        );
        const uploaded = await publishingApi.upload(project.id, reserved, file, () => undefined);
        fileId = uploaded.id;
      }

      const item: AuthorCoverReferenceImage = {
        id: fileId ?? `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileId,
        fileName: file.name,
        sizeBytes: file.size,
        mimeType: file.type,
        previewUrl,
        uploadedAt: new Date().toISOString(),
      };
      setRefImages((prev) => [...prev, item]);
      setNotice(`Added reference image "${file.name}" (${Math.round(file.size / 1024)} KB). Click Save preferences to share it.`);
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'Unable to attach reference image.');
    } finally {
      setBusyKey('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleCompressOversized() {
    if (!oversizedFile) return;
    setRefError('');
    setBusyKey('ref-compress');
    try {
      const compressed = await compressCoverReferenceImage(oversizedFile);
      const check = validateAuthorCoverReferenceImage(
        compressed.name,
        compressed.size,
        compressed.type,
      );
      if (!check.valid) {
        setRefError(check.error ?? 'Could not compress image under 200 KB.');
        return;
      }
      setOversizedFile(null);
      await addReferenceImageFile(compressed);
    } catch (err) {
      setRefError(
        err instanceof Error
          ? err.message
          : 'Could not compress this image under 200 KB. Please choose a smaller image.',
      );
    } finally {
      setBusyKey('');
    }
  }

  async function handleSaveCoverPreferences() {
    setError('');
    setNotice('');
    if (readOnlyAdminPreview) {
      setError('Cover preferences can only be submitted from the author’s own signed-in account.');
      return;
    }

    setBusyKey('cover-prefs');
    try {
      if (isConnected && publishingApi) {
        const next = await publishingApi.updateCover(project.id, {
          action: 'save_preferences',
          concept: concept.trim(),
          style: style.trim(),
          colors: colors.trim(),
          suggestions: suggestions.trim(),
          backCoverBlurb: backCoverBlurb.trim(),
          authorBio: authorBio.trim(),
          referenceFileIds: refImages.map((img) => img.fileId).filter(Boolean),
        });
        setState(next);
      } else {
        const nextCover = {
          ...state.cover,
          preferences: {
            concept: concept.trim(),
            style: style.trim(),
            colors: colors.trim(),
            suggestions: suggestions.trim(),
            backCoverBlurb: backCoverBlurb.trim(),
            authorBio: authorBio.trim(),
            referenceImages: refImages,
            updatedAt: new Date().toISOString(),
          },
        };
        const saved = updatePreviewCoverState(project, ops, undefined, nextCover);
        setState(saved);
      }
      setNotice('Your cover preferences have been saved and shared with the publishing team.');
      setPrefsOpen(false);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your cover preferences.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleCoverResponse(responseAction: 'select_concept' | 'approve' | 'request_changes') {
    setError('');
    setNotice('');
    if (readOnlyAdminPreview) {
      setError('Cover selections and approvals can only be submitted from the author’s own signed-in account.');
      return;
    }
    if (!selectedSlot) {
      setError('Please select one of the cover options first.');
      return;
    }
    const feedback = coverFeedback.trim();
    if (responseAction === 'request_changes' && feedback.length < 5) {
      setError('Please describe the changes you would like on the cover (at least 5 characters).');
      return;
    }

    setBusyKey(`cover:${responseAction}`);
    try {
      if (isConnected && publishingApi) {
        const next = await publishingApi.updateCover(project.id, {
          action: 'author_response',
          responseAction,
          selectedSlot,
          fileId: state.cover.samples[selectedSlot]?.fileId,
          version: state.cover.samples[selectedSlot]?.version,
          feedback,
        });
        setState(next);
      } else {
        const at = new Date().toISOString();
        const chosen = state.cover.samples[selectedSlot];
        const nextStatus =
          responseAction === 'approve'
            ? 'approved'
            : responseAction === 'request_changes'
              ? 'changes_requested'
              : 'concept_selected';
        const nextCover = {
          ...state.cover,
          selectedSlot,
          authorFeedback: feedback,
          approvalStatus: nextStatus as BookProductionState['cover']['approvalStatus'],
          approvedSlot: responseAction === 'approve' ? selectedSlot : null,
          approvedFileId: responseAction === 'approve' ? chosen?.fileId ?? null : null,
          approvedVersion: responseAction === 'approve' ? chosen?.version ?? 1 : null,
          respondedAt: at,
        };
        const saved = updatePreviewCoverState(project, ops, undefined, nextCover);
        setState(saved);
        pushPreviewNotification({
          dedupeKey: `${responseAction === 'approve' ? 'cover_approved' : 'cover_selected'}:${project.id}:${selectedSlot}:v${chosen?.version ?? 1}:${responseAction}`,
          eventType: responseAction === 'approve' ? 'cover_approved' : 'cover_selected',
          recipientRole: 'admin',
          projectId: project.id,
          authorId: project.authorId,
          bookTitle: project.title,
          targetStage: 'cover',
          targetItemId: selectedSlot,
          title:
            responseAction === 'approve'
              ? 'Book cover approved by author'
              : responseAction === 'request_changes'
                ? 'Author requested cover changes'
                : 'Author selected a preferred cover option',
          message:
            responseAction === 'approve'
              ? `Author gave final approval for ${COVER_SLOT_LABELS[selectedSlot]} on "${project.title}".`
              : responseAction === 'request_changes'
                ? `Author requested changes on ${COVER_SLOT_LABELS[selectedSlot]} for "${project.title}": "${feedback}"`
                : `Author prefers ${COVER_SLOT_LABELS[selectedSlot]} for "${project.title}"${feedback ? `: "${feedback}"` : '.'}`,
        });
      }

      setCoverChangeOpen(false);
      setNotice(
        responseAction === 'approve'
          ? `Final approval recorded for ${COVER_SLOT_LABELS[selectedSlot]}.`
          : responseAction === 'request_changes'
            ? `Your cover revision notes have been sent to the publishing team.`
            : `We have shared that you prefer ${COVER_SLOT_LABELS[selectedSlot]}. Final artwork approval is still open until you approve the final cover.`,
      );
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your cover response.');
    } finally {
      setBusyKey('');
    }
  }

  const sections = [
    { id: 'draft', label: 'Interior' },
    { id: 'cover', label: 'Cover' },
    { id: 'isbn', label: 'ISBN' },
    { id: 'publishing', label: 'Listings' },
  ] as const;
  const available = sections.filter(item => item.id !== 'publishing' || publicStoreLinks.length > 0);
  const current = Math.max(0, available.findIndex(item => item.id === section));
  const show = (id: AuthorProductionFocus) =>
    embeddedSingleSection ? id === embeddedSingleSection : isAdminPreview || available[current]?.id === id;
  function visit(index: number) {
    const item = available[index];
    if (!item || busyKey) return;
    setSection(item.id);
    requestAnimationFrame(() => sectionNav.current?.querySelector<HTMLButtonElement>('[aria-current="step"]')?.focus());
  }
  return (
    <div className="space-y-5">
      {!isAdminPreview && !embeddedSingleSection && <nav ref={sectionNav} aria-label="Production sections" className="flex flex-wrap gap-2">
        {available.map((item,index) => (
          <Button key={item.id} type="button" disabled={Boolean(busyKey)}
            variant={current === index ? 'primary' : 'secondary'} className="min-h-11"
            aria-current={current === index ? 'step' : undefined}
            onClick={() => visit(index)}>{item.label}</Button>
        ))}
      </nav>}
      {readOnlyAdminPreview && (
        <div
          role="status"
          className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-4 py-3 text-[13px] text-[var(--ds-slate)]"
        >
          Viewing in administrator preview. In live mode, draft and cover approvals can only be submitted by the signed-in author.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] font-medium text-[var(--ds-danger-text)]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-[var(--radius-control-lg)] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] px-4 py-3 text-[13px] font-medium text-[var(--ds-success-text)]"
        >
          {notice}
        </div>
      )}

      {/* 1. BOOK DRAFT — PART-WISE REVIEW */}
      <div hidden={!show('draft')} id="author-section-draft">
        <Section
          title="Book draft review"

        >
          {loading ? (
            <p className="text-[13px] text-[var(--ds-text-muted)]">Loading book drafts…</p>
          ) : visibleDraftParts.length === 0 ? (
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              No proofs are available to review.
            </p>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {visibleDraftParts.map((part) => {
                const isRejecting = rejectingPartId === part.id;
                const isBusy = busyKey === `draft:${part.id}`;
                const history = part.history.filter(entry =>
                  entry.status === 'awaiting_approval' || entry.status === 'approved' || entry.status === 'changes_requested' ||
                  entry.status === 'approval_needed_again',
                );
                return (
                  <div key={part.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-[15px] text-[var(--ds-text)]">
                            {part.label}
                          </strong>
                          <span className="text-[13px] text-[var(--ds-text-muted)]">
                            ({part.pageRange})
                          </span>
                          <Status
                            tone={draftTone(part.status)}
                            label={DRAFT_PART_STATUS_LABELS[part.status]}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--ds-text-muted)]">
                          <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>{part.fileName || 'Formatted draft PDF'}</span>
                          {part.version > 0 && <span>· Version {part.version}</span>}
                          {part.sentAt && <span>· Sent {formatDate(part.sentAt)}</span>}
                        </div>
                        {part.feedback && (
                          <div className="mt-1.5 rounded-[var(--radius-control)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-3 py-2 text-[13px] text-[var(--ds-warning-text)]">
                            <strong>Your feedback</strong>
                            {part.respondedAt ? ` (${formatDate(part.respondedAt)})` : ''}:{' '}
                            {part.feedback}
                          </div>
                        )}
                        {part.status === 'approved' && part.respondedAt && (
                          <p className="text-[12px] text-[var(--ds-success-text)]">
                            Approved on {formatDate(part.respondedAt)}.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Eye className="size-3.5" />}
                          disabled={busyKey === `open:${part.fileId}`}
                          onClick={() =>
                            openPrivateFile({
                              fileId: part.fileId,
                              previewUrl: part.fileUrl,
                              fileName: part.fileName || `${part.label}.pdf`,
                              title: `${part.label} (${part.pageRange})`,
                              kind: 'pdf',
                            })
                          }
                        >
                          Open PDF
                        </Button>

                        {part.status === 'awaiting_approval' && (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={isBusy || readOnlyAdminPreview}
                              loading={isBusy && !isRejecting}
                              leadingIcon={<CheckCircle2 className="size-3.5" />}
                              onClick={() => handleDraftDecision(part, 'approved')}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={isBusy || readOnlyAdminPreview}
                              onClick={() => {
                                setRejectingPartId(isRejecting ? null : part.id);
                                setRejectFeedback('');
                                setError('');
                              }}
                            >
                              Request changes
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {history.length > 0 && <details className="rounded-lg border border-[var(--ds-border-subtle)] px-3 py-2">
                      <summary className="cursor-pointer text-sm font-medium text-[var(--ds-navy)]">Version history</summary>
                      <ul className="mt-2 divide-y divide-[var(--ds-border-subtle)] text-sm">
                        {history.reverse().map((entry, index) => <li key={entry.version + ':' + index}
                          className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <span>Version {entry.version} · {formatDate(entry.at)} · {DRAFT_PART_STATUS_LABELS[entry.status]}</span>
                          {entry.fileId && <Button size="sm" variant="ghost" disabled={busyKey === `open:${entry.fileId}`}
                            onClick={() => void openPrivateFile({ fileId: entry.fileId, previewUrl: null, fileName: entry.fileName, title: `${part.label} · Version ${entry.version}`, kind: 'pdf' })}>
                            Open PDF
                          </Button>}
                        </li>)}
                      </ul>
                    </details>}

                    {isRejecting && (
                      <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3.5 space-y-2.5">
                        <label
                          htmlFor={`draft-feedback-${part.id}`}
                          className="block text-[13px] font-semibold text-[var(--ds-text)]"
                        >
                          What needs to be changed in {part.label}?
                        </label>
                        <textarea
                          id={`draft-feedback-${part.id}`}
                          rows={3}
                          value={rejectFeedback}
                          onChange={(e) => setRejectFeedback(e.target.value)}
                          placeholder="For example: Page 12 has a spelling mistake in the chapter title and paragraph 2 needs spacing."
                          className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setRejectingPartId(null);
                              setRejectFeedback('');
                            }}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={isBusy || rejectFeedback.trim().length < 5}
                            loading={isBusy}
                            onClick={() =>
                              handleDraftDecision(part, 'changes_requested', rejectFeedback)
                            }
                          >
                            Send requested changes
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Section>
      </div>

      {/* 2. BOOK COVER — PREFERENCES & THREE COVER OPTIONS */}
      <div hidden={!show('cover')} id="author-section-cover" className="space-y-4">
        <Section
          title={coverMode === 'brief' ? 'Cover brief & creative preferences' : coverMode === 'design' ? 'Cover design options & approval' : 'Book cover options'}

          action={
            coverMode === 'both' ? (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<ImagePlus className="size-3.5" />}
                onClick={() => setPrefsOpen((prev) => !prev)}
              >
                {prefsOpen ? 'Hide cover preferences' : 'Share cover ideas (optional)'}
              </Button>
            ) : undefined
          }
        >
          {/* Optional Author Cover Preferences */}
          {(prefsOpen || coverMode === 'brief') && coverMode !== 'design' && (
            <div className="mb-5 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4 space-y-4">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--ds-text)]">
                  Your cover ideas &amp; reference images (all optional)
                </h3>
                <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
                  Share reference images, text ideas, both, or leave this blank if you prefer our designers to propose concepts.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--ds-slate)]">
                    Reference images (JPG, PNG, or WebP · max 200 KB each)
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    className="sr-only"
                    aria-label="Upload cover reference image"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void addReferenceImageFile(file);
                    }}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyKey === 'ref-upload' || readOnlyAdminPreview}
                    leadingIcon={<ImagePlus className="size-3.5" />}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Add reference image
                  </Button>
                </div>

                {refError && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] text-[var(--ds-danger-text)]"
                  >
                    <span>{refError}</span>
                    {oversizedFile && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyKey === 'ref-compress'}
                        onClick={handleCompressOversized}
                      >
                        Compress to under 200 KB
                      </Button>
                    )}
                  </div>
                )}

                {refImages.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {refImages.map((img) => (
                      <div
                        key={img.id}
                        className="relative overflow-hidden rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-2"
                      >
                        {img.previewUrl ? (
                          <img
                            src={img.previewUrl}
                            alt={img.fileName}
                            className="h-28 w-full rounded object-cover"
                          />
                        ) : (
                          <div className="flex h-28 items-center justify-center rounded bg-[var(--ds-surface-subtle)] text-[12px] text-[var(--ds-text-muted)]">
                            {img.fileName}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px] text-[var(--ds-text-muted)]">
                          <span className="truncate">
                            {img.fileName} ({Math.max(1, Math.round(img.sizeBytes / 1024))} KB)
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${img.fileName}`}
                            onClick={() =>
                              setRefImages((prev) => prev.filter((item) => item.id !== img.id))
                            }
                            className="rounded p-1 text-[var(--ds-danger-text)] hover:bg-[var(--ds-danger-bg)]"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-[12px] font-semibold text-[var(--ds-slate)]">
                  Cover idea or mood
                  <input
                    type="text"
                    value={concept}
                    onChange={(e) => setConcept(e.target.value)}
                    placeholder="e.g. Minimal sunrise silhouette over open pages"
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)]"
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold text-[var(--ds-slate)]">
                  Preferred style
                  <input
                    type="text"
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    placeholder="e.g. Clean typography, literary, illustrated"
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)]"
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold text-[var(--ds-slate)]">
                  Colour preferences
                  <input
                    type="text"
                    value={colors}
                    onChange={(e) => setColors(e.target.value)}
                    placeholder="e.g. Deep navy, warm gold, soft ivory"
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)]"
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold text-[var(--ds-slate)]">
                  Additional suggestions
                  <input
                    type="text"
                    value={suggestions}
                    onChange={(e) => setSuggestions(e.target.value)}
                    placeholder="Anything else for our cover designer"
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)]"
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold text-[var(--ds-slate)] sm:col-span-2">
                  Back-cover blurb
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={backCoverBlurb}
                    onChange={(e) => setBackCoverBlurb(e.target.value)}
                    placeholder="Short book description for the back cover"
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)]"
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold text-[var(--ds-slate)] sm:col-span-2">
                  Author bio (for back cover)
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={authorBio}
                    onChange={(e) => setAuthorBio(e.target.value)}
                    placeholder="Brief author biography for the back cover"
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)]"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setPrefsOpen(false)}>
                  Skip for now
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={readOnlyAdminPreview}
                  loading={busyKey === 'cover-prefs'}
                  onClick={handleSaveCoverPreferences}
                >
                  Save cover preferences
                </Button>
              </div>
            </div>
          )}

          {/* Available Cover Options */}
          {coverMode !== 'brief' && (availableSamples.length === 0 ? (
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              Your cover design options have not been shared yet. You can share optional cover ideas above anytime while our designer prepares options.
            </p>
          ) : (
            <div className="space-y-4">
              {state.cover.approvalStatus === 'approved' && state.cover.approvedSlot && (
                <div className="flex items-center gap-2 rounded-[var(--radius-control-lg)] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] px-4 py-3 text-[13px] font-medium text-[var(--ds-success-text)]">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>
                    Final cover approved:{' '}
                    <strong>{COVER_SLOT_LABELS[state.cover.approvedSlot]}</strong>
                    {state.cover.respondedAt ? ` on ${formatDate(state.cover.respondedAt)}` : ''}.
                  </span>
                </div>
              )}

              {state.cover.approvalStatus === 'concept_selected' && state.cover.selectedSlot && (
                <div className="flex items-center gap-2 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-navy-tint)] px-4 py-3 text-[13px] text-[var(--ds-navy)]">
                  <Sparkles className="size-4 shrink-0" />
                  <span>
                    Preferred option selected:{' '}
                    <strong>{COVER_SLOT_LABELS[state.cover.selectedSlot]}</strong>. When you are completely happy with the artwork, click{' '}
                    <strong>Approve selected cover</strong> below.
                  </span>
                </div>
              )}

              {state.cover.approvalStatus === 'changes_requested' && (
                <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-4 py-3 text-[13px] text-[var(--ds-warning-text)]">
                  <strong>Revision requested:</strong> {state.cover.authorFeedback}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {availableSamples.map((sample) => {
                  const previewSrc = sampleBlobUrls[sample.slot] || sample.previewUrl || '';
                  const pdfCover = isPdfCover(sample.fileName);
                  const isPicked = selectedSlot === sample.slot;
                  const isApproved = state.cover.approvedSlot === sample.slot;

                  return (
                    <div
                      key={sample.slot}
                      className={cn(
                        'flex flex-col rounded-[var(--radius-panel)] border p-3 transition-colors',
                        isApproved
                          ? 'border-[var(--ds-success-border)] bg-[var(--ds-success-bg)]/30'
                          : isPicked
                            ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)]/30'
                            : 'border-[var(--ds-border)] bg-[var(--ds-surface)]',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (previewSrc) {
                            setViewer({
                              title: `${sample.label} — ${project.title}`,
                              url: previewSrc,
                              kind: pdfCover ? 'pdf' : 'image',
                              fileName: sample.fileName || `${sample.slot}.jpg`,
                            });
                          } else {
                            void openPrivateFile({
                              fileId: sample.fileId,
                              previewUrl: sample.previewUrl,
                              fileName: sample.fileName || `${sample.slot}.jpg`,
                              title: `${sample.label} — ${project.title}`,
                              kind: pdfCover ? 'pdf' : 'image',
                            });
                          }
                        }}
                        className="group relative aspect-[2/3] w-full overflow-hidden rounded-[8px] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)]"
                      >
                        {previewSrc && !pdfCover ? (
                          <img
                            src={previewSrc}
                            alt={sample.label}
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[12px] text-[var(--ds-text-muted)]">
                            <Eye className="size-5" />
                            <span>{sample.fileName || sample.label}</span>
                            <span className="text-[11px] font-semibold text-[var(--ds-navy)]">
                              {pdfCover ? 'Open cover PDF' : 'Click to inspect'}
                            </span>
                          </div>
                        )}
                      </button>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <strong className="text-[14px] text-[var(--ds-text)]">
                          {sample.label}
                        </strong>
                        {isApproved ? (
                          <Status tone="success" label="Approved" />
                        ) : isPicked ? (
                          <Status tone="info" label="Selected" />
                        ) : null}
                      </div>

                      {canRespondToCover && (
                        <Button
                          size="sm"
                          variant={isPicked ? 'primary' : 'secondary'}
                          className="mt-2.5 w-full"
                          leadingIcon={isPicked ? <Check className="size-3.5" /> : undefined}
                          onClick={() => setSelectedSlot(sample.slot)}
                        >
                          {isPicked ? 'Selected option' : `Choose ${sample.label}`}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>

              {canRespondToCover && (
                <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4 space-y-3">
                  {coverChangeOpen && <div className="space-y-2">
                  <label
                    htmlFor="author-cover-feedback"
                    className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ds-text)]"
                  >
                    <MessageSquare className="size-4 text-[var(--ds-navy)]" />
                    Changes for your designer
                  </label>
                  <textarea
                    id="author-cover-feedback"
                    rows={2}
                    value={coverFeedback}
                    onChange={(e) => setCoverFeedback(e.target.value)}
                    placeholder="I like Cover Option 2. Please make the title slightly larger."
                    className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none"
                  />
                  </div>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!selectedSlot || readOnlyAdminPreview}
                      loading={busyKey === 'cover:select_concept'}
                      onClick={() => handleCoverResponse('select_concept')}
                    >
                      Select preferred option
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!selectedSlot || readOnlyAdminPreview}
                      loading={busyKey === 'cover:approve'}
                      leadingIcon={<CheckCircle2 className="size-4" />}
                      onClick={() => handleCoverResponse('approve')}
                    >
                      Approve selected cover
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!selectedSlot || readOnlyAdminPreview}
                      loading={busyKey === 'cover:request_changes'}
                      onClick={() => coverChangeOpen ? void handleCoverResponse('request_changes') : setCoverChangeOpen(true)}
                    >
                      {coverChangeOpen ? 'Send requested changes' : 'Request changes'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </Section>
      </div>

      {/* 3. ISBN & OFFICIAL ALLOTMENT LETTER */}
      <div hidden={!show('isbn')} id="author-section-isbn">
        <Section
          title="ISBN & official allotment letter"

        >
          {editionIsbns.length === 0 ? (
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              Edition and ISBN details will appear once your book formats are set up.
            </p>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {editionIsbns.map(({ edition, record }) => (
                <div
                  key={edition.id}
                  className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[14px] text-[var(--ds-text)]">
                        {edition.format} · {edition.language}
                      </strong>
                      <Status
                        tone={isbnTone(record.status)}
                        label={ISBN_STATUS_LABELS[record.status]}
                      />
                    </div>
                    {record.status === 'isbn_received' && record.isbnNumber ? (
                      <p className="text-[13px] font-semibold tracking-wide text-[var(--ds-text)]">
                        ISBN-13: <span className="font-mono">{record.isbnNumber}</span>
                        {record.allotmentUploadedAt ? (
                          <span className="ml-2 font-sans text-[12px] font-normal text-[var(--ds-text-muted)]">
                            · Received {formatDate(record.allotmentUploadedAt)}
                          </span>
                        ) : null}
                      </p>
                    ) : record.status === 'awaiting_allotment' ? (
                      <p className="text-[12px] text-[var(--ds-text-muted)]">
                        Applied on {formatDate(record.applicationDate) || 'record'}
                        {record.applicationRef ? ` · Ref: ${record.applicationRef}` : ''}
                      </p>
                    ) : (
                      <p className="text-[12px] text-[var(--ds-text-muted)]">
                        {record.status === 'not_required'
                          ? 'No ISBN is required for this format.'
                          : 'Your publishing team will apply for your ISBN and update this status.'}
                      </p>
                    )}
                  </div>

                  {record.status === 'isbn_received' &&
                    (record.allotmentFileId || record.allotmentPreviewUrl || record.allotmentFileName) && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Eye className="size-3.5" />}
                          onClick={() =>
                            openPrivateFile({
                              fileId: record.allotmentFileId,
                              previewUrl: record.allotmentPreviewUrl,
                              fileName: record.allotmentFileName || 'ISBN-Allotment-Letter.pdf',
                              title: `ISBN Allotment Letter — ${edition.format}`,
                              kind: (record.allotmentFileName || '').toLowerCase().endsWith('.pdf')
                                ? 'pdf'
                                : 'image',
                            })
                          }
                        >
                          Preview letter
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          leadingIcon={<Download className="size-3.5" />}
                          disabled={busyKey === `dl:${record.allotmentFileId}`}
                          onClick={() =>
                            downloadPrivateFile(
                              record.allotmentFileId,
                              record.allotmentPreviewUrl,
                              record.allotmentFileName || 'ISBN-Allotment-Letter.pdf',
                            )
                          }
                        >
                          Download letter
                        </Button>
                      </div>
                    )}
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      {/* 4. ONLINE AVAILABILITY (PUBLIC STORE LINKS ONLY) */}
      {publicStoreLinks.length > 0 && (
        <div hidden={!show('publishing')} id="author-section-publishing">
          <Section
            title="Where readers can buy your book"

          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {publicStoreLinks.map(({ def, record }) => (
                <a
                  key={def.key}
                  href={record.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3 text-[13px] font-semibold text-[var(--ds-text)] transition-colors hover:bg-[var(--ds-surface-hover)]"
                >
                  <span>{def.label}</span>
                  <span className="inline-flex items-center gap-1 text-[12px] text-[var(--ds-navy)]">
                    Open store link
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </span>
                </a>
              ))}
            </div>
          </Section>
        </div>
      )}

      {!isAdminPreview && !embeddedSingleSection && <div className="flex flex-wrap justify-between gap-2">
        {current > 0 && <Button type="button" variant="ghost" disabled={Boolean(busyKey)}
          onClick={() => visit(current - 1)}>← {available[current - 1]?.label}</Button>}
        {current + 1 < available.length && <Button type="button" variant="secondary" className="ml-auto min-h-11"
          disabled={Boolean(busyKey)} onClick={() => visit(current + 1)}>Next · {available[current + 1]?.label} →</Button>}
      </div>}

      {/* Built-in File / Image Viewer Dialog */}
      <Dialog
        open={Boolean(viewer)}
        onOpenChange={(open) => {
          if (!open) closeViewer();
        }}
        maxWidth="lg"
        title={viewer?.title ?? 'Preview'}
        description={viewer?.fileName}
        footer={
          <>
            {viewer && (
              <a
                href={viewer.url}
                download={viewer.fileName}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]"
              >
                <Download className="size-3.5" />
                Download
              </a>
            )}
            <Button variant="primary" leadingIcon={<X className="size-3.5" />} onClick={closeViewer}>
              Close
            </Button>
          </>
        }
      >
        {viewer && (
          <div className="max-h-[70vh] overflow-auto rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2">
            {viewer.kind === 'image' ? (
              <img
                src={viewer.url}
                alt={viewer.title}
                className="mx-auto max-h-[65vh] w-auto rounded object-contain"
              />
            ) : (
              <>
                <p className="mb-2 text-sm text-[var(--ds-text-muted)]">
                  If the preview is blank, use Download to read the PDF.
                </p>
                <iframe
                  src={viewer.url}
                  title={viewer.title}
                  className="h-[65vh] w-full rounded bg-white"
                />
              </>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
