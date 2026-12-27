import {saveSignedAgreement,type SignedAgreementPdf} from '../../../../admin/src/domain/signedAgreementPdf';
import type { PublishingPlan } from '../../data/publishingData';

export type WorkspaceTabId =
  | 'overview'
  | 'manuscript'
  | 'cover'
  | 'editing'
  | 'production'
  | 'distribution'
  | 'royalties'
  | 'documents';

export const WORKSPACE_TAB_ORDER: readonly WorkspaceTabId[] = [
  'overview',
  'manuscript',
  'cover',
  'editing',
  'production',
  'distribution',
  'royalties',
  'documents',
] as const;

export type WorkspaceDetailGroup =
  | 'production'
  | 'submissions'
  | 'files'
  | 'commercial'
  | 'documents';

export const TAB_REQUIRED_DETAIL_GROUPS: Record<WorkspaceTabId, readonly WorkspaceDetailGroup[]> = {
  overview: ['production', 'submissions'],
  manuscript: ['submissions', 'files'],
  cover: ['production', 'submissions', 'files'],
  editing: ['production', 'submissions'],
  production: ['production', 'files'],
  distribution: ['production', 'commercial'],
  royalties: ['commercial'],
  documents: ['documents', 'files', 'production'],
};

export type ModuleAvailability = 'enabled' | 'locked' | 'not_included';

export interface WorkspaceModuleAccess {
  id: WorkspaceTabId;
  label: string;
  shortLabel: string;
  availability: ModuleAvailability;
  reason?: string;
  pendingCount: number;
}

/* -------------------------------------------------------------------------- */
/* Upload Validation Constants (mirroring apps/admin/server/submissions)      */
/* -------------------------------------------------------------------------- */

export const MANUSCRIPT_MAX_BYTES = 20_000_000; // 20 MB
export const COVER_REFERENCE_MAX_BYTES = 200_000; // 200 KB
export const MANUSCRIPT_ALLOWED_EXTENSIONS = ['.docx', '.pdf', '.txt'] as const;
export const COVER_REFERENCE_ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'] as const;

export function getFileExtensionLower(name: string): string {
  const clean = name.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx) : '';
}

