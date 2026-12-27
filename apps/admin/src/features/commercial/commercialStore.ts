import {
  assertPreviewOnlyMutation,
  type AppRuntimeMode,
} from '../../domain/appMode.ts';
import { upsertAuthorProfile } from '../authors/crmModel.ts';
import type { Author, CrmState } from '../authors/crmModel.ts';
import {
  computeCanonicalAgreementSnapshotSha256,
  computePreviewAgreementFingerprint,
  verifyAuthoritativeAgreementContract,
  type AgreementCanonicalBinding,
  type TrustedAgreementVerifier,
} from './agreementVerification.ts';
import {
  SUPPORTED_CURRENCY,
  assertFiniteNumber,
  assertNonNegativeInteger,
  assertNonNegativePaise,
  assertPositiveInteger,
  assertPositivePaise,
  assertValidCurrency,
  assertValidEmailAddress,
  assertValidIsoDate,
  inrToPaise,
  paiseToInr,
} from './money.ts';
import { BASE_PLAN_CATALOG } from './syntheticData.ts';
import type {
  AccountCapability,
  ActivationState,
  AgreementVerificationContract,
  AuthorCopyOrder,
  AuthorCopyOrderStatus,
  AuthorCopyPricingRule,
  BulkPriceTier,
  CentralAccountRecord,
  CommercialState,
  ConsultationEntry,
  OrderChannelKind,
  PaymentAllocation,
  PaymentInstallment,
  PaymentMethod,
  PaymentMode,
  PaymentRecord,
  PaymentRecordStatus,
  ProjectMilestoneNote,
  ProjectPaymentPlan,
  PublishingRequest,
  PublishingRequestStage,
  RegistrationSource,
  ReminderPolicyConfig,
  SignedAgreementSnapshot,
} from './types.ts';

function nextId(prefix: string, ids: string[]): string {
  let n = ids.length + 1;
  while (ids.includes(`${prefix}-${String(n).padStart(2, '0')}`)) n += 1;
  return `${prefix}-${String(n).padStart(2, '0')}`;
}

export {
  computeCanonicalAgreementSnapshotSha256,
  computePreviewAgreementFingerprint,
  verifyAuthoritativeAgreementContract,
  type AgreementCanonicalBinding,
  type TrustedAgreementVerifier,
};

/* ============================================================================
 * 1 & 2. Publishing Requests, Negotiation & Plan Customization
 * ========================================================================== */

/**
 * Explicit permitted stage transitions for the publishing request lifecycle.
 * Prevents skipping negotiation/signature states or reverting executed agreements.
 */
export const PUBLISHING_REQUEST_TRANSITIONS: Record<
  PublishingRequestStage,
  readonly PublishingRequestStage[]
> = {
  request_received: ['under_review', 'consultation'],
  under_review: ['consultation', 'revised_agreement'],
  consultation: ['revised_agreement', 'awaiting_signature'],
  revised_agreement: ['consultation', 'awaiting_signature'],
  awaiting_signature: ['revised_agreement', 'signed'],
  signed: ['awaiting_payment', 'author_activation'],
  awaiting_payment: ['author_activation'],
  author_activation: [],
};

/**
 * Cryptographic SHA-256 canonical agreement digest (`sha256:<64-hex>`).
 */
export function computeAgreementSnapshotDigest(
  req: Pick<
    PublishingRequest,
    | 'id'
    | 'authorId'
    | 'authorName'
    | 'authorEmail'
    | 'bookTitle'
    | 'currentRevision'
    | 'planTerms'
    | 'standardTermsRef'
    | 'customRequirements'
    | 'requestedChanges'
  >,
  binding: AgreementCanonicalBinding = {},
): string {
  return computeCanonicalAgreementSnapshotSha256(req, binding);
}

export function createPublishingRequest(
  state: CommercialState,
  input: {
    source: RegistrationSource;
    authorName: string;
    authorEmail: string;
    authorPhone: string;
    bookTitle: string;
    manuscriptSummary: string;
    planName: 'Infinity' | 'Elite';
    coordinator: string;
    customRequirements?: string;
    projectId?: string | null;
    authorId?: string | null;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): { state: CommercialState; created: PublishingRequest } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Creating publishing requests');
  }

  const name = input.authorName.trim();
  const title = input.bookTitle.trim();
  if (!name || !title) throw new Error('Author name and book title are required.');
  const cleanEmail = assertValidEmailAddress(input.authorEmail, 'Author email');

  const snapshot = BASE_PLAN_CATALOG[input.planName];
  if (!snapshot) throw new Error('Select a valid publishing plan.');

  const id = nextId('REQ', state.requests.map((r) => r.id));
  const created: PublishingRequest = {
    id,
    projectId: input.projectId ?? null,
    authorId: input.authorId ?? null,
    source: input.source,
    stage: 'request_received',
    authorName: name,
    authorEmail: cleanEmail,
    authorPhone: input.authorPhone.trim(),
    bookTitle: title,
    manuscriptSummary: input.manuscriptSummary.trim(),
    coordinator: input.coordinator.trim() || 'Meera Nair',
    followUpDate: '',
    standardTermsRef: 'Astralink Jaipur 14-Clause Standard Agreement v2',
    customRequirements: input.customRequirements?.trim() ?? '',
    planTerms: {
      originalSnapshot: { ...snapshot },
      additionalServices: [],
      negotiatedDiscountInr: 0,
      customizedDeliverables: [...snapshot.deliverables],
      includedAuthorCopies: snapshot.includedAuthorCopies,
      royaltyTerms: snapshot.royaltyTerms,
      publishingTimeline: snapshot.publishingTimeline,
      agreedTotalInr: snapshot.basePriceInr,
      paymentScheduleSummary: '100% upon agreement execution',
      specialConditions: '',
      updatedAt: at,
      updatedBy: input.coordinator.trim() || 'Coordinator',
    },
    requestedChanges: [],
    consultations: [],
    messages: [],
    revisions: [
      {
        revision: 1,
        at,
        actor: 'Intake',
        summary: `Initial ${snapshot.planName} request received.`,
        agreedTotalInr: snapshot.basePriceInr,
      },
    ],
    currentRevision: 1,
    agreementExecuted: false,
    agreementExecutedAt: null,
    paymentReady: false,
    verificationContract: null,
    historicalSignedSnapshots: [],
    createdAt: at,
    updatedAt: at,
  };

  return {
    state: { ...state, requests: [created, ...state.requests] },
    created,
  };
}

export function customizePublishingPlan(
  state: CommercialState,
  requestId: string,
  input: {
    additionalServices: { id: string; name: string; priceInr: number }[];
    negotiatedDiscountInr: number;
    customizedDeliverables: string[];
    includedAuthorCopies: number;
    royaltyTerms: string;
    publishingTimeline: string;
    paymentScheduleSummary: string;
    specialConditions: string;
    actor: string;
    revisionSummary: string;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Customizing negotiated plan terms');
  }

  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error('Publishing request not found.');
  if (req.agreementExecuted) {
    throw new Error(
      'Executed agreements are immutable. Open a new revision before altering negotiated terms.',
    );
  }

  const discountPaise = assertNonNegativePaise(input.negotiatedDiscountInr, 'Discount');
  assertNonNegativeInteger(input.includedAuthorCopies, 'Included author copies');

  const sanitizedServices = input.additionalServices.map((s, idx) => {
    const cleanName = s.name.trim();
    if (!cleanName) throw new Error('Additional service name is required.');
    const pricePaise = assertNonNegativePaise(s.priceInr, `Service price (${cleanName})`);
    return {
      id: s.id.trim() || `ADD-${idx + 1}`,
      name: cleanName,
      priceInr: paiseToInr(pricePaise),
    };
  });

  // Always preserve originalSnapshot unchanged
  const originalSnapshot = req.planTerms.originalSnapshot;
  const basePaise = assertNonNegativePaise(originalSnapshot.basePriceInr, 'Base package price');
  const addOnPaise = sanitizedServices.reduce(
    (sum, s) => sum + assertNonNegativePaise(s.priceInr, 'Additional service price'),
    0,
  );
  const grossPaise = basePaise + addOnPaise;
  if (discountPaise > grossPaise) {
    throw new Error('Negotiated discount cannot exceed total package and add-on amount.');
  }
  const agreedTotalInr = paiseToInr(grossPaise - discountPaise);
  const nextRevision = req.currentRevision + 1;

  return {
    ...state,
    requests: state.requests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            // Material term changes invalidate awaiting_signature and payment readiness
            stage:
              r.stage === 'request_received' ||
              r.stage === 'under_review' ||
              r.stage === 'consultation' ||
              r.stage === 'awaiting_signature'
                ? 'revised_agreement'
                : r.stage,
            currentRevision: nextRevision,
            paymentReady: false,
            verificationContract: null,
            updatedAt: at,
            planTerms: {
              originalSnapshot,
              additionalServices: sanitizedServices,
              negotiatedDiscountInr: paiseToInr(discountPaise),
              customizedDeliverables: input.customizedDeliverables,
              includedAuthorCopies: input.includedAuthorCopies,
              royaltyTerms: input.royaltyTerms.trim() || originalSnapshot.royaltyTerms,
              publishingTimeline: input.publishingTimeline.trim() || originalSnapshot.publishingTimeline,
              agreedTotalInr,
              paymentScheduleSummary: input.paymentScheduleSummary.trim(),
              specialConditions: input.specialConditions.trim(),
              updatedAt: at,
              updatedBy: input.actor.trim() || 'Admin',
            },
            revisions: [
              ...r.revisions,
              {
                revision: nextRevision,
                at,
                actor: input.actor.trim() || 'Admin',
                summary: input.revisionSummary.trim() || `Negotiated plan revision ${nextRevision}.`,
                agreedTotalInr,
              },
            ],
          }
        : r,
    ),
  };
}

