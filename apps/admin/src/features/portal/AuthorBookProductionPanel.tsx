import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  ImagePlus,
  Phone,
  Trash2,
  Upload,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import type { OpsState } from '../books/distributionModel';
import {
  AUTHOR_COPIES_TRACKER_LABELS,
  COVER_SLOT_IDS,
  COVER_SLOT_LABELS,
  ISBN_TRACKER_LABELS,
  PLATFORM_DEFINITIONS,
  PUBLISHING_COORDINATOR_PHONE,
  PUBLISHING_COORDINATOR_TEL_HREF,
  PUBLISHING_COORDINATOR_WHATSAPP_URL,
  getPrimaryFormattedProof,
  normalizeAuthorCopiesStatus,
  resolveEffectiveIsbnEditions,
  resolveFormattedProofRoundInfo,
  validateAuthorCoverReferenceImage,
  validatePlatformUrl,
} from '../projects/bookProductionModel';
import type {
  AuthorCoverReferenceImage,
  BookDraftPart,
  BookProductionState,
  CoverSampleSlot,
  CoverSlotId,
} from '../projects/bookProductionModel';
import {
  getPreviewBookProduction,
  pushPreviewNotification,
  subscribePreviewProduction,
  updatePreviewCoverState,
  updatePreviewDraftParts,
} from '../projects/bookProductionPreviewStore';
import { readFileAsDataUrl } from '../projects/imageCompression';
import type { Project } from '../projects/projectModel';
import { Button, Status } from '@/design-system';
import { cn } from '@/lib/utils';

export type AuthorProductionFocus =
  | 'cover-idea'
  | 'proof-approval'
  | 'cover-approval'
  | 'isbn'
  | 'author-copies'
  | 'published-links'
  | 'draft'
  | 'cover'
  | 'publishing'
  | null;

type Props = {
  project: Project;
  ops: OpsState;
  connected: boolean;
  isAdminPreview?: boolean;
  publishingApi?: PublishingOperationsAdapter;
  focusSection?: AuthorProductionFocus;
  embeddedSingleSection?: AuthorProductionFocus;
  coverMode?: 'brief' | 'design' | 'both';
  includedAuthorCopies?: number | null;
  onChanged?: () => void;
};

