import express from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { createHash, randomUUID } from 'node:crypto';

const CRM_LEAD_COLLECTION = 'crm_leads';
const CRM_AUDIT_COLLECTION = 'crm_audit_logs';
const RATE_LIMIT_COLLECTION = 'public_consultation_limits';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;

const SUBMISSION_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const PHONE_FORMAT_RE = /^\+?[\d\s()-]+$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const VALID_LANGUAGES = new Set(['Hindi', 'English', 'Hinglish', 'Other']);
const VALID_DAYS = new Set(['Today', 'Tomorrow', 'This week']);

interface RateLimitRecord {
  windowStartMs: number;
  count: number;
  updatedAtMs: number;
}

export interface PublicConsultationsRouterOptions {
  clock?: () => number;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function toIstDateString(ms: number): string {
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

export function createPublicConsultationsRouter(
  db: Firestore,
  options: PublicConsultationsRouterOptions = {},
) {
  const router = express.Router();
  const clock = options.clock ?? (() => Date.now());
  const leads = db.collection(CRM_LEAD_COLLECTION);
  const audits = db.collection(CRM_AUDIT_COLLECTION);
  const limits = db.collection(RATE_LIMIT_COLLECTION);

  const route =
    (
      fn: (
        req: express.Request,
        res: express.Response,
        next: express.NextFunction,
      ) => Promise<unknown>,
    ): express.RequestHandler =>
    (req, res, next) => {
      void fn(req, res, next).catch(next);
    };

  router.use(express.json({ limit: '16kb', strict: true }));

  router.post(
    '/',
    route(async (req, res) => {
      const body = req.body ?? {};
      const name = cleanText(body.name, 120);
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const phoneDigits = rawPhone.replace(/\D/g, '');
      const preferredLanguage = typeof body.preferredLanguage === 'string'
        ? body.preferredLanguage.trim()
        : '';
      const preferredCallDay = typeof body.preferredCallDay === 'string'
        ? body.preferredCallDay.trim()
        : '';
      const preferredTimeSlot = cleanText(body.preferredTimeSlot, 80);

      const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const email = rawEmail && rawEmail !== 'not provided' ? rawEmail : '';
      const manuscriptStatus = cleanText(body.manuscriptStatus, 80);
      const selectedPlan = cleanText(body.selectedPlan, 120);
      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';

      const rawSubmissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : '';
      const submissionId = SUBMISSION_ID_RE.test(rawSubmissionId)
        ? rawSubmissionId
        : `APP-${randomUUID()}`;

      if (name.length < 2) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter your full name.',
        });
      }
      if (!PHONE_FORMAT_RE.test(rawPhone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter a valid mobile or WhatsApp number.',
        });
      }
      if (!VALID_LANGUAGES.has(preferredLanguage)) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please select a preferred language.',
        });
      }
      if (!VALID_DAYS.has(preferredCallDay)) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please select a preferred call day.',
        });
      }
      if (preferredTimeSlot.length < 3) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please select a preferred call time slot.',
        });
      }
      if (email && !EMAIL_RE.test(email)) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter a valid email address or leave it blank.',
        });
      }

      const now = clock();
      const nowIso = new Date(now).toISOString();
      const leadId = `LEAD-WEB-${sha256(submissionId).slice(0, 12).toUpperCase()}`;
      const phoneHash = sha256(phoneDigits);
      const leadRef = leads.doc(leadId);
      const limitRef = limits.doc(phoneHash);
      const auditRef = audits.doc(`AUD-WEB-${sha256(`${leadId}:${nowIso}`).slice(0, 14).toUpperCase()}`);

      const followUpDate =
        preferredCallDay === 'Today'
          ? toIstDateString(now)
          : preferredCallDay === 'Tomorrow'
            ? toIstDateString(now + DAY_MS)
            : null;

      const hasSpecificPlan = Boolean(
        selectedPlan && !selectedPlan.toLowerCase().startsWith('not sure'),
      );
      const bookTitle = hasSpecificPlan
        ? `Consultation · ${selectedPlan}`.slice(0, 180)
        : 'Consultation Request';

      const noteLines = [
        `Preferred slot: ${preferredCallDay} · ${preferredTimeSlot} IST`,
        `Language: ${preferredLanguage}`,
        ...(manuscriptStatus && manuscriptStatus.toLowerCase() !== 'not specified'
          ? [`Stage: ${manuscriptStatus}`]
          : []),
        ...(hasSpecificPlan ? [`Plan: ${selectedPlan}`] : []),
        ...(message ? [`Note: ${message}`] : []),
      ];
      const internalNotes = noteLines.join('\n').slice(0, 2000);

      const outcome = await db.runTransaction(async (tx) => {
        const [existingSnap, limitSnap] = await Promise.all([
          tx.get(leadRef),
          tx.get(limitRef),
        ]);

        if (existingSnap.exists) {
          return { kind: 'replay' as const, leadId };
        }

        const existingLimit = limitSnap.exists ? (limitSnap.data() as RateLimitRecord) : null;
        const withinWindow = Boolean(existingLimit && now - existingLimit.windowStartMs < RATE_WINDOW_MS);
        const nextCount = withinWindow ? (existingLimit?.count ?? 0) + 1 : 1;
        const nextWindowStart = withinWindow ? existingLimit!.windowStartMs : now;

        if (nextCount > MAX_REQUESTS_PER_WINDOW) {
          return { kind: 'rate_limited' as const };
        }

        const leadDoc = {
          schemaVersion: '1.0.0',
          id: leadId,
          name,
          email,
          phone: rawPhone.slice(0, 32),
          bookTitle,
          source: 'website',
          stage: 'new',
          assignedCoordinatorUid: null,
          assignedCoordinatorName: 'Unassigned',
          followUpDate,
          internalNotes,
          consultations: [],
          events: [
            {
              id: `EVT-${sha256(`evt:${leadId}`).slice(0, 10).toUpperCase()}`,
              at: nowIso,
              action: 'Consultation booked on website',
              note: `Preferred slot: ${preferredCallDay} · ${preferredTimeSlot} IST · Language: ${preferredLanguage}`,
              actorUid: 'public_website',
              actorName: 'Publish With Us',
            },
          ],
          authorId: null,
          publishingRequestId: null,
          linkedProjectIds: [],
          revision: 1,
          createdAt: nowIso,
          createdByUid: 'public_website',
          updatedAt: nowIso,
          updatedByUid: 'public_website',
        };

        tx.set(leadRef, leadDoc);
        tx.set(limitRef, {
          windowStartMs: nextWindowStart,
          count: nextCount,
          updatedAtMs: now,
        });
        tx.set(auditRef, {
          entityType: 'crm_lead',
          entityId: leadId,
          action: 'crm_lead.created',
          actorUid: 'public_website',
          occurredAt: nowIso,
          metadata: {
            source: 'website',
            preferredLanguage,
            preferredCallDay,
            preferredTimeSlot,
          },
        });

        return { kind: 'created' as const, leadId };
      });

      if (outcome.kind === 'rate_limited') {
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error:
            'Too many callback requests from this number. Please message us on WhatsApp or try again later.',
        });
      }

      return res.status(outcome.kind === 'created' ? 201 : 200).json({
        created: outcome.kind === 'created',
        leadId: outcome.leadId,
      });
    }),
  );

  router.use(
    ((error, _req, res, _next) => {
      const status = error?.status === 413 ? 413 : error?.status === 400 ? 400 : 503;
      const message =
        status === 400
          ? 'Invalid consultation request.'
          : status === 413
            ? 'Request payload is too large.'
            : 'Consultation service is temporarily unavailable.';
      res.status(status).json({ code: 'CONSULTATION_ERROR', error: message });
    }) as express.ErrorRequestHandler,
  );

  return router;
}
