export const AUTHOR_MAX_UPLOAD_BYTES = 20_000_000;

export const MANUSCRIPT_FORMATS = ['docx', 'doc', 'pdf', 'txt'] as const;
export type ManuscriptFormat = (typeof MANUSCRIPT_FORMATS)[number];

export const PROFILE_PHOTO_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
export type ProfilePhotoFormat = (typeof PROFILE_PHOTO_FORMATS)[number];

export const COVER_REFERENCE_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'pdf'] as const;
export type CoverReferenceFormat = (typeof COVER_REFERENCE_FORMATS)[number];

export type SubmissionMethod = 'direct_upload' | 'external_link';

export type ExternalLinkStatus =
  | 'accessible'
  | 'requires_access'
  | 'unchecked'
  | 'broken';

export type ManuscriptReviewStatus =
  | 'submitted'
  | 'in_review'
  | 'revision_requested'
  | 'approved';

export type SubmissionStorageState =
  | 'simulated_local_metadata'
  | 'external_https_reference'
  | 'backend_verified_storage';

/**
 * Typed backend contract required before direct author uploads become authoritative
 * stored files. Preserves the exact 20,000,000-byte server cap.
 */
export interface SubmissionBackendValidationContract {
  submissionId: string;
  projectId: string;
  authorId: string;
  method: SubmissionMethod;
  maxAllowedBytes: typeof AUTHOR_MAX_UPLOAD_BYTES;
  declaredFileName: string;
  declaredSizeBytes: number | null;
  verifiedMimeType: string | null;
  sha256Digest: string | null;
  malwareScanStatus: 'pending' | 'clean' | 'quarantined';
  signedStorageObjectKey: string | null;
  externalHttpsUrl: string | null;
  storageState: SubmissionStorageState;
  validatedAt: string;
}

export interface ManuscriptSubmission {
  id: string;
  projectId: string;
  authorId: string;
  /** Links to Project.versions[i].id in PPMS projectModel */
  linkedVersionId: string | null;
  versionNumber: number;
  method: SubmissionMethod;
  /** Distinguishes local preview metadata from backend-verified private storage */
  storageState?: SubmissionStorageState;
  fileName: string;
  format: ManuscriptFormat;
  /** Size in bytes (null when submitted via external HTTPS link where size is unknown) */
  sizeBytes: number | null;
  /** Private storage key placeholder for future signed-URL backend upload */
  storagePath: string | null;
  /** Validated HTTPS external sharing URL (Google Drive, Dropbox, OneDrive, etc.) */
  externalUrl: string | null;
  externalProvider: string | null;
  externalLinkStatus: ExternalLinkStatus;
  submittedAt: string;
  submittedBy: 'author_portal_preview' | 'editorial_team';
  submissionNotes: string;
  reviewStatus: ManuscriptReviewStatus;
  assignedEditor: string;
  reviewNotes: string;
  isRevision: boolean;
  approvedAt: string | null;
  approvedBy: string | null;
  previewExcerpt: string;
}

export interface PhotoCropSpec {
  zoom: number;
  offsetX: number;
  offsetY: number;
  aspectRatio: '1:1' | '4:5';
}

export interface ImageOptimizationPipelineContract {
  pipelineStatus: 'pending_backend_pipeline' | 'optimized';
  sourceFileName: string | null;
  sourceSizeBytes: number | null;
  sourceMimeType: string | null;
  targetFormat: 'webp';
  targetVariants: {
    thumbnail: { width: number; height: number };
    profileCard: { width: number; height: number };
    publicPortrait: { width: number; height: number };
  };
  crop: PhotoCropSpec;
}

export type ProfileUpdateStatus =
  | 'pending_review'
  | 'changes_requested'
  | 'approved'
  | 'rejected';

