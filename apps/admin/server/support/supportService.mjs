import { createHash, randomUUID } from 'node:crypto';
import {
  BackendHttpError,
  assertAuthenticatedHolder,
  hasCapability,
} from '../foundation/auth.mjs';
import {
  AUTHOR_ACCOUNTS_COLLECTION,
  CRM_AUTHOR_COLLECTION,
  buildAuthorEmailKeyPath,
} from '../crm/repository.mjs';
import { NOTIFICATIONS_COLLECTION } from '../author-identity/profileAutomation.mjs';
import { ticketForAuthor } from '../author-identity/portal-projections.mjs';

export const SUPPORT_TICKETS_COLLECTION = 'support_tickets';
const SUPPORT_SEQ_COUNTER_PATH = 'system_counters/support_ticket_sequence';

export const SUPPORT_CATEGORIES = Object.freeze([
  'Publishing progress',
  'Manuscript or design',
  'Agreement',
  'Billing and payment',
  'ISBN',
  'Distribution',
  'Dispatch',
  'Royalties',
  'General assistance',
]);

export const SUPPORT_STATES = Object.freeze([
  'open',
  'in_progress',
  'awaiting_author',
  'resolved',
  'closed',
]);

function formatSequentialTicketId(seq) {
  return `AST-SUP-${String(Math.max(1, seq)).padStart(3, '0')}`;
}

function cleanText(raw, maxLen, fieldLabel, required = false) {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (required && !str) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `${fieldLabel} is required.`);
  }
  if (str.length > maxLen) {
    throw new BackendHttpError(
      400,
      'VALIDATION_ERROR',
      `${fieldLabel} cannot exceed ${maxLen} characters.`,
    );
  }
  return str;
}

function assertValidDocId(raw, label = 'id') {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean || !/^[A-Za-z0-9_-]{1,128}$/.test(clean)) {
    throw new BackendHttpError(400, 'VALIDATION_ERROR', `Invalid ${label}.`);
  }
  return clean;
}

function formatStaffTicket(doc, authorMeta = null) {
  return {
    id: doc.id,
    authorId: doc.authorId,
    authorName: authorMeta?.name || doc.authorName || doc.authorId,
    authorEmail: authorMeta?.email || doc.authorEmail || '',
    authorPhone: authorMeta?.phone || doc.authorPhone || '',
    projectId: doc.projectId ?? null,
    subject: doc.subject,
    category: SUPPORT_CATEGORIES.includes(doc.category) ? doc.category : 'General assistance',
    priority: doc.priority === 'high' ? 'high' : 'normal',
    state: SUPPORT_STATES.includes(doc.state) ? doc.state : 'open',
    source: doc.source === 'manual_demo' ? 'manual_demo' : 'portal_demo',
    createdAt: String(doc.ticketCreatedAt ?? doc.createdAt ?? ''),
    updatedAt: String(doc.ticketUpdatedAt ?? doc.updatedAt ?? ''),
    revision: Number.isSafeInteger(doc.revision) ? doc.revision : 1,
    messages: Array.isArray(doc.messages) ? doc.messages : [],
    events: Array.isArray(doc.events) ? doc.events : [],
  };
}

