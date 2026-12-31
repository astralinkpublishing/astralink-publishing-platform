import {managePromotions,pricePromotion} from './promotions.mjs';
import {paidId,testAgreement,testSchedule,checkTestTerms} from './paid-test-plan.mjs';
import { randomUUID } from 'node:crypto';
import { projectAgreementProgress } from './agreement-progress.mjs';
import {
  BackendHttpError,
  assertAuthorized,
  hasCapability,
} from '../foundation/auth.mjs';
import {
  appendAuditEventInTransaction,
  assertExpectedRevision,
  executeIdempotentInTransaction,
  hashPayloadCanonical,
} from '../foundation/transactions.mjs';
import { activateCanonicalAuthorProfileInTransaction } from '../author-identity/profileAutomation.mjs';
import {
  CANONICAL_SHA256_RE,
  buildServerCanonicalAgreementPayload,
  computeServerCanonicalAgreementSha256,
  createFailClosedCanonicalSignatureVerifier,
  createFailClosedPaymentProviderAdapter,
  verifyCanonicalAgreementExecution,
} from '../foundation/canonicalVerification.mjs';
import {
  PUBLISHER_FIRST_CONSENT,
  consentEvidence,
  digestBytes,
  evidenceDigest,
  normalizedName,
  renderElectronicAcceptancePdf,
  sameSignatureAppearance,
  signatureEvidenceForDisplay,
  typedSignatureName,
  validatePdfBytes,
  validateSignatureAppearance,
} from './electronic-acceptance.mjs';
import {
  INTERNAL_TEST_PLAN_ENTRY,
  INTERNAL_TEST_PLAN_ID,
  PUBLIC_ZERO_TEST_PLAN_ID,
  isActorEligibleForInternalTestPlan,
  isVerifiedInternalTestRequest,
  readInternalTestPlanConfig,
  updateInternalTestPlanConfig,
} from './internal-test-plan.mjs';

function isZeroDueTestCatalogEntry(catalogEntry) {
  return Boolean(
    catalogEntry &&
      catalogEntry.basePricePaise === 0 &&
      ((catalogEntry.planId === INTERNAL_TEST_PLAN_ID && catalogEntry.isInternalTestPlan === true) ||
        catalogEntry.planId === PUBLIC_ZERO_TEST_PLAN_ID),
  );
}

async function resolveExistingCrmAuthorForActor(readDoc, actor) {
  if (typeof readDoc !== 'function' || !actor || !actor.uid) return null;
  const cleanEmail = String(actor.email ?? '').trim().toLowerCase();
  const safeRead = async (path) => {
    try {
      const snap = await readDoc(path);
      if (!snap || !snap.exists) return null;
      return typeof snap.data === 'function' ? snap.data() : snap.data;
    } catch {
      return null;
    }
  };
  const formatLinked = (crmDoc) => {
    if (!crmDoc || typeof crmDoc.id !== 'string' || typeof crmDoc.name !== 'string' || !crmDoc.name.trim()) {
      return null;
    }
    const email = String(crmDoc.email ?? cleanEmail).trim().toLowerCase();
    return {
      authorId: crmDoc.id,
      name: crmDoc.name.trim(),
      email,
      phone: typeof crmDoc.phone === 'string' ? crmDoc.phone.trim() : '',
    };
  };

  const account = await safeRead(`author_accounts/${actor.uid}`);
  if (
    account &&
    account.firebaseUid === actor.uid &&
    ['linked', 'active'].includes(account.status) &&
    typeof account.authorId === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(account.authorId)
  ) {
    const crmDoc = await safeRead(`crm_authors/${account.authorId}`);
    const linked = formatLinked(crmDoc);
    if (linked) return linked;
  }

  if (cleanEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const emailKeyHash = hashPayloadCanonical(['author_email', cleanEmail]);
    const emailKey = await safeRead(`crm_author_email_keys/${emailKeyHash}`);
    const authorId = emailKey?.authorId;
    if (typeof authorId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(authorId)) {
      const crmDoc = await safeRead(`crm_authors/${authorId}`);
      if (crmDoc && String(crmDoc.email ?? '').trim().toLowerCase() === cleanEmail) {
        const linked = formatLinked(crmDoc);
        if (linked) return linked;
      }
    }
  }

  return null;
}

/**
 * Publishing Requests & Agreement Persistence Service (`publishing_requests`).
 *
 * Server-authoritative transactional service supporting:
 * - Validated creation with stable ID, immutable selected-plan snapshot, duplicate active
 *   request prevention, idempotent retries, and atomic append-only audit trail.
 * - Authorized retrieval, search, filtering, and bounded cursor pagination (max 50/page)
 *   with cross-author isolation and private-field stripping.
 * - Request editing, staff assignment, follow-up scheduling, consultation history, and
 *   author-visible vs internal-only negotiation messages.
 * - Agreement plan customization (integer INR paise), flexible payment schedules, immutable
 *   revision history, formal approval with canonical SHA-256 digest, new revision reopening
 *   that preserves executed records, fail-closed Main 30 signature verification, and
 *   fail-closed payment provider readiness checks.
 */

export const PUBLISHING_REQUEST_COLLECTION = 'publishing_requests';
export const PUBLISHING_REQUEST_AUDIT_COLLECTION = 'publishing_request_audit_logs';
export const PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION = 'publishing_request_active_keys';
export const MAX_LIST_LIMIT = 50;
export const DEFAULT_LIST_LIMIT = 20;

const DEFAULT_STANDARD_TERMS_REF = 'Astralink Standard Publishing Agreement v3.0';
const MAX_PAISE = 10_000_000_000; // ₹10 crore safety ceiling in integer paise

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const VALID_SOURCES = new Set([
  'online_request',
  'offline',
  'whatsapp',
  'office',
  'existing_member',
]);

const VALID_CONSULTATION_CHANNELS = new Set([
  'Phone',
  'WhatsApp',
  'Video call',
  'Office visit',
  'Email',
]);

const VALID_PAYMENT_MODES = new Set([
  'full',
  'advance',
  'installments',
  'milestone',
]);

export const ALLOWED_STAGE_TRANSITIONS = Object.freeze({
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
});

const TERMINAL_STAGES = new Set(['author_activation', 'cancelled', 'rejected']);
const AUTHOR_EDITABLE_STAGES = new Set(['request_received', 'under_review', 'consultation']);

const REVIEW_PERMITTED_TARGET_STAGES = new Set([
  'under_review',
  'consultation',
  'revised_agreement',
]);

const AGREEMENT_EXECUTION_ARCHIVE_COLLECTION = 'agreement_execution_archives';
const VALID_CUSTOMIZATION_THREADS = new Set(['plan', 'agreement']);
const VALID_CUSTOMIZATION_KINDS = new Set([
  'comment',
  'reply',
  'consultation_summary',
  'mutually_agreed_note',
]);

export function assertCurrentApproval(doc, nowIso) {
  if (
    !doc ||
    !Number.isSafeInteger(doc.approvedRevision) ||
    doc.approvedRevision < 1 ||
    typeof doc.approvedCanonicalSha256 !== 'string' ||
    !CANONICAL_SHA256_RE.test(doc.approvedCanonicalSha256)
  ) {
    throw new BackendHttpError(409, 'APPROVAL_STALE', 'Agreement approval is missing or stale.');
  }
  const expectedSha = computeServerCanonicalAgreementSha256(doc, {
    approvedRevision: doc.approvedRevision,
  });
  if (expectedSha !== doc.approvedCanonicalSha256) {
    throw new BackendHttpError(
      409,
      'APPROVAL_STALE',
      'Agreement details or terms changed after approval. Re-approve before proceeding.',
    );
  }
  if (doc.signingWindowExpiresAt) {
    const nowMs = Date.parse(nowIso);
    const expMs = Date.parse(doc.signingWindowExpiresAt);
    if (Number.isFinite(nowMs) && Number.isFinite(expMs) && nowMs >= expMs) {
      throw new BackendHttpError(
        409,
        'SIGNING_WINDOW_EXPIRED',
        'The signing window for this agreement revision has expired.',
      );
    }
  }
  return true;
}

function isRequestOwner(actor, doc) {
  return Boolean(doc.authorUid && doc.authorUid === actor.uid);
}

function normalizeBookTitleKey(title) {
  return String(title ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildActiveRequestKeyPath(authorEmail, bookTitle) {
  const keyHash = hashPayloadCanonical([
    String(authorEmail ?? '').trim().toLowerCase(),
    normalizeBookTitleKey(bookTitle),
  ]);
  return `${PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION}/${keyHash}`;
}

function assertValidRequestId(requestId) {
  const cleanId = typeof requestId === 'string' ? requestId.trim() : '';
  if (!DOC_ID_RE.test(cleanId)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Publishing request ID is required.');
  }
  return cleanId;
}

function assertNonNegativePaise(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PAISE) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `${label} must be a non-negative integer amount in paise.`,
    );
  }
  return value;
}

function assertOptionalIsoDate(value, fieldName) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value.trim())) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${fieldName} must be YYYY-MM-DD.`);
  }
  return value.trim();
}

function buildInitialAgreementTerms(catalogEntry, standardTermsRef, nowIso, actorUid, actorName) {
  return {
    standardTermsRef,
    additionalServices: [],
    negotiatedDiscountPaise: 0,
    customizedDeliverables: [...(catalogEntry.deliverables ?? [])],
    includedAuthorCopies: catalogEntry.includedAuthorCopies ?? 0,
    royaltyTerms: catalogEntry.royaltyTerms ?? '',
    publishingTimeline: catalogEntry.publishingTimeline ?? '',
    specialConditions: '',
    flexiblePaymentSchedule: catalogEntry.planId === paidId ? testSchedule() : {
      mode: 'full',
      summary: '100% upon agreement execution',
      installments: [],
    },
    agreedTotalPaise: catalogEntry.basePricePaise,
    currency: 'INR',
    updatedAt: nowIso,
    updatedByUid: actorUid,
    updatedByName: actorName,
  };
}

function ensureAgreementTerms(doc) {
  if (doc.agreementTerms) return doc.agreementTerms;
  return buildInitialAgreementTerms(
    doc.selectedPlanSnapshot,
    doc.standardTermsRef || DEFAULT_STANDARD_TERMS_REF,
    doc.updatedAt || doc.createdAt,
    doc.updatedByUid || doc.createdByUid,
    doc.coordinatorName || 'Coordinator',
  );
}

function stripSignatureAppearanceData(sig) {
  if (!sig || typeof sig !== 'object') return sig ?? null;
  return signatureEvidenceForDisplay(sig);
}

function projectForCaller(actor, doc) {
  const safe = structuredClone(doc);
  if (safe.firstPartyAuthorSignature) {
    safe.firstPartyAuthorSignature = stripSignatureAppearanceData(safe.firstPartyAuthorSignature);
  }
  if (safe.firstPartyPublisherSignature) {
    safe.firstPartyPublisherSignature = stripSignatureAppearanceData(safe.firstPartyPublisherSignature);
  }
  if (hasCapability(actor, 'publishing_request:read_all')) {
    return safe;
  }
  safe.internalNotes = '';
  safe.coordinatorUid = null;
  delete safe.legalDraft;
  if (Array.isArray(safe.messages)) {
    safe.messages = safe.messages.filter((m) => m.visibility === 'author_visible');
  }
  return safe;
}

function sanitizeCustomizationComment(raw, label) {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${label} must be text.`);
  }
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (cleaned.length > 2000) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${label} cannot exceed 2000 characters.`);
  }
  return cleaned;
}

function hasPendingClauseProposals(doc) {
  return (
    Array.isArray(doc?.clauseProposals) &&
    doc.clauseProposals.some(
      (item) =>
        item &&
        item.status === 'pending' &&
        (doc.approvedRevision == null || item.approvedRevision === doc.approvedRevision),
    )
  );
}

function archiveDocIdFor(requestId, revision) {
  return `ARC-${requestId}-R${revision}`;
}

function buildAgreementReviewView(doc, firstPartySigningEnabled) {
  return {
    agreementId: doc.id,
    authorId: doc.authorId ?? null,
    authorEmail: doc.authorEmail ?? '',
    authorPhone: doc.authorPhone ?? '',
    penName: doc.penName ?? '',
    billingAddress: doc.billingAddress ?? '',
    language: doc.language ?? '',
    genre: doc.genre ?? '',
    authorGovtId: doc.authorGovtId ?? '',
    manuscriptSummary: doc.manuscriptSummary ?? '',
    requestRevision: doc.revision,
    approvedRevision: doc.approvedRevision,
    approvedCanonicalSha256: doc.approvedCanonicalSha256,
    signingWindowExpiresAt: doc.signingWindowExpiresAt ?? null,
    stage: doc.stage,
    authorReview: doc.authorAgreementReview
      ? {
          decision: doc.authorAgreementReview.decision,
          note: doc.authorAgreementReview.note ?? '',
          at: doc.authorAgreementReview.at,
        }
      : null,
    clauseProposals: Array.isArray(doc.clauseProposals) ? structuredClone(doc.clauseProposals) : [],
    planCustomizationThread: Array.isArray(doc.planCustomizationThread)
      ? structuredClone(doc.planCustomizationThread)
      : [],
    agreementCustomizationThread: Array.isArray(doc.agreementCustomizationThread)
      ? structuredClone(doc.agreementCustomizationThread)
      : [],
    signingAuthority: 'trusted_server_only',
    executionMode: doc.approvedExecutionMode ?? 'external',
    firstPartySigningAvailable: Boolean(firstPartySigningEnabled),
    signatureOrder: doc.approvedSignatureOrder ?? 'author_first',
    publisherSignature: doc.firstPartyPublisherSignature
      ? {
          typedName: doc.firstPartyPublisherSignature.typedName,
          signedAt: doc.firstPartyPublisherSignature.signedAt,
        }
      : null,
    authorSignature: doc.firstPartyAuthorSignature
      ? {
          typedName: doc.firstPartyAuthorSignature.typedName,
          signedAt: doc.firstPartyAuthorSignature.signedAt,
        }
      : null,
    executed: Boolean(doc.agreementExecuted),
    progress: projectAgreementProgress(doc, doc.agreementExecuted ? 'completed' :
      doc.authorAgreementReview?.decision === 'changes_requested' || hasPendingClauseProposals(doc) ? 'changes_requested' : 'ready'),
    pdfAvailable: Boolean(
      doc.agreementExecuted &&
        doc.executionMethod === 'first_party_electronic_acceptance' &&
        doc.executionArchiveId,
    ),
    contract: buildServerCanonicalAgreementPayload(doc, {
      approvedRevision: doc.approvedRevision,
    }),
  };
}

function formatPlanForApi(entry) {
  return {
    planId: entry.planId,
    version: String(entry.version),
    planName: entry.planName,
    basePricePaise: entry.basePricePaise,
    currency: entry.currency,
    ...(entry.planId === paidId ? {testEnvironmentOnly:true} : {}),
    includedServices: [...(entry.includedServices ?? [])],
    deliverables: [...(entry.deliverables ?? [])],
    includedAuthorCopies: entry.includedAuthorCopies ?? 0,
    royaltyTerms: entry.royaltyTerms ?? '',
    publishingTimeline: entry.publishingTimeline ?? '',
    ...(entry.isInternalTestPlan
      ? {
          isInternalTestPlan: true,
          testEnvironmentOnly: true,
          excludeFromCommercialReporting: true,
        }
      : {}),
  };
}

function matchesSearchQuery(doc, normalizedSearch) {
  if (!normalizedSearch) return true;
  const haystacks = [
    doc.id,
    doc.bookTitle,
    doc.authorName,
    doc.authorEmail,
    doc.coordinatorName,
    doc.selectedPlanSnapshot?.planName,
  ];
  return haystacks.some(
    (value) => typeof value === 'string' && value.toLowerCase().includes(normalizedSearch),
  );
}

function validateCreatePayload(payload, actor, planCatalog) {
  if (!payload || typeof payload !== 'object') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Request payload must be a JSON object.');
  }

  if (!planCatalog || typeof planCatalog !== 'object' || Object.keys(planCatalog).length === 0) {
    throw new BackendHttpError(
      503,
      'PLAN_CATALOG_UNAVAILABLE',
      'Authoritative publishing plan catalog is unavailable. Failing closed.',
    );
  }

  const source = typeof payload.source === 'string' ? payload.source.trim() : '';
  if (!VALID_SOURCES.has(source)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid registration source.');
  }

  const planId = typeof payload.planId === 'string' ? payload.planId.trim() : '';
  const catalogEntry = planCatalog[planId];
  if (
    !Object.hasOwn(planCatalog, planId) ||
    catalogEntry?.active !== true ||
    !catalogEntry.version ||
    catalogEntry.planId !== planId ||
    catalogEntry.currency !== 'INR' ||
    !Number.isSafeInteger(catalogEntry.basePricePaise) ||
    catalogEntry.basePricePaise < 0
  ) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Select a valid authoritative publishing plan.');
  }

  const authorName = typeof payload.authorName === 'string' ? payload.authorName.trim() : '';
  const bookTitle = typeof payload.bookTitle === 'string' ? payload.bookTitle.trim() : '';
  const authorEmail =
    typeof payload.authorEmail === 'string' ? payload.authorEmail.trim().toLowerCase() : '';

  if (!authorName || authorName.length > 160) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Author name is required (max 160 chars).');
  }
  if (!bookTitle || bookTitle.length > 240) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Book title is required (max 240 chars).');
  }
  if (!EMAIL_RE.test(authorEmail)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'A valid author email address is required.');
  }

  // Authors can only create requests bound to their own verified identity (no impersonation)
  const isStaff = hasCapability(actor, 'publishing_request:read_all');
  if (!isStaff) {
    if (actor.email && authorEmail !== actor.email.toLowerCase()) {
      throw new BackendHttpError(
        403,
        'FORBIDDEN',
        'Authors can only submit publishing requests using their own verified email address.',
      );
    }
    if (payload.authorUid && payload.authorUid !== actor.uid) {
      throw new BackendHttpError(
        403,
        'FORBIDDEN',
        'Authors cannot submit publishing requests on behalf of another UID.',
      );
    }
  }

  const rawChanges = Array.isArray(payload.requestedChanges) ? payload.requestedChanges : [];
  if (rawChanges.length > 25) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'At most 25 requested changes allowed.');
  }
  const requestedChanges = rawChanges.map((item, idx) => {
    const summary = typeof item?.summary === 'string' ? item.summary.trim() : '';
    if (!summary || summary.length > 500) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        `Requested change #${idx + 1} must be 1-500 characters.`,
      );
    }
    return { summary };
  });

  const standardTermsRef =
    typeof payload.standardTermsRef === 'string' && payload.standardTermsRef.trim()
      ? payload.standardTermsRef.trim().slice(0, 160)
      : DEFAULT_STANDARD_TERMS_REF;

  return {
    source,
    catalogEntry,
    authorName,
    authorEmail,
    authorPhone: typeof payload.authorPhone === 'string' ? payload.authorPhone.trim().slice(0, 32) : '',
    bookTitle,
    manuscriptSummary:
      typeof payload.manuscriptSummary === 'string'
        ? payload.manuscriptSummary.trim().slice(0, 2000)
        : '',
    standardTermsRef,
    customRequirements:
      typeof payload.customRequirements === 'string'
        ? payload.customRequirements.trim().slice(0, 2000)
        : '',
    coordinatorName:
      isStaff && typeof payload.coordinatorName === 'string' && payload.coordinatorName.trim()
        ? payload.coordinatorName.trim().slice(0, 120)
        : 'Unassigned',
    authorId: isStaff ? (payload.authorId ?? null) : (actor.authorId ?? null),
    authorUid: isStaff ? (payload.authorUid ?? null) : actor.uid,
    requestedChanges,
  };
}

