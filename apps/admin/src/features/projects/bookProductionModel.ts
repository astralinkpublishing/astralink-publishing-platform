import type { AgreementState } from '../agreements/agreementModel';
import type { OpsState } from '../books/distributionModel';
import type { CommercialPlan } from '../../backend/commercialOperations';
import type { CommercialState } from '../commercial/types';
import type { AuthorSubmissionsState } from '../submissions/types';
import { currentProofs, currentVersion, formats } from './projectModel.ts';
import type { Edition, Project, WorkflowMilestone, WorkflowMilestoneId } from './projectModel';
import { summarizePublishingJourney } from './publishingJourney.ts';

export type BookStageId =
  | 'manuscript'
  | 'cover'
  | 'draft'
  | 'isbn'
  | 'final-approval'
  | 'publishing';

export interface BookStageDefinition {
  id: BookStageId;
  order: number;
  label: string;
  shortLabel: string;
  description: string;
}

export const BOOK_STAGES: readonly BookStageDefinition[] = [
  {
    id: 'manuscript',
    order: 1,
    label: 'Manuscript',
    shortLabel: 'Manuscript',
    description: 'Receive, review, request corrections, and approve the final manuscript.',
  },
  {
    id: 'cover',
    order: 2,
    label: 'Book Cover',
    shortLabel: 'Book Cover',
    description: 'Review author preferences, upload cover options, and confirm final artwork approval.',
  },
  {
    id: 'draft',
    order: 3,
    label: 'Book Draft',
    shortLabel: 'Book Draft',
    description: 'Divide the book into parts, upload formatted PDFs, and track author approval part by part.',
  },
  {
    id: 'isbn',
    order: 4,
    label: 'ISBN',
    shortLabel: 'ISBN',
    description: 'Track government ISBN applications and record each official ISBN and allotment letter.',
  },
  {
    id: 'final-approval',
    order: 5,
    label: 'Final Approval',
    shortLabel: 'Final Approval',
    description: 'Confirm final cover, complete book PDF, pending checks, and author sign-off.',
  },
  {
    id: 'publishing',
    order: 6,
    label: 'Publishing',
    shortLabel: 'Publishing',
    description: 'Track printing, publication milestones, and verified online purchase links.',
  },
] as const;

const LEGACY_STAGE_MAP: Record<string, BookStageId> = {
  manuscript: 'manuscript',
  overview: 'manuscript',
  files: 'manuscript',
  editing: 'manuscript',
  proofreading: 'manuscript',
  revisions: 'manuscript',
  tasks: 'manuscript',
  discussions: 'manuscript',

  cover: 'cover',
  'cover-brief': 'cover',
  'cover-design': 'cover',
  proofs: 'cover',

  draft: 'draft',
  typesetting: 'draft',

  isbn: 'isbn',
  editions: 'isbn',

  'final-approval': 'final-approval',
  quality: 'final-approval',
  blockers: 'final-approval',
  authorPreview: 'final-approval',
  history: 'final-approval',
  notifications: 'final-approval',
  timeline: 'final-approval',
  snapshot: 'final-approval',
  related: 'final-approval',
  agreements: 'final-approval',
  payment: 'final-approval',
  'additional-services': 'final-approval',

  publishing: 'publishing',
  printing: 'publishing',
  copies: 'publishing',
  'publication-links': 'publishing',
  reprints: 'publishing',
};

export function resolveBookStage(tab?: string | null): BookStageId {
  if (!tab) return 'manuscript';
  return LEGACY_STAGE_MAP[tab] ?? 'manuscript';
}

export function isBookStageId(value: string | undefined | null): value is BookStageId {
  return BOOK_STAGES.some((stage) => stage.id === value);
}

/* -------------------------------------------------------------------------- */
/* Formatting Helpers                                                         */
/* -------------------------------------------------------------------------- */

