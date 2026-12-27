export type PublishingRequestStage =
  | 'request_received'
  | 'under_review'
  | 'consultation'
  | 'revised_agreement'
  | 'awaiting_signature'
  | 'signed'
  | 'awaiting_payment'
  | 'author_activation';

export const PUBLISHING_REQUEST_STAGE_LABELS: Record<PublishingRequestStage, string> = {
  request_received: 'Request received',
  under_review: 'Under review',
  consultation: 'Consultation',
  revised_agreement: 'Revised agreement',
  awaiting_signature: 'Awaiting signature',
  signed: 'Signed',
  awaiting_payment: 'Awaiting payment',
  author_activation: 'Author activation',
};

export interface PlanSnapshot {
  planName: 'Infinity' | 'Elite';
  basePriceInr: number;
  includedServices: string[];
  deliverables: string[];
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
}

export interface NegotiatedPlanTerms {
  originalSnapshot: PlanSnapshot;
  additionalServices: { id: string; name: string; priceInr: number }[];
  negotiatedDiscountInr: number;
  customizedDeliverables: string[];
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  agreedTotalInr: number;
  paymentScheduleSummary: string;
  specialConditions: string;
  updatedAt: string;
  updatedBy: string;
}

export interface RequestedChangeItem {
  id: string;
  summary: string;
  requestedBy: 'author' | 'coordinator';
  status: 'pending' | 'accepted' | 'rejected';
  decisionNote: string;
  at: string;
}

export interface ConsultationEntry {
  id: string;
  at: string;
  coordinator: string;
  channel: 'Phone' | 'WhatsApp' | 'Video call' | 'Office visit' | 'Email';
  summary: string;
  followUpDate: string;
}

export interface RequestMessage {
  id: string;
  visibility: 'author_visible' | 'internal_only';
  sender: string;
  body: string;
  at: string;
}

export interface RequestRevisionRecord {
  revision: number;
  at: string;
  actor: string;
  summary: string;
  agreedTotalInr: number;
}

/**
 * Authoritative agreement execution verification contract required before
 * checkout or payment unlock in connected mode.
 */
export interface AgreementVerificationContract {
  agreementId: string;
  authorId: string | null;
  accountId: string | null;
  purchaseIntentId: string | null;
  executedAgreementRef: string | null;
  planOrPackageId: string;
  approvedRevision: number;
  digestAlgorithm: 'SHA-256' | 'preview_fingerprint';
  executionSnapshotDigest: string;
  verificationSource: 'trusted_server' | 'preview_simulation';
  serverVerificationId: string | null;
  verifiedSignatureStatus: 'simulated_preview' | 'authoritative_verified';
  agreedAmountPaise: number;
  currency: 'INR';
  verifiedAt: string;
}

export interface SignedAgreementSnapshot {
  revision: number;
  executedAt: string;
  actor: string;
  digestAlgorithm?: 'SHA-256' | 'preview_fingerprint';
  executionSnapshotDigest: string;
  executedAgreementRef?: string | null;
  agreedTotalInr: number;
  agreedAmountPaise: number;
  currency: 'INR';
  verifiedSignatureStatus: 'simulated_preview' | 'authoritative_verified';
  planTerms: NegotiatedPlanTerms;
}

export interface PublishingRequest {
  id: string;
  projectId: string | null;
  authorId: string | null;
  source: RegistrationSource;
  stage: PublishingRequestStage;
  authorName: string;
  authorEmail: string;
  authorPhone: string;
  bookTitle: string;
  manuscriptSummary: string;
  coordinator: string;
  followUpDate: string;
  standardTermsRef: string;
  customRequirements: string;
  planTerms: NegotiatedPlanTerms;
  requestedChanges: RequestedChangeItem[];
  consultations: ConsultationEntry[];
  messages: RequestMessage[];
  revisions: RequestRevisionRecord[];
  currentRevision: number;
  agreementExecuted: boolean;
  agreementExecutedAt: string | null;
  paymentReady: boolean;
  verificationContract?: AgreementVerificationContract | null;
  historicalSignedSnapshots?: SignedAgreementSnapshot[];
  createdAt: string;
  updatedAt: string;
}

export type RegistrationSource =
  | 'online_request'
  | 'offline'
  | 'whatsapp'
  | 'office'
  | 'existing_member';

export const REGISTRATION_SOURCE_LABELS: Record<RegistrationSource, string> = {
  online_request: 'Online request',
  offline: 'Offline',
  whatsapp: 'WhatsApp',
  office: 'Direct office',
  existing_member: 'Existing member',
};

export type ActivationState =
  | 'not_invited'
  | 'invitation_sent'
  | 'verification_pending'
  | 'account_linked'
  | 'author_workspace_active'
  | 'suspended';

export const ACTIVATION_STATE_LABELS: Record<ActivationState, string> = {
  not_invited: 'Not invited',
  invitation_sent: 'Invitation sent',
  verification_pending: 'Verification pending',
  account_linked: 'Account linked',
  author_workspace_active: 'Author workspace active',
  suspended: 'Suspended',
};

