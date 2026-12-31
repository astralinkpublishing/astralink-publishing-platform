/**
 * Batch 4.1 Versioned Firebase Backend Data Contracts & Storage / Environment Specifications.
 *
 * All monetary amounts use integer minor units (INR paise).
 * All contracts carry explicit `schemaVersion` fields for forward-compatible migrations.
 */

export const BACKEND_SCHEMA_VERSION = '1.0.0' as const;
export const SUPPORTED_CURRENCY = 'INR' as const;

/** Exact maximum direct upload size for Author Portal manuscripts: 20,000,000 bytes (20 MB). */
export const MAX_DIRECT_MANUSCRIPT_BYTES = 20_000_000 as const;

/** Maximum direct upload size for author profile photographs: 20,000,000 bytes (20 MB). */
export const MAX_PROFILE_PHOTO_BYTES = MAX_DIRECT_MANUSCRIPT_BYTES;

export const ALLOWED_MANUSCRIPT_EXTENSIONS = ['docx', 'pdf', 'txt'] as const;
export const ALLOWED_MANUSCRIPT_MIME_TYPES = [
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/pdf',
  'text/plain',
] as const;

export const ALLOWED_PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] as const;

/* ============================================================================
 * 1. Environment & Credential Isolation
 * ========================================================================== */

export type BackendEnvironment =
  | 'local_dev'
  | 'isolated_preview'
  | 'firebase_emulator'
  | 'staging'
  | 'production';

export interface BackendEnvironmentConfig {
  environment: BackendEnvironment;
  projectId: string;
  firestoreDatabaseId: string;
  emulatorHost: string | null;
  apiBaseUrl: string | null;
  allowSyntheticPreview: boolean;
  allowLiveFirestoreWrites: boolean;
}

export function resolveBackendEnvironmentConfig(input: {
  environment: BackendEnvironment;
  projectId: string;
  firestoreDatabaseId: string;
  emulatorHost?: string | null;
  apiBaseUrl?: string | null;
}): BackendEnvironmentConfig {
  const projectId = input.projectId.trim();
  const firestoreDatabaseId = input.firestoreDatabaseId.trim();
  if (!projectId || !firestoreDatabaseId) {
    throw new Error('Firebase projectId and firestoreDatabaseId are required.');
  }

  const emulatorHost = input.emulatorHost?.trim() || null;

  // Hard safeguard: emulator mode must NEVER silently fall back to hosted production Firebase.
  if (input.environment === 'firebase_emulator' && !emulatorHost) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST is required in firebase_emulator environment; refusing to fall back to hosted production Firebase.',
    );
  }

  if (input.environment === 'firebase_emulator' && (projectId !== 'demo-astralink-admin-41a' || firestoreDatabaseId !== '(default)' || emulatorHost !== '127.0.0.1:8080')) {
    throw new Error('Isolated emulator target mismatch.');
  }
  // Hard safeguard: staging/production must NEVER point at a local emulator or enable synthetic preview.
  if (
    (input.environment === 'staging' || input.environment === 'production') &&
    emulatorHost
  ) {
    throw new Error(
      `Emulator host "${emulatorHost}" is forbidden in ${input.environment} environment.`,
    );
  }

  return {
    environment: input.environment,
    projectId,
    firestoreDatabaseId,
    emulatorHost,
    apiBaseUrl: input.apiBaseUrl?.trim() || null,
    allowSyntheticPreview:
      input.environment === 'isolated_preview' || input.environment === 'local_dev',
    allowLiveFirestoreWrites: false,
  };
}

/* ============================================================================
 * 2. Identity & Account Contracts
 * ========================================================================== */

export type PlatformRole =
  | 'owner_super_admin'
  | 'admin'
  | 'publishing_ops'
  | 'editorial'
  | 'design'
  | 'store_ops'
  | 'finance'
  | 'support'
  | 'author'
  | 'customer';

