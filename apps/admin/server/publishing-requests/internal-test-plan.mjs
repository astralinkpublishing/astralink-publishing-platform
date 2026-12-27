import { BackendHttpError, assertAuthorized, hasCapability } from '../foundation/auth.mjs';
import { appendAuditEventInTransaction } from '../foundation/transactions.mjs';

export const INTERNAL_TEST_PLAN_ID = 'internal_test_v1';
export const PUBLIC_ZERO_TEST_PLAN_ID = 'sandbox-zero';
export const INTERNAL_TEST_PLAN_VERSION = '1.0.0';
export const INTERNAL_TEST_PLAN_CONFIG_PATH = 'system_config/internal_test_plan';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ALLOWLIST_EMAILS = 50;

export const INTERNAL_TEST_PLAN_ENTRY = Object.freeze({
  planId: INTERNAL_TEST_PLAN_ID,
  version: INTERNAL_TEST_PLAN_VERSION,
  planName: 'Internal Test Plan',
  active: true,
  basePricePaise: 0,
  currency: 'INR',
  includedServices: Object.freeze([
    'Manuscript submission, versioning & editorial feedback',
    'Editing & interior formatting (Paperback + eBook)',
    'Cover design requirements, concepts & revisions',
    'ISBN allocation, final proof & print/digital production',
    'Astralink Bookstore & distribution tracking',
    'Royalty & sales statement workspace (test isolated)',
    '5 complimentary author copies (test workflow)',
  ]),
  deliverables: Object.freeze([
    'Paperback & eBook interior formatting',
    'Custom cover design concepts & approval workflow',
    'ISBN allocation for Paperback & eBook editions',
    'Print & digital distribution setup',
    '5 complimentary author copies (internal test allowance)',
    'Project royalty & statement reporting',
  ]),
  includedAuthorCopies: 5,
  royaltyTerms:
    '100% net profit royalty (Internal Test Plan - isolated from commercial revenue and payouts)',
  publishingTimeline: 'Internal test workflow',
  isInternalTestPlan: true,
  testEnvironmentOnly: true,
  excludeFromCommercialReporting: true,
});

function parseEmailList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
  const seen = new Set();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const normalized = item.trim().toLowerCase();
    if (!normalized || !EMAIL_RE.test(normalized)) continue;
    seen.add(normalized);
    if (seen.size >= MAX_ALLOWLIST_EMAILS) break;
  }
  return Array.from(seen);
}

/**
 * Server-authoritative environment gate.
 * Fail-closed in production: requires explicit non-production environment AND explicit enable flag.
 */
export function isInternalTestEnvironmentAllowed(env = process.env, runtimeOptions = {}) {
  const safeEnv = env && typeof env === 'object' ? env : {};
  const opts = runtimeOptions && typeof runtimeOptions === 'object' ? runtimeOptions : {};

  if (
    safeEnv.ASTRALINK_ENV === 'production' ||
    safeEnv.ASTRALINK_RELEASE_CHANNEL === 'production' ||
    opts.environment === 'production'
  ) {
    return false;
  }

  const explicitlyNonProd =
    safeEnv.ASTRALINK_BACKEND_MODE === 'emulator' ||
    safeEnv.ASTRALINK_STAGING_ENV === 'staging' ||
    opts.environment === 'staging' ||
    opts.environment === 'emulator' ||
    opts.environment === 'test' ||
    opts.environment === 'development';

  if (safeEnv.NODE_ENV === 'production' && !explicitlyNonProd) {
    return false;
  }

  if (opts.enabled === false) {
    return false;
  }

  return opts.enabled === true || safeEnv.ASTRALINK_INTERNAL_TEST_PLAN_ENABLED === 'true';
}

export function isPublicZeroTestPlanRequest(doc) {
  return Boolean(
    doc &&
      doc.selectedPlanSnapshot?.planId === PUBLIC_ZERO_TEST_PLAN_ID &&
      doc.selectedPlanSnapshot?.basePricePaise === 0 &&
      doc.agreedTotalPaise === 0,
  );
}

export function isVerifiedInternalTestRequest(doc) {
  return Boolean(
    doc &&
      doc.isInternalTestRecord === true &&
      (doc.selectedPlanSnapshot?.planId === INTERNAL_TEST_PLAN_ID ||
        doc.selectedPlanSnapshot?.planId === PUBLIC_ZERO_TEST_PLAN_ID ||
        (doc.source === 'online_request' &&
          doc.testEnvironmentOnly === true &&
          doc.excludeFromCommercialReporting === true &&
          doc.promotion?.test === true &&
          doc.promotion.planId === doc.selectedPlanSnapshot?.planId &&
          doc.promotion.planVersion === String(doc.selectedPlanSnapshot.version) &&
          doc.promotion.originalPaise === doc.selectedPlanSnapshot.basePricePaise &&
          doc.promotion.originalPaise > 0 &&
          doc.promotion.discountPaise === doc.promotion.originalPaise &&
          doc.promotion.payablePaise === 0 &&
          doc.agreementTerms?.negotiatedDiscountPaise === doc.promotion.discountPaise)) &&
      doc.agreedTotalPaise === 0,
  );
}