export function createPublishingRequestService({
  db,
  planCatalog = null,
  paidTestUid = null,
  signatureVerifier = createFailClosedCanonicalSignatureVerifier(),
  paymentProvider = createFailClosedPaymentProviderAdapter(),
  privateStorage = null,
  firstPartySigningEnabled = false,
  agreementPdfRenderer = null,
  internalTestPlan = {},
  clock = () => new Date().toISOString(),
  idGenerator = () => `PUBREQ-${randomUUID().toUpperCase()}`,
}) {
  const getNowIso = () => {
    const raw = clock();
    return raw instanceof Date ? raw.toISOString() : new Date(raw).toISOString();
  };

  async function resolveEffectivePlanCatalog(actor) {
    const base =
      planCatalog && typeof planCatalog === 'object' ? { ...planCatalog } : {};
    if (!paidTestUid || actor?.uid !== paidTestUid) delete base[paidId];
    const testConfig = await readInternalTestPlanConfig(db, {
      env: internalTestPlan?.env ?? process.env,
      runtimeOptions: internalTestPlan,
    });
    if (isActorEligibleForInternalTestPlan(actor, testConfig)) {
      base[INTERNAL_TEST_PLAN_ID] = INTERNAL_TEST_PLAN_ENTRY;
    } else {
      delete base[INTERNAL_TEST_PLAN_ID];
    }
    return { catalog: base, testConfig };
  }

  async function resolveLinkedAccount(readDoc, actor, requestId = null) {
    if (!actor || !actor.uid) {
      throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
    }
    if (actor.emailVerified !== true) {
      throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'A verified email address is required.');
    }
    const accountSnap = await readDoc(`author_accounts/${actor.uid}`);
    const account = accountSnap.exists ? accountSnap.data() : null;
    if (account && ['revoked', 'suspended'].includes(account.status)) {
      throw new BackendHttpError(403, 'FORBIDDEN', 'A verified linked author account is required.');
    }
    const validProof = ['invitation_acceptance', 'authenticated_holder_link'].includes(
      account?.identityProofMethod,
    );
    const hasLinkedAccount = Boolean(
      account &&
        account.firebaseUid === actor.uid &&
        ['linked', 'active'].includes(account.status) &&
        (validProof || account.authorWorkspaceEligible === true) &&
        (account.identityVerifiedAt || account.authorWorkspaceEligible === true),
    );

    if (requestId) {
      if (
        hasLinkedAccount &&
        Array.isArray(account.linkedPublishingRequestIds) &&
        account.linkedPublishingRequestIds.includes(requestId)
      ) {
        return account;
      }
      // Direct ownership for verified online authors who created the request themselves (no invitation code needed)
      if (!account) {
        const reqSnap = await readDoc(`${PUBLISHING_REQUEST_COLLECTION}/${requestId}`);
        const reqDoc = reqSnap.exists ? reqSnap.data() : null;
        if (reqDoc && reqDoc.authorUid && reqDoc.authorUid === actor.uid) {
          return {
            firebaseUid: actor.uid,
            authorId: reqDoc.authorId ?? null,
            verifiedEmail: actor.email ?? reqDoc.authorEmail ?? '',
            status: 'linked',
            identityProofMethod: 'authenticated_holder_link',
            linkedPublishingRequestIds: [requestId],
          };
        }
      }
      throw new BackendHttpError(403, 'FORBIDDEN', 'This agreement is not linked to your account.');
    }

    if (hasLinkedAccount) return account;

    if (!account && typeof db?.query === 'function') {
      const owned = await db.query(PUBLISHING_REQUEST_COLLECTION, {
        filters: { authorUid: actor.uid },
        limit: 50,
      });
      if (owned.length > 0) {
        return {
          firebaseUid: actor.uid,
          authorId: owned.find((r) => r.authorId)?.authorId ?? null,
          verifiedEmail: actor.email ?? '',
          status: 'linked',
          identityProofMethod: 'authenticated_holder_link',
          linkedPublishingRequestIds: owned.map((r) => r.id),
        };
      }
    }
    throw new BackendHttpError(403, 'FORBIDDEN', 'A verified linked author account is required.');
  }

  function resolvePdfRenderer() {
    return typeof agreementPdfRenderer === 'function'
      ? agreementPdfRenderer
      : renderElectronicAcceptancePdf;
  }

  return {
    async createPublishingRequest(actor, payload, { idempotencyKey } = {}) {
      assertAuthorized(actor, 'publishing_request:create');
      const { catalog } = await resolveEffectivePlanCatalog(actor);
      const validated = validateCreatePayload(payload, actor, catalog);
      const nowIso = getNowIso();
      const { catalogEntry, ...material } = validated;
      if (catalogEntry.planId === paidId) throw new BackendHttpError(403,'TEST_WEBSITE_ONLY','Use the staging website.');
      const isInternalTest = isZeroDueTestCatalogEntry(catalogEntry);
      const payloadHash = hashPayloadCanonical({
        ...material,
        planId: catalogEntry.planId,
        planVersion: catalogEntry.version,
      });
      const id = idGenerator();
      const activeKeyPath = buildActiveRequestKeyPath(validated.authorEmail, validated.bookTitle);

      const outcome = await db.runTransaction(async (tx) => {
        return executeIdempotentInTransaction({
          tx,
          scope: `create_pubreq_${actor.uid}`,
          idempotencyKey,
          payloadHash,
          nowIso,
          actorUid: actor.uid,
          execute: async () => {
            // Firestore native transactions require all reads before any writes.
            const existingActive = await tx.get(activeKeyPath);

            let authorUid = validated.authorUid;
            let authorId = validated.authorId;
            if (hasCapability(actor, 'publishing_request:read_all') && authorUid) {
              if (typeof authorUid !== 'string' || authorUid.includes('/') || authorUid.length > 128) {
                throw new BackendHttpError(400, 'INVALID_OWNER', 'Invalid owner reference.');
              }
              const account = (await tx.get('author_accounts/' + authorUid)).data();
              if (
                account?.firebaseUid === authorUid &&
                account.status === 'active' &&
                account.authorWorkspaceEligible === true &&
                account.roles?.includes('author') &&
                (!authorId || authorId === account.authorId)
              ) {
                authorId = account.authorId;
              } else {
                authorUid = null;
              }
            }

            if (existingActive.exists && existingActive.data()?.active === true) {
              throw new BackendHttpError(
                409,
                'DUPLICATE_ACTIVE_REQUEST',
                'An active publishing request already exists for this author and book title.',
              );
            }

            const actorName = validated.coordinatorName !== 'Unassigned'
              ? validated.coordinatorName
              : (actor.email || actor.uid);

            const initialTerms = buildInitialAgreementTerms(
              validated.catalogEntry,
              validated.standardTermsRef,
              nowIso,
              actor.uid,
              actorName,
            );

            const doc = {
              schemaVersion: '1.0.0',
              id,
              source: validated.source,
              stage: 'request_received',
              authorId,
              authorUid,
              authorName: validated.authorName,
              authorEmail: validated.authorEmail,
              authorPhone: validated.authorPhone,
              bookTitle: validated.bookTitle,
              manuscriptSummary: validated.manuscriptSummary,
              standardTermsRef: validated.standardTermsRef,
              customRequirements: validated.customRequirements,
              selectedPlanSnapshot: {
                ...structuredClone(validated.catalogEntry),
                capturedAt: nowIso,
              },
              agreementTerms: initialTerms,
              agreedTotalPaise: validated.catalogEntry.basePricePaise,
              currency: 'INR',
              ...(isInternalTest
                ? {
                    isInternalTestRecord: true,
                    testEnvironmentOnly: true,
                    excludeFromCommercialReporting: true,
                  }
                : {}),
              requestedChanges: validated.requestedChanges.map((c, idx) => ({
                id: `CHG-${String(idx + 1).padStart(2, '0')}`,
                summary: c.summary,
                requestedBy: 'author',
                status: 'pending',
                decisionNote: '',
                at: nowIso,
              })),
              consultations: [],
              messages: [],
              planCustomizationThread: [],
              agreementCustomizationThread: [],
              clauseProposals: [],
              agreementRevisions: [
                {
                  revision: 1,
                  at: nowIso,
                  actorUid: actor.uid,
                  actorName,
                  summary: `Initial request with ${validated.catalogEntry.planName} plan.`,
                  stage: 'request_received',
                  agreedTotalPaise: validated.catalogEntry.basePricePaise,
                  approved: false,
                  approvedCanonicalSha256: null,
                  terms: structuredClone(initialTerms),
                },
              ],
              historicalExecutedSnapshots: [],
              coordinatorUid: null,
              coordinatorName: validated.coordinatorName,
              followUpDate: null,
              authorVisibleResponse: '',
              internalNotes: '',
              revision: 1,
              approvedRevision: null,
              approvedAt: null,
              approvedByUid: null,
              approvedCanonicalSha256: null,
              agreementExecuted: false,
              agreementExecutedAt: null,
              executedAgreementRef: null,
              canonicalAgreementSha256: null,
              executionVerificationId: null,
              paymentReady: false,
              cancellationReason: null,
              rejectionReason: null,
              createdAt: nowIso,
              createdByUid: actor.uid,
              updatedAt: nowIso,
              updatedByUid: actor.uid,
            };

            tx.create(`${PUBLISHING_REQUEST_COLLECTION}/${id}`, doc);
            tx.set(activeKeyPath, {
              active: true,
              requestId: id,
              authorEmail: validated.authorEmail,
              normalizedBookTitle: normalizeBookTitleKey(validated.bookTitle),
              updatedAt: nowIso,
            });
            appendAuditEventInTransaction(tx, {
              collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
              entityType: 'publishing_request',
              entityId: id,
              action: 'publishing_request.created',
              actor,
              requestId: id,
              idempotencyKey,
              occurredAt: nowIso,
              metadata: {
                source: doc.source,
                planId: doc.selectedPlanSnapshot.planId,
                agreedTotalPaise: doc.agreedTotalPaise,
                requestedChangesCount: doc.requestedChanges.length,
              },
            });

            return doc;
          },
        });
      });

      return {
        created: !outcome.replayed,
        request: projectForCaller(actor, outcome.result),
      };
    },

    async getPublishingRequest(actor, requestId) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      const canReadAll = hasCapability(actor, 'publishing_request:read_all');
      const canReadOwn = hasCapability(actor, 'publishing_request:read_own');
      if (!canReadAll && !canReadOwn) {
        assertAuthorized(actor, 'publishing_request:read_own');
      }

      const cleanId = assertValidRequestId(requestId);
      const snap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
      }
      const doc = snap.data();

      if (!canReadAll && !isRequestOwner(actor, doc)) {
        throw new BackendHttpError(
          403,
          'FORBIDDEN',
          'Access denied: you can only view your own publishing requests.',
        );
      }

      return projectForCaller(actor, doc);
    },

    async listPublishingRequests(actor, query = {}) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      const canReadAll = hasCapability(actor, 'publishing_request:read_all');
      const canReadOwn = hasCapability(actor, 'publishing_request:read_own');
      if (!canReadAll && !canReadOwn) {
        assertAuthorized(actor, 'publishing_request:read_own');
      }

      const rawLimit = query.limit ?? DEFAULT_LIST_LIMIT;
      const limit = Number(rawLimit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          `Query limit must be an integer between 1 and ${MAX_LIST_LIMIT}.`,
        );
      }

      if (!canReadAll && query.authorId && actor.authorId && query.authorId !== actor.authorId) {
        throw new BackendHttpError(
          403,
          'FORBIDDEN',
          'Authors cannot query publishing requests for another author.',
        );
      }

      if (!canReadAll && (query.coordinatorName || (query.authorId && query.authorId !== actor.authorId))) {
        throw new BackendHttpError(403, 'FORBIDDEN', 'Filter requires staff access.');
      }

      const filters = {};
      if (!canReadAll) filters.authorUid = actor.uid;
      for (const field of ['stage', 'coordinatorName', 'authorId']) {
        if (!query[field]) continue;
        if (typeof query[field] !== 'string' || query[field].length > 128) {
          throw new BackendHttpError(400, 'INVALID_FILTER', 'Invalid query filter.');
        }
        filters[field] = query[field];
      }

      let normalizedSearch = '';
      if (query.search !== undefined && query.search !== null && query.search !== '') {
        if (typeof query.search !== 'string' || query.search.trim().length > 120) {
          throw new BackendHttpError(400, 'INVALID_FILTER', 'Search query must be <= 120 characters.');
        }
        normalizedSearch = query.search.trim().toLowerCase();
      }

      const scope = normalizedSearch
        ? hashPayloadCanonical([actor.uid, filters, normalizedSearch])
        : hashPayloadCanonical([actor.uid, filters]);

      let after = null;
      if (query.cursor) {
        try {
          if (query.cursor.length > 1024) throw Error();
          const cursor = JSON.parse(Buffer.from(query.cursor, 'base64url').toString());
          if (
            cursor.scope !== scope ||
            !DOC_ID_RE.test(cursor.id) ||
            !Number.isFinite(Date.parse(cursor.time))
          ) {
            throw Error();
          }
          after = [cursor.time, cursor.id];
        } catch {
          throw new BackendHttpError(400, 'INVALID_CURSOR', 'Invalid pagination cursor.');
        }
      }

      if (!normalizedSearch) {
        const rows = await db.query(PUBLISHING_REQUEST_COLLECTION, {
          filters,
          sort: 'updatedAt',
          direction: 'desc',
          after,
          limit: limit + 1,
        });
        const slice = rows.slice(0, limit);
        const last = slice.at(-1);
        const nextCursor =
          rows.length > limit
            ? Buffer.from(JSON.stringify({ scope, id: last.id, time: last.updatedAt })).toString(
                'base64url',
              )
            : null;
        return {
          items: slice.map((doc) => projectForCaller(actor, doc)),
          nextCursor,
          limit,
        };
      }

      // Bounded search scan (strictly capped at MAX_LIST_LIMIT + 1 rows per query)
      const rows = await db.query(PUBLISHING_REQUEST_COLLECTION, {
        filters,
        sort: 'updatedAt',
        direction: 'desc',
        after,
        limit: MAX_LIST_LIMIT + 1,
      });
      const matched = [];
      let cursorAnchor = null;
      let hasMore = false;
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        if (matchesSearchQuery(row, normalizedSearch)) {
          if (matched.length < limit) {
            matched.push(row);
            cursorAnchor = row;
          } else {
            hasMore = true;
            break;
          }
        }
      }
      if (!hasMore && rows.length > MAX_LIST_LIMIT) {
        hasMore = true;
        cursorAnchor = cursorAnchor ?? rows[MAX_LIST_LIMIT - 1];
      }
      const nextCursor =
        hasMore && cursorAnchor
          ? Buffer.from(
              JSON.stringify({ scope, id: cursorAnchor.id, time: cursorAnchor.updatedAt }),
            ).toString('base64url')
          : null;
      return {
        items: matched.map((doc) => projectForCaller(actor, doc)),
        nextCursor,
        limit,
      };
    },

    async updatePublishingRequestDetails(actor, requestId, patch) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      const isStaff = hasCapability(actor, 'publishing_request:review');
      if (!isStaff) {
        assertAuthorized(actor, 'publishing_request:read_own');
      }

      const cleanId = assertValidRequestId(requestId);
      if (!patch || typeof patch !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Edit payload must be a JSON object.');
      }

      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();

        if (!isStaff && !isRequestOwner(actor, current)) {
          throw new BackendHttpError(403, 'FORBIDDEN', 'You can only edit your own publishing request.');
        }

        assertExpectedRevision(current.revision, patch.expectedRevision, 'Publishing request');

        if (current.agreementExecuted) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_IMMUTABLE',
            'Executed agreements are immutable. Open a new revision to change details.',
          );
        }
        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_TERMINAL',
            `Requests in "${current.stage}" stage cannot be edited.`,
          );
        }
        if (!isStaff && !AUTHOR_EDITABLE_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            403,
            'FORBIDDEN',
            'Authors can only edit request details before agreement revision approval.',
          );
        }

        const nextAuthorName =
          patch.authorName !== undefined ? String(patch.authorName).trim() : current.authorName;
        if (!nextAuthorName || nextAuthorName.length > 160) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Author name is required (max 160 chars).');
        }

        const nextBookTitle =
          patch.bookTitle !== undefined ? String(patch.bookTitle).trim() : current.bookTitle;
        if (!nextBookTitle || nextBookTitle.length > 240) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Book title is required (max 240 chars).');
        }

        const nextAuthorPhone =
          patch.authorPhone !== undefined
            ? String(patch.authorPhone).trim().slice(0, 32)
            : current.authorPhone;
        const nextManuscriptSummary =
          patch.manuscriptSummary !== undefined
            ? String(patch.manuscriptSummary).trim().slice(0, 2000)
            : current.manuscriptSummary;
        const nextCustomRequirements =
          patch.customRequirements !== undefined
            ? String(patch.customRequirements).trim().slice(0, 2000)
            : current.customRequirements;
        const nextPenName =
          patch.penName !== undefined
            ? String(patch.penName).trim().slice(0, 120)
            : current.penName;
        const nextBillingAddress =
          patch.billingAddress !== undefined
            ? String(patch.billingAddress).trim().slice(0, 400)
            : current.billingAddress;
        const nextLanguage =
          patch.language !== undefined
            ? String(patch.language).trim().slice(0, 80)
            : current.language;
        const nextGenre =
          patch.genre !== undefined
            ? String(patch.genre).trim().slice(0, 120)
            : current.genre;
        const nextAuthorGovtId =
          patch.authorGovtId !== undefined
            ? String(patch.authorGovtId).trim().slice(0, 60)
            : current.authorGovtId;

        let nextChanges = current.requestedChanges ?? [];
        if (patch.addRequestedChange !== undefined && patch.addRequestedChange !== null) {
          const summary =
            typeof patch.addRequestedChange.summary === 'string'
              ? patch.addRequestedChange.summary.trim()
              : '';
          if (!summary || summary.length > 500) {
            throw new BackendHttpError(
              400,
              'VALIDATION_ERROR',
              'Requested change summary must be 1-500 characters.',
            );
          }
          if (nextChanges.length >= 25) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'At most 25 requested changes allowed.');
          }
          nextChanges = [
            ...nextChanges,
            {
              id: `CHG-${String(nextChanges.length + 1).padStart(2, '0')}`,
              summary,
              requestedBy: isStaff ? 'coordinator' : 'author',
              status: 'pending',
              decisionNote:
                isStaff && typeof patch.addRequestedChange.decisionNote === 'string'
                  ? patch.addRequestedChange.decisionNote.trim().slice(0, 500)
                  : '',
              at: nowIso,
            },
          ];
        }

        const oldKeyPath = buildActiveRequestKeyPath(current.authorEmail, current.bookTitle);
        const newKeyPath = buildActiveRequestKeyPath(current.authorEmail, nextBookTitle);
        const titleChanged = oldKeyPath !== newKeyPath;
        if (titleChanged) {
          const conflictSnap = await tx.get(newKeyPath);
          if (
            conflictSnap.exists &&
            conflictSnap.data()?.active === true &&
            conflictSnap.data()?.requestId !== cleanId
          ) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_ACTIVE_REQUEST',
              'Another active publishing request already exists for this author and book title.',
            );
          }
        }

        const crmPath = isStaff && current.authorId ? `crm_authors/${current.authorId}` : null;
        const crmSnap = crmPath ? await tx.get(crmPath) : null;

        const nextDoc = {
          ...current,
          authorName: nextAuthorName,
          authorPhone: nextAuthorPhone,
          bookTitle: nextBookTitle,
          manuscriptSummary: nextManuscriptSummary,
          customRequirements: nextCustomRequirements,
          ...(nextPenName !== undefined ? { penName: nextPenName } : {}),
          ...(nextBillingAddress !== undefined ? { billingAddress: nextBillingAddress } : {}),
          ...(nextLanguage !== undefined ? { language: nextLanguage } : {}),
          ...(nextGenre !== undefined ? { genre: nextGenre } : {}),
          ...(nextAuthorGovtId !== undefined ? { authorGovtId: nextAuthorGovtId } : {}),
          requestedChanges: nextChanges,
          // Material edits invalidate any unexecuted approval digest
          approvedRevision: null,
          approvedAt: null,
          approvedByUid: null,
          approvedCanonicalSha256: null,
          stage: current.stage === 'approved' ? 'revised_agreement' : current.stage,
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        if (titleChanged) {
          tx.set(oldKeyPath, {
            active: false,
            requestId: cleanId,
            releasedAt: nowIso,
          });
          tx.set(newKeyPath, {
            active: true,
            requestId: cleanId,
            authorEmail: current.authorEmail,
            normalizedBookTitle: normalizeBookTitleKey(nextBookTitle),
            updatedAt: nowIso,
          });
        }

        if (crmPath && crmSnap?.exists) {
          const prevCrm = crmSnap.data();
          tx.set(
            crmPath,
            {
              ...prevCrm,
              name: nextAuthorName,
              ...(nextAuthorPhone ? { phone: nextAuthorPhone, mobileNumber: nextAuthorPhone } : {}),
              ...(nextPenName !== undefined ? { penName: nextPenName } : {}),
              ...(nextBillingAddress ? { address: nextBillingAddress } : {}),
              ...(nextAuthorGovtId ? { panNumber: nextAuthorGovtId } : {}),
              updatedAt: nowIso,
            },
            { merge: true },
          );
        }
        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.details_updated',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousRevision: current.revision,
            nextRevision: nextDoc.revision,
            updatedFields: Object.keys(patch).filter((k) => k !== 'expectedRevision'),
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async updatePublishingRequestReview(actor, requestId, patch) {
      assertAuthorized(actor, 'publishing_request:review');

      const cleanId = assertValidRequestId(requestId);
      if (!patch || typeof patch !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Review patch must be a JSON object.');
      }
      if (patch.followUpDate !== undefined && patch.followUpDate !== null && patch.followUpDate !== '') {
        assertOptionalIsoDate(patch.followUpDate, 'followUpDate');
      }

      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }

        const current = snap.data();
        assertExpectedRevision(current.revision, patch.expectedRevision, 'Publishing request');

        if (current.agreementExecuted) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_IMMUTABLE',
            'Executed agreements are immutable and cannot be modified via review metadata updates.',
          );
        }
        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_TERMINAL',
            `Requests in "${current.stage}" stage cannot be updated.`,
          );
        }

        let nextStage = current.stage;
        if (patch.stage !== undefined && patch.stage !== current.stage) {
          if (!REVIEW_PERMITTED_TARGET_STAGES.has(patch.stage)) {
            throw new BackendHttpError(
              400,
              'INVALID_TRANSITION',
              `Stage "${patch.stage}" cannot be set directly via review metadata update.`,
            );
          }
          const allowed = ALLOWED_STAGE_TRANSITIONS[current.stage] ?? [];
          if (!allowed.includes(patch.stage)) {
            throw new BackendHttpError(
              400,
              'INVALID_TRANSITION',
              `Invalid transition from "${current.stage}" to "${patch.stage}".`,
            );
          }
          nextStage = patch.stage;
        }

        let nextChanges = current.requestedChanges;
        if (Array.isArray(patch.requestedChangeDecisions)) {
          const decisionMap = new Map();
          for (const d of patch.requestedChangeDecisions) {
            if (
              !d ||
              typeof d.changeId !== 'string' ||
              !['pending', 'accepted', 'rejected'].includes(d.status)
            ) {
              throw new BackendHttpError(
                400,
                'VALIDATION_ERROR',
                'Invalid requestedChangeDecisions entry.',
              );
            }
            decisionMap.set(d.changeId, {
              status: d.status,
              decisionNote: typeof d.decisionNote === 'string' ? d.decisionNote.trim().slice(0, 500) : '',
            });
          }
          nextChanges = current.requestedChanges.map((item) => {
            const dec = decisionMap.get(item.id);
            return dec ? { ...item, ...dec } : item;
          });
        }

        // Preserve selectedPlanSnapshot immutably — review updates NEVER alter the original snapshot
        const nextDoc = {
          ...current,
          stage: nextStage,
          coordinatorUid:
            patch.coordinatorUid !== undefined ? patch.coordinatorUid : current.coordinatorUid,
          coordinatorName:
            typeof patch.coordinatorName === 'string' && patch.coordinatorName.trim()
              ? patch.coordinatorName.trim().slice(0, 120)
              : current.coordinatorName,
          followUpDate:
            patch.followUpDate !== undefined
              ? patch.followUpDate || null
              : current.followUpDate,
          internalNotes:
            typeof patch.internalNotes === 'string'
              ? patch.internalNotes.trim().slice(0, 4000)
              : current.internalNotes,
          authorVisibleResponse:
            typeof patch.authorVisibleResponse === 'string'
              ? patch.authorVisibleResponse.trim().slice(0, 4000)
              : current.authorVisibleResponse,
          requestedChanges: nextChanges,
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.review_updated',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousStage: current.stage,
            nextStage,
            previousRevision: current.revision,
            nextRevision: nextDoc.revision,
            updatedFields: Object.keys(patch).filter((k) => k !== 'expectedRevision'),
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async addConsultation(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Consultation payload is required.');
      }

      const channel = typeof input.channel === 'string' ? input.channel.trim() : '';
      if (!VALID_CONSULTATION_CHANNELS.has(channel)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid consultation channel is required.');
      }
      const summary = typeof input.summary === 'string' ? input.summary.trim() : '';
      if (!summary || summary.length > 2000) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Consultation summary is required (max 2000 chars).');
      }
      const followUpDate = assertOptionalIsoDate(input.followUpDate, 'followUpDate');
      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (current.agreementExecuted || TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_LOCKED',
            'Consultations cannot be logged on executed or closed publishing requests.',
          );
        }

        const existingConsultations = Array.isArray(current.consultations)
          ? current.consultations
          : [];
        const entry = {
          id: `CON-${String(existingConsultations.length + 1).padStart(3, '0')}`,
          at: nowIso,
          coordinator:
            typeof input.coordinator === 'string' && input.coordinator.trim()
              ? input.coordinator.trim().slice(0, 120)
              : (current.coordinatorName || actor.email || actor.uid),
          coordinatorUid: actor.uid,
          channel,
          summary,
          followUpDate,
        };

        const nextStage =
          current.stage === 'request_received' || current.stage === 'under_review'
            ? 'consultation'
            : current.stage;

        const nextDoc = {
          ...current,
          stage: nextStage,
          followUpDate: followUpDate ?? current.followUpDate,
          consultations: [entry, ...existingConsultations],
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.consultation_logged',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            consultationId: entry.id,
            channel,
            followUpDate,
            previousStage: current.stage,
            nextStage,
            nextRevision: nextDoc.revision,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async addNegotiationMessage(actor, requestId, input) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      const isStaff = hasCapability(actor, 'publishing_request:review');
      if (!isStaff) {
        assertAuthorized(actor, 'publishing_request:read_own');
      }

      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Message payload is required.');
      }

      const visibility = input.visibility;
      if (visibility !== 'author_visible' && visibility !== 'internal_only') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid message visibility is required.');
      }
      if (!isStaff && visibility === 'internal_only') {
        throw new BackendHttpError(
          403,
          'FORBIDDEN',
          'Internal notes are restricted to authorized publishing staff.',
        );
      }

      const body = typeof input.body === 'string' ? input.body.trim() : '';
      if (!body || body.length > 4000) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Message body is required (max 4000 chars).');
      }

      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();

        if (!isStaff && !isRequestOwner(actor, current)) {
          throw new BackendHttpError(403, 'FORBIDDEN', 'You can only post messages on your own request.');
        }

        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_TERMINAL',
            'Messages cannot be posted to closed or cancelled publishing requests.',
          );
        }

        const existingMessages = Array.isArray(current.messages) ? current.messages : [];
        const entry = {
          id: `MSG-${String(existingMessages.length + 1).padStart(3, '0')}`,
          visibility,
          sender:
            typeof input.sender === 'string' && input.sender.trim()
              ? input.sender.trim().slice(0, 120)
              : isStaff
                ? (current.coordinatorName || actor.email || 'Publishing staff')
                : current.authorName,
          senderUid: actor.uid,
          body,
          at: nowIso,
        };

        const nextDoc = {
          ...current,
          messages: [...existingMessages, entry],
          authorVisibleResponse:
            isStaff && visibility === 'author_visible' ? body : current.authorVisibleResponse,
          internalNotes:
            isStaff && visibility === 'internal_only' ? body : current.internalNotes,
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action:
            visibility === 'internal_only'
              ? 'publishing_request.internal_note_added'
              : 'publishing_request.author_response_added',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            messageId: entry.id,
            visibility,
            nextRevision: nextDoc.revision,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async customizeAgreementTerms(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Agreement customization payload is required.');
      }

      if (!Array.isArray(input.additionalServices) || input.additionalServices.length > 30) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'additionalServices must be an array (max 30 items).',
        );
      }

      const additionalServices = input.additionalServices.map((svc, idx) => {
        const name = typeof svc?.name === 'string' ? svc.name.trim() : '';
        if (!name || name.length > 160) {
          throw new BackendHttpError(
            400,
            'VALIDATION_ERROR',
            `Additional service #${idx + 1} requires a name (max 160 chars).`,
          );
        }
        const pricePaise = assertNonNegativePaise(
          svc.pricePaise,
          `Additional service #${idx + 1} pricePaise`,
        );
        return {
          id:
            typeof svc.id === 'string' && svc.id.trim()
              ? svc.id.trim().slice(0, 40)
              : `SVC-${String(idx + 1).padStart(2, '0')}`,
          name,
          pricePaise,
        };
      });

      const negotiatedDiscountPaise = assertNonNegativePaise(
        input.negotiatedDiscountPaise ?? 0,
        'negotiatedDiscountPaise',
      );

      if (!Number.isSafeInteger(input.includedAuthorCopies) || input.includedAuthorCopies < 0 || input.includedAuthorCopies > 10_000) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'includedAuthorCopies must be a non-negative integer.',
        );
      }

      const customizedDeliverables = Array.isArray(input.customizedDeliverables)
        ? input.customizedDeliverables
            .map((d) => (typeof d === 'string' ? d.trim() : ''))
            .filter(Boolean)
            .slice(0, 40)
        : [];
      if (customizedDeliverables.length === 0) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'At least one customized deliverable is required.',
        );
      }

      const royaltyTerms = typeof input.royaltyTerms === 'string' ? input.royaltyTerms.trim() : '';
      const publishingTimeline =
        typeof input.publishingTimeline === 'string' ? input.publishingTimeline.trim() : '';
      if (!royaltyTerms || royaltyTerms.length > 300) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Royalty terms are required.');
      }
      if (!publishingTimeline || publishingTimeline.length > 200) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Publishing timeline is required.');
      }

      const rawSchedule = input.flexiblePaymentSchedule;
      if (!rawSchedule || typeof rawSchedule !== 'object' || !VALID_PAYMENT_MODES.has(rawSchedule.mode)) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'Valid flexiblePaymentSchedule mode (full, advance, installments, milestone) is required.',
        );
      }
      const scheduleSummary = typeof rawSchedule.summary === 'string' ? rawSchedule.summary.trim() : '';
      if (!scheduleSummary || scheduleSummary.length > 500) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Payment schedule summary is required.');
      }
      const rawInstallments = Array.isArray(rawSchedule.installments) ? rawSchedule.installments : [];
      if (rawInstallments.length > 24) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'At most 24 payment installments are allowed.');
      }
      const installments = rawInstallments.map((row, idx) => {
        const label = typeof row?.label === 'string' ? row.label.trim() : '';
        if (!label || label.length > 120) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', `Installment #${idx + 1} label is required.`);
        }
        const amountPaise = assertNonNegativePaise(row.amountPaise, `Installment #${idx + 1} amountPaise`);
        if (amountPaise <= 0) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', `Installment #${idx + 1} amountPaise must be > 0.`);
        }
        return {
          id:
            typeof row.id === 'string' && row.id.trim()
              ? row.id.trim().slice(0, 40)
              : `INST-${String(idx + 1).padStart(2, '0')}`,
          label,
          amountPaise,
          dueDate: assertOptionalIsoDate(row.dueDate, `Installment #${idx + 1} dueDate`),
          trigger: typeof row.trigger === 'string' ? row.trigger.trim().slice(0, 160) : '',
        };
      });

      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (current.agreementExecuted) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_IMMUTABLE',
            'Executed agreements are immutable. Open a new revision before customizing terms.',
          );
        }
        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_TERMINAL',
            `Requests in "${current.stage}" stage cannot be customized.`,
          );
        }

        const basePricePaise = current.selectedPlanSnapshot.basePricePaise;
        const addOnsPaise = additionalServices.reduce((sum, s) => sum + s.pricePaise, 0);
        const grossPaise = basePricePaise + addOnsPaise;
        if (negotiatedDiscountPaise > grossPaise) {
          throw new BackendHttpError(
            400,
            'VALIDATION_ERROR',
            'Negotiated discount cannot exceed base plan plus additional services.',
          );
        }
        const agreedTotalPaise = grossPaise - negotiatedDiscountPaise;
        if (
          (current.selectedPlanSnapshot?.planId === INTERNAL_TEST_PLAN_ID ||
            current.selectedPlanSnapshot?.planId === PUBLIC_ZERO_TEST_PLAN_ID ||
            current.promotion?.test) &&
          agreedTotalPaise !== 0
        ) {
          throw new BackendHttpError(
            400,
            'VALIDATION_ERROR',
            'Test Plan agreements must remain ₹0 and cannot include billable charges.',
          );
        }

        if (installments.length > 0) {
          const sumInstallmentsPaise = installments.reduce((sum, r) => sum + r.amountPaise, 0);
          if (sumInstallmentsPaise !== agreedTotalPaise) {
            throw new BackendHttpError(
              400,
              'VALIDATION_ERROR',
              `Payment schedule installments (${sumInstallmentsPaise} paise) must equal agreed total (${agreedTotalPaise} paise).`,
            );
          }
        }

        const actorName =
          typeof input.actorName === 'string' && input.actorName.trim()
            ? input.actorName.trim().slice(0, 120)
            : (current.coordinatorName || actor.email || actor.uid);

        const nextTerms = {
          standardTermsRef:
            typeof input.standardTermsRef === 'string' && input.standardTermsRef.trim()
              ? input.standardTermsRef.trim().slice(0, 160)
              : (current.standardTermsRef || DEFAULT_STANDARD_TERMS_REF),
          additionalServices,
          negotiatedDiscountPaise,
          customizedDeliverables,
          includedAuthorCopies: input.includedAuthorCopies,
          royaltyTerms,
          publishingTimeline,
          specialConditions:
            typeof input.specialConditions === 'string'
              ? input.specialConditions.trim().slice(0, 2000)
              : '',
          flexiblePaymentSchedule: {
            mode: rawSchedule.mode,
            summary: scheduleSummary,
            installments,
          },
          agreedTotalPaise,
          currency: 'INR',
          updatedAt: nowIso,
          updatedByUid: actor.uid,
          updatedByName: actorName,
        };

        const nextRevision = current.revision + 1;
        const existingRevisions = Array.isArray(current.agreementRevisions)
          ? current.agreementRevisions
          : [];
        const revisionSummary =
          typeof input.revisionSummary === 'string' && input.revisionSummary.trim()
            ? input.revisionSummary.trim().slice(0, 400)
            : 'Updated customized agreement terms and payment schedule.';

        checkTestTerms(current.selectedPlanSnapshot,nextTerms);
        const nextDoc = {
          ...current,
          // selectedPlanSnapshot is strictly preserved without modification
          standardTermsRef: nextTerms.standardTermsRef,
          agreementTerms: nextTerms,
          agreedTotalPaise,
          stage: 'revised_agreement',
          approvedRevision: null,
          approvedAt: null,
          approvedByUid: null,
          approvedCanonicalSha256: null,
          approvedLegalText: null,
          approvedExecutionMode: null,
          approvedSignatureOrder: null,
          signingWindowExpiresAt: null,
          authorAgreementReview: null,
          firstPartyPublisherSignature: null,
          firstPartyAuthorSignature: null,
          agreementRevisions: [
            ...existingRevisions,
            {
              revision: nextRevision,
              at: nowIso,
              actorUid: actor.uid,
              actorName,
              summary: revisionSummary,
              stage: 'revised_agreement',
              agreedTotalPaise,
              approved: false,
              approvedCanonicalSha256: null,
              terms: structuredClone(nextTerms),
            },
          ],
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.agreement_customized',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousRevision: current.revision,
            nextRevision,
            basePricePaise,
            addOnsPaise,
            negotiatedDiscountPaise,
            agreedTotalPaise,
            paymentScheduleMode: rawSchedule.mode,
            installmentCount: installments.length,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async approveAgreementRevision(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Approval payload is required.');
      }

      const sendForSignature = Boolean(input.sendForSignature);
      const rawLegalText = typeof input.legalText === 'string' ? input.legalText.trim() : '';
      if (sendForSignature && (rawLegalText.length < 40 || rawLegalText.length > 100_000)) {
        throw new BackendHttpError(
          400,
          'LEGAL_DOCUMENT_REQUIRED',
          'Full legal agreement text (40–100,000 characters) is required before sending for signature.',
        );
      }

      const requestedMode =
        input.executionMode ??
        (input.publisherSignature ? 'first_party' : 'external');
      if (requestedMode !== 'first_party' && requestedMode !== 'external') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid agreement execution mode.');
      }
      if (requestedMode === 'first_party' && firstPartySigningEnabled !== true) {
        throw new BackendHttpError(
          503,
          'FIRST_PARTY_SIGNING_DISABLED',
          'First-party electronic signing is not enabled on this server.',
        );
      }

      let publisherSigInput = null;
      if (input.publisherSignature !== undefined && input.publisherSignature !== null) {
        if (requestedMode !== 'first_party' || !sendForSignature) {
          throw new BackendHttpError(
            400,
            'VALIDATION_ERROR',
            'Publisher-first signature requires first_party execution mode with sendForSignature.',
          );
        }
        if (
          input.publisherSignature.consent !== true ||
          input.publisherSignature.consentVersion !== '1.0.0'
        ) {
          throw new BackendHttpError(
            400,
            'CONSENT_REQUIRED',
            'Explicit publisher authorization consent is required.',
          );
        }
        const typedName = typedSignatureName(input.publisherSignature.typedName);
        const appearance = validateSignatureAppearance(input.publisherSignature.appearance);
        publisherSigInput = { typedName, appearance };
      }

      const signingWindowDays =
        input.signingWindowDays === undefined || input.signingWindowDays === null
          ? 14
          : Number(input.signingWindowDays);
      if (!Number.isSafeInteger(signingWindowDays) || signingWindowDays < 1 || signingWindowDays > 90) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'signingWindowDays must be 1–90.');
      }

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (current.agreementExecuted) {
          throw new BackendHttpError(409, 'AGREEMENT_IMMUTABLE', 'Agreement is already executed.');
        }

        checkTestTerms(current.selectedPlanSnapshot,current.agreementTerms,rawLegalText);
        const currentDraftVersion = current.legalDraft?.version ?? 0;
        if (input.expectedDraftVersion !== undefined) {
          if (input.expectedDraftVersion !== currentDraftVersion) {
            throw new BackendHttpError(
              409,
              'DRAFT_CONFLICT',
              'Legal draft changed concurrently. Reload before approving.',
            );
          }
        }
        if (
          publisherSigInput &&
          current.legalDraft &&
          typeof current.legalDraft.text === 'string' &&
          current.legalDraft.text.trim() !== rawLegalText
        ) {
          throw new BackendHttpError(
            409,
            'DRAFT_CONFLICT',
            'Save the latest legal draft before signing and sharing.',
          );
        }

        const targetStage = sendForSignature ? 'awaiting_signature' : 'approved';
        const allowed = ALLOWED_STAGE_TRANSITIONS[current.stage] ?? [];
        if (!allowed.includes(targetStage)) {
          throw new BackendHttpError(
            400,
            'INVALID_TRANSITION',
            `Cannot move from "${current.stage}" to "${targetStage}". Complete review/consultation or agreement revision first.`,
          );
        }

        const nextRevision = current.revision + 1;
        const terms = ensureAgreementTerms(current);
        const actorName =
          typeof input.actorName === 'string' && input.actorName.trim()
            ? input.actorName.trim().slice(0, 120)
            : (current.coordinatorName || actor.email || actor.uid);

        const approvedLegalText = rawLegalText || current.approvedLegalText || null;
        const approvedExecutionMode = sendForSignature ? requestedMode : null;
        const approvedSignatureOrder = publisherSigInput ? 'publisher_first' : null;
        const signingWindowExpiresAt = sendForSignature
          ? new Date(Date.parse(nowIso) + signingWindowDays * 86_400_000).toISOString()
          : null;

        const materialDoc = {
          ...current,
          agreementTerms: terms,
          approvedLegalText,
          approvedExecutionMode,
          approvedSignatureOrder,
          revision: nextRevision,
        };
        const approvedCanonicalSha256 = computeServerCanonicalAgreementSha256(materialDoc, {
          approvedRevision: nextRevision,
        });

        const firstPartyPublisherSignature = publisherSigInput
          ? {
              ...consentEvidence(
                actor,
                publisherSigInput.typedName,
                nowIso,
                { approvedRevision: nextRevision, approvedCanonicalSha256 },
                'publisher',
                publisherSigInput.appearance,
              ),
              consentText: PUBLISHER_FIRST_CONSENT,
            }
          : null;

        const existingRevisions = Array.isArray(current.agreementRevisions)
          ? current.agreementRevisions
          : [];
        const summary =
          typeof input.approvalNote === 'string' && input.approvalNote.trim()
            ? input.approvalNote.trim().slice(0, 400)
            : publisherSigInput
              ? 'Publisher signed and shared agreement revision for author review.'
              : sendForSignature
                ? 'Approved agreement revision and dispatched for canonical signature.'
                : 'Approved revised agreement terms.';

        const nextDoc = {
          ...current,
          agreementTerms: terms,
          stage: targetStage,
          approvedRevision: nextRevision,
          approvedAt: nowIso,
          approvedByUid: actor.uid,
          approvedCanonicalSha256,
          approvedLegalText,
          approvedExecutionMode,
          approvedSignatureOrder,
          signingWindowExpiresAt,
          authorAgreementReview: null,
          firstPartyAuthorSignature: null,
          firstPartyPublisherSignature,
          agreementRevisions: [
            ...existingRevisions,
            {
              revision: nextRevision,
              at: nowIso,
              actorUid: actor.uid,
              actorName,
              summary,
              stage: targetStage,
              agreedTotalPaise: current.agreedTotalPaise,
              approved: true,
              approvedCanonicalSha256,
              approvedLegalText,
              approvedExecutionMode,
              planAtRevision: {
                planId: current.selectedPlanSnapshot.planId,
                planName: current.selectedPlanSnapshot.planName,
                version: String(current.selectedPlanSnapshot.version ?? '1'),
                basePricePaise: current.selectedPlanSnapshot.basePricePaise,
              },
              selectedPlanSnapshot: structuredClone(current.selectedPlanSnapshot),
              terms: structuredClone(terms),
            },
          ],
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: publisherSigInput
            ? 'publishing_request.publisher_signed_and_shared'
            : sendForSignature
              ? 'publishing_request.sent_for_signature'
              : 'publishing_request.agreement_approved',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousStage: current.stage,
            nextStage: targetStage,
            approvedRevision: nextRevision,
            approvedCanonicalSha256,
            approvedExecutionMode,
            approvedSignatureOrder,
            agreedTotalPaise: current.agreedTotalPaise,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async openNewAgreementRevision(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
      if (reason.length < 5 || reason.length > 500) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'A revision reason (5-500 characters) is required.',
        );
      }

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (
          current.agreementExecuted &&
          current.executionMethod === 'first_party_electronic_acceptance'
        ) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_IMMUTABLE',
            'Executed first-party agreements are permanently immutable.',
          );
        }
        if (hasPendingClauseProposals(current)) {
          throw new BackendHttpError(
            409,
            'CLAUSE_PROPOSALS_PENDING',
            'Resolve all pending author clause proposals before opening a new revision.',
          );
        }
        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_TERMINAL',
            `Cannot open a new revision for a "${current.stage}" request.`,
          );
        }

        const nextRevision = current.revision + 1;
        const terms = ensureAgreementTerms(current);
        const actorName =
          typeof input.actorName === 'string' && input.actorName.trim()
            ? input.actorName.trim().slice(0, 120)
            : (current.coordinatorName || actor.email || actor.uid);

        const existingRevisions = Array.isArray(current.agreementRevisions)
          ? current.agreementRevisions
          : [];

        // Preserve historicalExecutedSnapshots & execution archives immutably; clear active approval/signatures
        const nextDoc = {
          ...current,
          stage: 'revised_agreement',
          approvedRevision: null,
          approvedAt: null,
          approvedByUid: null,
          approvedCanonicalSha256: null,
          approvedLegalText: null,
          approvedExecutionMode: null,
          approvedSignatureOrder: null,
          signingWindowExpiresAt: null,
          authorAgreementReview: null,
          firstPartyPublisherSignature: null,
          firstPartyAuthorSignature: null,
          agreementExecuted: false,
          agreementExecutedAt: null,
          executedAgreementRef: null,
          canonicalAgreementSha256: null,
          executionVerificationId: null,
          paymentReady: false,
          agreementRevisions: [
            ...existingRevisions,
            {
              revision: nextRevision,
              at: nowIso,
              actorUid: actor.uid,
              actorName,
              summary: `Opened new revision: ${reason}`,
              stage: 'revised_agreement',
              agreedTotalPaise: current.agreedTotalPaise,
              approved: false,
              approvedCanonicalSha256: null,
              terms: structuredClone(terms),
            },
          ],
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.new_revision_opened',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousStage: current.stage,
            wasExecuted: current.agreementExecuted,
            preservedExecutedCount: (current.historicalExecutedSnapshots ?? []).length,
            reason,
            nextRevision,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async verifyAgreementExecution(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Execution verification input is required.');
      }

      const nowIso = getNowIso();

      // First read current state & validate lifecycle before consulting trusted external verifier
      const preSnap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`);
      if (!preSnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
      }
      const preDoc = preSnap.data();
      assertExpectedRevision(preDoc.revision, input.expectedRevision, 'Publishing request');

      if (preDoc.agreementExecuted) {
        throw new BackendHttpError(409, 'ALREADY_EXECUTED', 'Agreement execution is already verified.');
      }
      if (preDoc.stage !== 'awaiting_signature') {
        throw new BackendHttpError(
          400,
          'INVALID_TRANSITION',
          `Agreement execution can only be verified from "awaiting_signature" (current: "${preDoc.stage}").`,
        );
      }
      if (preDoc.approvedExecutionMode === 'first_party') {
        throw new BackendHttpError(
          409,
          'SIGNING_MODE_MISMATCH',
          'First-party electronic agreements must complete via first-party signing, not external verification.',
        );
      }
      assertCurrentApproval(preDoc, nowIso);
      if (
        preDoc.authorAgreementReview?.decision === 'changes_requested' ||
        hasPendingClauseProposals(preDoc)
      ) {
        throw new BackendHttpError(
          409,
          'AUTHOR_CHANGES_PENDING',
          'Author requested changes on this revision. Resolve changes and re-approve before execution.',
        );
      }

      // Fail-closed trusted Main 30 canonical signature verification boundary
      const verified = await verifyCanonicalAgreementExecution({
        doc: preDoc,
        proof: input,
        signatureVerifier,
      });

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (current.agreementExecuted || current.stage !== 'awaiting_signature') {
          throw new BackendHttpError(409, 'REVISION_CONFLICT', 'Agreement state changed concurrently.');
        }
        assertCurrentApproval(current, nowIso);

        const terms = ensureAgreementTerms(current);
        const actorName =
          typeof input.actorName === 'string' && input.actorName.trim()
            ? input.actorName.trim().slice(0, 120)
            : (current.coordinatorName || actor.email || actor.uid);

        const approvedPayload = buildServerCanonicalAgreementPayload(current, {
          approvedRevision: current.approvedRevision,
        });
        const archiveId = archiveDocIdFor(cleanId, current.approvedRevision);
        const archiveDoc = {
          id: archiveId,
          agreementId: cleanId,
          authorId: current.authorId ?? null,
          authorUid: current.authorUid ?? null,
          revision: current.approvedRevision,
          approvedCanonicalSha256: current.approvedCanonicalSha256,
          canonicalAgreementSha256: verified.canonicalAgreementSha256,
          executedAgreementRef: verified.executedAgreementRef,
          serverVerificationId: verified.serverVerificationId,
          executedAt: verified.verifiedAt,
          agreedAmountPaise: current.agreedTotalPaise,
          currency: 'INR',
          verifiedSignatureStatus: 'authoritative_verified',
          executionMethod: 'external',
          artifactStatus: 'signed_pdf_not_archived',
          artifact: null,
          approvedPayload,
          createdAt: nowIso,
          createdByUid: actor.uid,
        };

        const executedRecord = {
          revision: current.approvedRevision,
          executedAt: verified.verifiedAt,
          actorUid: actor.uid,
          actorName,
          executedAgreementRef: verified.executedAgreementRef,
          approvedCanonicalSha256: current.approvedCanonicalSha256,
          canonicalAgreementSha256: verified.canonicalAgreementSha256,
          serverVerificationId: verified.serverVerificationId,
          accountId: verified.accountId,
          purchaseIntentId: verified.purchaseIntentId,
          agreedAmountPaise: current.agreedTotalPaise,
          currency: 'INR',
          verifiedSignatureStatus: 'authoritative_verified',
          approvedPayload,
          executionArchiveId: archiveId,
          terms: structuredClone(terms),
        };

        const existingExecuted = Array.isArray(current.historicalExecutedSnapshots)
          ? current.historicalExecutedSnapshots
          : [];

        const nextDoc = {
          ...current,
          stage: 'verified_execution',
          agreementExecuted: true,
          agreementExecutedAt: verified.verifiedAt,
          executedAgreementRef: verified.executedAgreementRef,
          canonicalAgreementSha256: verified.canonicalAgreementSha256,
          executionVerificationId: verified.serverVerificationId,
          executionArchiveId: archiveId,
          paymentReady: true,
          historicalExecutedSnapshots: [...existingExecuted, executedRecord],
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        if (current.authorId) {
          await activateCanonicalAuthorProfileInTransaction(tx, {
            authorId: current.authorId,
            agreementId: verified.executedAgreementRef ?? cleanId,
            agreementDetails: {
              fullName: current.authorName,
              penName: current.penName,
              email: current.authorEmail,
              phone: current.authorPhone,
              projectId: current.projectId ?? null,
            },
            actor,
            atIso: nowIso,
          });
        }

        tx.create(`${AGREEMENT_EXECUTION_ARCHIVE_COLLECTION}/${archiveId}`, archiveDoc);
        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.execution_verified',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            executedAgreementRef: verified.executedAgreementRef,
            serverVerificationId: verified.serverVerificationId,
            canonicalAgreementSha256: verified.canonicalAgreementSha256,
            executionArchiveId: archiveId,
            agreedAmountPaise: current.agreedTotalPaise,
            nextRevision: nextDoc.revision,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async proceedToAgreedPayment(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Payment readiness payload is required.');
      }

      const preSnap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`);
      if (!preSnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
      }
      const preDoc = preSnap.data();
      assertExpectedRevision(preDoc.revision, input.expectedRevision, 'Publishing request');

      if (
        !preDoc.agreementExecuted ||
        !preDoc.executedAgreementRef ||
        !preDoc.canonicalAgreementSha256 ||
        (preDoc.stage !== 'verified_execution' && preDoc.stage !== 'signed')
      ) {
        throw new BackendHttpError(
          400,
          'INVALID_TRANSITION',
          'Verified canonical agreement execution is required before moving to awaiting payment.',
        );
      }

      if (
        !paymentProvider ||
        paymentProvider.configured !== true ||
        typeof paymentProvider.assertReadyForPayment !== 'function'
      ) {
        throw new BackendHttpError(
          503,
          'PAYMENT_PROVIDER_NOT_CONFIGURED',
          'Payment collection is not configured for this agreement.',
        );
      }

      const providerStatus = await paymentProvider.assertReadyForPayment({
        requestId: cleanId,
        agreedTotalPaise: preDoc.agreedTotalPaise,
        currency: 'INR',
        executedAgreementRef: preDoc.executedAgreementRef,
      });

      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (!current.agreementExecuted || (current.stage !== 'verified_execution' && current.stage !== 'signed')) {
          throw new BackendHttpError(409, 'REVISION_CONFLICT', 'Agreement state changed concurrently.');
        }

        const nextDoc = {
          ...current,
          stage: 'awaiting_payment',
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.awaiting_payment',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            paymentProvider: providerStatus.provider,
            agreedTotalPaise: current.agreedTotalPaise,
            executedAgreementRef: current.executedAgreementRef,
            nextRevision: nextDoc.revision,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async cancelOrRejectPublishingRequest(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Cancel/reject payload is required.');
      }

      const action = input.action;
      if (action !== 'cancel' && action !== 'reject') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Action must be "cancel" or "reject".');
      }
      const targetStage = action === 'cancel' ? 'cancelled' : 'rejected';
      const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
      if (reason.length < 3 || reason.length > 500) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'A reason (3-500 characters) is required.');
      }

      const nowIso = clock();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        const allowed = ALLOWED_STAGE_TRANSITIONS[current.stage] ?? [];
        if (!allowed.includes(targetStage)) {
          throw new BackendHttpError(
            400,
            'INVALID_TRANSITION',
            `Cannot ${action} publishing request from "${current.stage}" stage.`,
          );
        }

        const activeKeyPath = buildActiveRequestKeyPath(current.authorEmail, current.bookTitle);
        const nextDoc = {
          ...current,
          stage: targetStage,
          paymentReady: false,
          cancellationReason: action === 'cancel' ? reason : current.cancellationReason ?? null,
          rejectionReason: action === 'reject' ? reason : current.rejectionReason ?? null,
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        tx.set(activeKeyPath, {
          active: false,
          requestId: cleanId,
          releasedAt: nowIso,
        });
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: action === 'cancel' ? 'publishing_request.cancelled' : 'publishing_request.rejected',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousStage: current.stage,
            nextStage: targetStage,
            reason,
            nextRevision: nextDoc.revision,
          },
        });

        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async returnRequestToAuthor(actor, requestId, input = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      const note = typeof input?.note === 'string' ? input.note.trim() : '';
      if (note.length < 5 || note.length > 1500) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'Please include a clear suggestion (5–1500 characters) before sending back to the author.',
        );
      }

      const nowIso = getNowIso();
      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (
          current.agreementExecuted === true ||
          [
            'cancelled',
            'rejected',
            'verified_execution',
            'signed',
            'awaiting_payment',
            'author_activation',
          ].includes(current.stage)
        ) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_LOCKED',
            'This request can no longer be returned to the author for changes.',
          );
        }

        const actorName =
          typeof input.actorName === 'string' && input.actorName.trim()
            ? input.actorName.trim().slice(0, 120)
            : actor.email || 'Publishing team';
        const nextRevision = current.revision + 1;
        const existingThread = Array.isArray(current.agreementCustomizationThread)
          ? current.agreementCustomizationThread
          : [];
        const comment = {
          id: `CMT-AGR-${String(existingThread.length + 1).padStart(3, '0')}`,
          thread: 'agreement',
          authorRole: 'publisher',
          authorUid: actor.uid,
          authorName: actorName,
          body: note,
          kind: 'return_for_changes',
          channel: 'Admin',
          revision: nextRevision,
          at: nowIso,
        };

        const nextDoc = {
          ...current,
          stage: 'under_review',
          approvedRevision: null,
          approvedAt: null,
          approvedByUid: null,
          approvedCanonicalSha256: null,
          returnedToAuthor: {
            note,
            at: nowIso,
            byUid: actor.uid,
            byName: actorName,
            revision: nextRevision,
            resolvedAt: null,
          },
          agreementCustomizationThread: [...existingThread, comment],
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.returned_to_author',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousStage: current.stage,
            nextStage: 'under_review',
            nextRevision,
          },
        });
        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async resubmitReturnedRequest(actor, requestId, input = {}) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      if (actor.emailVerified !== true) {
        throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address first.');
      }
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Resubmission payload is required.');
      }

      const nowIso = getNowIso();
      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        let isAuthorizedOwner = current.authorUid === actor.uid;
        if (!isAuthorizedOwner) {
          const accountSnap = await tx.get(`author_accounts/${actor.uid}`);
          const account = accountSnap.exists ? accountSnap.data() : null;
          isAuthorizedOwner = Boolean(
            account &&
              account.firebaseUid === actor.uid &&
              ['linked', 'active'].includes(account.status) &&
              ['invitation_acceptance', 'authenticated_holder_link'].includes(account.identityProofMethod) &&
              account.identityVerifiedAt &&
              Array.isArray(account.linkedPublishingRequestIds) &&
              account.linkedPublishingRequestIds.includes(cleanId),
          );
        }
        if (!isAuthorizedOwner) {
          throw new BackendHttpError(403, 'FORBIDDEN', 'You can only update your own publishing request.');
        }
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (
          current.agreementExecuted === true ||
          !current.returnedToAuthor ||
          Boolean(current.returnedToAuthor.resolvedAt)
        ) {
          throw new BackendHttpError(
            409,
            'CONFLICT',
            'This request is not awaiting author updates.',
          );
        }

        const existingCrmAuthor = await resolveExistingCrmAuthorForActor((p) => tx.get(p), actor);

        let nextAuthorName = current.authorName;
        if (existingCrmAuthor) {
          nextAuthorName = existingCrmAuthor.name;
        } else if (input.authorName !== undefined) {
          const cleanedName = typeof input.authorName === 'string' ? input.authorName.trim() : '';
          if (!cleanedName || cleanedName.length > 160) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Author name must be 1–160 characters.');
          }
          nextAuthorName = cleanedName;
        }

        let nextBookTitle = current.bookTitle;
        if (input.bookTitle !== undefined) {
          const cleanedTitle = typeof input.bookTitle === 'string' ? input.bookTitle.trim() : '';
          if (!cleanedTitle || cleanedTitle.length > 240) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Book title must be 1–240 characters.');
          }
          nextBookTitle = cleanedTitle;
        }

        let nextAuthorPhone = current.authorPhone ?? '';
        if (input.authorPhone !== undefined) {
          const cleanedPhone = typeof input.authorPhone === 'string' ? input.authorPhone.trim() : '';
          const digits = cleanedPhone.replace(/\D/g, '');
          if (cleanedPhone && (digits.length < 10 || digits.length > 15 || !/^\+?[0-9 ()-]{10,24}$/.test(cleanedPhone))) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Enter a valid mobile number (10–15 digits).');
          }
          nextAuthorPhone = cleanedPhone.slice(0, 32);
        }

        let nextRequirements = current.customRequirements ?? '';
        if (input.customRequirements !== undefined) {
          nextRequirements =
            typeof input.customRequirements === 'string'
              ? input.customRequirements.trim().slice(0, 2000)
              : '';
        }

        const oldKeyPath = buildActiveRequestKeyPath(current.authorEmail, current.bookTitle);
        const newKeyPath = buildActiveRequestKeyPath(current.authorEmail, nextBookTitle);
        const titleChanged = oldKeyPath !== newKeyPath;
        if (titleChanged) {
          const conflictSnap = await tx.get(newKeyPath);
          if (
            conflictSnap.exists &&
            conflictSnap.data()?.active === true &&
            conflictSnap.data()?.requestId !== cleanId
          ) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_ACTIVE_REQUEST',
              'Another active publishing request already exists for this author and book title.',
            );
          }
        }

        const nextRevision = current.revision + 1;
        const existingThread = Array.isArray(current.agreementCustomizationThread)
          ? current.agreementCustomizationThread
          : [];
        const authorReply = typeof input.authorReply === 'string' ? input.authorReply.trim().slice(0, 1500) : '';
        const nextThread = authorReply
          ? [
              ...existingThread,
              {
                id: `CMT-AGR-${String(existingThread.length + 1).padStart(3, '0')}`,
                thread: 'agreement',
                authorRole: 'author',
                authorUid: actor.uid,
                authorName: nextAuthorName,
                body: authorReply,
                kind: 'resubmission_reply',
                channel: 'Portal',
                revision: nextRevision,
                at: nowIso,
              },
            ]
          : existingThread;

        const nextDoc = {
          ...current,
          ...(existingCrmAuthor ? { authorId: existingCrmAuthor.authorId } : {}),
          authorName: nextAuthorName,
          authorPhone: nextAuthorPhone,
          bookTitle: nextBookTitle,
          customRequirements: nextRequirements,
          ...(current.agreementTerms
            ? {
                agreementTerms: {
                  ...current.agreementTerms,
                  authorLegalName: nextAuthorName,
                },
              }
            : {}),
          returnedToAuthor: {
            ...current.returnedToAuthor,
            resolvedAt: nowIso,
            resolvedRevision: nextRevision,
          },
          agreementCustomizationThread: nextThread,
          stage: 'request_received',
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        if (titleChanged) {
          tx.set(oldKeyPath, {
            active: false,
            requestId: cleanId,
            releasedAt: nowIso,
          });
          tx.set(newKeyPath, {
            active: true,
            requestId: cleanId,
            authorEmail: current.authorEmail,
            normalizedBookTitle: normalizeBookTitleKey(nextBookTitle),
            updatedAt: nowIso,
          });
        }

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.author_resubmitted',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousStage: current.stage,
            nextStage: 'request_received',
            nextRevision,
            identityLocked: Boolean(existingCrmAuthor),
          },
        });
        return nextDoc;
      });

      return {
        id: updated.id,
        bookTitle: updated.bookTitle,
        authorName: updated.authorName,
        revision: updated.revision,
        stage: updated.stage,
      };
    },

    async listPublishingRequestAuditEvents(actor, requestId) {
      assertAuthorized(actor, 'audit:read');
      const cleanId = assertValidRequestId(requestId);
      return db.query(PUBLISHING_REQUEST_AUDIT_COLLECTION, {
        filters: { entityId: cleanId },
        sort: 'occurredAt',
        direction: 'desc',
        limit: 50,
      });
    },

    async getInternalTestPlanConfig(actor) {
      assertAuthorized(actor, 'author_account:manage');
      const config = await readInternalTestPlanConfig(db, {
        env: internalTestPlan?.env ?? process.env,
        runtimeOptions: internalTestPlan,
      });
      return {
        planId: INTERNAL_TEST_PLAN_ID,
        planName: INTERNAL_TEST_PLAN_ENTRY.planName,
        basePricePaise: INTERNAL_TEST_PLAN_ENTRY.basePricePaise,
        currency: INTERNAL_TEST_PLAN_ENTRY.currency,
        ...config,
      };
    },

    async updateInternalTestPlanConfig(actor, input) {
      const config = await updateInternalTestPlanConfig(db, actor, input, {
        env: internalTestPlan?.env ?? process.env,
        runtimeOptions: internalTestPlan,
        clock: getNowIso,
      });
      return {
        planId: INTERNAL_TEST_PLAN_ID,
        planName: INTERNAL_TEST_PLAN_ENTRY.planName,
        basePricePaise: INTERNAL_TEST_PLAN_ENTRY.basePricePaise,
        currency: INTERNAL_TEST_PLAN_ENTRY.currency,
        ...config,
      };
    },

    async promotions(actor,input) {
      const {catalog}=await resolveEffectivePlanCatalog(actor);
      return managePromotions(db,actor,catalog,internalTestPlan,getNowIso(),input);
    },

    async quotePromotion(actor,input) {
      const {catalog}=await resolveEffectivePlanCatalog(actor);
      return db.runTransaction(tx=>pricePromotion(tx,actor,catalog,input??{},getNowIso(),internalTestPlan.promoActivation===true));
    },

    async listWebsitePublishingPlans(actor) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      if (actor.emailVerified !== true) {
        throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address first.');
      }
      const { catalog } = await resolveEffectivePlanCatalog(actor);
      if (Object.keys(catalog).length === 0) {
        throw new BackendHttpError(
          503,
          'PLAN_CATALOG_UNAVAILABLE',
          'Authoritative publishing plan catalog is unavailable.',
        );
      }
      let agreementTemplate;
      try {
        if (typeof db?.getDoc === 'function') {
          const settingsSnap = await db.getDoc('agreement_settings/default');
          const raw = settingsSnap?.exists
            ? (typeof settingsSnap.data === 'function' ? settingsSnap.data() : settingsSnap.data)
            : null;
          if (raw && typeof raw === 'object') {
            const sections = Array.isArray(raw.defaultTermsSections)
              ? raw.defaultTermsSections
                  .filter((c) => c && typeof c === 'object' && typeof c.body === 'string' && c.body.trim())
                  .slice(0, 30)
                  .map((c, idx) => ({
                    id: typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 40) : `clause-${idx + 1}`,
                    heading: typeof c.heading === 'string' ? c.heading.trim().slice(0, 160) : '',
                    body: c.body.trim().slice(0, 1600),
                  }))
              : [];
            if (sections.length > 0 || (typeof raw.publisherName === 'string' && raw.publisherName.trim())) {
              const version =
                typeof raw.defaultTermsVersion === 'number' &&
                Number.isSafeInteger(raw.defaultTermsVersion) &&
                raw.defaultTermsVersion > 0
                  ? raw.defaultTermsVersion
                  : 1;
              agreementTemplate = {
                publisherName:
                  typeof raw.publisherName === 'string' && raw.publisherName.trim()
                    ? raw.publisherName.trim().slice(0, 120)
                    : 'Astralink Publishing',
                ...(typeof raw.registeredAddress === 'string' && raw.registeredAddress.trim()
                  ? { registeredAddress: raw.registeredAddress.trim().slice(0, 300) }
                  : {}),
                ...(typeof raw.gstin === 'string' && raw.gstin.trim()
                  ? { gstin: raw.gstin.trim().slice(0, 20) }
                  : {}),
                ...(typeof raw.publisherEmail === 'string' && raw.publisherEmail.trim()
                  ? { publisherEmail: raw.publisherEmail.trim().slice(0, 120) }
                  : {}),
                ...(typeof raw.publisherPhone === 'string' && raw.publisherPhone.trim()
                  ? { publisherPhone: raw.publisherPhone.trim().slice(0, 40) }
                  : {}),
                ...(typeof raw.publisherWebsite === 'string' && raw.publisherWebsite.trim()
                  ? { publisherWebsite: raw.publisherWebsite.trim().slice(0, 120) }
                  : {}),
                ...(typeof raw.jurisdiction === 'string' && raw.jurisdiction.trim()
                  ? { jurisdiction: raw.jurisdiction.trim().slice(0, 120) }
                  : {}),
                termsVersion: version,
                termsSections: sections,
              };
            }
          }
        }
      } catch {
        // Fallback silently to client defaults if settings document is unavailable
      }
      let linkedAuthor = null;
      try {
        if (typeof db?.getDoc === 'function') {
          linkedAuthor = await resolveExistingCrmAuthorForActor((p) => db.getDoc(p), actor);
        }
      } catch {
        linkedAuthor = null;
      }
      return {
        plans: Object.values(catalog)
          .filter((entry) => entry && entry.active === true)
          .map(formatPlanForApi),
        ...(agreementTemplate ? { agreementTemplate } : {}),
        ...(linkedAuthor ? { linkedAuthor } : {}),
      };
    },

    async createWebsitePublishingRequest(actor, payload, { idempotencyKey } = {}) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      if (actor.emailVerified !== true) {
        throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address first.');
      }
      if (!actor.email || !EMAIL_RE.test(String(actor.email).trim().toLowerCase())) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Verified email address is required.');
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Website request payload is required.');
      }
      const allowedKeys = new Set([
        'planId',
        'planVersion',
        'promoCode',
        'promoRevision',
        'authorName',
        'authorPhone',
        'penName',
        'billingAddress',
        'bookTitle',
        'language',
        'genre',
        'pageCount',
        'requirements',
        'manuscriptSummary',
        'planCustomizationComment',
        'agreementCustomizationComment',
      ]);
      for (const key of Object.keys(payload)) {
        if (!allowedKeys.has(key)) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', `Unsupported field "${key}".`);
        }
      }
      const { catalog } = await resolveEffectivePlanCatalog(actor);
      if (Object.keys(catalog).length === 0) {
        throw new BackendHttpError(503, 'PLAN_CATALOG_UNAVAILABLE', 'Authoritative plan catalog unavailable.');
      }
      const planId = typeof payload.planId === 'string' ? payload.planId.trim() : '';
      const catalogEntry = Object.hasOwn(catalog, planId) ? catalog[planId] : null;
      if (!catalogEntry || catalogEntry.active !== true || catalogEntry.planId !== planId) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Select a valid authoritative publishing plan.');
      }
      if (String(payload.planVersion ?? '') !== String(catalogEntry.version)) {
        throw new BackendHttpError(
          409,
          'PLAN_VERSION_STALE',
          'Publishing plan details have changed. Reload and try again.',
        );
      }
      const promoCode=typeof payload.promoCode==='string'?payload.promoCode.trim().toUpperCase():'';
      if (('promoCode' in payload || 'promoRevision' in payload) && (!Number.isSafeInteger(payload.promoRevision) || !/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(promoCode)))
        throw new BackendHttpError(400,'INVALID_PROMO','Invalid promo code.');
      const isInternalTest = isZeroDueTestCatalogEntry(catalogEntry);

      const authorName = typeof payload.authorName === 'string' ? payload.authorName.trim() : '';
      const bookTitle = typeof payload.bookTitle === 'string' ? payload.bookTitle.trim() : '';
      const authorEmail = String(actor.email).trim().toLowerCase();
      const authorPhone =
        typeof payload.authorPhone === 'string' ? payload.authorPhone.trim().slice(0, 32) : '';
      if (!authorName || authorName.length > 160) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Author name is required (max 160 chars).');
      }
      if (!bookTitle || bookTitle.length > 240) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Book title is required (max 240 chars).');
      }
      const websiteText = (value, label, maximum) => {
        if (value == null) return '';
        if (typeof value !== 'string' || value.trim().length > maximum || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', label + ' must be text of at most ' + maximum + ' characters.');
        }
        return value.trim();
      };
      const penName = websiteText(payload.penName, 'Pen name', 120);
      const billingAddress = websiteText(payload.billingAddress, 'Billing address', 400);
      const language = typeof payload.language === 'string' ? payload.language.trim().slice(0, 80) : '';
      const genre = typeof payload.genre === 'string' ? payload.genre.trim() : '';
      if ((payload.genre != null && typeof payload.genre !== 'string') || genre.length > 100) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'genre must be text of at most 100 characters.');
      }
      const pageCount =
        payload.pageCount !== undefined && payload.pageCount !== null
          ? Number(payload.pageCount)
          : null;
      if (pageCount !== null && (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 10_000)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'pageCount must be a valid integer.');
      }
      const requirements =
        typeof payload.requirements === 'string' ? payload.requirements.trim().slice(0, 2000) : '';
      const manuscriptSummary =
        typeof payload.manuscriptSummary === 'string' && payload.manuscriptSummary.trim()
          ? payload.manuscriptSummary.trim().slice(0, 2000)
          : [language ? `Language: ${language}` : '', genre ? `Genre: ${genre}` : '', pageCount ? `Pages: ${pageCount}` : '']
              .filter(Boolean)
              .join(' · ');
      const planComment = sanitizeCustomizationComment(
        payload.planCustomizationComment,
        'Plan customization comment',
      );
      const agreementComment = sanitizeCustomizationComment(
        payload.agreementCustomizationComment,
        'Agreement customization comment',
      );

      const nowIso = getNowIso();
      const id = idGenerator();
      const activeKeyPath = buildActiveRequestKeyPath(authorEmail, bookTitle);
      const payloadHash = hashPayloadCanonical({
        planId,
        ...(promoCode?{promoCode,promoRevision:payload.promoRevision}:{}),
        planVersion: String(catalogEntry.version),
        authorName,
        authorPhone,
        ...(penName ? { penName } : {}),
        ...(billingAddress ? { billingAddress } : {}),
        bookTitle,
        language,
        ...(genre ? { genre } : {}),
        pageCount,
        requirements,
        manuscriptSummary,
        planComment,
        agreementComment,
      });

      const outcome = await db.runTransaction(async (tx) => {
        return executeIdempotentInTransaction({
          tx,
          scope: `create_website_pubreq_${actor.uid}`,
          idempotencyKey,
          payloadHash,
          nowIso,
          actorUid: actor.uid,
          execute: async () => {
            const existingActive = await tx.get(activeKeyPath);
            if (existingActive.exists && existingActive.data()?.active === true) {
              throw new BackendHttpError(
                409,
                'DUPLICATE_ACTIVE_REQUEST',
                'An active publishing request already exists for this author and book title.',
              );
            }
            const promo=promoCode?await pricePromotion(tx,actor,catalog,
              {planId,planVersion:String(catalogEntry.version),promoCode,promoRevision:payload.promoRevision},nowIso,internalTestPlan.promoActivation===true,id):null;
            const existingCrmAuthor = await resolveExistingCrmAuthorForActor((p) => tx.get(p), actor);
            const resolvedAuthorId = existingCrmAuthor ? existingCrmAuthor.authorId : (actor.authorId ?? null);
            const resolvedAuthorName = existingCrmAuthor ? existingCrmAuthor.name : authorName;
            // Free simulations inherit the existing test-only activation and reporting guards.
            const selected=catalogEntry;
            const amount=promo?.payablePaise??selected.basePricePaise;
            const initialTerms = buildInitialAgreementTerms(
              selected,
              DEFAULT_STANDARD_TERMS_REF,
              nowIso,
              actor.uid,
              resolvedAuthorName,
            );
            if (promo) {
              initialTerms.agreedTotalPaise=amount;
              if (promo.test) initialTerms.flexiblePaymentSchedule.summary='No payment due - internal simulation only';
              initialTerms.negotiatedDiscountPaise=promo.discountPaise;
              initialTerms.specialConditions='Promo '+promo.code+' on '+planId+': INR '+(promo.originalPaise/100).toFixed(2)
                +' less INR '+(promo.discountPaise/100).toFixed(2)+'. Net INR '+(amount/100).toFixed(2)+'.'
                +(promo.test?' Internal simulation only.':'');
            }
            const planThread = planComment
              ? [
                  {
                    id: 'CMT-PLAN-001',
                    thread: 'plan',
                    authorRole: 'author',
                    authorUid: actor.uid,
                    authorName: resolvedAuthorName,
                    body: planComment,
                    kind: 'comment',
                    channel: 'Portal',
                    revision: 1,
                    at: nowIso,
                  },
                ]
              : [];
            const agreementThread = agreementComment
              ? [
                  {
                    id: 'CMT-AGR-001',
                    thread: 'agreement',
                    authorRole: 'author',
                    authorUid: actor.uid,
                    authorName: resolvedAuthorName,
                    body: agreementComment,
                    kind: 'comment',
                    channel: 'Portal',
                    revision: 1,
                    at: nowIso,
                  },
                ]
              : [];
            const doc = {
              schemaVersion: '1.0.0',
              id,
              source: 'online_request',
              stage: 'request_received',
              authorId: resolvedAuthorId,
              authorUid: actor.uid,
              authorName: resolvedAuthorName,
              authorEmail,
              authorPhone,
              ...(penName ? { penName } : {}),
              ...(billingAddress ? { billingAddress } : {}),
              bookTitle,
              manuscriptSummary,
              standardTermsRef: DEFAULT_STANDARD_TERMS_REF,
              customRequirements: requirements,
              selectedPlanSnapshot: {
                ...structuredClone(selected),
                capturedAt: nowIso,
              },
              agreementTerms: initialTerms,
              ...(promo?{promotion:promo}:{}),
              ...(planId === paidId ? {
                testEnvironmentOnly:true, excludeFromCommercialReporting:true,
                legalDraft:{text:testAgreement,version:1,updatedAt:nowIso,updatedByUid:actor.uid},
              } : {}),
              agreedTotalPaise: amount,
              currency: 'INR',
              ...(isInternalTest || promo?.test
                ? {
                    isInternalTestRecord: true,
                    testEnvironmentOnly: true,
                    excludeFromCommercialReporting: true,
                  }
                : {}),
              requestedChanges: [],
              consultations: [],
              messages: [],
              planCustomizationThread: planThread,
              agreementCustomizationThread: agreementThread,
              clauseProposals: [],
              agreementRevisions: [
                {
                  revision: 1,
                  at: nowIso,
                  actorUid: actor.uid,
                  actorName: authorName,
                  summary: `Initial online request with ${selected.planName} plan.`,
                  stage: 'request_received',
                  agreedTotalPaise: amount,
                  approved: false,
                  approvedCanonicalSha256: null,
                  terms: structuredClone(initialTerms),
                },
              ],
              historicalExecutedSnapshots: [],
              coordinatorUid: null,
              coordinatorName: 'Unassigned',
              followUpDate: null,
              authorVisibleResponse: '',
              internalNotes: '',
              revision: 1,
              approvedRevision: null,
              approvedAt: null,
              approvedByUid: null,
              approvedCanonicalSha256: null,
              agreementExecuted: false,
              agreementExecutedAt: null,
              executedAgreementRef: null,
              canonicalAgreementSha256: null,
              executionVerificationId: null,
              paymentReady: false,
              cancellationReason: null,
              rejectionReason: null,
              createdAt: nowIso,
              createdByUid: actor.uid,
              updatedAt: nowIso,
              updatedByUid: actor.uid,
            };

            tx.create(`${PUBLISHING_REQUEST_COLLECTION}/${id}`, doc);
            tx.set(activeKeyPath, {
              active: true,
              requestId: id,
              authorEmail,
              normalizedBookTitle: normalizeBookTitleKey(bookTitle),
              updatedAt: nowIso,
            });
            appendAuditEventInTransaction(tx, {
              collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
              entityType: 'publishing_request',
              entityId: id,
              action: 'publishing_request.website_created',
              actor,
              requestId: id,
              idempotencyKey,
              occurredAt: nowIso,
              metadata: {
                planId: catalogEntry.planId,
                planVersion: String(catalogEntry.version),
                agreedTotalPaise: amount,
              },
            });
            return doc;
          },
        });
      });

      const request = projectForCaller(actor, outcome.result);
      const receipt = { id: request.id, bookTitle: request.bookTitle, planName: request.selectedPlanSnapshot.planName, status: 'received' };
      return {
        created: !outcome.replayed,
        replayed: outcome.replayed === true,
        ...receipt,
        stage: request.stage,
        request: { ...request, ...receipt },
      };
    },

    async listMyAgreementRequests(actor) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      if (actor.emailVerified !== true) {
        throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address first.');
      }
      const accountSnap = await db.getDoc(`author_accounts/${actor.uid}`);
      const account = accountSnap.exists ? accountSnap.data() : null;
      const isLinkedAccount = Boolean(
        account &&
          account.firebaseUid === actor.uid &&
          ['linked', 'active'].includes(account.status) &&
          ['invitation_acceptance', 'authenticated_holder_link'].includes(account.identityProofMethod) &&
          account.identityVerifiedAt,
      );
      const isActiveWorkspaceAccount = Boolean(
        account &&
          account.firebaseUid === actor.uid &&
          account.status === 'active' &&
          account.authorWorkspaceEligible === true,
      );
      const canReadByAuthorId = Boolean(
        (isLinkedAccount || isActiveWorkspaceAccount) &&
          typeof account?.authorId === 'string' &&
          DOC_ID_RE.test(account.authorId),
      );
      const linkedIds = (isLinkedAccount || isActiveWorkspaceAccount) && Array.isArray(account.linkedPublishingRequestIds)
        ? new Set(account.linkedPublishingRequestIds.slice(0, 50))
        : new Set();

      const [ownedRows, authorIdRows] = await Promise.all([
        db.query(PUBLISHING_REQUEST_COLLECTION, {
          filters: { authorUid: actor.uid },
          sort: 'updatedAt',
          direction: 'desc',
          limit: 51,
        }),
        canReadByAuthorId
          ? db.query(PUBLISHING_REQUEST_COLLECTION, {
              filters: { authorId: account.authorId },
              sort: 'updatedAt',
              direction: 'desc',
              limit: 51,
            })
          : Promise.resolve([]),
      ]);

      const byId = new Map();
      for (const row of ownedRows.slice(0, 50)) {
        byId.set(row.id, row);
      }
      for (const row of authorIdRows.slice(0, 50)) {
        if (
          byId.size < 50 &&
          !byId.has(row.id) &&
          row.authorId === account.authorId &&
          (!row.authorUid || row.authorUid === actor.uid)
        ) {
          byId.set(row.id, row);
        }
      }
      for (const id of linkedIds) {
        if (!byId.has(id) && byId.size < 50) {
          const snap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${id}`);
          if (snap.exists) byId.set(id, snap.data());
        }
      }

      const nowIso = getNowIso();
      const hasReturnedRequest = Array.from(byId.values()).some((doc) =>
        Boolean(doc.returnedToAuthor && !doc.returnedToAuthor.resolvedAt),
      );
      const existingCrmAuthor = hasReturnedRequest
        ? await resolveExistingCrmAuthorForActor((p) => db.getDoc(p), actor)
        : null;
      const requests = [];
      for (const doc of byId.values()) {
        const isReturned = Boolean(doc.returnedToAuthor && !doc.returnedToAuthor.resolvedAt);
        let status = 'preparing';
        if (doc.stage === 'cancelled' || doc.stage === 'rejected') {
          status = 'closed';
        } else if (doc.agreementExecuted) {
          status = 'completed';
        } else if (isReturned) {
          status = 'changes_requested';
        } else if (doc.stage === 'awaiting_signature' && doc.approvedCanonicalSha256) {
          let approvalCurrent = false;
          try {
            assertCurrentApproval(doc, nowIso);
            approvalCurrent = true;
          } catch {
            approvalCurrent = false;
          }
          if (!approvalCurrent) {
            status = 'preparing';
          } else if (
            doc.authorAgreementReview?.decision === 'changes_requested' ||
            hasPendingClauseProposals(doc)
          ) {
            status = 'changes_requested';
          } else if (
            !linkedIds.has(doc.id) &&
            doc.authorUid !== actor.uid &&
            !(canReadByAuthorId && doc.authorId === account.authorId)
          ) {
            status = 'invitation_required';
          } else {
            status = 'ready';
          }
        } else if (doc.stage === 'request_received') {
          status = 'received';
        } else {
          status = 'preparing';
        }

        const planSnap = doc.selectedPlanSnapshot ?? {};
        const negotiated = doc.negotiatedTerms ?? {};
        requests.push({
          agreementId: doc.id,
          projectId: doc.projectId ?? null,
          bookTitle: doc.bookTitle,
          planName: planSnap.planName ?? 'Publishing Plan',
          authorName: existingCrmAuthor?.name ?? doc.authorName ?? '',
          authorPhone: doc.authorPhone ?? '',
          manuscriptSummary: doc.manuscriptSummary ?? '',
          customRequirements: doc.customRequirements ?? '',
          agreedAmountPaise: negotiated.agreedAmountPaise ?? planSnap.basePricePaise ?? 0,
          basePricePaise: planSnap.basePricePaise ?? 0,
          includedAuthorCopies: negotiated.includedAuthorCopies ?? planSnap.includedAuthorCopies ?? 0,
          royaltyTerms: negotiated.royaltyTerms ?? planSnap.royaltyTerms ?? '',
          publishingTimeline: negotiated.publishingTimeline ?? planSnap.publishingTimeline ?? '',
          includedServices: Array.isArray(planSnap.includedServices) ? planSnap.includedServices : [],
          deliverables: Array.isArray(negotiated.customizedDeliverables) && negotiated.customizedDeliverables.length > 0
            ? negotiated.customizedDeliverables
            : (Array.isArray(planSnap.deliverables) ? planSnap.deliverables : []),
          approvedRevision: doc.approvedRevision ?? null,
          updatedAt: doc.updatedAt ?? doc.createdAt ?? '',
          ...(isVerifiedInternalTestRequest(doc)
            ? { isInternalTestRecord: true, planId: doc.selectedPlanSnapshot.planId }
            : {}),
          ...(isReturned
            ? {
                returnedNote: doc.returnedToAuthor.note,
                returnedAt: doc.returnedToAuthor.at,
                requestRevision: doc.revision,
                authorName: existingCrmAuthor?.name ?? doc.authorName,
                authorPhone: doc.authorPhone ?? '',
                customRequirements: doc.customRequirements ?? '',
                identityLocked: Boolean(existingCrmAuthor),
              }
            : {}),
          status,
          progress: projectAgreementProgress(doc,status),
        });
      }

      return {
        requests,
        truncated:
          ownedRows.length > 50 ||
          authorIdRows.length > 50 ||
          (account?.linkedPublishingRequestIds?.length ?? 0) > 50,
      };
    },

    async listAgreementReviews(actor) {
      const account = await resolveLinkedAccount(db.getDoc, actor);
      const ids = Array.isArray(account.linkedPublishingRequestIds)
        ? account.linkedPublishingRequestIds
        : [];
      const slice = ids.slice(0, 50);
      const nowIso = getNowIso();
      const agreements = [];
      for (const id of slice) {
        if (!DOC_ID_RE.test(String(id ?? ''))) continue;
        const snap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${id}`);
        if (!snap.exists) continue;
        const doc = snap.data();
        if (doc.authorId && account.authorId && doc.authorId !== account.authorId) continue;
        if (doc.agreementExecuted) {
          agreements.push({
            agreementId: doc.id,
            bookTitle: doc.bookTitle,
            planName: doc.selectedPlanSnapshot?.planName ?? '',
            approvedRevision: doc.approvedRevision,
            signingWindowExpiresAt: doc.signingWindowExpiresAt ?? '',
            executed: true,
          });
          continue;
        }
        if (doc.stage !== 'awaiting_signature') continue;
        try {
          assertCurrentApproval(doc, nowIso);
        } catch {
          continue;
        }
        agreements.push({
          agreementId: doc.id,
          bookTitle: doc.bookTitle,
          planName: doc.selectedPlanSnapshot?.planName ?? '',
          approvedRevision: doc.approvedRevision,
          signingWindowExpiresAt: doc.signingWindowExpiresAt ?? '',
          executed: false,
        });
      }
      return { agreements, truncated: ids.length > 50 };
    },

    async getAgreementReview(actor, requestId) {
      const cleanId = assertValidRequestId(requestId);
      const account = await resolveLinkedAccount(db.getDoc, actor, cleanId);
      const snap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Agreement not found.');
      }
      const doc = snap.data();
      if (doc.authorId && account.authorId && doc.authorId !== account.authorId) {
        throw new BackendHttpError(403, 'FORBIDDEN', 'Agreement author identity mismatch.');
      }
      if (!doc.agreementExecuted) {
        if (doc.stage !== 'awaiting_signature') {
          throw new BackendHttpError(409, 'AGREEMENT_NOT_READY', 'Agreement is not open for review.');
        }
        assertCurrentApproval(doc, getNowIso());
      }
      return buildAgreementReviewView(doc, firstPartySigningEnabled);
    },

    async submitAgreementReview(actor, requestId, input) {
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Review submission payload is required.');
      }
      const decision = input.decision;
      if (decision !== 'accepted' && decision !== 'changes_requested') {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'Decision must be "accepted" or "changes_requested".',
        );
      }
      const planComment = sanitizeCustomizationComment(
        input.planCustomizationComment,
        'Plan customization comment',
      );
      const agreementComment = sanitizeCustomizationComment(
        input.agreementCustomizationComment,
        'Agreement customization comment',
      );
      const rawNote = sanitizeCustomizationComment(input.note, 'Review note');
      if (decision === 'changes_requested' && !rawNote && !planComment && !agreementComment) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'Describe the requested changes before submitting.',
        );
      }
      const noteSummary =
        rawNote || [planComment, agreementComment].filter(Boolean).join(' · ').slice(0, 1500);

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const account = await resolveLinkedAccount(tx.get, actor, cleanId);
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Agreement not found.');
        }
        const current = snap.data();
        if (current.authorId && account.authorId && current.authorId !== account.authorId) {
          throw new BackendHttpError(403, 'FORBIDDEN', 'Agreement author identity mismatch.');
        }
        if (current.agreementExecuted) {
          throw new BackendHttpError(409, 'AGREEMENT_IMMUTABLE', 'Agreement is already executed.');
        }
        if (current.stage !== 'awaiting_signature') {
          throw new BackendHttpError(409, 'AGREEMENT_NOT_READY', 'Agreement is not open for review.');
        }
        if (
          input.approvedRevision !== current.approvedRevision ||
          input.approvedCanonicalSha256 !== current.approvedCanonicalSha256
        ) {
          throw new BackendHttpError(
            409,
            'APPROVAL_STALE',
            'Agreement revision has changed. Reload the latest version.',
          );
        }
        assertCurrentApproval(current, nowIso);

        // Idempotent duplicate check before optimistic revision check
        const existingReview = current.authorAgreementReview;
        if (
          existingReview &&
          existingReview.decision === decision &&
          existingReview.note === noteSummary &&
          existingReview.approvedRevision === current.approvedRevision &&
          existingReview.approvedCanonicalSha256 === current.approvedCanonicalSha256
        ) {
          return current;
        }

        if (decision === 'accepted') {
          if (hasPendingClauseProposals(current)) {
            throw new BackendHttpError(
              409,
              'CLAUSE_PROPOSALS_PENDING',
              'Pending clause proposals must be resolved by the publisher first.',
            );
          }
          if (
            current.approvedSignatureOrder === 'publisher_first' &&
            existingReview?.decision === 'changes_requested'
          ) {
            throw new BackendHttpError(
              409,
              'CHANGES_PENDING',
              'Changes were requested on this revision. Wait for an updated agreement from the publisher.',
            );
          }
        }

        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        const nextPlanThread = Array.isArray(current.planCustomizationThread)
          ? [...current.planCustomizationThread]
          : [];
        const nextAgreementThread = Array.isArray(current.agreementCustomizationThread)
          ? [...current.agreementCustomizationThread]
          : [];

        if (planComment) {
          nextPlanThread.push({
            id: `CMT-PLAN-${String(nextPlanThread.length + 1).padStart(3, '0')}`,
            thread: 'plan',
            authorRole: 'author',
            authorUid: actor.uid,
            authorName: current.authorName,
            body: planComment,
            kind: 'comment',
            channel: 'Portal',
            revision: current.approvedRevision,
            at: nowIso,
          });
        }
        const agreementBody = agreementComment || (decision === 'changes_requested' && !planComment ? rawNote : '');
        if (agreementBody) {
          nextAgreementThread.push({
            id: `CMT-AGR-${String(nextAgreementThread.length + 1).padStart(3, '0')}`,
            thread: 'agreement',
            authorRole: 'author',
            authorUid: actor.uid,
            authorName: current.authorName,
            body: agreementBody,
            kind: 'comment',
            channel: 'Portal',
            revision: current.approvedRevision,
            at: nowIso,
          });
        }

        const nextDoc = {
          ...current,
          authorAgreementReview: {
            decision,
            note: noteSummary,
            at: nowIso,
            approvedRevision: current.approvedRevision,
            approvedCanonicalSha256: current.approvedCanonicalSha256,
          },
          planCustomizationThread: nextPlanThread,
          agreementCustomizationThread: nextAgreementThread,
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action:
            decision === 'accepted'
              ? 'publishing_request.author_review_accepted'
              : 'publishing_request.author_changes_requested',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            decision,
            approvedRevision: current.approvedRevision,
            hasPlanComment: Boolean(planComment),
            hasAgreementComment: Boolean(agreementBody),
            nextRevision: nextDoc.revision,
          },
        });
        return nextDoc;
      });

      return buildAgreementReviewView(updated, firstPartySigningEnabled);
    },

    async addCustomizationComment(actor, requestId, input) {
      if (!actor || !actor.uid) {
        throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
      }
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Comment payload is required.');
      }
      const thread = typeof input.thread === 'string' ? input.thread.trim() : '';
      if (!VALID_CUSTOMIZATION_THREADS.has(thread)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Thread must be "plan" or "agreement".');
      }
      const body = sanitizeCustomizationComment(input.body, 'Comment');
      if (!body) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Comment cannot be empty.');
      }
      const isStaff = hasCapability(actor, 'publishing_request:review');
      const kind =
        typeof input.kind === 'string' && VALID_CUSTOMIZATION_KINDS.has(input.kind)
          ? input.kind
          : isStaff
            ? 'reply'
            : 'comment';
      if (!isStaff && (kind === 'consultation_summary' || kind === 'mutually_agreed_note')) {
        throw new BackendHttpError(403, 'FORBIDDEN', 'Only publishing staff can record consultation outcomes.');
      }
      const channel =
        typeof input.channel === 'string' && input.channel.trim()
          ? input.channel.trim().slice(0, 40)
          : 'Portal';
      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();

        if (!isStaff) {
          if (!isRequestOwner(actor, current)) {
            await resolveLinkedAccount(tx.get, actor, cleanId);
          }
        }
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(
            409,
            'REQUEST_TERMINAL',
            'Comments cannot be added to closed or cancelled agreements.',
          );
        }

        const listKey =
          thread === 'plan' ? 'planCustomizationThread' : 'agreementCustomizationThread';
        const existing = Array.isArray(current[listKey]) ? current[listKey] : [];
        const prefix = thread === 'plan' ? 'CMT-PLAN' : 'CMT-AGR';
        const entry = {
          id: `${prefix}-${String(existing.length + 1).padStart(3, '0')}`,
          thread,
          authorRole: isStaff ? 'publisher' : 'author',
          authorUid: actor.uid,
          authorName:
            typeof input.actorName === 'string' && input.actorName.trim()
              ? input.actorName.trim().slice(0, 120)
              : isStaff
                ? (current.coordinatorName && current.coordinatorName !== 'Unassigned'
                    ? current.coordinatorName
                    : actor.email || 'Astralink Publishing')
                : current.authorName,
          body,
          kind,
          channel,
          revision: current.approvedRevision ?? current.revision,
          at: nowIso,
        };

        const nextDoc = {
          ...current,
          [listKey]: [...existing, entry],
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.customization_comment_added',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            commentId: entry.id,
            thread,
            kind,
            authorRole: entry.authorRole,
            nextRevision: nextDoc.revision,
          },
        });
        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async proposeAgreementClause(actor, requestId, input) {
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Clause proposal payload is required.');
      }
      const proposalId = typeof input.proposalId === 'string' ? input.proposalId.trim() : '';
      if (!proposalId || proposalId.length > 80 || !DOC_ID_RE.test(proposalId)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid proposalId is required.');
      }
      const start = Number(input.start);
      const end = Number(input.end);
      const originalText = typeof input.originalText === 'string' ? input.originalText : '';
      const proposedText = typeof input.proposedText === 'string' ? input.proposedText.trim() : '';
      const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end <= start ||
        !originalText ||
        !proposedText ||
        proposedText.length > 4000 ||
        !reason ||
        reason.length > 1000
      ) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid clause proposal fields.');
      }

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const account = await resolveLinkedAccount(tx.get, actor, cleanId);
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Agreement not found.');
        }
        const current = snap.data();
        if (current.authorId && account.authorId && current.authorId !== account.authorId) {
          throw new BackendHttpError(403, 'FORBIDDEN', 'Agreement author identity mismatch.');
        }
        if (current.agreementExecuted || current.stage !== 'awaiting_signature') {
          throw new BackendHttpError(409, 'AGREEMENT_NOT_READY', 'Agreement is not open for clause proposals.');
        }
        if (
          input.approvedRevision !== current.approvedRevision ||
          input.approvedCanonicalSha256 !== current.approvedCanonicalSha256
        ) {
          throw new BackendHttpError(409, 'APPROVAL_STALE', 'Agreement approval changed. Reload.');
        }
        assertCurrentApproval(current, nowIso);

        const sourceText = String(current.approvedLegalText ?? '');
        if (end > sourceText.length || sourceText.slice(start, end) !== originalText) {
          throw new BackendHttpError(
            409,
            'CLAUSE_STALE',
            'Selected clause text does not match the current approved legal document.',
          );
        }

        const existingProposals = Array.isArray(current.clauseProposals) ? current.clauseProposals : [];
        const duplicate = existingProposals.find(
          (p) =>
            p.id === proposalId &&
            p.approvedRevision === current.approvedRevision &&
            p.start === start &&
            p.end === end &&
            p.originalText === originalText &&
            p.proposedText === proposedText &&
            p.reason === reason,
        );
        if (duplicate) {
          return current;
        }
        if (existingProposals.some((p) => p.id === proposalId)) {
          throw new BackendHttpError(409, 'VALIDATION_ERROR', 'Duplicate clause proposal ID.');
        }

        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        const proposal = {
          id: proposalId,
          approvedRevision: current.approvedRevision,
          start,
          end,
          originalText,
          proposedText,
          reason,
          status: 'pending',
          responseNote: null,
          counterText: null,
          at: nowIso,
          resolvedAt: null,
        };

        const nextDoc = {
          ...current,
          clauseProposals: [...existingProposals, proposal],
          authorAgreementReview: {
            decision: 'changes_requested',
            note: reason,
            at: nowIso,
            approvedRevision: current.approvedRevision,
            approvedCanonicalSha256: current.approvedCanonicalSha256,
          },
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.clause_proposed',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: { proposalId, approvedRevision: current.approvedRevision, nextRevision: nextDoc.revision },
        });
        return nextDoc;
      });

      return buildAgreementReviewView(updated, firstPartySigningEnabled);
    },

    async resolveAgreementClauses(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object' || !Array.isArray(input.decisions) || input.decisions.length === 0) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Clause decisions are required.');
      }

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (current.agreementExecuted) {
          throw new BackendHttpError(409, 'AGREEMENT_IMMUTABLE', 'Executed agreements are immutable.');
        }
        const currentDraftVersion = current.legalDraft?.version ?? 0;
        if (input.expectedDraftVersion !== currentDraftVersion) {
          throw new BackendHttpError(409, 'DRAFT_CONFLICT', 'Legal draft changed concurrently.');
        }
        if (
          input.approvedRevision !== current.approvedRevision ||
          input.approvedCanonicalSha256 !== current.approvedCanonicalSha256
        ) {
          throw new BackendHttpError(409, 'APPROVAL_STALE', 'Approval changed concurrently.');
        }

        const proposals = Array.isArray(current.clauseProposals) ? current.clauseProposals : [];
        const pending = proposals.filter(
          (p) => p.status === 'pending' && p.approvedRevision === current.approvedRevision,
        );
        const decisionById = new Map();
        for (const item of input.decisions) {
          if (
            !item ||
            typeof item.id !== 'string' ||
            !['accepted', 'rejected', 'countered'].includes(item.decision)
          ) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid clause decision.');
          }
          const note = typeof item.note === 'string' ? item.note.trim().slice(0, 1000) : '';
          if (!note) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Decision note is required.');
          }
          const counterText =
            item.decision === 'countered'
              ? typeof item.counterText === 'string'
                ? item.counterText.trim()
                : ''
              : null;
          if (item.decision === 'countered' && !counterText) {
            throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Counter wording is required.');
          }
          decisionById.set(item.id, { decision: item.decision, note, counterText });
        }
        for (const p of pending) {
          if (!decisionById.has(p.id)) {
            throw new BackendHttpError(
              400,
              'CLAUSE_PROPOSALS_PENDING',
              'Provide a decision for every pending clause proposal.',
            );
          }
        }

        let nextLegalText = String(current.approvedLegalText ?? current.legalDraft?.text ?? '');
        const edits = pending
          .map((p) => {
            const dec = decisionById.get(p.id);
            if (dec.decision === 'accepted') {
              return { start: p.start, end: p.end, replacement: p.proposedText };
            }
            if (dec.decision === 'countered') {
              return { start: p.start, end: p.end, replacement: dec.counterText };
            }
            return null;
          })
          .filter(Boolean)
          .sort((a, b) => b.start - a.start);
        for (const edit of edits) {
          nextLegalText =
            nextLegalText.slice(0, edit.start) + edit.replacement + nextLegalText.slice(edit.end);
        }

        const nextProposals = proposals.map((p) => {
          const dec = decisionById.get(p.id);
          if (!dec || p.status !== 'pending' || p.approvedRevision !== current.approvedRevision) {
            return p;
          }
          return {
            ...p,
            status: dec.decision,
            responseNote: dec.note,
            counterText: dec.counterText,
            resolvedAt: nowIso,
          };
        });

        const nextDoc = {
          ...current,
          stage: 'revised_agreement',
          approvedRevision: null,
          approvedAt: null,
          approvedByUid: null,
          approvedCanonicalSha256: null,
          approvedLegalText: null,
          approvedExecutionMode: null,
          approvedSignatureOrder: null,
          signingWindowExpiresAt: null,
          authorAgreementReview: null,
          firstPartyPublisherSignature: null,
          firstPartyAuthorSignature: null,
          clauseProposals: nextProposals,
          legalDraft: {
            text: nextLegalText,
            version: currentDraftVersion + 1,
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          },
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.clauses_resolved',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: { resolvedCount: pending.length, nextRevision: nextDoc.revision },
        });
        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async recordAuthorSignature(actor, requestId, input) {
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Signature payload is required.');
      }
      if (firstPartySigningEnabled !== true) {
        throw new BackendHttpError(
          503,
          'FIRST_PARTY_SIGNING_DISABLED',
          'First-party electronic signing is not enabled.',
        );
      }
      if (input.consent !== true || input.consentVersion !== '1.0.0') {
        throw new BackendHttpError(
          400,
          'CONSENT_REQUIRED',
          'Explicit electronic acceptance consent is required.',
        );
      }
      const typedName = typedSignatureName(input.typedName);
      const appearance = validateSignatureAppearance(input.appearance);
      const nowIso = getNowIso();

      // Pre-read for validation and PDF rendering outside transaction
      const preAccount = await resolveLinkedAccount(db.getDoc, actor, cleanId);
      const preSnap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`);
      if (!preSnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Agreement not found.');
      }
      const preDoc = preSnap.data();
      if (preDoc.authorId && preAccount.authorId && preDoc.authorId !== preAccount.authorId) {
        throw new BackendHttpError(403, 'FORBIDDEN', 'Agreement author identity mismatch.');
      }

      // Idempotent retry if author signature was already recorded on this exact approval
      if (
        preDoc.firstPartyAuthorSignature &&
        preDoc.firstPartyAuthorSignature.approvedRevision === input.approvedRevision &&
        preDoc.firstPartyAuthorSignature.approvedCanonicalSha256 === input.approvedCanonicalSha256
      ) {
        if (
          preDoc.firstPartyAuthorSignature.uid === actor.uid &&
          preDoc.firstPartyAuthorSignature.typedName === typedName &&
          sameSignatureAppearance(preDoc.firstPartyAuthorSignature, appearance)
        ) {
          return buildAgreementReviewView(preDoc, firstPartySigningEnabled);
        }
        throw new BackendHttpError(
          409,
          'SIGNATURE_ALREADY_RECORDED',
          'A signature has already been recorded for this agreement revision.',
        );
      }

      if (preDoc.approvedExecutionMode !== 'first_party' || preDoc.stage !== 'awaiting_signature') {
        throw new BackendHttpError(
          409,
          'SIGNING_MODE_MISMATCH',
          'This agreement is not open for first-party electronic signing.',
        );
      }
      if (
        input.approvedRevision !== preDoc.approvedRevision ||
        input.approvedCanonicalSha256 !== preDoc.approvedCanonicalSha256
      ) {
        throw new BackendHttpError(409, 'APPROVAL_STALE', 'Agreement approval has changed.');
      }
      assertCurrentApproval(preDoc, nowIso);
      assertExpectedRevision(preDoc.revision, input.expectedRevision, 'Publishing request');

      if (normalizedName(typedName) !== normalizedName(preDoc.authorName)) {
        throw new BackendHttpError(
          400,
          'SIGNATURE_NAME_MISMATCH',
          'Typed legal name must match the author name on the agreement.',
        );
      }
      if (
        preDoc.authorAgreementReview?.decision === 'changes_requested' ||
        hasPendingClauseProposals(preDoc)
      ) {
        throw new BackendHttpError(
          409,
          'CHANGES_PENDING',
          'Changes were requested on this revision. Wait for a revised agreement before signing.',
        );
      }

      const isPublisherFirst = preDoc.approvedSignatureOrder === 'publisher_first';
      if (isPublisherFirst) {
        if (
          input.acceptReview !== true &&
          preDoc.authorAgreementReview?.decision !== 'accepted'
        ) {
          throw new BackendHttpError(
            409,
            'AUTHOR_REVIEW_REQUIRED',
            'Confirm agreement review before signing.',
          );
        }
        if (!preDoc.firstPartyPublisherSignature) {
          throw new BackendHttpError(
            409,
            'PUBLISHER_SIGNATURE_REQUIRED',
            'Publisher must sign this revision before author signing.',
          );
        }
      } else if (preDoc.authorAgreementReview?.decision !== 'accepted') {
        throw new BackendHttpError(
          409,
          'AUTHOR_REVIEW_REQUIRED',
          'Accept the agreement review before signing.',
        );
      }

      const authorSig = consentEvidence(actor, typedName, nowIso, preDoc, 'author', appearance);
      const approvedPayload = buildServerCanonicalAgreementPayload(preDoc, {
        approvedRevision: preDoc.approvedRevision,
      });
      const pdfRenderer = resolvePdfRenderer();

      let executionBundle = null;
      if (isPublisherFirst) {
        if (!privateStorage || typeof privateStorage.putImmutable !== 'function') {
          throw new BackendHttpError(
            503,
            'AGREEMENT_STORAGE_UNAVAILABLE',
            'Immutable agreement storage is not configured.',
          );
        }
        const executionRef = `AST-EXEC-${cleanId}-R${preDoc.approvedRevision}`;
        const pubSig = preDoc.firstPartyPublisherSignature;
        const evidenceSha256 = evidenceDigest({
          payload: approvedPayload,
          authorSignature: authorSig,
          publisherSignature: pubSig,
          executionRef,
        });
        const pdfBytes = validatePdfBytes(
          await pdfRenderer({
            payload: approvedPayload,
            authorSignature: authorSig,
            publisherSignature: pubSig,
            executionRef,
            evidenceSha256,
          }),
        );
        const pdfSha256 = digestBytes(pdfBytes);
        const archiveId = archiveDocIdFor(cleanId, preDoc.approvedRevision);
        const objectKey = `agreement-pdfs/${cleanId}/rev-${preDoc.approvedRevision}.pdf`;
        const generation = await privateStorage.putImmutable(
          objectKey,
          pdfBytes,
          'application/pdf',
          pdfSha256,
        );
        executionBundle = {
          executionRef,
          evidenceSha256,
          archiveId,
          artifact: {
            objectKey,
            generation,
            mimeType: 'application/pdf',
            sizeBytes: pdfBytes.length,
            sha256: pdfSha256,
          },
        };
      } else {
        // Fail closed early if the legal text script cannot be rendered by the configured PDF renderer
        validatePdfBytes(
          await pdfRenderer({
            payload: approvedPayload,
            authorSignature: authorSig,
            publisherSignature: authorSig,
            executionRef: `PROBE-${cleanId}`,
            evidenceSha256: 'sha256:' + '0'.repeat(64),
          }),
        );
      }

      const updated = await db.runTransaction(async (tx) => {
        const account = await resolveLinkedAccount(tx.get, actor, cleanId);
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Agreement not found.');
        }
        const current = snap.data();
        if (current.authorId && account.authorId && current.authorId !== account.authorId) {
          throw new BackendHttpError(403, 'FORBIDDEN', 'Agreement author identity mismatch.');
        }
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (current.agreementExecuted || current.stage !== 'awaiting_signature') {
          throw new BackendHttpError(409, 'REVISION_CONFLICT', 'Agreement state changed concurrently.');
        }
        assertCurrentApproval(current, nowIso);

        const terms = ensureAgreementTerms(current);
        let nextDoc;

        if (isPublisherFirst && executionBundle) {
          const archiveDoc = {
            id: executionBundle.archiveId,
            agreementId: cleanId,
            authorId: current.authorId ?? null,
            authorUid: actor.uid,
            revision: current.approvedRevision,
            approvedCanonicalSha256: current.approvedCanonicalSha256,
            canonicalAgreementSha256: current.approvedCanonicalSha256,
            executedAgreementRef: executionBundle.executionRef,
            evidenceSha256: executionBundle.evidenceSha256,
            executedAt: nowIso,
            agreedAmountPaise: current.agreedTotalPaise,
            currency: 'INR',
            verifiedSignatureStatus: 'first_party_electronic_acceptance',
            executionMethod: 'first_party_electronic_acceptance',
            artifactStatus: 'signed_pdf_archived',
            artifact: executionBundle.artifact,
            authorSignature: authorSig,
            publisherSignature: current.firstPartyPublisherSignature,
            approvedPayload,
            createdAt: nowIso,
            createdByUid: actor.uid,
          };

          const executedRecord = {
            revision: current.approvedRevision,
            executedAt: nowIso,
            actorUid: actor.uid,
            actorName: typedName,
            executedAgreementRef: executionBundle.executionRef,
            approvedCanonicalSha256: current.approvedCanonicalSha256,
            canonicalAgreementSha256: current.approvedCanonicalSha256,
            serverVerificationId: executionBundle.archiveId,
            accountId: actor.uid,
            purchaseIntentId: null,
            agreedAmountPaise: current.agreedTotalPaise,
            currency: 'INR',
            verifiedSignatureStatus: 'first_party_electronic_acceptance',
            executionMethod: 'first_party_electronic_acceptance',
            executionArchiveId: executionBundle.archiveId,
            approvedPayload,
            terms: structuredClone(terms),
          };

          nextDoc = {
            ...current,
            stage: 'verified_execution',
            authorAgreementReview: current.authorAgreementReview ?? {
              decision: 'accepted',
              note: '',
              at: nowIso,
              approvedRevision: current.approvedRevision,
              approvedCanonicalSha256: current.approvedCanonicalSha256,
            },
            firstPartyAuthorSignature: authorSig,
            executionMethod: 'first_party_electronic_acceptance',
            executionArchiveId: executionBundle.archiveId,
            agreementExecuted: true,
            agreementExecutedAt: nowIso,
            executedAgreementRef: executionBundle.executionRef,
            canonicalAgreementSha256: current.approvedCanonicalSha256,
            executionVerificationId: executionBundle.archiveId,
            paymentReady: true,
            historicalExecutedSnapshots: [
              ...(Array.isArray(current.historicalExecutedSnapshots)
                ? current.historicalExecutedSnapshots
                : []),
              executedRecord,
            ],
            revision: current.revision + 1,
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          };

          if (current.authorId) {
            await activateCanonicalAuthorProfileInTransaction(tx, {
              authorId: current.authorId,
              agreementId: executionBundle.executionRef,
              agreementDetails: {
                fullName: current.authorName,
                penName: current.penName,
                email: current.authorEmail,
                phone: current.authorPhone,
                projectId: current.projectId ?? null,
              },
              actor,
              atIso: nowIso,
            });
          }

          tx.create(
            `${AGREEMENT_EXECUTION_ARCHIVE_COLLECTION}/${executionBundle.archiveId}`,
            archiveDoc,
          );
          tx.set(path, nextDoc);
          appendAuditEventInTransaction(tx, {
            collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
            entityType: 'publishing_request',
            entityId: cleanId,
            action: 'publishing_request.first_party_executed',
            actor,
            requestId: cleanId,
            occurredAt: nowIso,
            metadata: {
              executionArchiveId: executionBundle.archiveId,
              executedAgreementRef: executionBundle.executionRef,
              approvedRevision: current.approvedRevision,
              nextRevision: nextDoc.revision,
            },
          });
        } else {
          nextDoc = {
            ...current,
            firstPartyAuthorSignature: authorSig,
            revision: current.revision + 1,
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          };
          tx.set(path, nextDoc);
          appendAuditEventInTransaction(tx, {
            collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
            entityType: 'publishing_request',
            entityId: cleanId,
            action: 'publishing_request.author_signed',
            actor,
            requestId: cleanId,
            occurredAt: nowIso,
            metadata: {
              approvedRevision: current.approvedRevision,
              nextRevision: nextDoc.revision,
            },
          });
        }

        return nextDoc;
      });

      return buildAgreementReviewView(updated, firstPartySigningEnabled);
    },

    async countersignAgreement(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Countersignature payload is required.');
      }
      if (firstPartySigningEnabled !== true) {
        throw new BackendHttpError(
          503,
          'FIRST_PARTY_SIGNING_DISABLED',
          'First-party electronic signing is not enabled.',
        );
      }
      if (input.consent !== true || input.consentVersion !== '1.0.0') {
        throw new BackendHttpError(
          400,
          'CONSENT_REQUIRED',
          'Explicit publisher electronic acceptance consent is required.',
        );
      }
      const typedName = typedSignatureName(input.typedName);
      const appearance = validateSignatureAppearance(input.appearance);
      const nowIso = getNowIso();

      const preSnap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`);
      if (!preSnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
      }
      const preDoc = preSnap.data();

      if (preDoc.approvedSignatureOrder === 'publisher_first') {
        throw new BackendHttpError(
          409,
          'SIGNING_ORDER_MISMATCH',
          'Publisher-first agreements are already signed by the publisher and complete when the author signs.',
        );
      }

      // Idempotent retry
      if (
        preDoc.agreementExecuted &&
        preDoc.executionMethod === 'first_party_electronic_acceptance' &&
        preDoc.firstPartyPublisherSignature?.uid === actor.uid &&
        preDoc.firstPartyPublisherSignature.typedName === typedName &&
        sameSignatureAppearance(preDoc.firstPartyPublisherSignature, appearance) &&
        preDoc.approvedRevision === input.approvedRevision &&
        preDoc.approvedCanonicalSha256 === input.approvedCanonicalSha256
      ) {
        return projectForCaller(actor, preDoc);
      }

      if (preDoc.agreementExecuted) {
        throw new BackendHttpError(409, 'AGREEMENT_IMMUTABLE', 'Agreement is already executed.');
      }
      if (preDoc.approvedExecutionMode !== 'first_party' || preDoc.stage !== 'awaiting_signature') {
        throw new BackendHttpError(
          409,
          'SIGNING_MODE_MISMATCH',
          'Agreement is not open for first-party countersignature.',
        );
      }
      if (!preDoc.firstPartyAuthorSignature) {
        throw new BackendHttpError(
          409,
          'AUTHOR_SIGNATURE_REQUIRED',
          'Author must sign before publisher countersignature.',
        );
      }
      if (preDoc.firstPartyAuthorSignature.uid === actor.uid) {
        throw new BackendHttpError(
          403,
          'FORBIDDEN',
          'The same account cannot sign as both author and publisher.',
        );
      }
      if (
        input.approvedRevision !== preDoc.approvedRevision ||
        input.approvedCanonicalSha256 !== preDoc.approvedCanonicalSha256
      ) {
        throw new BackendHttpError(409, 'APPROVAL_STALE', 'Agreement approval has changed.');
      }
      assertCurrentApproval(preDoc, nowIso);
      assertExpectedRevision(preDoc.revision, input.expectedRevision, 'Publishing request');

      if (!privateStorage || typeof privateStorage.putImmutable !== 'function') {
        throw new BackendHttpError(
          503,
          'AGREEMENT_STORAGE_UNAVAILABLE',
          'Immutable agreement storage is not configured.',
        );
      }

      const pubSig = consentEvidence(actor, typedName, nowIso, preDoc, 'publisher', appearance);
      const authorSig = preDoc.firstPartyAuthorSignature;
      const approvedPayload = buildServerCanonicalAgreementPayload(preDoc, {
        approvedRevision: preDoc.approvedRevision,
      });
      const executionRef = `AST-EXEC-${cleanId}-R${preDoc.approvedRevision}`;
      const evidenceSha256 = evidenceDigest({
        payload: approvedPayload,
        authorSignature: authorSig,
        publisherSignature: pubSig,
        executionRef,
      });
      const pdfBytes = validatePdfBytes(
        await resolvePdfRenderer()({
          payload: approvedPayload,
          authorSignature: authorSig,
          publisherSignature: pubSig,
          executionRef,
          evidenceSha256,
        }),
      );
      const pdfSha256 = digestBytes(pdfBytes);
      const archiveId = archiveDocIdFor(cleanId, preDoc.approvedRevision);
      const objectKey = `agreement-pdfs/${cleanId}/rev-${preDoc.approvedRevision}.pdf`;
      const generation = await privateStorage.putImmutable(
        objectKey,
        pdfBytes,
        'application/pdf',
        pdfSha256,
      );

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');
        if (current.agreementExecuted || current.stage !== 'awaiting_signature') {
          throw new BackendHttpError(409, 'REVISION_CONFLICT', 'Agreement state changed concurrently.');
        }
        assertCurrentApproval(current, nowIso);

        const terms = ensureAgreementTerms(current);
        const archiveDoc = {
          id: archiveId,
          agreementId: cleanId,
          authorId: current.authorId ?? null,
          authorUid: authorSig.uid,
          revision: current.approvedRevision,
          approvedCanonicalSha256: current.approvedCanonicalSha256,
          canonicalAgreementSha256: current.approvedCanonicalSha256,
          executedAgreementRef: executionRef,
          evidenceSha256,
          executedAt: nowIso,
          agreedAmountPaise: current.agreedTotalPaise,
          currency: 'INR',
          verifiedSignatureStatus: 'first_party_electronic_acceptance',
          executionMethod: 'first_party_electronic_acceptance',
          artifactStatus: 'signed_pdf_archived',
          artifact: {
            objectKey,
            generation,
            mimeType: 'application/pdf',
            sizeBytes: pdfBytes.length,
            sha256: pdfSha256,
          },
          authorSignature: authorSig,
          publisherSignature: pubSig,
          approvedPayload,
          createdAt: nowIso,
          createdByUid: actor.uid,
        };

        const executedRecord = {
          revision: current.approvedRevision,
          executedAt: nowIso,
          actorUid: actor.uid,
          actorName: typedName,
          executedAgreementRef: executionRef,
          approvedCanonicalSha256: current.approvedCanonicalSha256,
          canonicalAgreementSha256: current.approvedCanonicalSha256,
          serverVerificationId: archiveId,
          accountId: authorSig.uid,
          purchaseIntentId: null,
          agreedAmountPaise: current.agreedTotalPaise,
          currency: 'INR',
          verifiedSignatureStatus: 'first_party_electronic_acceptance',
          executionMethod: 'first_party_electronic_acceptance',
          executionArchiveId: archiveId,
          approvedPayload,
          terms: structuredClone(terms),
        };

        const nextDoc = {
          ...current,
          stage: 'verified_execution',
          firstPartyPublisherSignature: pubSig,
          executionMethod: 'first_party_electronic_acceptance',
          executionArchiveId: archiveId,
          agreementExecuted: true,
          agreementExecutedAt: nowIso,
          executedAgreementRef: executionRef,
          canonicalAgreementSha256: current.approvedCanonicalSha256,
          executionVerificationId: archiveId,
          paymentReady: true,
          historicalExecutedSnapshots: [
            ...(Array.isArray(current.historicalExecutedSnapshots)
              ? current.historicalExecutedSnapshots
              : []),
            executedRecord,
          ],
          revision: current.revision + 1,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        if (current.authorId) {
          await activateCanonicalAuthorProfileInTransaction(tx, {
            authorId: current.authorId,
            agreementId: executionRef,
            agreementDetails: {
              fullName: current.authorName,
              penName: current.penName,
              email: current.authorEmail,
              phone: current.authorPhone,
              projectId: current.projectId ?? null,
            },
            actor,
            atIso: nowIso,
          });
        }

        tx.create(`${AGREEMENT_EXECUTION_ARCHIVE_COLLECTION}/${archiveId}`, archiveDoc);
        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.publisher_countersigned',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            executionArchiveId: archiveId,
            executedAgreementRef: executionRef,
            approvedRevision: current.approvedRevision,
            nextRevision: nextDoc.revision,
          },
        });
        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async downloadAgreementPdf(actor, requestId, revision) {
      const cleanId = assertValidRequestId(requestId);
      if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid revision number is required.');
      }
      const isStaff = hasCapability(actor, 'publishing_request:read_all');
      const account = isStaff ? null : await resolveLinkedAccount(db.getDoc, actor, cleanId);
      const archiveId = archiveDocIdFor(cleanId, revision);
      const snap = await db.getDoc(`${AGREEMENT_EXECUTION_ARCHIVE_COLLECTION}/${archiveId}`);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Executed agreement archive not found.');
      }
      const archive = snap.data();
      if (!isStaff && (!account.authorId || archive.authorId !== account.authorId ||
          archive.authorUid !== actor.uid || archive.authorSignature?.uid !== actor.uid)) {
        throw new BackendHttpError(403, 'FORBIDDEN', 'This signed copy belongs to another account.');
      }
      if (
        archive.agreementId !== cleanId || archive.revision !== revision ||
        archive.artifact?.objectKey !== `agreement-pdfs/${cleanId}/rev-${revision}.pdf` ||
        !archive.artifact?.generation ||
        archive.artifactStatus !== 'signed_pdf_archived' ||
        !archive.artifact?.objectKey ||
        !archive.artifact?.sha256
      ) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Signed PDF artifact is not available.');
      }
      if (!privateStorage || typeof privateStorage.get !== 'function') {
        throw new BackendHttpError(503, 'AGREEMENT_STORAGE_UNAVAILABLE', 'Agreement storage unavailable.');
      }
      const bytes = await privateStorage.get(archive.artifact.objectKey, archive.artifact.generation);
      if (!Buffer.isBuffer(bytes) || digestBytes(bytes) !== archive.artifact.sha256) {
        throw new BackendHttpError(
          409,
          'AGREEMENT_PDF_TAMPERED',
          'Archived agreement PDF failed integrity verification.',
        );
      }
      return {
        name: `${cleanId}-rev${revision}.pdf`,
        sha256: archive.artifact.sha256,
        base64: bytes.toString('base64'),
      };
    },

    async listAgreementPlans(actor) {
      assertAuthorized(actor, 'publishing_request:read_all');
      const { catalog } = await resolveEffectivePlanCatalog(actor);
      if (Object.keys(catalog).length === 0) {
        throw new BackendHttpError(
          503,
          'PLAN_CATALOG_UNAVAILABLE',
          'Authoritative publishing plan catalog is unavailable.',
        );
      }
      return {
        plans: Object.values(catalog)
          .filter((entry) => entry && entry.active === true)
          .map(formatPlanForApi),
      };
    },

    async switchAgreementPlan(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Plan switch payload is required.');
      }
      if (input.confirmReset !== true) {
        throw new BackendHttpError(
          400,
          'RESET_CONFIRMATION_REQUIRED',
          'Explicit confirmation is required before switching the publishing plan and resetting draft terms.',
        );
      }
      const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
      if (reason.length < 3 || reason.length > 500) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'A reason (3–500 characters) is required.');
      }
      const { catalog } = await resolveEffectivePlanCatalog(actor);
      if (Object.keys(catalog).length === 0) {
        throw new BackendHttpError(503, 'PLAN_CATALOG_UNAVAILABLE', 'Authoritative plan catalog unavailable.');
      }
      const planId = typeof input.planId === 'string' ? input.planId.trim() : '';
      const catalogEntry = Object.hasOwn(catalog, planId) ? catalog[planId] : null;
      if (!catalogEntry || catalogEntry.active !== true || catalogEntry.planId !== planId) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Select a valid authoritative publishing plan.');
      }
      if (String(input.planVersion ?? '') !== String(catalogEntry.version)) {
        throw new BackendHttpError(
          409,
          'PLAN_VERSION_STALE',
          'Plan version is stale. Refresh available plans.',
        );
      }
      const isInternalTest = isZeroDueTestCatalogEntry(catalogEntry);

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (current.selectedPlanSnapshot?.planId === paidId || catalogEntry.planId === paidId)
          throw new BackendHttpError(409,'TEST_PLAN_FIXED','Test plans cannot be exchanged.');
        if (current.agreementExecuted) {
          throw new BackendHttpError(409, 'AGREEMENT_IMMUTABLE', 'Executed agreements cannot change plans.');
        }
        if (TERMINAL_STAGES.has(current.stage)) {
          throw new BackendHttpError(409, 'REQUEST_TERMINAL', 'Closed agreements cannot change plans.');
        }
        const currentDraftVersion = current.legalDraft?.version ?? 0;
        if (input.expectedDraftVersion !== currentDraftVersion) {
          throw new BackendHttpError(
            409,
            'DRAFT_CONFLICT',
            'Legal draft changed concurrently. Reload before switching plan.',
          );
        }

        const actorName =
          typeof input.actorName === 'string' && input.actorName.trim()
            ? input.actorName.trim().slice(0, 120)
            : (current.coordinatorName || actor.email || actor.uid);

        const nextSnapshot = {
          ...structuredClone(catalogEntry),
          capturedAt: nowIso,
        };
        const nextTerms = buildInitialAgreementTerms(
          catalogEntry,
          current.standardTermsRef || DEFAULT_STANDARD_TERMS_REF,
          nowIso,
          actor.uid,
          actorName,
        );
        const nextRevision = current.revision + 1;
        const existingRevisions = Array.isArray(current.agreementRevisions)
          ? current.agreementRevisions
          : [];

        const nextDoc = {
          ...current,
          originalPlanSnapshot:
            current.originalPlanSnapshot ?? structuredClone(current.selectedPlanSnapshot),
          selectedPlanSnapshot: nextSnapshot,
          agreementTerms: nextTerms,
          agreedTotalPaise: catalogEntry.basePricePaise,
          isInternalTestRecord: isInternalTest,
          testEnvironmentOnly: isInternalTest,
          excludeFromCommercialReporting: isInternalTest,
          stage: 'revised_agreement',
          approvedRevision: null,
          approvedAt: null,
          approvedByUid: null,
          approvedCanonicalSha256: null,
          approvedLegalText: null,
          approvedExecutionMode: null,
          approvedSignatureOrder: null,
          signingWindowExpiresAt: null,
          authorAgreementReview: null,
          firstPartyPublisherSignature: null,
          firstPartyAuthorSignature: null,
          legalDraft: {
            text: '',
            version: currentDraftVersion + 1,
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          },
          agreementRevisions: [
            ...existingRevisions,
            {
              revision: nextRevision,
              at: nowIso,
              actorUid: actor.uid,
              actorName,
              summary: `Switched plan to ${catalogEntry.planName}: ${reason}`,
              stage: 'revised_agreement',
              agreedTotalPaise: catalogEntry.basePricePaise,
              approved: false,
              approvedCanonicalSha256: null,
              previousPlanSnapshot: structuredClone(current.selectedPlanSnapshot),
              selectedPlanSnapshot: structuredClone(nextSnapshot),
              planAtRevision: {
                planId: catalogEntry.planId,
                planName: catalogEntry.planName,
                version: String(catalogEntry.version),
                basePricePaise: catalogEntry.basePricePaise,
              },
              terms: structuredClone(nextTerms),
            },
          ],
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        appendAuditEventInTransaction(tx, {
          collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.plan_switched',
          actor,
          requestId: cleanId,
          occurredAt: nowIso,
          metadata: {
            previousPlanId: current.selectedPlanSnapshot?.planId ?? null,
            nextPlanId: catalogEntry.planId,
            nextAgreedTotalPaise: catalogEntry.basePricePaise,
            reason,
            nextRevision,
          },
        });
        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async saveLegalDraft(actor, requestId, input) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = assertValidRequestId(requestId);
      if (!input || typeof input !== 'object' || typeof input.text !== 'string') {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Legal draft text is required.');
      }
      if (input.text.length > 100_000) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Legal draft exceeds maximum length.');
      }

      const nowIso = getNowIso();

      const updated = await db.runTransaction(async (tx) => {
        const path = `${PUBLISHING_REQUEST_COLLECTION}/${cleanId}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Publishing request not found.');
        }
        const current = snap.data();
        assertExpectedRevision(current.revision, input.expectedRevision, 'Publishing request');

        if (
          current.agreementExecuted ||
          current.stage === 'awaiting_signature' ||
          TERMINAL_STAGES.has(current.stage)
        ) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_LOCKED',
            'This agreement is locked. Open a new revision before editing the legal draft.',
          );
        }

        const currentDraftVersion = current.legalDraft?.version ?? 0;
        if (input.expectedDraftVersion !== currentDraftVersion) {
          throw new BackendHttpError(
            409,
            'DRAFT_CONFLICT',
            'Legal draft was updated elsewhere. Reload before saving.',
          );
        }

        const nextDoc = {
          ...current,
          legalDraft: {
            text: input.text,
            version: currentDraftVersion + 1,
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          },
          updatedAt: nowIso,
          updatedByUid: actor.uid,
        };

        tx.set(path, nextDoc);
        return nextDoc;
      });

      return projectForCaller(actor, updated);
    },

    async assessAgreementMigration(actor, input) {
      assertAuthorized(actor, 'publishing_request:read_all');
      if (!input || !Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Provide 1–100 items to assess.');
      }
      const nowIso = getNowIso();
      const results = [];
      for (const item of input.items) {
        const source = item?.source;
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        if ((source !== 'legacy' && source !== 'canonical') || !DOC_ID_RE.test(id)) {
          throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid migration assessment item.');
        }
        if (source === 'legacy') {
          const snap = await db.getDoc(`agreements/${id}`);
          if (!snap.exists) {
            results.push({ source, id, classification: 'not_found' });
          } else {
            const data = snap.data();
            results.push({
              source,
              id,
              classification:
                data?.status === 'signed_and_executed'
                  ? 'legacy_execution_unverified'
                  : 'legacy_draft',
            });
          }
        } else {
          const snap = await db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${id}`);
          if (!snap.exists) {
            results.push({ source, id, classification: 'not_found' });
          } else {
            const data = snap.data();
            let classification = 'canonical_in_progress';
            if (data?.agreementExecuted) {
              const archiveId = data.executionArchiveId;
              const archiveSnap = typeof archiveId === 'string' && DOC_ID_RE.test(archiveId)
                ? await db.getDoc(`${AGREEMENT_EXECUTION_ARCHIVE_COLLECTION}/${archiveId}`) : null;
              const archive = archiveSnap?.exists ? archiveSnap.data() : null;
              const verificationId = archive?.serverVerificationId ??
                (archive?.executionMethod === 'first_party_electronic_acceptance' ? archive.id : null);
              const valid = Boolean(archive && archive.agreementId === data.id &&
                archive.canonicalAgreementSha256 === data.canonicalAgreementSha256 &&
                archive.executedAgreementRef === data.executedAgreementRef &&
                verificationId && verificationId === data.executionVerificationId);
              classification = valid ? 'canonical_execution_archived' : 'canonical_execution_archive_missing';
            } else if (data?.stage === 'awaiting_signature' && data?.approvedCanonicalSha256) {
              try {
                assertCurrentApproval(data, nowIso);
                classification = 'current_approval';
              } catch {
                classification = 'stale_approval';
              }
            }
            results.push({ source, id, classification });
          }
        }
      }
      return { dryRun: true, assessedAt: nowIso, results };
    },

    async getExecutionArchive(actor, requestId, revision) {
      assertAuthorized(actor, 'publishing_request:read_all');
      const cleanId = assertValidRequestId(requestId);
      if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid revision number is required.');
      }
      const archiveId = archiveDocIdFor(cleanId, revision);
      const snap = await db.getDoc(`${AGREEMENT_EXECUTION_ARCHIVE_COLLECTION}/${archiveId}`);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Execution archive not found.');
      }
      return structuredClone(snap.data());
    },
  };
}