export interface AuthorAccountDocument {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  authorId: string;
  firebaseUid: string | null;
  medusaCustomerId: string | null;
  verifiedEmail: string;
  phone: string;
  roles: PlatformRole[];
  status: 'pending_invite' | 'invited' | 'linked' | 'active' | 'suspended' | 'revoked';
  authorWorkspaceEligible: boolean;
  bookstoreCustomerEligible: boolean;
  registrationSource: 'online_request' | 'offline' | 'whatsapp' | 'office' | 'existing_member';
  revision: number;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

/* ============================================================================
 * 3. Publishing Request Persistence Contracts (Vertical Slice)
 * ========================================================================== */

export type PublishingRequestStageV1 =
  | 'request_received'
  | 'under_review'
  | 'consultation'
  | 'revised_agreement'
  | 'approved'
  | 'awaiting_signature'
  | 'verified_execution'
  | 'signed'
  | 'awaiting_payment'
  | 'author_activation'
  | 'cancelled'
  | 'rejected';

export const PUBLISHING_REQUEST_ALLOWED_TRANSITIONS_V1: Record<
  PublishingRequestStageV1,
  readonly PublishingRequestStageV1[]
> = {
  request_received: ['under_review', 'consultation', 'cancelled', 'rejected'],
  under_review: ['consultation', 'revised_agreement', 'cancelled', 'rejected'],
  consultation: ['revised_agreement', 'approved', 'awaiting_signature', 'cancelled', 'rejected'],
  revised_agreement: ['consultation', 'approved', 'awaiting_signature', 'cancelled', 'rejected'],
  approved: ['revised_agreement', 'awaiting_signature', 'cancelled'],
  awaiting_signature: ['revised_agreement', 'verified_execution', 'signed', 'cancelled'],
  verified_execution: ['awaiting_payment', 'author_activation'],
  signed: ['awaiting_payment', 'author_activation'],
  awaiting_payment: ['author_activation', 'cancelled'],
  author_activation: [],
  cancelled: [],
  rejected: [],
};

export interface ImmutablePlanSnapshotV1 {
  planId: string;
  planName: string;
  version?: string; // Absent on pre-4.1A snapshots.
  basePricePaise: number;
  currency: typeof SUPPORTED_CURRENCY;
  includedServices: string[];
  deliverables: string[];
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  capturedAt: string;
}

export interface RequestedChangeItemV1 {
  id: string;
  summary: string;
  requestedBy: 'author' | 'coordinator';
  status: 'pending' | 'accepted' | 'rejected';
  decisionNote: string;
  at: string;
}

export type ConsultationChannelV1 =
  | 'Phone'
  | 'WhatsApp'
  | 'Video call'
  | 'Office visit'
  | 'Email';

export interface ConsultationRecordV1 {
  id: string;
  at: string;
  coordinator: string;
  coordinatorUid: string | null;
  channel: ConsultationChannelV1;
  summary: string;
  followUpDate: string | null;
}

export interface NegotiationMessageV1 {
  id: string;
  visibility: 'author_visible' | 'internal_only';
  sender: string;
  senderUid: string;
  body: string;
  at: string;
}

export interface AgreementCustomizationCommentV1 {
  id: string;
  thread: 'plan' | 'agreement';
  authorRole: 'author' | 'publisher';
  authorUid: string;
  authorName: string;
  body: string;
  kind: 'comment' | 'reply' | 'consultation_summary' | 'mutually_agreed_note';
  channel: 'Portal' | 'Phone' | 'WhatsApp' | 'Email' | 'Video call' | 'Office visit';
  revision: number;
  at: string;
}

export interface AdditionalServiceItemV1 {
  id: string;
  name: string;
  pricePaise: number;
}

export type PaymentScheduleModeV1 = 'full' | 'advance' | 'installments' | 'milestone';

export interface FlexiblePaymentInstallmentV1 {
  id: string;
  label: string;
  amountPaise: number;
  dueDate: string | null;
  trigger: string;
}

export interface FlexiblePaymentScheduleV1 {
  mode: PaymentScheduleModeV1;
  summary: string;
  installments: FlexiblePaymentInstallmentV1[];
}

export interface AgreementTermsV1 {
  standardTermsRef: string;
  additionalServices: AdditionalServiceItemV1[];
  negotiatedDiscountPaise: number;
  customizedDeliverables: string[];
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  specialConditions: string;
  flexiblePaymentSchedule: FlexiblePaymentScheduleV1;
  agreedTotalPaise: number;
  currency: typeof SUPPORTED_CURRENCY;
  updatedAt: string;
  updatedByUid: string;
  updatedByName: string;
}

export interface AgreementRevisionSnapshotV1 {
  revision: number;
  at: string;
  actorUid: string;
  actorName: string;
  summary: string;
  stage: PublishingRequestStageV1;
  agreedTotalPaise: number;
  approved: boolean;
  approvedCanonicalSha256: string | null;
  approvedLegalText?: string | null;
  approvedExecutionMode?: 'first_party'|'external'|null;
  planAtRevision?: Pick<ImmutablePlanSnapshotV1,'planId'|'planName'|'version'|'basePricePaise'>;
  selectedPlanSnapshot?: ImmutablePlanSnapshotV1;
  terms: AgreementTermsV1;
}

export interface ExecutedAgreementRecordV1 {
  revision: number;
  executedAt: string;
  actorUid: string;
  actorName: string;
  executedAgreementRef: string;
  canonicalAgreementSha256: string;
  serverVerificationId: string;
  accountId: string;
  purchaseIntentId: string | null;
  agreedAmountPaise: number;
  currency: typeof SUPPORTED_CURRENCY;
  verifiedSignatureStatus: 'authoritative_verified' | 'first_party_electronic_acceptance';
  executionMethod?: 'first_party_electronic_acceptance';
  terms: AgreementTermsV1;
}

export interface CanonicalSignatureVerificationRequestV1 {
  agreementId: string;
  approvedRevision: number;
  expectedCanonicalSha256: string;
  agreedAmountPaise: number;
  currency: typeof SUPPORTED_CURRENCY;
  authorId: string | null;
  authorUid: string | null;
  accountId: string;
  purchaseIntentId: string;
  executedAgreementRef: string;
  verificationToken: string | null;
}

export interface CanonicalSignatureVerificationResultV1 {
  verified: boolean;
  verificationSource: 'trusted_server';
  verifiedSignatureStatus: 'authoritative_verified';
  serverVerificationId: string;
  executedAgreementRef: string;
  canonicalAgreementSha256: string;
  verifiedAt: string;
  reason?: string;
}

export interface CanonicalSignatureVerifierAdapter {
  readonly configured: boolean;
  readonly provider: string;
  verifyExecution(
    request: CanonicalSignatureVerificationRequestV1,
  ): Promise<CanonicalSignatureVerificationResultV1>;
}

export interface PaymentProviderReadinessAdapter {
  readonly configured: boolean;
  readonly provider: string;
  assertReadyForPayment(context: {
    requestId: string;
    agreedTotalPaise: number;
    currency: typeof SUPPORTED_CURRENCY;
    executedAgreementRef: string;
  }): Promise<{ provider: string; ready: true }>;
}

export interface AgreementClauseProposal {
  id:string;approvedRevision:number;start:number;end:number;originalText:string;proposedText:string;reason:string;
  status:'pending'|'accepted'|'rejected'|'countered';responseNote?:string|null;counterText?:string|null;at:string;resolvedAt?:string|null;
}
export interface ClauseDecision {id:string;decision:'accepted'|'rejected'|'countered';note:string;counterText?:string}
export interface PublishingRequestDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  source: 'online_request' | 'offline' | 'whatsapp' | 'office' | 'existing_member';
  stage: PublishingRequestStageV1;
  authorId: string | null;
  authorUid: string | null;
  authorName: string;
  authorEmail: string;
  authorPhone: string;
  /** Optional customer-provided intake information; not a signed invoice or legal address. */
  penName?: string;
  billingAddress?: string;
  language?: string;
  genre?: string;
  authorGovtId?: string;
  bookTitle: string;
  manuscriptSummary: string;
  standardTermsRef?: string;
  customRequirements: string;
  selectedPlanSnapshot: ImmutablePlanSnapshotV1;
  agreementTerms?: AgreementTermsV1;
  promotion?: {
    code: string;
    revision?: number;
    planId?: string;
    originalPaise: number;
    discountPaise: number;
    payablePaise: number;
    test?: boolean;
  } | null;
  agreedTotalPaise: number;
  currency: typeof SUPPORTED_CURRENCY;
  requestedChanges: RequestedChangeItemV1[];
  consultations?: ConsultationRecordV1[];
  messages?: NegotiationMessageV1[];
  planCustomizationThread?: AgreementCustomizationCommentV1[];
  agreementCustomizationThread?: AgreementCustomizationCommentV1[];
  agreementRevisions?: AgreementRevisionSnapshotV1[];
  historicalExecutedSnapshots?: ExecutedAgreementRecordV1[];
  coordinatorUid: string | null;
  coordinatorName: string;
  followUpDate: string | null;
  authorVisibleResponse: string;
  /** Strictly internal — stripped before returning to author callers */
  internalNotes: string;
  revision: number;
  approvedRevision?: number | null;
  approvedAt?: string | null;
  approvedByUid?: string | null;
  approvedCanonicalSha256?: string | null;
  approvedLegalText?: string | null;
  legalDraft?: {text:string;version:number;updatedAt:string;updatedByUid:string};
  clauseProposals?:AgreementClauseProposal[];
  originalPlanSnapshot?: ImmutablePlanSnapshotV1;
  approvedExecutionMode?: 'first_party' | 'external' | null;
  approvedSignatureOrder?: 'publisher_first' | null;
  authorAgreementReview?: {decision:'accepted'|'changes_requested';note:string;at:string;approvedRevision:number;approvedCanonicalSha256:string}|null;
  firstPartyPublisherSignature?: {typedName:string;signedAt:string;approvedRevision:number;approvedCanonicalSha256:string}|null;
  firstPartyAuthorSignature?: {typedName:string; signedAt:string; approvedRevision:number; approvedCanonicalSha256:string} | null;
  executionMethod?: 'first_party_electronic_acceptance';
  agreementExecuted: boolean;
  agreementExecutedAt: string | null;
  executedAgreementRef: string | null;
  canonicalAgreementSha256: string | null;
  executionVerificationId?: string | null;
  paymentReady: boolean;
  cancellationReason?: string | null;
  rejectionReason?: string | null;
  returnedToAuthor?: {
    note: string;
    at: string;
    byUid?: string;
    byName?: string;
    revision?: number;
    resolvedAt?: string | null;
    resolvedRevision?: number;
  } | null;
  createdAt: string;
  createdByUid: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface CreatePublishingRequestInputV1 {
  source: 'online_request' | 'offline' | 'whatsapp' | 'office' | 'existing_member';
  planId: string;
  authorId?: string | null;
  authorUid?: string | null;
  authorName: string;
  authorEmail: string;
  authorPhone?: string;
  bookTitle: string;
  manuscriptSummary?: string;
  standardTermsRef?: string;
  customRequirements?: string;
  requestedChanges?: Array<{ summary: string }>;
  coordinatorName?: string;
}

export interface UpdatePublishingRequestDetailsInputV1 {
  expectedRevision: number;
  authorName?: string;
  authorPhone?: string;
  bookTitle?: string;
  manuscriptSummary?: string;
  customRequirements?: string;
  addRequestedChange?: { summary: string; decisionNote?: string };
  penName?: string;
  billingAddress?: string;
  language?: string;
  genre?: string;
  authorGovtId?: string;
}

export interface UpdatePublishingRequestReviewInputV1 {
  expectedRevision: number;
  stage?: PublishingRequestStageV1;
  coordinatorUid?: string | null;
  coordinatorName?: string;
  followUpDate?: string | null;
  internalNotes?: string;
  authorVisibleResponse?: string;
  requestedChangeDecisions?: Array<{
    changeId: string;
    status: 'pending' | 'accepted' | 'rejected';
    decisionNote: string;
  }>;
}

export interface AddConsultationInputV1 {
  expectedRevision: number;
  channel: ConsultationChannelV1;
  summary: string;
  coordinator?: string;
  followUpDate?: string | null;
}

export interface AddNegotiationMessageInputV1 {
  expectedRevision: number;
  visibility: 'author_visible' | 'internal_only';
  body: string;
  sender?: string;
}

export interface CustomizeAgreementInputV1 {
  expectedRevision: number;
  standardTermsRef?: string;
  additionalServices: Array<{ id?: string; name: string; pricePaise: number }>;
  negotiatedDiscountPaise: number;
  customizedDeliverables: string[];
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  specialConditions?: string;
  flexiblePaymentSchedule: {
    mode: PaymentScheduleModeV1;
    summary: string;
    installments?: Array<{
      id?: string;
      label: string;
      amountPaise: number;
      dueDate?: string | null;
      trigger?: string;
    }>;
  };
  revisionSummary?: string;
  actorName?: string;
}

export interface ApproveAgreementInputV1 {
  expectedRevision: number;
  sendForSignature?: boolean;
  legalText?: string;
  expectedDraftVersion?: number;
  publisherSignature?: {typedName:string;consent:boolean;consentVersion:'1.0.0';appearance?:{format:'mono_bitmap_v1';data:string}|null};
  executionMode?: 'first_party' | 'external';
  approvalNote?: string;
  actorName?: string;
}

export interface OpenAgreementRevisionInputV1 {
  expectedRevision: number;
  reason: string;
  actorName?: string;
}

export interface VerifyAgreementExecutionInputV1 {
  expectedRevision: number;
  executedAgreementRef: string;
  accountId: string;
  purchaseIntentId: string;
  authorId?: string | null;
  canonicalAgreementSha256?: string;
  verificationToken?: string;
  actorName?: string;
}

export interface ProceedToPaymentInputV1 {
  expectedRevision: number;
  actorName?: string;
}

export interface CancelOrRejectRequestInputV1 {
  expectedRevision: number;
  action: 'cancel' | 'reject';
  reason: string;
  actorName?: string;
}

export interface PublishingRequestListQueryV1 {
  limit?: number;
  cursor?: string | null;
  stage?: PublishingRequestStageV1;
  coordinatorName?: string;
  authorId?: string;
  search?: string;
}

export interface PublishingRequestListResponseV1 {
  items: PublishingRequestDocumentV1[];
  nextCursor: string | null;
  limit: number;
}

/* ============================================================================
 * 4. Author Submissions, Operations & Commercial Contracts
 * ========================================================================== */

export interface AuthorSubmissionDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  projectId: string;
  authorId: string;
  authorUid: string;
  versionNumber: number;
  method: 'direct_upload' | 'external_https_link';
  fileName: string;
  fileFormat: 'docx' | 'pdf' | 'txt';
  fileSizeBytes: number | null;
  storageObjectPath: string | null;
  externalHttpsUrl: string | null;
  linkAccessibilityStatus: 'unverified' | 'accessible' | 'inaccessible' | 'not_applicable';
  submissionNotes: string;
  reviewStatus: 'submitted' | 'in_editorial_review' | 'revision_requested' | 'approved_final';
  assignedEditorialUid: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface CommercialPaymentPlanDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  projectId: string;
  authorId: string;
  currency: typeof SUPPORTED_CURRENCY;
  agreedDealPaise: number;
  additionalChargesPaise: number;
  approvedDiscountPaise: number;
  zohoBooksSyncStatus: 'not_configured' | 'pending_sync' | 'synced';
  zohoPaymentsStatus: 'not_configured' | 'pending_payment' | 'verified';
  revision: number;
  updatedAt: string;
}

