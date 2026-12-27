import { randomUUID } from 'node:crypto';
import { BackendHttpError, assertAuthorized } from '../foundation/auth.mjs';
import {
  appendAuditEventInTransaction,
  executeIdempotentInTransaction,
  hashPayloadCanonical,
} from '../foundation/transactions.mjs';
import {
  buildCanonicalIdentityMapping,
  prepareInactiveAuthorAccountRecord,
  verifyIndependentFirebaseUidOwnership,
} from '../foundation/identityVerification.mjs';
import {
  PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION,
  PUBLISHING_REQUEST_AUDIT_COLLECTION,
  PUBLISHING_REQUEST_COLLECTION,
} from '../publishing-requests/repository.mjs';
import {
  AUTHOR_ACCOUNTS_COLLECTION,
  AUTHOR_IDENTITY_MAPPING_COLLECTION,
  CRM_AUDIT_COLLECTION,
  CRM_AUTHOR_COLLECTION,
  CRM_AUTHOR_EMAIL_KEY_COLLECTION,
  CRM_DEFAULT_LIST_LIMIT,
  CRM_MAX_LIST_LIMIT,
  buildAuthorEmailKeyPath,
  buildAuthorNameKeyPath,
} from '../crm/repository.mjs';

/**
 * Trusted Offline Author Registration Service (Fast Track 1B).
 *
 * Replaces the preview-only offline registration boundary with a server-authoritative
 * transactional workflow that:
 * - Supports new offline authors, existing author profiles, and existing bookstore customers.
 * - Captures an immutable publishing plan snapshot from the canonical plan catalog
 *   (fails closed with 503 PLAN_CATALOG_UNAVAILABLE when unconfigured).
 * - Validates negotiated amounts, advance amounts, and flexible installment schedules
 *   in exact integer INR paise.
 * - Reuses Fast Track 1A `publishing_requests` and agreement terms contracts.
 * - Prepares canonical `author_identity_mappings/{authorId}` (and inactive `author_accounts/{uid}`
 *   ONLY when Firebase UID ownership is independently verified).
 *
 * CRITICAL Fast Track 1B SAFETY INVARIANTS:
 * - NEVER activates author workspace access (`authorWorkspaceActivated: false`, `authorWorkspaceEligible: false`).
 * - NEVER grants the `author` platform role.
 * - NEVER confirms payments (`paymentConfirmed: false`, `paymentReady: false`).
 * - NEVER creates unauthorized publishing projects (`projectCreated: false`).
 * - Preserves bookstore customer capability strictly independently.
 */

export const AUTHOR_REGISTRATION_COLLECTION = 'author_registrations';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PAISE = 10_000_000_000; // ₹10 crore safety cap

const VALID_MODES = new Set(['new_author', 'existing_author', 'existing_customer']);
const VALID_SOURCES = new Set(['offline', 'whatsapp', 'office', 'existing_member']);
const VALID_AGREEMENT_STATUSES = new Set([
  'draft',
  'sent_for_signature',
  'pending_canonical_verification',
]);
const VALID_PAYMENT_MODES = new Set(['full', 'advance', 'installments', 'milestone']);

function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeBookTitleKey(title) {
  return String(title ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildActiveRequestKeyPath(authorEmail, bookTitle) {
  const hash = hashPayloadCanonical([normalizeEmail(authorEmail), normalizeBookTitleKey(bookTitle)]);
  return `${PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION}/${hash}`;
}

function assertBoundedString(value, field, { min = 0, max = 300, required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', `${field} is required.`);
    }
    return '';
  }
  if (typeof value !== 'string') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (required && trimmed.length < Math.max(1, min)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${field} is required.`);
  }
  if (trimmed.length > max) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `${field} must be ${max} characters or fewer.`,
    );
  }
  return trimmed;
}

function assertValidDocId(id, label) {
  const clean = typeof id === 'string' ? id.trim() : '';
  if (!DOC_ID_RE.test(clean)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${label} is invalid.`);
  }
  return clean;
}

