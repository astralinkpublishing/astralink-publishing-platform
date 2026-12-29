/**
 * Trusted server-side authentication and capability enforcement for Astralink Admin 30.
 * Extends the existing `/server/catalogue` and `/server/ppms` Node ESM pattern.
 *
 * Reuses Firebase Auth + existing `admins/{uid}` and `authors/{authorId}` records.
 * NEVER modifies live Firebase custom claims.
 */

export class BackendHttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'BackendHttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const ROLE_CAPABILITIES = Object.freeze({
  owner_super_admin: Object.freeze([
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
  ]),
  admin: Object.freeze([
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
  ]),
  publishing_ops: Object.freeze([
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
  ]),
  editorial: Object.freeze(['publishing_request:read_all', 'manuscript:review']),
  design: Object.freeze(['design:manage_proofs']),
  store_ops: Object.freeze(['bookstore:manage']),
  finance: Object.freeze(['publishing_request:read_all', 'finance:manage', 'audit:read']),
  support: Object.freeze(['publishing_request:read_all', 'support:manage']),
  author: Object.freeze([
    'publishing_request:create',
    'publishing_request:read_own',
    'author_portal:read_own',
    'manuscript:submit_own',
  ]),
  customer: Object.freeze([]),
});

export function hasCapability(actor, capability, nowMs = Date.now()) {
  if (!actor || typeof actor !== 'object') return false;
  if (!actor.uid || typeof actor.uid !== 'string' || !actor.uid.trim()) return false;
  if (actor.suspended === true || actor.revoked === true) return false;
  if (actor.emailVerified !== true) return false;
  if (!Number.isFinite(actor.tokenExpiresAtMs) || actor.tokenExpiresAtMs <= nowMs) {
    return false;
  }
  const caps = ROLE_CAPABILITIES[actor.role];
  return Array.isArray(caps) && caps.includes(capability);
}

export function assertAuthenticatedHolder(actor, nowMs = Date.now()) {
  if (!actor || typeof actor.uid !== 'string' || !actor.uid.trim()) {
    throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Authentication required.');
  }
  if (actor.revoked === true) {
    throw new BackendHttpError(401, 'TOKEN_REVOKED', 'Session has been revoked.');
  }
  if (!Number.isFinite(actor.tokenExpiresAtMs) || actor.tokenExpiresAtMs <= nowMs) {
    throw new BackendHttpError(401, 'TOKEN_EXPIRED', 'Authentication token has expired.');
  }
  if (actor.emailVerified !== true) {
    throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'Verified email address is required.');
  }
  if (actor.suspended === true) {
    throw new BackendHttpError(403, 'ACCOUNT_SUSPENDED', 'Account access is suspended.');
  }
  return actor;
}

export function assertAuthorized(actor, capability, nowMs = Date.now()) {
  assertAuthenticatedHolder(actor, nowMs);
  const caps = ROLE_CAPABILITIES[actor.role];
  if (!Array.isArray(caps) || !caps.includes(capability)) {
    throw new BackendHttpError(
      403,
      'FORBIDDEN',
      `Access denied: role "${actor.role ?? 'unknown'}" lacks "${capability}".`,
    );
  }
  return actor;
}

