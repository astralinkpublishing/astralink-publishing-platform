import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { BackendHttpError } from './auth.mjs';

/**
 * Canonical Author Identity Verification, Customer Account Verification,
 * Payment Prerequisite Verification & Safe Account Preservation (Fast Track 1B + 1C).
 *
 * Security invariants:
 * - NEVER trust manually entered Firebase UIDs without independent server-side ownership proof.
 * - Establishing identity ownership requires authenticated account-holder proof OR secure
 *   single-use invitation acceptance — email + staff-entered UID alone is NEVER sufficient.
 * - Customer account references MUST be verified via a trusted customer verifier before
 *   granting `bookstoreCustomerEligible` / `'customer'` capability.
 * - Online workspace activation MUST verify agreed payment through a trusted payment verifier;
 *   manually recorded payments are NEVER accepted as gateway-verified.
 * - Preserve already-active author accounts (`status === 'active'`, `authorWorkspaceEligible: true`,
 *   `'author'` role) when additional projects or offline registrations are added.
 * - Keep bookstore customer capability strictly independent from author workspace eligibility.
 */

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function generateOpaqueInvitationToken() {
  return randomBytes(32).toString('base64url');
}

export function hashInvitationToken(rawToken) {
  return createHash('sha256').update(String(rawToken ?? ''), 'utf8').digest('hex');
}

export function verifyInvitationTokenHash(rawToken, expectedHashSha256) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) return false;
  if (typeof expectedHashSha256 !== 'string' || expectedHashSha256.length !== 64) return false;
  const computed = Buffer.from(hashInvitationToken(rawToken.trim()), 'hex');
  const expected = Buffer.from(expectedHashSha256, 'hex');
  if (computed.length !== expected.length) return false;
  return timingSafeEqual(computed, expected);
}

export function createFailClosedIdentityVerifier() {
  return {
    configured: false,
    async verifyUidOwnership() {
      throw new BackendHttpError(
        503,
        'IDENTITY_VERIFIER_UNAVAILABLE',
        'Firebase Auth identity ownership verifier is not configured. Manually entered Firebase UIDs cannot be trusted.',
      );
    },
  };
}

export function createFailClosedCustomerVerifier() {
  return {
    configured: false,
    async verifyCustomerAccount() {
      throw new BackendHttpError(
        503,
        'CUSTOMER_VERIFIER_UNAVAILABLE',
        'Trusted customer account verification service is not configured. Customer capabilities fail closed.',
      );
    },
  };
}

export function createFailClosedPaymentPrerequisiteVerifier() {
  return {
    configured: false,
    async verifyAgreedPayment() {
      throw new BackendHttpError(
        503,
        'PAYMENT_VERIFIER_UNAVAILABLE',
        'Trusted payment verification service is not configured. Online workspace activation fails closed.',
      );
    },
  };
}

/**
 * Production / Emulator Firebase Auth-backed identity verifier.
 * Verifies that `firebaseUid` exists in Firebase Auth, is enabled, has a verified email,
 * and matches `expectedEmail` case-insensitively.
 */
export function createFirebaseAuthIdentityVerifier(auth) {
  if (!auth || typeof auth.getUser !== 'function') {
    return createFailClosedIdentityVerifier();
  }
  return {
    configured: true,
    async verifyUidOwnership({ firebaseUid, expectedEmail }) {
      const cleanUid = String(firebaseUid ?? '').trim();
      const cleanEmail = String(expectedEmail ?? '').trim().toLowerCase();
      if (!UID_RE.test(cleanUid) || !cleanEmail) {
        return {
          verified: false,
          firebaseUid: cleanUid,
          verifiedEmail: null,
          reason: 'Invalid UID or email format.',
        };
      }
      let userRecord;
      try {
        userRecord = await auth.getUser(cleanUid);
      } catch {
        return {
          verified: false,
          firebaseUid: cleanUid,
          verifiedEmail: null,
          reason: 'Firebase UID not found.',
        };
      }
      if (!userRecord || userRecord.disabled === true) {
        return {
          verified: false,
          firebaseUid: cleanUid,
          verifiedEmail: null,
          reason: 'Firebase user account is disabled.',
        };
      }
      const actualEmail =
        typeof userRecord.email === 'string' ? userRecord.email.trim().toLowerCase() : '';
      if (userRecord.emailVerified !== true || !actualEmail || actualEmail !== cleanEmail) {
        return {
          verified: false,
          firebaseUid: cleanUid,
          verifiedEmail: actualEmail || null,
          reason: 'Firebase UID email is not verified or does not match the author email.',
        };
      }
      return {
        verified: true,
        firebaseUid: cleanUid,
        verifiedEmail: actualEmail,
      };
    },
  };
}