function assertNonNegativePaise(value, field) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PAISE) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a non-negative integer amount in INR paise.`,
    );
  }
  return value;
}

function validateFlexiblePaymentSchedule(rawSchedule, negotiatedAmountPaise) {
  if (!rawSchedule || typeof rawSchedule !== 'object') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'flexiblePaymentSchedule is required.');
  }
  if (!VALID_PAYMENT_MODES.has(rawSchedule.mode)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid payment schedule mode.');
  }
  const summary = assertBoundedString(rawSchedule.summary, 'flexiblePaymentSchedule.summary', {
    required: true,
    max: 400,
  });
  if (!Array.isArray(rawSchedule.installments) || rawSchedule.installments.length === 0) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'At least one payment installment is required.',
    );
  }
  if (rawSchedule.installments.length > 24) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'Payment schedule supports at most 24 installments.',
    );
  }

  let totalPaise = 0;
  const installments = rawSchedule.installments.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', `Installment #${idx + 1} is invalid.`);
    }
    const label = assertBoundedString(item.label, `installments[${idx}].label`, {
      required: true,
      max: 120,
    });
    const amountPaise = assertNonNegativePaise(
      item.amountPaise,
      `installments[${idx}].amountPaise`,
    );
    let dueDate = null;
    if (item.dueDate !== undefined && item.dueDate !== null && item.dueDate !== '') {
      if (typeof item.dueDate !== 'string' || !ISO_DATE_RE.test(item.dueDate.trim())) {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          `installments[${idx}].dueDate must be formatted as YYYY-MM-DD.`,
        );
      }
      dueDate = item.dueDate.trim();
    }
    const trigger = assertBoundedString(item.trigger ?? '', `installments[${idx}].trigger`, {
      max: 160,
    });
    totalPaise += amountPaise;
    return {
      id: item.id && DOC_ID_RE.test(String(item.id)) ? String(item.id) : `INST-${String(idx + 1).padStart(2, '0')}`,
      label,
      amountPaise,
      dueDate,
      trigger,
    };
  });

  if (totalPaise !== negotiatedAmountPaise) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `Payment schedule installments total (${totalPaise} paise) must match negotiated amount (${negotiatedAmountPaise} paise).`,
    );
  }

  return {
    mode: rawSchedule.mode,
    summary,
    installments,
  };
}

function resolveCanonicalPlanSnapshot(planCatalog, planId, capturedAt) {
  if (!planCatalog || typeof planCatalog !== 'object') {
    throw new BackendHttpError(
      503,
      'PLAN_CATALOG_UNAVAILABLE',
      'Canonical publishing plan catalog is unavailable. Offline registration fails closed until plan metadata is connected.',
    );
  }
  const cleanPlanId = assertBoundedString(planId, 'planId', { required: true, max: 64 });
  const plan =
    typeof planCatalog.getPlan === 'function'
      ? planCatalog.getPlan(cleanPlanId)
      : Object.hasOwn(planCatalog, cleanPlanId)
        ? planCatalog[cleanPlanId]
        : null;

  if (!plan || typeof plan !== 'object' || plan.active === false) {
    throw new BackendHttpError(
      400,
      'INVALID_PLAN',
      `Publishing plan "${cleanPlanId}" was not found or is inactive in the canonical plan catalog.`,
    );
  }
  if (
    (plan.currency && plan.currency !== 'INR') ||
    !Number.isSafeInteger(plan.basePricePaise) ||
    plan.basePricePaise <= 0
  ) {
    throw new BackendHttpError(
      503,
      'PLAN_CATALOG_UNAVAILABLE',
      'Canonical publishing plan snapshot is invalid.',
    );
  }

  return {
    planId: cleanPlanId,
    planName: String(plan.planName ?? cleanPlanId),
    version: plan.version ? String(plan.version) : '1.0.0',
    basePricePaise: plan.basePricePaise,
    currency: 'INR',
    includedServices: Array.isArray(plan.includedServices)
      ? plan.includedServices.map((s) => String(s))
      : [],
    deliverables: Array.isArray(plan.deliverables) ? plan.deliverables.map((d) => String(d)) : [],
    includedAuthorCopies: Number.isSafeInteger(plan.includedAuthorCopies)
      ? plan.includedAuthorCopies
      : 0,
    royaltyTerms: String(plan.royaltyTerms ?? '100% net profit royalty'),
    publishingTimeline: String(plan.publishingTimeline ?? '45 days'),
    capturedAt,
  };
}