export function validateClientUploadFile(
  file: Pick<File, 'name' | 'size'>,
  category: 'manuscript' | 'cover_reference_image',
): string | null {
  if (!file || !file.name?.trim()) return 'Select a file to upload.';
  if (!Number.isFinite(file.size) || file.size <= 0) return 'Selected file appears to be empty.';
  const ext = getFileExtensionLower(file.name);
  if (category === 'manuscript') {
    if (!(MANUSCRIPT_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
      return 'Only .docx, .pdf, or .txt manuscript files are permitted.';
    }
    if (file.size > MANUSCRIPT_MAX_BYTES) {
      return 'Manuscript files up to 20 MB can be uploaded directly. For larger files, share an external HTTPS link instead.';
    }
    return null;
  }
  if (!(COVER_REFERENCE_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return 'Cover reference images must be .jpg, .jpeg, .png, .webp, or .avif.';
  }
  if (file.size > COVER_REFERENCE_MAX_BYTES) {
    return 'Cover reference images must be 200 KB or smaller.';
  }
  return null;
}

export function validateExternalManuscriptUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'Enter an HTTPS manuscript link.';
  if (trimmed.length > 1000) return 'Link is too long.';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Enter a valid HTTPS link.';
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return 'Only secure HTTPS links without embedded credentials are permitted.';
  }
  if (/^(localhost|127\.|10\.|192\.168\.|0\.0\.0\.0|\[::1\])/i.test(parsed.hostname)) {
    return 'Enter a publicly reachable HTTPS link.';
  }
  const ext = getFileExtensionLower(parsed.pathname);
  if (ext && !(MANUSCRIPT_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return 'Linked manuscript file should be a .docx, .pdf, or .txt document.';
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Real Connected Backend Payloads (/api/v1/author-portal/workspace & ppms)   */
/* -------------------------------------------------------------------------- */

export interface WorkspaceMilestone {
  feedback?: string;
  id: string;
  label?: string;
  title?: string;
  state?: string;
  status?: string;
  actionRequired?: boolean;
  due?: string | null;
  fileId?: string | null;
}

export interface WorkspaceEdition {
  id: string;
  format: string;
  language: string;
  isbnStatus?: string;
}

export interface WorkspaceManuscriptVersion {
  id: string;
  kind: string;
  editionId?: string | null;
  number: number;
  name: string;
  at?: string;
}

export interface WorkspaceProofRecord {
  id?: string;
  fileId?: string | null;
  fileName?: string | null;
  version?: number;
  status?: string;
  at?: string;
}

export interface WorkspaceProject {
  id: string;
  authorId?: string;
  bookId?: string | null;
  title: string;
  target?: string | null;
  stage?: string;
  state?: string;
  isInternalTestRecord?: boolean;
  excludeFromCommercialReporting?: boolean;
  publishedDemo?: boolean;
  finalManuscriptId?: string | null;
  workflowRevision?: number;
  progress?: number;
  plan?: {
    planId?: string;
    name?: string;
    capturedAt?: string;
    source?: string;
    isInternalTestPlan?: boolean;
  };
  versions: WorkspaceManuscriptVersion[];
  editions: WorkspaceEdition[];
  proofs?: WorkspaceProofRecord[];
  milestones: WorkspaceMilestone[];
  actionRequired: string[];
}

export interface WorkspaceAgreement {
  id: string;
  projectId?: string | null;
  bookId?: string | null;
  status?: string;
  planPrice?: string | number | null;
  royaltyRateLabel?: string | null;
  paymentScheduleNote?: string | null;
  snapshot?: {
    title?: string;
    plan?: string;
    revision?: number;
    capturedAt?: string;
    terms?: {
      royaltyPrintPct?: number;
      royaltyEbookPct?: number;
      authorCopiesIncluded?: number;
      deliverables?: string[];
    };
  };
  execution?: {
    authorSignerName?: string;
    authorSignedAt?: string;
    publisherSignerName?: string;
    publisherApprovedAt?: string;
    verificationCode?: string;
  } | null;
}

export interface WorkspacePublishingRequest {
  id: string;
  projectId?: string | null;
  bookTitle?: string;
  stage?: string;
  status?: string;
  isInternalTestRecord?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkspaceRoyaltyStatement {
  authorId?: string;
  id: string;
  projectId: string;
  title?: string;
  format?: string;
  period: string;
  channel: string;
  units: number;
  netRate?: number;
  amount: number; // paise
  plan?: string;
  at?: string;
  status: string;
  royaltyRateLabel?: string;
  contractualRoyaltyTerms?: string;
  editionLabel?: string;
  isbn?: string;
  utrReference?: string;
  paymentDate?: string;
  publishedToAuthor?: boolean;
}

export interface WorkspacePendingAction {
  id: string;
  projectId: string;
  kind: string;
  recordId: string;
}

export interface AuthorPortalWorkspaceSnapshot {
  authorId: string;
  accountStatus: string;
  author: {
    id?: string;
    name?: string;
    penName?: string;
    planName?: string;
    executedAgreementIds?: string[];
    profileUnlockedByAgreementId?: string | null;
    profileUnlocked?: boolean;
    completion?: { unlocked?: boolean; sections?: { personal?: boolean; bank?: boolean } };
  };
  projects: WorkspaceProject[];
  agreements: WorkspaceAgreement[];
  publishingRequests: WorkspacePublishingRequest[];
  royalties: WorkspaceRoyaltyStatement[];
  actionRequired: WorkspacePendingAction[];
}

export interface ConnectedSubmissionRecord {
  id: string;
  kind: 'manuscript' | 'cover_brief' | 'profile_update' | 'author_correction';
  projectId: string;
  versionNumber: number;
  revision: number;
  workflowStatus:
    | 'pending_review'
    | 'under_review'
    | 'corrections_requested'
    | 'resubmitted'
    | 'approved'
    | 'rejected';
  submittedAt: string;
  authorFeedback: string;
  fileName?: string;
  externalUrl?: string;
  submissionNotes?: string;
  conceptDescription?: string;
  correctionText?: string;
  fileId?: string | null;
  supportingFileIds: string[];
  externalLinks: string[];
}

export interface ConnectedPrivateFile {
  id: string;
  name: string;
  size: number;
  category: string;
  version: number;
  status: 'awaiting_upload' | 'quarantined' | 'approved' | 'rejected';
  revision: number;
}

export interface ProductionDraftPart {
  id: string;
  title: string;
  order?: number;
  status: string;
  version?: number;
  fileId?: string | null;
  fileName?: string | null;
  updatedAt?: string | null;
  authorFeedback?: string | null;
  history?: Array<{
    version?: number;
    status?: string;
    fileId?: string | null;
    fileName?: string | null;
    note?: string | null;
    at?: string | null;
  }>;
}

export interface ProductionCoverSample {
  version?: number;
  label?: string;
  slot?: string;
  title?: string;
  fileId?: string | null;
  fileName?: string | null;
  uploadedAt?: string | null;
}

export interface ProductionCoverPreferences {
  concept?: string;
  style?: string;
  colors?: string;
  suggestions?: string;
  referenceFileIds?: string[];
  updatedAt?: string | null;
}

export interface ProductionCoverState {
  approvalStatus?: string;
  selectedSlot?: string | null;
  approvedFileId?: string | null;
  approvedAt?: string | null;
  version?: number;
  notes?: string | null;
  authorFeedback?: string | null;
  updatedAt?: string | null;
  preferences?: ProductionCoverPreferences;
  samples?: Record<string, ProductionCoverSample | undefined>;
}

export interface ProductionIsbnRecord {
  editionId?: string;
  format?: string;
  language?: string;
  status?: string;
  isbnNumber?: string | null;
  appliedAt?: string | null;
  allotmentFileId?: string | null;
  allotmentFileName?: string | null;
  allotmentUploadedAt?: string | null;
}

export interface ProductionPlatformLink {
  url?: string | null;
  updatedAt?: string | null;
}

export interface ProjectProductionSnapshot {
  draftParts: ProductionDraftPart[];
  cover: ProductionCoverState;
  isbnByEdition: Record<string, ProductionIsbnRecord | undefined>;
  publishing: {
    printingStatus?: string | null;
    publishedAt?: string | null;
    platformLinks: Record<string, ProductionPlatformLink | undefined>;
  };
}

export interface ProjectCopyEdition {
  editionId: string;
  format: string;
  included: number;
  allocated: number;
  remaining: number;
  unitPricePaise: number | null;
}

export interface ProjectCopyOrder {
  id: string;
  editionId: string;
  format?: string;
  status: string;
  paymentStatus: string;
  complimentaryQuantity?: number;
  paidQuantity?: number;
  totalQuantity: number;
  totalPaise: number;
  allocated: number;
  packed: number;
  dispatched: number;
  delivered: number;
  cancelled: number;
  inventoryPending: boolean;
  createdAt?: string;
  shipments: {
    id: string;
    courier: string;
    trackingNumber: string;
    quantity: number;
    deliveredAt: string | null;
  }[];
}

export interface ProjectSignedCommercialTerms {
  agreementId: string;
  includedAuthorCopies: number;
  royaltyTerms: string;
  productionScopeConfirmed: boolean;
  editions: { format: string; language: string; authorCopies: number }[];
}

export interface ProjectPaymentAcknowledgment {
  id: string;
  amountPaise: number;
  currency: 'INR';
  method: string;
  recordedAt: string;
  status: 'recorded' | 'verified' | 'refunded' | 'reversed';
  agreementId: string;
  projectId: string;
  isTaxDocument: false;
}

export interface ProjectWorkspaceDetails {
  production: ProjectProductionSnapshot | null;
  productionError: boolean;
  manuscripts: ConnectedSubmissionRecord[];
  coverBriefs: ConnectedSubmissionRecord[];
  corrections: ConnectedSubmissionRecord[];
  submissionsError: boolean;
  files: ConnectedPrivateFile[];
  filesError: boolean;
  copyEditions: ProjectCopyEdition[];
  copyOrders: ProjectCopyOrder[];
  signedTerms: ProjectSignedCommercialTerms | null;
  commercialError: boolean;
  paymentAcknowledgments: ProjectPaymentAcknowledgment[];
  agreementPdfRevision: number | null;
  documentsError?: boolean;
  gstInvoices?: ConnectedPrivateFile[];
  invoiceError?: boolean;
}

export function createEmptyProjectDetails(): ProjectWorkspaceDetails {
  return {
    production: null,
    productionError: false,
    manuscripts: [],
    coverBriefs: [],
    corrections: [],
    submissionsError: false,
    files: [],
    filesError: false,
    copyEditions: [],
    copyOrders: [],
    signedTerms: null,
    commercialError: false,
    paymentAcknowledgments: [],
    agreementPdfRevision: null,
    documentsError: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Safe URL, Plan Capability & Stage/Next-Action Evaluators (Pure & Testable) */
/* -------------------------------------------------------------------------- */

const DISTRIBUTION_PLATFORM_LABELS: Record<string, string> = {
  astralink: 'Astralink Bookstore',
  amazon: 'Amazon India',
  amazon_kindle: 'Amazon Kindle',
  kindle: 'Amazon Kindle',
  flipkart: 'Flipkart',
  google_play: 'Google Play Books',
  googlePlay: 'Google Play Books',
  kobo: 'Rakuten Kobo',
  apple_books: 'Apple Books',
};

export interface DistributionChannelStatus {
  key: string;
  label: string;
  editionScope: 'Print & eBook' | 'Print' | 'eBook';
  url: string | null;
  updatedAt: string | null;
  status: 'live' | 'pending';
}

const STANDARD_DISTRIBUTION_CHANNELS: ReadonlyArray<{
  key: string;
  aliases?: readonly string[];
  label: string;
  editionScope: 'Print & eBook' | 'Print' | 'eBook';
}> = [
  { key: 'astralink', label: 'Astralink Bookstore', editionScope: 'Print & eBook' },
  { key: 'amazon', label: 'Amazon India', editionScope: 'Print' },
  { key: 'flipkart', label: 'Flipkart', editionScope: 'Print' },
  { key: 'amazon_kindle', aliases: ['kindle'], label: 'Amazon Kindle', editionScope: 'eBook' },
  { key: 'google_play', aliases: ['googlePlay'], label: 'Google Play Books', editionScope: 'eBook' },
  { key: 'kobo', label: 'Rakuten Kobo', editionScope: 'eBook' },
  { key: 'apple_books', label: 'Apple Books', editionScope: 'eBook' },
];

export function isSafeExternalHttpsUrl(raw?: string | null): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractLiveDistributionLinks(
  production: ProjectProductionSnapshot | null,
): Array<{ key: string; label: string; url: string; updatedAt: string | null }> {
  if (!production?.publishing?.platformLinks) return [];
  const links: Array<{ key: string; label: string; url: string; updatedAt: string | null }> = [];
  for (const [key, entry] of Object.entries(production.publishing.platformLinks)) {
    if (!entry || !isSafeExternalHttpsUrl(entry.url)) continue;
    const label =
      DISTRIBUTION_PLATFORM_LABELS[key] ??
      key
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
    links.push({
      key,
      label,
      url: entry.url.trim(),
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null,
    });
  }
  return links;
}

export function buildDistributionChannelList(
  production: ProjectProductionSnapshot | null,
  ebookOnly: boolean,
): DistributionChannelStatus[] {
  const rawLinks = production?.publishing?.platformLinks ?? {};
  const consumed = new Set<string>();
  const rows: DistributionChannelStatus[] = [];

  for (const ch of STANDARD_DISTRIBUTION_CHANNELS) {
    if (ebookOnly && ch.editionScope === 'Print') continue;
    const candidateKeys = [ch.key, ...(ch.aliases ?? [])];
    let matchedUrl: string | null = null;
    let matchedUpdatedAt: string | null = null;
    for (const k of candidateKeys) {
      const entry = rawLinks[k];
      if (entry) consumed.add(k);
      if (!matchedUrl && entry && isSafeExternalHttpsUrl(entry.url)) {
        matchedUrl = entry.url.trim();
        matchedUpdatedAt = typeof entry.updatedAt === 'string' ? entry.updatedAt : null;
      }
    }
    rows.push({
      key: ch.key,
      label: ch.label,
      editionScope: ch.editionScope,
      url: matchedUrl,
      updatedAt: matchedUpdatedAt,
      status: matchedUrl ? 'live' : 'pending',
    });
  }

  // Append any additional verified HTTPS platform links recorded by Admin
  for (const [key, entry] of Object.entries(rawLinks)) {
    if (consumed.has(key)) continue;
    if (!entry || !isSafeExternalHttpsUrl(entry.url)) continue;
    rows.push({
      key,
      label:
        DISTRIBUTION_PLATFORM_LABELS[key] ??
        key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
      editionScope: ebookOnly ? 'eBook' : 'Print & eBook',
      url: entry.url.trim(),
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : null,
      status: 'live',
    });
  }

  return rows;
}

export function isEbookOnlyPlan(
  plan?: PublishingPlan | null,
  planName?: string | null,
  project?: WorkspaceProject | null,
  signedTerms?: ProjectSignedCommercialTerms | null,
): boolean {
  if (project?.isInternalTestRecord === true || project?.plan?.planId === 'internal_test_v1') {
    return false;
  }
  if (signedTerms?.editions && signedTerms.editions.length > 0) {
    const hasPrintEdition = signedTerms.editions.some(
      (ed) => !/ebook|e-book|digital/i.test(ed.format),
    );
    if (hasPrintEdition || signedTerms.includedAuthorCopies > 0) return false;
    return true;
  }
  if (project?.editions && project.editions.length > 0) {
    const hasPrintEdition = project.editions.some(
      (ed) => !/ebook|e-book|digital/i.test(ed.format),
    );
    if (hasPrintEdition) return false;
    return true;
  }
  if (plan) return plan.series === 'ebook';
  const normalized = (planName ?? '').trim().toLowerCase();
  return normalized === 'starlite' || normalized === 'nova' || normalized.includes('ebook');
}

export function planIncludesIsbn(plan?: PublishingPlan | null, planName?: string | null): boolean {
  if (plan) {
    const val = plan.comparison.isbn.trim();
    return Boolean(val && val !== '—' && val !== '-');
  }
  const normalized = (planName ?? '').trim().toLowerCase();
  if (!normalized) return true;
  return normalized !== 'starlite';
}

export function canSubmitNewManuscript(latest?: ConnectedSubmissionRecord | null): {
  allowed: boolean;
  isResubmission: boolean;
  reason?: string;
} {
  if (!latest) return { allowed: true, isResubmission: false };
  if (['corrections_requested', 'approved', 'rejected'].includes(latest.workflowStatus)) {
    return { allowed: true, isResubmission: true };
  }
  return {
    allowed: false,
    isResubmission: true,
    reason: `Version v${latest.versionNumber} is currently ${latest.workflowStatus.replace(/_/g, ' ')}. Wait for editorial review before uploading another version.`,
  };
}

export interface ProjectStageSummary {
  currentStageLabel: string;
  nextActionLabel: string;
  nextActionTab: WorkspaceTabId;
  actionRequired: boolean;
  pendingTaskCount: number;
}

const TAB_LABELS: Record<WorkspaceTabId, { label: string; shortLabel: string }> = {
  overview: { label: 'Overview', shortLabel: 'Overview' },
  manuscript: { label: 'Manuscript', shortLabel: 'Manuscript' },
  cover: { label: 'Cover Design', shortLabel: 'Cover' },
  editing: { label: 'Editing & Formatting', shortLabel: 'Editing' },
  production: { label: 'Book Production', shortLabel: 'Production' },
  distribution: { label: 'Distribution', shortLabel: 'Distribution' },
  royalties: { label: 'Royalties', shortLabel: 'Royalties' },
  documents: { label: 'Documents', shortLabel: 'Documents' },
};

/**
 * Evaluates module access strictly from server-verified activation, plan capabilities,
 * and actual loaded project records. Never fabricates counts or unlocks modules early.
 */
export function evaluateProjectModules(input: {
  activated: boolean;
  hasConnectedProject: boolean;
  plan?: PublishingPlan | null;
  planName?: string | null;
  project?: WorkspaceProject | null;
  details?: ProjectWorkspaceDetails | null;
  workspaceActions?: WorkspacePendingAction[];
}): WorkspaceModuleAccess[] {
  const { activated, hasConnectedProject, project, details, workspaceActions = [] } = input;

  const manuscriptNeedsAction =
    Math.max(['corrections_requested','rejected'].includes(details?.manuscripts[0]?.workflowStatus ?? '') ? 1 : 0,
      workspaceActions.filter(a => a.kind === 'manuscript').length);

  const coverNeedsAction =
    details?.production?.cover.approvalStatus === 'awaiting_selection' ||
    details?.production?.cover.approvalStatus === 'concept_selected' ||
    details?.coverBriefs[0]?.workflowStatus === 'corrections_requested'
      ? 1
      : 0;

  const editingNeedsAction =
    (details?.production?.draftParts.filter((part) => part.status === 'awaiting_approval').length ?? 0) +
    (details?.corrections[0]?.workflowStatus === 'corrections_requested' ? 1 : 0);

  const productionNeedsAction =
    project?.milestones.filter(
      (m) =>
        (m.actionRequired || m.state === 'awaiting_author') &&
        /final|proof|print|isbn|production|author_proof/i.test(m.id),
    ).length ?? 0;

  return WORKSPACE_TAB_ORDER.map((id) => {
    const meta = TAB_LABELS[id];
    if (!activated) {
      return {
        id,
        ...meta,
        availability: 'locked',
        reason: 'Unlocks automatically once your agreement is executed and workspace access is verified.',
        pendingCount: 0,
      };
    }

    if (
      !hasConnectedProject &&
      id !== 'overview' &&
      id !== 'documents' &&
      id !== 'royalties'
    ) {
      return {
        id,
        ...meta,
        availability: 'locked',
        reason: 'Project workspace record is being prepared by our publishing operations team.',
        pendingCount: 0,
      };
    }

    let pendingCount = 0;
    if (id === 'manuscript') pendingCount = manuscriptNeedsAction;
    else if (id === 'cover') pendingCount = coverNeedsAction;
    else if (id === 'editing') pendingCount = editingNeedsAction;
    else if (id === 'production') pendingCount = productionNeedsAction;

    return {
      id,
      ...meta,
      availability: 'enabled',
      pendingCount,
    };
  });
}

export function deriveProjectStageSummary(input: {
  project?: WorkspaceProject | null;
  details?: ProjectWorkspaceDetails | null;
  workspaceActions?: WorkspacePendingAction[];
  outstandingPaise?: number | null;
}): ProjectStageSummary {
  const { project, details, workspaceActions = [], outstandingPaise } = input;
  const liveLinks = extractLiveDistributionLinks(details?.production ?? null);
  const verifiedPublishedAt = details?.production?.publishing?.publishedAt ?? null;
  const awaitingDrafts =
    details?.production?.draftParts.filter((part) => part.status === 'awaiting_approval') ?? [];
  const coverAwaiting =
    details?.production?.cover.approvalStatus === 'awaiting_selection' ||
    details?.production?.cover.approvalStatus === 'concept_selected';
  const manuscriptCorrections = ['corrections_requested','rejected'].includes(details?.manuscripts[0]?.workflowStatus ?? '');
  const authorProofAwaiting = Boolean(
    project?.milestones.some((m) => m.id === 'author_proof' && (m.state === 'awaiting_author' || m.actionRequired)),
  );
  const latestManuscript = details?.manuscripts[0];
  const hasManuscriptRecord =
    Boolean(latestManuscript) || (project?.versions.length ?? 0) > 0;

  const editingCorrections = details?.corrections[0]?.workflowStatus === 'corrections_requested';
  const additionalActions = workspaceActions.filter(action =>
    !(manuscriptCorrections && action.kind === 'manuscript') &&
    !(editingCorrections && action.kind === 'author_correction'));
  const pendingTaskCount =
    awaitingDrafts.length +
    (coverAwaiting ? 1 : 0) +
    (manuscriptCorrections ? 1 : 0) +
    (authorProofAwaiting ? 1 : 0) +
    (editingCorrections ? 1 : 0) + additionalActions.length;

  const rawStage = (project?.stage ?? '').trim();
  const formattedStage = rawStage
    ? rawStage.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
    : null;

  if (manuscriptCorrections) {
    return {
      currentStageLabel: formattedStage ?? 'Manuscript',
      nextActionLabel: 'Manuscript corrections requested — review feedback and resubmit',
      nextActionTab: 'manuscript',
      actionRequired: true,
      pendingTaskCount: Math.max(1, pendingTaskCount),
    };
  }

  if (coverAwaiting) {
    return {
      currentStageLabel: formattedStage ?? 'Cover Design',
      nextActionLabel: 'Cover concepts ready for your review and selection',
      nextActionTab: 'cover',
      actionRequired: true,
      pendingTaskCount: Math.max(1, pendingTaskCount),
    };
  }

  if (awaitingDrafts.length > 0) {
    return {
      currentStageLabel: formattedStage ?? 'Editing & Formatting',
      nextActionLabel: `${awaitingDrafts.length} formatted draft part${awaitingDrafts.length === 1 ? '' : 's'} awaiting your approval`,
      nextActionTab: 'editing',
      actionRequired: true,
      pendingTaskCount: Math.max(awaitingDrafts.length, pendingTaskCount),
    };
  }

  if (authorProofAwaiting) {
    return {
      currentStageLabel: formattedStage ?? 'Book Production',
      nextActionLabel: 'Final book proof is awaiting your approval before printing',
      nextActionTab: 'production',
      actionRequired: true,
      pendingTaskCount: Math.max(1, pendingTaskCount),
    };
  }

  if (editingCorrections) {
    return {
      currentStageLabel: formattedStage ?? 'Editing & Formatting',
      nextActionLabel: 'Review editorial feedback and update your corrections',
      nextActionTab: 'editing',
      actionRequired: true,
      pendingTaskCount,
    };
  }

  // Never rely on `publishedDemo` for real published status — require live verified links or verified publishedAt
  if (liveLinks.length > 0 || Boolean(verifiedPublishedAt)) {
    return {
      currentStageLabel: 'Published',
      nextActionLabel:
        liveLinks.length > 0
          ? `${liveLinks.length} verified store listing${liveLinks.length === 1 ? '' : 's'} live`
          : 'Publication recorded — review distribution channels and royalty statements',
      nextActionTab: 'distribution',
      actionRequired: false,
      pendingTaskCount,
    };
  }

  if (typeof outstandingPaise === 'number' && outstandingPaise > 0) {
    return {
      currentStageLabel: formattedStage ?? 'Active Project',
      nextActionLabel: 'Installment balance remaining under your executed agreement',
      nextActionTab: 'documents',
      actionRequired: true,
      pendingTaskCount,
    };
  }

  if (project && details && !details.submissionsError && !hasManuscriptRecord) {
    return {
      currentStageLabel: formattedStage ?? 'Manuscript',
      nextActionLabel: 'Upload your manuscript to start editorial production',
      nextActionTab: 'manuscript',
      actionRequired: true,
      pendingTaskCount: Math.max(1, pendingTaskCount),
    };
  }

  if (workspaceActions.length > 0) {
    const first = workspaceActions[0];
    const tab: WorkspaceTabId =
      first.kind === 'manuscript'
        ? 'manuscript'
        : first.kind === 'cover_brief'
          ? 'cover'
          : first.kind === 'author_correction'
            ? 'editing'
            : 'overview';
    return {
      currentStageLabel: formattedStage ?? 'In Production',
      nextActionLabel: 'Action awaiting your confirmation in this project',
      nextActionTab: tab,
      actionRequired: true,
      pendingTaskCount,
    };
  }

  return {
    currentStageLabel: formattedStage ?? (project ? 'In Production' : 'Workspace Active'),
    nextActionLabel: project
      ? 'No pending author actions right now — our editorial team is working on the current stage'
      : 'Agreement executed — project milestones will appear once assigned by operations',
    nextActionTab: 'overview',
    actionRequired: false,
    pendingTaskCount: 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Real Authenticated Fetch & Mutation Adapters (Zero Synthetic Fallback)     */
/* -------------------------------------------------------------------------- */

const SAFE_ID_RE = /^[\w-]{1,128}$/;

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ast-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

async function fetchAuthorApiJson<T>(
  apiOrigin: string,
  path: string,
  token: string,
  signal?: AbortSignal,
): Promise<{ status: number; data: T | null }> {
  const response = await fetch(`${apiOrigin.replace(/\/+$/, '')}${path}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return { status: response.status, data: null };
  }
  if (!response.ok) {
    throw new Error(`Author workspace request failed (${response.status}).`);
  }
  const data = (await response.json()) as T;
  return { status: response.status, data };
}

async function mutateAuthorApiJson<T>(
  apiOrigin: string,
  path: string,
  token: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  idempotencyKey?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  const response = await fetch(`${apiOrigin.replace(/\/+$/, '')}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const serverMessage =
      payload && typeof payload === 'object' && typeof (payload as Record<string, unknown>).error === 'string'
        ? String((payload as Record<string, unknown>).error)
        : `Request could not be completed (${response.status}).`;
    throw new Error(serverMessage);
  }
  return payload as T;
}

// The production service uses label/pageRange and feedback. Older previews
// use title, authorFeedback and history.note.
function normalizeDraftPart(part: ProductionDraftPart & {
  label?: string; pageRange?: string; feedback?: string;
}): ProductionDraftPart {
  return {
    ...part,
    title: part.title || [part.label, part.pageRange].filter(Boolean).join(' · ') || 'Draft',
    authorFeedback: part.authorFeedback ?? part.feedback,
    history: part.history?.map((entry: NonNullable<ProductionDraftPart['history']>[number] & {feedback?: string}) =>
      ({...entry, note: entry.note ?? entry.feedback})),
  };
}

function parseProductionSnapshot(raw: Record<string, unknown>): ProjectProductionSnapshot {
  const rawPublishing =
    raw.publishing && typeof raw.publishing === 'object'
      ? (raw.publishing as Record<string, unknown>)
      : {};
  return {
    draftParts: Array.isArray(raw.draftParts) ? raw.draftParts.map(normalizeDraftPart) : [],
    cover: raw.cover && typeof raw.cover === 'object' ? (raw.cover as ProductionCoverState) : {},
    isbnByEdition:
      raw.isbnByEdition && typeof raw.isbnByEdition === 'object'
        ? (raw.isbnByEdition as Record<string, ProductionIsbnRecord | undefined>)
        : {},
    publishing: {
      printingStatus:
        typeof rawPublishing.printingStatus === 'string' ? rawPublishing.printingStatus : null,
      publishedAt: typeof rawPublishing.publishedAt === 'string' ? rawPublishing.publishedAt : null,
      platformLinks:
        rawPublishing.platformLinks && typeof rawPublishing.platformLinks === 'object'
          ? (rawPublishing.platformLinks as Record<string, ProductionPlatformLink | undefined>)
          : {},
    },
  };
}

export async function loadAuthorPortalWorkspace(
  apiOrigin: string,
  token: string,
  signal?: AbortSignal,
): Promise<AuthorPortalWorkspaceSnapshot | null> {
  const { data } = await fetchAuthorApiJson<Record<string, unknown>>(
    apiOrigin,
    '/api/v1/author-portal/workspace',
    token,
    signal,
  );
  if (!data || typeof data.authorId !== 'string' || !data.authorId) return null;

  const projects = Array.isArray(data.projects)
    ? data.projects
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'),
        )
        .map((item): WorkspaceProject => ({
          id: String(item.id),
          authorId: typeof item.authorId === 'string' ? item.authorId : undefined,
          bookId: typeof item.bookId === 'string' ? item.bookId : null,
          title: typeof item.title === 'string' && item.title.trim() ? item.title : 'Untitled Book',
          target: typeof item.target === 'string' ? item.target : null,
          stage: typeof item.stage === 'string' ? item.stage : undefined,
          state: typeof item.state === 'string' ? item.state : undefined,
          isInternalTestRecord: item.isInternalTestRecord === true,
          excludeFromCommercialReporting: item.excludeFromCommercialReporting === true,
          publishedDemo: item.publishedDemo === true,
          finalManuscriptId: typeof item.finalManuscriptId === 'string' ? item.finalManuscriptId : null,
          workflowRevision: typeof item.workflowRevision === 'number' ? item.workflowRevision : undefined,
          progress: typeof item.progress === 'number' ? item.progress : undefined,
          plan: item.plan && typeof item.plan === 'object' ? (item.plan as WorkspaceProject['plan']) : undefined,
          versions: Array.isArray(item.versions) ? (item.versions as WorkspaceManuscriptVersion[]) : [],
          editions: Array.isArray(item.editions) ? (item.editions as WorkspaceEdition[]) : [],
          proofs: Array.isArray(item.proofs) ? (item.proofs as WorkspaceProofRecord[]) : [],
          milestones: Array.isArray(item.milestones) ? (item.milestones as WorkspaceMilestone[]) : [],
          actionRequired: Array.isArray(item.actionRequired)
            ? item.actionRequired.filter((v): v is string => typeof v === 'string')
            : [],
        }))
    : [];

  const agreements = Array.isArray(data.agreements)
    ? (data.agreements.filter((item) => item && typeof item === 'object') as WorkspaceAgreement[])
    : [];

  const publishingRequests = Array.isArray(data.publishingRequests)
    ? (data.publishingRequests.filter((item) => item && typeof item === 'object') as WorkspacePublishingRequest[])
    : [];

  const royalties = Array.isArray(data.royalties)
    ? (data.royalties.filter(
        (item): item is WorkspaceRoyaltyStatement =>
          Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string'),
      ) as WorkspaceRoyaltyStatement[])
    : [];

  const actionRequired = Array.isArray(data.actionRequired)
    ? (data.actionRequired.filter(
        (item): item is WorkspacePendingAction =>
          Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).projectId === 'string'),
      ) as WorkspacePendingAction[])
    : [];

  return {
    authorId: data.authorId,
    accountStatus: typeof data.accountStatus === 'string' ? data.accountStatus : 'active',
    author:
      data.author && typeof data.author === 'object'
        ? (data.author as AuthorPortalWorkspaceSnapshot['author'])
        : {},
    projects,
    agreements,
    publishingRequests,
    royalties,
    actionRequired,
  };
}

/**
 * Lazy per-group loader so expanding a card or switching tabs only fetches
 * the exact endpoints needed for that module.
 */
type SubmissionPage = {items?: ConnectedSubmissionRecord[]; latest?: ConnectedSubmissionRecord | null};

function submissionHistory(result: PromiseSettledResult<{data: SubmissionPage | null}>) {
  const page = result.status === 'fulfilled' ? result.value.data : null;
  if (!Array.isArray(page?.items)) return null;
  // The current revision can be outside the first page, or newer than a listed row.
  const head = page.latest;
  return head ? [head, ...page.items.filter(row => row.id !== head.id)] : page.items;
}

export async function loadWorkspaceDetailGroups(input: {
  apiOrigin: string;
  token: string;
  projectId?: string | null;
  agreementId?: string | null;
  groups: readonly WorkspaceDetailGroup[];
  includeGstInvoices?: boolean;
  signal?: AbortSignal;
}): Promise<Partial<ProjectWorkspaceDetails>> {
  const { apiOrigin, token, projectId, agreementId, groups, signal } = input;
  const wanted = new Set(groups);
  const validProjectId = projectId && SAFE_ID_RE.test(projectId) ? encodeURIComponent(projectId) : null;
  const validAgreementId = agreementId && SAFE_ID_RE.test(agreementId) ? encodeURIComponent(agreementId) : null;

  const patch: Partial<ProjectWorkspaceDetails> = {};
  const tasks: Promise<void>[] = [];

  if (wanted.has('production')) {
    tasks.push(
      (async () => {
        if (!validProjectId) {
          patch.production = null;
          patch.productionError = false;
          return;
        }
        try {
          const res = await fetchAuthorApiJson<Record<string, unknown>>(
            apiOrigin,
            `/api/v1/publishing-projects/${validProjectId}/production`,
            token,
            signal,
          );
          if (!res.data) throw new Error('Production unavailable.');
          patch.production = parseProductionSnapshot(res.data);
          patch.productionError = false;
        } catch {
          patch.production = null;
          patch.productionError = true;
        }
      })(),
    );
  }

  if (wanted.has('submissions')) {
    tasks.push(
      (async () => {
        if (!validProjectId) {
          patch.manuscripts = [];
          patch.coverBriefs = [];
          patch.corrections = [];
          patch.submissionsError = false;
          return;
        }
        const [mRes, cRes, corrRes] = await Promise.allSettled([
          fetchAuthorApiJson<SubmissionPage>(
            apiOrigin,
            `/api/v1/publishing-projects/${validProjectId}/submissions/manuscript`,
            token,
            signal,
          ),
          fetchAuthorApiJson<SubmissionPage>(
            apiOrigin,
            `/api/v1/publishing-projects/${validProjectId}/submissions/cover_brief`,
            token,
            signal,
          ),
          fetchAuthorApiJson<SubmissionPage>(
            apiOrigin,
            `/api/v1/publishing-projects/${validProjectId}/submissions/author_correction`,
            token,
            signal,
          ),
        ]);
        const manuscripts = submissionHistory(mRes);
        const briefs = submissionHistory(cRes);
        const corrections = submissionHistory(corrRes);
        patch.manuscripts = manuscripts ?? [];
        patch.coverBriefs = briefs ?? [];
        patch.corrections = corrections ?? [];
        patch.submissionsError = !manuscripts || !briefs || !corrections;
      })(),
    );
  }

  if (wanted.has('files')) {
    tasks.push(
      (async () => {
        if (!validProjectId) {
          patch.files = [];
          patch.filesError = false;
          return;
        }
        try {
          const res = await fetchAuthorApiJson<{ items?: ConnectedPrivateFile[] }>(
            apiOrigin,
            `/api/v1/publishing-projects/${validProjectId}/files`,
            token,
            signal,
          );
          patch.files = Array.isArray(res.data?.items) ? res.data.items : [];
          patch.filesError = false;
        } catch {
          patch.filesError = true;
        }
      })(),
    );
  }

  if (wanted.has('commercial')) {
    tasks.push(
      (async () => {
        if (!validProjectId) {
          patch.copyEditions = [];
          patch.copyOrders = [];
          patch.signedTerms = null;
          patch.commercialError = false;
          return;
        }
        const [termsRes] = await Promise.allSettled([
          fetchAuthorApiJson<{ terms?: ProjectSignedCommercialTerms | null }>(
            apiOrigin,
            `/api/v1/publishing-projects/${validProjectId}/commercial/signed-terms`,
            token,
            signal,
          ),
        ]);
        patch.signedTerms =
          termsRes.status === 'fulfilled' ? (termsRes.value.data?.terms ?? null) : null;
        patch.commercialError = termsRes.status === 'rejected';
      })(),
    );
  }

  if (wanted.has('documents')) {
    patch.gstInvoices = [];
    patch.invoiceError = false;
    if (input.includeGstInvoices && validProjectId) {
      tasks.push((async () => {
        try {
          const rows = new Map<string, ConnectedPrivateFile>();
          const query = new URLSearchParams({category:'publishing_invoice'});
          const seen = new Set<string>();
          for (;;) {
            const {data} = await fetchAuthorApiJson<{items: ConnectedPrivateFile[]; nextCursor?: string | null}>(
              apiOrigin, `/api/v1/publishing-projects/${validProjectId}/files?${query}`, token, signal,
            );
            if (!Array.isArray(data?.items)) throw new Error('Invoice list unavailable.');
            for (const file of data.items) {
              if (file.category === 'publishing_invoice' && file.status === 'approved' &&
                  typeof file.id === 'string' && SAFE_ID_RE.test(file.id) &&
                  typeof file.name === 'string' && /\.pdf$/i.test(file.name)) rows.set(file.id, file);
            }
            const cursor = data.nextCursor;
            if (!cursor) break;
            if (!SAFE_ID_RE.test(cursor) || seen.has(cursor) || seen.size >= 99) throw new Error('Invalid invoice cursor.');
            seen.add(cursor);
            query.set('cursor', cursor);
          }
          patch.gstInvoices = [...rows.values()];
        } catch {
          patch.invoiceError = true;
        }
      })());
    }
    tasks.push(
      (async () => {
        if (!validAgreementId) {
          patch.paymentAcknowledgments = [];
          patch.agreementPdfRevision = null;
          patch.documentsError = false;
          return;
        }
        const [finRes, revRes] = await Promise.allSettled([
          fetchAuthorApiJson<{ items?: ProjectPaymentAcknowledgment[] }>(
            apiOrigin,
            `/api/v1/publishing-requests/${validAgreementId}/financial-records`,
            token,
            signal,
          ),
          fetchAuthorApiJson<{
            agreement?: { approvedRevision?: number; pdfAvailable?: boolean; executed?: boolean };
          }>(
            apiOrigin,
            `/api/v1/publishing-requests/${validAgreementId}/agreement-review`,
            token,
            signal,
          ),
        ]);
        patch.paymentAcknowledgments =
          finRes.status === 'fulfilled' && Array.isArray(finRes.value.data?.items)
            ? finRes.value.data.items
            : [];
        const reviewAgreement =
          revRes.status === 'fulfilled' ? revRes.value.data?.agreement : undefined;
        patch.agreementPdfRevision =
          reviewAgreement?.executed &&
          reviewAgreement?.pdfAvailable &&
          typeof reviewAgreement.approvedRevision === 'number' &&
          reviewAgreement.approvedRevision > 0
            ? reviewAgreement.approvedRevision
            : null;
        patch.documentsError = finRes.status === 'rejected' && revRes.status === 'rejected';
      })(),
    );
  }

  await Promise.all(tasks);
  return patch;
}

export async function loadProjectWorkspaceDetails(input: {
  apiOrigin: string;
  token: string;
  projectId?: string | null;
  agreementId?: string | null;
  signal?: AbortSignal;
}): Promise<ProjectWorkspaceDetails> {
  const patch = await loadWorkspaceDetailGroups({
    ...input,
    groups: ['production', 'submissions', 'files', 'commercial', 'documents'],
  });
  return {
    ...createEmptyProjectDetails(),
    ...patch,
  };
}

/* -------------------------------------------------------------------------- */
/* Inline Author Write Actions (Reusing Real Server Workflows)                */
/* -------------------------------------------------------------------------- */

// The mounted API returns records directly. Older preview APIs wrap them.
function readRecord<T extends { id: string }>(payload: unknown, key: 'file' | 'submission'): T | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = key in payload ? (payload as Record<string, unknown>)[key] : payload;
  if (!record || typeof record !== 'object' || !('id' in record) ||
      typeof record.id !== 'string' || !SAFE_ID_RE.test(record.id)) return null;
  return record as T;
}

export async function reserveAndUploadProjectFile(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  file: File;
  category: 'manuscript' | 'cover_reference_image';
  previousFileId?: string;
  onProgress?: (percent: number) => void;
}): Promise<ConnectedPrivateFile> {
  const { apiOrigin, token, projectId, file, category, previousFileId, onProgress } = input;
  if (!SAFE_ID_RE.test(projectId)) throw new Error('Invalid project identifier.');
  const validationError = validateClientUploadFile(file, category);
  if (validationError) throw new Error(validationError);

  const reserved = await mutateAuthorApiJson<unknown>(
    apiOrigin,
    `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/files`,
    token,
    'POST',
    {
      name: file.name,
      size: file.size,
      category,
      ...(previousFileId && SAFE_ID_RE.test(previousFileId) ? { previousFileId } : {}),
    },
    createIdempotencyKey(),
  );
  const reservation = readRecord<ConnectedPrivateFile>(reserved, 'file');
  if (!reservation) {
    throw new Error('Could not initialize private file upload.');
  }

  const uploadUrl = `${apiOrigin.replace(/\/+$/, '')}/api/v1/publishing-projects/${encodeURIComponent(
    projectId,
  )}/files/${encodeURIComponent(reservation.id)}/content`;

  if (typeof XMLHttpRequest !== 'undefined') {
    const uploaded = await new Promise<ConnectedPrivateFile>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress?.(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as {
            file?: ConnectedPrivateFile;
            error?: string;
          };
          const uploadedFile = readRecord<ConnectedPrivateFile>(parsed, 'file');
          if (xhr.status >= 200 && xhr.status < 300 && uploadedFile?.id === reservation.id) {
            onProgress?.(100);
            resolve(uploadedFile);
          } else {
            reject(new Error(parsed.error || `File upload failed (${xhr.status}).`));
          }
        } catch {
          reject(new Error(`File upload failed (${xhr.status}).`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading file.'));
      xhr.send(file);
    });
    return uploaded;
  }

  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
    },
    body: file,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
  });
  const parsed = (await res.json().catch(() => null)) as {
    file?: ConnectedPrivateFile;
    error?: string;
  } | null;
  const uploadedFile = readRecord<ConnectedPrivateFile>(parsed, 'file');
  if (!res.ok || uploadedFile?.id !== reservation.id) {
    throw new Error(parsed?.error || `File upload failed (${res.status}).`);
  }
  onProgress?.(100);
  return uploadedFile;
}

export async function submitProjectSubmission(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  kind: 'manuscript' | 'cover_brief' | 'author_correction';
  payload: Record<string, unknown>;
}): Promise<ConnectedSubmissionRecord> {
  const { apiOrigin, token, projectId, kind, payload } = input;
  if (!SAFE_ID_RE.test(projectId)) throw new Error('Invalid project identifier.');
  const res = await mutateAuthorApiJson<unknown>(
    apiOrigin,
    `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/submissions/${kind}`,
    token,
    'POST',
    payload,
    createIdempotencyKey(),
  );
  const submission = readRecord<ConnectedSubmissionRecord>(res, 'submission');
  if (!submission) throw new Error('Could not confirm submission. Refresh the workspace before retrying.');
  return submission;
}