export function createSupportService({ db, clock = () => new Date() }) {
  const nowIso = () => {
    const val = clock();
    return (val instanceof Date ? val : new Date(val)).toISOString();
  };

  function assertStaffSupportRead(actor, nowMs) {
    assertAuthenticatedHolder(actor, nowMs);
    if (
      !hasCapability(actor, 'support:manage', nowMs) &&
      !hasCapability(actor, 'publishing_request:read_all', nowMs)
    ) {
      throw new BackendHttpError(403, 'FORBIDDEN', 'Staff support permission is required.');
    }
  }

  function assertStaffSupportManage(actor, nowMs) {
    assertAuthenticatedHolder(actor, nowMs);
    if (
      !hasCapability(actor, 'support:manage', nowMs) &&
      !hasCapability(actor, 'crm:manage', nowMs)
    ) {
      throw new BackendHttpError(403, 'FORBIDDEN', 'Staff support write permission is required.');
    }
  }

  async function resolveAuthorCaller(actor, nowMs) {
    assertAuthenticatedHolder(actor, nowMs);
    const uid = assertValidDocId(actor.uid, 'uid');
    const cleanEmail = typeof actor.email === 'string' ? actor.email.trim().toLowerCase() : '';

    const [accountSnap, linkSnap, emailKeySnap] = await Promise.all([
      db.getDoc(`${AUTHOR_ACCOUNTS_COLLECTION}/${uid}`),
      db.getDoc(`author_uid_links/${uid}`),
      cleanEmail ? db.getDoc(buildAuthorEmailKeyPath(cleanEmail)) : Promise.resolve(null),
    ]);

    const account = accountSnap?.exists ? accountSnap.data() : null;
    const link = linkSnap?.exists ? linkSnap.data() : null;
    if (
      account?.status === 'suspended' ||
      account?.status === 'revoked' ||
      link?.status === 'revoked'
    ) {
      throw new BackendHttpError(403, 'FORBIDDEN', 'Account access is not active.');
    }

    const fallbackId = `AUTH-USR-${uid.replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'USER'}`;
    const authorId =
      (account?.firebaseUid === uid && account?.authorId ? account.authorId : null) ||
      (link?.status === 'active' && link?.authorId ? link.authorId : null) ||
      (emailKeySnap?.exists && emailKeySnap.data()?.authorId
        ? emailKeySnap.data().authorId
        : null) ||
      actor.authorId ||
      fallbackId;

    const [crmSnap, legacySnap] = await Promise.all([
      db.getDoc(`${CRM_AUTHOR_COLLECTION}/${authorId}`),
      db.getDoc(`authors/${authorId}`),
    ]);
    const crm = crmSnap?.exists ? crmSnap.data() : null;
    const legacy = legacySnap?.exists ? legacySnap.data() : null;

    return {
      uid,
      authorId,
      authorName:
        crm?.name ||
        legacy?.name ||
        (cleanEmail ? cleanEmail.split('@')[0] : 'Author'),
      authorEmail:
        cleanEmail ||
        crm?.portalEmail ||
        crm?.email ||
        legacy?.portalEmail ||
        '',
      authorPhone:
        crm?.mobileNumber ||
        crm?.phone ||
        legacy?.mobileNumber ||
        legacy?.phone ||
        '',
    };
  }

  async function queryAllTickets() {
    const all = [];
    let after = null;
    for (let page = 0; page < 10; page += 1) {
      const batch = await db.query(SUPPORT_TICKETS_COLLECTION, {
        filters: {},
        sort: '__name__',
        direction: 'asc',
        limit: 50,
        ...(after ? { after: [after] } : {}),
      });
      all.push(...batch);
      if (batch.length < 50) break;
      after = batch[batch.length - 1]?.id;
      if (!after) break;
    }
    return all;
  }

  // -------------------------------------------------------------------------
  // AUTHOR PORTAL ENDPOINTS
  // -------------------------------------------------------------------------

  async function listAuthorTickets(actor, nowMs = Date.now()) {
    const caller = await resolveAuthorCaller(actor, nowMs);
    const batch = await db.query(SUPPORT_TICKETS_COLLECTION, {
      filters: { authorId: caller.authorId },
      sort: '__name__',
      direction: 'asc',
      limit: 100,
    });
    const items = batch
      .filter((doc) => doc && doc.authorId === caller.authorId)
      .map((doc) => ticketForAuthor(doc))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return { items };
  }

  async function createAuthorTicket(actor, input, nowMs = Date.now()) {
    const caller = await resolveAuthorCaller(actor, nowMs);
    const subject = cleanText(input?.subject, 180, 'Subject', true);
    const message = cleanText(input?.message, 4000, 'Message', true);
    const category = SUPPORT_CATEGORIES.includes(input?.category)
      ? input.category
      : 'General assistance';
    const priority = input?.priority === 'high' ? 'high' : 'normal';
    const projectId =
      typeof input?.projectId === 'string' && input.projectId.trim()
        ? assertValidDocId(input.projectId, 'projectId')
        : null;
    const at = nowIso();

    const created = await db.runTransaction(async (tx) => {
      const [counterSnap, projectSnap, crmSnap] = await Promise.all([
        tx.get(SUPPORT_SEQ_COUNTER_PATH),
        projectId ? tx.get(`projects/${projectId}`) : Promise.resolve(null),
        tx.get(`${CRM_AUTHOR_COLLECTION}/${caller.authorId}`),
      ]);

      if (projectId) {
        if (!projectSnap?.exists || projectSnap.data()?.authorId !== caller.authorId) {
          throw new BackendHttpError(
            403,
            'FORBIDDEN',
            'Selected book project does not belong to your account.',
          );
        }
      }

      const lastSeq =
        counterSnap?.exists && Number.isSafeInteger(counterSnap.data()?.lastSeq)
          ? counterSnap.data().lastSeq
          : 0;
      const nextSeq = lastSeq + 1;
      const ticketId = formatSequentialTicketId(nextSeq);

      if (!crmSnap.exists) {
        tx.set(
          `${CRM_AUTHOR_COLLECTION}/${caller.authorId}`,
          {
            id: caller.authorId,
            firebaseUid: caller.uid,
            name: caller.authorName,
            email: caller.authorEmail,
            portalEmail: caller.authorEmail,
            registrationSource: 'online',
            createdAt: at,
            updatedAt: at,
          },
          { merge: true },
        );
      }

      const doc = {
        id: ticketId,
        authorId: caller.authorId,
        authorUid: caller.uid,
        authorName: caller.authorName,
        authorEmail: caller.authorEmail,
        authorPhone: caller.authorPhone,
        projectId,
        subject,
        category,
        priority,
        state: 'open',
        source: 'portal_demo',
        ticketCreatedAt: at,
        ticketUpdatedAt: at,
        createdAt: at,
        updatedAt: at,
        updatedByUid: caller.uid,
        revision: 1,
        messages: [
          {
            id: `${ticketId}-M1`,
            from: 'Author',
            text: message,
            internal: false,
            at,
          },
        ],
        events: [
          {
            revision: 1,
            action: 'Ticket opened by author',
            at,
          },
        ],
      };

      tx.set(SUPPORT_SEQ_COUNTER_PATH, { lastSeq: nextSeq, updatedAt: at });
      tx.create(`${SUPPORT_TICKETS_COLLECTION}/${ticketId}`, doc);

      const notifId = `NTF-SUP-${createHash('sha256').update(`${ticketId}:open`).digest('hex').slice(0, 16)}`;
      tx.set(
        `${NOTIFICATIONS_COLLECTION}/${notifId}`,
        {
          id: notifId,
          dedupeKey: `support_open:${ticketId}`,
          eventType: 'support_ticket_opened',
          recipientRole: 'admin',
          authorId: caller.authorId,
          projectId,
          targetStage: 'support',
          targetItemId: ticketId,
          title: `New support message: ${subject}`,
          message: `${caller.authorName} (${caller.authorId}) sent a support request.`,
          read: false,
          readAt: null,
          createdAt: at,
          updatedAt: at,
        },
        { merge: true },
      );

      return doc;
    });

    return { ticket: ticketForAuthor(created) };
  }

  async function replyAuthorTicket(actor, ticketId, input, nowMs = Date.now()) {
    const caller = await resolveAuthorCaller(actor, nowMs);
    const cleanId = assertValidDocId(ticketId, 'ticketId');
    const text = cleanText(input?.message ?? input?.text, 4000, 'Reply message', true);
    const at = nowIso();

    const updated = await db.runTransaction(async (tx) => {
      const path = `${SUPPORT_TICKETS_COLLECTION}/${cleanId}`;
      const snap = await tx.get(path);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Conversation not found.');
      }
      const current = snap.data();
      if (current.authorId !== caller.authorId) {
        throw new BackendHttpError(403, 'FORBIDDEN', 'You do not have access to this conversation.');
      }
      if (current.state === 'closed') {
        throw new BackendHttpError(
          409,
          'TICKET_CLOSED',
          'This conversation is closed. Open a new conversation for further help.',
        );
      }

      const nextRevision = (Number.isSafeInteger(current.revision) ? current.revision : 1) + 1;
      const nextState =
        current.state === 'awaiting_author' || current.state === 'resolved'
          ? 'in_progress'
          : current.state || 'open';

      const nextMessages = [
        ...(Array.isArray(current.messages) ? current.messages : []),
        {
          id: `${cleanId}-M${nextRevision}`,
          from: 'Author',
          text,
          internal: false,
          at,
        },
      ];
      const nextEvents = [
        ...(Array.isArray(current.events) ? current.events : []),
        {
          revision: nextRevision,
          action: 'Author replied',
          at,
        },
      ];

      const nextDoc = {
        ...current,
        state: nextState,
        revision: nextRevision,
        messages: nextMessages,
        events: nextEvents,
        ticketUpdatedAt: at,
        updatedAt: at,
        updatedByUid: caller.uid,
      };
      tx.set(path, nextDoc);
      return nextDoc;
    });

    return { ticket: ticketForAuthor(updated) };
  }

  // -------------------------------------------------------------------------
  // ADMIN / STAFF ENDPOINTS
  // -------------------------------------------------------------------------

  async function listStaffTickets(actor, nowMs = Date.now()) {
    assertStaffSupportRead(actor, nowMs);
    const rawTickets = await queryAllTickets();
    const authorIds = [...new Set(rawTickets.map((t) => t.authorId).filter(Boolean))];

    const authorMetaById = new Map();
    await Promise.all(
      authorIds.map(async (aid) => {
        const [crmSnap, legSnap] = await Promise.all([
          db.getDoc(`${CRM_AUTHOR_COLLECTION}/${aid}`),
          db.getDoc(`authors/${aid}`),
        ]);
        const c = crmSnap?.exists ? crmSnap.data() : null;
        const l = legSnap?.exists ? legSnap.data() : null;
        if (c || l) {
          authorMetaById.set(aid, {
            name: c?.name || l?.name || aid,
            email: c?.portalEmail || c?.email || l?.portalEmail || '',
            phone: c?.mobileNumber || c?.whatsappNumber || c?.phone || l?.mobileNumber || '',
          });
        }
      }),
    );

    const items = rawTickets
      .map((doc) => formatStaffTicket(doc, authorMetaById.get(doc.authorId)))
      .sort((a, b) => {
        const aOpen = a.state === 'open' || a.state === 'in_progress' ? 1 : 0;
        const bOpen = b.state === 'open' || b.state === 'in_progress' ? 1 : 0;
        if (aOpen !== bOpen) return bOpen - aOpen;
        if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });

    return { items };
  }

  async function createStaffTicket(actor, input, nowMs = Date.now()) {
    assertStaffSupportManage(actor, nowMs);
    const authorId = assertValidDocId(input?.authorId, 'authorId');
    const subject = cleanText(input?.subject, 180, 'Subject', true);
    const message = cleanText(input?.message, 4000, 'Message', true);
    const internal = input?.internal === true;
    const category = SUPPORT_CATEGORIES.includes(input?.category)
      ? input.category
      : 'General assistance';
    const priority = input?.priority === 'high' ? 'high' : 'normal';
    const projectId =
      typeof input?.projectId === 'string' && input.projectId.trim()
        ? assertValidDocId(input.projectId, 'projectId')
        : null;
    const initialState = internal ? 'in_progress' : 'awaiting_author';
    const at = nowIso();

    const created = await db.runTransaction(async (tx) => {
      const [counterSnap, crmSnap, legacySnap, projectSnap] = await Promise.all([
        tx.get(SUPPORT_SEQ_COUNTER_PATH),
        tx.get(`${CRM_AUTHOR_COLLECTION}/${authorId}`),
        tx.get(`authors/${authorId}`),
        projectId ? tx.get(`projects/${projectId}`) : Promise.resolve(null),
      ]);

      if (!crmSnap.exists && !legacySnap.exists) {
        throw new BackendHttpError(404, 'AUTHOR_NOT_FOUND', 'Selected author profile was not found.');
      }
      if (projectId && (!projectSnap?.exists || projectSnap.data()?.authorId !== authorId)) {
        throw new BackendHttpError(
          400,
          'INVALID_PROJECT',
          'Selected book project does not belong to this author.',
        );
      }

      const c = crmSnap.exists ? crmSnap.data() : null;
      const l = legacySnap.exists ? legacySnap.data() : null;
      const authorName = c?.name || l?.name || authorId;
      const authorEmail = (c?.portalEmail || c?.email || l?.portalEmail || '').toLowerCase();
      const authorPhone = c?.mobileNumber || c?.phone || l?.mobileNumber || '';

      const lastSeq =
        counterSnap?.exists && Number.isSafeInteger(counterSnap.data()?.lastSeq)
          ? counterSnap.data().lastSeq
          : 0;
      const nextSeq = lastSeq + 1;
      const ticketId = formatSequentialTicketId(nextSeq);

      const doc = {
        id: ticketId,
        authorId,
        authorName,
        authorEmail,
        authorPhone,
        projectId,
        subject,
        category,
        priority,
        state: initialState,
        source: 'manual_demo',
        ticketCreatedAt: at,
        ticketUpdatedAt: at,
        createdAt: at,
        updatedAt: at,
        updatedByUid: actor.uid,
        revision: 1,
        messages: [
          {
            id: `${ticketId}-M1`,
            from: 'Publisher',
            text: message,
            internal,
            at,
          },
        ],
        events: [
          {
            revision: 1,
            action: internal ? 'Internal support ticket created' : 'Support message sent to author',
            at,
          },
        ],
      };

      tx.set(SUPPORT_SEQ_COUNTER_PATH, { lastSeq: nextSeq, updatedAt: at });
      tx.create(`${SUPPORT_TICKETS_COLLECTION}/${ticketId}`, doc);

      if (!internal) {
        const notifId = `NTF-SUP-${randomUUID().slice(0, 12).toUpperCase()}`;
        tx.set(`${NOTIFICATIONS_COLLECTION}/${notifId}`, {
          id: notifId,
          dedupeKey: `support_staff_new:${ticketId}`,
          eventType: 'support_reply',
          recipientRole: 'author',
          recipientAuthorId: authorId,
          authorId,
          projectId,
          targetStage: 'support',
          targetItemId: ticketId,
          title: `Message from Astralink Support: ${subject}`,
          message: message.slice(0, 220),
          read: false,
          readAt: null,
          createdAt: at,
          updatedAt: at,
        });
      }

      return { doc, meta: { name: authorName, email: authorEmail, phone: authorPhone } };
    });

    return { ticket: formatStaffTicket(created.doc, created.meta) };
  }

  async function updateStaffTicket(actor, ticketId, input, nowMs = Date.now()) {
    assertStaffSupportManage(actor, nowMs);
    const cleanId = assertValidDocId(ticketId, 'ticketId');
    const text = cleanText(input?.text ?? input?.message ?? '', 4000, 'Message', false);
    const internal = input?.internal === true;
    const requestedState =
      typeof input?.state === 'string' && input.state.trim() ? input.state.trim() : undefined;
    if (requestedState !== undefined && !SUPPORT_STATES.includes(requestedState)) {
      throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Invalid ticket status.');
    }
    const requestedPriority =
      input?.priority === 'high' ? 'high' : input?.priority === 'normal' ? 'normal' : undefined;
    const expectedRevision =
      typeof input?.expectedRevision === 'number' ? input.expectedRevision : undefined;
    const at = nowIso();

    const updated = await db.runTransaction(async (tx) => {
      const path = `${SUPPORT_TICKETS_COLLECTION}/${cleanId}`;
      const snap = await tx.get(path);
      if (!snap.exists) {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Support ticket not found.');
      }
      const current = snap.data();
      const [crmSnap, legSnap] = await Promise.all([
        tx.get(`${CRM_AUTHOR_COLLECTION}/${current.authorId}`),
        tx.get(`authors/${current.authorId}`),
      ]);

      if (expectedRevision !== undefined && current.revision !== expectedRevision) {
        throw new BackendHttpError(
          409,
          'REVISION_CONFLICT',
          'This ticket was updated recently. Refresh to view the latest messages.',
        );
      }
      if (current.state === 'closed' && requestedState !== 'in_progress') {
        throw new BackendHttpError(409, 'TICKET_CLOSED', 'Reopen this closed ticket before editing.');
      }

      const nextState = requestedState ?? current.state ?? 'open';
      const nextPriority = requestedPriority ?? (current.priority === 'high' ? 'high' : 'normal');

      if (requestedState === 'resolved' && current.state !== 'resolved' && (!text || internal)) {
        const hasPriorPublisherReply = (current.messages ?? []).some(
          (m) => m.from === 'Publisher' && m.internal !== true,
        );
        if (!hasPriorPublisherReply) {
          throw new BackendHttpError(
            400,
            'RESOLUTION_REPLY_REQUIRED',
            'Include an author-visible reply before marking this ticket resolved.',
          );
        }
      }

      if (!text && nextState === current.state && nextPriority === current.priority) {
        throw new BackendHttpError(
          400,
          'NO_CHANGES',
          'Write a reply/note or change the status or priority.',
        );
      }

      const nextRevision = (Number.isSafeInteger(current.revision) ? current.revision : 1) + 1;
      const nextMessages = text
        ? [
            ...(Array.isArray(current.messages) ? current.messages : []),
            {
              id: `${cleanId}-M${nextRevision}`,
              from: 'Publisher',
              text,
              internal,
              at,
            },
          ]
        : Array.isArray(current.messages)
          ? current.messages
          : [];

      const actionLabel = requestedState
        ? `Status changed to ${requestedState.replaceAll('_', ' ')}`
        : text
          ? internal
            ? 'Private staff note added'
            : 'Publisher reply sent'
          : 'Priority updated';

      const nextEvents = [
        ...(Array.isArray(current.events) ? current.events : []),
        {
          revision: nextRevision,
          action: actionLabel,
          at,
        },
      ];

      const nextDoc = {
        ...current,
        state: nextState,
        priority: nextPriority,
        revision: nextRevision,
        messages: nextMessages,
        events: nextEvents,
        ticketUpdatedAt: at,
        updatedAt: at,
        updatedByUid: actor.uid,
      };
      tx.set(path, nextDoc);

      if ((text && !internal) || (requestedState === 'resolved' && current.state !== 'resolved')) {
        const notifId = `NTF-SUP-${createHash('sha256')
          .update(`${cleanId}:r${nextRevision}`)
          .digest('hex')
          .slice(0, 16)}`;
        tx.set(
          `${NOTIFICATIONS_COLLECTION}/${notifId}`,
          {
            id: notifId,
            dedupeKey: `support_reply:${cleanId}:r${nextRevision}`,
            eventType: 'support_reply',
            recipientRole: 'author',
            recipientAuthorId: current.authorId,
            authorId: current.authorId,
            projectId: current.projectId ?? null,
            targetStage: 'support',
            targetItemId: cleanId,
            title:
              nextState === 'resolved'
                ? `Support request resolved: ${current.subject}`
                : `New reply on "${current.subject}"`,
            message: text && !internal
              ? text.slice(0, 220)
              : `Your support conversation "${current.subject}" has been marked resolved.`,
            read: false,
            readAt: null,
            createdAt: at,
            updatedAt: at,
          },
          { merge: true },
        );
      }

      const c = crmSnap?.exists ? crmSnap.data() : null;
      const l = legSnap?.exists ? legSnap.data() : null;
      return {
        doc: nextDoc,
        meta: {
          name: c?.name || l?.name || current.authorName || current.authorId,
          email: c?.portalEmail || c?.email || l?.portalEmail || current.authorEmail || '',
          phone: c?.mobileNumber || c?.phone || l?.mobileNumber || current.authorPhone || '',
        },
      };
    });

    return { ticket: formatStaffTicket(updated.doc, updated.meta) };
  }

  return {
    listAuthorTickets,
    createAuthorTicket,
    replyAuthorTicket,
    listStaffTickets,
    createStaffTicket,
    updateStaffTicket,
  };
}
