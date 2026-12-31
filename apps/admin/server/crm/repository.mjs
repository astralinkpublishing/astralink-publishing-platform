import { randomUUID } from 'node:crypto';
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
import {
  buildCanonicalIdentityMapping,
  prepareInactiveAuthorAccountRecord,
  verifyIndependentFirebaseUidOwnership,
} from '../foundation/identityVerification.mjs';
import { PUBLISHING_REQUEST_COLLECTION } from '../publishing-requests/repository.mjs';

/**
 * Trusted CRM Persistence & Transactional Lead-to-Author Conversion Service (Fast Track 1B).
 *
 * Enforces:
 * - Server-side RBAC (`crm:read`, `crm:manage`, `crm:convert`) — customers & authors are denied.
 * - Transactional duplicate lead detection (`crm_lead_active_keys`) and duplicate author guard
 *   (`crm_author_email_keys`).
 * - Bounded cursor pagination (max 50/page), search, and filtering.
 * - Immutable lead history preservation across conversion.
 * - Authorized-only project linkage (verifies project existence + explicit capability; never
 *   creates unauthorized projects).
 * - Atomic rollback and idempotent retries for lead creation and lead-to-author conversion.
 * - Canonical author identity preparation without activating author workspace access.
 */

export const CRM_LEAD_COLLECTION = 'crm_leads';
export const CRM_LEAD_ACTIVE_KEY_COLLECTION = 'crm_lead_active_keys';
export const CRM_AUTHOR_COLLECTION = 'crm_authors';
export const CRM_AUTHOR_EMAIL_KEY_COLLECTION = 'crm_author_email_keys';
export const CRM_AUDIT_COLLECTION = 'crm_audit_logs';
export const AUTHOR_IDENTITY_MAPPING_COLLECTION = 'author_identity_mappings';
export const AUTHOR_ACCOUNTS_COLLECTION = 'author_accounts';
export const PROJECTS_COLLECTION = 'projects';

export const CRM_MAX_LIST_LIMIT = 50;
export const CRM_DEFAULT_LIST_LIMIT = 20;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const VALID_LEAD_STAGES = new Set([
  'new',
  'contacted',
  'consultation',
  'proposal',
  'follow_up',
  'negotiation',
  'converted',
  'closed',
]);

const VALID_LEAD_SOURCES = new Set([
  'manual_enquiry',
  'website',
  'whatsapp',
  'phone',
  'office',
  'referral',
  'existing_member',
]);

const VALID_CONSULTATION_CHANNELS = new Set([
  'Phone',
  'WhatsApp',
  'Video call',
  'Office visit',
  'Email',
]);

function normalizeTextKey(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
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

function assertOptionalIsoDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value.trim())) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `${field} must be formatted as YYYY-MM-DD.`,
    );
  }
  return value.trim();
}

export function buildLeadActiveEmailKeyPath(email, bookTitle) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;
  const hash = hashPayloadCanonical(['email', cleanEmail, normalizeTextKey(bookTitle)]);
  return `${CRM_LEAD_ACTIVE_KEY_COLLECTION}/${hash}`;
}

export function buildLeadActiveNameKeyPath(name, bookTitle) {
  const hash = hashPayloadCanonical(['name', normalizeTextKey(name), normalizeTextKey(bookTitle)]);
  return `${CRM_LEAD_ACTIVE_KEY_COLLECTION}/${hash}`;
}

export function buildAuthorEmailKeyPath(email) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;
  const hash = hashPayloadCanonical(['author_email', cleanEmail]);
  return `${CRM_AUTHOR_EMAIL_KEY_COLLECTION}/${hash}`;
}

export function buildAuthorNameKeyPath(name) {
  const hash = hashPayloadCanonical(['author_name', normalizeTextKey(name)]);
  return `${CRM_AUTHOR_EMAIL_KEY_COLLECTION}/${hash}`;
}

function encodeCursor(updatedAt, id) {
  return Buffer.from(JSON.stringify({ u: updatedAt, i: id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    if (
      typeof parsed?.u === 'string' &&
      parsed.u.length <= 40 &&
      typeof parsed?.i === 'string' &&
      DOC_ID_RE.test(parsed.i)
    ) {
      return [parsed.u, parsed.i];
    }
  } catch {
    // Fall through to validation error.
  }
  throw new BackendHttpError(400, 'INVALID_CURSOR', 'Pagination cursor is invalid.');
}

function parseListLimit(limit) {
  if (limit === undefined || limit === null || limit === '') return CRM_DEFAULT_LIST_LIMIT;
  const num = Number(limit);
  if (!Number.isInteger(num) || num < 1 || num > CRM_MAX_LIST_LIMIT) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `limit must be an integer between 1 and ${CRM_MAX_LIST_LIMIT}.`,
    );
  }
  return num;
}