export async function saveCoverPreferences(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  concept: string;
  style?: string;
  colors?: string;
  suggestions?: string;
  referenceFileIds?: string[];
}): Promise<ProjectProductionSnapshot> {
  const { apiOrigin, token, projectId, concept, style, colors, suggestions, referenceFileIds } = input;
  if (!SAFE_ID_RE.test(projectId)) throw new Error('Invalid project identifier.');
  const res = await mutateAuthorApiJson<{ production?: Record<string, unknown> }>(
    apiOrigin,
    `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/production/cover`,
    token,
    'POST',
    {
      action: 'save_preferences',
      concept: concept.trim(),
      style: (style ?? '').trim(),
      colors: (colors ?? '').trim(),
      suggestions: (suggestions ?? '').trim(),
      referenceFileIds: referenceFileIds ?? [],
    },
    createIdempotencyKey(),
  );
  return parseProductionSnapshot(res.production ?? (res as unknown as Record<string, unknown>));
}

export async function respondToCoverConcepts(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  responseAction: 'select_concept' | 'approve' | 'request_changes';
  selectedSlot?: 'option_1' | 'option_2' | 'option_3';
  version?: number;
  fileId?: string;
  feedback?: string;
}): Promise<ProjectProductionSnapshot> {
  const { apiOrigin, token, projectId, responseAction, selectedSlot, version, fileId, feedback } = input;
  if (!SAFE_ID_RE.test(projectId)) throw new Error('Invalid project identifier.');
  const res = await mutateAuthorApiJson<{ production?: Record<string, unknown> }>(
    apiOrigin,
    `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/production/cover`,
    token,
    'POST',
    {
      action: 'author_response',
      responseAction,
      ...(selectedSlot ? { selectedSlot } : {}),
      ...(typeof version === 'number' ? { version } : {}),
      ...(fileId ? { fileId } : {}),
      ...(feedback ? { feedback: feedback.trim() } : {}),
    },
    createIdempotencyKey(),
  );
  return parseProductionSnapshot(res.production ?? (res as unknown as Record<string, unknown>));
}