/**
 * Independently verifies an optionally supplied Firebase UID against `expectedEmail`.
 * Used during Fast Track 1B preparation flows (NEVER activates author workspace).
 */
export async function verifyIndependentFirebaseUidOwnership({
  firebaseUid,
  expectedEmail,
  identityVerifier,
}) {
  const cleanUid = typeof firebaseUid === 'string' ? firebaseUid.trim() : '';
  if (!cleanUid) {
    return {
      provided: false,
      verified: false,
      firebaseUid: null,
      verificationSource: 'none',
    };
  }
  if (!UID_RE.test(cleanUid)) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'Firebase UID contains invalid characters.',
    );
  }
  const cleanEmail = typeof expectedEmail === 'string' ? expectedEmail.trim().toLowerCase() : '';
  if (!cleanEmail) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'Author email is required to independently verify Firebase UID ownership.',
    );
  }
  const verifier = identityVerifier ?? createFailClosedIdentityVerifier();
  if (!verifier.configured || typeof verifier.verifyUidOwnership !== 'function') {
    throw new BackendHttpError(
      503,
      'IDENTITY_VERIFIER_UNAVAILABLE',
      'Independent Firebase UID verification service is not configured. Manually entered UIDs are rejected.',
    );
  }

  const outcome = await verifier.verifyUidOwnership({
    firebaseUid: cleanUid,
    expectedEmail: cleanEmail,
  });

  if (
    !outcome ||
    outcome.verified !== true ||
    outcome.firebaseUid !== cleanUid ||
    String(outcome.verifiedEmail ?? '').trim().toLowerCase() !== cleanEmail
  ) {
    throw new BackendHttpError(
      403,
      'UNVERIFIED_IDENTITY',
      outcome?.reason ||
        'Firebase UID ownership could not be independently verified against the author email.',
    );
  }

  return {
    provided: true,
    verified: true,
    firebaseUid: cleanUid,
    verificationSource: 'firebase_auth_verified',
  };
}

/**
 * Verifies a bookstore customer account reference via a trusted service adapter
 * before granting `bookstoreCustomerEligible` / `'customer'` capability.
 * Fails closed (`503`) if the customer verifier is unavailable.
 */
export async function verifyTrustedCustomerAccount({
  customerAccountId,
  firebaseUid = null,
  verifiedEmail,
  customerVerifier,
}) {
  const cleanCustomerId = typeof customerAccountId === 'string' ? customerAccountId.trim() : '';
  if (!cleanCustomerId || !UID_RE.test(cleanCustomerId)) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'Valid customerAccountId is required.',
    );
  }
  const cleanEmail = String(verifiedEmail ?? '').trim().toLowerCase();
  if (!cleanEmail) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'Verified email is required to verify customer account ownership.',
    );
  }
  const verifier = customerVerifier ?? createFailClosedCustomerVerifier();
  if (!verifier.configured || typeof verifier.verifyCustomerAccount !== 'function') {
    throw new BackendHttpError(
      503,
      'CUSTOMER_VERIFIER_UNAVAILABLE',
      'Trusted customer verification service is unavailable. Customer capability cannot be granted.',
    );
  }

  const outcome = await verifier.verifyCustomerAccount({
    customerAccountId: cleanCustomerId,
    firebaseUid: firebaseUid || null,
    verifiedEmail: cleanEmail,
  });

  if (
    !outcome ||
    outcome.verified !== true ||
    outcome.customerAccountId !== cleanCustomerId ||
    String(outcome.verifiedEmail ?? '').trim().toLowerCase() !== cleanEmail
  ) {
    throw new BackendHttpError(
      403,
      'UNVERIFIED_CUSTOMER_ACCOUNT',
      outcome?.reason || 'Customer account could not be verified through the trusted customer service.',
    );
  }

  return {
    verified: true,
    customerAccountId: cleanCustomerId,
    verifiedEmail: cleanEmail,
  };
}

/**
 * Verifies agreed payment prerequisite for online publishing customers.
 * - Fails closed (`503`) when payment verification service is unavailable.
 * - Explicitly rejects manually recorded payments (`403 MANUAL_PAYMENT_NOT_VERIFIED`).
 */
