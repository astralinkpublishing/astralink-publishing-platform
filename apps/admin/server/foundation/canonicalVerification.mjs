import { createHash } from 'node:crypto';
import { BackendHttpError } from './auth.mjs';

export const CANONICAL_SHA256_RE = /^sha256:[0-9a-f]{64}$/;
export const SUPPORTED_CURRENCY = 'INR';

/**
 * Deterministic canonical JSON serialization with lexicographically sorted object keys.
 * Produces byte-for-byte identical output to `src/features/commercial/agreementVerification.ts`.
 */
export function canonicalizeJson(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Non-finite number in canonical agreement payload.');
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`).join(',')}}`;
  }
  throw new BackendHttpError(400, 'VALIDATION_ERROR', `Unsupported canonical value type: ${typeof value}`);
}

export function sha256Hex(input) {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Builds the deterministic canonical representation of all legally material
 * agreement terms (all amounts strictly in integer INR paise) plus identity bindings.
 */
export function buildServerCanonicalAgreementPayload(doc, binding = {}) {
  const snap = doc.selectedPlanSnapshot;
  const terms = doc.agreementTerms ?? {
    standardTermsRef: doc.standardTermsRef ?? 'Astralink Standard Publishing Agreement v3.0',
    additionalServices: [],
    negotiatedDiscountPaise: 0,
    customizedDeliverables: snap.deliverables ?? [],
    includedAuthorCopies: snap.includedAuthorCopies ?? 0,
    royaltyTerms: snap.royaltyTerms ?? '',
    publishingTimeline: snap.publishingTimeline ?? '',
    specialConditions: '',
    flexiblePaymentSchedule: {
      mode: 'full',
      summary: '100% upon agreement execution',
      installments: [],
    },
    agreedTotalPaise: doc.agreedTotalPaise,
    currency: SUPPORTED_CURRENCY,
  };

  return {
    schemaVersion: doc.approvedLegalText ? '1.1.0' : '1.0.0',
    ...(doc.approvedLegalText ? {legalDocument: {format:'plain_text',text:doc.approvedLegalText}} : {}),
    ...(doc.approvedExecutionMode === 'first_party' ? {executionMode:'first_party'} : {}),
    ...(doc.approvedSignatureOrder === 'publisher_first' ? {signatureOrder:'publisher_first'} : {}),
    agreementId: String(doc.id).trim(),
    approvedRevision: binding.approvedRevision ?? doc.approvedRevision ?? doc.revision,
    authorId: (binding.authorId ?? doc.authorId ?? null)?.trim?.() || null,
    authorUid: (binding.authorUid ?? doc.authorUid ?? null)?.trim?.() || null,
    accountId: binding.accountId?.trim?.() || null,
    purchaseIntentId: binding.purchaseIntentId?.trim?.() || null,
    executedAgreementRef: binding.executedAgreementRef?.trim?.() || null,
    authorName: String(doc.authorName ?? '').trim(),
    authorEmail: String(doc.authorEmail ?? '').trim().toLowerCase(),
    bookTitle: String(doc.bookTitle ?? '').trim(),
    standardTermsRef: String(terms.standardTermsRef ?? doc.standardTermsRef ?? '').trim(),
    customRequirements: String(doc.customRequirements ?? '').trim(),
    selectedPlanSnapshot: {
      planId: String(snap.planId ?? '').trim(),
      planName: String(snap.planName ?? '').trim(),
      version: String(snap.version ?? '1').trim(),
      basePricePaise: snap.basePricePaise,
      currency: SUPPORTED_CURRENCY,
      includedServices: (snap.includedServices ?? []).map((s) => String(s).trim()),
      deliverables: (snap.deliverables ?? []).map((d) => String(d).trim()),
      includedAuthorCopies: snap.includedAuthorCopies ?? 0,
      royaltyTerms: String(snap.royaltyTerms ?? '').trim(),
      publishingTimeline: String(snap.publishingTimeline ?? '').trim(),
    },
    negotiatedTerms: {
      additionalServices: (terms.additionalServices ?? []).map((s) => ({
        id: String(s.id).trim(),
        name: String(s.name).trim(),
        pricePaise: s.pricePaise,
      })),
      negotiatedDiscountPaise: terms.negotiatedDiscountPaise ?? 0,
      agreedAmountPaise: doc.agreedTotalPaise,
      currency: SUPPORTED_CURRENCY,
      customizedDeliverables: (terms.customizedDeliverables ?? []).map((d) => String(d).trim()),
      includedAuthorCopies: terms.includedAuthorCopies ?? 0,
      royaltyTerms: String(terms.royaltyTerms ?? '').trim(),
      publishingTimeline: String(terms.publishingTimeline ?? '').trim(),
      specialConditions: String(terms.specialConditions ?? '').trim(),
      flexiblePaymentSchedule: {
        mode: terms.flexiblePaymentSchedule?.mode ?? 'full',
        summary: String(terms.flexiblePaymentSchedule?.summary ?? '').trim(),
        installments: (terms.flexiblePaymentSchedule?.installments ?? []).map((row) => ({
          id: String(row.id).trim(),
          label: String(row.label).trim(),
          amountPaise: row.amountPaise,
          dueDate: row.dueDate ?? null,
          trigger: String(row.trigger ?? '').trim(),
        })),
      },
    },
    acceptedRequestedChanges: (doc.requestedChanges ?? [])
      .filter((c) => c.status === 'accepted')
      .map((c) => ({
        id: String(c.id).trim(),
        summary: String(c.summary).trim(),
        decisionNote: String(c.decisionNote ?? '').trim(),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

export function computeServerCanonicalAgreementSha256(doc, binding = {}) {
  const canonical = canonicalizeJson(buildServerCanonicalAgreementPayload(doc, binding));
  return `sha256:${sha256Hex(canonical)}`;
}

/**
 * Fail-closed default Main 30 canonical signature verification adapter.
 * Connected execution-dependent operations remain disabled until the Main 30
 * canonical signature verification service is wired and verified.
 */
export function createFailClosedCanonicalSignatureVerifier() {
  return Object.freeze({
    configured: false,
    provider: 'main30_canonical_signature_unconfigured',
    async verifyExecution() {
      throw new BackendHttpError(
        503,
        'SIGNATURE_VERIFIER_UNAVAILABLE',
        'Main 30 canonical signature verification service is not configured. Execution verification fails closed.',
      );
    },
  });
}

/**
 * Fail-closed default payment provider readiness adapter (Zoho Payments / Zoho Books).
 */
export function createFailClosedPaymentProviderAdapter() {
  return Object.freeze({
    configured: false,
    provider: 'zoho_payments_unconfigured',
    async assertReadyForPayment() {
      throw new BackendHttpError(
        503,
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
        'Payment provider (Zoho Payments / Zoho Books) is not configured. Payment readiness fails closed.',
      );
    },
  });
}

/**
 * Server-side canonical agreement execution verification boundary.
 *
 * Security invariants:
 * 1. Fails closed (503) when the Main 30 canonical signature verifier is missing or unconfigured.
 * 2. NEVER trusts a client-supplied status string or a client-supplied matching SHA-256 hash alone.
 * 3. Independently computes the server canonical SHA-256 digest from persisted integer-paise terms
 *    and requires the trusted verifier to confirm execution against that exact digest and bindings.
 */
export async function verifyCanonicalAgreementExecution({ doc, proof, signatureVerifier }) {
  if (
    !signatureVerifier ||
    signatureVerifier.configured !== true ||
    typeof signatureVerifier.verifyExecution !== 'function'
  ) {
    throw new BackendHttpError(
      503,
      'SIGNATURE_VERIFIER_UNAVAILABLE',
      'Main 30 canonical signature verification service is not configured. Connected execution fails closed.',
    );
  }

  if (!proof || typeof proof !== 'object') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Execution verification request payload is required.');
  }

  const executedAgreementRef =
    typeof proof.executedAgreementRef === 'string' ? proof.executedAgreementRef.trim() : '';
  const accountId = typeof proof.accountId === 'string' ? proof.accountId.trim() : '';
  const purchaseIntentId =
    typeof proof.purchaseIntentId === 'string' ? proof.purchaseIntentId.trim() : '';
  const authorId =
    typeof proof.authorId === 'string' && proof.authorId.trim()
      ? proof.authorId.trim()
      : (doc.authorId ?? '');

  if (!executedAgreementRef || executedAgreementRef.length > 160) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Executed agreement reference is required.');
  }
  if (!accountId || accountId.length > 160) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Verified account ID is required.');
  }
  if (!purchaseIntentId || purchaseIntentId.length > 160) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Purchase intent ID is required.');
  }
  if (doc.authorId && authorId !== doc.authorId) {
    throw new BackendHttpError(
      403,
      'EXECUTION_VERIFICATION_REJECTED',
      'Execution author binding does not match this publishing request.',
    );
  }

  // Explicitly reject client-asserted preview/simulation proofs
  if (
    proof.verificationSource === 'preview_simulation' ||
    proof.verifiedSignatureStatus === 'simulated_preview'
  ) {
    throw new BackendHttpError(
      403,
      'EXECUTION_VERIFICATION_REJECTED',
      'Preview or client-simulated signature status cannot verify connected agreement execution.',
    );
  }

  const expectedCanonicalSha256 = computeServerCanonicalAgreementSha256(doc, {
    approvedRevision: doc.approvedRevision ?? doc.revision,
    authorId: authorId || null,
    authorUid: doc.authorUid ?? null,
    accountId,
    purchaseIntentId,
    executedAgreementRef,
  });

  // If caller provided a client digest, verify it matches before even consulting the external verifier
  if (proof.canonicalAgreementSha256 !== undefined && proof.canonicalAgreementSha256 !== null) {
    if (
      typeof proof.canonicalAgreementSha256 !== 'string' ||
      !CANONICAL_SHA256_RE.test(proof.canonicalAgreementSha256) ||
      proof.canonicalAgreementSha256 !== expectedCanonicalSha256
    ) {
      throw new BackendHttpError(
        403,
        'EXECUTION_VERIFICATION_REJECTED',
        'Canonical agreement SHA-256 digest does not match persisted agreement terms.',
      );
    }
  }

  const verified = await signatureVerifier.verifyExecution({
    agreementId: doc.id,
    approvedRevision: doc.approvedRevision ?? doc.revision,
    expectedCanonicalSha256,
    agreedAmountPaise: doc.agreedTotalPaise,
    currency: SUPPORTED_CURRENCY,
    authorId: authorId || null,
    authorUid: doc.authorUid ?? null,
    accountId,
    purchaseIntentId,
    executedAgreementRef,
    verificationToken: typeof proof.verificationToken === 'string' ? proof.verificationToken.trim() : null,
  });

  if (
    !verified ||
    verified.verified !== true ||
    verified.verificationSource !== 'trusted_server' ||
    verified.verifiedSignatureStatus !== 'authoritative_verified' ||
    typeof verified.serverVerificationId !== 'string' ||
    !verified.serverVerificationId.trim() ||
    verified.executedAgreementRef !== executedAgreementRef ||
    verified.canonicalAgreementSha256 !== expectedCanonicalSha256 ||
    !CANONICAL_SHA256_RE.test(verified.canonicalAgreementSha256) ||
    typeof verified.verifiedAt !== 'string' ||
    !Number.isFinite(Date.parse(verified.verifiedAt))
  ) {
    throw new BackendHttpError(
      403,
      'EXECUTION_VERIFICATION_REJECTED',
      verified?.reason || 'Trusted canonical signature verifier rejected execution evidence.',
    );
  }

  return {
    serverVerificationId: verified.serverVerificationId.trim(),
    executedAgreementRef,
    canonicalAgreementSha256: expectedCanonicalSha256,
    accountId,
    purchaseIntentId,
    authorId: authorId || null,
    verifiedAt: verified.verifiedAt,
    verifiedSignatureStatus: 'authoritative_verified',
    verificationSource: 'trusted_server',
  };
}