export async function decideDraftPart(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  partId: string;
  decision: 'approved' | 'changes_requested';
  version?: number;
  fileId?: string;
  feedback?: string;
}): Promise<ProjectProductionSnapshot> {
  const { apiOrigin, token, projectId, partId, decision, version, fileId, feedback } = input;
  if (!SAFE_ID_RE.test(projectId) || !SAFE_ID_RE.test(partId)) {
    throw new Error('Invalid draft part reference.');
  }
  const res = await mutateAuthorApiJson<{ production?: Record<string, unknown> }>(
    apiOrigin,
    `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/production/draft-parts/${encodeURIComponent(
      partId,
    )}/decision`,
    token,
    'POST',
    {
      decision,
      ...(typeof version === 'number' ? { version } : {}),
      ...(fileId ? { fileId } : {}),
      ...(feedback ? { feedback: feedback.trim() } : {}),
    },
    createIdempotencyKey(),
  );
  return parseProductionSnapshot(res.production ?? (res as unknown as Record<string, unknown>));
}

export async function decideAuthorProof(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  expectedRevision: number;
  decision: 'approved' | 'changes_requested';
  fileId: string;
  authorFeedback?: string;
}): Promise<void> {
  const { apiOrigin, token, projectId, expectedRevision, decision, fileId, authorFeedback } = input;
  if (!SAFE_ID_RE.test(projectId) || !SAFE_ID_RE.test(fileId)) {
    throw new Error('Invalid proof reference.');
  }
  await mutateAuthorApiJson(
    apiOrigin,
    `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/advance`,
    token,
    'PATCH',
    {
      milestone: 'author_proof',
      expectedRevision,
      decision,
      fileId,
      authorFeedback: (authorFeedback ?? '').trim(),
    },
    createIdempotencyKey(),
  );
}