export interface AuthorProfileUpdateRequest {
  id: string;
  authorId: string;
  submittedAt: string;
  status: ProfileUpdateStatus;
  assignedReviewer: string;
  /** Public editorial fields only — never includes private bank/contact/contract fields */
  proposedPenName: string;
  proposedBio: string;
  proposedPublicIntro: string;
  proposedShowOnOurAuthors: boolean;
  /** Optional photograph — profile updates are fully valid with photo omitted/null */
  photoAction: 'keep_existing' | 'upload_replacement' | 'remove_photo';
  proposedPhotoUrl: string | null;
  proposedPhotoFileName: string | null;
  proposedPhotoSizeBytes: number | null;
  proposedPhotoFormat: ProfilePhotoFormat | null;
  photoCrop: PhotoCropSpec | null;
  imagePipeline: ImageOptimizationPipelineContract | null;
  authorNote: string;
  reviewerNote: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

export interface ProfileUpdateHistoryEntry {
  id: string;
  authorId: string;
  requestId: string;
  at: string;
  actor: string;
  action: 'submitted' | 'approved' | 'rejected' | 'changes_requested' | 'visibility_changed';
  summary: string;
}

export interface PublicAuthorSyncPayload {
  authorId: string;
  name: string;
  penName: string;
  bio: string;
  publicIntro: string;
  photo: string | null;
  showOnOurAuthors: boolean;
  syncedFieldsOnly: true;
}

export interface CoverBriefAttachment {
  id: string;
  fileName: string;
  format: CoverReferenceFormat;
  sizeBytes: number;
  uploadedAt: string;
  caption: string;
  previewDataUrl: string | null;
  storagePath: string | null;
}

export interface CoverBriefExternalLink {
  id: string;
  label: string;
  url: string;
  provider: string;
  status: ExternalLinkStatus;
  addedAt: string;
}

export interface CoverBriefRevision {
  version: number;
  at: string;
  actor: string;
  summary: string;
}

export type CoverBriefStatus =
  | 'submitted'
  | 'clarification_requested'
  | 'acknowledged';

export interface CoverDesignBrief {
  id: string;
  projectId: string;
  authorId: string;
  version: number;
  status: CoverBriefStatus;
  assignedDesigner: string;
  updatedAt: string;
  conceptDescription: string;
  preferredStyle: string;
  preferredColors: string;
  typographyPreferences: string;
  coverTitleRequirement: string;
  coverSubtitleRequirement: string;
  frontCoverInstructions: string;
  backCoverInstructions: string;
  additionalInstructions: string;
  attachments: CoverBriefAttachment[];
  externalLinks: CoverBriefExternalLink[];
  revisions: CoverBriefRevision[];
  designerNotes: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

export type DiscussionChannel =
  | 'manuscript'
  | 'cover_design'
  | 'clarification'
  | 'revision_feedback'
  | 'general';

export type MessageVisibility = 'author_visible' | 'internal_only';

export interface MessageReference {
  id: string;
  kind: 'attachment' | 'external_link';
  label: string;
  url: string | null;
  sizeBytes: number | null;
}

export interface ProjectDiscussionMessage {
  id: string;
  projectId: string;
  authorId: string;
  channel: DiscussionChannel;
  visibility: MessageVisibility;
  senderRole: 'admin_team' | 'author';
  senderName: string;
  body: string;
  references: MessageReference[];
  createdAt: string;
  unreadByAdmin: boolean;
}

export type AutomationEventType =
  | 'manuscript_submitted'
  | 'revised_manuscript_submitted'
  | 'cover_brief_submitted'
  | 'cover_references_updated'
  | 'profile_update_submitted'
  | 'external_link_inaccessible'
  | 'revision_requested'
  | 'submission_approved';

export interface AutomationEvent {
  eventId: string;
  type: AutomationEventType;
  projectId: string | null;
  authorId: string;
  entityId: string;
  at: string;
  actor: string;
  assignee?: string;
  versionId?: string | null;
  summary: string;
  autoApproveProhibited: true;
}

export interface AutomationNotification {
  id: string;
  eventId: string;
  recipientRole: 'author' | 'editorial_team' | 'design_team' | 'admin_ops';
  recipientName: string;
  projectId: string | null;
  authorId: string;
  title: string;
  body: string;
  at: string;
  read: boolean;
  deliveryMode: 'in_app_synthetic_preview';
}

export interface AutomationLogEntry {
  id: string;
  eventId: string;
  eventType: AutomationEventType;
  projectId: string | null;
  authorId: string;
  outcome: 'executed' | 'deduplicated_skipped' | 'milestone_updated' | 'task_reopened';
  details: string;
  at: string;
}

export type QueueCategory =
  | 'new_manuscript'
  | 'revised_manuscript'
  | 'cover_brief'
  | 'cover_references'
  | 'profile_update'
  | 'external_link_access'
  | 'pending_author_response';

export type QueueItemStatus =
  | 'needs_review'
  | 'in_review'
  | 'awaiting_author'
  | 'access_required'
  | 'completed';

export interface CentralSubmissionQueueItem {
  id: string;
  category: QueueCategory;
  title: string;
  subtitle: string;
  authorId: string;
  authorName: string;
  projectId: string | null;
  projectTitle: string | null;
  assignee: string;
  status: QueueItemStatus;
  priority: 'high' | 'normal';
  submittedAt: string;
  sourceEntityId: string;
  deepLink: string;
}

export interface SubmissionPolicyConfig {
  authorMaxUploadBytes: number;
  authorMaxUploadLabel: string;
  serverEnforced: true;
  frontendCannotOverrideLimit: true;
  publisherSideLimitsUnchanged: true;
  supportedManuscriptFormats: readonly ManuscriptFormat[];
  supportedProfilePhotoFormats: readonly ProfilePhotoFormat[];
  supportedCoverReferenceFormats: readonly CoverReferenceFormat[];
  externalHttpsLinksEnabled: true;
  externalLinkAutoDownloadDisabled: true;
  profilePhotoMandatory: false;
  coverReferencesSeparateFromFinalFiles: true;
  manualApprovalRequired: true;
  autoApprovalAllowed: false;
}

export const SUBMISSION_POLICY_CONFIG: SubmissionPolicyConfig = {
  authorMaxUploadBytes: AUTHOR_MAX_UPLOAD_BYTES,
  authorMaxUploadLabel: '20 MB (20,000,000 bytes) per file',
  serverEnforced: true,
  frontendCannotOverrideLimit: true,
  publisherSideLimitsUnchanged: true,
  supportedManuscriptFormats: MANUSCRIPT_FORMATS,
  supportedProfilePhotoFormats: PROFILE_PHOTO_FORMATS,
  supportedCoverReferenceFormats: COVER_REFERENCE_FORMATS,
  externalHttpsLinksEnabled: true,
  externalLinkAutoDownloadDisabled: true,
  profilePhotoMandatory: false,
  coverReferencesSeparateFromFinalFiles: true,
  manualApprovalRequired: true,
  autoApprovalAllowed: false,
};

export interface AuthorSubmissionsState {
  manuscripts: ManuscriptSubmission[];
  profileUpdates: AuthorProfileUpdateRequest[];
  profileHistory: ProfileUpdateHistoryEntry[];
  coverBriefs: CoverDesignBrief[];
  discussions: ProjectDiscussionMessage[];
  notifications: AutomationNotification[];
  automationLogs: AutomationLogEntry[];
  processedEventIds: string[];
  /** Custom assignee overrides for queue items that originate from link-access alerts */
  queueAssignees: Record<string, string>;
}