/* ============================================================================
 * 5. Private File Storage Foundation Contracts (Batch 4.3 Ready)
 * ========================================================================== */

export type PrivateStorageAssetKind = 'manuscript' | 'author_photo' | 'cover_reference';

export interface SignedUploadRequestContract {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  assetKind: PrivateStorageAssetKind;
  projectId: string;
  authorId: string;
  fileName: string;
  mimeType: string;
  declaredSizeBytes: number;
  sha256Checksum: string;
}

export interface SignedUploadGrantContract {
  uploadId: string;
  storageObjectPath: string;
  signedUploadUrl: string;
  expiresAt: string;
  maxBytes: number;
  requiredContentType: string;
  quarantineState: 'pending_upload' | 'quarantined_scanning' | 'verified_clean' | 'rejected';
}

export interface SignedDownloadGrantContract {
  storageObjectPath: string;
  signedDownloadUrl: string;
  expiresAt: string;
  contentDisposition: 'attachment';
}

export interface StorageOrphanCleanupPolicy {
  unreferencedUploadTtlHours: number;
  quarantineRetentionDays: number;
  deleteRequiresServerAuditEvent: true;
}

export const DEFAULT_STORAGE_ORPHAN_POLICY: StorageOrphanCleanupPolicy = {
  unreferencedUploadTtlHours: 24,
  quarantineRetentionDays: 14,
  deleteRequiresServerAuditEvent: true,
};