export function createCrmService({
  db,
  identityVerifier = null,
  clock = () => new Date(),
  idGenerator = () => randomUUID(),
}) {
  if (!db) {
    throw new Error('CRM service requires a Firestore persistence adapter.');
  }

  function nowIso() {
    return new Date(clock()).toISOString();
  }

  const AUTHOR_SEQ_COUNTER_PATH = 'system_counters/author_id_sequence';
  const AGREEMENT_SETTINGS_DOC_PATH = 'agreement_settings/default';

  function formatSequentialAuthorId(seq) {
    return `AST-AT-${String(Math.max(1, seq)).padStart(3, '0')}`;
  }

  function nextSequentialNumber(counterSnap, settingsSnap) {
    const lastSeq =
      counterSnap?.exists && Number.isSafeInteger(counterSnap.data()?.lastSeq)
        ? counterSnap.data().lastSeq
        : 0;
    const configuredFloor =
      settingsSnap?.exists && Number.isSafeInteger(settingsSnap.data()?.nextAuthorSequence)
        ? settingsSnap.data().nextAuthorSequence
        : 1;
    return Math.max(lastSeq + 1, configuredFloor, 1);
  }

  function todayDateString() {
    return nowIso().slice(0, 10);
  }

  /**
   * Manual lead creation & enquiry management with duplicate lead detection and idempotency.
   */
  async function createLead(actor, rawInput, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'crm:manage');

    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const name = assertBoundedString(input.name, 'name', { required: true, max: 120 });
    const bookTitle = assertBoundedString(input.bookTitle, 'bookTitle', { required: true, max: 180 });
    const email = normalizeEmail(
      assertBoundedString(input.email ?? '', 'email', { required: false, max: 254 }),
    );
    if (email && !EMAIL_RE.test(email)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid email address is required.');
    }
    const phone = assertBoundedString(input.phone ?? '', 'phone', { max: 30 });
    const source = input.source ?? 'manual_enquiry';
    if (!VALID_LEAD_SOURCES.has(source)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid lead source.');
    }
    const assignedCoordinatorUid = input.assignedCoordinatorUid
      ? assertValidDocId(input.assignedCoordinatorUid, 'assignedCoordinatorUid')
      : actor.uid;
    const assignedCoordinatorName = assertBoundedString(
      input.assignedCoordinatorName ?? actor.email ?? 'Coordinator',
      'assignedCoordinatorName',
      { max: 120 },
    );
    const followUpDate = assertOptionalIsoDate(input.followUpDate, 'followUpDate');
    const internalNotes = assertBoundedString(input.internalNotes ?? '', 'internalNotes', {
      max: 2000,
    });

    const normalizedPayload = {
      name,
      email,
      phone,
      bookTitle,
      source,
      assignedCoordinatorUid,
      assignedCoordinatorName,
      followUpDate,
      internalNotes,
    };
    const payloadHash = hashPayloadCanonical(normalizedPayload);
    const emailKeyPath = buildLeadActiveEmailKeyPath(email, bookTitle);
    const nameKeyPath = buildLeadActiveNameKeyPath(name, bookTitle);
    const ts = nowIso();

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: 'crm_lead:create',
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          // Read ALL duplicate guards BEFORE any write
          const [nameKeySnap, emailKeySnap] = await Promise.all([
            tx.get(nameKeyPath),
            emailKeyPath ? tx.get(emailKeyPath) : Promise.resolve(null),
          ]);

          if (nameKeySnap.exists && nameKeySnap.data()?.active === true) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_LEAD',
              'An open enquiry already exists for this author and book title.',
              { existingLeadId: nameKeySnap.data()?.leadId ?? null },
            );
          }
          if (emailKeySnap?.exists && emailKeySnap.data()?.active === true) {
            throw new BackendHttpError(
              409,
              'DUPLICATE_LEAD',
              'An open enquiry already exists for this email and book title.',
              { existingLeadId: emailKeySnap.data()?.leadId ?? null },
            );
          }

          const leadId = `LEAD-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()}`;
          const leadDoc = {
            schemaVersion: '1.0.0',
            id: leadId,
            name,
            email,
            phone,
            bookTitle,
            source,
            stage: 'new',
            assignedCoordinatorUid,
            assignedCoordinatorName,
            followUpDate,
            internalNotes,
            consultations: [],
            events: [
              {
                id: `EVT-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}`,
                at: ts,
                action: 'Enquiry recorded',
                note: followUpDate ? `Follow-up scheduled for ${followUpDate}` : '',
                actorUid: actor.uid,
                actorName: assignedCoordinatorName,
              },
            ],
            authorId: null,
            publishingRequestId: null,
            linkedProjectIds: [],
            revision: 1,
            createdAt: ts,
            createdByUid: actor.uid,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          tx.create(`${CRM_LEAD_COLLECTION}/${leadId}`, leadDoc);
          tx.set(nameKeyPath, {
            active: true,
            leadId,
            updatedAt: ts,
          });
          if (emailKeyPath) {
            tx.set(emailKeyPath, {
              active: true,
              leadId,
              updatedAt: ts,
            });
          }

          appendAuditEventInTransaction(tx, {
            collection: CRM_AUDIT_COLLECTION,
            entityType: 'crm_lead',
            entityId: leadId,
            action: 'crm_lead.created',
            actor,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              source,
              stage: 'new',
              assignedCoordinatorName,
            },
          });

          return leadDoc;
        },
      });

      return {
        created: !outcome.replayed,
        lead: outcome.result,
      };
    });
  }

  async function getLead(actor, leadId) {
    assertAuthorized(actor, 'crm:read');
    const cleanId = assertValidDocId(leadId, 'leadId');
    const snap = await db.getDoc(`${CRM_LEAD_COLLECTION}/${cleanId}`);
    if (!snap.exists) {
      throw new BackendHttpError(404, 'NOT_FOUND', `CRM lead "${cleanId}" not found.`);
    }
    return snap.data();
  }

  async function listLeads(actor, query = {}) {
    assertAuthorized(actor, 'crm:read');
    const limit = parseListLimit(query.limit);
    const after = decodeCursor(query.cursor);
    const filters = {};
    if (query.stage) {
      if (!VALID_LEAD_STAGES.has(query.stage)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid lead stage filter.');
      }
      filters.stage = query.stage;
    }
    if (query.assignedCoordinatorName) {
      filters.assignedCoordinatorName = assertBoundedString(
        query.assignedCoordinatorName,
        'assignedCoordinatorName',
        { max: 120 },
      );
    }

    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
    const followUpDue = query.followUpDue === true || query.followUpDue === 'true';
    const today = todayDateString();

    const needsInMemoryFilter = Boolean(search || followUpDue);
    const fetchLimit = needsInMemoryFilter ? CRM_MAX_LIST_LIMIT + 1 : limit + 1;

    const rows = await db.query(CRM_LEAD_COLLECTION, {
      filters,
      sort: 'updatedAt',
      direction: 'desc',
      after,
      limit: fetchLimit,
    });

    const filtered = rows.filter((lead) => {
      if (followUpDue) {
        const open = lead.stage !== 'converted' && lead.stage !== 'closed';
        if (!open || !lead.followUpDate || lead.followUpDate > today) return false;
      }
      if (search) {
        const haystack = [
          lead.id,
          lead.name,
          lead.email,
          lead.phone,
          lead.bookTitle,
          lead.assignedCoordinatorName,
          lead.publishingRequestId ?? '',
          lead.authorId ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const hasMore = filtered.length > limit;
    const items = filtered.slice(0, limit);
    const last = items[items.length - 1];

    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.updatedAt, last.id) : null,
      limit,
    };
  }

  /**
   * Update lead assignment, stage, follow-up date, internal notes & activity history.
   */
  async function updateLead(actor, leadId, rawInput) {
    assertAuthorized(actor, 'crm:manage');
    const cleanId = assertValidDocId(leadId, 'leadId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const expectedRevision = input.expectedRevision;

    if (input.stage !== undefined) {
      if (input.stage === 'converted') {
        throw new BackendHttpError(
          400,
          'VALIDATION_ERROR',
          'Use the lead conversion operation to convert a lead to an author.',
        );
      }
      if (!VALID_LEAD_STAGES.has(input.stage)) {
        throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid lead stage.');
      }
    }

    const assignedCoordinatorUid =
      input.assignedCoordinatorUid !== undefined
        ? input.assignedCoordinatorUid
          ? assertValidDocId(input.assignedCoordinatorUid, 'assignedCoordinatorUid')
          : null
        : undefined;
    const assignedCoordinatorName =
      input.assignedCoordinatorName !== undefined
        ? assertBoundedString(input.assignedCoordinatorName, 'assignedCoordinatorName', {
            required: true,
            max: 120,
          })
        : undefined;
    const followUpDate =
      input.followUpDate !== undefined
        ? assertOptionalIsoDate(input.followUpDate, 'followUpDate')
        : undefined;
    const internalNotes =
      input.internalNotes !== undefined
        ? assertBoundedString(input.internalNotes, 'internalNotes', { max: 2000 })
        : undefined;
    const activityNote = assertBoundedString(input.activityNote ?? '', 'activityNote', {
      max: 1000,
    });
    const actorName = assertBoundedString(
      input.actorName ?? actor.email ?? 'Coordinator',
      'actorName',
      { max: 120 },
    );

    const ts = nowIso();

    return db.runTransaction(async (tx) => {
      const leadPath = `${CRM_LEAD_COLLECTION}/${cleanId}`;
      const snap = await tx.get(leadPath);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', `CRM lead "${cleanId}" not found.`);
      }
      const existing = snap.data();
      assertExpectedRevision(existing.revision, expectedRevision, 'CRM lead');

      if (existing.stage === 'converted' || existing.stage === 'closed') {
        throw new BackendHttpError(
          409,
          'LEAD_ALREADY_CLOSED',
          `Lead "${cleanId}" is ${existing.stage} and cannot be edited.`,
        );
      }

      const nextStage = input.stage ?? existing.stage;
      const nextFollowUp = followUpDate !== undefined ? followUpDate : existing.followUpDate;
      const nextCoordinatorUid =
        assignedCoordinatorUid !== undefined
          ? assignedCoordinatorUid
          : existing.assignedCoordinatorUid;
      const nextCoordinatorName =
        assignedCoordinatorName !== undefined
          ? assignedCoordinatorName
          : existing.assignedCoordinatorName;
      const nextInternalNotes =
        internalNotes !== undefined ? internalNotes : existing.internalNotes;

      const actions = [];
      if (nextStage !== existing.stage) actions.push(`Stage changed to ${nextStage}`);
      if (nextCoordinatorName !== existing.assignedCoordinatorName) {
        actions.push(`Assigned to ${nextCoordinatorName}`);
      }
      if (nextFollowUp !== existing.followUpDate) {
        actions.push(nextFollowUp ? `Follow-up scheduled for ${nextFollowUp}` : 'Follow-up cleared');
      }
      if (actions.length === 0) actions.push('Enquiry updated');

      const nextEvents = [
        ...(Array.isArray(existing.events) ? existing.events : []),
        {
          id: `EVT-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}`,
          at: ts,
          action: actions.join(' · '),
          note: activityNote,
          actorUid: actor.uid,
          actorName,
        },
      ];

      const updated = {
        ...existing,
        stage: nextStage,
        assignedCoordinatorUid: nextCoordinatorUid,
        assignedCoordinatorName: nextCoordinatorName,
        followUpDate: nextFollowUp,
        internalNotes: nextInternalNotes,
        events: nextEvents,
        revision: existing.revision + 1,
        updatedAt: ts,
        updatedByUid: actor.uid,
      };

      tx.set(leadPath, updated);

      // Release duplicate lead lock when closed
      if (nextStage === 'closed') {
        const nameKeyPath = buildLeadActiveNameKeyPath(existing.name, existing.bookTitle);
        const emailKeyPath = buildLeadActiveEmailKeyPath(existing.email, existing.bookTitle);
        tx.set(nameKeyPath, { active: false, leadId: cleanId, updatedAt: ts });
        if (emailKeyPath) {
          tx.set(emailKeyPath, { active: false, leadId: cleanId, updatedAt: ts });
        }
      }

      appendAuditEventInTransaction(tx, {
        collection: CRM_AUDIT_COLLECTION,
        entityType: 'crm_lead',
        entityId: cleanId,
        action: nextStage === 'closed' ? 'crm_lead.closed' : 'crm_lead.updated',
        actor,
        occurredAt: ts,
        metadata: {
          previousStage: existing.stage,
          nextStage,
          assignedCoordinatorName: nextCoordinatorName,
          followUpDate: nextFollowUp,
          revision: updated.revision,
        },
      });

      return updated;
    });
  }

  /**
   * Append consultation record to a CRM lead and optionally update follow-up schedule.
   */
  async function addLeadConsultation(actor, leadId, rawInput) {
    assertAuthorized(actor, 'crm:manage');
    const cleanId = assertValidDocId(leadId, 'leadId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const expectedRevision = input.expectedRevision;
    const channel = input.channel;
    if (!VALID_CONSULTATION_CHANNELS.has(channel)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid consultation channel.');
    }
    const summary = assertBoundedString(input.summary, 'summary', { required: true, max: 1500 });
    const coordinator = assertBoundedString(
      input.coordinator ?? actor.email ?? 'Coordinator',
      'coordinator',
      { max: 120 },
    );
    const followUpDate = assertOptionalIsoDate(input.followUpDate, 'followUpDate');
    const ts = nowIso();

    return db.runTransaction(async (tx) => {
      const leadPath = `${CRM_LEAD_COLLECTION}/${cleanId}`;
      const snap = await tx.get(leadPath);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', `CRM lead "${cleanId}" not found.`);
      }
      const existing = snap.data();
      assertExpectedRevision(existing.revision, expectedRevision, 'CRM lead');

      if (existing.stage === 'converted' || existing.stage === 'closed') {
        throw new BackendHttpError(
          409,
          'LEAD_ALREADY_CLOSED',
          `Cannot log consultation on ${existing.stage} lead.`,
        );
      }

      const consultation = {
        id: `CON-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}`,
        at: ts,
        coordinator,
        coordinatorUid: actor.uid,
        channel,
        summary,
        followUpDate,
      };

      const nextStage =
        existing.stage === 'new' || existing.stage === 'contacted'
          ? 'consultation'
          : existing.stage;

      const updated = {
        ...existing,
        stage: nextStage,
        followUpDate: followUpDate ?? existing.followUpDate,
        consultations: [consultation, ...(Array.isArray(existing.consultations) ? existing.consultations : [])],
        events: [
          ...(Array.isArray(existing.events) ? existing.events : []),
          {
            id: `EVT-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}`,
            at: ts,
            action: `${channel} consultation logged`,
            note: summary,
            actorUid: actor.uid,
            actorName: coordinator,
          },
        ],
        revision: existing.revision + 1,
        updatedAt: ts,
        updatedByUid: actor.uid,
      };

      tx.set(leadPath, updated);

      appendAuditEventInTransaction(tx, {
        collection: CRM_AUDIT_COLLECTION,
        entityType: 'crm_lead',
        entityId: cleanId,
        action: 'crm_lead.consultation_logged',
        actor,
        occurredAt: ts,
        metadata: {
          consultationId: consultation.id,
          channel,
          followUpDate,
          nextStage,
          revision: updated.revision,
        },
      });

      return updated;
    });
  }

  /**
   * Link an existing Fast Track 1A Publishing Request to a CRM lead transactionally.
   */
  async function linkPublishingRequest(actor, leadId, rawInput) {
    assertAuthorized(actor, 'crm:manage');
    const cleanId = assertValidDocId(leadId, 'leadId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const expectedRevision = input.expectedRevision;
    const publishingRequestId = assertValidDocId(input.publishingRequestId, 'publishingRequestId');
    const actorName = assertBoundedString(
      input.actorName ?? actor.email ?? 'Coordinator',
      'actorName',
      { max: 120 },
    );
    const ts = nowIso();

    return db.runTransaction(async (tx) => {
      const leadPath = `${CRM_LEAD_COLLECTION}/${cleanId}`;
      const requestPath = `${PUBLISHING_REQUEST_COLLECTION}/${publishingRequestId}`;
      const [leadSnap, reqSnap] = await Promise.all([tx.get(leadPath), tx.get(requestPath)]);

      if (!leadSnap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', `CRM lead "${cleanId}" not found.`);
      }
      if (!reqSnap.exists) {
        throw new BackendHttpError(
          404,
          'PUBLISHING_REQUEST_NOT_FOUND',
          `Publishing request "${publishingRequestId}" not found.`,
        );
      }

      const existing = leadSnap.data();
      assertExpectedRevision(existing.revision, expectedRevision, 'CRM lead');

      const updated = {
        ...existing,
        publishingRequestId,
        events: [
          ...(Array.isArray(existing.events) ? existing.events : []),
          {
            id: `EVT-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}`,
            at: ts,
            action: 'Publishing request linked',
            note: `Linked ${publishingRequestId}`,
            actorUid: actor.uid,
            actorName,
          },
        ],
        revision: existing.revision + 1,
        updatedAt: ts,
        updatedByUid: actor.uid,
      };

      tx.set(leadPath, updated);

      appendAuditEventInTransaction(tx, {
        collection: CRM_AUDIT_COLLECTION,
        entityType: 'crm_lead',
        entityId: cleanId,
        action: 'crm_lead.publishing_request_linked',
        actor,
        requestId: publishingRequestId,
        occurredAt: ts,
        metadata: {
          publishingRequestId,
          revision: updated.revision,
        },
      });

      return updated;
    });
  }

  /**
   * Trusted, transactional Lead-to-Author Conversion.
   *
   * Guarantees:
   * - Preserves all existing lead history (`events`, `consultations`, `internalNotes`) immutably.
   * - Prevents duplicate author profiles (`409 DUPLICATE_AUTHOR_PROFILE`) unless `existingAuthorId`
   *   is explicitly provided and verified.
   * - Links author and publishing request references atomically.
   * - Links eligible project references ONLY after explicit authorization (`authorizeProjectLink === true`
   *   and caller holds `publishing_request:review`) and project ownership verification. Never creates projects.
   * - Independently verifies any supplied `firebaseUid` before preparation (rejects unverified UIDs).
   * - Prepares canonical `author_identity_mappings/{authorId}` without activating workspace access.
   * - Idempotent on retry; rolls back completely on any transaction error.
   */
  async function convertLeadToAuthor(actor, leadId, rawInput, { idempotencyKey } = {}) {
    assertAuthorized(actor, 'crm:convert');
    const cleanLeadId = assertValidDocId(leadId, 'leadId');
    const input = rawInput && typeof rawInput === 'object' ? rawInput : {};
    const expectedRevision = input.expectedRevision;

    const existingAuthorId = input.existingAuthorId
      ? assertValidDocId(input.existingAuthorId, 'existingAuthorId')
      : null;
    const emailOverride = normalizeEmail(
      assertBoundedString(input.email ?? '', 'email', { max: 254 }),
    );
    if (emailOverride && !EMAIL_RE.test(emailOverride)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Valid email address is required.');
    }
    const phoneOverride = assertBoundedString(input.phone ?? '', 'phone', { max: 30 });
    const whatsapp = assertBoundedString(input.whatsapp ?? '', 'whatsapp', { max: 30 });
    const penName = assertBoundedString(input.penName ?? '', 'penName', { max: 100 });
    const planName = assertBoundedString(input.planName ?? '', 'planName', { max: 60 });
    const publishingRequestIdInput = input.publishingRequestId
      ? assertValidDocId(input.publishingRequestId, 'publishingRequestId')
      : null;
    const customerAccountId = input.customerAccountId
      ? assertValidDocId(input.customerAccountId, 'customerAccountId')
      : null;
    const projectIdInput = input.projectId
      ? assertValidDocId(input.projectId, 'projectId')
      : null;
    const authorizeProjectLink = input.authorizeProjectLink === true;
    const rawFirebaseUid = typeof input.firebaseUid === 'string' ? input.firebaseUid.trim() : '';
    const actorName = assertBoundedString(
      input.actorName ?? actor.email ?? 'Coordinator',
      'actorName',
      { max: 120 },
    );
    const coordinatorNameInput = assertBoundedString(input.coordinatorName ?? '', 'coordinatorName', {
      max: 120,
    });

    // Enforce project link authorization BEFORE transaction
    if (projectIdInput) {
      if (!authorizeProjectLink || !hasCapability(actor, 'publishing_request:review')) {
        throw new BackendHttpError(
          403,
          'PROJECT_LINK_UNAUTHORIZED',
          'Linking a publishing project requires explicit authorization and publishing review capability.',
        );
      }
    }

    // Pre-read lead email only if firebaseUid requires independent ownership check before transaction
    let verifiedIdentity = {
      provided: false,
      verified: false,
      firebaseUid: null,
      verificationSource: 'none',
    };
    if (rawFirebaseUid) {
      const preLeadSnap = await db.getDoc(`${CRM_LEAD_COLLECTION}/${cleanLeadId}`);
      const candidateEmail = emailOverride || preLeadSnap.data()?.email || '';
      verifiedIdentity = await verifyIndependentFirebaseUidOwnership({
        firebaseUid: rawFirebaseUid,
        expectedEmail: candidateEmail,
        identityVerifier,
      });
    }

    const payloadHash = hashPayloadCanonical({
      leadId: cleanLeadId,
      expectedRevision,
      existingAuthorId,
      emailOverride,
      phoneOverride,
      whatsapp,
      penName,
      planName,
      publishingRequestIdInput,
      customerAccountId,
      projectIdInput,
      authorizeProjectLink,
      firebaseUid: verifiedIdentity.firebaseUid,
    });

    const ts = nowIso();

    return db.runTransaction(async (tx) => {
      const outcome = await executeIdempotentInTransaction({
        tx,
        scope: `crm_lead:convert:${cleanLeadId}`,
        idempotencyKey,
        payloadHash,
        nowIso: ts,
        actorUid: actor.uid,
        execute: async () => {
          // 1. Read lead first
          const leadPath = `${CRM_LEAD_COLLECTION}/${cleanLeadId}`;
          const leadSnap = await tx.get(leadPath);
          if (!leadSnap.exists) {
            throw new BackendHttpError(404, 'NOT_FOUND', `CRM lead "${cleanLeadId}" not found.`);
          }
          const lead = leadSnap.data();
          assertExpectedRevision(lead.revision, expectedRevision, 'CRM lead');

          if (lead.stage === 'converted' || lead.stage === 'closed') {
            throw new BackendHttpError(
              409,
              'LEAD_ALREADY_CLOSED',
              `Lead "${cleanLeadId}" is already ${lead.stage}.`,
            );
          }

          const finalEmail = emailOverride || normalizeEmail(lead.email);
          if (verifiedIdentity.verified && !finalEmail) {
            throw new BackendHttpError(
              400,
              'VALIDATION_ERROR',
              'Author email is required when linking a verified Firebase UID.',
            );
          }
          const finalPublishingRequestId = publishingRequestIdInput || lead.publishingRequestId || null;

          // 2. Gather ALL secondary reads BEFORE any writes (Firestore transaction requirement)
          const authorEmailKeyPath = buildAuthorEmailKeyPath(finalEmail);
          const authorNameKeyPath = buildAuthorNameKeyPath(lead.name);
          const existingAuthorPath = existingAuthorId
            ? `${CRM_AUTHOR_COLLECTION}/${existingAuthorId}`
            : null;
          const requestPath = finalPublishingRequestId
            ? `${PUBLISHING_REQUEST_COLLECTION}/${finalPublishingRequestId}`
            : null;
          const projectPath = projectIdInput
            ? `${PROJECTS_COLLECTION}/${projectIdInput}`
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
            authorNameKeySnap,
            requestSnap,
            projectSnap,
            existingMappingSnap,
            accountSnap,
            seqCounterSnap,
            agSettingsSnap,
          ] = await Promise.all([
            existingAuthorPath ? tx.get(existingAuthorPath) : Promise.resolve(null),
            authorEmailKeyPath ? tx.get(authorEmailKeyPath) : Promise.resolve(null),
            tx.get(authorNameKeyPath),
            requestPath ? tx.get(requestPath) : Promise.resolve(null),
            projectPath ? tx.get(projectPath) : Promise.resolve(null),
            existingMappingPath ? tx.get(existingMappingPath) : Promise.resolve(null),
            accountPath ? tx.get(accountPath) : Promise.resolve(null),
            !existingAuthorId ? tx.get(AUTHOR_SEQ_COUNTER_PATH) : Promise.resolve(null),
            !existingAuthorId ? tx.get(AGREEMENT_SETTINGS_DOC_PATH) : Promise.resolve(null),
          ]);

          // 3. Validate all read invariants
          if (existingAuthorId && !existingAuthorSnap?.exists) {
            throw new BackendHttpError(
              404,
              'AUTHOR_NOT_FOUND',
              `Author "${existingAuthorId}" not found.`,
            );
          }

          if (!existingAuthorId) {
            if (authorEmailKeySnap?.exists && authorEmailKeySnap.data()?.authorId) {
              throw new BackendHttpError(
                409,
                'DUPLICATE_AUTHOR_PROFILE',
                'An author profile with this email already exists. Select the existing author to link instead.',
                { existingAuthorId: authorEmailKeySnap.data().authorId },
              );
            }
            if (!finalEmail && authorNameKeySnap?.exists && authorNameKeySnap.data()?.authorId) {
              throw new BackendHttpError(
                409,
                'DUPLICATE_AUTHOR_PROFILE',
                'An author profile with this name already exists. Select the existing author or provide a distinct email.',
                { existingAuthorId: authorNameKeySnap.data().authorId },
              );
            }
          }

          if (finalPublishingRequestId && !requestSnap?.exists) {
            throw new BackendHttpError(
              404,
              'PUBLISHING_REQUEST_NOT_FOUND',
              `Publishing request "${finalPublishingRequestId}" not found.`,
            );
          }

          const allocatedLeadSeq = existingAuthorId
            ? null
            : nextSequentialNumber(seqCounterSnap, agSettingsSnap);
          const targetAuthorId = existingAuthorId
            ? existingAuthorId
            : formatSequentialAuthorId(allocatedLeadSeq);

          if (projectIdInput) {
            if (!projectSnap?.exists) {
              throw new BackendHttpError(
                404,
                'PROJECT_NOT_FOUND',
                `Project "${projectIdInput}" not found. Lead conversion never creates unauthorized projects.`,
              );
            }
            const projectDoc = projectSnap.data();
            if (projectDoc.authorId && projectDoc.authorId !== targetAuthorId) {
              throw new BackendHttpError(
                409,
                'PROJECT_AUTHOR_CONFLICT',
                `Project "${projectIdInput}" belongs to another author and cannot be linked.`,
              );
            }
          }

          // 4. Construct updated author, lead, publishing request, and identity mapping
          const existingAuthor = existingAuthorSnap?.exists ? existingAuthorSnap.data() : null;
          const mergedRequestIds = Array.from(
            new Set([
              ...(existingAuthor?.linkedPublishingRequestIds ?? []),
              ...(finalPublishingRequestId ? [finalPublishingRequestId] : []),
            ]),
          );
          const mergedProjectIds = Array.from(
            new Set([
              ...(existingAuthor?.linkedProjectIds ?? []),
              ...(lead.linkedProjectIds ?? []),
              ...(projectIdInput ? [projectIdInput] : []),
            ]),
          );

          const authorDoc = existingAuthor
            ? {
                ...existingAuthor,
                email: existingAuthor.email || finalEmail,
                phone: phoneOverride || existingAuthor.phone || lead.phone || '',
                whatsapp: whatsapp || existingAuthor.whatsapp || phoneOverride || lead.phone || '',
                penName: penName || existingAuthor.penName || '',
                planName: planName || existingAuthor.planName || '',
                customerAccountId: customerAccountId ?? existingAuthor.customerAccountId ?? null,
                linkedPublishingRequestIds: mergedRequestIds,
                linkedProjectIds: mergedProjectIds,
                identityStatus: verifiedIdentity.verified
                  ? 'verified_identity_prepared'
                  : existingAuthor.identityStatus || 'unlinked_pending_verification',
                revision: (existingAuthor.revision ?? 1) + 1,
                updatedAt: ts,
                updatedByUid: actor.uid,
              }
            : {
                schemaVersion: '1.0.0',
                id: targetAuthorId,
                name: lead.name,
                email: finalEmail,
                phone: phoneOverride || lead.phone || '',
                whatsapp: whatsapp || phoneOverride || lead.phone || '',
                primaryBookTitle: lead.bookTitle,
                penName,
                planName,
                sourceLeadId: cleanLeadId,
                registrationSource: 'crm_conversion',
                customerAccountId,
                linkedPublishingRequestIds: mergedRequestIds,
                linkedProjectIds: mergedProjectIds,
                coordinatorUid: lead.assignedCoordinatorUid ?? actor.uid,
                coordinatorName:
                  coordinatorNameInput || lead.assignedCoordinatorName || actorName,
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

          // Preserve ALL previous lead events & consultations immutably
          const updatedLead = {
            ...lead,
            stage: 'converted',
            authorId: targetAuthorId,
            publishingRequestId: finalPublishingRequestId,
            linkedProjectIds: mergedProjectIds,
            events: [
              ...(Array.isArray(lead.events) ? lead.events : []),
              {
                id: `EVT-${String(idGenerator()).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}`,
                at: ts,
                action: existingAuthorId
                  ? `Converted and linked to existing author ${targetAuthorId}`
                  : `Converted to new author ${targetAuthorId}`,
                note: [
                  finalPublishingRequestId ? `Request: ${finalPublishingRequestId}` : '',
                  projectIdInput ? `Authorized project: ${projectIdInput}` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                actorUid: actor.uid,
                actorName,
              },
            ],
            revision: lead.revision + 1,
            updatedAt: ts,
            updatedByUid: actor.uid,
          };

          const identityMapping = buildCanonicalIdentityMapping({
            authorId: targetAuthorId,
            authorEmail: authorDoc.email,
            verifiedIdentity,
            customerAccountId: authorDoc.customerAccountId,
            bookstoreCustomerEligible: Boolean(authorDoc.customerAccountId),
            publishingRequestId: finalPublishingRequestId,
            existingMapping: existingMappingSnap?.exists ? existingMappingSnap.data() : null,
            actorUid: actor.uid,
            nowIso: ts,
          });

          const preparedAccount = verifiedIdentity.verified
            ? prepareInactiveAuthorAccountRecord({
                existingAccountDoc: accountSnap?.exists ? accountSnap.data() : null,
                firebaseUid: verifiedIdentity.firebaseUid,
                authorId: targetAuthorId,
                authorEmail: authorDoc.email,
                phone: authorDoc.phone,
                customerAccountId: authorDoc.customerAccountId,
                bookstoreCustomerEligible: Boolean(authorDoc.customerAccountId),
                registrationSource: 'online_request',
                actorUid: actor.uid,
                nowIso: ts,
              })
            : null;

          // 5. Perform ALL writes atomically
          if (allocatedLeadSeq !== null) {
            tx.set(AUTHOR_SEQ_COUNTER_PATH, { lastSeq: allocatedLeadSeq, updatedAt: ts });
          }
          if (existingAuthor) {
            tx.set(`${CRM_AUTHOR_COLLECTION}/${targetAuthorId}`, authorDoc);
          } else {
            tx.create(`${CRM_AUTHOR_COLLECTION}/${targetAuthorId}`, authorDoc);
          }

          if (authorEmailKeyPath && !existingAuthorId) {
            tx.set(authorEmailKeyPath, { authorId: targetAuthorId, updatedAt: ts });
          }
          if (!existingAuthorId) {
            tx.set(authorNameKeyPath, { authorId: targetAuthorId, updatedAt: ts });
          }

          tx.set(leadPath, updatedLead);

          // Release open lead duplicate locks
          const leadNameKey = buildLeadActiveNameKeyPath(lead.name, lead.bookTitle);
          const leadEmailKey = buildLeadActiveEmailKeyPath(lead.email, lead.bookTitle);
          tx.set(leadNameKey, { active: false, leadId: cleanLeadId, updatedAt: ts });
          if (leadEmailKey) {
            tx.set(leadEmailKey, { active: false, leadId: cleanLeadId, updatedAt: ts });
          }

          // Link authorId onto linked publishing request if present
          if (finalPublishingRequestId && requestSnap?.exists) {
            const reqDoc = requestSnap.data();
            if (!reqDoc.authorId || reqDoc.authorId === targetAuthorId) {
              tx.set(requestPath, {
                ...reqDoc,
                authorId: targetAuthorId,
                revision: (reqDoc.revision ?? 1) + 1,
                updatedAt: ts,
                updatedByUid: actor.uid,
              });
            }
          }

          // Persist canonical identity mapping (inactive — NEVER activates workspace)
          tx.set(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${targetAuthorId}`, identityMapping);

          if (preparedAccount && accountPath) {
            tx.set(accountPath, preparedAccount);
          }

          appendAuditEventInTransaction(tx, {
            collection: CRM_AUDIT_COLLECTION,
            entityType: 'crm_lead',
            entityId: cleanLeadId,
            action: 'crm_lead.converted_to_author',
            actor,
            requestId: finalPublishingRequestId,
            idempotencyKey,
            occurredAt: ts,
            metadata: {
              authorId: targetAuthorId,
              linkedExistingAuthor: Boolean(existingAuthorId),
              linkedPublishingRequestId: finalPublishingRequestId,
              linkedProjectId: projectIdInput,
              identityVerificationStatus: identityMapping.verificationStatus,
              authorWorkspaceEligible: false,
            },
          });

          return {
            converted: true,
            lead: updatedLead,
            author: authorDoc,
            identityMapping,
            linkedPublishingRequestId: finalPublishingRequestId,
            linkedProjectId: projectIdInput,
          };
        },
      });

      return {
        ...outcome.result,
        replayed: outcome.replayed,
      };
    });
  }

  // Prepare the canonical author profile for an existing, unapproved request.
  // Exact normalized email is the unique key; never merge by name or silently rebind a UID.
  async function prepareAgreementAuthor(actor,requestId,input={}){
    assertAuthorized(actor,'crm:convert');
    assertAuthorized(actor,'publishing_request:review');
    assertAuthorized(actor,'publishing_request:read_all');
    if(typeof requestId!=='string'||!DOC_ID_RE.test(requestId))throw new BackendHttpError(400,'VALIDATION_ERROR','Invalid request.');
    const ts=nowIso();
    return db.runTransaction(async tx=>{
      const requestPath=PUBLISHING_REQUEST_COLLECTION+'/'+requestId;
      const [reqSnap,seqCounterSnap,agSettingsSnap]=await Promise.all([
        tx.get(requestPath),
        tx.get(AUTHOR_SEQ_COUNTER_PATH),
        tx.get(AGREEMENT_SETTINGS_DOC_PATH),
      ]);
      const request=reqSnap.data();
      if(!request)throw new BackendHttpError(404,'NOT_FOUND','Request not found.');
      assertExpectedRevision(request.revision,input.expectedRevision,'Publishing request');
      if(request.agreementExecuted||request.approvedCanonicalSha256||!['request_received','under_review','consultation','revised_agreement'].includes(request.stage))
        throw new BackendHttpError(409,'AGREEMENT_LOCKED','Prepare the author before signing the agreement.');
      const email=normalizeEmail(request.authorEmail);
      if(!EMAIL_RE.test(email))throw new BackendHttpError(400,'VALIDATION_ERROR','A valid author email is required.');
      const emailKey=buildAuthorEmailKeyPath(email),nameKey=buildAuthorNameKeyPath(request.authorName);
      const [emailSnap,nameSnap]=await Promise.all([tx.get(emailKey),tx.get(nameKey)]);
      const keyedId=emailSnap.data()?.authorId??null;
      if(request.authorId&&keyedId&&request.authorId!==keyedId)throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Request and email belong to different profiles.');
      const allocatedSeq=(!request.authorId&&!keyedId)?nextSequentialNumber(seqCounterSnap,agSettingsSnap):null;
      const authorId=request.authorId??keyedId??formatSequentialAuthorId(allocatedSeq);
      if(!DOC_ID_RE.test(authorId))throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Invalid author profile reference.');
      const authorPath=CRM_AUTHOR_COLLECTION+'/'+authorId,mappingPath=AUTHOR_IDENTITY_MAPPING_COLLECTION+'/'+authorId;
      const [authorSnap,mappingSnap]=await Promise.all([tx.get(authorPath),tx.get(mappingPath)]);
      const existing=authorSnap.data(),mapping=mappingSnap.data();
      if((request.authorId||keyedId)&&!existing)throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Existing profile cannot be resolved. Contact an administrator.');
      if(existing&&normalizeEmail(existing.email)!==email)
        throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Existing author email differs. Confirm the correct CRM profile before continuing.');
      const nameDiffers=Boolean(existing&&normalizeTextKey(existing.name)!==normalizeTextKey(request.authorName));
      const syncNameToExisting=Boolean(nameDiffers&&input?.syncNameToExistingProfile===true);
      if(nameDiffers&&!syncNameToExisting)
        throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT',`Existing author name or email differs. CRM profile "${existing.name}" (${existing.id}) uses this email while the request says "${request.authorName}". Confirm to sync to "${existing.name}" or return the request to the author.`);
      if(mapping?.authorEmail&&normalizeEmail(mapping.authorEmail)!==email)throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Identity mapping email differs.');
      const uid=mapping?.firebaseUidVerified?mapping.firebaseUid:null;
      if(uid&&request.authorUid&&request.authorUid!==uid)throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Request belongs to a different account.');
      const selfServiceUid=!uid&&typeof request.authorUid==='string'&&DOC_ID_RE.test(request.authorUid.trim())?request.authorUid.trim():null;
      const effectiveUid=uid??selfServiceUid;
      const accountPath=effectiveUid?'author_accounts/'+effectiveUid:null;
      const uidLinkPath=selfServiceUid?'author_uid_links/'+selfServiceUid:null;
      const [accountSnap,selfUidLinkSnap]=await Promise.all([
        accountPath?tx.get(accountPath):Promise.resolve(null),
        uidLinkPath?tx.get(uidLinkPath):Promise.resolve(null),
      ]);
      const account=accountSnap?.data?.()??null;
      const selfUidLink=selfUidLinkSnap?.data?.()??null;
      const isProofValid=(m)=>['invitation_acceptance','authenticated_holder_link'].includes(m);
      const linked=Boolean(uid&&isProofValid(mapping?.identityProofMethod)&&account?.firebaseUid===uid&&account.authorId===authorId&&account.verifiedEmail===email&&isProofValid(account.identityProofMethod)&&account.identityVerifiedAt&&['linked','active'].includes(account.status));
      if(account&&['revoked','suspended'].includes(account.status))throw new BackendHttpError(403,'FORBIDDEN','Author account is suspended or revoked.');
      if(uid&&isProofValid(mapping?.identityProofMethod)&&!linked)throw new BackendHttpError(409,'AUTHOR_PROFILE_CONFLICT','Verified account requires administrator review.');
      const autoLinkSelfAccount=Boolean(
        selfServiceUid &&
          (!selfUidLink || !selfUidLink.authorId || selfUidLink.authorId === authorId) &&
          (!account || (account.firebaseUid === selfServiceUid && (!account.authorId || account.authorId === authorId))),
      );
      if(existing&&mapping&&emailSnap.exists&&request.authorId===authorId&&!nameDiffers&&existing.linkedPublishingRequestIds?.includes(requestId)&&((linked&&account.linkedPublishingRequestIds?.includes(requestId))||(!linked&&!autoLinkSelfAccount)))return request;
      const author=existing?{...existing,linkedPublishingRequestIds:[...new Set([...(existing.linkedPublishingRequestIds??[]),requestId])],revision:(existing.revision??1)+1,updatedAt:ts,updatedByUid:actor.uid}:{
        schemaVersion:'1.0.0',id:authorId,name:request.authorName,email,phone:request.authorPhone??'',whatsapp:request.authorPhone??'',primaryBookTitle:request.bookTitle,penName:'',planName:request.selectedPlanSnapshot.planName,
        sourceLeadId:null,registrationSource:request.source,customerAccountId:null,linkedPublishingRequestIds:[requestId],linkedProjectIds:[],coordinatorUid:actor.uid,coordinatorName:request.coordinatorName||actor.email||'Coordinator',
        status:'onboarding',identityStatus:'unlinked_pending_verification',revision:1,createdAt:ts,createdByUid:actor.uid,updatedAt:ts,updatedByUid:actor.uid};
      const next={
        ...request,
        authorId,
        ...(syncNameToExisting
          ? {
              authorName: existing.name,
              ...(request.agreementTerms
                ? { agreementTerms: { ...request.agreementTerms, authorLegalName: existing.name } }
                : {}),
            }
          : {}),
        revision:request.revision+1,
        updatedAt:ts,
        updatedByUid:actor.uid,
      };
      if(allocatedSeq!==null)tx.set(AUTHOR_SEQ_COUNTER_PATH,{lastSeq:allocatedSeq,updatedAt:ts});
      if(existing)tx.set(authorPath,author);else tx.create(authorPath,author);
      if(!emailSnap.exists)tx.create(emailKey,{authorId,updatedAt:ts});
      if(!nameSnap.exists)tx.create(nameKey,{authorId,updatedAt:ts});
      // Preserve existing identity mapping or auto-bind verified online self-service holder without requiring an invitation code.
      const baseMapping=mapping??buildCanonicalIdentityMapping({authorId,authorEmail:email,publishingRequestId:requestId,actorUid:actor.uid,nowIso:ts});
      if(autoLinkSelfAccount&&selfServiceUid&&accountPath&&uidLinkPath){
        const alreadyActive=account?.status==='active'&&account?.authorWorkspaceEligible===true;
        const nextMapping={
          ...baseMapping,
          authorEmail:email,
          firebaseUid:selfServiceUid,
          firebaseUidVerified:true,
          verificationSource:'firebase_auth_verified',
          identityProofMethod:'authenticated_holder_link',
          verificationStatus:'verified_identity_prepared',
          publishingRequestId:baseMapping.publishingRequestId??requestId,
          entitlementDocPath:accountPath,
          entitlementStatus:alreadyActive?'active':'account_linked',
          authorWorkspaceEligible:alreadyActive,
          updatedAt:ts,
          updatedByUid:actor.uid,
        };
        if(mapping)tx.set(mappingPath,nextMapping);else tx.create(mappingPath,nextMapping);
        tx.set(uidLinkPath,{
          schemaVersion:'1.0.0',
          firebaseUid:selfServiceUid,
          authorId,
          legacyAuthorId:null,
          verifiedEmail:email,
          identityProofMethod:'authenticated_holder_link',
          linkedAt:selfUidLink?.linkedAt??ts,
          updatedAt:ts,
        });
        tx.set(accountPath,{
          schemaVersion:'1.0.0',
          id:selfServiceUid,
          firebaseUid:selfServiceUid,
          authorId,
          legacyAuthorId:account?.legacyAuthorId??null,
          verifiedEmail:email,
          phone:request.authorPhone||account?.phone||'',
          medusaCustomerId:account?.medusaCustomerId??null,
          customerVerified:Boolean(account?.customerVerified),
          roles:Array.isArray(account?.roles)?account.roles:[],
          status:alreadyActive?'active':'linked',
          activationState:alreadyActive?'author_workspace_active':'account_linked',
          authorWorkspaceEligible:alreadyActive,
          bookstoreCustomerEligible:Boolean(account?.bookstoreCustomerEligible),
          customerCapabilityIndependent:true,
          registrationSource:request.source,
          linkedPublishingRequestIds:[...new Set([...(account?.linkedPublishingRequestIds??[]),...(author.linkedPublishingRequestIds??[]),requestId])],
          authorizedProjectIds:Array.isArray(account?.authorizedProjectIds)?account.authorizedProjectIds:[],
          paymentPrerequisiteMode:request.source==='online_request'?'online_verified_required':'offline_flexible_installment',
          paymentStatus:account?.paymentStatus??'pending',
          milestoneRestrictionsIndependent:true,
          identityProofMethod:'authenticated_holder_link',
          identityVerifiedAt:account?.identityVerifiedAt??ts,
          linkedAt:account?.linkedAt??ts,
          activatedAt:account?.activatedAt??null,
          revision:(account?.revision??0)+1,
          createdAt:account?.createdAt??ts,
          updatedAt:ts,
          updatedByUid:actor.uid,
        });
      }else{
        if(!mapping)tx.create(mappingPath,baseMapping);
        if(linked)tx.set(accountPath,{...account,linkedPublishingRequestIds:[...new Set([...(account.linkedPublishingRequestIds??[]),requestId])],updatedAt:ts,updatedByUid:actor.uid});
      }
      tx.set(requestPath,next);
      appendAuditEventInTransaction(tx,{collection:CRM_AUDIT_COLLECTION,entityType:'crm_author',entityId:authorId,action:'crm_author.agreement_prepared',actor,requestId,occurredAt:ts,metadata:{existingProfile:Boolean(existing),existingLinkedAccount:linked,...(syncNameToExisting?{syncedFromRequestName:request.authorName}:{})}});
      return next;
    });
  }

  async function getAuthor(actor, authorId) {
    assertAuthorized(actor, 'crm:read');
    const cleanId = assertValidDocId(authorId, 'authorId');
    const snap = await db.getDoc(`${CRM_AUTHOR_COLLECTION}/${cleanId}`);
    if (!snap.exists) {
      throw new BackendHttpError(404, 'NOT_FOUND', `Author "${cleanId}" not found.`);
    }
    return snap.data();
  }

  async function listAuthors(actor, query = {}) {
    assertAuthorized(actor, 'crm:read');
    const limit = parseListLimit(query.limit);
    const after = decodeCursor(query.cursor);
    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
    const fetchLimit = search ? CRM_MAX_LIST_LIMIT + 1 : limit + 1;

    const rows = await db.query(CRM_AUTHOR_COLLECTION, {
      filters: {},
      sort: 'updatedAt',
      direction: 'desc',
      after,
      limit: fetchLimit,
    });

    const filtered = search
      ? rows.filter((a) =>
          [a.id, a.name, a.email, a.phone, a.primaryBookTitle, a.penName, a.customerAccountId ?? '']
            .join(' ')
            .toLowerCase()
            .includes(search),
        )
      : rows;

    const hasMore = filtered.length > limit;
    const items = filtered.slice(0, limit);
    const last = items[items.length - 1];

    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.updatedAt, last.id) : null,
      limit,
    };
  }

  async function getIdentityMapping(actor, authorId) {
    assertAuthorized(actor, 'crm:read');
    const cleanId = assertValidDocId(authorId, 'authorId');
    const snap = await db.getDoc(`${AUTHOR_IDENTITY_MAPPING_COLLECTION}/${cleanId}`);
    if (!snap.exists) {
      throw new BackendHttpError(
        404,
        'NOT_FOUND',
        `Author identity mapping for "${cleanId}" not found.`,
      );
    }
    return snap.data();
  }

  async function listCrmAuditEvents(actor, entityId) {
    assertAuthorized(actor, 'audit:read');
    const cleanId = assertValidDocId(entityId, 'entityId');
    return db.query(CRM_AUDIT_COLLECTION, {
      filters: { entityId: cleanId },
      sort: 'occurredAt',
      direction: 'desc',
      after: null,
      limit: 50,
    });
  }

  return {
    createLead,
    getLead,
    listLeads,
    updateLead,
    addLeadConsultation,
    linkPublishingRequest,
    convertLeadToAuthor,
    getAuthor,
    prepareAgreementAuthor,
    listAuthors,
    getIdentityMapping,
    listCrmAuditEvents,
  };
}