export async function verifyOnlinePaymentPrerequisite({
  publishingRequestId,
  authorId,
  expectedAmountPaise,
  currency = 'INR',
  paymentReference = null,
  paymentVerifier,
}) {
  const verifier = paymentVerifier ?? createFailClosedPaymentPrerequisiteVerifier();
  if (!verifier.configured || typeof verifier.verifyAgreedPayment !== 'function') {
    throw new BackendHttpError(
      503,
      'PAYMENT_VERIFIER_UNAVAILABLE',
      'Trusted payment verification service is unavailable. Online author workspace activation fails closed.',
    );
  }

  const outcome = await verifier.verifyAgreedPayment({
    publishingRequestId,
    authorId,
    expectedAmountPaise,
    currency,
    paymentReference: paymentReference ?? null,
  });

  if (!outcome) {
    throw new BackendHttpError(
      403,
      'PAYMENT_NOT_VERIFIED',
      'Agreed online payment prerequisite could not be verified.',
    );
  }

  if (outcome.verificationSource === 'manual') {
    throw new BackendHttpError(
      403,
      'MANUAL_PAYMENT_NOT_VERIFIED',
      'Manually recorded payments cannot satisfy gateway-verified online payment prerequisites.',
    );
  }

  if (
    outcome.verified !== true ||
    outcome.verificationSource !== 'trusted_gateway' ||
    outcome.environment === 'sandbox' ||
    outcome.paymentEnvironment === 'sandbox' ||
    outcome.isTestMode === true ||
    !Number.isSafeInteger(outcome.verifiedAmountPaise) ||
    outcome.verifiedAmountPaise < expectedAmountPaise
  ) {
    throw new BackendHttpError(
      403,
      'PAYMENT_NOT_VERIFIED',
      outcome.reason || 'Gateway-verified agreed payment is required before online workspace activation.',
    );
  }

  return {
    verified: true,
    verificationSource: 'trusted_gateway',
    paymentReference: outcome.paymentReference ?? paymentReference ?? null,
    verifiedAmountPaise: outcome.verifiedAmountPaise,
  };
}

/**
 * Builds the canonical `author_identity_mappings/{authorId}` document.
 * Preserves already-active author workspace eligibility when additional projects or
 * offline registrations are attached, while NEVER activating an inactive author.
 */
export function buildCanonicalIdentityMapping({
  authorId,
  authorEmail,
  verifiedIdentity,
  customerAccountId = null,
  bookstoreCustomerEligible = false,
  publishingRequestId = null,
  existingMapping = null,
  actorUid,
  nowIso,
}) {
  const verifiedUid = verifiedIdentity?.verified ? verifiedIdentity.firebaseUid : null;
  const resolvedUid =
    verifiedUid ?? (existingMapping?.firebaseUidVerified ? existingMapping.firebaseUid : null);
  const resolvedVerified = Boolean(resolvedUid);
  const resolvedCustomerId = customerAccountId ?? existingMapping?.customerAccountId ?? null;
  const resolvedCustomerEligible = Boolean(
    bookstoreCustomerEligible || resolvedCustomerId || existingMapping?.bookstoreCustomerEligible,
  );
  const resolvedRequestId = publishingRequestId ?? existingMapping?.publishingRequestId ?? null;
  const entitlementDocPath = resolvedVerified ? `author_accounts/${resolvedUid}` : null;
  const preserveActive = existingMapping?.authorWorkspaceEligible === true;

  return {
    schemaVersion: '1.0.0',
    authorId,
    authorEmail: String(authorEmail ?? '').trim().toLowerCase(),
    firebaseUid: resolvedUid,
    firebaseUidVerified: resolvedVerified,
    verificationSource: resolvedVerified
      ? existingMapping?.verificationSource && existingMapping.verificationSource !== 'none'
        ? existingMapping.verificationSource
        : 'firebase_auth_verified'
      : 'none',
    verificationStatus: resolvedVerified
      ? 'verified_identity_prepared'
      : 'unlinked_pending_verification',
    customerAccountId: resolvedCustomerId,
    bookstoreCustomerEligible: resolvedCustomerEligible,
    customerCapabilityIndependent: true,
    publishingRequestId: resolvedRequestId,
    entitlementDocPath,
    entitlementStatus: preserveActive
      ? existingMapping.entitlementStatus || 'active'
      : resolvedVerified
        ? existingMapping?.entitlementStatus && existingMapping.entitlementStatus !== 'pending_verification'
          ? existingMapping.entitlementStatus
          : 'not_invited'
        : 'pending_verification',
    authorWorkspaceEligible: preserveActive ? true : false,
    preparedAt: existingMapping?.preparedAt ?? nowIso,
    preparedByUid: existingMapping?.preparedByUid ?? actorUid,
    updatedAt: nowIso,
    updatedByUid: actorUid,
  };
}