export function isInternalTestRecord(doc) {
  return Boolean(
    doc &&
      (doc.isInternalTestRecord === true ||
        doc.excludeFromCommercialReporting === true ||
        doc.paymentEnvironment === 'internal_test' ||
        doc.paymentSource === 'internal_zero_due_test' ||
        doc.settlementType === 'zero_due_test' ||
        doc.selectedPlanSnapshot?.planId === INTERNAL_TEST_PLAN_ID ||
        doc.selectedPlanSnapshot?.planId === PUBLIC_ZERO_TEST_PLAN_ID),
  );
}

export async function readInternalTestPlanConfig(db, { env = process.env, runtimeOptions = {} } = {}) {
  const environmentAllowed = isInternalTestEnvironmentAllowed(env, runtimeOptions);
  if (!environmentAllowed) {
    return {
      environmentAllowed: false,
      enabled: false,
      allowedEmails: [],
      updatedAt: null,
      updatedByUid: null,
    };
  }

  let stored = null;
  if (db && typeof db.getDoc === 'function') {
    try {
      const snap = await db.getDoc(INTERNAL_TEST_PLAN_CONFIG_PATH);
      stored = snap?.exists ? snap.data() : null;
    } catch {
      stored = null;
    }
  }

  const mergedEmails = Array.from(
    new Set([
      ...parseEmailList(env?.ASTRALINK_INTERNAL_TEST_PLAN_EMAILS),
      ...parseEmailList(runtimeOptions?.allowedEmails),
      ...parseEmailList(stored?.allowedEmails),
    ]),
  ).slice(0, MAX_ALLOWLIST_EMAILS);

  const enabled = typeof stored?.enabled === 'boolean' ? stored.enabled : true;

  return {
    environmentAllowed: true,
    enabled,
    allowedEmails: mergedEmails,
    updatedAt: stored?.updatedAt ?? null,
    updatedByUid: stored?.updatedByUid ?? null,
  };
}

export function isActorEligibleForInternalTestPlan(actor, config) {
  if (!config?.environmentAllowed || !config?.enabled) return false;
  if (!actor || !actor.uid) return false;

  if (
    hasCapability(actor, 'publishing_request:review') ||
    hasCapability(actor, 'author_account:manage')
  ) {
    return true;
  }

  if (actor.emailVerified !== true || typeof actor.email !== 'string') {
    return false;
  }

  const email = actor.email.trim().toLowerCase();
  return Array.isArray(config.allowedEmails) && config.allowedEmails.includes(email);
}

export async function updateInternalTestPlanConfig(
  db,
  actor,
  input,
  { env = process.env, runtimeOptions = {}, clock = () => new Date().toISOString() } = {},
) {
  assertAuthorized(actor, 'author_account:manage');
  if (!isInternalTestEnvironmentAllowed(env, runtimeOptions)) {
    throw new BackendHttpError(
      403,
      'INTERNAL_TEST_PLAN_DISABLED',
      'Internal test plan configuration is disabled in this environment.',
    );
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Configuration payload must be a JSON object.');
  }
  if (typeof input.enabled !== 'boolean') {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', 'enabled must be a boolean.');
  }

  let allowedEmails;
  if (input.allowedEmails !== undefined) {
    if (!Array.isArray(input.allowedEmails)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'allowedEmails must be an array of email addresses.');
    }
    if (input.allowedEmails.length > MAX_ALLOWLIST_EMAILS) {
      throw new BackendHttpError(
        400,
        'VALIDATION_ERROR',
        `At most ${MAX_ALLOWLIST_EMAILS} test account emails may be allowlisted.`,
      );
    }
    const normalized = [];
    for (const raw of input.allowedEmails) {
      if (typeof raw !== 'string' || !EMAIL_RE.test(raw.trim().toLowerCase())) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Every allowlisted entry must be a valid email address.');
      }
      normalized.push(raw.trim().toLowerCase());
    }
    allowedEmails = Array.from(new Set(normalized));
  }

  const nowIso = new Date(clock()).toISOString();
  await db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(INTERNAL_TEST_PLAN_CONFIG_PATH);
    const existing = existingSnap?.exists ? existingSnap.data() : null;
    const nextDoc = {
      enabled: input.enabled,
      allowedEmails: allowedEmails ?? parseEmailList(existing?.allowedEmails),
      updatedAt: nowIso,
      updatedByUid: actor.uid,
    };
    tx.set(INTERNAL_TEST_PLAN_CONFIG_PATH, nextDoc);
    appendAuditEventInTransaction(tx, {
      collection: 'publishing_request_audit_logs',
      entityType: 'internal_test_plan_config',
      entityId: INTERNAL_TEST_PLAN_ID,
      action: 'internal_test_plan.config_updated',
      actor,
      occurredAt: nowIso,
      metadata: {
        enabled: nextDoc.enabled,
        allowedEmailsCount: nextDoc.allowedEmails.length,
      },
    });
  });

  return readInternalTestPlanConfig(db, { env, runtimeOptions });
}