export function addRequestChangeDecision(
  state: CommercialState,
  requestId: string,
  input: {
    changeId?: string;
    summary?: string;
    status: 'pending' | 'accepted' | 'rejected';
    decisionNote: string;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Updating requested agreement changes');
  }

  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error('Publishing request not found.');
  if (req.agreementExecuted) {
    throw new Error('Executed agreement cannot be edited directly.');
  }

  return {
    ...state,
    requests: state.requests.map((r) => {
      if (r.id !== requestId) return r;
      if (input.changeId) {
        return {
          ...r,
          updatedAt: at,
          requestedChanges: r.requestedChanges.map((c) =>
            c.id === input.changeId
              ? { ...c, status: input.status, decisionNote: input.decisionNote.trim() }
              : c,
          ),
        };
      }
      const cleanSummary = input.summary?.trim() ?? '';
      if (!cleanSummary) throw new Error('Enter a change summary.');
      const newChange = {
        id: nextId('CHG', r.requestedChanges.map((c) => c.id)),
        summary: cleanSummary,
        requestedBy: 'author' as const,
        status: input.status,
        decisionNote: input.decisionNote.trim(),
        at,
      };
      return {
        ...r,
        updatedAt: at,
        requestedChanges: [...r.requestedChanges, newChange],
      };
    }),
  };
}

export function addConsultationRecord(
  state: CommercialState,
  requestId: string,
  input: Omit<ConsultationEntry, 'id' | 'at'>,
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Logging consultation records');
  }
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error('Publishing request not found.');
  if (!input.summary.trim()) throw new Error('Enter consultation summary.');
  if (input.followUpDate) {
    assertValidIsoDate(input.followUpDate, 'Follow-up date');
  }

  return {
    ...state,
    requests: state.requests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            stage: r.stage === 'request_received' || r.stage === 'under_review' ? 'consultation' : r.stage,
            followUpDate: input.followUpDate || r.followUpDate,
            updatedAt: at,
            consultations: [
              {
                id: nextId('CONS', r.consultations.map((c) => c.id)),
                at,
                coordinator: input.coordinator.trim() || r.coordinator,
                channel: input.channel,
                summary: input.summary.trim(),
                followUpDate: input.followUpDate,
              },
              ...r.consultations,
            ],
          }
        : r,
    ),
  };
}

export function postRequestMessage(
  state: CommercialState,
  requestId: string,
  input: { visibility: 'author_visible' | 'internal_only'; sender: string; body: string },
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Posting negotiation messages');
  }
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error('Publishing request not found.');
  const clean = input.body.trim();
  if (!clean) throw new Error('Enter a message.');
  return {
    ...state,
    requests: state.requests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            updatedAt: at,
            messages: [
              ...r.messages,
              {
                id: nextId('RMSG', r.messages.map((m) => m.id)),
                visibility: input.visibility,
                sender: input.sender.trim() || 'Coordinator',
                body: clean,
                at,
              },
            ],
          }
        : r,
    ),
  };
}

/**
 * Enforces agreement-first workflow, explicit stage transition matrix,
 * executed-agreement immutability, and fail-closed server-backed SHA-256 verification
 * in connected mode.
 */
export function advancePublishingRequestStage(
  state: CommercialState,
  requestId: string,
  nextStage: PublishingRequestStage,
  actor: string,
  at: string,
  options?: {
    mode?: AppRuntimeMode;
    verificationContract?: AgreementVerificationContract | null;
    trustedVerifier?: TrustedAgreementVerifier | null;
  },
): CommercialState {
  const mode: AppRuntimeMode = options?.mode ?? 'preview';
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error('Publishing request not found.');

  if (
    req.agreementExecuted &&
    ['request_received', 'under_review', 'consultation', 'revised_agreement', 'awaiting_signature'].includes(
      nextStage,
    )
  ) {
    throw new Error(
      'Executed agreement is immutable. Create a new approved revision for material changes.',
    );
  }

  if (nextStage === 'awaiting_payment' && !req.agreementExecuted) {
    throw new Error('Author cannot proceed to payment until the final agreement is executed.');
  }

  const allowedNext = PUBLISHING_REQUEST_TRANSITIONS[req.stage];
  if (!allowedNext.includes(nextStage)) {
    throw new Error(
      `Invalid agreement stage transition from "${req.stage}" to "${nextStage}".`,
    );
  }

  const becomesSigned = nextStage === 'signed';
  let nextVerificationContract = req.verificationContract ?? null;
  let nextSnapshots: SignedAgreementSnapshot[] = req.historicalSignedSnapshots ?? [];

  if (becomesSigned) {
    const agreedPaise = inrToPaise(req.planTerms.agreedTotalInr, 'Agreed total');

    if (mode !== 'preview') {
      nextVerificationContract = verifyAuthoritativeAgreementContract(
        req,
        options?.verificationContract,
        options?.trustedVerifier,
      );
    } else {
      const previewFingerprint = computePreviewAgreementFingerprint(req);
      nextVerificationContract = options?.verificationContract ?? {
        agreementId: req.id,
        authorId: req.authorId,
        accountId:
          state.accounts.find((a) => a.authorId === req.authorId)?.id ?? null,
        purchaseIntentId: null,
        executedAgreementRef: null,
        planOrPackageId: req.planTerms.originalSnapshot.planName,
        approvedRevision: req.currentRevision,
        digestAlgorithm: 'preview_fingerprint',
        executionSnapshotDigest: previewFingerprint,
        verificationSource: 'preview_simulation',
        serverVerificationId: null,
        verifiedSignatureStatus: 'simulated_preview',
        agreedAmountPaise: agreedPaise,
        currency: SUPPORTED_CURRENCY,
        verifiedAt: at,
      };
    }

    const snapshotEntry: SignedAgreementSnapshot = {
      revision: req.currentRevision,
      executedAt: at,
      actor: actor.trim() || 'Admin',
      digestAlgorithm: nextVerificationContract.digestAlgorithm,
      executionSnapshotDigest: nextVerificationContract.executionSnapshotDigest,
      executedAgreementRef: nextVerificationContract.executedAgreementRef,
      agreedTotalInr: req.planTerms.agreedTotalInr,
      agreedAmountPaise: agreedPaise,
      currency: SUPPORTED_CURRENCY,
      verifiedSignatureStatus: nextVerificationContract.verifiedSignatureStatus,
      planTerms: structuredClone(req.planTerms),
    };
    nextSnapshots = [...nextSnapshots, snapshotEntry];
  } else if (
    mode !== 'preview' &&
    (nextStage === 'awaiting_payment' || nextStage === 'author_activation')
  ) {
    verifyAuthoritativeAgreementContract(
      req,
      req.verificationContract,
      options?.trustedVerifier,
    );
  } else if (mode !== 'preview') {
    assertPreviewOnlyMutation(mode, 'Updating publishing request stages');
  }

  const nextExecuted = req.agreementExecuted || becomesSigned;
  const nextPaymentReady =
    nextExecuted &&
    (nextStage === 'signed' || nextStage === 'awaiting_payment' || nextStage === 'author_activation') &&
    (mode === 'preview' ||
      (nextVerificationContract?.verifiedSignatureStatus === 'authoritative_verified' &&
        nextVerificationContract.verificationSource === 'trusted_server'));

  return {
    ...state,
    requests: state.requests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            stage: nextStage,
            agreementExecuted: nextExecuted,
            agreementExecutedAt: becomesSigned ? at : r.agreementExecutedAt,
            paymentReady: nextPaymentReady,
            verificationContract: nextVerificationContract,
            historicalSignedSnapshots: nextSnapshots,
            updatedAt: at,
            revisions: [
              ...r.revisions,
              {
                revision: r.currentRevision,
                at,
                actor,
                summary:
                  becomesSigned && mode === 'preview'
                    ? 'Agreement marked signed (preview simulation).'
                    : `Stage moved to ${nextStage.replaceAll('_', ' ')}.`,
                agreedTotalInr: r.planTerms.agreedTotalInr,
              },
            ],
          }
        : r,
    ),
  };
}

/**
 * Creates a brand-new revision cycle when material changes are required after execution,
 * preserving historical signed snapshots while clearing execution and payment readiness until re-signed.
 */
export function openNewAgreementRevision(
  state: CommercialState,
  requestId: string,
  reason: string,
  actor: string,
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Opening a new agreement revision');
  }

  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error('Publishing request not found.');
  const cleanReason = reason.trim();
  if (!cleanReason) throw new Error('Provide a reason for the new agreement revision.');

  const nextRev = req.currentRevision + 1;
  return {
    ...state,
    requests: state.requests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            stage: 'revised_agreement',
            currentRevision: nextRev,
            agreementExecuted: false,
            agreementExecutedAt: null,
            paymentReady: false,
            verificationContract: null,
            // Preserve all historicalSignedSnapshots immutably
            historicalSignedSnapshots: r.historicalSignedSnapshots ?? [],
            updatedAt: at,
            revisions: [
              ...r.revisions,
              {
                revision: nextRev,
                at,
                actor,
                summary: `New revision opened: ${cleanReason}`,
                agreedTotalInr: r.planTerms.agreedTotalInr,
              },
            ],
          }
        : r,
    ),
  };
}