export function extractBearerToken(headers = {}) {
  const raw = headers.authorization ?? headers.Authorization ?? '';
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Verifies a Firebase ID token and resolves the actor's authoritative role from
 * `admins/{uid}` and `author_accounts` / `authors` records without mutating live claims.
 */
export async function resolveVerifiedActorFromRequest({
  headers,
  auth,
  db,
  ownerUid = process.env.ASTRALINK_OWNER_UID,
  projectId,
  nowMs = Date.now(),
}) {
  const token = extractBearerToken(headers);
  if (!token) {
    throw new BackendHttpError(401, 'UNAUTHENTICATED', 'Missing Bearer token.');
  }
  if (!auth || typeof auth.verifyIdToken !== 'function') {
    throw new BackendHttpError(
      503,
      'AUTH_SERVICE_UNAVAILABLE',
      'Firebase ID token verification service is not configured.',
    );
  }

  let decoded;
  try {
    decoded = await auth.verifyIdToken(token, true);
  } catch (err) {
    const code = err?.code || '';
    // A failed privileged revocation lookup is not proof of a bad caller token.
    if (code === 'auth/insufficient-permission') {
      throw new BackendHttpError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Session verification is temporarily unavailable.');
    }
    if (String(code).includes('revoked')) {
      throw new BackendHttpError(401, 'TOKEN_REVOKED', 'Session token has been revoked.');
    }
    if (String(code).includes('expired')) {
      throw new BackendHttpError(401, 'TOKEN_EXPIRED', 'Session token has expired.');
    }
    throw new BackendHttpError(401, 'INVALID_TOKEN', 'Invalid authentication token.');
  }

  if (projectId && (decoded?.aud !== projectId || decoded?.iss !== 'https://securetoken.google.com/'+projectId)) {
    throw new BackendHttpError(401,'INVALID_TOKEN','Token does not belong to this Firebase project.');
  }
  const uid = String(decoded?.uid ?? '').trim();
  const email = typeof decoded?.email === 'string' ? decoded.email.trim().toLowerCase() : null;
  const emailVerified = decoded?.email_verified === true || decoded?.emailVerified === true;
  const expSeconds = typeof decoded?.exp === 'number' ? decoded.exp : null;
  const tokenExpiresAtMs = expSeconds ? expSeconds * 1000 : 0;

  if (!uid || uid.includes('/') || uid.length>128) {
    throw new BackendHttpError(401, 'INVALID_TOKEN', 'Verified token is missing uid.');
  }
  if (tokenExpiresAtMs <= nowMs) {
    throw new BackendHttpError(401, 'TOKEN_EXPIRED', 'Session token has expired.');
  }

  const base={uid,email,emailVerified,tokenExpiresAtMs,role:'customer',authorId:null,suspended:false,revoked:false,bookstoreCustomerEligible:false,authorWorkspaceStatus:null};
  if(decoded.suspended === true || decoded.revoked === true) return {...base,suspended:true,revoked:decoded.revoked===true};
  const [staff,account]=await Promise.all([db.getDoc('admins/'+uid),db.getDoc('author_accounts/'+uid)]);
  const member=account.data();
  const bookstoreCustomerEligible=Boolean(member?.bookstoreCustomerEligible===true && Array.isArray(member?.roles) && member.roles.includes('customer'));
  const authorWorkspaceStatus=typeof member?.status==='string'?member.status:null;
  if(member && (member.status==='suspended' || member.status==='revoked')) return {...base,bookstoreCustomerEligible,authorWorkspaceStatus,suspended:true,revoked:member.status==='revoked'};
  const phoneVerified =
    (typeof decoded?.phone_number === 'string' && decoded.phone_number.trim().length >= 8) ||
    Boolean(email && email.startsWith('mobile.') && email.endsWith('@phone.astralink.in'));
  if(staff.exists) {
    const entry=staff.data();
    const valid=entry.active===true && !entry.suspended && !entry.revoked && Object.hasOwn(ROLE_CAPABILITIES,entry.role) && !['customer','author'].includes(entry.role);
    if(!valid || (entry.role==='owner_super_admin' && uid!==ownerUid)) return {...base,bookstoreCustomerEligible,authorWorkspaceStatus,suspended:true};
    return {...base,emailVerified:base.emailVerified||phoneVerified,bookstoreCustomerEligible,authorWorkspaceStatus,role:uid===ownerUid?'owner_super_admin':entry.role};
  }
  if(member?.status==='active' && member.firebaseUid===uid && member.authorWorkspaceEligible===true && Array.isArray(member.roles) && member.roles.includes('author') && typeof member.authorId==='string' && member.authorId.trim()) {
    return {...base,bookstoreCustomerEligible,authorWorkspaceStatus,role:'author',authorId:member.authorId};
  }
  return {...base,bookstoreCustomerEligible,authorWorkspaceStatus};
}