function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso.slice(0, 10);
  return new Date(parsed).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function StepTrackerStrip({
  steps,
  activeIndex,
}: {
  steps: readonly string[];
  activeIndex: number;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {steps.map((label, idx) => {
        const done =
          idx < activeIndex || (activeIndex === steps.length - 1 && idx === activeIndex);
        const current = idx === activeIndex && activeIndex < steps.length - 1;
        return (
          <div
            key={label}
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold',
              done
                ? 'border-[#BBF7D0] bg-[#ECFDF5] text-[#116344]'
                : current
                  ? 'border-[#C7D7F2] bg-[#EEF3FB] text-[#0A2A66]'
                  : 'border-[#E5E9F0] bg-[#F8FAFC] text-[#94A3B8]',
            )}
          >
            <span
              className={cn(
                'grid size-5 shrink-0 place-items-center rounded-full text-[11px]',
                done
                  ? 'bg-[#116344] text-white'
                  : current
                    ? 'bg-[#0A2A66] text-white'
                    : 'bg-[#E2E8F0] text-[#64748B]',
              )}
            >
              {done ? <Check className="size-3" /> : idx + 1}
            </span>
            <span className="truncate">{label}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function AuthorBookProductionPanel({
  project,
  ops,
  connected,
  isAdminPreview = false,
  publishingApi,
  embeddedSingleSection = null,
  coverMode = 'both',
  includedAuthorCopies = null,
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

  // Step 2: Cover Idea (Max 3 boxes + optional idea image)
  const [concept, setConcept] = useState('');
  const [colors, setColors] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [refImages, setRefImages] = useState<AuthorCoverReferenceImage[]>([]);
  const coverImageInputRef = useRef<HTMLInputElement | null>(null);

  // Step 3: Formatted Proof Approval (Single comment box + Upload Correction File up to 20 MB)
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const [proofSuggestions, setProofSuggestions] = useState('');
  const [correctionFile, setCorrectionFile] = useState<File | null>(null);
  const correctionInputRef = useRef<HTMLInputElement | null>(null);

  // Step 4: Cover Approval (Mandatory 1-of-3 selection & approval)
  const [selectedSlot, setSelectedSlot] = useState<CoverSlotId | null>(null);

  const pauseRefresh = useRef(false);
  pauseRefresh.current = Boolean(busyKey || suggestionOpen);

  useEffect(() => {
    let cancelled = false;
    if (isConnected && publishingApi) {
      setLoading(true);
      const refresh = (initial = false) => {
        if (!initial && (pauseRefresh.current || document.visibilityState === 'hidden')) return;
        void publishingApi
          .getProduction(project.id)
          .then((remote) => {
            if (cancelled) return;
            setState((prev) =>
              prev.projectId === remote.projectId && prev.revision >= remote.revision && !initial
                ? prev
                : remote,
            );
            setLoading(false);
          })
          .catch((err) => {
            if (cancelled) return;
            if (initial) {
              setError(err instanceof Error ? err.message : 'Unable to load project data.');
            }
            setLoading(false);
          });
      };
      refresh(true);
      const onVisible = () => refresh(false);
      const timer = window.setInterval(onVisible, 20000);
      window.addEventListener('focus', onVisible);
      return () => {
        cancelled = true;
        window.clearInterval(timer);
        window.removeEventListener('focus', onVisible);
      };
    }
    const syncLocal = () => setState(getPreviewBookProduction(project, ops));
    syncLocal();
    setLoading(false);
    return subscribePreviewProduction(syncLocal);
  }, [isConnected, publishingApi, project, ops]);

  useEffect(() => {
    const prefs = state.cover.preferences;
    setConcept(prefs.concept || '');
    setColors(prefs.colors || '');
    setSuggestions(prefs.suggestions || '');
    setRefImages(prefs.referenceImages || []);
    setSelectedSlot(
      state.cover.approvedSlot ??
        state.cover.selectedSlot ??
        COVER_SLOT_IDS.find((slot) =>
          Boolean(
            state.cover.samples[slot]?.fileId ||
              state.cover.samples[slot]?.previewUrl ||
              state.cover.samples[slot]?.fileName,
          ),
        ) ??
        null,
    );
  }, [state.projectId, state.revision]);

  async function downloadFile(
    fileId: string | null | undefined,
    fallbackUrl: string | null | undefined,
    fileName: string,
  ) {
    setError('');
    if (isConnected && publishingApi && fileId) {
      setBusyKey(`dl:${fileId}`);
      try {
        await publishingApi.download(project.id, fileId, fileName);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to download file.');
      } finally {
        setBusyKey('');
      }
      return;
    }
    if (fallbackUrl) {
      const a = document.createElement('a');
      a.href = fallbackUrl;
      a.download = fileName;
      a.click();
      return;
    }
    const blob = new Blob([`${project.title} — ${fileName}`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleAddIdeaImage(file: File) {
    setError('');
    const check = validateAuthorCoverReferenceImage(file.name, file.size, file.type);
    if (!check.valid) {
      setError(check.error ?? 'Choose a JPG, PNG, or WebP image up to 5 MB.');
      return;
    }
    setBusyKey('idea-img');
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
      setRefImages((prev) => [
        ...prev.slice(0, 3),
        {
          id: fileId ?? `ref-${Date.now()}`,
          fileId,
          fileName: file.name,
          sizeBytes: file.size,
          mimeType: file.type,
          previewUrl,
          uploadedAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload cover idea image.');
    } finally {
      setBusyKey('');
      if (coverImageInputRef.current) coverImageInputRef.current.value = '';
    }
  }

  async function handleSaveCoverIdea() {
    setError('');
    setNotice('');
    if (readOnlyAdminPreview) return;
    if (!concept.trim() && !colors.trim() && !suggestions.trim() && refImages.length === 0) {
      setError('Describe your cover idea or upload an idea image first.');
      return;
    }
    setBusyKey('save-idea');
    try {
      if (isConnected && publishingApi) {
        const next = await publishingApi.updateCover(project.id, {
          action: 'save_preferences',
          concept: concept.trim(),
          colors: colors.trim(),
          suggestions: suggestions.trim(),
          referenceFileIds: refImages.map((img) => img.fileId).filter(Boolean),
        });
        setState(next);
      } else {
        const saved = updatePreviewCoverState(project, ops, undefined, {
          ...state.cover,
          preferences: {
            ...state.cover.preferences,
            concept: concept.trim(),
            colors: colors.trim(),
            suggestions: suggestions.trim(),
            referenceImages: refImages,
            updatedAt: new Date().toISOString(),
          },
        });
        setState(saved);
      }
      setNotice('Cover idea submitted.');
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save cover idea.');
    } finally {
      setBusyKey('');
    }
  }

  const proofPart: BookDraftPart = useMemo(
    () => getPrimaryFormattedProof(state.draftParts, project),
    [state.draftParts, project],
  );
  const roundInfo = useMemo(() => resolveFormattedProofRoundInfo(proofPart), [proofPart]);

  async function handleProofDecision(decision: 'approved' | 'changes_requested') {
    setError('');
    setNotice('');
    if (readOnlyAdminPreview) return;

    if (decision === 'changes_requested') {
      if (roundInfo.isFinalRound) {
        setError(
          'Correction rounds are complete. Please approve or call your coordinator to confirm.',
        );
        return;
      }
      if (proofSuggestions.trim().length < 5 && !correctionFile) {
        setError('Enter your corrections in the comment box or upload a correction file.');
        return;
      }
      if (correctionFile && (!correctionFile.size || correctionFile.size > 20_000_000)) {
        setError('Correction file must be 20 MB or smaller.');
        return;
      }
    }

    setBusyKey(`proof:${decision}`);
    try {
      let correctionFileId: string | null = null;
      if (decision === 'changes_requested' && correctionFile && isConnected && publishingApi) {
        const reserved = await publishingApi.reserve(
          project.id,
          correctionFile,
          'supporting_document',
          crypto.randomUUID(),
        );
        const uploaded = await publishingApi.upload(
          project.id,
          reserved,
          correctionFile,
          () => undefined,
        );
        correctionFileId = uploaded.id;
      }

      if (isConnected && publishingApi) {
        const next = await publishingApi.decideDraftPart(project.id, proofPart.id, {
          decision,
          feedback:
            decision === 'changes_requested'
              ? proofSuggestions.trim() ||
                `Correction file uploaded: ${correctionFile?.name ?? ''}`
              : '',
          version: proofPart.version,
          fileId: proofPart.fileId,
          correctionFileId,
        });
        setState(next);
      } else {
        const at = new Date().toISOString();
        const attemptsUsed = proofPart.correctionAttemptsUsed ?? 0;
        const nextPart: BookDraftPart = {
          ...proofPart,
          status: decision,
          feedback:
            decision === 'changes_requested'
              ? proofSuggestions.trim() || `Correction file: ${correctionFile?.name ?? ''}`
              : '',
          correctionAttemptsUsed:
            decision === 'changes_requested' ? attemptsUsed + 1 : attemptsUsed,
          correctionFileName: correctionFile?.name ?? '',
          respondedAt: at,
          updatedAt: at,
        };
        const saved = updatePreviewDraftParts(project, ops, undefined, [nextPart]);
        setState(saved);
        pushPreviewNotification({
          dedupeKey: `proof_${decision}:${project.id}:v${proofPart.version}`,
          eventType: decision === 'approved' ? 'draft_approved' : 'draft_changes_requested',
          recipientRole: 'admin',
          projectId: project.id,
          authorId: project.authorId,
          bookTitle: project.title,
          targetStage: 'draft',
          targetItemId: proofPart.id,
          title:
            decision === 'approved'
              ? 'Formatted proof approved by author'
              : `Author submitted Round ${roundInfo.currentRound} corrections`,
          message:
            decision === 'approved'
              ? `Author approved formatted manuscript proof for "${project.title}".`
              : `Author sent corrections for "${project.title}".`,
        });
      }

      setSuggestionOpen(false);
      setProofSuggestions('');
      setCorrectionFile(null);
      setNotice(
        decision === 'approved'
          ? 'Manuscript proof marked as Approved.'
          : `Your Round ${roundInfo.currentRound} corrections have been sent.`,
      );
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit your response.');
    } finally {
      setBusyKey('');
    }
  }

  const availableCovers = useMemo(
    () =>
      COVER_SLOT_IDS.map((slot) => state.cover.samples[slot]).filter(
        (s): s is CoverSampleSlot => Boolean(s && (s.fileId || s.previewUrl || s.fileName)),
      ),
    [state.cover.samples],
  );

  async function handleApproveSelectedCover() {
    setError('');
    setNotice('');
    if (readOnlyAdminPreview) return;
    if (!selectedSlot) {
      setError('Select one of the cover files to approve.');
      return;
    }
    const chosen = state.cover.samples[selectedSlot];
    setBusyKey('approve-cover');
    try {
      if (isConnected && publishingApi) {
        const next = await publishingApi.updateCover(project.id, {
          action: 'author_response',
          responseAction: 'approve',
          selectedSlot,
          fileId: chosen?.fileId,
          version: chosen?.version,
          feedback: '',
        });
        setState(next);
      } else {
        const saved = updatePreviewCoverState(project, ops, undefined, {
          ...state.cover,
          selectedSlot,
          approvedSlot: selectedSlot,
          approvedVersion: chosen?.version ?? 1,
          approvalStatus: 'approved',
          respondedAt: new Date().toISOString(),
        });
        setState(saved);
      }
      setNotice(`${COVER_SLOT_LABELS[selectedSlot]} approved.`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve cover.');
    } finally {
      setBusyKey('');
    }
  }

  const editionIsbns = useMemo(
    () => resolveEffectiveIsbnEditions(project, state.isbnByEdition, false),
    [project, state.isbnByEdition],
  );

  // Only show formats that have NOT been disabled/removed by Admin
  const visibleEditionIsbns = useMemo(
    () => editionIsbns.filter(({ record }) => record.status !== 'not_required'),
    [editionIsbns],
  );

  const copiesStatus = normalizeAuthorCopiesStatus(
    state.publishing.authorCopiesDispatch,
    includedAuthorCopies,
  );
  const dispatch = state.publishing.authorCopiesDispatch;

  const liveLinks = useMemo(
    () =>
      PLATFORM_DEFINITIONS.map((def) => ({
        def,
        record: state.publishing.platformLinks[def.key],
      })).filter(({ def, record }) =>
        Boolean(record?.url && validatePlatformUrl(def.key, record.url).valid),
      ),
    [state.publishing.platformLinks],
  );

  const prefs = state.cover.preferences;
  const isCoverApproved =
    state.cover.approvalStatus === 'approved' || Boolean(project.publishedDemo);
  const hasSubmittedCoverIdea = Boolean(
    prefs.updatedAt ||
      prefs.concept?.trim() ||
      prefs.colors?.trim() ||
      prefs.suggestions?.trim() ||
      (prefs.referenceImages?.length ?? 0) > 0,
  );
  // Hide Cover Idea form inputs once uploaded/submitted OR once cover is approved
  const hideCoverIdeaInputs = isCoverApproved || hasSubmittedCoverIdea;

  const mode =
    embeddedSingleSection === 'cover' && coverMode === 'brief'
      ? 'cover-idea'
      : embeddedSingleSection === 'cover' && coverMode === 'design'
        ? 'cover-approval'
        : embeddedSingleSection === 'draft'
          ? 'proof-approval'
          : embeddedSingleSection === 'publishing'
            ? 'published-links'
            : embeddedSingleSection;

  const showSection = (target: string) => !mode || mode === target;

  if (loading) {
    return <p className="text-sm text-[#64748B]">Loading details…</p>;
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F5C2C7] bg-[#FFF5F5] px-3.5 py-2.5 text-sm text-[#B42318]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5 text-sm font-medium text-[#116344]"
        >
          {notice}
        </div>
      )}

      {/* STEP 2: COVER IDEA — Hides inputs completely once submitted or approved */}
      {showSection('cover-idea') && (
        <div className="space-y-4">
          {hideCoverIdeaInputs ? (
            <div className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                  <CheckCircle2 className="size-4 text-[#116344]" />
                  <span>{isCoverApproved ? 'Cover Approved' : 'Cover Idea Submitted'}</span>
                </div>
                <Status
                  tone={isCoverApproved ? 'success' : state.cover.workStatus === 'working' ? 'info' : 'success'}
                  label={
                    isCoverApproved
                      ? 'Approved'
                      : state.cover.workStatus === 'working'
                        ? 'Working'
                        : 'Submitted'
                  }
                />
              </div>

              {hasSubmittedCoverIdea && (
                <dl className="grid grid-cols-1 gap-2.5 border-t border-[#EEF2F6] pt-3 text-xs sm:grid-cols-2">
                  {prefs.concept && (
                    <div className="sm:col-span-2">
                      <dt className="font-semibold text-[#64748B]">Cover Idea</dt>
                      <dd className="mt-0.5 whitespace-pre-wrap text-sm text-[#0F172A]">
                        {prefs.concept}
                      </dd>
                    </div>
                  )}
                  {prefs.colors && (
                    <div>
                      <dt className="font-semibold text-[#64748B]">Colour &amp; Mood</dt>
                      <dd className="mt-0.5 text-sm text-[#0F172A]">{prefs.colors}</dd>
                    </div>
                  )}
                  {prefs.suggestions && (
                    <div>
                      <dt className="font-semibold text-[#64748B]">Special Note</dt>
                      <dd className="mt-0.5 text-sm text-[#0F172A]">{prefs.suggestions}</dd>
                    </div>
                  )}
                  {prefs.referenceImages.length > 0 && (
                    <div className="sm:col-span-2">
                      <dt className="font-semibold text-[#64748B]">Uploaded Idea Image</dt>
                      <dd className="mt-0.5 text-sm text-[#0F172A]">
                        {prefs.referenceImages.map((img) => img.fileName).join(', ')}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3">
                <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                  <span>1. Describe your Cover Idea</span>
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={concept}
                    onChange={(e) => setConcept(e.target.value)}
                    placeholder="Describe the scene, theme, or idea you want on the cover..."
                    className="w-full rounded-lg border border-[#D4DAE3] bg-white px-3 py-2 text-sm font-normal text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                    <span>2. Colour &amp; Mood Preference (Optional)</span>
                    <input
                      type="text"
                      maxLength={300}
                      value={colors}
                      onChange={(e) => setColors(e.target.value)}
                      placeholder="e.g. Dark blue & gold, minimal, vintage"
                      className="min-h-10 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-normal text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                    <span>3. Any Special Note for Designer (Optional)</span>
                    <input
                      type="text"
                      maxLength={500}
                      value={suggestions}
                      onChange={(e) => setSuggestions(e.target.value)}
                      placeholder="Any specific font or element to include/avoid"
                      className="min-h-10 w-full rounded-lg border border-[#D4DAE3] bg-white px-3 text-sm font-normal text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="block text-xs font-semibold text-[#0F172A]">
                      Or Upload Cover Idea / Sketch Image (Optional)
                    </span>
                    <span className="text-xs text-[#64748B]">JPG, PNG, or WebP · Up to 5 MB</span>
                  </div>
                  <input
                    ref={coverImageInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleAddIdeaImage(file);
                    }}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyKey === 'idea-img' || readOnlyAdminPreview}
                    leadingIcon={<ImagePlus className="size-3.5" />}
                    onClick={() => coverImageInputRef.current?.click()}
                  >
                    {busyKey === 'idea-img' ? 'Uploading…' : 'Upload Idea Image'}
                  </Button>
                </div>

                {refImages.length > 0 && (
                  <ul className="divide-y divide-[#E5E9F0] rounded-lg border border-[#E5E9F0] bg-white px-3">
                    {refImages.map((img) => (
                      <li
                        key={img.id}
                        className="flex items-center justify-between gap-2 py-2 text-xs"
                      >
                        <span className="truncate font-medium text-[#0F172A]">{img.fileName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setRefImages((prev) => prev.filter((i) => i.id !== img.id))
                          }
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#B42318] hover:bg-[#FFF5F5]"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Remove</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <Button
                variant="primary"
                size="sm"
                className="min-h-10"
                disabled={readOnlyAdminPreview}
                loading={busyKey === 'save-idea'}
                onClick={() => void handleSaveCoverIdea()}
              >
                Submit Cover Idea
              </Button>
            </>
          )}
        </div>
      )}

      {/* STEP 3: FORMATTED PROOF APPROVAL (Download Only · Single Comment Box + Upload Correction File) */}
      {showSection('proof-approval') && (
        <div className="space-y-4">
          {!proofPart.fileName && proofPart.status !== 'approved' ? (
            proofPart.workStatus === 'working' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C7D7F2] bg-[#EEF3FB] px-4 py-3">
                <span className="text-sm font-medium text-[#0A2A66]">
                  Editorial &amp; formatting work is in progress on your manuscript.
                </span>
                <Status tone="info" label="Working" />
              </div>
            ) : (
              <p className="text-sm text-[#64748B]">
                Your formatted manuscript proof is being prepared by our editorial team. Once sent, you can download and approve it here.
              </p>
            )
          ) : (
            <div className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm font-semibold text-[#0F172A]">
                      {proofPart.status === 'approved'
                        ? 'Formatted Manuscript Approved'
                        : roundInfo.isFinalRound
                          ? 'Round 3 · Final Formatted Manuscript'
                          : `Round ${roundInfo.currentRound} · Formatted Manuscript Proof`}
                    </strong>
                    <Status
                      tone={
                        proofPart.status === 'approved'
                          ? 'success'
                          : proofPart.status === 'changes_requested'
                            ? 'warning'
                            : 'info'
                      }
                      label={
                        proofPart.status === 'approved'
                          ? 'Approved'
                          : proofPart.status === 'changes_requested'
                            ? 'Corrections Sent'
                            : 'Awaiting Your Approval'
                      }
                    />
                  </div>
                  <p className="text-xs text-[#64748B]">
                    File: {proofPart.fileName || 'Formatted-Proof.pdf'}
                    {proofPart.sentAt ? ` · Sent ${formatDate(proofPart.sentAt)}` : ''}
                  </p>
                </div>

                {(proofPart.fileId || proofPart.fileUrl || proofPart.fileName) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Download className="size-4" />}
                    loading={busyKey === `dl:${proofPart.fileId}`}
                    onClick={() =>
                      void downloadFile(
                        proofPart.fileId,
                        proofPart.fileUrl,
                        proofPart.fileName || 'Formatted-Proof.pdf',
                      )
                    }
                  >
                    Download Manuscript
                  </Button>
                )}
              </div>

              {proofPart.status === 'approved' && (
                <p className="rounded-lg bg-[#ECFDF5] px-3 py-2 text-xs font-semibold text-[#116344]">
                  Approved{proofPart.respondedAt ? ` on ${formatDate(proofPart.respondedAt)}` : ''}.
                </p>
              )}

              {proofPart.status === 'changes_requested' && (
                <div className="rounded-lg border border-[#F3D0B8] bg-[#FFF4EC] px-3.5 py-2.5 text-xs text-[#7C3A16] space-y-1">
                  <strong>Corrections submitted (Attempt {roundInfo.attemptsUsed} of 2):</strong>
                  <p>{proofPart.feedback}</p>
                  {proofPart.correctionFileName && (
                    <p className="font-medium">
                      Uploaded Correction File: {proofPart.correctionFileName}
                    </p>
                  )}
                </div>
              )}

              {proofPart.status === 'awaiting_approval' && (
                <div className="space-y-3 border-t border-[#EEF2F6] pt-3.5">
                  {!roundInfo.isFinalRound ? (
                    <>
                      <p className="text-xs text-[#64748B]">
                        Download and check your formatted script. Correction attempts remaining:{' '}
                        <strong>{roundInfo.attemptsRemaining} of 2</strong>.
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={readOnlyAdminPreview || Boolean(busyKey)}
                          loading={busyKey === 'proof:approved'}
                          leadingIcon={<CheckCircle2 className="size-4" />}
                          onClick={() => void handleProofDecision('approved')}
                        >
                          Mark as Approved
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={readOnlyAdminPreview || Boolean(busyKey)}
                          onClick={() => setSuggestionOpen((v) => !v)}
                        >
                          {suggestionOpen ? 'Hide Corrections Box' : 'Add Corrections / Upload File'}
                        </Button>
                      </div>

                      {suggestionOpen && (
                        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E5E9F0] bg-[#F8FAFC] p-3.5 sm:grid-cols-3">
                          <div className="sm:col-span-2 space-y-1">
                            <label className="block text-xs font-semibold text-[#0F172A]">
                              Corrections / Comments
                            </label>
                            <textarea
                              rows={3}
                              value={proofSuggestions}
                              onChange={(e) => setProofSuggestions(e.target.value)}
                              placeholder="Enter your corrections or comments here..."
                              className="w-full rounded-lg border border-[#D4DAE3] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-col justify-between rounded-lg border border-dashed border-[#CBD5E1] bg-white p-3">
                            <div className="space-y-1">
                              <span className="block text-xs font-semibold text-[#0F172A]">
                                Upload Correction File (Optional)
                              </span>
                              <span className="block text-[11px] text-[#64748B]">
                                PDF or Word · Max 20 MB
                              </span>
                              {correctionFile && (
                                <p className="truncate pt-1 text-xs font-medium text-[#0A2A66]">
                                  {correctionFile.name}
                                </p>
                              )}
                            </div>
                            <input
                              ref={correctionInputRef}
                              type="file"
                              accept=".pdf,.doc,.docx"
                              className="sr-only"
                              onChange={(e) => setCorrectionFile(e.target.files?.[0] ?? null)}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              className="mt-2 w-full"
                              leadingIcon={<Upload className="size-3.5" />}
                              onClick={() => correctionInputRef.current?.click()}
                            >
                              {correctionFile ? 'Change Correction File' : 'Upload Correction File'}
                            </Button>
                          </div>

                          <div className="sm:col-span-3 flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setSuggestionOpen(false);
                                setCorrectionFile(null);
                              }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              loading={busyKey === 'proof:changes_requested'}
                              onClick={() => void handleProofDecision('changes_requested')}
                            >
                              Submit Corrections
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] p-3.5">
                      <p className="text-xs text-[#334155]">
                        <strong>Final Proof (Round 3):</strong> Both correction attempts have been completed. Please download and approve the final file, or call our coordinator directly to confirm.
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={readOnlyAdminPreview || Boolean(busyKey)}
                          loading={busyKey === 'proof:approved'}
                          leadingIcon={<CheckCircle2 className="size-4" />}
                          onClick={() => void handleProofDecision('approved')}
                        >
                          Approve Final Manuscript
                        </Button>
                        <a
                          href={PUBLISHING_COORDINATOR_TEL_HREF}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#0A2A66] bg-white px-3.5 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]"
                        >
                          <Phone className="size-3.5" />
                          <span>Call to Confirm ({PUBLISHING_COORDINATOR_PHONE})</span>
                        </a>
                        <a
                          href={PUBLISHING_COORDINATOR_WHATSAPP_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#D4DAE3] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                        >
                          <span>WhatsApp Desk</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 4: COVER APPROVAL — Hides extra options once 1 cover is approved */}
      {showSection('cover-approval') && (
        <div className="space-y-4">
          {availableCovers.length === 0 ? (
            state.cover.workStatus === 'working' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C7D7F2] bg-[#EEF3FB] px-4 py-3">
                <span className="text-sm font-medium text-[#0A2A66]">
                  Cover design work is in progress. Options will appear here once ready.
                </span>
                <Status tone="info" label="Working" />
              </div>
            ) : (
              <p className="text-sm text-[#64748B]">
                Our design team will upload 3 cover files here. You will be able to download all 3 and approve 1 final cover.
              </p>
            )
          ) : state.cover.approvalStatus === 'approved' && state.cover.approvedSlot ? (
            (() => {
              const approvedSample = state.cover.samples[state.cover.approvedSlot];
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5]/60 p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-[#116344]" />
                      <strong className="text-sm font-semibold text-[#0F172A]">
                        {approvedSample.label} Approved
                      </strong>
                      <Status tone="success" label="Approved" />
                    </div>
                    <p className="text-xs text-[#475569]">
                      {approvedSample.fileName || `${approvedSample.label}.jpg`}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Download className="size-3.5" />}
                    loading={busyKey === `dl:${approvedSample.fileId}`}
                    onClick={() =>
                      void downloadFile(
                        approvedSample.fileId,
                        approvedSample.previewUrl,
                        approvedSample.fileName || `${approvedSample.slot}.jpg`,
                      )
                    }
                  >
                    Download Approved Cover
                  </Button>
                </div>
              );
            })()
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {availableCovers.map((sample) => {
                  const isPicked = selectedSlot === sample.slot;
                  return (
                    <div
                      key={sample.slot}
                      className={cn(
                        'flex flex-col justify-between gap-3 rounded-xl border p-3.5',
                        isPicked
                          ? 'border-[#0A2A66] bg-[#EEF3FB]/40'
                          : 'border-[#E5E9F0] bg-white',
                      )}
                    >
                      <div className="space-y-1">
                        <strong className="text-sm font-semibold text-[#0F172A]">
                          {sample.label}
                        </strong>
                        <p className="truncate text-xs text-[#64748B]">
                          {sample.fileName || `${sample.label}.pdf`}
                        </p>
                      </div>

                      <div className="flex flex-col gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          className="w-full"
                          leadingIcon={<Download className="size-3.5" />}
                          loading={busyKey === `dl:${sample.fileId}`}
                          onClick={() =>
                            void downloadFile(
                              sample.fileId,
                              sample.previewUrl,
                              sample.fileName || `${sample.slot}.jpg`,
                            )
                          }
                        >
                          Download Cover
                        </Button>

                        <button
                          type="button"
                          disabled={readOnlyAdminPreview}
                          onClick={() => setSelectedSlot(sample.slot)}
                          className={cn(
                            'inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                            isPicked
                              ? 'border-[#0A2A66] bg-[#0A2A66] text-white'
                              : 'border-[#D4DAE3] bg-white text-[#0F172A] hover:bg-[#F8FAFC]',
                          )}
                        >
                          {isPicked && <Check className="size-3.5" />}
                          <span>{isPicked ? 'Selected' : `Choose ${sample.label}`}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E9F0] bg-[#F8FAFC] px-4 py-3">
                <span className="text-xs text-[#475569]">
                  Download and compare the cover options above, then approve 1 final cover.
                </span>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!selectedSlot || readOnlyAdminPreview}
                  loading={busyKey === 'approve-cover'}
                  leadingIcon={<CheckCircle2 className="size-4" />}
                  onClick={() => void handleApproveSelectedCover()}
                >
                  Approve Selected Cover
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {/* STEP 5: ISBN TRACKER — Only displays formats enabled by Admin */}
      {showSection('isbn') && (
        <div className="space-y-3">
          {editionIsbns.length > 0 && visibleEditionIsbns.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E9F0] bg-white p-4">
              <span className="text-sm font-medium text-[#475569]">
                ISBN is not applicable for this book plan.
              </span>
              <Status tone="neutral" label="Not Applicable" />
            </div>
          ) : visibleEditionIsbns.length === 0 ? (
            <StepTrackerStrip steps={['Awaiting Apply', 'Applied', 'Allotted']} activeIndex={0} />
          ) : (
            visibleEditionIsbns.map(({ edition, record }) => {
              const stepIdx =
                record.status === 'isbn_received'
                  ? 2
                  : record.status === 'awaiting_allotment'
                    ? 1
                    : 0;
              return (
                <div
                  key={edition.id}
                  className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm font-semibold capitalize text-[#0F172A]">
                      {edition.format} ({edition.language})
                    </strong>
                    <Status
                      tone={
                        record.status === 'isbn_received'
                          ? 'success'
                          : record.status === 'awaiting_allotment'
                            ? 'info'
                            : 'neutral'
                      }
                      label={ISBN_TRACKER_LABELS[record.status]}
                    />
                  </div>

                  <StepTrackerStrip
                    steps={['Awaiting Apply', 'Applied', 'Allotted']}
                    activeIndex={stepIdx}
                  />

                  {record.status === 'isbn_received' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-3">
                      <div className="text-xs text-[#334155]">
                        ISBN:{' '}
                        <strong className="font-mono text-sm text-[#0F172A]">
                          {record.isbnNumber}
                        </strong>
                      </div>
                      {(record.allotmentFileId ||
                        record.allotmentPreviewUrl ||
                        record.allotmentFileName) && (
                        <Button
                          size="sm"
                          variant="primary"
                          leadingIcon={<Download className="size-3.5" />}
                          loading={busyKey === `dl:${record.allotmentFileId}`}
                          onClick={() =>
                            void downloadFile(
                              record.allotmentFileId,
                              record.allotmentPreviewUrl,
                              record.allotmentFileName || 'ISBN-Allotment-Document.pdf',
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
            })
          )}
        </div>
      )}

      {/* STEP 6: AUTHOR COPIES (Not Applicable OR Preparing -> Prepared -> Dispatched + Tracking ID) */}
      {showSection('author-copies') && (
        <div className="rounded-xl border border-[#E5E9F0] bg-white p-4 space-y-3">
          {copiesStatus === 'not_applicable' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#475569]">
                Complimentary author copies are not included in this plan.
              </span>
              <Status tone="neutral" label="Not Applicable" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm font-semibold text-[#0F172A]">
                  Author Copies Status
                  {dispatch?.count ? ` (${dispatch.count} copies)` : ''}
                </strong>
                <Status
                  tone={
                    copiesStatus === 'dispatched'
                      ? 'success'
                      : copiesStatus === 'ready'
                        ? 'info'
                        : 'neutral'
                  }
                  label={AUTHOR_COPIES_TRACKER_LABELS[copiesStatus]}
                />
              </div>

              <StepTrackerStrip
                steps={['Preparing', 'Prepared', 'Dispatched']}
                activeIndex={
                  copiesStatus === 'dispatched' ? 2 : copiesStatus === 'ready' ? 1 : 0
                }
              />

              {dispatch?.trackingId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DCE5F2] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
                  <span className="text-[#475569]">
                    {dispatch.courier ? `Courier: ${dispatch.courier}` : 'Dispatch Tracking'}
                  </span>
                  <span className="font-mono text-sm font-semibold text-[#0A2A66]">
                    Tracking ID: {dispatch.trackingId}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* STEP 7: PUBLISHED LINKS */}
      {showSection('published-links') && (
        <div>
          {liveLinks.length === 0 ? (
            <p className="text-sm text-[#64748B]">
              Published store links (Amazon, Flipkart, Google Play Books, Kindle &amp; Astralink Store) will appear here once your book goes live.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {liveLinks.map(({ def, record }) => (
                <a
                  key={def.key}
                  href={record.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-[#DCE5F2] bg-white px-4 py-2.5 text-sm font-semibold text-[#0A2A66] hover:bg-[#F5F8FC]"
                >
                  <span>{def.label}</span>
                  <span className="inline-flex items-center gap-1 text-xs">
                    <span>Open Link</span>
                    <ExternalLink className="size-3.5" />
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