/* ============================================================================
 * 3 & 9. Offline Author Registration, Activation & Central Accounts
 * ========================================================================== */

function normalizeCapabilities(
  existing: AccountCapability[],
  isCustomer: boolean,
  isAuthor: boolean,
  isSuspended: boolean,
): AccountCapability[] {
  const set = new Set<AccountCapability>(existing);
  set.add('registered_member');
  if (isCustomer) set.add('bookstore_customer');
  if (isAuthor) set.add('approved_author');
  if (isCustomer && isAuthor) {
    set.add('customer_and_author');
  } else {
    set.delete('customer_and_author');
  }
  if (isSuspended) {
    set.add('suspended_author_access');
  } else {
    set.delete('suspended_author_access');
  }
  return Array.from(set);
}

export interface OfflineRegistrationValidationInput {
  authorId?: string;
  email: string;
  existingFirebaseUid?: string | null;
  existingMedusaCustomerId?: string | null;
  dealAmountInr: number;
  advanceReceivedInr: number;
}

/**
 * Pure pre-flight validator executed BEFORE any CRM author record or commercial account mutation.
 * Prevents partial writes when email, UID, Medusa Customer ID, or financial amounts are invalid.
 */
export function validateOfflineAuthorRegistration(
  state: CommercialState,
  input: OfflineRegistrationValidationInput,
  existingCrmAuthors: readonly { id: string; email?: string; portalEmail?: string }[] = [],
): {
  cleanEmail: string;
  uid: string | null;
  medusaCustomerId: string | null;
  dealPaise: number;
  advancePaise: number;
} {
  const cleanEmail = assertValidEmailAddress(input.email, 'Verified email address');
  const uid = input.existingFirebaseUid?.trim() || null;
  const medusaCustomerId = input.existingMedusaCustomerId?.trim() || null;

  const dealPaise = assertNonNegativePaise(input.dealAmountInr, 'Deal amount');
  const advancePaise = assertNonNegativePaise(input.advanceReceivedInr, 'Advance received');
  if (advancePaise > dealPaise) {
    throw new Error('Advance received cannot exceed total deal amount.');
  }

  if (
    uid &&
    state.accounts.some((a) => a.firebaseUid === uid && a.authorId !== input.authorId)
  ) {
    throw new Error('This Firebase UID is already linked to another author account.');
  }
  if (
    medusaCustomerId &&
    state.accounts.some(
      (a) => a.medusaCustomerId === medusaCustomerId && a.authorId !== input.authorId,
    )
  ) {
    throw new Error('This Medusa Customer ID is already linked to another author account.');
  }
  if (
    state.accounts.some(
      (a) => a.email.toLowerCase() === cleanEmail && a.authorId !== input.authorId,
    )
  ) {
    throw new Error('An account with this email is already linked to another author.');
  }
  if (
    existingCrmAuthors.some(
      (a) =>
        a.id !== input.authorId &&
        [a.email, a.portalEmail]
          .filter((v): v is string => Boolean(v && v.trim()))
          .some((v) => v.trim().toLowerCase() === cleanEmail),
    )
  ) {
    throw new Error('An author record with this email already exists in the CRM directory.');
  }

  return { cleanEmail, uid, medusaCustomerId, dealPaise, advancePaise };
}

export function registerOfflineOrCentralAuthor(
  state: CommercialState,
  input: {
    authorId: string;
    email: string;
    phone: string;
    registrationSource: RegistrationSource;
    existingFirebaseUid?: string | null;
    existingMedusaCustomerId?: string | null;
    isExistingBookstoreCustomer?: boolean;
    packageName: 'Infinity' | 'Elite';
    agreementStatus: string;
    dealAmountInr: number;
    advanceReceivedInr: number;
    coordinator: string;
    projectIds?: string[];
  },
  at: string,
  options?: {
    mode?: AppRuntimeMode;
    existingCrmAuthors?: readonly { id: string; email?: string; portalEmail?: string }[];
  },
): { state: CommercialState; record: CentralAccountRecord } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Offline author registration');
  }

  if (!input.authorId.trim()) {
    throw new Error('Author reference ID is required.');
  }

  const { cleanEmail, uid, medusaCustomerId, dealPaise, advancePaise } =
    validateOfflineAuthorRegistration(state, input, options?.existingCrmAuthors);

  const existingForAuthor = state.accounts.find((a) => a.authorId === input.authorId);
  const isCustomer = Boolean(
    input.isExistingBookstoreCustomer || medusaCustomerId || existingForAuthor?.bookstoreEligible,
  );
  const paymentStatus: CentralAccountRecord['paymentStatus'] =
    dealPaise <= 0 || advancePaise >= dealPaise
      ? 'settled'
      : advancePaise > 0
        ? 'partial'
        : 'not_started';

  // Manual UID / Medusa Customer ID entry is NEVER treated as verified identity.
  const hasManualIdentityHint = Boolean(uid || medusaCustomerId);
  const nextActivationState: ActivationState = hasManualIdentityHint
    ? 'verification_pending'
    : existingForAuthor?.activationState ?? 'not_invited';

  // Offline / WhatsApp / office / existing-member authors remain eligible independent of full payment.
  // Online publishing requests require payment prerequisite before author workspace eligibility.
  const authorWorkspaceEligible =
    input.registrationSource === 'online_request' ? paymentStatus !== 'not_started' : true;

  const record: CentralAccountRecord = {
    id: existingForAuthor?.id ?? nextId('ACC', state.accounts.map((a) => a.id)),
    authorId: input.authorId,
    firebaseUid: uid ?? existingForAuthor?.firebaseUid ?? null,
    medusaCustomerId: medusaCustomerId || existingForAuthor?.medusaCustomerId || null,
    email: cleanEmail,
    phone: input.phone.trim(),
    contactVerified: false,
    identityVerificationStatus: hasManualIdentityHint
      ? 'unverified_manual_entry'
      : 'preview_simulated',
    registrationSource: input.registrationSource,
    activationState: nextActivationState,
    capabilities: normalizeCapabilities(
      existingForAuthor?.capabilities ?? [],
      isCustomer,
      true,
      false,
    ),
    projectIds: input.projectIds ?? existingForAuthor?.projectIds ?? [],
    authorWorkspaceEligible,
    bookstoreEligible: true,
    agreementStatus: input.agreementStatus.trim() || 'Draft',
    paymentStatus,
    pendingActions: hasManualIdentityHint
      ? ['Verify Firebase UID / Medusa mapping through backend authorization service']
      : ['Send author workspace invitation'],
    coordinator: input.coordinator.trim() || 'Meera Nair',
    packageName: input.packageName,
    dealAmountInr: paiseToInr(dealPaise),
    advanceReceivedInr: paiseToInr(advancePaise),
    invitedAt: existingForAuthor?.invitedAt ?? null,
    linkedAt: existingForAuthor?.linkedAt ?? null,
    backendAuthorizationRequired: true,
  };

  const accounts = existingForAuthor
    ? state.accounts.map((a) => (a.id === existingForAuthor.id ? record : a))
    : [record, ...state.accounts];

  return { state: { ...state, accounts }, record };
}

export interface AtomicOfflineRegistrationInput {
  name: string;
  email: string;
  phone: string;
  title: string;
  registrationSource: RegistrationSource;
  existingFirebaseUid?: string | null;
  existingMedusaCustomerId?: string | null;
  isExistingBookstoreCustomer?: boolean;
  packageName: 'Infinity' | 'Elite';
  agreementStatus: string;
  dealAmountInr: number;
  advanceReceivedInr: number;
  coordinator: string;
}

/**
 * Pure atomic preview transaction builder for offline author registration.
 * Prepares both the CRM author record and commercial account record together in memory;
 * if ANY validation or uniqueness check fails, throws without mutating either state.
 * Real connected author workspace entitlement is NEVER activated here.
 */
export function prepareAtomicPreviewOfflineRegistration(
  crmState: CrmState,
  commercialState: CommercialState,
  input: AtomicOfflineRegistrationInput,
  at: string,
  options?: { mode?: AppRuntimeMode },
): {
  nextCrm: CrmState;
  nextCommercial: CommercialState;
  author: Author;
  account: CentralAccountRecord;
} {
  const mode: AppRuntimeMode = options?.mode ?? 'preview';
  if (mode !== 'preview') {
    assertPreviewOnlyMutation(mode, 'Offline author registration');
  }

  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Author name is required.');
  }

  // Pre-flight validation across both CRM directory and commercial account registry
  validateOfflineAuthorRegistration(
    commercialState,
    {
      email: input.email,
      existingFirebaseUid: input.existingFirebaseUid,
      existingMedusaCustomerId: input.existingMedusaCustomerId,
      dealAmountInr: input.dealAmountInr,
      advanceReceivedInr: input.advanceReceivedInr,
    },
    crmState.authors,
  );

  // Stage 1 (in-memory only): derive next CRM state
  const { state: nextCrm, author } = upsertAuthorProfile(crmState, {
    name: cleanName,
    title: input.title.trim() || 'Untitled manuscript',
    portalEmail: input.email.trim().toLowerCase(),
    mobileNumber: input.phone.trim(),
  });

  // Stage 2 (in-memory only): derive next commercial account state bound to the new author ID
  const { state: nextCommercial, record: account } = registerOfflineOrCentralAuthor(
    commercialState,
    {
      authorId: author.id,
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      registrationSource: input.registrationSource,
      existingFirebaseUid: input.existingFirebaseUid,
      existingMedusaCustomerId: input.existingMedusaCustomerId,
      isExistingBookstoreCustomer: input.isExistingBookstoreCustomer,
      packageName: input.packageName,
      agreementStatus: input.agreementStatus,
      dealAmountInr: input.dealAmountInr,
      advanceReceivedInr: input.advanceReceivedInr,
      coordinator: input.coordinator,
    },
    at,
    {
      mode,
      existingCrmAuthors: crmState.authors,
    },
  );

  return { nextCrm, nextCommercial, author, account };
}

