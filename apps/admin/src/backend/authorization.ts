import type {
  PlatformRole,
  PublishingRequestDocumentV1,
} from './contracts.ts';

export type BackendCapability =
  | 'publishing_request:create'
  | 'publishing_request:read_all'
  | 'publishing_request:read_own'
  | 'publishing_request:review'
  | 'publishing_request:assign'
  | 'crm:read'
  | 'crm:manage'
  | 'crm:convert'
  | 'author_registration:manage'
  | 'author_account:manage'
  | 'author_portal:read_own'
  | 'manuscript:submit_own'
  | 'manuscript:review'
  | 'design:manage_proofs'
  | 'bookstore:manage'
  | 'finance:manage'
  | 'support:manage'
  | 'audit:read';

export const ROLE_CAPABILITY_MATRIX: Record<PlatformRole, readonly BackendCapability[]> = {
  owner_super_admin: [
    'publishing_request:create',
    'publishing_request:read_all',
    'publishing_request:read_own',
    'publishing_request:review',
    'publishing_request:assign',
    'crm:read',
    'crm:manage',
    'crm:convert',
    'author_registration:manage',
    'author_account:manage',
    'manuscript:review',
    'design:manage_proofs',
    'bookstore:manage',
    'finance:manage',
    'support:manage',
    'audit:read',
  ],
  admin: [
    'publishing_request:create',
    'publishing_request:read_all',
    'publishing_request:read_own',
    'publishing_request:review',
    'publishing_request:assign',
    'crm:read',
    'crm:manage',
    'crm:convert',
    'author_registration:manage',
    'author_account:manage',
    'manuscript:review',
    'design:manage_proofs',
    'bookstore:manage',
    'finance:manage',
    'support:manage',
    'audit:read',
  ],
  publishing_ops: [
    'publishing_request:create',
    'publishing_request:read_all',
    'publishing_request:review',
    'publishing_request:assign',
    'crm:read',
    'crm:manage',
    'crm:convert',
    'author_registration:manage',
    'author_account:manage',
    'manuscript:review',
    'audit:read',
  ],
  editorial: ['publishing_request:read_all', 'manuscript:review'],
  design: ['design:manage_proofs'],
  store_ops: ['bookstore:manage'],
  finance: ['publishing_request:read_all', 'finance:manage', 'audit:read'],
  support: ['publishing_request:read_all', 'support:manage'],
  author: [
    'publishing_request:create',
    'publishing_request:read_own',
    'author_portal:read_own',
    'manuscript:submit_own',
  ],
  customer: [],
};

export interface VerifiedActorContext {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role: PlatformRole;
  authorId?: string | null;
  suspended: boolean;
  revoked: boolean;
  tokenExpiresAtMs: number;
}

export function isActorSessionActive(
  actor: VerifiedActorContext | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!actor) return false;
  if (!actor.uid.trim()) return false;
  if (actor.suspended || actor.revoked) return false;
  if (!actor.emailVerified) return false;
  if (!Number.isFinite(actor.tokenExpiresAtMs) || actor.tokenExpiresAtMs <= nowMs) return false;
  return true;
}

export function hasBackendCapability(
  actor: VerifiedActorContext | null | undefined,
  capability: BackendCapability,
  nowMs = Date.now(),
): boolean {
  if (!isActorSessionActive(actor, nowMs) || !actor) return false;
  return ROLE_CAPABILITY_MATRIX[actor.role]?.includes?.(capability) === true;
}

export function assertBackendAuthorized(
  actor: VerifiedActorContext | null | undefined,
  capability: BackendCapability,
  nowMs = Date.now(),
): asserts actor is VerifiedActorContext {
  if (!actor || !actor.uid.trim()) {
    throw new Error('Authentication required.');
  }
  if (actor.revoked) {
    throw new Error('Session revoked. Sign in again.');
  }
  if (actor.suspended) {
    throw new Error('Account access is suspended.');
  }
  if (!actor.emailVerified) {
    throw new Error('Verified email address is required.');
  }
  if (!Number.isFinite(actor.tokenExpiresAtMs) || actor.tokenExpiresAtMs <= nowMs) {
    throw new Error('Authentication token expired.');
  }
  if (ROLE_CAPABILITY_MATRIX[actor.role]?.includes?.(capability) !== true) {
    throw new Error(`Access denied: missing capability "${capability}".`);
  }
}

export function isPublishingRequestOwner(
  actor: VerifiedActorContext,
  doc: Pick<PublishingRequestDocumentV1, 'authorUid' | 'authorEmail' | 'authorId'>,
): boolean {
  return Boolean(doc.authorUid && doc.authorUid === actor.uid);
}

export function canReadPublishingRequest(
  actor: VerifiedActorContext | null | undefined,
  doc: Pick<PublishingRequestDocumentV1, 'authorUid' | 'authorEmail' | 'authorId'>,
  nowMs = Date.now(),
): boolean {
  if (!isActorSessionActive(actor, nowMs) || !actor) return false;
  if (hasBackendCapability(actor, 'publishing_request:read_all', nowMs)) return true;
  if (hasBackendCapability(actor, 'publishing_request:read_own', nowMs)) {
    return isPublishingRequestOwner(actor, doc);
  }
  return false;
}

/**
 * Strips internal-only review notes before returning a Publishing Request to non-staff callers.
 */
export function projectPublishingRequestForActor(
  actor: VerifiedActorContext,
  doc: PublishingRequestDocumentV1,
): PublishingRequestDocumentV1 {
  const isStaff = hasBackendCapability(actor, 'publishing_request:read_all');
  if (isStaff) return doc;
  return {
    ...doc,
    internalNotes: '',
    coordinatorUid: null,
  };
}