export function formatExpectedDate(isoDate?: string | null): string {
  if (!isoDate) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  const parsed = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf())) return isoDate;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.valueOf())) return formatExpectedDate(iso);
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatInrFromPaise(paise: number): string {
  const rupees = Math.round(paise) / 100;
  const hasDecimals = Math.abs(Math.round(paise) % 100) > 0;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

/* -------------------------------------------------------------------------- */
/* Flexible Book Draft Parts (Phase 2 Complete Approval Workflow)             */
/* -------------------------------------------------------------------------- */

export type DraftPartStatus =
  | 'not_started'
  | 'ready_to_send'
  | 'awaiting_approval'
  | 'approved'
  | 'changes_requested'
  | 'approval_needed_again';

export const DRAFT_PART_STATUS_LABELS: Record<DraftPartStatus, string> = {
  not_started: 'Not started',
  ready_to_send: 'Ready to send',
  awaiting_approval: 'Awaiting approval',
  approved: 'Approved',
  changes_requested: 'Changes requested',
  approval_needed_again: 'Approval needed again',
};

export const MAX_PROOF_ROUNDS = 3;
export const MAX_PROOF_CORRECTION_ATTEMPTS = 2;
export const PUBLISHING_COORDINATOR_PHONE = '+91 93514 82475';
export const PUBLISHING_COORDINATOR_TEL_HREF = 'tel:+919351482475';
export const PUBLISHING_COORDINATOR_WHATSAPP_URL = 'https://wa.me/919351482475';

export interface DraftPartHistoryEntry {
  version: number;
  round?: number;
  fileId?: string | null;
  fileName: string;
  at: string;
  status: DraftPartStatus;
  feedback?: string;
  correctionFileId?: string | null;
  correctionFileName?: string;
  respondedAt?: string | null;
}

export interface BookDraftPart {
  id: string;
  projectId: string;
  authorId: string;
  label: string;
  pageRange: string;
  fileId: string | null;
  fileName: string;
  fileUrl: string | null;
  version: number;
  round?: number;
  correctionAttemptsUsed?: number;
  correctionFileId?: string | null;
  correctionFileName?: string;
  workStatus?: 'not_started' | 'working';
  status: DraftPartStatus;
  feedback: string;
  sentAt: string | null;
  respondedAt: string | null;
  updatedAt: string | null;
  history: DraftPartHistoryEntry[];
}

export interface DraftPartsSummary {
  approvedCount: number;
  totalCount: number;
  uploadedCount: number;
  awaitingCount: number;
  changesRequestedCount: number;
  approvalNeededAgainCount: number;
  summaryText: string;
  allApproved: boolean;
}

export function createDefaultDraftParts(project: Project): BookDraftPart[] {
  const latestInterior = project.versions.filter((v) => v.kind === 'interior').at(-1);
  const interiorProof = latestInterior
    ? currentProofs(project).find((pr) => pr.versionId === latestInterior.id)
    : undefined;

  const part1Status: DraftPartStatus = project.publishedDemo
    ? 'approved'
    : !latestInterior
      ? 'not_started'
      : interiorProof?.state === 'approved_demo'
        ? 'approved'
        : interiorProof?.state === 'changes_requested'
          ? 'changes_requested'
          : interiorProof?.state === 'pending'
            ? 'awaiting_approval'
            : 'ready_to_send';

  return [
    {
      id: `${project.id}-part-1`,
      projectId: project.id,
      authorId: project.authorId,
      label: 'Formatted Proof',
      pageRange: 'Full manuscript',
      fileId: null,
      fileName: latestInterior?.name ?? '',
      fileUrl: null,
      version: latestInterior?.number ?? 0,
      round: latestInterior ? 1 : 0,
      correctionAttemptsUsed: part1Status === 'changes_requested' ? 1 : 0,
      correctionFileId: null,
      correctionFileName: '',
      workStatus: 'not_started',
      status: part1Status,
      feedback: '',
      sentAt: part1Status === 'awaiting_approval' ? latestInterior?.at ?? null : null,
      respondedAt: part1Status === 'approved' ? latestInterior?.at ?? null : null,
      updatedAt: latestInterior?.at ?? null,
      history: [],
    },
  ];
}

export function addDraftPart(
  parts: BookDraftPart[],
  projectId: string,
  label: string,
  pageRange: string,
  authorId = '',
): BookDraftPart[] {
  const cleanLabel = label.trim() || `Part ${parts.length + 1}`;
  const cleanRange = pageRange.trim() || 'Custom pages';
  const nextIndex = parts.length + 1;
  let candidate = `${projectId}-part-${nextIndex}`;
  let suffix = nextIndex;
  while (parts.some((p) => p.id === candidate)) {
    suffix += 1;
    candidate = `${projectId}-part-${suffix}`;
  }
  return [
    ...parts,
    {
      id: candidate,
      projectId,
      authorId: authorId || parts[0]?.authorId || '',
      label: cleanLabel,
      pageRange: cleanRange,
      fileId: null,
      fileName: '',
      fileUrl: null,
      version: 0,
      status: 'not_started',
      feedback: '',
      sentAt: null,
      respondedAt: null,
      updatedAt: null,
      history: [],
    },
  ];
}

export function updateDraftPartMeta(
  parts: BookDraftPart[],
  partId: string,
  label: string,
  pageRange: string,
): BookDraftPart[] {
  const cleanLabel = label.trim();
  const cleanRange = pageRange.trim();
  if (!cleanLabel) return parts;
  return parts.map((part) =>
    part.id === partId
      ? { ...part, label: cleanLabel, pageRange: cleanRange || part.pageRange }
      : part,
  );
}

export function removeDraftPart(parts: BookDraftPart[], partId: string): BookDraftPart[] {
  if (parts.length <= 1) return parts;
  return parts.filter((part) => part.id !== partId);
}

/**
 * Uploads a new or revised draft PDF for a part.
 * If this part already had a sent, approved, or rejected version, its prior approval is invalidated
 * and status becomes `approval_needed_again` until sent and approved again.
 */
export function uploadDraftPartFile(
  parts: BookDraftPart[],
  partId: string,
  fileName: string,
  at: string,
  options?: { fileId?: string | null; fileUrl?: string | null; sendImmediately?: boolean },
): BookDraftPart[] {
  const cleanName = fileName.trim();
  if (!cleanName || /[\\/]/.test(cleanName)) {
    throw new Error('Enter a valid PDF filename.');
  }
  return parts.map((part) => {
    if (part.id !== partId) return part;
    const hadPriorDecisionOrSend =
      Boolean(part.fileName) &&
      (part.status === 'approved' ||
        part.status === 'changes_requested' ||
        part.status === 'awaiting_approval' ||
        part.status === 'approval_needed_again');

    const history = part.fileName
      ? [
          ...part.history,
          {
            version: part.version || 1,
            fileId: part.fileId,
            fileName: part.fileName,
            at: part.updatedAt ?? at,
            status: part.status,
            feedback: part.feedback || undefined,
            respondedAt: part.respondedAt,
          },
        ]
      : part.history;

    const nextStatus: DraftPartStatus = options?.sendImmediately
      ? 'awaiting_approval'
      : hadPriorDecisionOrSend
        ? 'approval_needed_again'
        : 'ready_to_send';

    return {
      ...part,
      fileId: options?.fileId ?? part.fileId,
      fileName: cleanName,
      fileUrl: options?.fileUrl ?? null,
      version: part.version + 1,
      status: nextStatus,
      feedback: '',
      sentAt: options?.sendImmediately ? at : null,
      respondedAt: null,
      updatedAt: at,
      history,
    };
  });
}

export function sendDraftPartForApproval(
  parts: BookDraftPart[],
  partId: string,
  at: string,
): BookDraftPart[] {
  return parts.map((part) => {
    if (part.id !== partId) return part;
    if (!part.fileName) {
      throw new Error('Upload a draft PDF before sending for approval.');
    }
    return {
      ...part,
      status: 'awaiting_approval',
      sentAt: at,
      respondedAt: null,
      updatedAt: at,
    };
  });
}

export function recordDraftPartDecision(
  parts: BookDraftPart[],
  partId: string,
  decision: 'approved' | 'changes_requested',
  feedback: string,
  at: string,
): BookDraftPart[] {
  const trimmedFeedback = feedback.trim();
  if (decision === 'changes_requested' && trimmedFeedback.length < 5) {
    throw new Error('Please describe what needs to be changed before submitting.');
  }
  return parts.map((part) => {
    if (part.id !== partId) return part;
    if (part.status !== 'awaiting_approval') {
      throw new Error('Send this part for approval before recording a response.');
    }
    return {
      ...part,
      status: decision,
      feedback: decision === 'changes_requested' ? trimmedFeedback : '',
      respondedAt: at,
      updatedAt: at,
    };
  });
}

export function summarizeDraftParts(parts: BookDraftPart[]): DraftPartsSummary {
  const totalCount = parts.length;
  const approvedCount = parts.filter((p) => p.status === 'approved').length;
  const uploadedCount = parts.filter((p) => p.status !== 'not_started').length;
  const awaitingCount = parts.filter((p) => p.status === 'awaiting_approval').length;
  const changesRequestedCount = parts.filter((p) => p.status === 'changes_requested').length;
  const approvalNeededAgainCount = parts.filter((p) => p.status === 'approval_needed_again').length;

  return {
    approvedCount,
    totalCount,
    uploadedCount,
    awaitingCount,
    changesRequestedCount,
    approvalNeededAgainCount,
    summaryText: `${approvedCount} of ${totalCount} parts approved`,
    allApproved: totalCount > 0 && approvedCount === totalCount,
  };
}

/* -------------------------------------------------------------------------- */
/* Book Cover: Author Preferences (200 KB Refs) + Three Cover Design Options  */
/* -------------------------------------------------------------------------- */

export const MAX_AUTHOR_COVER_REF_BYTES = 5_000_000;
export const ALLOWED_COVER_REF_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
export const ALLOWED_ALLOTMENT_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
export const MAX_ALLOTMENT_BYTES = 10_000_000;

export type CoverSlotId = 'option_1' | 'option_2' | 'option_3';

export const COVER_SLOT_IDS: readonly CoverSlotId[] = ['option_1', 'option_2', 'option_3'] as const;

export const COVER_SLOT_LABELS: Record<CoverSlotId, string> = {
  option_1: 'Cover Option 1',
  option_2: 'Cover Option 2',
  option_3: 'Cover Option 3',
};

export type CoverApprovalStatus =
  | 'not_started'
  | 'samples_uploaded'
  | 'awaiting_selection'
  | 'concept_selected'
  | 'changes_requested'
  | 'approved'
  | 'approval_needed_again';

export const COVER_APPROVAL_LABELS: Record<CoverApprovalStatus, string> = {
  not_started: 'Not started',
  samples_uploaded: 'Ready to send',
  awaiting_selection: 'Awaiting author review',
  concept_selected: 'Preferred option selected',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  approval_needed_again: 'Approval needed again',
};

export interface AuthorCoverReferenceImage {
  id: string;
  fileId: string | null;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  previewUrl: string | null;
  uploadedAt: string;
}

export interface AuthorCoverPreferences {
  concept: string;
  style: string;
  colors: string;
  suggestions: string;
  backCoverBlurb?: string;
  authorBio?: string;
  referenceImages: AuthorCoverReferenceImage[];
  updatedAt: string | null;
}

export interface CoverSampleSlot {
  slot: CoverSlotId;
  label: string;
  fileId: string | null;
  fileName: string;
  previewUrl: string | null;
  version: number;
  uploadedAt: string | null;
}

export interface CoverHistoryEntry {
  slot: CoverSlotId;
  fileId?: string | null;
  fileName: string;
  version: number;
  status: CoverApprovalStatus;
  feedback?: string;
  at: string;
}

export interface BookCoverState {
  workStatus?: 'not_started' | 'working';
  preferences: AuthorCoverPreferences;
  samples: Record<CoverSlotId, CoverSampleSlot>;
  samplesSentAt: string | null;
  selectedSlot: CoverSlotId | null;
  authorFeedback: string;
  approvalStatus: CoverApprovalStatus;
  approvedSlot: CoverSlotId | null;
  approvedFileId: string | null;
  approvedVersion: number | null;
  respondedAt: string | null;
  history: CoverHistoryEntry[];
}

export function validateAuthorCoverReferenceImage(
  fileName: string,
  sizeBytes: number,
  mimeType?: string,
): { valid: boolean; error?: string } {
  const trimmed = fileName.trim();
  if (!trimmed || /[\\/]/.test(trimmed)) {
    return { valid: false, error: 'Choose a valid image file.' };
  }
  const ext = trimmed.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_COVER_REF_EXTENSIONS.includes(ext as (typeof ALLOWED_COVER_REF_EXTENSIONS)[number])) {
    return {
      valid: false,
      error: 'Reference images must be JPG, JPEG, PNG, WebP, or AVIF.',
    };
  }
  if (mimeType && !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(mimeType.toLowerCase())) {
    return {
      valid: false,
      error: 'Reference images must be JPG, JPEG, PNG, WebP, or AVIF.',
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, error: 'The selected image file is empty.' };
  }
  if (sizeBytes > MAX_AUTHOR_COVER_REF_BYTES) {
    const mb = (sizeBytes / 1_000_000).toFixed(1);
    return {
      valid: false,
      error: `Reference image is ${mb} MB. Reference images must be 5 MB or smaller.`,
    };
  }
  return { valid: true };
}

export function validateAllotmentFile(
  fileName: string,
  sizeBytes: number,
  mimeType?: string,
): { valid: boolean; error?: string } {
  const trimmed = fileName.trim();
  if (!trimmed || /[\\/]/.test(trimmed)) {
    return { valid: false, error: 'Choose a valid allotment letter file.' };
  }
  const ext = trimmed.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_ALLOTMENT_EXTENSIONS.includes(ext as (typeof ALLOWED_ALLOTMENT_EXTENSIONS)[number])) {
    return {
      valid: false,
      error: 'Upload the official allotment letter as a PDF, JPG, JPEG, PNG, WebP, or AVIF file.',
    };
  }
  if (
    mimeType &&
    !['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(mimeType.toLowerCase())
  ) {
    return {
      valid: false,
      error: 'Upload the official allotment letter as a PDF, JPG, JPEG, PNG, WebP, or AVIF file.',
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, error: 'The selected allotment letter file is empty.' };
  }
  if (sizeBytes > MAX_ALLOTMENT_BYTES) {
    return { valid: false, error: 'Allotment letter must be 10 MB or smaller.' };
  }
  return { valid: true };
}

export function createInitialBookCoverState(
  project: Project,
  submissions?: AuthorSubmissionsState,
): BookCoverState {
  const brief = submissions?.coverBriefs.find((b) => b.projectId === project.id);
  const coverVersions = project.versions.filter(
    (v) => v.kind === 'front_cover' || v.kind === 'print_cover',
  );
  const latestCover = coverVersions.at(-1);
  const latestProof = latestCover
    ? currentProofs(project).find((pr) => pr.versionId === latestCover.id)
    : undefined;

  const initialStatus: CoverApprovalStatus = project.publishedDemo
    ? 'approved'
    : !latestCover
      ? 'not_started'
      : latestProof?.state === 'approved_demo'
        ? 'approved'
        : latestProof?.state === 'changes_requested'
          ? 'changes_requested'
          : latestProof?.state === 'pending'
            ? 'awaiting_selection'
            : 'samples_uploaded';

  return {
    workStatus: 'not_started',
    preferences: {
      concept: brief?.conceptDescription ?? '',
      style: brief?.preferredStyle ?? '',
      colors: brief?.preferredColors ?? '',
      suggestions: brief?.additionalInstructions ?? '',
      referenceImages: (brief?.attachments ?? [])
        .filter((att) =>
          ALLOWED_COVER_REF_EXTENSIONS.includes(
            (att.fileName.split('.').pop()?.toLowerCase() ?? '') as (typeof ALLOWED_COVER_REF_EXTENSIONS)[number],
          ),
        )
        .map((att) => ({
          id: att.id,
          fileId: null,
          fileName: att.fileName,
          sizeBytes: Math.min(att.sizeBytes, MAX_AUTHOR_COVER_REF_BYTES),
          mimeType: 'image/jpeg',
          previewUrl: null,
          uploadedAt: att.uploadedAt,
        })),
      updatedAt: brief?.updatedAt ?? null,
    },
    samples: {
      option_1: {
        slot: 'option_1',
        label: COVER_SLOT_LABELS.option_1,
        fileId: null,
        fileName: latestCover?.name ?? '',
        previewUrl: null,
        version: latestCover?.number ?? 0,
        uploadedAt: latestCover?.at ?? null,
      },
      option_2: {
        slot: 'option_2',
        label: COVER_SLOT_LABELS.option_2,
        fileId: null,
        fileName: '',
        previewUrl: null,
        version: 0,
        uploadedAt: null,
      },
      option_3: {
        slot: 'option_3',
        label: COVER_SLOT_LABELS.option_3,
        fileId: null,
        fileName: '',
        previewUrl: null,
        version: 0,
        uploadedAt: null,
      },
    },
    samplesSentAt:
      initialStatus === 'awaiting_selection' || initialStatus === 'approved'
        ? latestCover?.at ?? null
        : null,
    selectedSlot: initialStatus === 'approved' && latestCover ? 'option_1' : null,
    authorFeedback: '',
    approvalStatus: initialStatus,
    approvedSlot: initialStatus === 'approved' && latestCover ? 'option_1' : null,
    approvedFileId: null,
    approvedVersion: initialStatus === 'approved' && latestCover ? latestCover.number : null,
    respondedAt: initialStatus === 'approved' ? latestCover?.at ?? null : null,
    history: coverVersions.slice(0, -1).map((v) => ({
      slot: 'option_1',
      fileName: v.name,
      version: v.number,
      status: 'samples_uploaded',
      at: v.at,
    })),
  };
}