export function updateAuthorActivation(
  state: CommercialState,
  accountId: string,
  nextActivation: ActivationState,
  at: string,
  firebaseUid?: string | null,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Author workspace activation');
  }

  const target = state.accounts.find((a) => a.id === accountId);
  if (!target) throw new Error('Account record not found.');

  const uid = firebaseUid !== undefined ? firebaseUid?.trim() || null : target.firebaseUid;
  if (uid && state.accounts.some((a) => a.id !== accountId && a.firebaseUid === uid)) {
    throw new Error('Duplicate Firebase UID linking prevented: UID already bound to another author.');
  }

  if (
    target.registrationSource === 'online_request' &&
    nextActivation === 'author_workspace_active' &&
    target.paymentStatus === 'not_started'
  ) {
    throw new Error(
      'Online publishing requests require verified payment before activating the Author Workspace.',
    );
  }

  const suspended = nextActivation === 'suspended';
  const nextIdentityStatus =
    firebaseUid !== undefined && uid
      ? 'unverified_manual_entry'
      : target.identityVerificationStatus ?? 'preview_simulated';

  return {
    ...state,
    accounts: state.accounts.map((a) =>
      a.id === accountId
        ? {
            ...a,
            activationState: nextActivation,
            firebaseUid: uid,
            identityVerificationStatus: nextIdentityStatus,
            invitedAt: nextActivation === 'invitation_sent' ? at : a.invitedAt,
            linkedAt:
              nextActivation === 'account_linked' || nextActivation === 'author_workspace_active'
                ? a.linkedAt ?? at
                : a.linkedAt,
            // Overdue installments keep workspace eligibility; only explicit suspension revokes author access.
            authorWorkspaceEligible: suspended
              ? false
              : a.registrationSource === 'online_request'
                ? a.paymentStatus !== 'not_started'
                : true,
            capabilities: normalizeCapabilities(
              a.capabilities,
              a.bookstoreEligible,
              true,
              suspended,
            ),
          }
        : a,
    ),
  };
}

/* ============================================================================
 * 4. Author Copy Pricing Management
 * ========================================================================== */

/**
 * Deterministic author copy unit price resolution:
 * 1. Verifies author ownership and supported print format ('paperback' | 'hardcover').
 * 2. When `asOfDate` (YYYY-MM-DD) is provided, rejects expired (`asOfDate > validTo`)
 *    or not-yet-effective (`asOfDate < validFrom`) pricing rules.
 * 3. Precedence rule: effective price = min(authorOverridePriceInr ?? authorUnitPriceInr, lowest matching bulkTier.unitPriceInr).
 */
export function resolveAuthorUnitPrice(
  rule: AuthorCopyPricingRule,
  paidQuantity: number,
  requestingAuthorId: string,
  asOfDate?: string,
): number {
  if (rule.authorId !== requestingAuthorId) {
    throw new Error('Author is not eligible for special copy pricing on this book.');
  }
  if (rule.format !== 'paperback' && rule.format !== 'hardcover') {
    throw new Error('Author copy pricing is only supported for paperback and hardcover editions.');
  }
  assertNonNegativeInteger(paidQuantity, 'Paid copy quantity');

  const validFrom = assertValidIsoDate(rule.validFrom, 'Pricing valid-from date');
  const validTo = assertValidIsoDate(rule.validTo, 'Pricing valid-to date');
  if (validFrom > validTo) {
    throw new Error('Pricing validity window is invalid.');
  }
  if (asOfDate) {
    const checkDate = assertValidIsoDate(asOfDate, 'Pricing evaluation date');
    if (checkDate < validFrom) {
      throw new Error(`Author copy pricing is not effective until ${validFrom}.`);
    }
    if (checkDate > validTo) {
      throw new Error(`Author copy pricing expired on ${validTo}.`);
    }
  }

  const baseUnitPaise = assertPositivePaise(
    rule.authorOverridePriceInr ?? rule.authorUnitPriceInr,
    'Author unit price',
  );
  if (paidQuantity <= 0) return paiseToInr(baseUnitPaise);

  let bestPaise = baseUnitPaise;
  const sortedTiers = [...rule.bulkTiers].sort((a, b) => a.minQty - b.minQty);
  for (const tier of sortedTiers) {
    const tierPaise = assertPositivePaise(tier.unitPriceInr, 'Bulk tier unit price');
    if (paidQuantity >= tier.minQty && tierPaise < bestPaise) {
      bestPaise = tierPaise;
    }
  }
  return paiseToInr(bestPaise);
}

export function remainingComplimentaryCopies(rule: AuthorCopyPricingRule): number {
  return Math.max(0, rule.complimentaryIncluded - rule.complimentaryAllocated);
}

export interface UpsertAuthorCopyPricingInput {
  id?: string;
  expectedRevision?: number;
  projectId: string;
  bookId: string;
  editionId: string;
  authorId: string;
  format: 'paperback' | 'hardcover';
  currency?: string;
  retailMrpInr: number;
  authorUnitPriceInr: number;
  minOrderQty: number;
  bulkTiers: BulkPriceTier[];
  authorOverridePriceInr: number | null;
  complimentaryIncluded: number;
  validFrom: string;
  validTo: string;
  stockAvailable: number;
  podAvailable: boolean;
  shippingPolicy: string;
  taxPercent: number;
  medusaVariantId?: string | null;
  actor: string;
  revisionNote?: string;
}

export function validateAuthorCopyPricingInput(
  state: CommercialState,
  input: UpsertAuthorCopyPricingInput,
): {
  existing: AuthorCopyPricingRule | undefined;
  mrpPaise: number;
  unitPaise: number;
  overridePaise: number | null;
  sortedTiers: BulkPriceTier[];
  validFrom: string;
  validTo: string;
} {
  assertValidCurrency(input.currency);
  if (!input.projectId.trim() || !input.bookId.trim() || !input.editionId.trim() || !input.authorId.trim()) {
    throw new Error('Project, book, edition, and author identifiers are required.');
  }
  if (input.format !== 'paperback' && input.format !== 'hardcover') {
    throw new Error('Only paperback and hardcover print editions support author copy pricing.');
  }

  const mrpPaise = assertPositivePaise(input.retailMrpInr, 'Retail MRP');
  const unitPaise = assertPositivePaise(input.authorUnitPriceInr, 'Author unit price');
  if (unitPaise > mrpPaise) {
    throw new Error('Private author price cannot exceed retail MRP.');
  }

  let overridePaise: number | null = null;
  if (input.authorOverridePriceInr !== null) {
    overridePaise = assertPositivePaise(input.authorOverridePriceInr, 'Author override price');
    if (overridePaise > mrpPaise) {
      throw new Error('Author override price cannot exceed retail MRP.');
    }
  }

  assertPositiveInteger(input.minOrderQty, 'Minimum order quantity');
  assertNonNegativeInteger(input.complimentaryIncluded, 'Included complimentary copies');
  assertNonNegativeInteger(input.stockAvailable, 'Available stock');
  assertFiniteNumber(input.taxPercent, 'Tax percentage');
  if (input.taxPercent < 0 || input.taxPercent > 100) {
    throw new Error('Tax percentage must be between 0 and 100.');
  }

  const validFrom = assertValidIsoDate(input.validFrom, 'Valid-from date');
  const validTo = assertValidIsoDate(input.validTo, 'Valid-to date');
  if (validFrom > validTo) {
    throw new Error('Valid-to date must be on or after the valid-from date.');
  }

  const seenMinQtys = new Set<number>();
  const sortedTiers = [...input.bulkTiers]
    .map((tier) => {
      const minQty = assertPositiveInteger(tier.minQty, 'Bulk tier minimum quantity');
      const tierPaise = assertPositivePaise(tier.unitPriceInr, 'Bulk tier unit price');
      if (tierPaise > mrpPaise) {
        throw new Error('Bulk tier unit price cannot exceed retail MRP.');
      }
      if (seenMinQtys.has(minQty)) {
        throw new Error(`Duplicate bulk tier threshold for ${minQty} copies.`);
      }
      seenMinQtys.add(minQty);
      return { minQty, unitPriceInr: paiseToInr(tierPaise) };
    })
    .sort((a, b) => a.minQty - b.minQty);

  const existingById = input.id ? state.copyPricing.find((p) => p.id === input.id) : undefined;
  const existingByEdition = state.copyPricing.find(
    (p) => p.projectId === input.projectId && p.editionId === input.editionId,
  );

  if (input.id && !existingById) {
    throw new Error('Author copy pricing rule not found.');
  }
  if (!input.id && existingByEdition) {
    throw new Error('A pricing rule already exists for this project edition. Edit the existing rule instead.');
  }
  if (existingById && existingByEdition && existingById.id !== existingByEdition.id) {
    throw new Error('Duplicate pricing rule for this project edition is not allowed.');
  }

  const existing = existingById;
  if (
    existing &&
    input.expectedRevision !== undefined &&
    (existing.revision ?? 1) !== input.expectedRevision
  ) {
    throw new Error(
      `Pricing rule revision conflict: expected revision ${input.expectedRevision}, found ${existing.revision ?? 1}.`,
    );
  }
  if (existing && input.complimentaryIncluded < existing.complimentaryAllocated) {
    throw new Error('Included complimentary copies cannot be less than already allocated copies.');
  }

  return { existing, mrpPaise, unitPaise, overridePaise, sortedTiers, validFrom, validTo };
}