const SAFE_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

/**
 * Generates private, non-guessable, project-scoped Cloud Storage object paths.
 * Rejects path traversal (`..`, `/`, `\`) and unsafe characters.
 */
export function buildPrivateStoragePath(input: {
  assetKind: PrivateStorageAssetKind;
  authorId: string;
  projectId: string;
  uploadId: string;
  extension: string;
}): string {
  const ext = input.extension.trim().toLowerCase().replace(/^\./, '');
  if (
    !['manuscript','author_photo','cover_reference'].includes(input.assetKind) ||
    !SAFE_SEGMENT_RE.test(input.authorId) ||
    !SAFE_SEGMENT_RE.test(input.projectId) ||
    !SAFE_SEGMENT_RE.test(input.uploadId) ||
    !/^[a-z0-9]{2,8}$/.test(ext)
  ) {
    throw new Error('Invalid private storage path segment.');
  }
  return `private/${input.assetKind}/${input.authorId}/${input.projectId}/${input.uploadId}.${ext}`;
}

/**
 * Validates file upload size, extension, MIME type, and external HTTPS fallback rule.
 */
export function validatePrivateFileUploadContract(input: {
  assetKind: PrivateStorageAssetKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): {
  valid: boolean;
  requiresExternalHttpsFallback: boolean;
  error?: string;
} {
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    return {
      valid: false,
      requiresExternalHttpsFallback: false,
      error: 'File size must be a positive integer byte count.',
    };
  }

  const ext = input.fileName.split('.').pop()?.toLowerCase() ?? '';

  const mimeByExt: Record<string,string> = {pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',txt:'text/plain',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',avif:'image/avif'};
  if (mimeByExt[ext] !== input.mimeType || /[\\/]/.test(input.fileName)) return {valid:false,requiresExternalHttpsFallback:false,error:'Invalid file name or MIME type.'};
  if (input.assetKind === 'cover_reference' && ext === 'pdf') return {valid:input.sizeBytes<=MAX_DIRECT_MANUSCRIPT_BYTES,requiresExternalHttpsFallback:input.sizeBytes>MAX_DIRECT_MANUSCRIPT_BYTES};
  if (input.assetKind === 'manuscript') {
    if (input.sizeBytes > MAX_DIRECT_MANUSCRIPT_BYTES) {
      return {
        valid: false,
        requiresExternalHttpsFallback: true,
        error:
          'Files exceeding 20,000,000 bytes (20 MB) must use external HTTPS link submission.',
      };
    }
    if (!ALLOWED_MANUSCRIPT_EXTENSIONS.includes(ext as (typeof ALLOWED_MANUSCRIPT_EXTENSIONS)[number])) {
      return {
        valid: false,
        requiresExternalHttpsFallback: false,
        error: 'Supported manuscript formats are DOCX, PDF, and TXT.',
      };
    }
    if (!ALLOWED_MANUSCRIPT_MIME_TYPES.includes(input.mimeType as (typeof ALLOWED_MANUSCRIPT_MIME_TYPES)[number])) {
      return {
        valid: false,
        requiresExternalHttpsFallback: false,
        error: 'Manuscript MIME type does not match allowed formats.',
      };
    }
    return { valid: true, requiresExternalHttpsFallback: false };
  }

  if (input.sizeBytes > MAX_PROFILE_PHOTO_BYTES) {
    return {
      valid: false,
      requiresExternalHttpsFallback: false,
      error: 'Image uploads must be 20,000,000 bytes (20 MB) or smaller.',
    };
  }
  if (!ALLOWED_PHOTO_EXTENSIONS.includes(ext as (typeof ALLOWED_PHOTO_EXTENSIONS)[number])) {
    return {
      valid: false,
      requiresExternalHttpsFallback: false,
      error: 'Supported image formats are JPG, PNG, WebP, and AVIF.',
    };
  }
  if (!ALLOWED_PHOTO_MIME_TYPES.includes(input.mimeType as (typeof ALLOWED_PHOTO_MIME_TYPES)[number])) {
    return {
      valid: false,
      requiresExternalHttpsFallback: false,
      error: 'Image MIME type does not match allowed formats.',
    };
  }
  return { valid: true, requiresExternalHttpsFallback: false };
}

