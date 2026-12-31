import {authorEntitlement, projectScope} from '../submissions/access.mjs';
import {agreementForAuthor, projectWithCoverProgress, requestForAuthor, royaltyForAuthor, ticketForAuthor} from './portal-projections.mjs';
import { createHash, randomUUID } from 'node:crypto';
import {
  BackendHttpError,
  assertAuthenticatedHolder,
  assertAuthorized,
} from '../foundation/auth.mjs';
import {
  appendAuditEventInTransaction,
  executeIdempotentInTransaction,
  hashPayloadCanonical,
} from '../foundation/transactions.mjs';
import {
  generateOpaqueInvitationToken,
  hashInvitationToken,
  verifyInvitationTokenHash,
  verifyOnlinePaymentPrerequisite,
  verifyTrustedCustomerAccount,
} from '../foundation/identityVerification.mjs';
import {
  AUTHOR_ACCOUNTS_COLLECTION,
  AUTHOR_IDENTITY_MAPPING_COLLECTION,
  CRM_AUTHOR_COLLECTION,
} from '../crm/repository.mjs';
import { PUBLISHING_REQUEST_COLLECTION } from '../publishing-requests/repository.mjs';
import {
  NOTIFICATIONS_COLLECTION,
  activateCanonicalAuthorProfileInTransaction,
  buildPublicApprovedAuthorPatch,
  composeServerStructuredAddress,
  computeServerProfileProgress,
  evaluateServerProfileBadges,
  evaluateServerProfileCompletion,
  evaluateServerPublicReadiness,
  hasAnyBankField,
  hasBankDetailsChanged,
  hasBankDetailsProvided,
  resolveServerBankVerification,
  sanitizeAuthorDirectoryItem,
  sanitizeBankDetailsInput,
  sanitizePanNumberInput,
  sanitizePinCodeInput,
  sanitizeSocialLinksInput,
  validateServerPhotoReference,
} from './profileAutomation.mjs';
import { requireVerifiedFinancePromotion } from '../commercial/agreement-binding.mjs';
import { initializeWorkflow } from '../ppms/workflow.mjs';

/**
 * Central Identity, Author Profile Consistency, Workspace Activation &
 * UID-Based Author Portal Service (Fast Track 1C).
 *
 * Collection ownership:
 * - `crm_authors/{authorId}`: Canonical server-authoritative CRM/onboarding author profile.
 * - `authors/{authorId}`: Legacy/PPMS author directory profile (preserved non-destructively).
 * - `approved_authors/{authorId}`: Server-maintained compatibility projection for Main 30 / Author Portal.
 * - `author_identity_mappings/{authorId}`: Canonical identity & entitlement linkage map.
 * - `author_uid_links/{firebaseUid}`: 1-to-1 reverse index preventing duplicate UID -> author bindings.
 * - `author_invitations/{invitationId}`: Single-use, time-bounded, SHA-256 hashed author invitations.
 * - `author_accounts/{firebaseUid}`: Authoritative runtime entitlement record keyed by verified Firebase UID.
 * - `author_identity_audit_logs/{eventId}`: Append-only redacted audit trail.
 */

export const AUTHOR_INVITATIONS_COLLECTION = 'author_invitations';
export const AUTHOR_UID_LINKS_COLLECTION = 'author_uid_links';
export const APPROVED_AUTHORS_COLLECTION = 'approved_authors';
export const AUTHOR_IDENTITY_AUDIT_COLLECTION = 'author_identity_audit_logs';
export const LEGACY_AUTHORS_COLLECTION = 'authors';
export const PROJECTS_COLLECTION = 'projects';
export const AGREEMENTS_COLLECTION = 'agreements';
export const ROYALTY_STATEMENTS_COLLECTION = 'royalty_statements';
export const SUPPORT_TICKETS_COLLECTION = 'support_tickets';

const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_INVITE_TTL_HOURS = 72;
const MAX_INVITE_TTL_HOURS = 336; // 14 days
const OFFLINE_SOURCES = new Set(['offline', 'whatsapp', 'office', 'existing_member', 'crm_conversion']);