export function upsertAuthorCopyPricing(
  state: CommercialState,
  input: UpsertAuthorCopyPricingInput,
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Updating author copy pricing');
  }

  const { existing, mrpPaise, unitPaise, overridePaise, sortedTiers, validFrom, validTo } =
    validateAuthorCopyPricingInput(state, input);

  if (existing) {
    const newUnitInr = paiseToInr(unitPaise);
    const priceChanged = existing.authorUnitPriceInr !== newUnitInr;
    const nextRevision = (existing.revision ?? 1) + 1;
    const updated: AuthorCopyPricingRule = {
      ...existing,
      format: input.format,
      currency: SUPPORTED_CURRENCY,
      revision: nextRevision,
      retailMrpInr: paiseToInr(mrpPaise),
      authorUnitPriceInr: newUnitInr,
      minOrderQty: input.minOrderQty,
      bulkTiers: sortedTiers,
      authorOverridePriceInr: overridePaise !== null ? paiseToInr(overridePaise) : null,
      complimentaryIncluded: input.complimentaryIncluded,
      validFrom,
      validTo,
      stockAvailable: input.stockAvailable,
      podAvailable: input.podAvailable,
      shippingPolicy: input.shippingPolicy.trim(),
      taxPercent: input.taxPercent,
      medusaVariantId: input.medusaVariantId ?? existing.medusaVariantId,
      privateToAuthorOnly: true,
      revisions: priceChanged
        ? [
            {
              id: nextId('PREV', existing.revisions.map((r) => r.id)),
              at,
              actor: input.actor.trim() || 'Admin',
              previousUnitPriceInr: existing.authorUnitPriceInr,
              newUnitPriceInr: newUnitInr,
              note: input.revisionNote?.trim() || 'Updated private author copy price.',
            },
            ...existing.revisions,
          ]
        : existing.revisions,
    };

    return {
      ...state,
      copyPricing: state.copyPricing.map((p) => (p.id === existing.id ? updated : p)),
    };
  }

  const created: AuthorCopyPricingRule = {
    id: nextId('CPRICE', state.copyPricing.map((p) => p.id)),
    projectId: input.projectId.trim(),
    bookId: input.bookId.trim(),
    editionId: input.editionId.trim(),
    authorId: input.authorId.trim(),
    format: input.format,
    currency: SUPPORTED_CURRENCY,
    revision: 1,
    retailMrpInr: paiseToInr(mrpPaise),
    authorUnitPriceInr: paiseToInr(unitPaise),
    minOrderQty: input.minOrderQty,
    bulkTiers: sortedTiers,
    authorOverridePriceInr: overridePaise !== null ? paiseToInr(overridePaise) : null,
    complimentaryIncluded: input.complimentaryIncluded,
    complimentaryAllocated: 0,
    validFrom,
    validTo,
    stockAvailable: input.stockAvailable,
    podAvailable: input.podAvailable,
    shippingPolicy: input.shippingPolicy.trim(),
    taxPercent: input.taxPercent,
    medusaVariantId: input.medusaVariantId ?? null,
    privateToAuthorOnly: true,
    revisions: [],
  };

  return { ...state, copyPricing: [created, ...state.copyPricing] };
}

/* ============================================================================
 * 5. Author Copy Order Management
 * ========================================================================== */

/**
 * Explicit permitted author copy order lifecycle transitions.
 * Prevents arbitrary state jumps and prevents resurrecting cancelled/refunded orders.
 */
export const COPY_ORDER_TRANSITIONS: Record<
  AuthorCopyOrderStatus,
  readonly AuthorCopyOrderStatus[]
> = {
  received: ['confirmed', 'awaiting_payment', 'cancelled'],
  awaiting_payment: ['confirmed', 'printing_or_allocation', 'cancelled', 'refunded'],
  confirmed: ['printing_or_allocation', 'packed', 'cancelled', 'refunded'],
  printing_or_allocation: ['packed', 'cancelled', 'refunded'],
  packed: ['dispatched', 'cancelled', 'refunded'],
  dispatched: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
};

const FULFILLMENT_STAGES: readonly AuthorCopyOrderStatus[] = [
  'printing_or_allocation',
  'packed',
  'dispatched',
  'delivered',
];

export function createAuthorCopyOrder(
  state: CommercialState,
  input: {
    authorId: string;
    projectId: string;
    editionId: string;
    complimentaryQuantity: number;
    paidQuantity: number;
    shippingInr: number;
    deliveryAddress: string;
    printingRequirement: 'from_stock' | 'print_on_demand';
    expectedPricingRevision?: number;
    invoiceRef?: string;
    actor: string;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): { state: CommercialState; order: AuthorCopyOrder } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Creating author copy orders');
  }

  const rule = state.copyPricing.find(
    (r) => r.projectId === input.projectId && r.editionId === input.editionId,
  );
  if (!rule) throw new Error('Configure author copy pricing for this edition first.');
  if (rule.authorId !== input.authorId) {
    throw new Error('This author is not authorized to order author copies for this book.');
  }
  if (
    input.expectedPricingRevision !== undefined &&
    (rule.revision ?? 1) !== input.expectedPricingRevision
  ) {
    throw new Error('Pricing rule changed since quote was loaded. Refresh pricing before ordering.');
  }

  const compQty = assertNonNegativeInteger(input.complimentaryQuantity, 'Complimentary quantity');
  const paidQty = assertNonNegativeInteger(input.paidQuantity, 'Paid copy quantity');
  const totalQuantity = compQty + paidQty;
  if (totalQuantity <= 0) throw new Error('Order at least one complimentary or paid copy.');

  const remainingComp = remainingComplimentaryCopies(rule);
  if (compQty > remainingComp) {
    throw new Error(
      `Only ${remainingComp} complimentary copies remain (cannot create negative balance).`,
    );
  }
  if (paidQty > 0 && paidQty < rule.minOrderQty) {
    throw new Error(`Paid copy orders require at least ${rule.minOrderQty} copies.`);
  }
  if (!input.deliveryAddress.trim()) {
    throw new Error('Delivery address is required.');
  }

  if (input.printingRequirement === 'from_stock') {
    if (totalQuantity > rule.stockAvailable) {
      throw new Error(
        `Insufficient stock: requested ${totalQuantity} copies, only ${rule.stockAvailable} available in stock.`,
      );
    }
  } else if (input.printingRequirement === 'print_on_demand') {
    if (!rule.podAvailable) {
      throw new Error('Print-on-demand is disabled for this edition.');
    }
  } else {
    throw new Error('Select a valid fulfillment method (from_stock or print_on_demand).');
  }

  const orderDateIso = at.slice(0, 10);
  const unitPrice = resolveAuthorUnitPrice(rule, paidQty, input.authorId, orderDateIso);
  const unitPricePaise = inrToPaise(unitPrice, 'Unit price');
  const subtotalPaise = paidQty * unitPricePaise;
  const shippingPaise = assertNonNegativePaise(input.shippingInr, 'Shipping charge');
  const taxPaise = Math.round((subtotalPaise * rule.taxPercent) / 100);
  const finalTotalPaise = subtotalPaise + shippingPaise + taxPaise;

  const subtotalInr = paiseToInr(subtotalPaise);
  const shippingInr = paiseToInr(shippingPaise);
  const taxInr = paiseToInr(taxPaise);
  const finalTotalInr = paiseToInr(finalTotalPaise);
  const stockReserved = input.printingRequirement === 'from_stock' ? totalQuantity : 0;

  const id = nextId('ACO', state.copyOrders.map((o) => o.id));
  const order: AuthorCopyOrder = {
    id,
    orderKind: 'author_copy',
    authorId: input.authorId,
    projectId: input.projectId,
    bookId: rule.bookId,
    editionId: rule.editionId,
    format: rule.format,
    totalQuantity,
    complimentaryQuantity: compQty,
    paidQuantity: paidQty,
    approvedUnitPriceInr: unitPrice,
    subtotalInr,
    shippingInr,
    taxInr,
    finalTotalInr,
    status: finalTotalPaise > 0 ? 'awaiting_payment' : 'confirmed',
    paymentStatus: finalTotalPaise > 0 ? 'pending' : 'not_applicable',
    deliveryAddress: input.deliveryAddress.trim(),
    printingRequirement: input.printingRequirement,
    inventoryAllocated: stockReserved,
    stockReserved,
    stockReleasedOnCancel: false,
    complimentaryRestored: false,
    courier: '',
    trackingNumber: '',
    invoiceRef: input.invoiceRef?.trim() || '',
    linkedOpsOrderId: null,
    createdAt: at,
    history: [
      {
        at,
        actor: input.actor.trim() || 'Admin',
        status: 'received',
        note: `Created order for ${compQty} complimentary + ${paidQty} paid copies.`,
      },
    ],
  };

  return {
    state: {
      ...state,
      copyPricing: state.copyPricing.map((r) =>
        r.id === rule.id
          ? {
              ...r,
              complimentaryAllocated: r.complimentaryAllocated + compQty,
              stockAvailable: r.stockAvailable - stockReserved,
            }
          : r,
      ),
      copyOrders: [order, ...state.copyOrders],
    },
    order,
  };
}