/**
 * Validates file magic bytes against declared format to prevent spoofed uploads.
 */
export function validateFileMagicBytes(
  format: 'pdf' | 'docx' | 'txt' | 'jpg' | 'png' | 'webp' | 'avif',
  headerBytes: Uint8Array,
): boolean {
  if (headerBytes.length === 0) return false;
  switch (format) {
    case 'pdf':
      // %PDF-
      return (
        headerBytes.length >= 5 &&
        headerBytes[0] === 0x25 &&
        headerBytes[1] === 0x50 &&
        headerBytes[2] === 0x44 &&
        headerBytes[3] === 0x46 &&
        headerBytes[4] === 0x2d
      );
    case 'docx':
      // ZIP PK\x03\x04
      return (
        headerBytes.length >= 4 &&
        headerBytes[0] === 0x50 &&
        headerBytes[1] === 0x4b &&
        headerBytes[2] === 0x03 &&
        headerBytes[3] === 0x04
      );
    case 'png':
      return (
        headerBytes.length >= 8 &&
        headerBytes[0] === 0x89 &&
        headerBytes[1] === 0x50 &&
        headerBytes[2] === 0x4e &&
        headerBytes[3] === 0x47 && headerBytes[4] === 0x0d && headerBytes[5] === 0x0a && headerBytes[6] === 0x1a && headerBytes[7] === 0x0a
      );
    case 'jpg':
      return (
        headerBytes.length >= 3 &&
        headerBytes[0] === 0xff &&
        headerBytes[1] === 0xd8 &&
        headerBytes[2] === 0xff
      );
    case 'webp':
      // RIFF....WEBP
      return (
        headerBytes.length >= 12 &&
        headerBytes[0] === 0x52 &&
        headerBytes[1] === 0x49 &&
        headerBytes[2] === 0x46 &&
        headerBytes[3] === 0x46 &&
        headerBytes[8] === 0x57 &&
        headerBytes[9] === 0x45 &&
        headerBytes[10] === 0x42 &&
        headerBytes[11] === 0x50
      );
    case 'avif': {
      // ISO Base Media File Format: [4-byte boxSize]['ftyp'][majorBrand][minorVersion][compatibleBrands...]
      if (headerBytes.length < 16) return false;
      const isFtyp =
        headerBytes[4] === 0x66 &&
        headerBytes[5] === 0x74 &&
        headerBytes[6] === 0x79 &&
        headerBytes[7] === 0x70;
      if (!isFtyp) return false;
      const hasAvifBrandAt = (off: number) =>
        off + 4 <= headerBytes.length &&
        headerBytes[off] === 0x61 &&
        headerBytes[off + 1] === 0x76 &&
        headerBytes[off + 2] === 0x69 &&
        (headerBytes[off + 3] === 0x66 || headerBytes[off + 3] === 0x73);
      if (hasAvifBrandAt(8)) return true;
      for (let off = 16; off + 4 <= headerBytes.length; off += 4) {
        if (hasAvifBrandAt(off)) return true;
      }
      return false;
    }
    case 'txt':
      // Reject NUL bytes in plain text files
      return !headerBytes.some((b) => b === 0x00);
  }
}

export function validateExternalSubmissionHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('External manuscript link must be a valid HTTPS URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('External manuscript link must use HTTPS.');
  }
  if (parsed.username || parsed.password || !parsed.hostname.includes('.') || /^(?:\d+\.){3}\d+$/.test(parsed.hostname) || parsed.hostname.endsWith('.localhost') || parsed.hostname.endsWith('.local') || parsed.hostname.endsWith('.internal')) {
    throw new Error('External manuscript link must point to a public HTTPS host.');
  }
  return parsed.toString();
}

/* ============================================================================
 * 6. Backend Audit Trail & Secret Redaction
 * ========================================================================== */