export type AccountCapability =
  | 'registered_member'
  | 'bookstore_customer'
  | 'publishing_applicant'
  | 'approved_author'
  | 'customer_and_author'
  | 'suspended_author_access';

export const ACCOUNT_CAPABILITY_LABELS: Record<AccountCapability, string> = {
  registered_member: 'Registered member',
  bookstore_customer: 'Bookstore customer',
  publishing_applicant: 'Publishing applicant',
  approved_author: 'Approved author',
  customer_and_author: 'Customer and author',
  suspended_author_access: 'Suspended author access',
};

export type IdentityVerificationStatus =
  | 'unverified_manual_entry'
  | 'preview_simulated'
  | 'backend_verified';

export interface CentralAccountRecord {
  id: string;
  authorId: string;
  firebaseUid: string | null;
  medusaCustomerId: string | null;
  email: string;
  phone: string;
  contactVerified: boolean;
  identityVerificationStatus?: IdentityVerificationStatus;
  registrationSource: RegistrationSource;
  activationState: ActivationState;
  capabilities: AccountCapability[];
  projectIds: string[];
  /** Kept strictly independent from payment status for offline/installment authors */
  authorWorkspaceEligible: boolean;
  bookstoreEligible: boolean;
  agreementStatus: string;
  paymentStatus: 'not_started' | 'partial' | 'settled' | 'overdue';
  pendingActions: string[];
  coordinator: string;
  packageName: 'Infinity' | 'Elite';
  dealAmountInr: number;
  advanceReceivedInr: number;
  invitedAt: string | null;
  linkedAt: string | null;
  backendAuthorizationRequired: true;
}

/**
 * Typed backend contract for atomic offline author + CRM + account + request/project/payment/audit registration.
 * Real author workspace entitlement is NEVER activated automatically by offline registration.
 */
export interface OfflineRegistrationTransactionContract {
  schemaVersion: '1.0.0';
  idempotencyKey: string;
  authorProfile: {
    name: string;
    email: string;
    phone: string;
    bookTitle: string;
  };
  crmRelationship: {
    status: 'Onboarding' | 'Active author';
    coordinator: string;
    source: RegistrationSource;
  };
  commercialAccount: {
    registrationSource: RegistrationSource;
    packageName: 'Infinity' | 'Elite';
    agreementStatus: string;
    dealAmountPaise: number;
    advanceReceivedPaise: number;
    currency: 'INR';
    coordinator: string;
    unverifiedFirebaseUidHint: string | null;
    unverifiedMedusaCustomerIdHint: string | null;
    activateRealEntitlement: false;
  };
  optionalReferences: {
    publishingRequestRef: string | null;
    projectRef: string | null;
    paymentPlanRef: string | null;
  };
  auditEvent: {
    action: 'offline_author.registered';
    requestedByAdminUid: string;
    requestedAt: string;
  };
}

/**
 * Typed backend contract for authoritative identity linking, workspace activation, and revocation.
 */
export interface AuthorIdentityBackendContract {
  operation: 'send_invite' | 'link_identity' | 'activate_workspace' | 'revoke_workspace' | 'check_entitlement';
  accountId: string;
  authorId: string;
  verifiedFirebaseUid: string | null;
  verifiedEmail: string;
  registrationSource: RegistrationSource;
  verifiedPaymentSatisfied: boolean;
  requestedByAdminUid: string;
  requestedAt: string;
}

export interface BulkPriceTier {
  minQty: number;
  unitPriceInr: number;
}

export interface PricingRevisionEntry {
  id: string;
  at: string;
  actor: string;
  previousUnitPriceInr: number;
  newUnitPriceInr: number;
  note: string;
}

export interface AuthorCopyPricingRule {
  id: string;
  projectId: string;
  bookId: string;
  editionId: string;
  authorId: string;
  format: 'paperback' | 'hardcover';
  currency?: 'INR';
  revision?: number;
  retailMrpInr: number;
  authorUnitPriceInr: number;
  minOrderQty: number;
  bulkTiers: BulkPriceTier[];
  authorOverridePriceInr: number | null;
  complimentaryIncluded: number;
  complimentaryAllocated: number;
  validFrom: string;
  validTo: string;
  stockAvailable: number;
  podAvailable: boolean;
  shippingPolicy: string;
  taxPercent: number;
  medusaVariantId: string | null;
  /** Enforces strict isolation from public storefront catalogue */
  privateToAuthorOnly: true;
  revisions: PricingRevisionEntry[];
}