export function updateAuthorCopyOrderStatus(
  state: CommercialState,
  orderId: string,
  input: {
    status: AuthorCopyOrderStatus;
    actor: string;
    note?: string;
    courier?: string;
    trackingNumber?: string;
    paymentStatus?: AuthorCopyOrder['paymentStatus'];
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  const mode: AppRuntimeMode = options?.mode ?? 'preview';
  const order = state.copyOrders.find((o) => o.id === orderId);
  if (!order) throw new Error('Author copy order not found.');

  const resolvedCourier = input.courier?.trim() || order.courier.trim();
  const resolvedTracking = input.trackingNumber?.trim() || order.trackingNumber.trim();
  if (input.status === 'dispatched' && (!resolvedCourier || !resolvedTracking)) {
    throw new Error('Enter both courier name and tracking number before marking dispatched.');
  }

  const allowedNext = COPY_ORDER_TRANSITIONS[order.status];
  if (!allowedNext.includes(input.status)) {
    throw new Error(
      `Invalid author copy order transition from "${order.status}" to "${input.status}".`,
    );
  }

  const nextPaymentStatus =
    input.status === 'refunded'
      ? 'refunded'
      : input.paymentStatus ?? order.paymentStatus;

  if (
    mode !== 'preview' &&
    order.finalTotalInr > 0 &&
    FULFILLMENT_STAGES.includes(input.status) &&
    nextPaymentStatus !== 'verified'
  ) {
    throw new Error(
      'Paid author copy orders require verified payment before entering fulfillment in connected mode.',
    );
  }
  if (mode !== 'preview') {
    assertPreviewOnlyMutation(mode, 'Updating author copy order status');
  }

  const wasDispatchedOrDelivered =
    order.status === 'dispatched' || order.status === 'delivered';

  // Restore stock reservation ONCE on cancellation (only if not yet dispatched/delivered)
  const reservedQty = order.stockReserved ?? order.inventoryAllocated;
  const shouldRestoreStock =
    input.status === 'cancelled' &&
    !wasDispatchedOrDelivered &&
    !order.stockReleasedOnCancel &&
    reservedQty > 0;

  // Restore complimentary copies ONCE on cancellation or pre-dispatch refund.
  // Never restore complimentary copies once an order was already dispatched or delivered.
  const shouldRestoreComp =
    (input.status === 'cancelled' ||
      (input.status === 'refunded' && !wasDispatchedOrDelivered)) &&
    !order.complimentaryRestored &&
    order.complimentaryQuantity > 0;

  return {
    ...state,
    copyPricing:
      shouldRestoreStock || shouldRestoreComp
        ? state.copyPricing.map((r) =>
            r.projectId === order.projectId && r.editionId === order.editionId
              ? {
                  ...r,
                  complimentaryAllocated: shouldRestoreComp
                    ? Math.max(0, r.complimentaryAllocated - order.complimentaryQuantity)
                    : r.complimentaryAllocated,
                  stockAvailable: shouldRestoreStock
                    ? r.stockAvailable + reservedQty
                    : r.stockAvailable,
                }
              : r,
          )
        : state.copyPricing,
    copyOrders: state.copyOrders.map((o) =>
      o.id === orderId
        ? {
            ...o,
            status: input.status,
            courier: resolvedCourier,
            trackingNumber: resolvedTracking,
            paymentStatus: nextPaymentStatus,
            stockReleasedOnCancel: o.stockReleasedOnCancel || shouldRestoreStock,
            complimentaryRestored: o.complimentaryRestored || shouldRestoreComp,
            history: [
              ...o.history,
              {
                at,
                actor: input.actor.trim() || 'Admin',
                status: input.status,
                note:
                  input.note?.trim() ||
                  `Status updated to ${input.status.replaceAll('_', ' ')}.`,
              },
            ],
          }
        : o,
    ),
  };
}

/* ============================================================================
 * 6 & 7. Flexible Payments, Installments & Receivables (Integer Paise)
 * ========================================================================== */

export function netPlanTotal(
  plan: Pick<ProjectPaymentPlan, 'agreedDealInr' | 'additionalChargesInr' | 'approvedDiscountInr'>,
): number {
  const dealPaise = assertNonNegativePaise(plan.agreedDealInr, 'Agreed deal amount');
  const chargesPaise = assertNonNegativePaise(plan.additionalChargesInr, 'Additional charges');
  const discountPaise = assertNonNegativePaise(plan.approvedDiscountInr, 'Approved discount');
  return paiseToInr(Math.max(0, dealPaise + chargesPaise - discountPaise));
}

function resolvePaymentAllocationsPaise(
  payment: PaymentRecord,
  plan: ProjectPaymentPlan,
): PaymentAllocation[] {
  if (payment.allocations && payment.allocations.length > 0) {
    return payment.allocations;
  }
  const totalPaise = payment.amountPaise ?? inrToPaise(payment.amountInr, 'Payment amount');
  if (payment.installmentId) {
    return [{ installmentId: payment.installmentId, amountPaise: totalPaise }];
  }
  // Legacy unallocated record fallback: apply strictly in schedule order
  let remaining = totalPaise;
  const derived: PaymentAllocation[] = [];
  for (const inst of plan.installments) {
    if (remaining <= 0) break;
    const cap = inrToPaise(inst.amountInr, 'Installment amount');
    const take = Math.min(cap, remaining);
    if (take > 0) {
      derived.push({ installmentId: inst.id, amountPaise: take });
      remaining -= take;
    }
  }
  return derived;
}

function recomputePlanInstallmentsFromAllocations(
  plan: ProjectPaymentPlan,
  allPayments: readonly PaymentRecord[],
  todayIso: string,
): PaymentInstallment[] {
  const activePayments = allPayments.filter(
    (p) => p.planId === plan.id && (p.status === 'recorded' || p.status === 'verified'),
  );
  const paidPaiseByInstallment = new Map<string, number>();

  for (const payment of activePayments) {
    const allocations = resolvePaymentAllocationsPaise(payment, plan);
    for (const alloc of allocations) {
      paidPaiseByInstallment.set(
        alloc.installmentId,
        (paidPaiseByInstallment.get(alloc.installmentId) ?? 0) + alloc.amountPaise,
      );
    }
  }

  return plan.installments.map((inst) => {
    const targetPaise = inrToPaise(inst.amountInr, 'Installment amount');
    const paidPaise = Math.max(0, Math.min(targetPaise, paidPaiseByInstallment.get(inst.id) ?? 0));
    const status: PaymentInstallment['status'] =
      paidPaise >= targetPaise
        ? 'paid'
        : paidPaise > 0
          ? 'partial'
          : inst.dueDate && inst.dueDate < todayIso
            ? 'overdue'
            : 'upcoming';
    return {
      ...inst,
      paidInr: paiseToInr(paidPaise),
      status,
      paymentLinkStatus:
        status === 'paid'
          ? ('paid' as const)
          : inst.paymentLinkStatus === 'paid'
            ? ('not_created' as const)
            : inst.paymentLinkStatus,
    };
  });
}

export function saveProjectPaymentPlan(
  state: CommercialState,
  input: {
    projectId: string;
    authorId: string;
    mode: PaymentMode;
    currency?: string;
    agreedDealInr: number;
    additionalChargesInr: number;
    approvedDiscountInr: number;
    installments: {
      id?: string;
      label: string;
      milestone: string;
      amountInr: number;
      dueDate: string;
      notes?: string;
    }[];
    authorizedExceptionNote?: string;
    coordinator: string;
  },
  at: string,
  todayIso: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Saving project payment schedules');
  }

  assertValidCurrency(input.currency);
  assertValidIsoDate(todayIso, 'Reference date');

  if (input.installments.length === 0) {
    throw new Error('Define at least one installment or full payment line.');
  }

  const dealPaise = assertNonNegativePaise(input.agreedDealInr, 'Agreed deal amount');
  const chargesPaise = assertNonNegativePaise(input.additionalChargesInr, 'Additional charges');
  const discountPaise = assertNonNegativePaise(input.approvedDiscountInr, 'Approved discount');
  if (discountPaise > dealPaise + chargesPaise) {
    throw new Error('Approved discount cannot exceed deal amount plus additional charges.');
  }
  const netTargetPaise = dealPaise + chargesPaise - discountPaise;

  const seenIds = new Set<string>();
  let sumInstallmentsPaise = 0;
  const validatedLines = input.installments.map((inst, idx) => {
    const id = inst.id?.trim() || `INST-${input.projectId}-${idx + 1}`;
    if (seenIds.has(id)) {
      throw new Error(`Duplicate installment ID "${id}".`);
    }
    seenIds.add(id);
    const amountPaise = assertPositivePaise(inst.amountInr, `Installment ${idx + 1} amount`);
    const dueDate = assertValidIsoDate(inst.dueDate, `Installment ${idx + 1} due date`);
    sumInstallmentsPaise += amountPaise;
    return { inst, id, amountPaise, dueDate };
  });

  if (sumInstallmentsPaise !== netTargetPaise) {
    throw new Error(
      `Installment total (₹${paiseToInr(sumInstallmentsPaise).toLocaleString('en-IN')}) must match net agreed amount (₹${paiseToInr(netTargetPaise).toLocaleString('en-IN')}).`,
    );
  }

  const existing = state.paymentPlans.find((p) => p.projectId === input.projectId);
  const existingPaidById = new Map(
    (existing?.installments ?? []).map((i) => [i.id, inrToPaise(i.paidInr, 'Paid amount')]),
  );

  const builtInstallments: PaymentInstallment[] = validatedLines.map(
    ({ inst, id, amountPaise, dueDate }, idx) => {
      const paidPaise = Math.min(amountPaise, existingPaidById.get(id) ?? 0);
      const status: PaymentInstallment['status'] =
        paidPaise >= amountPaise
          ? 'paid'
          : paidPaise > 0
            ? 'partial'
            : dueDate < todayIso
              ? 'overdue'
              : 'upcoming';
      return {
        id,
        label: inst.label.trim() || `Installment ${idx + 1}`,
        milestone: inst.milestone.trim() || 'Scheduled',
        amountInr: paiseToInr(amountPaise),
        dueDate,
        paidInr: paiseToInr(paidPaise),
        status,
        paymentLinkStatus: status === 'paid' ? 'paid' : 'not_created',
        notes: inst.notes?.trim() ?? '',
      };
    },
  );

  const plan: ProjectPaymentPlan = {
    id: existing?.id ?? nextId('PAYPLAN', state.paymentPlans.map((p) => p.id)),
    projectId: input.projectId,
    authorId: input.authorId,
    mode: input.mode,
    agreedDealInr: paiseToInr(dealPaise),
    additionalChargesInr: paiseToInr(chargesPaise),
    approvedDiscountInr: paiseToInr(discountPaise),
    installments: builtInstallments,
    authorizedExceptionNote: input.authorizedExceptionNote?.trim() ?? '',
    zohoBooksSyncStatus: 'pending_zoho_books',
    zohoPaymentsStatus: 'pending_zoho_payments',
    reconciliationStatus: input.authorizedExceptionNote?.trim() ? 'exception_noted' : 'balanced',
    coordinator: input.coordinator.trim() || 'Rohan Kulkarni',
    updatedAt: at,
  };

  const paymentPlans = existing
    ? state.paymentPlans.map((p) => (p.id === existing.id ? plan : p))
    : [plan, ...state.paymentPlans];

  return { ...state, paymentPlans };
}