export interface BackendAuditEventDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  entityType:
    | 'publishing_request'
    | 'crm_lead'
    | 'crm_author'
    | 'offline_author_registration'
    | 'author_identity_mapping'
    | 'author_account'
    | 'author_submission'
    | 'agreement'
    | 'commercial_payment'
    | 'storage_object';
  entityId: string;
  action: string;
  actorUid: string;
  actorRole: PlatformRole;
  actorEmail: string | null;
  requestId: string | null;
  idempotencyKey: string | null;
  occurredAt: string;
  metadata: Record<string, unknown>;
}

const SENSITIVE_KEY_RE =
  /(token|secret|password|authorization|credential|cookie|api[-_]?key|card|cvv|pan|upi|bank|iban|account[-_]?number|manuscript[-_]?body|raw[-_]?manuscript|raw[-_]?content|private[-_]?key)/i;

/**
 * Recursively redacts credentials, auth tokens, payment instruments, and raw manuscript
 * content before writing any backend audit event.
 */
export function redactSensitiveAuditMetadata(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const redactValue = (val: unknown, depth: number): unknown => {
    if (depth > 5) return '[REDACTED_DEPTH]';
    if (val === null || val === undefined) return val;
    if (typeof val === 'string') {
      if (val.startsWith('Bearer ') || val.length > 500) {
        return '[REDACTED]';
      }
      return val;
    }
    if (typeof val === 'number' || typeof val === 'boolean') return val;
    if (Array.isArray(val)) {
      return val.slice(0, 50).map((item) => redactValue(item, depth + 1));
    }
    if (typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (SENSITIVE_KEY_RE.test(k)) {
          out[k] = '[REDACTED]';
        } else {
          out[k] = redactValue(v, depth + 1);
        }
      }
      return out;
    }
    return '[REDACTED]';
  };

  return redactValue(input, 0) as Record<string, unknown>;
}

/* ============================================================================
 * 7. Fast Track 1B — CRM, Lead Conversion, Offline Registration & Identity Prep
 * ========================================================================== */

export type CrmLeadStageV1 =
  | 'new'
  | 'contacted'
  | 'consultation'
  | 'proposal'
  | 'follow_up'
  | 'negotiation'
  | 'converted'
  | 'closed';

export type CrmLeadSourceV1 =
  | 'manual_enquiry'
  | 'website'
  | 'whatsapp'
  | 'phone'
  | 'office'
  | 'referral'
  | 'existing_member';

export interface CrmLeadActivityEventV1 {
  id: string;
  at: string;
  action: string;
  note: string;
  actorUid: string;
  actorName: string;
}

export interface CrmLeadDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  name: string;
  email: string;
  phone: string;
  bookTitle: string;
  source: CrmLeadSourceV1;
  stage: CrmLeadStageV1;
  assignedCoordinatorUid: string | null;
  assignedCoordinatorName: string;
  followUpDate: string | null;
  /** Strictly internal CRM notes — never exposed to non-staff actors */
  internalNotes: string;
  consultations: ConsultationRecordV1[];
  events: CrmLeadActivityEventV1[];
  authorId: string | null;
  publishingRequestId: string | null;
  linkedProjectIds: string[];
  revision: number;
  createdAt: string;
  createdByUid: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface CrmAuthorProfileDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
  primaryBookTitle: string;
  penName: string;
  planName: string;
  sourceLeadId: string | null;
  registrationSource: 'online_request' | 'offline' | 'whatsapp' | 'office' | 'existing_member' | 'crm_conversion';
  customerAccountId: string | null;
  linkedPublishingRequestIds: string[];
  linkedProjectIds: string[];
  coordinatorUid: string | null;
  coordinatorName: string;
  status: 'onboarding' | 'active_author';
  identityStatus: 'unlinked_pending_verification' | 'verified_identity_prepared';
  revision: number;
  createdAt: string;
  createdByUid: string;
  updatedAt: string;
  updatedByUid: string;
}

export type CanonicalIdentityVerificationStatusV1 =
  | 'unlinked_pending_verification'
  | 'verified_identity_prepared';

export type PreparedEntitlementStatusV1 =
  | 'not_prepared'
  | 'not_invited'
  | 'pending_verification';

/**
 * Canonical Author Identity Mapping prepared by Fast Track 1B.
 * - Never activates author workspace access (`authorWorkspaceEligible` stays `false`).
 * - Never grants the `author` platform role.
 * - Keeps bookstore customer capability strictly independent of author access.
 * - Never stores an unverified manually entered Firebase UID as verified.
 */
export interface CanonicalAuthorIdentityMappingV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  authorId: string;
  authorEmail: string;
  firebaseUid: string | null;
  firebaseUidVerified: boolean;
  verificationSource: 'none' | 'firebase_auth_verified';
  verificationStatus: CanonicalIdentityVerificationStatusV1;
  customerAccountId: string | null;
  bookstoreCustomerEligible: boolean;
  customerCapabilityIndependent: true;
  publishingRequestId: string | null;
  entitlementDocPath: string | null;
  entitlementStatus: PreparedEntitlementStatusV1;
  authorWorkspaceEligible: false;
  preparedAt: string;
  preparedByUid: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface IdentityOwnershipVerifierAdapter {
  readonly configured: boolean;
  verifyUidOwnership(input: {
    firebaseUid: string;
    expectedEmail: string;
  }): Promise<{
    verified: boolean;
    firebaseUid: string;
    verifiedEmail: string | null;
    reason?: string;
  }>;
}

export type OfflineRegistrationModeV1 =
  | 'new_author'
  | 'existing_author'
  | 'existing_customer';

export type OfflineRegistrationAgreementStatusV1 =
  | 'draft'
  | 'sent_for_signature'
  | 'pending_canonical_verification';

export interface OfflineAuthorRegistrationDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  registrationMode: OfflineRegistrationModeV1;
  source: 'offline' | 'whatsapp' | 'office' | 'existing_member';
  authorId: string;
  customerAccountId: string | null;
  publishingRequestId: string;
  selectedPlanSnapshot: ImmutablePlanSnapshotV1;
  negotiatedAmountPaise: number;
  advanceAmountPaise: number;
  currency: typeof SUPPORTED_CURRENCY;
  agreementRef: string;
  agreementStatus: OfflineRegistrationAgreementStatusV1;
  flexiblePaymentSchedule: FlexiblePaymentScheduleV1;
  coordinatorUid: string | null;
  coordinatorName: string;
  /** Strictly false in Fast Track 1B: registration never activates author workspace */
  authorWorkspaceActivated: false;
  /** Strictly false in Fast Track 1B: registration never confirms payments */
  paymentConfirmed: false;
  /** Strictly false in Fast Track 1B: registration never creates unauthorized projects */
  projectCreated: false;
  identityMapping: CanonicalAuthorIdentityMappingV1;
  createdAt: string;
  createdByUid: string;
}

export interface CreateCrmLeadInputV1 {
  name: string;
  email?: string;
  phone?: string;
  bookTitle: string;
  source?: CrmLeadSourceV1;
  assignedCoordinatorUid?: string | null;
  assignedCoordinatorName?: string;
  followUpDate?: string | null;
  internalNotes?: string;
}

export interface UpdateCrmLeadInputV1 {
  expectedRevision: number;
  stage?: Exclude<CrmLeadStageV1, 'converted'>;
  assignedCoordinatorUid?: string | null;
  assignedCoordinatorName?: string;
  followUpDate?: string | null;
  internalNotes?: string;
  activityNote?: string;
  actorName?: string;
}

export interface AddCrmLeadConsultationInputV1 {
  expectedRevision: number;
  channel: ConsultationChannelV1;
  summary: string;
  coordinator?: string;
  followUpDate?: string | null;
}

export interface LinkLeadPublishingRequestInputV1 {
  expectedRevision: number;
  publishingRequestId: string;
  actorName?: string;
}

export interface ConvertLeadToAuthorInputV1 {
  expectedRevision: number;
  existingAuthorId?: string | null;
  email?: string;
  phone?: string;
  whatsapp?: string;
  penName?: string;
  planName?: string;
  publishingRequestId?: string | null;
  customerAccountId?: string | null;
  /** Only permitted when project exists and explicit authorization is verified server-side */
  projectId?: string | null;
  authorizeProjectLink?: boolean;
  /** Must be independently verified server-side if supplied */
  firebaseUid?: string | null;
  coordinatorName?: string;
  actorName?: string;
}

export interface ConvertLeadToAuthorResultV1 {
  converted: boolean;
  replayed?: boolean;
  lead: CrmLeadDocumentV1;
  author: CrmAuthorProfileDocumentV1;
  identityMapping: CanonicalAuthorIdentityMappingV1;
  linkedPublishingRequestId: string | null;
  linkedProjectId: string | null;
}

export interface CrmLeadListQueryV1 {
  limit?: number;
  cursor?: string | null;
  stage?: CrmLeadStageV1;
  assignedCoordinatorName?: string;
  followUpDue?: boolean;
  search?: string;
}

export interface CrmLeadListResponseV1 {
  items: CrmLeadDocumentV1[];
  nextCursor: string | null;
  limit: number;
}

export interface CrmAuthorListQueryV1 {
  limit?: number;
  cursor?: string | null;
  search?: string;
}

export interface CrmAuthorListResponseV1 {
  items: CrmAuthorProfileDocumentV1[];
  nextCursor: string | null;
  limit: number;
}

export interface CreateOfflineAuthorRegistrationInputV1 {
  registrationMode: OfflineRegistrationModeV1;
  source: 'offline' | 'whatsapp' | 'office' | 'existing_member';
  existingAuthorId?: string | null;
  customerAccountId?: string | null;
  /** Optional Firebase UID — rejected unless independently verified server-side */
  firebaseUid?: string | null;
  authorName: string;
  authorEmail: string;
  authorPhone?: string;
  bookTitle: string;
  planId: string;
  negotiatedAmountPaise: number;
  advanceAmountPaise: number;
  agreementRef: string;
  agreementStatus: OfflineRegistrationAgreementStatusV1;
  flexiblePaymentSchedule: {
    mode: PaymentScheduleModeV1;
    summary: string;
    installments: Array<{
      id?: string;
      label: string;
      amountPaise: number;
      dueDate?: string | null;
      trigger?: string;
    }>;
  };
  coordinatorUid?: string | null;
  coordinatorName?: string;
  specialConditions?: string;
  actorName?: string;
}

export interface OfflineAuthorRegistrationResultV1 {
  created: boolean;
  registration: OfflineAuthorRegistrationDocumentV1;
  author: CrmAuthorProfileDocumentV1;
  publishingRequest: PublishingRequestDocumentV1;
  identityMapping: CanonicalAuthorIdentityMappingV1;
}

/* ============================================================================
 * 8. Fast Track 1C — Central Identity, Author Access, Activation & UID Portal
 * ========================================================================== */

export type AuthorInvitationStatusV1 = 'pending' | 'accepted' | 'expired' | 'revoked';

export type AuthorAccountLifecycleStatusV1 =
  | 'pending_invite'
  | 'invited'
  | 'linked'
  | 'active'
  | 'suspended'
  | 'revoked';

export type AuthorActivationStateV1 =
  | 'not_invited'
  | 'invitation_sent'
  | 'account_linked'
  | 'author_workspace_active'
  | 'suspended'
  | 'revoked';

export type AuthorIdentityProofMethodV1 =
  | 'none'
  | 'invitation_acceptance'
  | 'authenticated_holder_link';

export type AuthorPaymentPrerequisiteModeV1 =
  | 'online_verified_required'
  | 'offline_flexible_installment';