function encodeCursor(createdAt, id) {
  return Buffer.from(JSON.stringify({ c: createdAt, i: id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    if (
      typeof parsed?.c === 'string' &&
      parsed.c.length <= 40 &&
      typeof parsed?.i === 'string' &&
      DOC_ID_RE.test(parsed.i)
    ) {
      return [parsed.c, parsed.i];
    }
  } catch {
    // Fall through
  }
  throw new BackendHttpError(400, 'INVALID_CURSOR', 'Pagination cursor is invalid.');
}

export function createOfflineAuthorRegistrationService({
  db,
  planCatalog = null,
  identityVerifier = null,
  clock = () => new Date(),
  idGenerator = () => randomUUID(),
}) {
  if (!db) {
    throw new Error('Offline author registration service requires a Firestore persistence adapter.');
  }

  function nowIso() {
    return clock().toISOString();
  }

  async function registerOfflineAuthor(actor, rawInput, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'author_registration:manage');

    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const registrationMode = input.registrationMode;
    if (!VALID_MODES.has(registrationMode)) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'registrationMode must be new_author, existing_author, or existing_customer.',
      );
    }

    const source = input.source;
    if (!VALID_SOURCES.has(source)) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'source must be offline, whatsapp, office, or existing_member.',
      );
    }

    const existingAuthorId = input.existingAuthorId
      ? assertValidDocId(input.existingAuthorId, 'existingAuthorId')
      : null;
    if (registrationMode === 'existing_author' && !existingAuthorId) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'existingAuthorId is required when registrationMode is existing_author.',
      );
    }

    const customerAccountId = input.customerAccountId
      ? assertValidDocId(input.customerAccountId, 'customerAccountId')
      : null;
    if (registrationMode === 'existing_customer' && !customerAccountId) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'customerAccountId is required when registrationMode is existing_customer.',
      );
    }

    const authorName = assertBoundedString(input.authorName, 'authorName', {
      required: true,
      max: 120,
    });
    const authorEmail = normalizeEmail(
      assertBoundedString(input.authorEmail, 'authorEmail', { required: true, max: 254 }),
    );
    if (!EMAIL_RE.test(authorEmail)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid authorEmail is required.');
    }
    const authorPhone = assertBoundedString(input.authorPhone ?? '', 'authorPhone', { max: 30 });
    const bookTitle = assertBoundedString(input.bookTitle, 'bookTitle', {
      required: true,
      max: 180,
    });

    const agreementRef = assertBoundedString(input.agreementRef, 'agreementRef', {
      required: true,
      max: 120,
    });
    const agreementStatus = input.agreementStatus;
    if (!VALID_AGREEMENT_STATUSES.has(agreementStatus)) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'Offline registration agreementStatus must be draft, sent_for_signature, or pending_canonical_verification.',
      );
    }

    const negotiatedAmountPaise = assertNonNegativePaise(
      input.negotiatedAmountPaise,
      'negotiatedAmountPaise',
    );
    if (negotiatedAmountPaise <= 0) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'negotiatedAmountPaise must be greater than zero.',
      );
    }
    const advanceAmountPaise = assertNonNegativePaise(
      input.advanceAmountPaise,
      'advanceAmountPaise',
    );
    if (advanceAmountPaise > negotiatedAmountPaise) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'advanceAmountPaise cannot exceed negotiatedAmountPaise.',
      );
    }

    const flexiblePaymentSchedule = validateFlexiblePaymentSchedule(
      input.flexiblePaymentSchedule,
      negotiatedAmountPaise,
    );

    const coordinatorUid = input.coordinatorUid
      ? assertValidDocId(input.coordinatorUid, 'coordinatorUid')
      : actor.uid;
    const coordinatorName = assertBoundedString(
      input.coordinatorName ?? actor.email ?? 'Coordinator',
      'coordinatorName',
      { required: true, max: 120 },
    );
    const specialConditions = assertBoundedString(
      input.specialConditions ?? '',
      'specialConditions',
      { max: 1500 },
    );
    const actorName = assertBoundedString(
      input.actorName ?? coordinatorName,
      'actorName',
      { max: 120 },
    );

    const ts = nowIso();
    // Fail closed if canonical plan catalog is unavailable
    const selectedPlanSnapshot = resolveCanonicalPlanSnapshot(planCatalog, input.planId, ts);

    // Independently verify Firebase UID if supplied (rejects unverified manual entries!)
    const verifiedIdentity = await verifyIndependentFirebaseUidOwnership({
      firebaseUid: input.firebaseUid,
      expectedEmail: authorEmail,
      identityVerifier,
    });

    const payloadHash = hashPayloadCanonical({
      registrationMode,
      source,
      existingAuthorId,
      customerAccountId,
      firebaseUid: verifiedIdentity.firebaseUid,
      authorName,
      authorEmail,
      authorPhone,
      bookTitle,
      planId: selectedPlanSnapshot.planId,
      negotiatedAmountPaise,
      advanceAmountPaise,
      agreementRef,
      agreementStatus,
      flexiblePaymentSchedule,
      coordinatorUid,
      coordinatorName,
      specialConditions,
    });

    const authorEmailKeyPath = buildAuthorEmailKeyPath(authorEmail);
    const authorNameKeyPath = buildAuthorNameKeyPath(authorName);
    const activeRequestKeyPath = buildActiveRequestKeyPath(authorEmail, bookTitle);

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: 'offline_author_registration:create',
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          // 1. ALL reads BEFORE ANY writes
          const existingAuthorPath = existingAuthorId
            ? `${CRM_AUTHOR_COLLECTION}/${existingAuthorId}`
            : null;
          const existingMappingPath = existingAuthorId
            ? `${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${existingAuthorId}`
            : null;
          const accountPath = verifiedIdentity.verified
            ? `${AUTHOR_ACCOUNTS_COLLECTION}/${verifiedIdentity.firebaseUid}`
            : null;

          const [
            existingAuthorSnap,
            authorEmailKeySnap,
            activeReqKeySnap,
            existingMappingSnap,
            accountSnap,
          ] = await Promise.all([
            existingAuthorPath ? tx.get(existingAuthorPath) : Promise.resolve(null),
            tx.get(authorEmailKeyPath),
            tx.get(activeRequestKeyPath),
            existingMappingPath ? tx.get(existingMappingPath) : Promise.resolve(null),
            accountPath ? tx.get(accountPath) : Promise.resolve(null),
          ]);

          // 2. Validate transactional invariants
          if (registrationMode === 'existing_author' && !existingAuthorSnap?.exists) {
            throw new BackendHttpError(
              404,
              'AUTHOR_NOT_FOUND',
              `Existing author "${existingAuthorId}" not found.`,
            );
          }

          if (registrationMode === 'new_author' && authorEmailKeySnap.exists && authorEmailKeySnap.data()?.authorId) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_AUTHOR_PROFILE',
              'An author profile already exists for this email. Use existing_author mode instead.',
              { existingAuthorId: authorEmailKeySnap.data().authorId },
            );
          }

          if (activeReqKeySnap.exists && activeReqKeySnap.data()?.active === true) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_ACTIVE_REQUEST',
              'An active publishing request already exists for this author email and book title.',
              { existingRequestId: activeReqKeySnap.data()?.requestId ?? null },
            );
          }

          // For existing_customer, allow linking to an already-existing author with same email if present, or creating a new author profile cleanly while preserving independent customer capability.
          let targetAuthorId;
          let existingAuthorDoc = existingAuthorSnap?.exists ? existingAuthorSnap.data() : null;
          let existingMappingDoc = existingMappingSnap?.exists ? existingMappingSnap.data() : null;

          if (registrationMode === 'existing_author') {
            targetAuthorId = existingAuthorId;
          } else if (
            registrationMode === 'existing_customer' &&
            authorEmailKeySnap.exists &&
            authorEmailKeySnap.data()?.authorId
          ) {
            // Read the existing author doc? Avoid post-branch reads by rejecting ambiguity cleanly:
            throw new BackendHttpError(
              409,
              'DUPLICATE_AUTHOR_PROFILE',
              'This bookstore customer already has an author profile. Register using existing_author mode with existingAuthorId.',
              { existingAuthorId: authorEmailKeySnap.data().authorId },
            );
          } else {
            targetAuthorId = `AUTH-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()}`;
          }

          const requestId = `PREQ-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()}`;
          const registrationId = `OREG-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()}`;

          // Compute discount or additional adjustment cleanly in integer paise relative to canonical plan snapshot
          const basePaise = selectedPlanSnapshot.basePricePaise;
          const negotiatedDiscountPaise =
            negotiatedAmountPaise < basePaise ? basePaise - negotiatedAmountPaise : 0;
          const additionalServices =
            negotiatedAmountPaise > basePaise
              ? [
                  {
                    id: 'SVC-CUSTOM-01',
                    name: 'Custom offline publishing scope adjustment',
                    pricePaise: negotiatedAmountPaise - basePaise,
                  },
                ]
              : [];

          const agreementTerms = {
            standardTermsRef: agreementRef,
            additionalServices,
            negotiatedDiscountPaise,
            customizedDeliverables: [...selectedPlanSnapshot.deliverables],
            includedAuthorCopies: selectedPlanSnapshot.includedAuthorCopies,
            royaltyTerms: selectedPlanSnapshot.royaltyTerms,
            publishingTimeline: selectedPlanSnapshot.publishingTimeline,
            specialConditions,
            flexiblePaymentSchedule,
            agreedTotalPaise: negotiatedAmountPaise,
            currency: 'INR',
            updatedAt: ts,
            updatedByUid: actor.uid,
            updatedByName: actorName,
          };

          // Map offline registration agreementStatus into Fast Track 1A stage (NEVER signed/executed/paid!)
          const initialRequestStage =
            agreementStatus === 'sent_for_signature' ||
            agreementStatus === 'pending_canonical_verification'
              ? 'awaiting_signature'
              : 'revised_agreement';

          const publishingRequestDoc = {
            schemaVersion: '1.0.0',
            id: requestId,
            source,
            stage: initialRequestStage,
            authorId: targetAuthorId,
            authorUid: verifiedIdentity.verified ? verifiedIdentity.firebaseUid : null,
            authorName,
            authorEmail,
            authorPhone,
            bookTitle,
            manuscriptSummary: '',
            standardTermsRef: agreementRef,
            customRequirements: specialConditions,
            selectedPlanSnapshot,
            agreementTerms,
            agreedTotalPaise: negotiatedAmountPaise,
            currency: 'INR',
            requestedChanges: [],
            consultations: [],
            messages: [],
            agreementRevisions: [
              {
                revision: 1,
                at: ts,
                actorUid: actor.uid,
                actorName,
                summary: `Offline registration (${registrationMode}) — agreement ${agreementRef} (${agreementStatus})`,
                stage: initialRequestStage,
                agreedTotalPaise: negotiatedAmountPaise,
                approved: false,
                approvedCanonicalSha256: null,
                terms: agreementTerms,
              },
            ],
            historicalExecutedSnapshots: [],
            coordinatorUid,
            coordinatorName,
            followUpDate: null,
            authorVisibleResponse: '',
            internalNotes: `Registered via offline registration ${registrationId}. Advance arrangement: ${advanceAmountPaise} paise (unconfirmed until verified payment).`,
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
            createdAt: ts,
            createdByUid: actor.uid,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const mergedRequests = Array.from(
            new Set([
              ...(existingAuthorDoc?.linkedPublishingRequestIds ?? []),
              requestId,
            ]),
          );

          const authorDoc = existingAuthorDoc
            ? {
                ...existingAuthorDoc,
                email: existingAuthorDoc.email || authorEmail,
                phone: authorPhone || existingAuthorDoc.phone || '',
                planName: selectedPlanSnapshot.planName,
                customerAccountId: customerAccountId ?? existingAuthorDoc.customerAccountId ?? null,
                linkedPublishingRequestIds: mergedRequests,
                coordinatorUid,
                coordinatorName,
                identityStatus: verifiedIdentity.verified
                  ? 'verified_identity_prepared'
                  : existingAuthorDoc.identityStatus || 'unlinked_pending_verification',
                revision: (existingAuthorDoc.revision ?? 1) + 1,
                updatedAt: ts,
                updatedByUid: actor.uid,
              }
            : {
                schemaVersion: '1.0.0',
                id: targetAuthorId,
                name: authorName,
                email: authorEmail,
                phone: authorPhone,
                whatsapp: authorPhone,
                primaryBookTitle: bookTitle,
                penName: '',
                planName: selectedPlanSnapshot.planName,
                sourceLeadId: null,
                registrationSource: source,
                customerAccountId,
                linkedPublishingRequestIds: mergedRequests,
                linkedProjectIds: [],
                coordinatorUid,
                coordinatorName,
                status: 'onboarding',
                identityStatus: verifiedIdentity.verified
                  ? 'verified_identity_prepared'
                  : 'unlinked_pending_verification',
                revision: 1,
                createdAt: ts,
                createdByUid: actor.uid,
                updatedAt: ts,
                updatedByUid: actor.uid,
              };

          const bookstoreCustomerEligible = Boolean(
            registrationMode === 'existing_customer' ||
              source === 'existing_member' ||
              customerAccountId ||
              existingAuthorDoc?.customerAccountId,
          );

          const identityMapping = buildCanonicalIdentityMapping({
            authorId: targetAuthorId,
            authorEmail,
            verifiedIdentity,
            customerAccountId: authorDoc.customerAccountId,
            bookstoreCustomerEligible,
            publishingRequestId: requestId,
            existingMapping: existingMappingDoc,
            actorUid: actor.uid,
            nowIso: ts,
          });

          const preparedAccount = verifiedIdentity.verified
            ? prepareInactiveAuthorAccountRecord({
                existingAccountDoc: accountSnap?.exists ? accountSnap.data() : null,
                firebaseUid: verifiedIdentity.firebaseUid,
                authorId: targetAuthorId,
                authorEmail,
                phone: authorPhone,
                customerAccountId: authorDoc.customerAccountId,
                bookstoreCustomerEligible,
                registrationSource: source,
                actorUid: actor.uid,
                nowIso: ts,
              })
            : null;

          const registrationDoc = {
            schemaVersion: '1.0.0',
            id: registrationId,
            registrationMode,
            source,
            authorId: targetAuthorId,
            customerAccountId: authorDoc.customerAccountId,
            publishingRequestId: requestId,
            selectedPlanSnapshot,
            negotiatedAmountPaise,
            advanceAmountPaise,
            currency: 'INR',
            agreementRef,
            agreementStatus,
            flexiblePaymentSchedule,
            coordinatorUid,
            coordinatorName,
            authorWorkspaceActivated: false,
            paymentConfirmed: false,
            projectCreated: false,
            identityMapping,
            createdAt: ts,
            createdByUid: actor.uid,
          };

          // 3. Commit ALL writes atomically
          if (existingAuthorDoc) {
            tx.set(`${CRM_AUTHOR_COLLECTION}/${targetAuthorId}`, authorDoc);
          } else {
            tx.create(`${CRM_AUTHOR_COLLECTION}/${targetAuthorId}`, authorDoc);
            tx.set(authorEmailKeyPath, { authorId: targetAuthorId, updatedAt: ts });
            tx.set(authorNameKeyPath, { authorId: targetAuthorId, updatedAt: ts });
          }

          tx.create(`${PUBLISHING_REQUEST_COLLECTION}/${requestId}`, publishingRequestDoc);
          tx.set(activeRequestKeyPath, { active: true, requestId, updatedAt: ts });
          tx.create(`${AUTHOR_REGISTRATION_COLLECTION}/${registrationId}`, registrationDoc);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${targetAuthorId}`, identityMapping);

          if (preparedAccount && accountPath) {
            tx.set(accountPath, preparedAccount);
          }

          appendAuditEventInTransaction(tx, {
            collection: CRM_AUDIT_COLLECTION,
            entityType: 'offline_author_registration',
            entityId: registrationId,
            action: 'offline_author.registered',
            actor,
            requestId,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              registrationMode,
              source,
              authorId: targetAuthorId,
              publishingRequestId: requestId,
              planId: selectedPlanSnapshot.planId,
              negotiatedAmountPaise,
              advanceAmountPaise,
              agreementStatus,
              authorWorkspaceActivated: false,
              paymentConfirmed: false,
              projectCreated: false,
            },
          });

          appendAuditEventInTransaction(tx, {
            collection: PUBLISHING_REQUEST_AUDIT_COLLECTION,
            entityType: 'publishing_request',
            entityId: requestId,
            action: 'publishing_request.created_from_offline_registration',
            actor,
            requestId,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              registrationId,
              authorId: targetAuthorId,
              planId: selectedPlanSnapshot.planId,
              agreedTotalPaise: negotiatedAmountPaise,
            },
          });

          return {
            registration: registrationDoc,
            author: authorDoc,
            publishingRequest: publishingRequestDoc,
            identityMapping,
          };
        },
      });

      return {
        created: !outcome.replayed,
        ...outcome.result,
      };
    });
  }

  async function listRegistrations(actor, query = {}) {
    assertAuthorized(actor, 'crm:read');
    const limit =
      query.limit === undefined || query.limit === null || query.limit === ''
        ? CRM_DEFAULT_LIST_LIMIT
        : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > CRM_MAX_LIST_LIMIT) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        `limit must be an integer between 1 and ${CRM_MAX_LIST_LIMIT}.`,
      );
    }
    const after = decodeCursor(query.cursor);
    const rows = await db.query(AUTHOR_REGISTRATION_COLLECTION, {
      filters: {},
      sort: 'createdAt',
      direction: 'desc',
      after,
      limit: limit + 1,
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
      limit,
    };
  }

  async function getRegistration(actor, registrationId) {
    assertAuthorized(actor, 'crm:read');
    const cleanId = assertValidDocId(registrationId, 'registrationId');
    const snap = await db.getDoc(`${AUTHOR_REGISTRATION_COLLECTION}/${cleanId}`);
    if (!snap.exists) {
      throw new BackendHttpError(404, 'NOT_FOUND', `Registration "${cleanId}" not found.`);
    }
    return snap.data();
  }

  return {
    registerOfflineAuthor,
    listRegistrations,
    getRegistration,
  };
}

// Re-export key collection constant for consistency checks
export { CRM_AUTHOR_EMAIL_KEY_COLLECTION };