export function recordFlexiblePayment(
  state: CommercialState,
  input: {
    planId: string;
    installmentId: string | null;
    orderKind?: OrderChannelKind;
    currency?: string;
    amountInr: number;
    method: PaymentMethod;
    status?: PaymentRecordStatus;
    referenceNumber: string;
    zohoInvoiceRef?: string;
    recordedBy: string;
    notes?: string;
  },
  at: string,
  todayIso: string,
  options?: { mode?: AppRuntimeMode },
): { state: CommercialState; payment: PaymentRecord } {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Recording manual payments');
  }

  assertValidCurrency(input.currency);
  assertValidIsoDate(todayIso, 'Reference date');

  const plan = state.paymentPlans.find((p) => p.id === input.planId);
  if (!plan) throw new Error('Payment schedule not found.');

  const amountPaise = assertPositivePaise(input.amountInr, 'Payment amount');
  const ref = input.referenceNumber.trim();
  if (!ref) throw new Error('Enter a payment reference number.');

  // Duplicate payment prevention guard
  if (
    state.payments.some(
      (p) =>
        p.referenceNumber.toLowerCase() === ref.toLowerCase() &&
        p.status !== 'failed' &&
        p.status !== 'reversed',
    )
  ) {
    throw new Error(`Duplicate payment reference "${ref}" already recorded.`);
  }

  // Validate explicit installment target if specified
  if (input.installmentId !== null) {
    const targetInst = plan.installments.find((i) => i.id === input.installmentId);
    if (!targetInst) {
      throw new Error(`Installment "${input.installmentId}" does not exist on this payment plan.`);
    }
  }

  // Manual references are NEVER treated as verified gateway payments
  const status: PaymentRecordStatus =
    input.status === 'verified' ? 'recorded' : input.status ?? 'recorded';
  const countsAsPaid = status === 'recorded';

  // Compute explicit per-installment allocations and reject overpayments
  const allocations: PaymentAllocation[] = [];
  if (countsAsPaid) {
    if (input.installmentId !== null) {
      const targetInst = plan.installments.find((i) => i.id === input.installmentId)!;
      const targetRemainingPaise = Math.max(
        0,
        inrToPaise(targetInst.amountInr) - inrToPaise(targetInst.paidInr),
      );
      if (amountPaise > targetRemainingPaise) {
        throw new Error(
          `Payment exceeds remaining balance on ${targetInst.label} (₹${paiseToInr(targetRemainingPaise).toLocaleString('en-IN')} remaining).`,
        );
      }
      allocations.push({ installmentId: targetInst.id, amountPaise });
    } else {
      const totalRemainingPaise = plan.installments.reduce(
        (sum, inst) => sum + Math.max(0, inrToPaise(inst.amountInr) - inrToPaise(inst.paidInr)),
        0,
      );
      if (amountPaise > totalRemainingPaise) {
        throw new Error(
          `Payment exceeds total remaining schedule balance (₹${paiseToInr(totalRemainingPaise).toLocaleString('en-IN')} remaining).`,
        );
      }
      let remainingToApply = amountPaise;
      for (const inst of plan.installments) {
        if (remainingToApply <= 0) break;
        const unpaidPaise = Math.max(0, inrToPaise(inst.amountInr) - inrToPaise(inst.paidInr));
        const applyPaise = Math.min(unpaidPaise, remainingToApply);
        if (applyPaise > 0) {
          allocations.push({ installmentId: inst.id, amountPaise: applyPaise });
          remainingToApply -= applyPaise;
        }
      }
    }
  }

  const id = nextId('PAY', state.payments.map((p) => p.id));
  const payment: PaymentRecord = {
    id,
    planId: plan.id,
    projectId: plan.projectId,
    authorId: plan.authorId,
    installmentId: input.installmentId,
    orderKind: input.orderKind ?? 'publishing_package',
    currency: SUPPORTED_CURRENCY,
    amountInr: paiseToInr(amountPaise),
    amountPaise,
    allocations,
    method: input.method,
    status,
    isGatewayVerified: false,
    syntheticReference: true,
    referenceNumber: ref,
    receiptNumber: `PREVIEW-RCPT-${id}`,
    zohoInvoiceRef: input.zohoInvoiceRef?.trim() ?? '',
    recordedAt: at,
    recordedBy: input.recordedBy.trim() || 'Admin',
    notes: input.notes?.trim() ?? '',
  };

  const nextPayments = [payment, ...state.payments];
  const updatedInstallments = recomputePlanInstallmentsFromAllocations(
    plan,
    nextPayments,
    todayIso,
  );

  return {
    state: {
      ...state,
      payments: nextPayments,
      paymentPlans: state.paymentPlans.map((p) =>
        p.id === plan.id ? { ...p, installments: updatedInstallments, updatedAt: at } : p,
      ),
    },
    payment,
  };
}

export function updatePaymentRecordStatus(
  state: CommercialState,
  paymentId: string,
  nextStatus: PaymentRecordStatus,
  todayIso: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Updating manual payment status');
  }

  assertValidIsoDate(todayIso, 'Reference date');

  if (nextStatus === 'verified') {
    throw new Error(
      'Manual payments cannot be promoted to verified. Gateway verification requires authoritative Zoho Payments webhook confirmation.',
    );
  }

  const target = state.payments.find((p) => p.id === paymentId);
  if (!target) throw new Error('Payment record not found.');

  const updatedPayments = state.payments.map((p) =>
    p.id === paymentId
      ? {
          ...p,
          status: nextStatus,
          isGatewayVerified: false,
        }
      : p,
  );

  // Recompute installments strictly from explicit per-installment allocations — NEVER re-pool!
  const updatedPlans = state.paymentPlans.map((plan) => {
    if (plan.id !== target.planId) return plan;
    return {
      ...plan,
      installments: recomputePlanInstallmentsFromAllocations(plan, updatedPayments, todayIso),
    };
  });

  return { ...state, payments: updatedPayments, paymentPlans: updatedPlans };
}

export interface ReceivableSummary {
  totalOutstandingInr: number;
  upcomingInr: number;
  overdueInr: number;
  aging: {
    currentInr: number;
    days1To30Inr: number;
    days31To60Inr: number;
    days61PlusInr: number;
  };
  byAuthor: { authorId: string; outstandingInr: number; overdueInr: number }[];
  byProject: {
    projectId: string;
    authorId: string;
    coordinator: string;
    outstandingInr: number;
    overdueInr: number;
    nextDueDate: string;
    activeReminderCount: number;
  }[];
  activeSyntheticReminders: {
    planId: string;
    projectId: string;
    authorId: string;
    installmentId: string;
    label: string;
    dueDate: string;
    dueInr: number;
    kind: 'upcoming' | 'overdue';
  }[];
}