export interface ZeroDueTestSettlementReceipt {
  settled: boolean;
  replayed: boolean;
  settlementId: string;
  agreementId: string;
  projectId: string;
  bookId: string;
  paymentMode: 'zero_due_test';
  isInternalTestRecord: true;
  excludeFromCommercialReporting: true;
}

export async function runStagingInvoiceAction(input: {
  apiOrigin: string; token: string; agreementId: string; agreementRevision: string;
  action: 'create' | 'refresh' | 'activate';
}) {
  const {apiOrigin,token,agreementId,agreementRevision,action}=input;
  if (!SAFE_ID_RE.test(agreementId) || !/^[a-f0-9]{64}$/.test(agreementRevision)) {
    throw new Error('Refresh your signed agreement.');
  }
  return mutateAuthorApiJson<{state:'refreshed'|'active'}>(
    apiOrigin, '/api/v1/publishing-requests/'+encodeURIComponent(agreementId)+'/razorpay-test-checkout',
    token, 'POST', {agreementRevision,action}, createIdempotencyKey(),
  );
}

export async function settleZeroDueTestAgreement(input: {
  apiOrigin: string;
  token: string;
  agreementId: string;
}): Promise<ZeroDueTestSettlementReceipt> {
  const { apiOrigin, token, agreementId } = input;
  if (!SAFE_ID_RE.test(agreementId)) {
    throw new Error('Invalid agreement reference.');
  }
  return mutateAuthorApiJson<ZeroDueTestSettlementReceipt>(
    apiOrigin,
    `/api/v1/publishing-requests/${encodeURIComponent(agreementId)}/zero-due-test-settlement`,
    token,
    'POST',
    {},
    createIdempotencyKey(),
  );
}