export function getAvailableCoverSamples(cover: BookCoverState): CoverSampleSlot[] {
  return COVER_SLOT_IDS.map((slot) => cover.samples[slot]).filter((item) => Boolean(item.fileName));
}

export function uploadCoverSampleSlot(
  cover: BookCoverState,
  slot: CoverSlotId,
  input: { fileName: string; fileId?: string | null; previewUrl?: string | null },
  at: string,
): BookCoverState {
  const cleanName = input.fileName.trim();
  if (!cleanName || /[\\/]/.test(cleanName)) {
    throw new Error('Choose a valid cover file.');
  }
  const existing = cover.samples[slot];
  const history = existing.fileName
    ? [
        ...cover.history,
        {
          slot,
          fileId: existing.fileId,
          fileName: existing.fileName,
          version: existing.version || 1,
          status: cover.approvalStatus,
          feedback: cover.selectedSlot === slot ? cover.authorFeedback || undefined : undefined,
          at: existing.uploadedAt ?? at,
        },
      ]
    : cover.history;

  const replacingApprovedOrReviewed =
    cover.approvalStatus === 'approved' ||
    cover.approvalStatus === 'concept_selected' ||
    cover.approvalStatus === 'changes_requested' ||
    cover.approvalStatus === 'awaiting_selection' ||
    cover.approvalStatus === 'approval_needed_again';

  const nextStatus: CoverApprovalStatus =
    cover.approvalStatus === 'approved' ||
    cover.approvalStatus === 'changes_requested' ||
    cover.approvalStatus === 'approval_needed_again'
      ? 'approval_needed_again'
      : replacingApprovedOrReviewed
        ? 'approval_needed_again'
        : 'samples_uploaded';

  return {
    ...cover,
    samples: {
      ...cover.samples,
      [slot]: {
        slot,
        label: COVER_SLOT_LABELS[slot],
        fileId: input.fileId ?? existing.fileId,
        fileName: cleanName,
        previewUrl: input.previewUrl ?? existing.previewUrl,
        version: existing.version + 1,
        uploadedAt: at,
      },
    },
    approvalStatus: nextStatus,
    approvedSlot: null,
    approvedFileId: null,
    approvedVersion: null,
    history,
  };
}

export function sendCoverSamplesToAuthor(cover: BookCoverState, at: string): BookCoverState {
  const available = getAvailableCoverSamples(cover);
  if (available.length === 0) {
    throw new Error('Upload at least one cover option before sending to the author.');
  }
  return {
    ...cover,
    samplesSentAt: at,
    approvalStatus: 'awaiting_selection',
    respondedAt: null,
  };
}

export function recordAuthorCoverResponse(
  cover: BookCoverState,
  input: {
    action: 'select_concept' | 'approve' | 'request_changes';
    selectedSlot: CoverSlotId;
    feedback?: string;
  },
  at: string,
): BookCoverState {
  const chosen = cover.samples[input.selectedSlot];
  if (!chosen?.fileName) {
    throw new Error('Choose one of the uploaded cover options first.');
  }
  const trimmedFeedback = (input.feedback ?? '').trim();
  if (input.action === 'request_changes' && trimmedFeedback.length < 5) {
    throw new Error('Please share what you would like changed on the cover.');
  }
  if (input.action === 'approve') {
    return {
      ...cover,
      selectedSlot: input.selectedSlot,
      authorFeedback: trimmedFeedback,
      approvalStatus: 'approved',
      approvedSlot: input.selectedSlot,
      approvedFileId: chosen.fileId,
      approvedVersion: chosen.version,
      respondedAt: at,
    };
  }
  if (input.action === 'request_changes') {
    return {
      ...cover,
      selectedSlot: input.selectedSlot,
      authorFeedback: trimmedFeedback,
      approvalStatus: 'changes_requested',
      approvedSlot: null,
      approvedFileId: null,
      approvedVersion: null,
      respondedAt: at,
    };
  }
  return {
    ...cover,
    selectedSlot: input.selectedSlot,
    authorFeedback: trimmedFeedback,
    approvalStatus: 'concept_selected',
    approvedSlot: null,
    approvedFileId: null,
    approvedVersion: null,
    respondedAt: at,
  };
}

/* -------------------------------------------------------------------------- */
/* Per-Edition ISBN Government Application Tracking                           */
/* -------------------------------------------------------------------------- */

export type IsbnEditionStatus =
  | 'not_applied'
  | 'awaiting_allotment'
  | 'isbn_received'
  | 'not_required';

export const ISBN_STATUS_LABELS: Record<IsbnEditionStatus, string> = {
  not_applied: 'Not applied',
  awaiting_allotment: 'Awaiting allotment',
  isbn_received: 'ISBN received',
  not_required: 'Not required',
};

export interface EditionIsbnRecord {
  editionId: string;
  format?: Edition['format'] | string;
  language?: string;
  bookInfoPrepared: boolean;
  /** Phase 2 canonical government tracking status */
  status: IsbnEditionStatus;
  /** Backwards-compatible alias kept synced with `status` */
  applicationStatus: 'not_started' | 'submitted' | 'received';
  applicationDate: string | null;
  applicationRef: string;
  isbnNumber: string;
  allotmentFileId: string | null;
  allotmentFileName: string;
  allotmentMime: string;
  allotmentPreviewUrl: string | null;
  allotmentUploadedAt: string | null;
  authorNotified: boolean;
  authorNotifiedAt: string | null;
  updatedAt: string | null;
}

function legacyAppStatus(status: IsbnEditionStatus): 'not_started' | 'submitted' | 'received' {
  if (status === 'isbn_received') return 'received';
  if (status === 'awaiting_allotment') return 'submitted';
  return 'not_started';
}

export function createInitialIsbnRecords(project: Project): Record<string, EditionIsbnRecord> {
  const map: Record<string, EditionIsbnRecord> = {};
  for (const edition of project.editions) {
    const alreadyRecorded = edition.isbnStatus === 'reviewed_demo' || project.publishedDemo;
    const status: IsbnEditionStatus = alreadyRecorded ? 'isbn_received' : 'not_applied';
    map[edition.id] = {
      editionId: edition.id,
      format: edition.format,
      language: edition.language,
      bookInfoPrepared: alreadyRecorded,
      status,
      applicationStatus: legacyAppStatus(status),
      applicationDate: null,
      applicationRef: '',
      isbnNumber: '',
      allotmentFileId: null,
      allotmentFileName: '',
      allotmentMime: '',
      allotmentPreviewUrl: null,
      allotmentUploadedAt: null,
      authorNotified: false,
      authorNotifiedAt: null,
      updatedAt: null,
    };
  }
  return map;
}

export function ensureEditionIsbnRecord(
  map: Record<string, EditionIsbnRecord>,
  edition: Edition,
  publishedDemo: boolean,
): EditionIsbnRecord {
  if (map[edition.id]) {
    return {
      ...map[edition.id],
      format: map[edition.id].format ?? edition.format,
      language: map[edition.id].language ?? edition.language,
    };
  }
  const alreadyRecorded = edition.isbnStatus === 'reviewed_demo' || publishedDemo;
  const status: IsbnEditionStatus = alreadyRecorded ? 'isbn_received' : 'not_applied';
  return {
    editionId: edition.id,
    format: edition.format,
    language: edition.language,
    bookInfoPrepared: alreadyRecorded,
    status,
    applicationStatus: legacyAppStatus(status),
    applicationDate: null,
    applicationRef: '',
    isbnNumber: '',
    allotmentFileId: null,
    allotmentFileName: '',
    allotmentMime: '',
    allotmentPreviewUrl: null,
    allotmentUploadedAt: null,
    authorNotified: false,
    authorNotifiedAt: null,
    updatedAt: null,
  };
}

export function normalizeIsbnNumber(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 13) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  return raw.trim();
}

/**
 * Validates ISBN-13 strictly: 13 digits, 978 or 979 prefix, and real weighted mod-10 check digit.
 */
export function validateIsbn13(raw: string): { valid: boolean; normalized: string; error?: string } {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length !== 13) {
    return {
      valid: false,
      normalized: raw.trim(),
      error: 'Enter a valid 13-digit ISBN (for example, 978-93-12345-67-2).',
    };
  }
  if (!digits.startsWith('978') && !digits.startsWith('979')) {
    return {
      valid: false,
      normalized: raw.trim(),
      error: 'ISBN-13 must start with 978 or 979.',
    };
  }
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  if (sum % 10 !== 0) {
    return {
      valid: false,
      normalized: raw.trim(),
      error: 'This ISBN-13 check digit is invalid. Double-check the number from the allotment letter.',
    };
  }
  return { valid: true, normalized: normalizeIsbnNumber(digits) };
}

/* -------------------------------------------------------------------------- */
/* Publishing Progress & Validated Online Availability Links                  */
/* -------------------------------------------------------------------------- */

export type PlatformLinkKey = 'flipkart' | 'amazon' | 'google_play_books' | 'kindle_kdp' | 'astralink_store';

export type AuthorCopiesDispatchStatus =
  | 'not_applicable'
  | 'preparing'
  | 'prepared'
  | 'awaiting'
  | 'ready'
  | 'pending'
  | 'packing'
  | 'dispatched'
  | 'delivered';

export interface AuthorCopiesDispatchInfo {
  count: number;
  courier: string;
  trackingId: string;
  dispatchedAt: string | null;
  status: AuthorCopiesDispatchStatus;
}

export interface PlatformLinkRecord {
  platform: PlatformLinkKey;
  label: string;
  url: string;
  status: 'live' | 'not_listed';
  updatedAt: string | null;
}