export type AuthorCopyOrderStatus =
  | 'received'
  | 'confirmed'
  | 'awaiting_payment'
  | 'printing_or_allocation'
  | 'packed'
  | 'dispatched'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export const COPY_ORDER_STATUS_LABELS: Record<AuthorCopyOrderStatus, string> = {
  received: 'Received',
  confirmed: 'Confirmed',
  awaiting_payment: 'Awaiting payment',
  printing_or_allocation: 'Printing / allocation',
  packed: 'Packed',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export type OrderChannelKind = 'publishing_package' | 'retail_book' | 'author_copy';

export interface AuthorCopyOrderHistoryEntry {
  at: string;
  actor: string;
  status: AuthorCopyOrderStatus;
  note: string;
}

export interface AuthorCopyOrder {
  id: string;
  orderKind: 'author_copy';
  authorId: string;
  projectId: string;
  bookId: string;
  editionId: string;
  format: 'paperback' | 'hardcover';
  totalQuantity: number;
  complimentaryQuantity: number;
  paidQuantity: number;
  approvedUnitPriceInr: number;
  subtotalInr: number;
  shippingInr: number;
  taxInr: number;
  finalTotalInr: number;
  status: AuthorCopyOrderStatus;
  paymentStatus: 'not_applicable' | 'pending' | 'recorded' | 'verified' | 'refunded';
  deliveryAddress: string;
  printingRequirement: 'from_stock' | 'print_on_demand';
  inventoryAllocated: number;
  stockReserved?: number;
  stockReleasedOnCancel?: boolean;
  complimentaryRestored?: boolean;
  courier: string;
  trackingNumber: string;
  invoiceRef: string;
  linkedOpsOrderId: string | null;
  createdAt: string;
  history: AuthorCopyOrderHistoryEntry[];
}

export type PaymentMode = 'full' | 'advance' | 'installments' | 'milestone';

export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'online_reference';

export type PaymentRecordStatus =
  | 'recorded'
  | 'verified'
  | 'pending'
  | 'failed'
  | 'reversed'
  | 'refunded';

export const PAYMENT_STATUS_LABELS: Record<PaymentRecordStatus, string> = {
  recorded: 'Recorded (unverified)',
  verified: 'Verified',
  pending: 'Pending',
  failed: 'Failed',
  reversed: 'Reversed',
  refunded: 'Refunded',
};

export interface PaymentAllocation {
  installmentId: string;
  amountPaise: number;
}

export interface PaymentInstallment {
  id: string;
  label: string;
  milestone: string;
  amountInr: number;
  dueDate: string;
  paidInr: number;
  status: 'upcoming' | 'partial' | 'paid' | 'overdue';
  paymentLinkStatus: 'not_created' | 'sent_synthetic' | 'paid' | 'expired';
  notes: string;
}

export interface PaymentRecord {
  id: string;
  planId: string;
  projectId: string;
  authorId: string;
  installmentId: string | null;
  orderKind: OrderChannelKind;
  currency?: 'INR';
  amountInr: number;
  amountPaise?: number;
  /** Explicit per-installment allocations in integer paise; preserved across reversals/refunds */
  allocations?: PaymentAllocation[];
  method: PaymentMethod;
  status: PaymentRecordStatus;
  /** Manual references are NEVER marked gateway-verified */
  isGatewayVerified: boolean;
  /** True for preview/manual references; distinguishes from official Zoho Books/Payments receipts */
  syntheticReference?: boolean;
  referenceNumber: string;
  receiptNumber: string;
  zohoInvoiceRef: string;
  recordedAt: string;
  recordedBy: string;
  notes: string;
}

export interface ProjectPaymentPlan {
  id: string;
  projectId: string;
  authorId: string;
  mode: PaymentMode;
  agreedDealInr: number;
  additionalChargesInr: number;
  approvedDiscountInr: number;
  installments: PaymentInstallment[];
  authorizedExceptionNote: string;
  zohoBooksSyncStatus: 'pending_zoho_books';
  zohoPaymentsStatus: 'pending_zoho_payments';
  reconciliationStatus: 'balanced' | 'mismatch' | 'exception_noted';
  coordinator: string;
  updatedAt: string;
}

export interface ReceivableFollowUp {
  id: string;
  projectId: string;
  authorId: string;
  at: string;
  coordinator: string;
  channel: 'Phone' | 'WhatsApp' | 'Email' | 'Synthetic reminder';
  note: string;
  nextFollowUpDate: string;
}

export interface ReminderPolicyConfig {
  enabled: boolean;
  daysBeforeDue: number;
  overdueRepeatDays: number;
  stopWhenCleared: true;
  syntheticOnly: true;
}

export interface ProjectMilestoneNote {
  id: string;
  milestoneId: string;
  visibility: 'author_visible' | 'internal_only';
  author: string;
  body: string;
  at: string;
}

export interface ProjectProgressExtension {
  projectId: string;
  assignedLead: string;
  pendingAuthorAction: string;
  revisionSummary: string;
  paymentHold: boolean;
  paymentHoldReason: string;
  estimatedDatesByMilestone: Record<string, string>;
  updates: ProjectMilestoneNote[];
}

export interface CommercialState {
  requests: PublishingRequest[];
  accounts: CentralAccountRecord[];
  copyPricing: AuthorCopyPricingRule[];
  copyOrders: AuthorCopyOrder[];
  paymentPlans: ProjectPaymentPlan[];
  payments: PaymentRecord[];
  followUps: ReceivableFollowUp[];
  reminderPolicy: ReminderPolicyConfig;
  progressExtensions: Record<string, ProjectProgressExtension>;
}