/* -------------------------------------------------------------------------- */
/* Secure Authenticated File Preview & Download Helpers                       */
/* -------------------------------------------------------------------------- */

export async function downloadSignedAgreementPdf(
  apiOrigin: string,
  token: string,
  agreementId: string,
  revision: number,
): Promise<void> {
  if (!SAFE_ID_RE.test(agreementId) || !Number.isInteger(revision) || revision < 1) {
    throw new Error('Agreement PDF reference is invalid.');
  }
  const { data } = await fetchAuthorApiJson<SignedAgreementPdf>(
    apiOrigin,
    `/api/v1/publishing-requests/${encodeURIComponent(agreementId)}/agreement-pdf/${revision}`,
    token,
  );
  if (!data) throw new Error('Signed agreement PDF is unavailable.');
  await saveSignedAgreement(data,agreementId,revision);
}

async function fetchProjectApprovedFileBlob(
  apiOrigin: string,
  token: string,
  projectId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string | null }> {
  if (!SAFE_ID_RE.test(projectId) || !SAFE_ID_RE.test(fileId)) {
    throw new Error('File reference is invalid.');
  }
  const base = apiOrigin.replace(/\/+$/, '');
  const path = `/api/v1/publishing-projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(
    fileId,
  )}`;
  const grantRes = await fetch(`${base}${path}/download-grant`, {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!grantRes.ok) throw new Error('Download permission could not be verified.');
  const grantPayload = (await grantRes.json()) as { grant?: string };
  if (!grantPayload?.grant) throw new Error('Download token unavailable.');

  const fileRes = await fetch(`${base}${path}/content`, {
    headers: { Authorization: `Bearer ${token}`, 'X-Download-Grant': grantPayload.grant },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!fileRes.ok) throw new Error('Could not retrieve this file right now.');
  const blob = await fileRes.blob();
  const encodedName = fileRes.headers
    .get('Content-Disposition')
    ?.match(/filename\*=UTF-8''(.+)$/i)?.[1];
  return {
    blob,
    filename: encodedName ? decodeURIComponent(encodedName) : null,
  };
}

export async function loadProjectFilePreviewBlobUrl(input: {
  apiOrigin: string;
  token: string;
  projectId: string;
  fileId: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { blob } = await fetchProjectApprovedFileBlob(
    input.apiOrigin,
    input.token,
    input.projectId,
    input.fileId,
    input.signal,
  );
  return URL.createObjectURL(blob);
}

export async function downloadProjectApprovedFile(
  apiOrigin: string,
  token: string,
  projectId: string,
  fileId: string,
  fallbackName: string,
): Promise<void> {
  const { blob, filename } = await fetchProjectApprovedFileBlob(
    apiOrigin,
    token,
    projectId,
    fileId,
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || fallbackName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