export const PLATFORM_DEFINITIONS: readonly {
  key: PlatformLinkKey;
  label: string;
  placeholder: string;
}[] = [
  { key: 'flipkart', label: 'Flipkart', placeholder: 'https://www.flipkart.com/...' },
  { key: 'amazon', label: 'Amazon', placeholder: 'https://www.amazon.in/dp/...' },
  {
    key: 'google_play_books',
    label: 'Google Play Books',
    placeholder: 'https://play.google.com/store/books/details?id=...',
  },
  {
    key: 'kindle_kdp',
    label: 'Kindle / KDP',
    placeholder: 'https://www.amazon.in/dp/... (public Kindle store link)',
  },
  {
    key: 'astralink_store',
    label: 'Astralink Store',
    placeholder: 'https://astralink.in/books/...',
  },
] as const;

export interface PublishingProgressState {
  readyForPrintingAt: string | null;
  printingCompletedAt: string | null;
  publishedAt: string | null;
  availableOnlineAt: string | null;
  authorCopiesDispatch?: AuthorCopiesDispatchInfo;
  platformLinks: Record<PlatformLinkKey, PlatformLinkRecord>;
}

const PRIVATE_PUBLISHER_HOSTS = [
  /^kdp\.amazon\./i,
  /^kdpreports\.amazon\./i,
  /^author\.amazon\./i,
  /^authorcentral\.amazon\./i,
  /^sellercentral\./i,
  /^partner\.flipkart\./i,
];

const PRIVATE_PUBLISHER_PATHS = [
  /\/bookshelf(\/|$)/i,
  /\/title-setup(\/|$)/i,
  /\/reports-new(\/|$)/i,
  /\/books\/publish(\/|$)/i,
];

function isUnsafeOrPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower || !lower.includes('.')) return true;
  if (lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower)) return true;
  if (lower.startsWith('[') || lower.includes(':')) return true;
  return false;
}

export function validatePlatformUrl(
  platform: PlatformLinkKey,
  rawUrl: string,
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Enter a valid web address starting with https://',
    };
  }
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Publication links must start with https://',
    };
  }
  if (parsed.username || parsed.password || isUnsafeOrPrivateHost(parsed.hostname)) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Enter a valid public bookstore web address.',
    };
  }
  if (
    PRIVATE_PUBLISHER_HOSTS.some((re) => re.test(parsed.hostname)) ||
    PRIVATE_PUBLISHER_PATHS.some((re) => re.test(parsed.pathname))
  ) {
    return {
      valid: false,
      normalized: trimmed,
      error:
        platform === 'kindle_kdp'
          ? 'Enter the public Kindle store link where readers can view or buy the book, not a private KDP dashboard link.'
          : 'Enter the public bookstore product page link, not a private publisher dashboard link.',
    };
  }
  return { valid: true, normalized: parsed.toString() };
}

export function createInitialPublishingProgress(
  project: Project,
  ops: OpsState,
): PublishingProgressState {
  const existingCatalogue = ops.catalogue.filter(
    (c) => c.projectId === project.id && c.state === 'published_demo' && Boolean(c.purchaseUrl),
  );
  const prints = ops.runs.filter((r) => r.projectId === project.id);

  const platformLinks: Record<PlatformLinkKey, PlatformLinkRecord> = {
    flipkart: { platform: 'flipkart', label: 'Flipkart', url: '', status: 'not_listed', updatedAt: null },
    amazon: { platform: 'amazon', label: 'Amazon', url: '', status: 'not_listed', updatedAt: null },
    google_play_books: {
      platform: 'google_play_books',
      label: 'Google Play Books',
      url: '',
      status: 'not_listed',
      updatedAt: null,
    },
    kindle_kdp: {
      platform: 'kindle_kdp',
      label: 'Kindle / KDP',
      url: '',
      status: 'not_listed',
      updatedAt: null,
    },
    astralink_store: {
      platform: 'astralink_store',
      label: 'Astralink Store',
      url: '',
      status: 'not_listed',
      updatedAt: null,
    },
  };

  for (const item of existingCatalogue) {
    const url = item.purchaseUrl.trim();
    const check = validatePlatformUrl('amazon', url);
    if (!check.valid || !check.normalized) continue;
    const lower = check.normalized.toLowerCase();
    if (lower.includes('flipkart.')) {
      platformLinks.flipkart = { ...platformLinks.flipkart, url: check.normalized, status: 'live' };
    } else if (lower.includes('play.google.com')) {
      platformLinks.google_play_books = {
        ...platformLinks.google_play_books,
        url: check.normalized,
        status: 'live',
      };
    } else if (lower.includes('astralink.in')) {
      platformLinks.astralink_store = {
        ...platformLinks.astralink_store,
        url: check.normalized,
        status: 'live',
      };
    } else if (lower.includes('amazon.') && item.format === 'ebook') {
      platformLinks.kindle_kdp = { ...platformLinks.kindle_kdp, url: check.normalized, status: 'live' };
    } else if (lower.includes('amazon.')) {
      platformLinks.amazon = { ...platformLinks.amazon, url: check.normalized, status: 'live' };
    }
  }

  const fallbackAt = project.events.at(-1)?.at ?? project.plan.capturedAt ?? null;
  const hasLiveLink = Object.values(platformLinks).some((l) => l.status === 'live');
  const completedPrint = prints.find((r) => r.state === 'completed');

  return {
    readyForPrintingAt: project.publishedDemo || prints.length > 0 ? fallbackAt : null,
    printingCompletedAt: project.publishedDemo || completedPrint ? fallbackAt : null,
    publishedAt: project.publishedDemo ? fallbackAt : null,
    availableOnlineAt: hasLiveLink ? fallbackAt : null,
    authorCopiesDispatch: {
      count: 0,
      courier: '',
      trackingId: '',
      dispatchedAt: null,
      status: 'pending',
    },
    platformLinks,
  };
}

/* -------------------------------------------------------------------------- */
/* Unified In-App Notification Model                                          */
/* -------------------------------------------------------------------------- */

export type BookNotificationEventType =
  | 'draft_sent_for_approval'
  | 'draft_approved'
  | 'draft_changes_requested'
  | 'cover_samples_ready'
  | 'cover_selected'
  | 'cover_approved'
  | 'isbn_received'
  | 'final_book_ready_for_review'
  | 'final_book_approved'
  | 'final_book_changes_requested'
  | 'book_published'
  | 'new_purchase_link_available'
  | 'payment_recorded'
  | 'payment_corrected'
  | 'profile_completion_unlocked';