/**
 * Prepares an `author_accounts/{uid}` record when a Firebase UID has been independently verified.
 *
 * CRITICAL guarantees (Fast Track 1B + 1C):
 * - NEVER activates an inactive or new author workspace (`authorWorkspaceEligible` remains `false`).
 * - NEVER grants `'author'` role to an inactive or new account.
 * - PRESERVES already-active author accounts (`status === 'active'`, `authorWorkspaceEligible === true`,
 *   `'author'` role) during additional project or offline registrations!
 * - Rejects if the UID is suspended/revoked or already mapped to a different authorId.
 */
export function prepareInactiveAuthorAccountRecord({
  existingAccountDoc,
  firebaseUid,
  authorId,
  authorEmail,
  phone = '',
  customerAccountId = null,
  bookstoreCustomerEligible = false,
  registrationSource,
  actorUid,
  nowIso,
}) {
  if (existingAccountDoc) {
    if (existingAccountDoc.status === 'suspended' || existingAccountDoc.status === 'revoked') {
      throw new BackendHttpError(
        403,
        'ACCOUNT_SUSPENDED',
        'Verified account is suspended or revoked and cannot be linked.',
      );
    }
    if (existingAccountDoc.authorId && existingAccountDoc.authorId !== authorId) {
      throw new BackendHttpError(
        409,
        'IDENTITY_CONFLICT',
        `Firebase UID "${firebaseUid}" is already mapped to another author profile.`,
      );
    }

    const alreadyActiveAuthor =
      existingAccountDoc.status === 'active' &&
      existingAccountDoc.authorWorkspaceEligible === true;

    const existingRoles = Array.isArray(existingAccountDoc.roles) ? existingAccountDoc.roles : [];
    const preservedRoles = alreadyActiveAuthor
      ? Array.from(new Set([...existingRoles, 'author']))
      : existingRoles.filter((r) => r !== 'author');

    if (
      (bookstoreCustomerEligible || customerAccountId || existingAccountDoc.bookstoreCustomerEligible) &&
      !preservedRoles.includes('customer')
    ) {
      preservedRoles.push('customer');
    }

    return {
      ...existingAccountDoc,
      schemaVersion: '1.0.0',
      id: existingAccountDoc.id || firebaseUid,
      authorId,
      firebaseUid,
      medusaCustomerId: customerAccountId ?? existingAccountDoc.medusaCustomerId ?? null,
      verifiedEmail: String(authorEmail ?? '').trim().toLowerCase(),
      phone: phone || existingAccountDoc.phone || '',
      roles: preservedRoles,
      status: alreadyActiveAuthor
        ? 'active'
        : existingAccountDoc.status === 'linked'
          ? 'linked'
          : 'pending_invite',
      activationState: alreadyActiveAuthor
        ? 'author_workspace_active'
        : existingAccountDoc.activationState || 'not_invited',
      authorWorkspaceEligible: alreadyActiveAuthor,
      bookstoreCustomerEligible: Boolean(
        bookstoreCustomerEligible || customerAccountId || existingAccountDoc.bookstoreCustomerEligible,
      ),
      customerCapabilityIndependent: true,
      revision: (existingAccountDoc.revision ?? 1) + 1,
      updatedAt: nowIso,
      updatedByUid: actorUid,
    };
  }

  const roles = bookstoreCustomerEligible || customerAccountId ? ['customer'] : [];
  return {
    schemaVersion: '1.0.0',
    id: firebaseUid,
    authorId,
    firebaseUid,
    legacyAuthorId: null,
    medusaCustomerId: customerAccountId ?? null,
    customerVerified: false,
    verifiedEmail: String(authorEmail ?? '').trim().toLowerCase(),
    phone: phone || '',
    roles,
    status: 'pending_invite',
    activationState: 'not_invited',
    authorWorkspaceEligible: false,
    bookstoreCustomerEligible: Boolean(bookstoreCustomerEligible || customerAccountId),
    customerCapabilityIndependent: true,
    registrationSource,
    linkedPublishingRequestIds: [],
    authorizedProjectIds: [],
    paymentPrerequisiteMode:
      registrationSource === 'online_request'
        ? 'online_verified_required'
        : 'offline_flexible_installment',
    paymentStatus: 'pending',
    milestoneRestrictionsIndependent: true,
    identityProofMethod: 'none',
    identityVerifiedAt: null,
    invitedAt: null,
    linkedAt: null,
    activatedAt: null,
    suspendedAt: null,
    revokedAt: null,
    reactivatedAt: null,
    lastActionReason: null,
    revision: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedByUid: actorUid,
  };
}