function diffDays(earlierIso: string, laterIso: string): number {
  const a = new Date(`${earlierIso}T00:00:00Z`).valueOf();
  const b = new Date(`${laterIso}T00:00:00Z`).valueOf();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

export function deriveReceivablesSummary(
  state: CommercialState,
  todayIso: string,
): ReceivableSummary {
  let totalOutstandingPaise = 0;
  let upcomingPaise = 0;
  let overduePaise = 0;
  const agingPaise = { current: 0, days1To30: 0, days31To60: 0, days61Plus: 0 };
  const authorMap = new Map<string, { outstandingPaise: number; overduePaise: number }>();
  const byProject: ReceivableSummary['byProject'] = [];
  const activeSyntheticReminders: ReceivableSummary['activeSyntheticReminders'] = [];

  for (const plan of state.paymentPlans) {
    let projOutstandingPaise = 0;
    let projOverduePaise = 0;
    let nextDueDate = '';
    let projReminders = 0;

    for (const inst of plan.installments) {
      const duePaise = Math.max(0, inrToPaise(inst.amountInr) - inrToPaise(inst.paidInr));
      // Automatically stop reminders & exclude from balances once cleared
      if (duePaise === 0) continue;

      totalOutstandingPaise += duePaise;
      projOutstandingPaise += duePaise;
      const dueInr = paiseToInr(duePaise);

      const daysPastDue = inst.dueDate ? diffDays(inst.dueDate, todayIso) : 0;
      if (inst.dueDate && daysPastDue > 0) {
        overduePaise += duePaise;
        projOverduePaise += duePaise;
        if (daysPastDue <= 30) agingPaise.days1To30 += duePaise;
        else if (daysPastDue <= 60) agingPaise.days31To60 += duePaise;
        else agingPaise.days61Plus += duePaise;

        if (state.reminderPolicy.enabled) {
          projReminders += 1;
          activeSyntheticReminders.push({
            planId: plan.id,
            projectId: plan.projectId,
            authorId: plan.authorId,
            installmentId: inst.id,
            label: inst.label,
            dueDate: inst.dueDate,
            dueInr,
            kind: 'overdue',
          });
        }
      } else {
        upcomingPaise += duePaise;
        agingPaise.current += duePaise;
        if (inst.dueDate && (!nextDueDate || inst.dueDate < nextDueDate)) {
          nextDueDate = inst.dueDate;
        }
        const daysUntilDue = inst.dueDate ? diffDays(todayIso, inst.dueDate) : 999;
        if (state.reminderPolicy.enabled && daysUntilDue <= state.reminderPolicy.daysBeforeDue) {
          projReminders += 1;
          activeSyntheticReminders.push({
            planId: plan.id,
            projectId: plan.projectId,
            authorId: plan.authorId,
            installmentId: inst.id,
            label: inst.label,
            dueDate: inst.dueDate,
            dueInr,
            kind: 'upcoming',
          });
        }
      }
    }

    const prevAuthor = authorMap.get(plan.authorId) ?? { outstandingPaise: 0, overduePaise: 0 };
    authorMap.set(plan.authorId, {
      outstandingPaise: prevAuthor.outstandingPaise + projOutstandingPaise,
      overduePaise: prevAuthor.overduePaise + projOverduePaise,
    });

    byProject.push({
      projectId: plan.projectId,
      authorId: plan.authorId,
      coordinator: plan.coordinator,
      outstandingInr: paiseToInr(projOutstandingPaise),
      overdueInr: paiseToInr(projOverduePaise),
      nextDueDate,
      activeReminderCount: projReminders,
    });
  }

  return {
    totalOutstandingInr: paiseToInr(totalOutstandingPaise),
    upcomingInr: paiseToInr(upcomingPaise),
    overdueInr: paiseToInr(overduePaise),
    aging: {
      currentInr: paiseToInr(agingPaise.current),
      days1To30Inr: paiseToInr(agingPaise.days1To30),
      days31To60Inr: paiseToInr(agingPaise.days31To60),
      days61PlusInr: paiseToInr(agingPaise.days61Plus),
    },
    byAuthor: Array.from(authorMap.entries()).map(([authorId, vals]) => ({
      authorId,
      outstandingInr: paiseToInr(vals.outstandingPaise),
      overdueInr: paiseToInr(vals.overduePaise),
    })),
    byProject,
    activeSyntheticReminders,
  };
}

export function addReceivableFollowUp(
  state: CommercialState,
  input: {
    projectId: string;
    authorId: string;
    coordinator: string;
    channel: 'Phone' | 'WhatsApp' | 'Email' | 'Synthetic reminder';
    note: string;
    nextFollowUpDate: string;
  },
  at: string,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Logging receivable follow-ups');
  }
  if (!input.note.trim()) throw new Error('Enter a follow-up note.');
  if (input.nextFollowUpDate) {
    assertValidIsoDate(input.nextFollowUpDate, 'Next follow-up date');
  }
  return {
    ...state,
    followUps: [
      {
        id: nextId('FUP', state.followUps.map((f) => f.id)),
        projectId: input.projectId,
        authorId: input.authorId,
        at,
        coordinator: input.coordinator.trim() || 'Coordinator',
        channel: input.channel,
        note: input.note.trim(),
        nextFollowUpDate: input.nextFollowUpDate,
      },
      ...state.followUps,
    ],
  };
}

export function updateReminderPolicy(
  state: CommercialState,
  patch: Pick<ReminderPolicyConfig, 'enabled' | 'daysBeforeDue' | 'overdueRepeatDays'>,
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Updating synthetic reminder policy');
  }
  assertFiniteNumber(patch.daysBeforeDue, 'Days before due');
  assertFiniteNumber(patch.overdueRepeatDays, 'Overdue repeat interval');
  return {
    ...state,
    reminderPolicy: {
      enabled: patch.enabled,
      daysBeforeDue: Math.max(0, Math.min(30, Math.floor(patch.daysBeforeDue))),
      overdueRepeatDays: Math.max(1, Math.min(30, Math.floor(patch.overdueRepeatDays))),
      stopWhenCleared: true,
      syntheticOnly: true,
    },
  };
}

/* ============================================================================
 * 8. PPMS Author-Visible Progress Extension
 * ========================================================================== */

export function updateProjectProgressExtension(
  state: CommercialState,
  projectId: string,
  patch: {
    assignedLead?: string;
    pendingAuthorAction?: string;
    revisionSummary?: string;
    paymentHold?: boolean;
    paymentHoldReason?: string;
    milestoneEstimate?: { milestoneId: string; date: string };
    newNote?: {
      milestoneId: string;
      visibility: 'author_visible' | 'internal_only';
      author: string;
      body: string;
      at: string;
    };
  },
  options?: { mode?: AppRuntimeMode },
): CommercialState {
  if (options?.mode && options.mode !== 'preview') {
    assertPreviewOnlyMutation(options.mode, 'Updating project progress notes');
  }

  const current = state.progressExtensions[projectId] ?? {
    projectId,
    assignedLead: 'Meera Nair',
    pendingAuthorAction: '',
    revisionSummary: '',
    paymentHold: false,
    paymentHoldReason: '',
    estimatedDatesByMilestone: {},
    updates: [],
  };

  const nextDates = { ...current.estimatedDatesByMilestone };
  if (patch.milestoneEstimate) {
    if (patch.milestoneEstimate.date) {
      assertValidIsoDate(patch.milestoneEstimate.date, 'Estimated milestone date');
    }
    nextDates[patch.milestoneEstimate.milestoneId] = patch.milestoneEstimate.date;
  }

  let nextUpdates: ProjectMilestoneNote[] = current.updates;
  if (patch.newNote) {
    const clean = patch.newNote.body.trim();
    if (!clean) throw new Error('Enter an update note.');
    nextUpdates = [
      {
        id: nextId('PMN', current.updates.map((u) => u.id)),
        milestoneId: patch.newNote.milestoneId,
        visibility: patch.newNote.visibility,
        author: patch.newNote.author.trim() || 'Coordinator',
        body: clean,
        at: patch.newNote.at,
      },
      ...current.updates,
    ];
  }

  return {
    ...state,
    progressExtensions: {
      ...state.progressExtensions,
      [projectId]: {
        ...current,
        assignedLead: patch.assignedLead ?? current.assignedLead,
        pendingAuthorAction: patch.pendingAuthorAction ?? current.pendingAuthorAction,
        revisionSummary: patch.revisionSummary ?? current.revisionSummary,
        paymentHold: patch.paymentHold ?? current.paymentHold,
        paymentHoldReason: patch.paymentHoldReason ?? current.paymentHoldReason,
        estimatedDatesByMilestone: nextDates,
        updates: nextUpdates,
      },
    },
  };
}

export function getAuthorVisibleProgressUpdates(
  state: CommercialState,
  projectId: string,
): ProjectMilestoneNote[] {
  return (state.progressExtensions[projectId]?.updates ?? []).filter(
    (u) => u.visibility === 'author_visible',
  );
}