export interface BookProductionNotification {
  id: string;
  dedupeKey: string;
  eventType: BookNotificationEventType;
  recipientRole: 'admin' | 'author';
  projectId: string;
  authorId: string;
  bookTitle: string;
  targetStage: BookStageId | 'profile' | 'payments';
  targetItemId?: string | null;
  title: string;
  message: string;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export function appendDeduplicatedNotification(
  list: BookProductionNotification[],
  next: BookProductionNotification,
): BookProductionNotification[] {
  if (list.some((item) => item.dedupeKey === next.dedupeKey)) {
    return list;
  }
  return [next, ...list];
}

/* -------------------------------------------------------------------------- */
/* Combined Book Production Record                                            */
/* -------------------------------------------------------------------------- */

export interface BookProductionState {
  projectId: string;
  draftParts: BookDraftPart[];
  cover: BookCoverState;
  isbnByEdition: Record<string, EditionIsbnRecord>;
  publishing: PublishingProgressState;
  revision: number;
  updatedAt: string | null;
}

/* -------------------------------------------------------------------------- */
/* Three Permanent Compact Project Header Status Indicators                   */
/* -------------------------------------------------------------------------- */

export type IndicatorTone = 'done' | 'attention' | 'waiting' | 'active' | 'muted';

export interface PendingApprovalItem {
  id: string;
  label: string;
  stage: BookStageId;
  kind: 'awaiting' | 'changes_requested';
  statusLabel: string;
  detail: string;
}

export interface ProjectHeaderIndicators {
  isbn: {
    label: string;
    tone: IndicatorTone;
    detail: string;
  };
  balance: {
    label: string;
    tone: IndicatorTone;
    amountPaise: number | null;
    available: boolean;
    detail: string;
    href: string;
  };
  pendingApprovals: {
    count: number;
    label: string;
    tone: IndicatorTone;
    items: PendingApprovalItem[];
  };
}

export function computeAuthoritativeBalanceIndicator(input: {
  projectId: string;
  connected: boolean;
  connectedPlan?: CommercialPlan | null;
  connectedLoading?: boolean;
  connectedError?: boolean;
  commercial?: CommercialState;
}): ProjectHeaderIndicators['balance'] {
  const href = '#/commercial';

  if (input.connected) {
    if (input.connectedLoading) {
      return {
        label: 'Checking balance…',
        tone: 'muted',
        amountPaise: null,
        available: false,
        detail: 'Loading current payment record from Commercial.',
        href,
      };
    }
    if (input.connectedError || !input.connectedPlan) {
      return {
        label: 'Balance unavailable',
        tone: 'muted',
        amountPaise: null,
        available: false,
        detail: 'Payment schedule is not available yet. Open Commercial to check billing records.',
        href,
      };
    }
    const outstanding = Number(input.connectedPlan.outstandingPaise);
    const total = Number(input.connectedPlan.agreedTotalPaise);
    if (!Number.isFinite(outstanding) || !Number.isFinite(total) || total <= 0) {
      return {
        label: 'Balance unavailable',
        tone: 'muted',
        amountPaise: null,
        available: false,
        detail: 'Open Commercial to verify billing records.',
        href,
      };
    }
    if (outstanding > 0) {
      return {
        label: `${formatInrFromPaise(outstanding)} due`,
        tone: 'attention',
        amountPaise: outstanding,
        available: true,
        detail: `${formatInrFromPaise(input.connectedPlan.paidPaise)} paid of ${formatInrFromPaise(total)} agreed.`,
        href,
      };
    }
    return {
      label: 'Fully paid',
      tone: 'done',
      amountPaise: 0,
      available: true,
      detail: `${formatInrFromPaise(total)} settled in Commercial.`,
      href,
    };
  }

  // Preview mode: strictly read from the project's actual payment plan in CommercialState
  const plan = input.commercial?.paymentPlans.find((p) => p.projectId === input.projectId);
  if (!plan || plan.installments.length === 0) {
    return {
      label: 'Balance unavailable',
      tone: 'muted',
      amountPaise: null,
      available: false,
      detail: 'No billing schedule recorded for this book yet. Open Commercial to review.',
      href,
    };
  }

  const totalPaise = plan.installments.reduce(
    (sum, inst) => sum + Math.round(inst.amountInr * 100),
    0,
  );
  const paidPaise = plan.installments.reduce(
    (sum, inst) => sum + Math.round(inst.paidInr * 100),
    0,
  );
  const outstandingPaise = Math.max(0, totalPaise - paidPaise);

  if (totalPaise <= 0) {
    return {
      label: 'Balance unavailable',
      tone: 'muted',
      amountPaise: null,
      available: false,
      detail: 'Open Commercial to review billing records.',
      href,
    };
  }

  if (outstandingPaise > 0) {
    return {
      label: `${formatInrFromPaise(outstandingPaise)} due`,
      tone: 'attention',
      amountPaise: outstandingPaise,
      available: true,
      detail: `${formatInrFromPaise(paidPaise)} paid of ${formatInrFromPaise(totalPaise)} scheduled.`,
      href,
    };
  }

  return {
    label: 'Fully paid',
    tone: 'done',
    amountPaise: 0,
    available: true,
    detail: `${formatInrFromPaise(totalPaise)} paid in full.`,
    href,
  };
}

export function computeProjectHeaderIndicators(input: {
  project: Project;
  summary: BookProductionSummary;
  draftParts: BookDraftPart[];
  cover?: BookCoverState;
  isbnRecords?: Record<string, EditionIsbnRecord>;
  connected: boolean;
  connectedPlan?: CommercialPlan | null;
  connectedBalanceLoading?: boolean;
  connectedBalanceError?: boolean;
  commercial?: CommercialState;
}): ProjectHeaderIndicators {
  const { project, summary, draftParts, cover, isbnRecords } = input;

  /* A. ISBN Status */
  const editions = project.editions;
  const records = editions.map((ed) =>
    ensureEditionIsbnRecord(isbnRecords ?? {}, ed, project.publishedDemo),
  );
  const requiredRecords = records.filter((r) => r.status !== 'not_required');

  let isbn: ProjectHeaderIndicators['isbn'];
  if (editions.length === 0) {
    isbn = {
      label: 'Not applied',
      tone: 'muted',
      detail: 'Add an edition in ISBN to begin tracking.',
    };
  } else if (requiredRecords.length === 0) {
    isbn = {
      label: 'Not required',
      tone: 'muted',
      detail: 'ISBN is marked not required for current editions.',
    };
  } else {
    const receivedCount = requiredRecords.filter((r) => r.status === 'isbn_received').length;
    const awaitingCount = requiredRecords.filter((r) => r.status === 'awaiting_allotment').length;
    if (receivedCount === requiredRecords.length) {
      isbn = {
        label: 'ISBN received',
        tone: 'done',
        detail:
          requiredRecords.length > 1
            ? `All ${requiredRecords.length} editions have received ISBNs.`
            : requiredRecords[0]?.isbnNumber || 'ISBN recorded.',
      };
    } else if (receivedCount > 0) {
      isbn = {
        label: `${receivedCount} of ${requiredRecords.length} received`,
        tone: 'active',
        detail: `${receivedCount} received, ${requiredRecords.length - receivedCount} pending.`,
      };
    } else if (awaitingCount > 0) {
      isbn = {
        label: 'Awaiting allotment',
        tone: 'waiting',
        detail:
          requiredRecords.length > 1
            ? `${awaitingCount} of ${requiredRecords.length} editions awaiting government allotment.`
            : 'Application submitted. Awaiting official ISBN allotment.',
      };
    } else {
      isbn = {
        label: 'Not applied',
        tone: 'muted',
        detail: 'Mark as applied once the government ISBN application is submitted.',
      };
    }
  }

  /* B. Remaining Balance */
  const balance = computeAuthoritativeBalanceIndicator({
    projectId: project.id,
    connected: input.connected,
    connectedPlan: input.connectedPlan,
    connectedLoading: input.connectedBalanceLoading,
    connectedError: input.connectedBalanceError,
    commercial: input.commercial,
  });

  /* C. Pending Author Approvals */
  const items: PendingApprovalItem[] = [];

  if (cover) {
    if (cover.approvalStatus === 'awaiting_selection' || cover.approvalStatus === 'concept_selected') {
      items.push({
        id: 'cover-approval',
        label: 'Book Cover',
        stage: 'cover',
        kind: 'awaiting',
        statusLabel:
          cover.approvalStatus === 'concept_selected'
            ? 'Concept chosen · final approval pending'
            : 'Awaiting author review',
        detail:
          cover.approvalStatus === 'concept_selected' && cover.selectedSlot
            ? `Author preferred ${COVER_SLOT_LABELS[cover.selectedSlot]}.`
            : 'Cover samples sent to author.',
      });
    } else if (cover.approvalStatus === 'changes_requested') {
      items.push({
        id: 'cover-changes',
        label: 'Book Cover',
        stage: 'cover',
        kind: 'changes_requested',
        statusLabel: 'Changes requested',
        detail: cover.authorFeedback || 'Author asked for cover updates.',
      });
    }
  } else if (summary.stages.cover.status === 'waiting') {
    items.push({
      id: 'cover-approval',
      label: 'Book Cover',
      stage: 'cover',
      kind: 'awaiting',
      statusLabel: 'Awaiting approval',
      detail: summary.stages.cover.detail,
    });
  } else if (summary.stages.cover.status === 'attention') {
    items.push({
      id: 'cover-changes',
      label: 'Book Cover',
      stage: 'cover',
      kind: 'changes_requested',
      statusLabel: summary.stages.cover.statusLabel,
      detail: summary.stages.cover.detail,
    });
  }

  for (const part of draftParts) {
    if (part.status === 'awaiting_approval') {
      items.push({
        id: `draft-${part.id}`,
        label: `${part.label} (${part.pageRange})`,
        stage: 'draft',
        kind: 'awaiting',
        statusLabel: 'Awaiting approval',
        detail: part.fileName || 'Draft sent to author.',
      });
    } else if (part.status === 'changes_requested') {
      items.push({
        id: `draft-${part.id}`,
        label: `${part.label} (${part.pageRange})`,
        stage: 'draft',
        kind: 'changes_requested',
        statusLabel: 'Changes requested',
        detail: part.feedback || 'Author requested updates.',
      });
    }
  }

  if (summary.stages['final-approval'].status === 'waiting') {
    items.push({
      id: 'final-approval-wait',
      label: 'Final Approval',
      stage: 'final-approval',
      kind: 'awaiting',
      statusLabel: 'Awaiting approval',
      detail: 'Complete book sent for final author confirmation.',
    });
  }

  const awaitingCount = items.filter((item) => item.kind === 'awaiting').length;
  const changesCount = items.filter((item) => item.kind === 'changes_requested').length;
  const anyApproved =
    summary.stages.cover.status === 'done' ||
    summary.stages['final-approval'].status === 'done' ||
    draftParts.some((p) => p.status === 'approved');

  const pendingApprovals: ProjectHeaderIndicators['pendingApprovals'] =
    awaitingCount > 0
      ? {
          count: awaitingCount,
          label: `${awaitingCount} approval${awaitingCount === 1 ? '' : 's'} pending`,
          tone: 'waiting',
          items,
        }
      : changesCount > 0
        ? {
            count: changesCount,
            label: 'Changes requested',
            tone: 'attention',
            items,
          }
        : anyApproved
          ? {
              count: 0,
              label: 'All reviewed',
              tone: 'done',
              items,
            }
          : {
              count: 0,
              label: 'No pending approvals',
              tone: 'muted',
              items,
            };

  return { isbn, balance, pendingApprovals };
}

/* -------------------------------------------------------------------------- */
/* Actual Book Production Progress & Safeguards                               */
/* -------------------------------------------------------------------------- */

export type BookStageStatus = 'done' | 'attention' | 'waiting' | 'active' | 'upcoming';

export interface BookStageSummary {
  id: BookStageId;
  label: string;
  status: BookStageStatus;
  statusLabel: string;
  detail: string;
}

export interface BookSafeguardCheck {
  id: string;
  label: string;
  satisfied: boolean;
  detail: string;
  externalHref?: string;
  externalLabel?: string;
}

export interface PublishingMilestoneStep {
  id: 'ready_for_printing' | 'printing_completed' | 'published' | 'available_online';
  label: string;
  done: boolean;
  completedAt: string | null;
  detail: string;
  actionLabel: string;
}

export interface BookProductionSummary {
  completedStages: number;
  totalStages: number;
  stages: Record<BookStageId, BookStageSummary>;
  stageList: BookStageSummary[];
  currentStage: BookStageId;
  currentStageLabel: string;
  pendingAction: string;
  nextAction: {
    stage: BookStageId;
    title: string;
    detail: string;
    buttonLabel: string;
  };
  safeguards: BookSafeguardCheck[];
  allSafeguardsSatisfied: boolean;
  finalReviewReady: boolean;
  finalProofCurrent: boolean;
  publishingSteps: PublishingMilestoneStep[];
  expectedCompletion: string;
  hasAttentionItem: boolean;
}

function getConnectedMilestone(
  project: Project,
  id: WorkflowMilestoneId,
): WorkflowMilestone | undefined {
  if (!project.milestones) return undefined;
  if (Array.isArray(project.milestones)) {
    return project.milestones.find((m) => m.id === id);
  }
  return project.milestones[id];
}

export function computeBookProductionSummary(
  project: Project,
  agreements: AgreementState,
  ops: OpsState,
  demo: boolean,
  submissions?: AuthorSubmissionsState,
  draftParts?: BookDraftPart[],
  isbnRecords?: Record<string, EditionIsbnRecord>,
  coverState?: BookCoverState,
  publishingProgress?: PublishingProgressState,
): BookProductionSummary {
  const journey = summarizePublishingJourney(project, agreements, ops, demo);
  const proofs = currentProofs(project);

  /* 1. Manuscript */
  const manuscriptSubmissions = (submissions?.manuscripts ?? [])
    .filter((m) => m.projectId === project.id)
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const latestSubmittedMs = manuscriptSubmissions[0];
  const latestVersionMs = currentVersion(project, 'manuscript', null);
  const connectedMs = getConnectedMilestone(project, 'manuscript_review');
  const manuscriptApproved =
    project.publishedDemo ||
    Boolean(project.finalManuscriptId) ||
    latestSubmittedMs?.reviewStatus === 'approved' ||
    connectedMs?.state === 'approved';
  const manuscriptNeedsRevision =
    !manuscriptApproved &&
    (latestSubmittedMs?.reviewStatus === 'revision_requested' ||
      connectedMs?.state === 'changes_requested' ||
      project.stage === 'revision_required');
  const manuscriptPresent = Boolean(latestSubmittedMs || latestVersionMs);

  const manuscriptStage: BookStageSummary = manuscriptApproved
    ? {
        id: 'manuscript',
        label: 'Manuscript',
        status: 'done',
        statusLabel: 'Approved',
        detail: latestVersionMs
          ? `${latestVersionMs.name} approved`
          : latestSubmittedMs
            ? `${latestSubmittedMs.fileName} approved`
            : 'Final manuscript approved',
      }
    : manuscriptNeedsRevision
      ? {
          id: 'manuscript',
          label: 'Manuscript',
          status: 'attention',
          statusLabel: 'Corrections requested',
          detail: 'Waiting for revised manuscript from author.',
        }
      : manuscriptPresent
        ? {
            id: 'manuscript',
            label: 'Manuscript',
            status: 'active',
            statusLabel: 'In review',
            detail: `${latestSubmittedMs?.fileName ?? latestVersionMs?.name} ready for review.`,
          }
        : {
            id: 'manuscript',
            label: 'Manuscript',
            status: 'upcoming',
            statusLabel: 'Not started',
            detail: 'Upload or receive the author manuscript.',
          };

  /* 2. Book Cover */
  const coverVersions = project.versions.filter(
    (v) => v.kind === 'front_cover' || v.kind === 'print_cover',
  );
  const latestCover = coverVersions.at(-1);
  const coverProof = latestCover
    ? proofs.find((pr) => pr.versionId === latestCover.id)
    : undefined;
  const coverBrief = submissions?.coverBriefs.find((b) => b.projectId === project.id);
  const connectedCover = getConnectedMilestone(project, 'cover_design');
  const availableSamples = coverState ? getAvailableCoverSamples(coverState) : [];
  const hasPreferences = Boolean(
    coverBrief ||
      coverState?.preferences.concept ||
      coverState?.preferences.style ||
      coverState?.preferences.colors ||
      coverState?.preferences.suggestions ||
      (coverState?.preferences.referenceImages.length ?? 0) > 0,
  );

  const coverApproved = coverState
    ? project.publishedDemo || coverState.approvalStatus === 'approved'
    : project.publishedDemo ||
      coverProof?.state === 'approved_demo' ||
      connectedCover?.state === 'approved';
  const coverChangesRequested = coverState
    ? !coverApproved && coverState.approvalStatus === 'changes_requested'
    : !coverApproved &&
      (coverProof?.state === 'changes_requested' || connectedCover?.state === 'changes_requested');
  const coverNeedsReapproval = coverState
    ? !coverApproved && coverState.approvalStatus === 'approval_needed_again'
    : false;
  const coverAwaitingAuthor = coverState
    ? !coverApproved &&
      (coverState.approvalStatus === 'awaiting_selection' ||
        coverState.approvalStatus === 'concept_selected')
    : !coverApproved &&
      (coverProof?.state === 'pending' || connectedCover?.state === 'awaiting_author');

  const coverStage: BookStageSummary = coverApproved
    ? {
        id: 'cover',
        label: 'Book Cover',
        status: 'done',
        statusLabel: 'Approved',
        detail:
          coverState?.approvedSlot && coverState.samples[coverState.approvedSlot].fileName
            ? `${COVER_SLOT_LABELS[coverState.approvedSlot]} approved`
            : latestCover
              ? `${latestCover.name} approved`
              : 'Cover approved',
      }
    : coverChangesRequested
      ? {
          id: 'cover',
          label: 'Book Cover',
          status: 'attention',
          statusLabel: 'Changes requested',
          detail: coverState?.authorFeedback
            ? `Author note: ${coverState.authorFeedback}`
            : 'Upload a revised cover design and resend for approval.',
        }
      : coverNeedsReapproval
        ? {
            id: 'cover',
            label: 'Book Cover',
            status: 'attention',
            statusLabel: 'Approval needed again',
            detail: 'Cover artwork was updated — send the latest option to the author.',
          }
        : coverAwaitingAuthor
          ? {
              id: 'cover',
              label: 'Book Cover',
              status: 'waiting',
              statusLabel:
                coverState?.approvalStatus === 'concept_selected'
                  ? 'Option selected'
                  : 'Waiting for author',
              detail:
                coverState?.approvalStatus === 'concept_selected' && coverState.selectedSlot
                  ? `Author selected ${COVER_SLOT_LABELS[coverState.selectedSlot]} — awaiting final approval.`
                  : availableSamples.length > 0
                    ? `${availableSamples.length} cover option${availableSamples.length === 1 ? '' : 's'} sent to author.`
                    : latestCover
                      ? `${latestCover.name} sent to author.`
                      : 'Cover options sent to author.',
            }
          : availableSamples.length > 0 || latestCover
            ? {
                id: 'cover',
                label: 'Book Cover',
                status: 'active',
                statusLabel: 'Ready to send',
                detail:
                  availableSamples.length > 0
                    ? `${availableSamples.length} cover option${availableSamples.length === 1 ? '' : 's'} uploaded.`
                    : `${latestCover?.name} ready to send.`,
              }
            : hasPreferences
              ? {
                  id: 'cover',
                  label: 'Book Cover',
                  status: 'active',
                  statusLabel: 'Preferences received',
                  detail: 'Author shared cover ideas. Upload up to 3 cover options.',
                }
              : {
                  id: 'cover',
                  label: 'Book Cover',
                  status: 'upcoming',
                  statusLabel: 'Not started',
                  detail: 'Upload up to three cover design options for the author to review.',
                };

  /* 3. Book Draft */
  const interiorVersions = project.versions.filter(
    (v) => v.kind === 'interior' || v.kind === 'ebook_asset',
  );
  const latestInterior = interiorVersions.at(-1);
  const interiorProof = latestInterior
    ? proofs.find((pr) => pr.versionId === latestInterior.id)
    : undefined;
  const connectedLayout = getConnectedMilestone(project, 'interior_layout');
  const partsSummary = draftParts ? summarizeDraftParts(draftParts) : null;
  const hasPartActivity = Boolean(
    partsSummary && (partsSummary.uploadedCount > 0 || partsSummary.approvedCount > 0),
  );

  const draftApproved =
    project.publishedDemo ||
    (partsSummary ? partsSummary.allApproved : false) ||
    (!partsSummary &&
      (interiorProof?.state === 'approved_demo' || connectedLayout?.state === 'approved'));
  const draftNeedsChanges =
    !draftApproved &&
    ((partsSummary?.changesRequestedCount ?? 0) > 0 ||
      (partsSummary?.approvalNeededAgainCount ?? 0) > 0 ||
      interiorProof?.state === 'changes_requested' ||
      connectedLayout?.state === 'changes_requested');
  const draftAwaiting =
    !draftApproved &&
    ((partsSummary?.awaitingCount ?? 0) > 0 ||
      interiorProof?.state === 'pending' ||
      connectedLayout?.state === 'awaiting_author');

  const draftStage: BookStageSummary = draftApproved
    ? {
        id: 'draft',
        label: 'Book Draft',
        status: 'done',
        statusLabel: 'Approved',
        detail: partsSummary ? partsSummary.summaryText : 'Book draft approved',
      }
    : draftNeedsChanges
      ? {
          id: 'draft',
          label: 'Book Draft',
          status: 'attention',
          statusLabel:
            (partsSummary?.changesRequestedCount ?? 0) > 0
              ? 'Changes requested'
              : 'Approval needed again',
          detail: partsSummary
            ? `${partsSummary.summaryText} · Revised part needs action.`
            : 'Upload revised draft pages.',
        }
      : draftAwaiting
        ? {
            id: 'draft',
            label: 'Book Draft',
            status: 'waiting',
            statusLabel: 'Awaiting approval',
            detail: partsSummary
              ? `${partsSummary.summaryText} · ${partsSummary.awaitingCount} awaiting review.`
              : 'Waiting for author draft approval.',
          }
        : hasPartActivity || latestInterior
          ? {
              id: 'draft',
              label: 'Book Draft',
              status: 'active',
              statusLabel: 'In progress',
              detail: partsSummary ? partsSummary.summaryText : `${latestInterior?.name} uploaded.`,
            }
          : {
              id: 'draft',
              label: 'Book Draft',
              status: 'upcoming',
              statusLabel: 'Not started',
              detail: 'Upload formatted book parts and send them for approval.',
            };

  /* 4. ISBN */
  const editions = project.editions;
  const editionRecords = editions.map((ed) =>
    ensureEditionIsbnRecord(isbnRecords ?? {}, ed, project.publishedDemo),
  );
  const requiredEditions = editionRecords.filter((rec) => rec.status !== 'not_required');
  const isbnReceivedCount = requiredEditions.filter((rec) => rec.status === 'isbn_received').length;
  const isbnAwaitingCount = requiredEditions.filter(
    (rec) => rec.status === 'awaiting_allotment',
  ).length;
  const isbnDone =
    project.publishedDemo ||
    (editions.length > 0 &&
      (requiredEditions.length === 0 || isbnReceivedCount === requiredEditions.length));

  const isbnStage: BookStageSummary = isbnDone
    ? {
        id: 'isbn',
        label: 'ISBN',
        status: 'done',
        statusLabel: requiredEditions.length === 0 ? 'Not required' : 'ISBN received',
        detail:
          requiredEditions.length === 0
            ? 'ISBN not required for current editions.'
            : `ISBN received for ${isbnReceivedCount} of ${requiredEditions.length} edition${requiredEditions.length === 1 ? '' : 's'}.`,
      }
    : isbnAwaitingCount > 0
      ? {
          id: 'isbn',
          label: 'ISBN',
          status: 'waiting',
          statusLabel: 'Awaiting allotment',
          detail: `${isbnAwaitingCount} edition${isbnAwaitingCount === 1 ? '' : 's'} awaiting government ISBN allotment.`,
        }
      : editions.length > 0
        ? {
            id: 'isbn',
            label: 'ISBN',
            status: 'active',
            statusLabel: 'Not applied',
            detail: `${editions.map((e) => formats[e.format]).join(', ')} ready for ISBN application.`,
          }
        : {
            id: 'isbn',
            label: 'ISBN',
            status: 'upcoming',
            statusLabel: 'Not applied',
            detail: 'Add an edition format to track its ISBN application.',
          };

  /* 5. Final Approval + Mandatory Safeguards */
  const agreementMilestone = journey.milestones.find((m) => m.id === 'agreement');
  const paymentMilestone = journey.milestones.find((m) => m.id === 'payment');
  const agreementSatisfied =
    project.publishedDemo ||
    Boolean(
      agreementMilestone &&
        agreementMilestone.steps.length > 0 &&
        agreementMilestone.steps.every((step) => step.done),
    );
  const paymentSatisfied =
    project.publishedDemo ||
    Boolean(
      paymentMilestone &&
        paymentMilestone.steps.length > 0 &&
        paymentMilestone.steps.every((step) => step.done),
    );
  const connectedAuthorProof = getConnectedMilestone(project, 'author_proof');
  const connectedFinalFiles = getConnectedMilestone(project, 'final_files');

  const safeguards: BookSafeguardCheck[] = [
    {
      id: 'manuscript',
      label: 'Final manuscript approved',
      satisfied: manuscriptApproved,
      detail: manuscriptApproved ? 'Approved' : 'Approve the final manuscript first.',
    },
    {
      id: 'cover',
      label: 'Book cover approved',
      satisfied: coverApproved,
      detail: coverApproved ? 'Approved' : 'Confirm author approval on the final cover design.',
    },
    {
      id: 'draft',
      label: 'Book draft approved',
      satisfied: draftApproved,
      detail: draftApproved
        ? 'Approved'
        : partsSummary
          ? partsSummary.summaryText
          : 'Complete approval for all book draft parts.',
    },
    {
      id: 'isbn',
      label: 'ISBN received for editions',
      satisfied: isbnDone,
      detail: isbnDone ? 'ISBN received' : 'Record the official ISBN and allotment letter for each edition.',
    },
    {
      id: 'agreement',
      label: 'Publishing agreement signed',
      satisfied: agreementSatisfied,
      detail: agreementSatisfied
        ? 'Signed'
        : 'Managed in Agreements — required before final release.',
      externalHref: `#/agreements/${encodeURIComponent(project.id)}`,
      externalLabel: 'Open Agreements',
    },
    {
      id: 'payment',
      label: 'Payment check cleared',
      satisfied: paymentSatisfied,
      detail: paymentSatisfied
        ? 'Verified'
        : 'Managed in Commercial — required before final release.',
      externalHref: '#/commercial',
      externalLabel: 'Open Commercial',
    },
  ];

  if (journey.staleProofs.length > 0) {
    safeguards.push({
      id: 'stale-proofs',
      label: 'Latest files approved',
      satisfied: false,
      detail: 'Approval needed again because a newer file was uploaded.',
    });
  }

  const allSafeguardsSatisfied = safeguards.every((s) => s.satisfied);
  // Keep the final-review decision tied to the precise files, not unrelated record updates.
  const finalReviewReady = safeguards.filter(item => ['manuscript','cover','draft','isbn'].includes(item.id)).every(item => item.satisfied);
  const currentSource = JSON.stringify([
    project.finalManuscriptId ?? null, connectedMs?.fileId ?? null,
    coverState?.approvedFileId ?? null, coverState?.approvedVersion ?? null,
    (draftParts ?? []).map(part => [part.id,part.fileId??null,part.version??null,part.label??'',part.pageRange??'']),
    (project.editions??[]).map(edition => [edition.id,isbnRecords?.[edition.id]?.status??null,isbnRecords?.[edition.id]?.isbnNumber??'',isbnRecords?.[edition.id]?.allotmentFileId??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
  ]);
  const finalProofCurrent = demo || (finalReviewReady && connectedAuthorProof?.productionSource === currentSource);
  const finalApprovalDone = project.publishedDemo || (demo
    ? allSafeguardsSatisfied && journey.finalReviewGate.blockers.length === 0
    : finalProofCurrent && connectedAuthorProof?.state === 'approved' && connectedFinalFiles?.state === 'approved');
  const finalApprovalWaiting =
    !finalApprovalDone && finalProofCurrent && connectedAuthorProof?.state === 'awaiting_author';
  const finalApprovalNeedsAttention =
    !finalApprovalDone &&
    (journey.staleProofs.length > 0 ||
      connectedAuthorProof?.state === 'changes_requested' ||
      (manuscriptApproved && coverApproved && draftApproved && !allSafeguardsSatisfied));

  const finalApprovalStage: BookStageSummary = finalApprovalDone
    ? {
        id: 'final-approval',
        label: 'Final Approval',
        status: 'done',
        statusLabel: 'Approved',
        detail: 'Author confirmed the complete book for publishing.',
      }
    : finalApprovalWaiting
      ? {
          id: 'final-approval',
          label: 'Final Approval',
          status: 'waiting',
          statusLabel: 'Awaiting approval',
          detail: 'Final book sent for author confirmation.',
        }
      : finalApprovalNeedsAttention
        ? {
            id: 'final-approval',
            label: 'Final Approval',
            status: 'attention',
            statusLabel: 'Needs attention',
            detail: 'Review pending checks before sending the final book.',
          }
        : manuscriptApproved && coverApproved && draftApproved
          ? {
              id: 'final-approval',
              label: 'Final Approval',
              status: 'active',
              statusLabel: 'Ready to send',
              detail: 'Send the final cover and complete book PDF for approval.',
            }
          : {
              id: 'final-approval',
              label: 'Final Approval',
              status: 'upcoming',
              statusLabel: 'Waiting on earlier steps',
              detail: 'Complete manuscript, cover, and book draft first.',
            };

  /* 6. Publishing (4-Step Vertical Checklist + Online Availability) */
  const prints = ops.runs.filter((pr) => pr.projectId === project.id);
  const catalogueLiveLinks = ops.catalogue.filter(
    (c) => c.projectId === project.id && c.state === 'published_demo' && Boolean(c.purchaseUrl),
  );
  const platformLiveCount = publishingProgress
    ? Object.values(publishingProgress.platformLinks).filter((l) => l.status === 'live' && l.url).length
    : catalogueLiveLinks.length;
  const totalLiveLinks = Math.max(platformLiveCount, catalogueLiveLinks.length);

  const connectedPrint = getConnectedMilestone(project, 'print_readiness');
  const connectedPub = getConnectedMilestone(project, 'publication_readiness');

  const fallbackAt = project.events.at(-1)?.at ?? project.plan.capturedAt ?? null;

  const readyForPrintingAt =
    publishingProgress?.readyForPrintingAt ??
    (finalApprovalDone || prints.length > 0 || connectedPrint?.state === 'approved' || project.publishedDemo
      ? fallbackAt
      : null);
  const readyForPrinting = Boolean(readyForPrintingAt);

  const printingCompletedAt =
    publishingProgress?.printingCompletedAt ??
    (prints.some((pr) => pr.state === 'completed') || project.publishedDemo ? fallbackAt : null);
  const printingCompleted = Boolean(printingCompletedAt);

  const publishedAt =
    publishingProgress?.publishedAt ??
    (project.publishedDemo || connectedPub?.state === 'approved' ? fallbackAt : null);
  const publishedDone = Boolean(publishedAt);

  const availableOnlineAt =
    totalLiveLinks > 0 ? publishingProgress?.availableOnlineAt ?? fallbackAt : null;
  const availableOnline = totalLiveLinks > 0;

  const publishingSteps: PublishingMilestoneStep[] = [
    {
      id: 'ready_for_printing',
      label: 'Ready for printing',
      done: readyForPrinting,
      completedAt: readyForPrintingAt,
      detail: readyForPrinting
        ? 'Final files cleared for print production.'
        : 'Complete final approval and required checks to mark ready for printing.',
      actionLabel: 'Mark ready for printing',
    },
    {
      id: 'printing_completed',
      label: 'Printing completed',
      done: printingCompleted,
      completedAt: printingCompletedAt,
      detail: printingCompleted
        ? 'Printing marked complete.'
        : prints.length > 0
          ? `${prints.length} print run${prints.length === 1 ? '' : 's'} tracked in Books.`
          : 'Mark complete once copies are printed. Print runs are managed in Books.',
      actionLabel: 'Mark printing complete',
    },
    {
      id: 'published',
      label: 'Published',
      done: publishedDone,
      completedAt: publishedAt,
      detail: publishedDone
        ? 'Book marked as published.'
        : 'Mark published once printing and release checks are finished.',
      actionLabel: 'Mark published',
    },
    {
      id: 'available_online',
      label: 'Available online',
      done: availableOnline,
      completedAt: availableOnlineAt,
      detail: availableOnline
        ? `${totalLiveLinks} verified bookstore link${totalLiveLinks === 1 ? '' : 's'} live.`
        : 'Add public bookstore links below once listings go live.',
      actionLabel: 'Update publication links',
    },
  ];

  const publishingDone = publishedDone && (availableOnline || project.publishedDemo);
  const publishingStage: BookStageSummary = publishingDone
    ? {
        id: 'publishing',
        label: 'Publishing',
        status: 'done',
        statusLabel: availableOnline ? 'Available online' : 'Published',
        detail: availableOnline
          ? `${totalLiveLinks} live store link${totalLiveLinks === 1 ? '' : 's'}.`
          : 'Published — add online store links when live.',
      }
    : readyForPrinting
      ? {
          id: 'publishing',
          label: 'Publishing',
          status: 'active',
          statusLabel: publishedDone
            ? 'Published'
            : printingCompleted
              ? 'Printing completed'
              : 'Ready for printing',
          detail: 'Update publishing progress and online store links.',
        }
      : {
          id: 'publishing',
          label: 'Publishing',
          status: 'upcoming',
          statusLabel: 'Not started',
          detail: 'Opens once final approval is complete.',
        };

  const stages: Record<BookStageId, BookStageSummary> = {
    manuscript: manuscriptStage,
    cover: coverStage,
    draft: draftStage,
    isbn: isbnStage,
    'final-approval': finalApprovalStage,
    publishing: publishingStage,
  };

  const stageList = BOOK_STAGES.map((def) => stages[def.id]);
  const completedStages = stageList.filter((s) => s.status === 'done').length;
  const firstIncomplete = stageList.find((s) => s.status !== 'done') ?? publishingStage;
  const currentStage = firstIncomplete.id;

  let pendingAction = 'All steps complete';
  let nextAction = {
    stage: 'publishing' as BookStageId,
    title: 'Book published',
    detail: availableOnline
      ? 'Review online store links or manage print copies in Books.'
      : 'Add public bookstore links once listings are live.',
    buttonLabel: 'Open Publishing',
  };

  if (manuscriptStage.status !== 'done') {
    pendingAction = manuscriptPresent
      ? manuscriptNeedsRevision
        ? 'Waiting for revised manuscript'
        : 'Review and approve manuscript'
      : 'Upload manuscript';
    nextAction = {
      stage: 'manuscript',
      title: pendingAction,
      detail: manuscriptStage.detail,
      buttonLabel: manuscriptPresent ? 'Review manuscript' : 'Upload manuscript',
    };
  } else if (coverStage.status !== 'done') {
    pendingAction = coverAwaitingAuthor
      ? 'Waiting for author on cover'
      : coverChangesRequested
        ? 'Upload revised cover design'
        : coverNeedsReapproval
          ? 'Resend updated cover for approval'
          : availableSamples.length > 0 || latestCover
            ? 'Send cover options to author'
            : 'Upload cover options';
    nextAction = {
      stage: 'cover',
      title: pendingAction,
      detail: coverStage.detail,
      buttonLabel: availableSamples.length > 0 || latestCover ? 'Open Book Cover' : 'Upload cover options',
    };
  } else if (draftStage.status !== 'done') {
    pendingAction = draftAwaiting
      ? 'Waiting for author on book draft'
      : draftNeedsChanges
        ? 'Upload revised draft part'
        : 'Upload and send book draft parts';
    nextAction = {
      stage: 'draft',
      title: pendingAction,
      detail: draftStage.detail,
      buttonLabel: 'Open Book Draft',
    };
  } else if (isbnStage.status !== 'done') {
    pendingAction =
      isbnAwaitingCount > 0 ? 'Record received ISBN & allotment letter' : 'Apply for ISBN';
    nextAction = {
      stage: 'isbn',
      title: pendingAction,
      detail: isbnStage.detail,
      buttonLabel: 'Open ISBN',
    };
  } else if (finalApprovalStage.status !== 'done') {
    pendingAction = finalApprovalWaiting
      ? 'Waiting for author final approval'
      : allSafeguardsSatisfied
        ? 'Send final book for approval'
        : 'Review pending final checks';
    nextAction = {
      stage: 'final-approval',
      title: pendingAction,
      detail: finalApprovalStage.detail,
      buttonLabel: 'Open Final Approval',
    };
  } else if (!availableOnline) {
    pendingAction = 'Add online store links';
    nextAction = {
      stage: 'publishing',
      title: 'Add online bookstore links',
      detail: 'Add public Flipkart, Amazon, Google Play Books, or Kindle store links once live.',
      buttonLabel: 'Open Publishing',
    };
  }

  return {
    completedStages,
    totalStages: BOOK_STAGES.length,
    stages,
    stageList,
    currentStage,
    currentStageLabel: stages[currentStage].label,
    pendingAction,
    nextAction,
    safeguards,
    allSafeguardsSatisfied,
    finalReviewReady,
    finalProofCurrent,
    publishingSteps,
    expectedCompletion: formatExpectedDate(project.target),
    hasAttentionItem: stageList.some((s) => s.status === 'attention'),
  };
}


/* -------------------------------------------------------------------------- */
/* Clean 7-Step Linear Book Project Workflow (Admin <-> Author Synced)        */
/* -------------------------------------------------------------------------- */

export type SimpleBookStepId =
  | 'manuscript'
  | 'cover-idea'
  | 'proof-approval'
  | 'cover-approval'
  | 'isbn'
  | 'author-copies'
  | 'published-links';

export const SIMPLE_BOOK_STEPS: readonly {
  id: SimpleBookStepId;
  order: number;
  label: string;
  description: string;
}[] = [
  {
    id: 'manuscript',
    order: 1,
    label: 'Manuscript',
    description: 'Upload DOCX / Word, PDF (up to 20 MB), or share a Google Drive link.',
  },
  {
    id: 'cover-idea',
    order: 2,
    label: 'Cover Idea',
    description: 'Describe your cover concept in up to 3 fields or attach a reference image.',
  },
  {
    id: 'proof-approval',
    order: 3,
    label: 'Formatted Proof Approval',
    description: 'Download the formatted manuscript proof to approve or submit up to 2 rounds of corrections.',
  },
  {
    id: 'cover-approval',
    order: 4,
    label: 'Cover Approval',
    description: 'Download all 3 cover options and approve 1 final cover.',
  },
  {
    id: 'isbn',
    order: 5,
    label: 'ISBN',
    description: 'Track ISBN status (Awaiting Apply → Applied → Allotted) and download the allotment document.',
  },
  {
    id: 'author-copies',
    order: 6,
    label: 'Author Copies',
    description: 'Track complimentary author copies (Preparing → Prepared → Dispatched) and courier tracking ID.',
  },
  {
    id: 'published-links',
    order: 7,
    label: 'Published Links',
    description: 'Direct public store links once your book goes live.',
  },
] as const;

export const ISBN_TRACKER_LABELS: Record<IsbnEditionStatus, string> = {
  not_applied: 'Awaiting Apply',
  awaiting_allotment: 'Applied',
  isbn_received: 'Allotted',
  not_required: 'Not Applicable',
};

export type NormalizedAuthorCopiesStatus = 'not_applicable' | 'awaiting' | 'ready' | 'dispatched';

export const AUTHOR_COPIES_TRACKER_LABELS: Record<NormalizedAuthorCopiesStatus, string> = {
  not_applicable: 'Not Applicable',
  awaiting: 'Preparing',
  ready: 'Prepared',
  dispatched: 'Dispatched',
};

export function getPrimaryFormattedProof(
  draftParts: readonly BookDraftPart[] | undefined,
  project: Project,
): BookDraftPart {
  return draftParts?.[0] ?? createDefaultDraftParts(project)[0];
}

export function resolveFormattedProofRoundInfo(part: BookDraftPart): {
  currentRound: 1 | 2 | 3;
  attemptsUsed: number;
  attemptsRemaining: number;
  canRequestChanges: boolean;
  isFinalRound: boolean;
} {
  const attemptsUsed = Math.min(
    MAX_PROOF_CORRECTION_ATTEMPTS,
    Math.max(
      0,
      part.correctionAttemptsUsed ??
        part.history.filter((h) => h.status === 'changes_requested').length,
    ),
  );
  const currentRound = Math.min(MAX_PROOF_ROUNDS, attemptsUsed + 1) as 1 | 2 | 3;
  const attemptsRemaining = Math.max(0, MAX_PROOF_CORRECTION_ATTEMPTS - attemptsUsed);
  const isFinalRound = currentRound >= MAX_PROOF_ROUNDS;
  return {
    currentRound,
    attemptsUsed,
    attemptsRemaining,
    canRequestChanges: part.status === 'awaiting_approval' && !isFinalRound,
    isFinalRound,
  };
}

export function normalizeAuthorCopiesStatus(
  dispatch: AuthorCopiesDispatchInfo | undefined,
  includedCopiesCount?: number | null,
): NormalizedAuthorCopiesStatus {
  if (dispatch?.status === 'not_applicable') return 'not_applicable';
  if (
    includedCopiesCount === 0 &&
    (!dispatch ||
      (['pending', 'awaiting', 'preparing'].includes(dispatch.status) &&
        !dispatch.count &&
        !dispatch.trackingId))
  ) {
    return 'not_applicable';
  }
  if (dispatch?.status === 'dispatched' || dispatch?.status === 'delivered') return 'dispatched';
  if (
    dispatch?.status === 'prepared' ||
    dispatch?.status === 'ready' ||
    dispatch?.status === 'packing'
  ) {
    return 'ready';
  }
  return 'awaiting';
}


/* -------------------------------------------------------------------------- */
/* Admin 5-Section Consolidated Workspace & Effective ISBN Edition Resolver   */
/* -------------------------------------------------------------------------- */

export type AdminBookSectionId =
  | 'manuscript'
  | 'cover'
  | 'isbn'
  | 'author-copies'
  | 'published-links'
  | 'certificate';

export const ADMIN_BOOK_SECTIONS: readonly {
  id: AdminBookSectionId;
  order: number;
  label: string;
}[] = [
  { id: 'manuscript', order: 1, label: 'Manuscript' },
  { id: 'cover', order: 2, label: 'Cover' },
  { id: 'isbn', order: 3, label: 'ISBN' },
  { id: 'author-copies', order: 4, label: 'Author Copies' },
  { id: 'published-links', order: 5, label: 'Published Links' },
  { id: 'certificate', order: 6, label: 'Certificate' },
] as const;

export function resolveEffectiveIsbnEditions(
  project: Pick<Project, 'id' | 'editions' | 'publishedDemo'> | null | undefined,
  isbnRecords: Record<string, EditionIsbnRecord> | undefined,
  defaultStandardFormatsWhenEmpty = false,
): Array<{ edition: Edition; record: EditionIsbnRecord }> {
  if (!project) return [];
  const map = isbnRecords ?? {};
  const seenIds = new Set<string>();
  const result: Array<{ edition: Edition; record: EditionIsbnRecord }> = [];

  for (const ed of project.editions ?? []) {
    seenIds.add(ed.id);
    result.push({
      edition: ed,
      record: ensureEditionIsbnRecord(map, ed, Boolean(project.publishedDemo)),
    });
  }

  for (const [key, rec] of Object.entries(map)) {
    const id = rec?.editionId || key;
    if (!rec || seenIds.has(id)) continue;
    const rawFmt = String(rec.format || (id.includes('ebook') ? 'ebook' : 'paperback')).toLowerCase();
    const fmt = (['paperback', 'ebook', 'hardcover'].includes(rawFmt) ? rawFmt : 'paperback') as Edition['format'];
    const syntheticEd: Edition = {
      id,
      format: fmt,
      language: rec.language || project.editions?.[0]?.language || 'English',
      isbnStatus: rec.status === 'isbn_received' ? 'reviewed_demo' : 'not_recorded',
    };
    seenIds.add(id);
    result.push({
      edition: syntheticEd,
      record: { ...rec, editionId: id, format: fmt, language: syntheticEd.language },
    });
  }

  if (result.length === 0 && defaultStandardFormatsWhenEmpty) {
    const stdFormats: Array<Edition['format']> = ['paperback', 'ebook'];
    for (const fmt of stdFormats) {
      const id = `${project.id}-ed-${fmt}`;
      const ed: Edition = {
        id,
        format: fmt,
        language: 'English',
        isbnStatus: project.publishedDemo ? 'reviewed_demo' : 'not_recorded',
      };
      result.push({
        edition: ed,
        record: ensureEditionIsbnRecord(map, ed, Boolean(project.publishedDemo)),
      });
    }
  }

  return result;
}