export interface AuthorInvitationDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  authorId: string;
  invitedEmail: string;
  /** SHA-256 hex digest of the single-use opaque invitation token — raw token is NEVER persisted */
  tokenHashSha256: string;
  status: AuthorInvitationStatusV1;
  expiresAt: string;
  acceptedByUid: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  revokedByUid: string | null;
  revokeReason: string | null;
  createdAt: string;
  createdByUid: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface AuthorEntitlementDocumentV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  firebaseUid: string;
  authorId: string;
  legacyAuthorId: string | null;
  verifiedEmail: string;
  phone: string;
  medusaCustomerId: string | null;
  customerVerified: boolean;
  roles: Array<'customer' | 'author'>;
  status: AuthorAccountLifecycleStatusV1;
  activationState: AuthorActivationStateV1;
  authorWorkspaceEligible: boolean;
  bookstoreCustomerEligible: boolean;
  customerCapabilityIndependent: true;
  registrationSource:
    | 'online_request'
    | 'offline'
    | 'whatsapp'
    | 'office'
    | 'existing_member'
    | 'crm_conversion';
  linkedPublishingRequestIds: string[];
  authorizedProjectIds: string[];
  paymentPrerequisiteMode: AuthorPaymentPrerequisiteModeV1;
  paymentStatus: 'not_applicable' | 'verified_gateway' | 'installment_arrangement' | 'pending';
  /** Payment status and project milestone restrictions remain strictly independent of workspace access */
  milestoneRestrictionsIndependent: true;
  identityProofMethod: AuthorIdentityProofMethodV1;
  identityVerifiedAt: string | null;
  invitedAt: string | null;
  linkedAt: string | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  revokedAt: string | null;
  reactivatedAt: string | null;
  lastActionReason: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface ApprovedAuthorProjectionV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  id: string;
  authorId: string;
  legacyAuthorId: string | null;
  firebaseUid: string;
  email: string;
  name: string;
  status: 'active' | 'suspended' | 'revoked';
  authorWorkspaceEligible: boolean;
  authorizedProjectIds: string[];
  updatedAt: string;
  updatedByUid: string;
}

export interface AuthorProfileConsistencySummaryV1 {
  canonicalAuthorId: string;
  hasCrmAuthor: boolean;
  hasLegacyAuthor: boolean;
  hasApprovedProjection: boolean;
  hasIdentityMapping: boolean;
  hasAuthorAccount: boolean;
  linkedFirebaseUid: string | null;
  identityProofMethod: AuthorIdentityProofMethodV1;
  consistent: boolean;
}

export interface AuthorAccountOverviewV1 {
  authorId: string;
  authorName: string;
  authorEmail: string;
  registrationSource: string;
  activationState: AuthorActivationStateV1;
  identityMapping: CanonicalAuthorIdentityMappingV1 | null;
  account: AuthorEntitlementDocumentV1 | null;
  latestInvitation: Omit<AuthorInvitationDocumentV1, 'tokenHashSha256'> | null;
  consistency: AuthorProfileConsistencySummaryV1;
}

export interface IssueAuthorInvitationInputV1 {
  invitedEmail?: string;
  expiresInHours?: number;
  note?: string;
}

export interface IssueAuthorInvitationResultV1 {
  created: boolean;
  invitation: Omit<AuthorInvitationDocumentV1, 'tokenHashSha256'>;
  /** Returned ONCE to authorized staff to share out-of-band; never stored in Firestore or logs */
  invitationToken: string | null;
  authorId: string;
  activationState: AuthorActivationStateV1;
}

export interface AcceptAuthorInvitationInputV1 {
  invitationId: string;
  invitationToken: string;
}

export interface AcceptAuthorInvitationResultV1 {
  accepted: boolean;
  authorId: string;
  firebaseUid: string;
  account: AuthorEntitlementDocumentV1;
  identityMapping: CanonicalAuthorIdentityMappingV1;
}

export interface LinkVerifiedCustomerAccountInputV1 {
  customerAccountId: string;
  expectedRevision?: number;
}

export interface ActivateAuthorWorkspaceInputV1 {
  expectedRevision: number;
  publishingRequestId?: string | null;
  authorizedProjectId?: string | null;
  paymentReference?: string | null;
  paymentArrangementNote?: string;
  reason?: string;
}

export interface AuthorWorkspaceLifecycleReasonInputV1 {
  expectedRevision: number;
  reason: string;
  publishingRequestId?: string | null;
  authorizedProjectId?: string | null;
  paymentReference?: string | null;
}

export interface CustomerAccountVerifierAdapter {
  readonly configured: boolean;
  verifyCustomerAccount(input: {
    customerAccountId: string;
    firebaseUid: string | null;
    verifiedEmail: string;
  }): Promise<{
    verified: boolean;
    customerAccountId: string;
    verifiedEmail: string | null;
    reason?: string;
  }>;
}

export interface PaymentPrerequisiteVerifierAdapter {
  readonly configured: boolean;
  verifyAgreedPayment(input: {
    publishingRequestId: string;
    authorId: string;
    expectedAmountPaise: number;
    currency: typeof SUPPORTED_CURRENCY;
    paymentReference: string | null;
  }): Promise<{
    verified: boolean;
    verificationSource: 'trusted_gateway' | 'manual' | 'unverified';
    paymentReference: string | null;
    verifiedAmountPaise: number;
    reason?: string;
  }>;
}

export interface AuthorPortalWorkspacePayloadV1 {
  schemaVersion: typeof BACKEND_SCHEMA_VERSION;
  authMode: 'firebase_uid';
  firebaseUid: string;
  authorId: string;
  accountStatus: 'active';
  bookstoreCustomerEligible: boolean;
  author: {
    id: string;
    name: string;
    email: string;
    phone: string;
    penName: string;
    planName: string;
  };
  projects: Array<Record<string, unknown>>;
  agreements: Array<Record<string, unknown>>;
  publishingRequests: Array<PublishingRequestDocumentV1>;
  royalties: Array<Record<string, unknown>>;
  supportTickets: Array<Record<string, unknown>>;
}