function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function assertValidDocId(value, label) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!DOC_ID_RE.test(clean)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${label} is invalid.`);
  }
  return clean;
}

function assertBoundedString(value, field, { min = 0, max = 500, required = false } = {}) {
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

function assertExpectedRevision(expectedRevision, actualRevision) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      'expectedRevision must be a positive integer.',
    );
  }
  if (expectedRevision !== actualRevision) {
    throw new BackendHttpError(
      409,
      'REVISION_CONFLICT',
      `Author account was modified concurrently (expected revision ${expectedRevision}, current revision ${actualRevision}).`,
      { expectedRevision, actualRevision },
    );
  }
}

function sanitizeInvitation(doc) {
  if (!doc) return null;
  const { tokenHashSha256: _omit, ...safe } = doc;
  return safe;
}

function resolveActivationState(account, mapping, latestInvitation) {
  if (account) {
    if (account.status === 'active' && account.authorWorkspaceEligible === true) {
      return 'author_workspace_active';
    }
    if (account.status === 'suspended') return 'suspended';
    if (account.status === 'revoked') return 'revoked';
    if (account.status === 'linked') return 'account_linked';
  }
  if (latestInvitation?.status === 'pending') return 'invitation_sent';
  if (mapping?.entitlementStatus === 'invitation_sent') return 'invitation_sent';
  if (mapping?.firebaseUidVerified && mapping?.identityProofMethod && mapping.identityProofMethod !== 'none') {
    return 'account_linked';
  }
  return 'not_invited';
}

/**
 * Resolves the canonical author profile across `crm_authors` and legacy `authors`
 * while preventing duplicate/conflicting identities across collections.
 */
function reconcileAuthorProfiles(authorId, crmAuthorSnap, legacyAuthorSnap) {
  const crmAuthor = crmAuthorSnap?.exists ? crmAuthorSnap.data() : null;
  const legacyAuthor = legacyAuthorSnap?.exists ? legacyAuthorSnap.data() : null;

  if (!crmAuthor && !legacyAuthor) {
    throw new BackendHttpError(
      404,
      'AUTHOR_NOT_FOUND',
      `Author "${authorId}" was not found in crm_authors or legacy authors.`,
    );
  }

  const crmEmail = normalizeEmail(crmAuthor?.email);
  const legacyEmail = normalizeEmail(legacyAuthor?.portalEmail || legacyAuthor?.email);
  if (crmEmail && legacyEmail && crmEmail !== legacyEmail) {
    throw new BackendHttpError(
      409,
      'AUTHOR_PROFILE_CONFLICT',
      `Conflicting email addresses detected between crm_authors and legacy authors for "${authorId}". Resolve profile inconsistency before identity linking or activation.`,
    );
  }

  const canonicalEmail = crmEmail || legacyEmail;
  const canonicalName = String(crmAuthor?.name || legacyAuthor?.name || authorId).trim();
  const canonicalPhone = String(
    crmAuthor?.phone || legacyAuthor?.mobileNumber || legacyAuthor?.whatsappNumber || '',
  ).trim();
  const registrationSource = crmAuthor?.registrationSource || 'offline';

  return {
    canonicalAuthorId: authorId,
    crmAuthor,
    legacyAuthor,
    legacyAuthorId: legacyAuthor ? legacyAuthor.id || authorId : null,
    email: canonicalEmail,
    name: canonicalName,
    phone: canonicalPhone,
    penName: String(crmAuthor?.penName || legacyAuthor?.penName || '').trim(),
    planName: String(crmAuthor?.planName || legacyAuthor?.plan || '').trim(),
    registrationSource,
    linkedPublishingRequestIds: Array.isArray(crmAuthor?.linkedPublishingRequestIds)
      ? [...crmAuthor.linkedPublishingRequestIds]
      : [],
    linkedProjectIds: Array.isArray(crmAuthor?.linkedProjectIds)
      ? [...crmAuthor.linkedProjectIds]
      : [],
  };
}

export function createCentralIdentityService({
  db,
  customerVerifier = null,
  paymentVerifier = null,
  clock = () => new Date(),
  idGenerator = () => randomUUID(),
}) {
  if (!db) {
    throw new Error('Central identity service requires a Firestore persistence adapter.');
  }

  function nowDate() {
    const v = clock();
    return v instanceof Date ? v : new Date(v);
  }

  function nowIso() {
    return nowDate().toISOString();
  }

  /**
   * Explicitly blocks staff from establishing Firebase UID ownership using only a
   * staff-entered UID and matching email without account-holder proof.
   */
  async function rejectStaffDirectUidLink(actor) {
    assertAuthorized(actor, 'author_account:manage');
    throw new BackendHttpError(
      403,
      'HOLDER_PROOF_REQUIRED',
      'Matching email and a staff-entered Firebase UID cannot establish account ownership. Issue a secure author invitation or require authenticated account-holder proof.',
    );
  }

  /**
   * Issues a secure, single-use, time-bounded author invitation.
   * - Stores ONLY the SHA-256 hash in Firestore (`author_invitations/{invitationId}`).
   * - Returns the raw opaque token ONCE to the calling staff member (never logged or persisted).
   * - Does NOT send real external emails or notifications.
   */
  async function issueAuthorInvitation(actor, authorId, rawInput = {}, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const ttlHours =
      input.expiresInHours === undefined || input.expiresInHours === null
        ? DEFAULT_INVITE_TTL_HOURS
        : Number(input.expiresInHours);
    if (!Number.isFinite(ttlHours) || ttlHours < 1 || ttlHours > MAX_INVITE_TTL_HOURS) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        `expiresInHours must be between 1 and ${MAX_INVITE_TTL_HOURS}.`,
      );
    }
    const overrideEmail = input.invitedEmail ? normalizeEmail(input.invitedEmail) : '';
    if (overrideEmail && !EMAIL_RE.test(overrideEmail)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'invitedEmail must be a valid email.');
    }
    const note = assertBoundedString(input.note ?? '', 'note', { max: 300 });

    const ts = nowIso();
    const expiresAt = new Date(nowDate().getTime() + ttlHours * 3600 * 1000).toISOString();
    const rawToken = generateOpaqueInvitationToken();
    const tokenHashSha256 = hashInvitationToken(rawToken);

    const payloadHash = hashPayloadCanonical({
      authorId: cleanAuthorId,
      invitedEmail: overrideEmail,
      ttlHours,
      note,
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_invitation:issue:${cleanAuthorId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          const [crmSnap, legacySnap, mappingSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
          ]);

          const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          const invitedEmail = overrideEmail || profile.email;
          if (!invitedEmail || !EMAIL_RE.test(invitedEmail)) {
            throw new BackendHttpError(
              400,
              'VALIDATION_ERROR',
              'A valid author email address is required to issue an invitation.',
            );
          }
          if (overrideEmail && profile.email && overrideEmail !== profile.email) {
            throw new BackendHttpError(
              409,
              'EMAIL_MISMATCH',
              'Invitation email must match the canonical author profile email.',
            );
          }

          if (
            mapping?.firebaseUid &&
            mapping?.identityProofMethod === 'invitation_acceptance'
          ) {
            throw new BackendHttpError(
              409,
              'IDENTITY_ALREADY_LINKED',
              'This author profile already has a verified linked Firebase account.',
            );
          }

          const invitationId = `AINV-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()}`;
          const invitationDoc = {
            schemaVersion: '1.0.0',
            id: invitationId,
            authorId: cleanAuthorId,
            invitedEmail,
            tokenHashSha256,
            status: 'pending',
            expiresAt,
            acceptedByUid: null,
            acceptedAt: null,
            revokedAt: null,
            revokedByUid: null,
            revokeReason: null,
            createdAt: ts,
            createdByUid: actor.uid,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const updatedMapping = {
            schemaVersion: '1.0.0',
            authorId: cleanAuthorId,
            legacyAuthorId: profile.legacyAuthorId,
            authorEmail: invitedEmail,
            firebaseUid: mapping?.firebaseUid ?? null,
            firebaseUidVerified: Boolean(mapping?.firebaseUidVerified),
            verificationSource: mapping?.verificationSource ?? 'none',
            identityProofMethod: mapping?.identityProofMethod ?? 'none',
            verificationStatus: mapping?.verificationStatus ?? 'unlinked_pending_verification',
            customerAccountId: mapping?.customerAccountId ?? profile.crmAuthor?.customerAccountId ?? null,
            bookstoreCustomerEligible: Boolean(mapping?.bookstoreCustomerEligible),
            customerCapabilityIndependent: true,
            publishingRequestId:
              mapping?.publishingRequestId ?? profile.linkedPublishingRequestIds[0] ?? null,
            entitlementDocPath: mapping?.entitlementDocPath ?? null,
            entitlementStatus: 'invitation_sent',
            latestInvitationId: invitationId,
            authorWorkspaceEligible: Boolean(mapping?.authorWorkspaceEligible === true),
            preparedAt: mapping?.preparedAt ?? ts,
            preparedByUid: mapping?.preparedByUid ?? actor.uid,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.create(`${AUTHOR_INVITATIONS_COLLECTION}/${invitationId}`, invitationDoc);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`, updatedMapping);

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: cleanAuthorId,
            action: 'author_invitation.issued',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: cleanAuthorId,
              invitationId,
              invitedEmail,
              expiresAt,
              note,
            },
          });

          // Note: rawToken is intentionally NOT stored in the idempotency cache either so
          // replayed calls never leak a previously issued raw token after first delivery.
          return {
            invitation: sanitizeInvitation(invitationDoc),
            authorId: cleanAuthorId,
            activationState: 'invitation_sent',
          };
        },
      });

      return {
        created: !outcome.replayed,
        invitation: outcome.result.invitation,
        invitationToken: outcome.replayed ? null : rawToken,
        authorId: outcome.result.authorId,
        activationState: outcome.result.activationState,
      };
    });
  }

  /**
   * Revokes a pending invitation so it can no longer be accepted.
   */
  async function revokeAuthorInvitation(actor, invitationId, rawInput = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanInviteId = assertValidDocId(invitationId, 'invitationId');
    const reason = assertBoundedString(rawInput?.reason, 'reason', {
      required: true,
      min: 3,
      max: 400,
    });
    const ts = nowIso();

    return db.runTransaction(async (tx) => {
      const invitePath = `${AUTHOR_INVITATIONS_COLLECTION}/${cleanInviteId}`;
      const inviteSnap = await tx.get(invitePath);
      if (!inviteSnap.exists) {
        throw new BackendHttpError(404, 'INVITATION_NOT_FOUND', 'Author invitation not found.');
      }
      const invite = inviteSnap.data();
      if (invite.status === 'accepted') {
        throw new BackendHttpError(
          409,
          'INVITATION_ALREADY_USED',
          'Accepted invitations cannot be revoked.',
        );
      }
      if (invite.status === 'revoked') {
        return { invitation: sanitizeInvitation(invite) };
      }

      const updated = {
        ...invite,
        status: 'revoked',
        revokedAt: ts,
        revokedByUid: actor.uid,
        revokeReason: reason,
        updatedAt: ts,
        updatedByUid: actor.uid,
      };
      tx.set(invitePath, updated);

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_account',
        entityId: invite.authorId,
        action: 'author_invitation.revoked',
        actor,
        occurredAt: ts,
        metadata: {
          authorId: invite.authorId,
          invitationId: cleanInviteId,
          reason,
        },
      });

      return { invitation: sanitizeInvitation(updated) };
    });
  }

  /**
   * Authenticated account-holder acceptance of a single-use author invitation.
   *
   * Establishes verified Firebase UID ownership (`identityProofMethod: 'invitation_acceptance'`).
   * - Requires caller to authenticate with their own verified Firebase ID token (`emailVerified: true`).
   * - Verifies invitation is pending, unexpired, unrevoked, and matches SHA-256 token hash.
   * - Verifies caller's verified email matches `invitation.invitedEmail`.
   * - Enforces strict 1-to-1 duplicate identity prevention via `author_uid_links/{uid}`.
   * - Links the account in `linked` state (`authorWorkspaceEligible: false`) — does NOT auto-activate!
   * - Preserves existing `customer` capability AND preserves already-active author status if re-linked.
   */
  async function acceptAuthorInvitation(actor, rawInput = {}, { idempotencyKey } = {}) {
    assertAuthenticatedHolder(actor, nowDate().getTime());
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const invitationId = assertValidDocId(input.invitationId, 'invitationId');
    const rawToken = assertBoundedString(input.invitationToken, 'invitationToken', {
      required: true,
      min: 16,
      max: 256,
    });
    const callerEmail = normalizeEmail(actor.email);
    if (!callerEmail) {
      throw new BackendHttpError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Verified account email is required to accept an author invitation.',
      );
    }

    const ts = nowIso();
    const nowMs = nowDate().getTime();
    const payloadHash = hashPayloadCanonical({
      invitationId,
      tokenHash: hashInvitationToken(rawToken),
      callerUid: actor.uid,
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_invitation:accept:${invitationId}:${actor.uid}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          // Phase 1 reads (invitation + caller UID link/account)
          const invitePath = `${AUTHOR_INVITATIONS_COLLECTION}/${invitationId}`;
          const uidLinkPath = `${AUTHOR_UID_LINKS_COLLECTION}/${actor.uid}`;
          const accountPath = `${AUTHOR_ACCOUNTS_COLLECTION}/${actor.uid}`;

          const [inviteSnap, uidLinkSnap, accountSnap] = await Promise.all([
            tx.get(invitePath),
            tx.get(uidLinkPath),
            tx.get(accountPath),
          ]);

          if (!inviteSnap.exists) {
            throw new BackendHttpError(404, 'INVITATION_NOT_FOUND', 'Author invitation not found.');
          }
          const invite = inviteSnap.data();

          if (invite.status === 'revoked') {
            throw new BackendHttpError(
              410,
              'INVITATION_REVOKED',
              'This author invitation has been revoked.',
            );
          }
          if (invite.status === 'accepted') {
            throw new BackendHttpError(
              409,
              'INVITATION_ALREADY_USED',
              'This author invitation has already been accepted and cannot be replayed.',
            );
          }
          const expiresMs = Date.parse(invite.expiresAt);
          if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
            throw new BackendHttpError(
              410,
              'INVITATION_EXPIRED',
              'This author invitation has expired. Request a new invitation from Astralink Publishing.',
            );
          }

          if (!verifyInvitationTokenHash(rawToken, invite.tokenHashSha256)) {
            throw new BackendHttpError(
              403,
              'INVALID_INVITATION_TOKEN',
              'Invitation verification token is invalid.',
            );
          }

          if (normalizeEmail(invite.invitedEmail) !== callerEmail) {
            throw new BackendHttpError(
              403,
              'INVITATION_EMAIL_MISMATCH',
              'Signed-in account email does not match the invited author email.',
            );
          }

          const authorId = invite.authorId;

          // Phase 2 reads (still BEFORE any writes!)
          const [crmSnap, legacySnap, mappingSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${authorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${authorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${authorId}`),
          ]);

          const profile = reconcileAuthorProfiles(authorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          if (mapping?.latestInvitationId !== invitationId) {
            throw new BackendHttpError(409, 'INVITATION_SUPERSEDED', 'A newer invitation was issued. Use the latest invitation from Astralink Publishing.');
          }
          if (normalizeEmail(profile.email) !== callerEmail) {
            throw new BackendHttpError(409, 'INVITATION_EMAIL_MISMATCH', 'The author profile email has changed. Contact Astralink Publishing.');
          }
          const uidLink = uidLinkSnap.exists ? uidLinkSnap.data() : null;
          const existingAccount = accountSnap.exists ? accountSnap.data() : null;

          // Duplicate identity checks (1-to-1 Firebase UID <-> canonical authorId)
          if (uidLink && uidLink.authorId && uidLink.authorId !== authorId) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_IDENTITY',
              'This Firebase account is already linked to another author profile.',
            );
          }
          if (existingAccount && existingAccount.authorId && existingAccount.authorId !== authorId) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_IDENTITY',
              'This Firebase account already holds entitlements for another author profile.',
            );
          }
          if (
            mapping?.firebaseUid &&
            mapping.firebaseUid !== actor.uid &&
            mapping.identityProofMethod &&
            mapping.identityProofMethod !== 'none'
          ) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_IDENTITY',
              'This author profile is already linked to a different verified Firebase account.',
            );
          }
          if (existingAccount && (existingAccount.status === 'suspended' || existingAccount.status === 'revoked')) {
            throw new BackendHttpError(
              403,
              existingAccount.status === 'revoked' ? 'ACCOUNT_REVOKED' : 'ACCOUNT_SUSPENDED',
              'This account is suspended or revoked and cannot accept invitations.',
            );
          }

          const alreadyActive =
            existingAccount?.status === 'active' &&
            existingAccount?.authorWorkspaceEligible === true;

          const existingRoles = Array.isArray(existingAccount?.roles) ? existingAccount.roles : [];
          const nextRoles = alreadyActive
            ? Array.from(new Set([...existingRoles, 'author']))
            : existingRoles.filter((r) => r !== 'author');

          const customerEligible = Boolean(
            existingAccount?.bookstoreCustomerEligible === true && nextRoles.includes('customer'),
          );

          const updatedAccount = {
            schemaVersion: '1.0.0',
            id: actor.uid,
            firebaseUid: actor.uid,
            authorId,
            legacyAuthorId: profile.legacyAuthorId,
            verifiedEmail: callerEmail,
            phone: profile.phone || existingAccount?.phone || '',
            medusaCustomerId: existingAccount?.medusaCustomerId ?? null,
            customerVerified: Boolean(existingAccount?.customerVerified),
            roles: nextRoles,
            status: alreadyActive ? 'active' : 'linked',
            activationState: alreadyActive ? 'author_workspace_active' : 'account_linked',
            authorWorkspaceEligible: alreadyActive,
            bookstoreCustomerEligible: customerEligible,
            customerCapabilityIndependent: true,
            registrationSource: profile.registrationSource,
            linkedPublishingRequestIds: Array.from(
              new Set([
                ...(existingAccount?.linkedPublishingRequestIds ?? []),
                ...profile.linkedPublishingRequestIds,
              ]),
            ),
            authorizedProjectIds: Array.from(
              new Set([
                ...(existingAccount?.authorizedProjectIds ?? []),
                ...profile.linkedProjectIds,
              ]),
            ),
            paymentPrerequisiteMode:
              profile.registrationSource === 'online_request'
                ? 'online_verified_required'
                : 'offline_flexible_installment',
            paymentStatus: existingAccount?.paymentStatus ?? 'pending',
            milestoneRestrictionsIndependent: true,
            identityProofMethod: 'invitation_acceptance',
            identityVerifiedAt: ts,
            invitedAt: invite.createdAt,
            linkedAt: existingAccount?.linkedAt ?? ts,
            activatedAt: existingAccount?.activatedAt ?? null,
            suspendedAt: existingAccount?.suspendedAt ?? null,
            revokedAt: existingAccount?.revokedAt ?? null,
            reactivatedAt: existingAccount?.reactivatedAt ?? null,
            lastActionReason: 'Verified via single-use invitation acceptance',
            revision: (existingAccount?.revision ?? 0) + 1,
            createdAt: existingAccount?.createdAt ?? ts,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const updatedMapping = {
            schemaVersion: '1.0.0',
            authorId,
            legacyAuthorId: profile.legacyAuthorId,
            authorEmail: callerEmail,
            firebaseUid: actor.uid,
            firebaseUidVerified: true,
            verificationSource: 'firebase_auth_verified',
            identityProofMethod: 'invitation_acceptance',
            verificationStatus: 'verified_identity_prepared',
            customerAccountId: updatedAccount.medusaCustomerId,
            bookstoreCustomerEligible: customerEligible,
            customerCapabilityIndependent: true,
            publishingRequestId:
              mapping?.publishingRequestId ?? profile.linkedPublishingRequestIds[0] ?? null,
            entitlementDocPath: accountPath,
            entitlementStatus: alreadyActive ? 'active' : 'account_linked',
            latestInvitationId: invitationId,
            authorWorkspaceEligible: alreadyActive,
            preparedAt: mapping?.preparedAt ?? ts,
            preparedByUid: mapping?.preparedByUid ?? actor.uid,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const acceptedInvite = {
            ...invite,
            status: 'accepted',
            acceptedByUid: actor.uid,
            acceptedAt: ts,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          // Atomic writes
          tx.set(invitePath, acceptedInvite);
          tx.set(uidLinkPath, {
            schemaVersion: '1.0.0',
            firebaseUid: actor.uid,
            authorId,
            legacyAuthorId: profile.legacyAuthorId,
            verifiedEmail: callerEmail,
            identityProofMethod: 'invitation_acceptance',
            linkedAt: ts,
            updatedAt: ts,
          });
          tx.set(accountPath, updatedAccount);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${authorId}`, updatedMapping);

          if (profile.crmAuthor) {
            tx.set(`${CRM_AUTHOR_COLLECTION}/${authorId}`, {
              ...profile.crmAuthor,
              identityStatus: 'verified_identity_prepared',
              revision: (profile.crmAuthor.revision ?? 1) + 1,
              updatedAt: ts,
              updatedByUid: actor.uid,
            });
          }

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: authorId,
            action: 'author_invitation.accepted',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId,
              invitationId,
              firebaseUid: actor.uid,
              identityProofMethod: 'invitation_acceptance',
              authorWorkspaceEligible: alreadyActive,
            },
          });

          return {
            accepted: true,
            authorId,
            firebaseUid: actor.uid,
            account: updatedAccount,
            identityMapping: updatedMapping,
          };
        },
      });

      return outcome.result;
    });
  }

  /**
   * Links a verified bookstore customer account reference via a trusted service adapter.
   * - Fails closed (`503`) if customer verifier is not configured.
   * - Grants `bookstoreCustomerEligible: true` and `'customer'` role ONLY after trusted verification.
   * - NEVER activates author workspace or grants `'author'` role!
   */
  async function linkVerifiedCustomerAccount(actor, authorId, rawInput = {}, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const customerAccountId = assertValidDocId(input.customerAccountId, 'customerAccountId');
    const ts = nowIso();

    // Pre-read author profile outside tx to run external trusted customer verifier cleanly
    const [crmPre, legacyPre, mappingPre] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
    ]);
    const preProfile = reconcileAuthorProfiles(cleanAuthorId, crmPre, legacyPre);
    const preMapping = mappingPre.exists ? mappingPre.data() : null;

    const verifiedCustomer = await verifyTrustedCustomerAccount({
      customerAccountId,
      firebaseUid: preMapping?.firebaseUid ?? null,
      verifiedEmail: preProfile.email,
      customerVerifier,
    });

    const payloadHash = hashPayloadCanonical({
      authorId: cleanAuthorId,
      customerAccountId: verifiedCustomer.customerAccountId,
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_customer:link:${cleanAuthorId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          const [crmSnap, legacySnap, mappingSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
          ]);
          const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          const linkedUid = mapping?.firebaseUid ?? null;
          const accountPath = linkedUid ? `${AUTHOR_ACCOUNTS_COLLECTION}/${linkedUid}` : null;
          const accountSnap = accountPath ? await tx.get(accountPath) : null;
          const existingAccount = accountSnap?.exists ? accountSnap.data() : null;

          if (existingAccount && input.expectedRevision !== undefined) {
            assertExpectedRevision(input.expectedRevision, existingAccount.revision ?? 1);
          }

          let updatedAccount = null;
          if (existingAccount && accountPath) {
            const nextRoles = Array.from(
              new Set([...(Array.isArray(existingAccount.roles) ? existingAccount.roles : []), 'customer']),
            );
            updatedAccount = {
              ...existingAccount,
              medusaCustomerId: verifiedCustomer.customerAccountId,
              customerVerified: true,
              roles: nextRoles,
              bookstoreCustomerEligible: true,
              customerCapabilityIndependent: true,
              revision: (existingAccount.revision ?? 1) + 1,
              updatedAt: ts,
              updatedByUid: actor.uid,
            };
            tx.set(accountPath, updatedAccount);
          }

          const updatedMapping = {
            schemaVersion: '1.0.0',
            authorId: cleanAuthorId,
            legacyAuthorId: profile.legacyAuthorId,
            authorEmail: profile.email,
            firebaseUid: linkedUid,
            firebaseUidVerified: Boolean(mapping?.firebaseUidVerified),
            verificationSource: mapping?.verificationSource ?? 'none',
            identityProofMethod: mapping?.identityProofMethod ?? 'none',
            verificationStatus: mapping?.verificationStatus ?? 'unlinked_pending_verification',
            customerAccountId: verifiedCustomer.customerAccountId,
            bookstoreCustomerEligible: true,
            customerCapabilityIndependent: true,
            publishingRequestId:
              mapping?.publishingRequestId ?? profile.linkedPublishingRequestIds[0] ?? null,
            entitlementDocPath: accountPath,
            entitlementStatus: mapping?.entitlementStatus ?? 'not_invited',
            authorWorkspaceEligible: Boolean(existingAccount?.authorWorkspaceEligible === true),
            preparedAt: mapping?.preparedAt ?? ts,
            preparedByUid: mapping?.preparedByUid ?? actor.uid,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`, updatedMapping);

          if (profile.crmAuthor) {
            tx.set(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`, {
              ...profile.crmAuthor,
              customerAccountId: verifiedCustomer.customerAccountId,
              revision: (profile.crmAuthor.revision ?? 1) + 1,
              updatedAt: ts,
              updatedByUid: actor.uid,
            });
          }

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: cleanAuthorId,
            action: 'author_customer.linked',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: cleanAuthorId,
              customerAccountId: verifiedCustomer.customerAccountId,
              bookstoreCustomerEligible: true,
              authorWorkspaceEligible: Boolean(existingAccount?.authorWorkspaceEligible === true),
            },
          });

          return {
            authorId: cleanAuthorId,
            customerAccountId: verifiedCustomer.customerAccountId,
            bookstoreCustomerEligible: true,
            account: updatedAccount,
            identityMapping: updatedMapping,
          };
        },
      });

      return outcome.result;
    });
  }

  /**
   * Shared prerequisite verifier for online vs offline activation/reactivation.
   */
  async function evaluateActivationPrerequisites({
    profile,
    publishingRequestDoc,
    authorizedProjectDoc,
    authorizedProjectId,
    paymentReference,
  }) {
    const isOnline =
      profile.registrationSource === 'online_request' ||
      ['online_website', 'online_request'].includes(publishingRequestDoc?.source);

    if (authorizedProjectId) {
      if (!authorizedProjectDoc) {
        throw new BackendHttpError(
          404,
          'PROJECT_NOT_FOUND',
          `Project "${authorizedProjectId}" was not found.`,
        );
      }
      if (authorizedProjectDoc.authorId !== profile.canonicalAuthorId) {
        throw new BackendHttpError(
          403,
          'UNAUTHORIZED_PROJECT',
          `Project "${authorizedProjectId}" does not belong to author "${profile.canonicalAuthorId}".`,
        );
      }
      if (authorizedProjectDoc.state === 'pending_payment' || authorizedProjectDoc.financeOnly === true) {
        throw new BackendHttpError(409, 'FINANCE_PROJECT_NOT_PROMOTED', 'A payment-only project requires separately authorized production promotion.');
      }
    }

    if (isOnline) {
      if (!publishingRequestDoc) {
        throw new BackendHttpError(
          400,
          'PUBLISHING_REQUEST_REQUIRED',
          'Online author workspace activation requires a linked publishing request.',
        );
      }
      if (publishingRequestDoc.authorId && publishingRequestDoc.authorId !== profile.canonicalAuthorId) {
        throw new BackendHttpError(
          403,
          'FORBIDDEN',
          'Linked publishing request does not belong to this author.',
        );
      }
      if (
        publishingRequestDoc.agreementExecuted !== true ||
        !publishingRequestDoc.canonicalAgreementSha256 ||
        !publishingRequestDoc.executionVerificationId
      ) {
        throw new BackendHttpError(
          409,
          'AGREEMENT_NOT_EXECUTED',
          'Online author workspace activation requires a canonically executed publishing agreement.',
        );
      }
      if (!authorizedProjectId || !authorizedProjectDoc) {
        throw new BackendHttpError(
          400,
          'AUTHORIZED_PROJECT_REQUIRED',
          'Online author workspace activation requires an authorized publishing project.',
        );
      }

      const paymentOutcome = await verifyOnlinePaymentPrerequisite({
        publishingRequestId: publishingRequestDoc.id,
        authorId: profile.canonicalAuthorId,
        expectedAmountPaise: publishingRequestDoc.agreedTotalPaise,
        currency: publishingRequestDoc.currency || 'INR',
        paymentReference: paymentReference ?? null,
        paymentVerifier,
      });

      return {
        paymentPrerequisiteMode: 'online_verified_required',
        paymentStatus: 'verified_gateway',
        verifiedPaymentReference: paymentOutcome.paymentReference,
      };
    }

    // Offline author: flexible installment arrangements permitted WITHOUT requiring full payment!
    const isOfflineKnown = OFFLINE_SOURCES.has(profile.registrationSource);
    if (!isOfflineKnown) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        `Unsupported registration source "${profile.registrationSource}".`,
      );
    }

    return {
      paymentPrerequisiteMode: 'offline_flexible_installment',
      paymentStatus: 'installment_arrangement',
      verifiedPaymentReference: paymentReference ?? null,
    };
  }

  /**
   * Authorizes and activates an author's workspace (`status: 'active'`, `authorWorkspaceEligible: true`,
   * adds `'author'` role while preserving independent `'customer'` capability).
   */
  async function activateAuthorWorkspace(actor, authorId, rawInput = {}, { idempotencyKey, settlement } = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const publishingRequestId = input.publishingRequestId
      ? assertValidDocId(input.publishingRequestId, 'publishingRequestId')
      : null;
    const authorizedProjectId = input.authorizedProjectId
      ? assertValidDocId(input.authorizedProjectId, 'authorizedProjectId')
      : null;
    const paymentReference = assertBoundedString(input.paymentReference ?? '', 'paymentReference', {
      max: 120,
    });
    const paymentArrangementNote = assertBoundedString(input.paymentArrangementNote ?? '', 'paymentArrangementNote', { max: 400 });
    const reason = assertBoundedString(
      input.reason ?? input.paymentArrangementNote ?? 'Authorized workspace activation',
      'reason',
      { max: 400 },
    );
    const ts = nowIso();

    // Pre-read for external payment prerequisite verification (never perform external network I/O inside Firestore tx)
    const [crmPre, legacyPre, mappingPre] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
    ]);
    const preProfile = reconcileAuthorProfiles(cleanAuthorId, crmPre, legacyPre);
    const preMapping = mappingPre.exists ? mappingPre.data() : null;
    const resolvedReqId =
      publishingRequestId ??
      preMapping?.publishingRequestId ??
      preProfile.linkedPublishingRequestIds[0] ??
      null;

    const [preReqSnap, preProjectSnap, preBindingSnap] = await Promise.all([
      resolvedReqId ? db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${resolvedReqId}`) : Promise.resolve(null),
      authorizedProjectId ? db.getDoc(`${PROJECTS_COLLECTION}/${authorizedProjectId}`) : Promise.resolve(null),
      !authorizedProjectId && resolvedReqId
        ? db.getDoc(`agreement_project_bindings/${resolvedReqId}`)
        : Promise.resolve(null),
    ]);

    let resolvedProjectId = authorizedProjectId;
    let promoteFinanceProject = false;
    let alreadyPromotedReplay = false;
    let preBoundProjectDoc = null;
    if (!resolvedProjectId && preBindingSnap?.exists) {
      const boundPid = preBindingSnap.data()?.projectId;
      if (boundPid) {
        const boundSnap = await db.getDoc(`${PROJECTS_COLLECTION}/${boundPid}`);
        const boundData = boundSnap?.exists ? boundSnap.data() : null;
        if (boundData && boundData.financeAgreementId === resolvedReqId) {
          if (boundData.financeOnly === true && boundData.state === 'pending_payment') {
            await requireVerifiedFinancePromotion((p) => db.getDoc(p), boundData, resolvedReqId);
            resolvedProjectId = boundPid;
            promoteFinanceProject = true;
            preBoundProjectDoc = boundData;
          } else if (boundData.state === 'active' && boundData.financePromotedAt) {
            resolvedProjectId = boundPid;
            alreadyPromotedReplay = true;
            preBoundProjectDoc = boundData;
          }
        }
      }
    }

    if (settlement && (!promoteFinanceProject || resolvedProjectId !== settlement.projectId)) {
      throw new BackendHttpError(409, 'PROJECT_REVIEW_REQUIRED', 'Review the settlement project binding.');
    }
    const prerequisiteOutcome = (promoteFinanceProject || alreadyPromotedReplay)
      ? {
          paymentPrerequisiteMode: 'online_verified_required',
          paymentStatus: 'verified_gateway',
          verifiedPaymentReference: null,
        }
      : await evaluateActivationPrerequisites({
          profile: preProfile,
          publishingRequestDoc: preReqSnap?.exists ? preReqSnap.data() : null,
          authorizedProjectDoc: preProjectSnap?.exists ? preProjectSnap.data() : preBoundProjectDoc,
          authorizedProjectId: resolvedProjectId,
          paymentReference: paymentReference || null,
        });

    const payloadHash = hashPayloadCanonical({
      authorId: cleanAuthorId,
      expectedRevision: input.expectedRevision,
      publishingRequestId: resolvedReqId,
      authorizedProjectId: resolvedProjectId,
      paymentReference,
      reason,
      ...(paymentArrangementNote ? { paymentArrangementNote } : {}),
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_workspace:activate:${cleanAuthorId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          const [crmSnap, legacySnap, mappingSnap, reqSnap, projSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
            resolvedReqId
              ? tx.get(`${PUBLISHING_REQUEST_COLLECTION}/${resolvedReqId}`)
              : Promise.resolve(null),
            resolvedProjectId
              ? tx.get(`${PROJECTS_COLLECTION}/${resolvedProjectId}`)
              : Promise.resolve(null),
          ]);

          const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          if (!mapping?.firebaseUid || !mapping.firebaseUidVerified) {
            throw new BackendHttpError(
              409,
              'IDENTITY_NOT_VERIFIED',
              'Author must complete verified Firebase account linking via invitation acceptance before activation.',
            );
          }

          const accountPath = `${AUTHOR_ACCOUNTS_COLLECTION}/${mapping.firebaseUid}`;
          const accountSnap = await tx.get(accountPath);
          if (!accountSnap.exists) {
            throw new BackendHttpError(
              409,
              'IDENTITY_NOT_VERIFIED',
              'Author entitlement record not found. Complete invitation acceptance first.',
            );
          }
          const existingAccount = accountSnap.data();
          if (
            !existingAccount.identityProofMethod ||
            existingAccount.identityProofMethod === 'none'
          ) {
            throw new BackendHttpError(
              409,
              'HOLDER_PROOF_REQUIRED',
              'Account ownership has not been proven by the authenticated account holder.',
            );
          }
          if (existingAccount.status === 'suspended' || existingAccount.status === 'revoked') {
            throw new BackendHttpError(
              409,
              'REACTIVATION_REQUIRED',
              'Suspended or revoked accounts must go through explicit authorized reactivation.',
            );
          }

          assertExpectedRevision(input.expectedRevision, existingAccount.revision ?? 1);

          // Re-check canonical agreement & project ownership inside transaction
          const reqDoc = reqSnap?.exists ? reqSnap.data() : null;
          const projDoc = projSnap?.exists ? projSnap.data() : null;
          if (promoteFinanceProject) {
            if (!projDoc) {
              throw new BackendHttpError(409, 'FINANCE_PROJECT_NOT_PROMOTED', 'Finance project is no longer available for promotion.');
            }
            const contract = await requireVerifiedFinancePromotion((p) => tx.get(p), projDoc, resolvedReqId);
            if (settlement) {
              const uid = mapping.firebaseUid;
              const link = (await tx.get(`${AUTHOR_UID_LINKS_COLLECTION}/${uid}`)).data();
              const archive = (await tx.get('agreement_execution_archives/' + reqDoc?.executionArchiveId)).data();
              if (contract.revision !== settlement.agreementRevision || projDoc.id !== settlement.projectId ||
                  uid !== settlement.uid || link?.firebaseUid !== uid || link.authorId !== cleanAuthorId ||
                  link.status === 'revoked' || archive?.authorUid !== uid || archive.authorSignature?.uid !== uid ||
                  existingAccount.firebaseUid !== uid || existingAccount.authorId !== cleanAuthorId ||
                  existingAccount.status !== 'linked' || !['invitation_acceptance', 'authenticated_holder_link'].includes(existingAccount.identityProofMethod) ||
                  !existingAccount.linkedPublishingRequestIds?.includes(resolvedReqId) ||
                  existingAccount.authorizedProjectIds?.length || profile.linkedProjectIds.some(id => id !== resolvedProjectId)) {
                throw new BackendHttpError(409, 'IDENTITY_REVIEW_REQUIRED', 'Review the author and signed agreement link.');
              }
            }
          }
          if (
            prerequisiteOutcome.paymentPrerequisiteMode === 'online_verified_required' &&
            (!reqDoc || reqDoc.agreementExecuted !== true || !projDoc || projDoc.authorId !== cleanAuthorId)
          ) {
            throw new BackendHttpError(
              409,
              'PREREQUISITES_CHANGED',
              'Online activation prerequisites changed concurrently. Retry after verifying agreement and project.',
            );
          }

          if (prerequisiteOutcome.paymentPrerequisiteMode === 'offline_flexible_installment' && reqDoc?.schemaVersion === '1.0.0') {
            if (reqDoc.authorId !== cleanAuthorId || reqDoc.agreementExecuted !== true || !reqDoc.executionVerificationId || !reqDoc.canonicalAgreementSha256) {
              throw new BackendHttpError(409, 'AGREEMENT_NOT_EXECUTED', 'Complete the author’s agreement before activating the workspace.');
            }
            if (!paymentArrangementNote) {
              throw new BackendHttpError(400, 'OFFLINE_PAYMENT_ARRANGEMENT_REQUIRED', 'Record the approved offline payment arrangement before activation.');
            }
          }
          const nextRoles = Array.from(
            new Set([
              ...(Array.isArray(existingAccount.roles) ? existingAccount.roles : []),
              'author',
            ]),
          );
          const mergedProjects = Array.from(
            new Set([
              ...(existingAccount.authorizedProjectIds ?? []),
              ...profile.linkedProjectIds,
              ...(resolvedProjectId ? [resolvedProjectId] : []),
            ]),
          );
          const mergedRequests = Array.from(
            new Set([
              ...(existingAccount.linkedPublishingRequestIds ?? []),
              ...(settlement ? [] : profile.linkedPublishingRequestIds),
              ...(resolvedReqId ? [resolvedReqId] : []),
            ]),
          );

          const updatedAccount = {
            ...existingAccount,
            roles: nextRoles,
            status: 'active',
            activationState: 'author_workspace_active',
            authorWorkspaceEligible: true,
            bookstoreCustomerEligible: Boolean(existingAccount.bookstoreCustomerEligible),
            customerCapabilityIndependent: true,
            linkedPublishingRequestIds: mergedRequests,
            authorizedProjectIds: mergedProjects,
            paymentPrerequisiteMode: prerequisiteOutcome.paymentPrerequisiteMode,
            paymentStatus: prerequisiteOutcome.paymentStatus,
            ...(paymentArrangementNote ? { paymentArrangementNote } : {}),
            milestoneRestrictionsIndependent: true,
            activatedAt: existingAccount.activatedAt ?? ts,
            lastActionReason: reason,
            revision: (existingAccount.revision ?? 1) + 1,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const updatedMapping = {
            ...mapping,
            entitlementStatus: 'active',
            authorWorkspaceEligible: true,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const approvedProjection = {
            schemaVersion: '1.0.0',
            id: cleanAuthorId,
            authorId: cleanAuthorId,
            legacyAuthorId: profile.legacyAuthorId,
            firebaseUid: mapping.firebaseUid,
            email: existingAccount.verifiedEmail || profile.email,
            name: profile.name,
            status: 'active',
            authorWorkspaceEligible: true,
            authorizedProjectIds: mergedProjects,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.set(accountPath, updatedAccount);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`, updatedMapping);
          tx.set(`${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`, approvedProjection);

          if (promoteFinanceProject && projDoc && resolvedProjectId) {
            tx.set(`${PROJECTS_COLLECTION}/${resolvedProjectId}`, {
              ...projDoc,
              state: 'active',
              financeOnly: false,
              financePromotedAt: ts,
              milestones: initializeWorkflow(),
              workflowRevision: (projDoc.workflowRevision ?? 1) + 1,
              updatedAt: ts,
              updatedByUid: actor.uid,
            });
          }

          if (profile.crmAuthor) {
            tx.set(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`, {
              ...profile.crmAuthor,
              status: 'active_author',
              linkedProjectIds: mergedProjects,
              linkedPublishingRequestIds: mergedRequests,
              revision: (profile.crmAuthor.revision ?? 1) + 1,
              updatedAt: ts,
              updatedByUid: actor.uid,
            });
          }

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: cleanAuthorId,
            action: 'author_workspace.activated',
            actor,
            requestId: resolvedReqId,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: cleanAuthorId,
              firebaseUid: mapping.firebaseUid,
              paymentPrerequisiteMode: prerequisiteOutcome.paymentPrerequisiteMode,
              paymentStatus: prerequisiteOutcome.paymentStatus,
              authorizedProjectId,
              reason,
            },
          });

          return {
            activated: true,
            account: updatedAccount,
            identityMapping: updatedMapping,
            approvedProjection,
          };
        },
      });

      return outcome.result;
    });
  }

  /**
   * Suspends author workspace access while preserving independent bookstore customer capability.
   */
  async function suspendAuthorWorkspace(actor, authorId, rawInput = {}, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const reason = assertBoundedString(input.reason, 'reason', {
      required: true,
      min: 3,
      max: 400,
    });
    const ts = nowIso();
    const payloadHash = hashPayloadCanonical({
      authorId: cleanAuthorId,
      expectedRevision: input.expectedRevision,
      reason,
      action: 'suspend',
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_workspace:suspend:${cleanAuthorId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          const [crmSnap, legacySnap, mappingSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
          ]);
          const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          if (!mapping?.firebaseUid) {
            throw new BackendHttpError(404, 'ACCOUNT_NOT_LINKED', 'No linked author account found.');
          }
          const accountPath = `${AUTHOR_ACCOUNTS_COLLECTION}/${mapping.firebaseUid}`;
          const accountSnap = await tx.get(accountPath);
          if (!accountSnap.exists) {
            throw new BackendHttpError(404, 'ACCOUNT_NOT_LINKED', 'Author entitlement record not found.');
          }
          const existingAccount = accountSnap.data();
          assertExpectedRevision(input.expectedRevision, existingAccount.revision ?? 1);

          if (existingAccount.status !== 'active') {
            throw new BackendHttpError(
              409,
              'INVALID_STATE_TRANSITION',
              `Only active author accounts can be suspended (current status: ${existingAccount.status}).`,
            );
          }

          // Preserve bookstore customer capability independently!
          const preservedRoles = Array.isArray(existingAccount.roles)
            ? [...existingAccount.roles]
            : [];

          const updatedAccount = {
            ...existingAccount,
            roles: preservedRoles,
            status: 'suspended',
            activationState: 'suspended',
            authorWorkspaceEligible: false,
            bookstoreCustomerEligible: Boolean(existingAccount.bookstoreCustomerEligible),
            customerCapabilityIndependent: true,
            suspendedAt: ts,
            lastActionReason: reason,
            revision: (existingAccount.revision ?? 1) + 1,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const updatedMapping = {
            ...mapping,
            entitlementStatus: 'suspended',
            authorWorkspaceEligible: false,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const approvedProjection = {
            schemaVersion: '1.0.0',
            id: cleanAuthorId,
            authorId: cleanAuthorId,
            legacyAuthorId: profile.legacyAuthorId,
            firebaseUid: mapping.firebaseUid,
            email: existingAccount.verifiedEmail || profile.email,
            name: profile.name,
            status: 'suspended',
            authorWorkspaceEligible: false,
            authorizedProjectIds: existingAccount.authorizedProjectIds ?? [],
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.set(accountPath, updatedAccount);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`, updatedMapping);
          tx.set(`${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`, approvedProjection);

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: cleanAuthorId,
            action: 'author_workspace.suspended',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: cleanAuthorId,
              firebaseUid: mapping.firebaseUid,
              reason,
              bookstoreCustomerPreserved: Boolean(existingAccount.bookstoreCustomerEligible),
            },
          });

          return {
            account: updatedAccount,
            identityMapping: updatedMapping,
          };
        },
      });
      return outcome.result;
    });
  }

  /**
   * Revokes author workspace access & removes `'author'` role while preserving independent
   * bookstore customer capability (`bookstoreCustomerEligible` + `'customer'` role).
   */
  async function revokeAuthorWorkspace(actor, authorId, rawInput = {}, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const reason = assertBoundedString(input.reason, 'reason', {
      required: true,
      min: 3,
      max: 400,
    });
    const ts = nowIso();
    const payloadHash = hashPayloadCanonical({
      authorId: cleanAuthorId,
      expectedRevision: input.expectedRevision,
      reason,
      action: 'revoke',
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_workspace:revoke:${cleanAuthorId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          const [crmSnap, legacySnap, mappingSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
          ]);
          const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          if (!mapping?.firebaseUid) {
            throw new BackendHttpError(404, 'ACCOUNT_NOT_LINKED', 'No linked author account found.');
          }
          const accountPath = `${AUTHOR_ACCOUNTS_COLLECTION}/${mapping.firebaseUid}`;
          const accountSnap = await tx.get(accountPath);
          if (!accountSnap.exists) {
            throw new BackendHttpError(404, 'ACCOUNT_NOT_LINKED', 'Author entitlement record not found.');
          }
          const existingAccount = accountSnap.data();
          assertExpectedRevision(input.expectedRevision, existingAccount.revision ?? 1);

          if (existingAccount.status === 'revoked') {
            throw new BackendHttpError(409, 'INVALID_STATE_TRANSITION', 'Author workspace is already revoked.');
          }

          // Remove 'author' role, preserve 'customer' role independently!
          const preservedRoles = Array.isArray(existingAccount.roles)
            ? existingAccount.roles.filter((r) => r !== 'author')
            : [];

          const updatedAccount = {
            ...existingAccount,
            roles: preservedRoles,
            status: 'revoked',
            activationState: 'revoked',
            authorWorkspaceEligible: false,
            bookstoreCustomerEligible: Boolean(existingAccount.bookstoreCustomerEligible),
            customerCapabilityIndependent: true,
            revokedAt: ts,
            lastActionReason: reason,
            revision: (existingAccount.revision ?? 1) + 1,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const updatedMapping = {
            ...mapping,
            entitlementStatus: 'revoked',
            authorWorkspaceEligible: false,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const approvedProjection = {
            schemaVersion: '1.0.0',
            id: cleanAuthorId,
            authorId: cleanAuthorId,
            legacyAuthorId: profile.legacyAuthorId,
            firebaseUid: mapping.firebaseUid,
            email: existingAccount.verifiedEmail || profile.email,
            name: profile.name,
            status: 'revoked',
            authorWorkspaceEligible: false,
            authorizedProjectIds: existingAccount.authorizedProjectIds ?? [],
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.set(accountPath, updatedAccount);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`, updatedMapping);
          tx.set(`${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`, approvedProjection);

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: cleanAuthorId,
            action: 'author_workspace.revoked',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: cleanAuthorId,
              firebaseUid: mapping.firebaseUid,
              reason,
              bookstoreCustomerPreserved: Boolean(existingAccount.bookstoreCustomerEligible),
            },
          });

          return {
            account: updatedAccount,
            identityMapping: updatedMapping,
          };
        },
      });
      return outcome.result;
    });
  }

  /**
   * Authorized reactivation of a suspended or revoked author workspace.
   */
  async function reactivateAuthorWorkspace(actor, authorId, rawInput = {}, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const reason = assertBoundedString(input.reason, 'reason', {
      required: true,
      min: 3,
      max: 400,
    });
    const publishingRequestId = input.publishingRequestId
      ? assertValidDocId(input.publishingRequestId, 'publishingRequestId')
      : null;
    const authorizedProjectId = input.authorizedProjectId
      ? assertValidDocId(input.authorizedProjectId, 'authorizedProjectId')
      : null;
    const paymentReference = assertBoundedString(input.paymentReference ?? '', 'paymentReference', {
      max: 120,
    });
    const ts = nowIso();

    const [crmPre, legacyPre, mappingPre] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
    ]);
    const preProfile = reconcileAuthorProfiles(cleanAuthorId, crmPre, legacyPre);
    const preMapping = mappingPre.exists ? mappingPre.data() : null;
    const preAccountSnap = preMapping?.firebaseUid
      ? await db.getDoc(`${AUTHOR_ACCOUNTS_COLLECTION}/${preMapping.firebaseUid}`)
      : null;
    const preAccount = preAccountSnap?.exists ? preAccountSnap.data() : null;

    const resolvedReqId =
      publishingRequestId ??
      preMapping?.publishingRequestId ??
      preAccount?.linkedPublishingRequestIds?.[0] ??
      preProfile.linkedPublishingRequestIds[0] ??
      null;
    const resolvedProjId =
      authorizedProjectId ??
      preAccount?.authorizedProjectIds?.[0] ??
      preProfile.linkedProjectIds[0] ??
      null;

    const [preReqSnap, preProjSnap] = await Promise.all([
      resolvedReqId ? db.getDoc(`${PUBLISHING_REQUEST_COLLECTION}/${resolvedReqId}`) : Promise.resolve(null),
      resolvedProjId ? db.getDoc(`${PROJECTS_COLLECTION}/${resolvedProjId}`) : Promise.resolve(null),
    ]);

    const prerequisiteOutcome = await evaluateActivationPrerequisites({
      profile: preProfile,
      publishingRequestDoc: preReqSnap?.exists ? preReqSnap.data() : null,
      authorizedProjectDoc: preProjSnap?.exists ? preProjSnap.data() : null,
      authorizedProjectId: resolvedProjId,
      paymentReference: paymentReference || null,
    });

    const payloadHash = hashPayloadCanonical({
      authorId: cleanAuthorId,
      expectedRevision: input.expectedRevision,
      reason,
      resolvedReqId,
      resolvedProjId,
      action: 'reactivate',
    });

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `author_workspace:reactivate:${cleanAuthorId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          const [crmSnap, legacySnap, mappingSnap] = await Promise.all([
            tx.get(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
            tx.get(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
          ]);
          const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
          const mapping = mappingSnap.exists ? mappingSnap.data() : null;
          if (!mapping?.firebaseUid) {
            throw new BackendHttpError(404, 'ACCOUNT_NOT_LINKED', 'No linked author account found.');
          }
          const accountPath = `${AUTHOR_ACCOUNTS_COLLECTION}/${mapping.firebaseUid}`;
          const accountSnap = await tx.get(accountPath);
          if (!accountSnap.exists) {
            throw new BackendHttpError(404, 'ACCOUNT_NOT_LINKED', 'Author entitlement record not found.');
          }
          const existingAccount = accountSnap.data();
          assertExpectedRevision(input.expectedRevision, existingAccount.revision ?? 1);

          if (existingAccount.status !== 'suspended' && existingAccount.status !== 'revoked') {
            throw new BackendHttpError(
              409,
              'INVALID_STATE_TRANSITION',
              `Only suspended or revoked accounts can be reactivated (current status: ${existingAccount.status}).`,
            );
          }

          if (
            !existingAccount.identityProofMethod ||
            existingAccount.identityProofMethod === 'none'
          ) {
            throw new BackendHttpError(
              409,
              'HOLDER_PROOF_REQUIRED',
              'Verified account-holder identity proof is required before reactivation.',
            );
          }

          const nextRoles = Array.from(
            new Set([...(Array.isArray(existingAccount.roles) ? existingAccount.roles : []), 'author']),
          );

          const updatedAccount = {
            ...existingAccount,
            roles: nextRoles,
            status: 'active',
            activationState: 'author_workspace_active',
            authorWorkspaceEligible: true,
            bookstoreCustomerEligible: Boolean(existingAccount.bookstoreCustomerEligible),
            customerCapabilityIndependent: true,
            paymentPrerequisiteMode: prerequisiteOutcome.paymentPrerequisiteMode,
            paymentStatus: prerequisiteOutcome.paymentStatus,
            reactivatedAt: ts,
            lastActionReason: reason,
            revision: (existingAccount.revision ?? 1) + 1,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const updatedMapping = {
            ...mapping,
            entitlementStatus: 'active',
            authorWorkspaceEligible: true,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const approvedProjection = {
            schemaVersion: '1.0.0',
            id: cleanAuthorId,
            authorId: cleanAuthorId,
            legacyAuthorId: profile.legacyAuthorId,
            firebaseUid: mapping.firebaseUid,
            email: existingAccount.verifiedEmail || profile.email,
            name: profile.name,
            status: 'active',
            authorWorkspaceEligible: true,
            authorizedProjectIds: existingAccount.authorizedProjectIds ?? [],
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.set(accountPath, updatedAccount);
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`, updatedMapping);
          tx.set(`${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`, approvedProjection);

          appendAuditEventInTransaction(tx, {
            collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
            entityType: 'author_account',
            entityId: cleanAuthorId,
            action: 'author_workspace.reactivated',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: cleanAuthorId,
              firebaseUid: mapping.firebaseUid,
              previousStatus: existingAccount.status,
              reason,
            },
          });

          return {
            account: updatedAccount,
            identityMapping: updatedMapping,
          };
        },
      });
      return outcome.result;
    });
  }

  /**
   * Returns canonical account state, identity mapping, latest invitation, and profile consistency.
   */
  async function getAuthorAccountOverview(actor, authorId) {
    assertAuthorized(actor, 'author_account:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');

    const [crmSnap, legacySnap, mappingSnap, approvedSnap, invitations] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`),
      db.query(AUTHOR_INVITATIONS_COLLECTION, {
        filters: { authorId: cleanAuthorId },
        sort: 'createdAt',
        direction: 'desc',
        limit: 5,
      }),
    ]);

    const profile = reconcileAuthorProfiles(cleanAuthorId, crmSnap, legacySnap);
    const mapping = mappingSnap.exists ? mappingSnap.data() : null;
    const accountSnap = mapping?.firebaseUid
      ? await db.getDoc(`${AUTHOR_ACCOUNTS_COLLECTION}/${mapping.firebaseUid}`)
      : null;
    const account = accountSnap?.exists ? accountSnap.data() : null;
    const latestInvitation = invitations[0] ? sanitizeInvitation(invitations[0]) : null;
    const activationState = resolveActivationState(account, mapping, latestInvitation);

    return {
      authorId: cleanAuthorId,
      authorName: profile.name,
      authorEmail: profile.email,
      registrationSource: profile.registrationSource,
      activationState,
      identityMapping: mapping,
      account,
      latestInvitation,
      consistency: {
        canonicalAuthorId: cleanAuthorId,
        hasCrmAuthor: Boolean(profile.crmAuthor),
        hasLegacyAuthor: Boolean(profile.legacyAuthor),
        hasApprovedProjection: approvedSnap.exists,
        hasIdentityMapping: Boolean(mapping),
        hasAuthorAccount: Boolean(account),
        linkedFirebaseUid: account?.firebaseUid ?? mapping?.firebaseUid ?? null,
        identityProofMethod: account?.identityProofMethod ?? mapping?.identityProofMethod ?? 'none',
        consistent: true,
      },
    };
  }

  async function listAuthorAccountAuditEvents(actor, authorId) {
    assertAuthorized(actor, 'audit:read');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    return db.query(AUTHOR_IDENTITY_AUDIT_COLLECTION, {
      filters: { entityId: cleanAuthorId },
      sort: 'occurredAt',
      direction: 'desc',
      limit: 50,
    });
  }

  /**
   * Authoritative UID-based Author Portal workspace loader.
   *
   * Security guarantees:
   * - Derives author identity strictly from verified Firebase UID (`actor.uid`) -> `author_accounts/{uid}`.
   * - Requires `status === 'active'`, `authorWorkspaceEligible === true`, `'author'` role, and valid `authorId`.
   * - NEVER trusts client-supplied `authorId` or raw email alone.
   * - Isolates all projects, agreements, publishing requests, royalties, and support tickets to `account.authorId`.
   * - Strips ALL internal staff notes and internal messages.
   */
  async function hasVerifiedExecutedAgreement(authorId, mergedDoc = null) {
    if (
      Boolean(mergedDoc?.profileUnlockedByAgreementId) ||
      (Array.isArray(mergedDoc?.executedAgreementIds) && mergedDoc.executedAgreementIds.length > 0)
    ) {
      return true;
    }
    const [agreements, requests] = await Promise.all([
      db.query(AGREEMENTS_COLLECTION, {
        filters: { authorId },
        sort: '__name__',
        direction: 'asc',
        limit: 50,
      }),
      db.query(PUBLISHING_REQUEST_COLLECTION, {
        filters: { authorId },
        sort: '__name__',
        direction: 'asc',
        limit: 50,
      }),
    ]);
    return (
      agreements.some((a) => a.status === 'signed_and_executed') ||
      requests.some((r) => r.agreementExecuted === true || r.stage === 'verified_execution')
    );
  }

  async function countPublishedBooksForAuthor(authorId) {
    const projects = await db.query(PROJECTS_COLLECTION, {
      filters: { authorId },
      sort: '__name__',
      direction: 'asc',
      limit: 50,
    });
    return projects.filter(
      (p) =>
        p &&
        (p.publishedDemo === true ||
          String(p.stage ?? '').toLowerCase() === 'published' ||
          p.manualPublication?.published === true ||
          Boolean(p.publishedAt)),
    ).length;
  }

  function buildCanonicalProfilePayload(
    authorId,
    crmData,
    legacyData,
    accountEmail,
    agreementExecuted,
    publishedBooksCount = 0,
  ) {
    const merged = { ...(legacyData ?? {}), ...(crmData ?? {}), id: authorId };
    const profile = reconcileAuthorProfiles(
      authorId,
      crmData ? { exists: true, data: () => crmData } : { exists: false, data: () => null },
      legacyData ? { exists: true, data: () => legacyData } : { exists: false, data: () => null },
    );
    const completion = evaluateServerProfileCompletion(merged, true);
    const bankVerification = resolveServerBankVerification(merged);
    const badges = evaluateServerProfileBadges(merged, {
      agreementExecuted: Boolean(agreementExecuted),
      publishedBooksCount,
    });
    const progressPercent = computeServerProfileProgress(merged);
    const publicReadiness = evaluateServerPublicReadiness(merged);
    return {
      id: authorId,
      name: profile.name,
      title: merged.title || '',
      email: accountEmail || profile.email,
      portalEmail: accountEmail || merged.portalEmail || profile.email,
      phone: merged.mobileNumber || profile.phone || '',
      mobileNumber: merged.mobileNumber || profile.phone || '',
      whatsappNumber: merged.whatsappNumber || '',
      penName: merged.penName || profile.penName || '',
      address: merged.address || '',
      addressLine: merged.addressLine || '',
      city: merged.city || '',
      district: merged.district || '',
      state: merged.state || '',
      pinCode: merged.pinCode || '',
      location: merged.location || '',
      panNumber: merged.panNumber || '',
      socialLinks: merged.socialLinks ?? null,
      bio: merged.bio || '',
      photo: merged.photo || '',
      category: merged.category || '',
      role: merged.role || '',
      displayOrder: typeof merged.displayOrder === 'number' ? merged.displayOrder : null,
      showOnOurAuthors: merged.showOnOurAuthors === true,
      publicReadiness,
      progressPercent,
      planName: profile.planName,
      registrationSource: profile.registrationSource,
      profileUnlocked: true,
      profileUnlockedAt: merged.profileUnlockedAt ?? null,
      profileUnlockedByAgreementId: merged.profileUnlockedByAgreementId ?? null,
      executedAgreementIds: Array.isArray(merged.executedAgreementIds) ? merged.executedAgreementIds : [],
      publishedBooksCount,
      badges,
      royaltyPortalAccess: merged.royaltyPortalAccess === true,
      royaltyPortalGrantedAt: merged.royaltyPortalGrantedAt ?? null,
      bankDetails: merged.bankDetails ?? null,
      bankVerification,
      completion,
      profileCompletedAt: merged.profileCompletedAt ?? null,
      profileUpdatedAt: merged.profileUpdatedAt ?? merged.updatedAt ?? null,
    };
  }

  async function resolveAuthorProfileIdentity(actor) {
    assertAuthenticatedHolder(actor);
    const uid = String(actor.uid ?? '').trim();
    if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
      throw new BackendHttpError(403, 'FORBIDDEN', 'You do not have access to this profile.');
    }
    const [accountSnap, linkSnap] = await Promise.all([
      db.getDoc(`${AUTHOR_ACCOUNTS_COLLECTION}/${uid}`),
      db.getDoc(`author_uid_links/${uid}`),
    ]);
    const account = accountSnap.exists ? accountSnap.data() : null;
    const link = linkSnap.exists ? linkSnap.data() : null;
    if (
      account?.status === 'suspended' ||
      account?.status === 'revoked' ||
      link?.status === 'revoked'
    ) {
      throw new BackendHttpError(403, 'FORBIDDEN', 'This author account does not have active access.');
    }
    if (
      account &&
      account.firebaseUid === uid &&
      account.status === 'active' &&
      account.authorId
    ) {
      return {
        authorId: account.authorId,
        verifiedEmail: account.verifiedEmail || actor.email || '',
        activated: Boolean(account.authorWorkspaceEligible),
      };
    }
    if (link?.authorId && link.status === 'active') {
      return {
        authorId: link.authorId,
        verifiedEmail: actor.email || '',
        activated: false,
      };
    }
    // Pre-agreement signed-in user: deterministic UID-scoped profile ID so partial profile saves appear in Admin Authors immediately.
    const cleanUid = uid.replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'USER';
    return {
      authorId: `AUTH-USR-${cleanUid}`,
      verifiedEmail: actor.email || '',
      activated: false,
    };
  }

  async function getAuthorPortalAccess(actor) {
    const account = await authorEntitlement(db.getDoc, actor);
    return getAuthorPortalProfile(actor, account);
  }

  async function getAuthorPortalProfile(actor, account = null) {
    account ??= await resolveAuthorProfileIdentity(actor);
    const authorId = account.authorId;
    const [crm, legacy] = await Promise.all([
      db.getDoc(CRM_AUTHOR_COLLECTION + '/' + authorId),
      db.getDoc(LEGACY_AUTHORS_COLLECTION + '/' + authorId),
    ]);
    const crmData = crm.exists
      ? crm.data()
      : !legacy.exists
        ? {
            id: authorId,
            firebaseUid: actor.uid,
            name:
              (typeof actor.name === 'string' && actor.name.trim()) ||
              (account.verifiedEmail ? account.verifiedEmail.split('@')[0] : 'Author'),
            email: account.verifiedEmail || '',
            portalEmail: account.verifiedEmail || '',
            registrationSource: 'online',
            profileUnlocked: false,
          }
        : null;
    const legacyData = legacy.exists ? legacy.data() : null;
    const merged = { ...(legacyData ?? {}), ...(crmData ?? {}), id: authorId };
    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(authorId, merged),
      countPublishedBooksForAuthor(authorId),
    ]);
    const workspaceActivated = Boolean(
      account.activated === true ||
        (account.status === 'active' && account.authorWorkspaceEligible === true),
    );
    return {
      ...buildCanonicalProfilePayload(
        authorId,
        crmData,
        legacyData,
        account.verifiedEmail,
        agreementExecuted,
        publishedBooksCount,
      ),
      workspaceActivated,
    };
  }

  async function updateAuthorPortalProfile(actor, input) {
    if (!input || typeof input !== 'object') {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Profile update payload is required.');
    }
    const account = await resolveAuthorProfileIdentity(actor);
    const authorId = account.authorId;

    const [preCrm, preLegacy] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${authorId}`),
      db.getDoc(`${LEGACY_AUTHORS_COLLECTION}/${authorId}`),
    ]);
    const preMerged = {
      ...(preLegacy.exists ? preLegacy.data() : {}),
      ...(preCrm.exists ? preCrm.data() : {}),
      id: authorId,
    };
    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(authorId, preMerged),
      countPublishedBooksForAuthor(authorId),
    ]);

    const nextName =
      input.name !== undefined
        ? assertBoundedString(input.name, 'name', { min: 1, max: 120, required: true })
        : undefined;
    const nextPenName =
      input.penName !== undefined
        ? assertBoundedString(input.penName, 'penName', { max: 120 }) || null
        : undefined;
    const nextEmail =
      input.email !== undefined || input.portalEmail !== undefined
        ? assertBoundedString(input.portalEmail ?? input.email, 'email', { max: 160 }).toLowerCase() || null
        : undefined;
    if (nextEmail && !EMAIL_RE.test(nextEmail)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid email address is required.');
    }
    const nextMobile =
      input.mobileNumber !== undefined || input.phone !== undefined
        ? assertBoundedString(input.mobileNumber ?? input.phone, 'mobileNumber', { max: 30 }) || null
        : undefined;
    const nextWhatsapp =
      input.whatsappNumber !== undefined
        ? assertBoundedString(input.whatsappNumber, 'whatsappNumber', { max: 30 }) || null
        : undefined;
    const nextAddressLine =
      input.addressLine !== undefined
        ? assertBoundedString(input.addressLine, 'addressLine', { max: 240 }) || null
        : undefined;
    const nextCity =
      input.city !== undefined
        ? assertBoundedString(input.city, 'city', { max: 80 }) || null
        : undefined;
    const nextDistrict =
      input.district !== undefined
        ? assertBoundedString(input.district, 'district', { max: 80 }) || null
        : undefined;
    const nextState =
      input.state !== undefined
        ? assertBoundedString(input.state, 'state', { max: 80 }) || null
        : undefined;
    const nextPinCode =
      input.pinCode !== undefined ? sanitizePinCodeInput(input.pinCode) : undefined;
    const nextAddress =
      input.address !== undefined
        ? assertBoundedString(input.address, 'address', { max: 400 }) || null
        : undefined;
    const nextLocation =
      input.location !== undefined
        ? assertBoundedString(input.location, 'location', { max: 120 }) || null
        : undefined;
    const nextPanNumber =
      input.panNumber !== undefined ? sanitizePanNumberInput(input.panNumber) : undefined;
    const nextSocialLinks =
      input.socialLinks !== undefined ? sanitizeSocialLinksInput(input.socialLinks) : undefined;
    const nextBio =
      input.bio !== undefined
        ? assertBoundedString(input.bio, 'bio', { max: 4000 }) || null
        : undefined;
    const nextPhoto =
      input.photo !== undefined ? validateServerPhotoReference(input.photo) : undefined;
    const nextBank =
      input.bankDetails !== undefined ? sanitizeBankDetailsInput(input.bankDetails) : undefined;

    const nowIso = nowDate().toISOString();

    const result = await db.runTransaction(async (tx) => {
      const crmPath = `${CRM_AUTHOR_COLLECTION}/${authorId}`;
      const legacyPath = `${LEGACY_AUTHORS_COLLECTION}/${authorId}`;
      const approvedPath = `${APPROVED_AUTHORS_COLLECTION}/${authorId}`;
      const reminderPath = `${NOTIFICATIONS_COLLECTION}/NTF-PROFILE-${authorId}`;
      const cataloguePath = `${CATALOGUE_AUTHORS_COLLECTION}/${authorId}`;
      const publicPath = `${PUBLIC_AUTHORS_COLLECTION}/${authorId}`;

      const [crmSnap, legacySnap, approvedSnap, reminderSnap, catalogueSnap, publicSnap] =
        await Promise.all([
          tx.get(crmPath),
          tx.get(legacyPath),
          tx.get(approvedPath),
          tx.get(reminderPath),
          tx.get(cataloguePath),
          tx.get(publicPath),
        ]);

      const crmData = crmSnap.exists ? crmSnap.data() : {};
      const legacyData = legacySnap.exists ? legacySnap.data() : {};
      const current = { ...legacyData, ...crmData, id: authorId };

      const prevVerification = resolveServerBankVerification(current);
      const effectiveBank = nextBank !== undefined ? nextBank : (current.bankDetails ?? null);
      const bankChanged =
        nextBank !== undefined && hasBankDetailsChanged(current.bankDetails, effectiveBank);

      let bankVerificationStatus = prevVerification.status;
      let bankVerifiedAt = prevVerification.verifiedAt;
      let bankVerifiedBy = prevVerification.verifiedBy;
      let bankUpdatedAt = current.bankUpdatedAt ?? null;
      let bankVerificationInvalidated = false;

      if (bankChanged) {
        bankUpdatedAt = nowIso;
        bankVerifiedAt = null;
        bankVerifiedBy = null;
        if (!hasAnyBankField(effectiveBank)) {
          bankVerificationStatus = 'not_provided';
          bankVerificationInvalidated = prevVerification.status === 'verified';
        } else if (prevVerification.status === 'verified') {
          bankVerificationStatus = 'reverification_required';
          bankVerificationInvalidated = true;
        } else {
          bankVerificationStatus = 'pending_verification';
        }
      }

      const resolvedAddressLine =
        nextAddressLine !== undefined ? nextAddressLine : (current.addressLine ?? null);
      const resolvedCity = nextCity !== undefined ? nextCity : (current.city ?? null);
      const resolvedDistrict =
        nextDistrict !== undefined ? nextDistrict : (current.district ?? null);
      const resolvedState = nextState !== undefined ? nextState : (current.state ?? null);
      const resolvedPinCode = nextPinCode !== undefined ? nextPinCode : (current.pinCode ?? null);

      const hasStructuredPatch =
        nextAddressLine !== undefined ||
        nextCity !== undefined ||
        nextDistrict !== undefined ||
        nextState !== undefined ||
        nextPinCode !== undefined;

      const composedAddress = hasStructuredPatch
        ? composeServerStructuredAddress({
            addressLine: resolvedAddressLine,
            city: resolvedCity,
            district: resolvedDistrict,
            state: resolvedState,
            pinCode: resolvedPinCode,
          })
        : null;

      const resolvedAddress =
        composedAddress?.address !== undefined && composedAddress.address !== null
          ? composedAddress.address
          : nextAddress !== undefined
            ? nextAddress
            : (current.address ?? null);
      const resolvedLocation =
        composedAddress?.location !== undefined && composedAddress.location !== null
          ? composedAddress.location
          : nextLocation !== undefined
            ? nextLocation
            : (current.location ?? (resolvedAddress ? resolvedAddress.slice(0, 120) : null));

      const merged = {
        ...current,
        id: authorId,
        name: nextName ?? current.name ?? authorId,
        penName: nextPenName !== undefined ? nextPenName : (current.penName ?? null),
        email: nextEmail !== undefined ? nextEmail : (current.email ?? current.portalEmail ?? account.verifiedEmail),
        portalEmail:
          nextEmail !== undefined ? nextEmail : (current.portalEmail ?? current.email ?? account.verifiedEmail),
        phone: nextMobile !== undefined ? nextMobile : (current.phone ?? current.mobileNumber ?? null),
        mobileNumber:
          nextMobile !== undefined ? nextMobile : (current.mobileNumber ?? current.phone ?? null),
        whatsappNumber:
          nextWhatsapp !== undefined ? nextWhatsapp : (current.whatsappNumber ?? null),
        address: resolvedAddress,
        addressLine: resolvedAddressLine,
        city: resolvedCity,
        district: resolvedDistrict,
        state: resolvedState,
        pinCode: resolvedPinCode,
        location: resolvedLocation,
        panNumber: nextPanNumber !== undefined ? nextPanNumber : (current.panNumber ?? null),
        socialLinks: nextSocialLinks !== undefined ? nextSocialLinks : (current.socialLinks ?? null),
        bio: nextBio !== undefined ? nextBio : (current.bio ?? null),
        photo: nextPhoto !== undefined ? nextPhoto : (current.photo ?? null),
        bankDetails: effectiveBank,
        bankVerificationStatus,
        bankVerifiedAt,
        bankVerifiedBy,
        bankUpdatedAt,
        profileUnlocked: current.profileUnlocked ?? false,
        profileUnlockedAt: current.profileUnlockedAt ?? null,
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };

      const completion = evaluateServerProfileCompletion(merged, true);
      if (completion.status === 'complete' && !merged.profileCompletedAt) {
        merged.profileCompletedAt = nowIso;
      }

      if (crmSnap.exists || !legacySnap.exists) {
        tx.set(crmPath, merged, { merge: true });
      }
      if (legacySnap.exists) {
        tx.set(legacyPath, merged, { merge: true });
      }
      if (approvedSnap.exists) {
        // Strictly public-safe patch: NEVER write bankDetails, payoutInfo, or panNumber to approved_authors.
        tx.set(approvedPath, buildPublicApprovedAuthorPatch(merged, nowIso), { merge: true });
      }
      if (merged.showOnOurAuthors === true || catalogueSnap.exists || publicSnap.exists) {
        syncPublicCatalogueAuthorInTransaction(
          tx,
          authorId,
          merged,
          actor.uid,
          nowIso,
          catalogueSnap,
          publicSnap,
        );
      }
      if (reminderSnap.exists && completion.status === 'complete') {
        tx.set(reminderPath, { read: true, readAt: nowIso, updatedAt: nowIso }, { merge: true });
      }

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_profile',
        entityId: authorId,
        action: bankVerificationInvalidated
          ? 'author_profile.updated_bank_reverification_required'
          : 'author_profile.updated_by_author',
        actor,
        occurredAt: nowIso,
        metadata: {
          authorId,
          bankChanged,
          bankVerificationStatus,
          completionStatus: completion.status,
          completedCount: completion.completedCount,
        },
      });

      return {
        author: buildCanonicalProfilePayload(
          authorId,
          merged,
          merged,
          account.verifiedEmail,
          agreementExecuted,
          publishedBooksCount,
        ),
        bankVerificationInvalidated,
      };
    });

    return result;
  }

  const CATALOGUE_AUTHORS_COLLECTION = 'catalogue_authors';
  const PUBLIC_AUTHORS_COLLECTION = 'authors_public';

  function buildAuthorSlug(doc, authorId) {
    const base = String(doc.penName || doc.name || authorId)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    const idSuffix = String(authorId)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(-8);
    return base ? `${base}-${idSuffix || 'author'}` : `author-${idSuffix || 'profile'}`;
  }

  function syncPublicCatalogueAuthorInTransaction(
    tx,
    authorId,
    merged,
    actorUid,
    nowIso,
    prevSnap,
    prevPublicSnap = null,
  ) {
    const catPath = `${CATALOGUE_AUTHORS_COLLECTION}/${authorId}`;
    const publicPath = `${PUBLIC_AUTHORS_COLLECTION}/${authorId}`;
    const prev = prevSnap?.exists ? prevSnap.data() : null;
    const prevPublic = prevPublicSnap?.exists ? prevPublicSnap.data() : null;
    const isVisible = merged.showOnOurAuthors === true;
    const displayName = String(merged.penName || merged.name || authorId).trim();
    const displayOrder =
      typeof merged.displayOrder === 'number' && Number.isFinite(merged.displayOrder)
        ? Math.max(1, Math.min(9999, Math.round(merged.displayOrder)))
        : (prev?.displayOrder ?? prevPublic?.displayOrder ?? 9999);

    if (isVisible || prev) {
      const nextRev = (prev?.currentRevision ?? 0) + 1;
      // Strictly public-safe projection: NEVER include bankDetails, panNumber, email, phone, or street address.
      const catDoc = {
        authorId,
        slug: prev?.slug || buildAuthorSlug(merged, authorId),
        displayName,
        penName: merged.penName || null,
        photoUrl: merged.photo || null,
        role: merged.role || null,
        category: merged.category || null,
        location: merged.location || null,
        bio: merged.bio || null,
        testimonial: merged.testimonial || null,
        featuredBookId: prev?.featuredBookId ?? null,
        featuredBookTitle: merged.featuredBookTitle || prev?.featuredBookTitle || null,
        showOnOurAuthors: isVisible,
        displayOrder,
        status: isVisible ? 'published' : 'draft',
        currentRevision: nextRev,
        publishedRevision: isVisible ? nextRev : (prev?.publishedRevision ?? null),
        publishedAt: isVisible ? (prev?.publishedAt ?? nowIso) : (prev?.publishedAt ?? null),
        createdAt: prev?.createdAt ?? nowIso,
        updatedAt: nowIso,
        updatedByUid: actorUid,
      };
      tx.set(catPath, catDoc, { merge: true });
    }

    if (isVisible || prevPublic) {
      // Strictly public-safe projection for Main Website /api/authors/catalogue (`authors_public`).
      const publicDoc = {
        id: authorId,
        name: displayName,
        photo: merged.photo || '',
        role: merged.role || '',
        category: merged.category || '',
        location: merged.location || '',
        bio: merged.bio || '',
        testimonial: merged.testimonial || '',
        featuredBookTitle: merged.featuredBookTitle || prevPublic?.featuredBookTitle || '',
        displayOrder,
        showOnOurAuthors: isVisible,
        published: isVisible,
        active: isVisible,
        status: isVisible ? 'published' : 'draft',
        visibility: isVisible ? 'public' : 'private',
        updatedAt: nowIso,
      };
      tx.set(publicPath, publicDoc, { merge: true });
    }
  }

  async function listAuthorDirectory(actor, { search = '', completion = 'all' } = {}) {
    assertAuthorized(actor, 'crm:read');
    const queryBounded = async (collection, maxPages = 5) => {
      const all = [];
      let cursor = null;
      for (let page = 0; page < maxPages; page += 1) {
        const batch = await db.query(collection, {
          filters: {},
          sort: '__name__',
          direction: 'asc',
          limit: 50,
          ...(cursor ? { after: [cursor] } : {}),
        });
        all.push(...batch);
        if (batch.length < 50) break;
        const lastId = batch[batch.length - 1]?.id;
        if (typeof lastId !== 'string' || !lastId || lastId === cursor) break;
        cursor = lastId;
      }
      return all;
    };

    const [crmAuthors, legacyAuthors, agreements, projects] = await Promise.all([
      queryBounded(CRM_AUTHOR_COLLECTION),
      queryBounded(LEGACY_AUTHORS_COLLECTION),
      queryBounded(AGREEMENTS_COLLECTION),
      queryBounded(PROJECTS_COLLECTION),
    ]);

    const executedAuthorIds = new Set(
      agreements
        .filter((a) => a.status === 'signed_and_executed' && typeof a.authorId === 'string')
        .map((a) => a.authorId),
    );

    const publishedCountByAuthor = new Map();
    for (const p of projects) {
      if (
        p &&
        typeof p.authorId === 'string' &&
        (p.publishedDemo === true ||
          String(p.stage ?? '').toLowerCase() === 'published' ||
          p.manualPublication?.published === true ||
          Boolean(p.publishedAt))
      ) {
        publishedCountByAuthor.set(p.authorId, (publishedCountByAuthor.get(p.authorId) ?? 0) + 1);
      }
    }

    const byId = new Map();
    for (const doc of legacyAuthors) {
      if (doc?.id) byId.set(doc.id, { ...doc });
    }
    for (const doc of crmAuthors) {
      if (doc?.id) byId.set(doc.id, { ...(byId.get(doc.id) ?? {}), ...doc });
    }

    const q = String(search ?? '').trim().toLowerCase();
    const items = Array.from(byId.values())
      .map((doc) =>
        sanitizeAuthorDirectoryItem(
          doc,
          executedAuthorIds.has(doc.id),
          publishedCountByAuthor.get(doc.id) ?? 0,
        ),
      )
      .filter((item) => {
        if (completion && completion !== 'all' && item.completion.status !== completion) {
          return false;
        }
        if (!q) return true;
        return [item.id, item.name, item.penName ?? '', item.email ?? '', item.phone ?? '']
          .some((field) => field.toLowerCase().includes(q));
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return { items, total: items.length };
  }

  async function getAdminAuthorProfile(actor, authorId) {
    assertAuthorized(actor, 'crm:read');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const [crm, legacy] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`),
      db.getDoc(`${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`),
    ]);
    if (!crm.exists && !legacy.exists) {
      throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
    }
    const crmData = crm.exists ? crm.data() : null;
    const legacyData = legacy.exists ? legacy.data() : null;
    const merged = { ...(legacyData ?? {}), ...(crmData ?? {}), id: cleanAuthorId };
    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(cleanAuthorId, merged),
      countPublishedBooksForAuthor(cleanAuthorId),
    ]);
    return {
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        crmData,
        legacyData,
        null,
        agreementExecuted,
        publishedBooksCount,
      ),
    };
  }

  async function updateAdminAuthorProfile(actor, authorId, input) {
    assertAuthorized(actor, 'crm:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    if (!input || typeof input !== 'object') {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Profile update payload is required.');
    }

    const nextName =
      input.name !== undefined
        ? assertBoundedString(input.name, 'name', { min: 1, max: 120, required: true })
        : undefined;
    const nextTitle =
      input.title !== undefined ? assertBoundedString(input.title, 'title', { max: 160 }) : undefined;
    const nextPenName =
      input.penName !== undefined
        ? assertBoundedString(input.penName, 'penName', { max: 120 }) || null
        : undefined;
    const nextEmail =
      input.email !== undefined || input.portalEmail !== undefined
        ? assertBoundedString(input.portalEmail ?? input.email, 'email', { max: 160 }).toLowerCase() || null
        : undefined;
    if (nextEmail && !EMAIL_RE.test(nextEmail)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid email address is required.');
    }
    const nextMobile =
      input.mobileNumber !== undefined || input.phone !== undefined
        ? assertBoundedString(input.mobileNumber ?? input.phone, 'mobileNumber', { max: 30 }) || null
        : undefined;
    const nextWhatsapp =
      input.whatsappNumber !== undefined
        ? assertBoundedString(input.whatsappNumber, 'whatsappNumber', { max: 30 }) || null
        : undefined;
    const nextAddressLine =
      input.addressLine !== undefined
        ? assertBoundedString(input.addressLine, 'addressLine', { max: 240 }) || null
        : undefined;
    const nextCity =
      input.city !== undefined
        ? assertBoundedString(input.city, 'city', { max: 80 }) || null
        : undefined;
    const nextDistrict =
      input.district !== undefined
        ? assertBoundedString(input.district, 'district', { max: 80 }) || null
        : undefined;
    const nextState =
      input.state !== undefined
        ? assertBoundedString(input.state, 'state', { max: 80 }) || null
        : undefined;
    const nextPinCode =
      input.pinCode !== undefined ? sanitizePinCodeInput(input.pinCode) : undefined;
    const nextAddress =
      input.address !== undefined
        ? assertBoundedString(input.address, 'address', { max: 400 }) || null
        : undefined;
    const nextLocation =
      input.location !== undefined
        ? assertBoundedString(input.location, 'location', { max: 120 }) || null
        : undefined;
    const nextPanNumber =
      input.panNumber !== undefined ? sanitizePanNumberInput(input.panNumber) : undefined;
    const nextSocialLinks =
      input.socialLinks !== undefined ? sanitizeSocialLinksInput(input.socialLinks) : undefined;
    const nextBio =
      input.bio !== undefined
        ? assertBoundedString(input.bio, 'bio', { max: 4000 }) || null
        : undefined;
    const nextPhoto =
      input.photo !== undefined ? validateServerPhotoReference(input.photo) : undefined;
    const nextBank =
      input.bankDetails !== undefined ? sanitizeBankDetailsInput(input.bankDetails) : undefined;
    const nextCategory =
      input.category !== undefined
        ? assertBoundedString(input.category, 'category', { max: 60 }) || null
        : undefined;
    const nextRole =
      input.role !== undefined
        ? assertBoundedString(input.role, 'role', { max: 100 }) || null
        : undefined;
    const nextDisplayOrder =
      input.displayOrder !== undefined && input.displayOrder !== null
        ? Math.max(1, Math.min(9999, Math.round(Number(input.displayOrder) || 9999)))
        : undefined;
    const nextShowOnOurAuthors =
      typeof input.showOnOurAuthors === 'boolean' ? input.showOnOurAuthors : undefined;

    const nowIso = nowDate().toISOString();

    const outcome = await db.runTransaction(async (tx) => {
      const crmPath = `${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`;
      const legacyPath = `${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const approvedPath = `${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const cataloguePath = `${CATALOGUE_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const publicPath = `${PUBLIC_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const [crmSnap, legacySnap, approvedSnap, catalogueSnap, publicSnap] = await Promise.all([
        tx.get(crmPath),
        tx.get(legacyPath),
        tx.get(approvedPath),
        tx.get(cataloguePath),
        tx.get(publicPath),
      ]);
      if (!crmSnap.exists && !legacySnap.exists && !nextName) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
      }

      const crmData = crmSnap.exists ? crmSnap.data() : {};
      const legacyData = legacySnap.exists ? legacySnap.data() : {};
      const current = { ...legacyData, ...crmData, id: cleanAuthorId };

      const prevVerification = resolveServerBankVerification(current);
      const effectiveBank = nextBank !== undefined ? nextBank : (current.bankDetails ?? null);
      const bankChanged =
        nextBank !== undefined && hasBankDetailsChanged(current.bankDetails, effectiveBank);

      let bankVerificationStatus = prevVerification.status;
      let bankVerifiedAt = prevVerification.verifiedAt;
      let bankVerifiedBy = prevVerification.verifiedBy;
      let bankUpdatedAt = current.bankUpdatedAt ?? null;
      let bankVerificationInvalidated = false;

      if (bankChanged) {
        bankUpdatedAt = nowIso;
        bankVerifiedAt = null;
        bankVerifiedBy = null;
        if (!hasAnyBankField(effectiveBank)) {
          bankVerificationStatus = 'not_provided';
          bankVerificationInvalidated = prevVerification.status === 'verified';
        } else if (prevVerification.status === 'verified') {
          bankVerificationStatus = 'reverification_required';
          bankVerificationInvalidated = true;
        } else {
          bankVerificationStatus = 'pending_verification';
        }
      }

      const resolvedAddressLine =
        nextAddressLine !== undefined ? nextAddressLine : (current.addressLine ?? null);
      const resolvedCity = nextCity !== undefined ? nextCity : (current.city ?? null);
      const resolvedDistrict =
        nextDistrict !== undefined ? nextDistrict : (current.district ?? null);
      const resolvedState = nextState !== undefined ? nextState : (current.state ?? null);
      const resolvedPinCode = nextPinCode !== undefined ? nextPinCode : (current.pinCode ?? null);

      const hasStructuredPatch =
        nextAddressLine !== undefined ||
        nextCity !== undefined ||
        nextDistrict !== undefined ||
        nextState !== undefined ||
        nextPinCode !== undefined;

      const composedAddress = hasStructuredPatch
        ? composeServerStructuredAddress({
            addressLine: resolvedAddressLine,
            city: resolvedCity,
            district: resolvedDistrict,
            state: resolvedState,
            pinCode: resolvedPinCode,
          })
        : null;

      const resolvedAddress =
        composedAddress?.address !== undefined && composedAddress.address !== null
          ? composedAddress.address
          : nextAddress !== undefined
            ? nextAddress
            : (current.address ?? null);
      const resolvedLocation =
        composedAddress?.location !== undefined && composedAddress.location !== null
          ? composedAddress.location
          : nextLocation !== undefined
            ? nextLocation
            : (current.location ?? (resolvedAddress ? resolvedAddress.slice(0, 120) : null));

      const merged = {
        ...current,
        id: cleanAuthorId,
        name: nextName ?? current.name ?? cleanAuthorId,
        title: nextTitle !== undefined ? nextTitle : (current.title ?? ''),
        penName: nextPenName !== undefined ? nextPenName : (current.penName ?? null),
        email: nextEmail !== undefined ? nextEmail : (current.email ?? current.portalEmail ?? null),
        portalEmail:
          nextEmail !== undefined ? nextEmail : (current.portalEmail ?? current.email ?? null),
        phone: nextMobile !== undefined ? nextMobile : (current.phone ?? current.mobileNumber ?? null),
        mobileNumber:
          nextMobile !== undefined ? nextMobile : (current.mobileNumber ?? current.phone ?? null),
        whatsappNumber:
          nextWhatsapp !== undefined ? nextWhatsapp : (current.whatsappNumber ?? null),
        address: resolvedAddress,
        addressLine: resolvedAddressLine,
        city: resolvedCity,
        district: resolvedDistrict,
        state: resolvedState,
        pinCode: resolvedPinCode,
        location: resolvedLocation,
        panNumber: nextPanNumber !== undefined ? nextPanNumber : (current.panNumber ?? null),
        socialLinks: nextSocialLinks !== undefined ? nextSocialLinks : (current.socialLinks ?? null),
        bio: nextBio !== undefined ? nextBio : (current.bio ?? null),
        photo: nextPhoto !== undefined ? nextPhoto : (current.photo ?? null),
        category: nextCategory !== undefined ? nextCategory : (current.category ?? null),
        role: nextRole !== undefined ? nextRole : (current.role ?? null),
        displayOrder:
          nextDisplayOrder !== undefined ? nextDisplayOrder : (current.displayOrder ?? 9999),
        showOnOurAuthors:
          nextShowOnOurAuthors !== undefined
            ? nextShowOnOurAuthors
            : (current.showOnOurAuthors === true),
        bankDetails: effectiveBank,
        bankVerificationStatus,
        bankVerifiedAt,
        bankVerifiedBy,
        bankUpdatedAt,
        registrationSource: current.registrationSource ?? 'offline',
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };

      if (merged.showOnOurAuthors && input.allowIncomplete !== true) {
        const readiness = evaluateServerPublicReadiness(merged);
        if (!readiness.ready) {
          throw new BackendHttpError(
            400,
            'PUBLIC_PROFILE_INCOMPLETE',
            `Cannot show on Our Authors until these details are added: ${readiness.missing.join(', ')}.`,
            { missing: readiness.missing },
          );
        }
      }

      if (crmSnap.exists || !legacySnap.exists) {
        tx.set(crmPath, merged, { merge: true });
      }
      if (legacySnap.exists) {
        tx.set(legacyPath, merged, { merge: true });
      }
      if (approvedSnap.exists || merged.showOnOurAuthors) {
        tx.set(approvedPath, buildPublicApprovedAuthorPatch(merged, nowIso), { merge: true });
      }
      syncPublicCatalogueAuthorInTransaction(
        tx,
        cleanAuthorId,
        merged,
        actor.uid,
        nowIso,
        catalogueSnap,
        publicSnap,
      );

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_profile',
        entityId: cleanAuthorId,
        action: 'author_profile.updated_by_admin',
        actor,
        occurredAt: nowIso,
        metadata: {
          authorId: cleanAuthorId,
          bankChanged,
          bankVerificationStatus,
          showOnOurAuthors: merged.showOnOurAuthors,
        },
      });

      return { merged, bankVerificationInvalidated };
    });

    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(cleanAuthorId, outcome.merged),
      countPublishedBooksForAuthor(cleanAuthorId),
    ]);
    return {
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        outcome.merged,
        outcome.merged,
        null,
        agreementExecuted,
        publishedBooksCount,
      ),
      bankVerificationInvalidated: outcome.bankVerificationInvalidated,
    };
  }

  async function setAdminAuthorPublicVisibility(actor, authorId, input) {
    assertAuthorized(actor, 'crm:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    if (!input || typeof input !== 'object' || typeof input.showOnOurAuthors !== 'boolean') {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'showOnOurAuthors boolean is required.',
      );
    }

    const nextCategory =
      input.category !== undefined
        ? assertBoundedString(input.category, 'category', { max: 60 }) || null
        : undefined;
    const nextRole =
      input.role !== undefined
        ? assertBoundedString(input.role, 'role', { max: 100 }) || null
        : undefined;
    const nextDisplayOrder =
      input.displayOrder !== undefined && input.displayOrder !== null
        ? Math.max(1, Math.min(9999, Math.round(Number(input.displayOrder) || 9999)))
        : undefined;
    const nowIso = nowDate().toISOString();

    const updated = await db.runTransaction(async (tx) => {
      const crmPath = `${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`;
      const legacyPath = `${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const approvedPath = `${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const cataloguePath = `${CATALOGUE_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const publicPath = `${PUBLIC_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const [crmSnap, legacySnap, approvedSnap, catalogueSnap, publicSnap] = await Promise.all([
        tx.get(crmPath),
        tx.get(legacyPath),
        tx.get(approvedPath),
        tx.get(cataloguePath),
        tx.get(publicPath),
      ]);
      if (!crmSnap.exists && !legacySnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
      }

      const current = {
        ...(legacySnap.exists ? legacySnap.data() : {}),
        ...(crmSnap.exists ? crmSnap.data() : {}),
        id: cleanAuthorId,
      };

      const readiness = evaluateServerPublicReadiness(current);
      if (input.showOnOurAuthors && !readiness.ready && input.allowIncomplete !== true) {
        throw new BackendHttpError(
          400,
          'PUBLIC_PROFILE_INCOMPLETE',
          `Profile is locked from "Our Authors" until these details are added: ${readiness.missing.join(', ')}.`,
          { missing: readiness.missing },
        );
      }

      const merged = {
        ...current,
        showOnOurAuthors: input.showOnOurAuthors,
        ...(nextCategory !== undefined ? { category: nextCategory } : {}),
        ...(nextRole !== undefined ? { role: nextRole } : {}),
        ...(nextDisplayOrder !== undefined ? { displayOrder: nextDisplayOrder } : {}),
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };

      const patch = {
        showOnOurAuthors: merged.showOnOurAuthors,
        ...(nextCategory !== undefined ? { category: nextCategory } : {}),
        ...(nextRole !== undefined ? { role: nextRole } : {}),
        ...(nextDisplayOrder !== undefined ? { displayOrder: nextDisplayOrder } : {}),
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };
      if (crmSnap.exists) tx.set(crmPath, patch, { merge: true });
      if (legacySnap.exists) tx.set(legacyPath, patch, { merge: true });
      if (approvedSnap.exists || merged.showOnOurAuthors) {
        tx.set(approvedPath, buildPublicApprovedAuthorPatch(merged, nowIso), { merge: true });
      }
      syncPublicCatalogueAuthorInTransaction(
        tx,
        cleanAuthorId,
        merged,
        actor.uid,
        nowIso,
        catalogueSnap,
        publicSnap,
      );

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_profile',
        entityId: cleanAuthorId,
        action: merged.showOnOurAuthors
          ? 'author_profile.our_authors_enabled'
          : 'author_profile.our_authors_disabled',
        actor,
        occurredAt: nowIso,
        metadata: {
          authorId: cleanAuthorId,
          showOnOurAuthors: merged.showOnOurAuthors,
        },
      });

      return merged;
    });

    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(cleanAuthorId, updated),
      countPublishedBooksForAuthor(cleanAuthorId),
    ]);
    return {
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        updated,
        updated,
        null,
        agreementExecuted,
        publishedBooksCount,
      ),
    };
  }

  async function updateAdminAuthorBio(actor, authorId, input) {
    assertAuthorized(actor, 'crm:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    if (!input || typeof input !== 'object' || typeof input.bio !== 'string') {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Biography text is required.');
    }
    const cleanBio = assertBoundedString(input.bio, 'bio', { max: 4000 }) || null;
    const nowIso = nowDate().toISOString();

    const updated = await db.runTransaction(async (tx) => {
      const crmPath = `${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`;
      const legacyPath = `${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const approvedPath = `${APPROVED_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const [crmSnap, legacySnap, approvedSnap] = await Promise.all([
        tx.get(crmPath),
        tx.get(legacyPath),
        tx.get(approvedPath),
      ]);
      if (!crmSnap.exists && !legacySnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
      }

      const merged = {
        ...(legacySnap.exists ? legacySnap.data() : {}),
        ...(crmSnap.exists ? crmSnap.data() : {}),
        id: cleanAuthorId,
        bio: cleanBio,
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };

      if (crmSnap.exists) tx.set(crmPath, { bio: cleanBio, profileUpdatedAt: nowIso, updatedAt: nowIso }, { merge: true });
      if (legacySnap.exists) tx.set(legacyPath, { bio: cleanBio, profileUpdatedAt: nowIso, updatedAt: nowIso }, { merge: true });
      if (approvedSnap.exists) {
        tx.set(approvedPath, buildPublicApprovedAuthorPatch(merged, nowIso), { merge: true });
      }

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_profile',
        entityId: cleanAuthorId,
        action: 'author_profile.bio_updated_by_admin',
        actor,
        occurredAt: nowIso,
        metadata: { authorId: cleanAuthorId, bioLength: cleanBio?.length ?? 0 },
      });

      return merged;
    });

    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(cleanAuthorId, updated),
      countPublishedBooksForAuthor(cleanAuthorId),
    ]);
    return {
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        updated,
        updated,
        null,
        agreementExecuted,
        publishedBooksCount,
      ),
    };
  }

  async function setAdminBankVerification(actor, authorId, input) {
    assertAuthorized(actor, 'crm:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const decision = input?.decision;
    if (decision !== 'verify' && decision !== 'invalidate') {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Decision must be "verify" or "invalidate".');
    }
    const nowIso = nowDate().toISOString();
    const verifierLabel = actor.email || actor.uid;

    const updated = await db.runTransaction(async (tx) => {
      const crmPath = `${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`;
      const legacyPath = `${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const [crmSnap, legacySnap] = await Promise.all([tx.get(crmPath), tx.get(legacyPath)]);
      if (!crmSnap.exists && !legacySnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
      }
      const current = {
        ...(legacySnap.exists ? legacySnap.data() : {}),
        ...(crmSnap.exists ? crmSnap.data() : {}),
        id: cleanAuthorId,
      };
      if (decision === 'verify' && !hasBankDetailsProvided(current.bankDetails)) {
        throw new BackendHttpError(
          400,
          'BANK_DETAILS_INCOMPLETE',
          'Complete bank account or UPI details are required before verification.',
        );
      }
      const patch = {
        bankVerificationStatus: decision === 'verify' ? 'verified' : 'reverification_required',
        bankVerifiedAt: decision === 'verify' ? nowIso : null,
        bankVerifiedBy: decision === 'verify' ? verifierLabel : null,
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };
      if (crmSnap.exists) tx.set(crmPath, patch, { merge: true });
      if (legacySnap.exists) tx.set(legacyPath, patch, { merge: true });

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_profile',
        entityId: cleanAuthorId,
        action:
          decision === 'verify'
            ? 'author_profile.bank_verified'
            : 'author_profile.bank_verification_invalidated',
        actor,
        occurredAt: nowIso,
        metadata: { authorId: cleanAuthorId, decision, note: cleanOptNote(input?.note) },
      });

      return { ...current, ...patch };
    });

    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(cleanAuthorId, updated),
      countPublishedBooksForAuthor(cleanAuthorId),
    ]);
    return {
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        updated,
        updated,
        null,
        agreementExecuted,
        publishedBooksCount,
      ),
    };
  }

  function cleanOptNote(val) {
    return typeof val === 'string' && val.trim() ? val.trim().slice(0, 300) : null;
  }

  async function setAdminRoyaltyPortalAccess(actor, authorId, input) {
    assertAuthorized(actor, 'crm:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const enabled = input?.enabled !== false;
    const nowIso = nowDate().toISOString();
    const actorLabel = actor.email || actor.uid;

    const updated = await db.runTransaction(async (tx) => {
      const crmPath = `${CRM_AUTHOR_COLLECTION}/${cleanAuthorId}`;
      const legacyPath = `${LEGACY_AUTHORS_COLLECTION}/${cleanAuthorId}`;
      const mappingPath = `${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanAuthorId}`;
      const grantPath = `royalty_access/${cleanAuthorId}`;
      const [crmSnap, legacySnap, mappingSnap, grantSnap] = await Promise.all([
        tx.get(crmPath),
        tx.get(legacyPath),
        tx.get(mappingPath),
        tx.get(grantPath),
      ]);
      if (!crmSnap.exists && !legacySnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
      }
      const current = {
        ...(legacySnap.exists ? legacySnap.data() : {}),
        ...(crmSnap.exists ? crmSnap.data() : {}),
        id: cleanAuthorId,
      };
      const mapping = mappingSnap.exists ? mappingSnap.data() : null;
      const emailRaw = String(
        current.portalEmail || current.email || mapping?.verifiedEmail || '',
      )
        .trim()
        .toLowerCase();

      const patch = {
        royaltyPortalAccess: enabled,
        royaltyPortalGrantedAt: enabled ? nowIso : null,
        royaltyPortalGrantedBy: enabled ? actorLabel : null,
        profileUpdatedAt: nowIso,
        updatedAt: nowIso,
      };
      if (crmSnap.exists) tx.set(crmPath, patch, { merge: true });
      if (legacySnap.exists) tx.set(legacyPath, patch, { merge: true });

      if (emailRaw && /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(emailRaw)) {
        const emailHashKey =
          'royalty_emails/' + createHash('sha256').update(emailRaw).digest('hex');
        const prevGrant = grantSnap.exists ? grantSnap.data() : null;
        tx.set(
          grantPath,
          {
            ...(prevGrant ?? {}),
            authorId: cleanAuthorId,
            email: emailRaw,
            uid: mapping?.firebaseUidVerified ? mapping.firebaseUid : (prevGrant?.uid ?? null),
            active: enabled,
            updatedAt: nowIso,
            updatedByUid: actor.uid,
          },
          { merge: true },
        );
        tx.set(emailHashKey, { authorId: cleanAuthorId, active: enabled });
      }

      appendAuditEventInTransaction(tx, {
        collection: AUTHOR_IDENTITY_AUDIT_COLLECTION,
        entityType: 'author_profile',
        entityId: cleanAuthorId,
        action: enabled
          ? 'author_profile.royalty_portal_granted'
          : 'author_profile.royalty_portal_revoked',
        actor,
        occurredAt: nowIso,
        metadata: { authorId: cleanAuthorId, enabled },
      });

      return { ...current, ...patch };
    });

    const [agreementExecuted, publishedBooksCount] = await Promise.all([
      hasVerifiedExecutedAgreement(cleanAuthorId, updated),
      countPublishedBooksForAuthor(cleanAuthorId),
    ]);
    return {
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        updated,
        updated,
        null,
        agreementExecuted,
        publishedBooksCount,
      ),
    };
  }

  async function activateProfileFromVerifiedAgreement(actor, authorId, input) {
    assertAuthorized(actor, 'crm:manage');
    const cleanAuthorId = assertValidDocId(authorId, 'authorId');
    const agreementId =
      typeof input?.agreementId === 'string' && input.agreementId.trim()
        ? assertValidDocId(input.agreementId, 'agreementId')
        : null;
    const publishingRequestId =
      typeof input?.publishingRequestId === 'string' && input.publishingRequestId.trim()
        ? assertValidDocId(input.publishingRequestId, 'publishingRequestId')
        : null;

    if (!agreementId && !publishingRequestId) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        'A verified agreementId or publishingRequestId is required.',
      );
    }

    const nowIso = nowDate().toISOString();
    const outcome = await db.runTransaction(async (tx) => {
      let agreementDetails = {};
      let verifiedRef = agreementId ?? publishingRequestId;

      if (agreementId) {
        const agSnap = await tx.get(`${AGREEMENTS_COLLECTION}/${agreementId}`);
        if (!agSnap.exists) {
          throw new BackendHttpError(404, 'AGREEMENT_NOT_FOUND', 'Agreement not found.');
        }
        const ag = agSnap.data();
        if (ag.authorId !== cleanAuthorId) {
          throw new BackendHttpError(403, 'AUTHOR_MISMATCH', 'Agreement does not belong to this author.');
        }
        if (ag.status !== 'signed_and_executed') {
          throw new BackendHttpError(
            409,
            'AGREEMENT_NOT_EXECUTED',
            'Agreement must be signed and executed before unlocking the author profile.',
          );
        }
        agreementDetails = {
          fullName: ag.authorDetails?.fullName ?? ag.execution?.authorSignerName,
          penName: ag.authorDetails?.penName,
          email: ag.authorEmail ?? ag.execution?.authorSignerEmail,
          phone: ag.authorDetails?.phone,
          address: ag.authorDetails?.address,
          projectId: ag.projectId ?? null,
        };
      } else if (publishingRequestId) {
        const prSnap = await tx.get(`${PUBLISHING_REQUEST_COLLECTION}/${publishingRequestId}`);
        if (!prSnap.exists) {
          throw new BackendHttpError(404, 'REQUEST_NOT_FOUND', 'Publishing request not found.');
        }
        const pr = prSnap.data();
        if (pr.authorId !== cleanAuthorId) {
          throw new BackendHttpError(403, 'AUTHOR_MISMATCH', 'Publishing request does not belong to this author.');
        }
        if (!pr.agreementExecuted && pr.stage !== 'verified_execution') {
          throw new BackendHttpError(
            409,
            'AGREEMENT_NOT_EXECUTED',
            'Publishing request agreement must be executed before unlocking the author profile.',
          );
        }
        verifiedRef = pr.executedAgreementRef ?? publishingRequestId;
        agreementDetails = {
          fullName: pr.authorName,
          email: pr.authorEmail,
          phone: pr.authorPhone,
          projectId: pr.projectId ?? null,
        };
      }

      const activated = await activateCanonicalAuthorProfileInTransaction(tx, {
        authorId: cleanAuthorId,
        agreementId: verifiedRef,
        agreementDetails,
        actor,
        atIso: nowIso,
      });

      if (!activated.activated) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Author profile not found.');
      }
      return activated;
    });

    return {
      newlyUnlocked: outcome.newlyUnlocked,
      author: buildCanonicalProfilePayload(
        cleanAuthorId,
        outcome.author,
        outcome.author,
        null,
        true,
      ),
    };
  }

  async function getAuthorPortalWorkspace(actor, after = null) {
    const account = await authorEntitlement(db.getDoc, actor);
    const authorId = account.authorId;
    const allowedProjectIds = new Set(account.authorizedProjectIds ?? []);
    const query = (collection, cursor = null) => db.query(collection, {
      filters:{authorId},sort:'__name__',direction:'asc',limit:51,after:cursor ? [cursor] : null,
    });
    // Royalty exports need the complete authorized history, not the first 50 rows.
    // Fail closed for unpublished rows, including legacy rows without an explicit publication flag.
    async function publishedRoyaltyHistory() {
      const rows = [];
      let cursor = null;
      for (let page = 0; page < 100; page++) {
        const batch = await query(ROYALTY_STATEMENTS_COLLECTION, cursor);
        const current = batch.slice(0, 50);
        rows.push(...current.filter(record => record.authorId === authorId &&
          allowedProjectIds.has(record.projectId) && record.publishedToAuthor === true));
        if (batch.length <= 50) return rows;
        const next = current[49]?.id;
        if (!next || next === cursor) break;
        cursor = next;
      }
      throw new BackendHttpError(503, 'ROYALTY_HISTORY_UNAVAILABLE', 'Complete royalty history is unavailable.');
    }
    const [author, projects, agreements, requests, royalties, supportTickets, actions] = await Promise.all([
      getAuthorPortalProfile(actor, account),
      query(PROJECTS_COLLECTION, after),
      query(AGREEMENTS_COLLECTION),
      query(PUBLISHING_REQUEST_COLLECTION),
      publishedRoyaltyHistory(),
      query(SUPPORT_TICKETS_COLLECTION),
      db.query('publishing_tasks',{filters:{authorId},sort:'__name__',direction:'asc',limit:50}).then(rows=>rows.filter(task=>task.state==='awaiting_author')),
    ]);
    const own = record => record.authorId === authorId;
    const authorized = record => own(record) && allowedProjectIds.has(record.projectId);
    return {
      schemaVersion:'1.0.0',authMode:'firebase_uid',firebaseUid:actor.uid,authorId,accountStatus:'active',author,
      bookstoreCustomerEligible:account.bookstoreCustomerEligible === true,
      projects:await Promise.all(projects.slice(0,50).filter(project=>own(project)&&allowedProjectIds.has(project.id))
        .map(project=>projectWithCoverProgress(db,project))),
      projectCursor:projects.length>50 ? projects[49].id : null,
      actionRequired:actions.filter(authorized).map(({id,projectId,sourceKind,sourceId})=>({id,projectId,kind:sourceKind,recordId:sourceId})),
      agreements:agreements.slice(0,50).filter(record=>own(record)&&(!record.projectId||authorized(record))).map(agreementForAuthor),
      publishingRequests:requests.slice(0,50).filter(record=>own(record)&&(!record.projectId||authorized(record))).map(requestForAuthor),
      royalties:royalties.filter(authorized).map(royaltyForAuthor),
      supportTickets:supportTickets.slice(0,50).filter(record=>own(record)&&(!record.projectId||authorized(record))).map(ticketForAuthor),
    };
  }

  async function getAuthorPortalProject(actor, projectId) {
    if (actor.role !== 'author') assertAuthorized(actor,'author_portal:read_own');
    return {project:await projectWithCoverProgress(db,await projectScope(db.getDoc,actor,projectId))};
  }

  return {
    rejectStaffDirectUidLink,
    issueAuthorInvitation,
    revokeAuthorInvitation,
    acceptAuthorInvitation,
    linkVerifiedCustomerAccount,
    // Run after the ledger commits. An access issue must never prompt another charge.
    async afterSettlement(actor, plan) {
      if (plan?.paymentEnvironment !== 'live' || plan.status !== 'settled' ||
          plan.outstandingPaise !== 0 || plan.isInternalTestRecord || plan.paidPaise <= 0 ||
          plan.paidPaise !== plan.agreedTotalPaise) return plan;
      const review = { ...plan, workspaceActivation: 'review_required' };
      if (plan.reconciliationStatus !== 'balanced') return review;
      try {
        assertAuthorized(actor, 'finance:manage');
        assertAuthorized(actor, 'author_account:manage');
        const { authorId, agreementId, projectId, agreementRevision } = plan;
        const uid = (await db.getDoc(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${authorId}`)).data()?.firebaseUid;
        if (!uid) return review;
        const account = (await db.getDoc(`${AUTHOR_ACCOUNTS_COLLECTION}/${uid}`)).data();
        if (account?.authorId !== authorId) return review;
        if (account.status === 'active' && account.authorWorkspaceEligible && account.authorizedProjectIds?.includes(projectId)) {
          return { ...plan, workspaceActivation: 'active' };
        }
        const settlement = { uid, projectId, agreementRevision };
        await activateAuthorWorkspace(actor, authorId, {
          expectedRevision: account.revision, publishingRequestId: agreementId,
          reason: 'Verified full live settlement of signed agreement',
        }, { settlement, idempotencyKey: 'settlement-' + hashPayloadCanonical(settlement) });
        return { ...plan, workspaceActivation: 'active' };
      } catch {
        return review;
      }
    },
    activateAuthorWorkspace,
    suspendAuthorWorkspace,
    revokeAuthorWorkspace,
    reactivateAuthorWorkspace,
    getAuthorAccountOverview,
    listAuthorAccountAuditEvents,
    getAuthorPortalAccess,
    getAuthorPortalProfile,
    updateAuthorPortalProfile,
    listAuthorDirectory,
    getAdminAuthorProfile,
    updateAdminAuthorProfile,
    setAdminAuthorPublicVisibility,
    updateAdminAuthorBio,
    setAdminBankVerification,
    setAdminRoyaltyPortalAccess,
    activateProfileFromVerifiedAgreement,
    getAuthorPortalWorkspace,
    getAuthorPortalProject,
  };
}
