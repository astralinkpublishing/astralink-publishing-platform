import express from 'express';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import {
  createHash,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { isPublicAuthEmail } from '../../src/lib/authIdentifiers';
import { buildEmailOtpMessage } from './emailOtpTemplate';

const OTP_COLLECTION = 'auth_email_otps';
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_WINDOW_MS = 60 * 60 * 1000;
const OTP_MAX_SENDS_PER_WINDOW = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_EXPIRES_MINUTES = 10;
const OTP_CODE_RE = /^\d{6}$/;
const RESEND_KEY_RE = /^re_[A-Za-z0-9_-]{12,}$/;
const EMAIL_ONLY_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

interface OtpChallengeRecord {
  emailHash: string;
  salt: string;
  codeHash: string;
  fullName: string;
  expiresAtMs: number;
  resendAvailableAtMs: number;
  windowStartMs: number;
  sendCount: number;
  attempts: number;
  updatedAtMs: number;
}

export interface EmailOtpRouterOptions {
  env?: NodeJS.ProcessEnv;
  fetcher?: typeof fetch;
  clock?: () => number;
}

interface ResendConfig {
  apiKey: string;
  from: string;
}

const hashEmail = (email: string) =>
  createHash('sha256').update(`email_otp:${email}`).digest('hex');

const hashCode = (code: string, salt: string) =>
  scryptSync(code, salt, 32).toString('hex');

const safeEqualHex = (a: string, b: string) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
};

function cleanFullName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 120) return null;
  return trimmed;
}

function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return isPublicAuthEmail(normalized) ? normalized : null;
}

function resolveResendConfig(env: NodeJS.ProcessEnv): ResendConfig | null {
  const apiKey = (env.ASTRALINK_RESEND_API_KEY || env.RESEND_API_KEY || '').trim();
  if (!RESEND_KEY_RE.test(apiKey)) return null;
  const rawFrom = (env.ASTRALINK_EMAIL_FROM || env.RESEND_FROM_EMAIL || '').trim();
  if (!rawFrom) {
    return { apiKey, from: 'Astralink Publishing <onboarding@resend.dev>' };
  }
  if (EMAIL_ONLY_RE.test(rawFrom)) {
    return { apiKey, from: `Astralink Publishing <${rawFrom.toLowerCase()}>` };
  }
  if (/<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$/.test(rawFrom)) {
    return { apiKey, from: rawFrom };
  }
  return { apiKey, from: 'Astralink Publishing <onboarding@resend.dev>' };
}

function isAuthCode(err: unknown, code: string): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: string }).code === code);
}

export function createEmailOtpRouter(
  auth: Pick<Auth, 'getUserByEmail' | 'createUser'> & Partial<Pick<Auth, 'createCustomToken'>>,
  db: Firestore,
  options: EmailOtpRouterOptions = {},
) {
  const router = express.Router();
  const env = options.env ?? process.env;
  const fetcher = options.fetcher ?? fetch;
  const clock = options.clock ?? (() => Date.now());
  const otps = db.collection(OTP_COLLECTION);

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
    '/send',
    route(async (req, res) => {
      const email = cleanEmail(req.body?.email);
      const fullName = cleanFullName(req.body?.fullName);
      if (!fullName) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter your full name (2–120 characters).',
        });
      }
      if (!email) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter a valid email address.',
        });
      }

      const resend = resolveResendConfig(env);
      if (!resend) {
        return res.status(503).json({
          code: 'EMAIL_OTP_NOT_CONFIGURED',
          error:
            'Email verification is temporarily unavailable. Please continue with Google or Apple.',
        });
      }

      try {
        await auth.getUserByEmail(email);
        return res.status(409).json({
          code: 'EMAIL_ALREADY_REGISTERED',
          error: 'An account with this email already exists. Please sign in instead.',
        });
      } catch (err) {
        if (!isAuthCode(err, 'auth/user-not-found')) {
          throw err;
        }
      }

      const now = clock();
      const docId = hashEmail(email);
      const ref = otps.doc(docId);
      const code = randomInt(100000, 1000000).toString();
      const salt = randomBytes(16).toString('hex');
      const codeHash = hashCode(code, salt);

      const txOutcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists ? (snap.data() as OtpChallengeRecord) : null;

        if (existing && existing.resendAvailableAtMs > now) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((existing.resendAvailableAtMs - now) / 1000),
          );
          return { kind: 'cooldown' as const, retryAfterSeconds };
        }

        const withinWindow = existing && now - existing.windowStartMs < OTP_WINDOW_MS;
        const sendCount = withinWindow ? (existing.sendCount ?? 0) + 1 : 1;
        const windowStartMs = withinWindow ? existing.windowStartMs : now;
        if (sendCount > OTP_MAX_SENDS_PER_WINDOW) {
          return { kind: 'rate_limited' as const };
        }

        const nextRecord: OtpChallengeRecord = {
          emailHash: docId,
          salt,
          codeHash,
          fullName,
          expiresAtMs: now + OTP_TTL_MS,
          resendAvailableAtMs: now + OTP_COOLDOWN_MS,
          windowStartMs,
          sendCount,
          attempts: 0,
          updatedAtMs: now,
        };
        tx.set(ref, nextRecord);
        return { kind: 'created' as const, previous: existing };
      });

      if (txOutcome.kind === 'cooldown') {
        return res.status(429).json({
          code: 'OTP_COOLDOWN',
          error: `Please wait ${txOutcome.retryAfterSeconds}s before requesting another verification code.`,
          retryAfterSeconds: txOutcome.retryAfterSeconds,
        });
      }
      if (txOutcome.kind === 'rate_limited') {
        return res.status(429).json({
          code: 'OTP_RATE_LIMITED',
          error: 'Too many verification code requests for this email. Please try again later.',
        });
      }

      const message = buildEmailOtpMessage({
        fullName,
        email,
        code,
        expiresInMinutes: OTP_EXPIRES_MINUTES,
      });

      let delivered = false;
      try {
        const response = await fetcher('https://api.resend.com/emails', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: {
            Authorization: `Bearer ${resend.apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `email-otp-${docId}-${now}`,
          },
          body: JSON.stringify({
            from: resend.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
          }),
        });
        delivered = response.ok;
      } catch {
        delivered = false;
      }

      if (!delivered) {
        try {
          if (txOutcome.previous) {
            await ref.set({ ...txOutcome.previous, resendAvailableAtMs: now });
          } else {
            await ref.delete();
          }
        } catch {
          // Best-effort rollback so the author can retry immediately.
        }
        return res.status(502).json({
          code: 'EMAIL_DELIVERY_FAILED',
          error: 'Could not send the verification email right now. Please try again in a moment.',
        });
      }

      return res.status(200).json({
        sent: true,
        expiresInMinutes: OTP_EXPIRES_MINUTES,
        resendAfterSeconds: Math.round(OTP_COOLDOWN_MS / 1000),
      });
    }),
  );

  router.post(
    '/verify',
    route(async (req, res) => {
      const email = cleanEmail(req.body?.email);
      const fullName = cleanFullName(req.body?.fullName);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      if (!fullName) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter your full name (2–120 characters).',
        });
      }
      if (!email) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Please enter a valid email address.',
        });
      }
      if (password.length < 6 || password.length > 128) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Password must be between 6 and 128 characters.',
        });
      }
      if (!OTP_CODE_RE.test(code)) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Enter the 6-digit verification code sent to your email.',
        });
      }

      const now = clock();
      const docId = hashEmail(email);
      const ref = otps.doc(docId);

      const outcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          return { kind: 'not_found' as const };
        }
        const record = snap.data() as OtpChallengeRecord;
        if (now > record.expiresAtMs) {
          tx.delete(ref);
          return { kind: 'expired' as const };
        }
        if ((record.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
          tx.delete(ref);
          return { kind: 'locked' as const };
        }
        const candidateHash = hashCode(code, record.salt);
        if (!safeEqualHex(candidateHash, record.codeHash)) {
          const nextAttempts = (record.attempts ?? 0) + 1;
          if (nextAttempts >= OTP_MAX_ATTEMPTS) {
            tx.delete(ref);
            return { kind: 'locked' as const };
          }
          tx.set(ref, { ...record, attempts: nextAttempts, updatedAtMs: now });
          return {
            kind: 'invalid' as const,
            attemptsRemaining: OTP_MAX_ATTEMPTS - nextAttempts,
          };
        }
        tx.delete(ref);
        return { kind: 'verified' as const, fullName: record.fullName || fullName };
      });

      if (outcome.kind === 'not_found') {
        return res.status(400).json({
          code: 'OTP_NOT_FOUND',
          error: 'No active verification code found. Please request a new code.',
        });
      }
      if (outcome.kind === 'expired') {
        return res.status(400).json({
          code: 'OTP_EXPIRED',
          error: 'Your verification code expired. Please request a new code.',
        });
      }
      if (outcome.kind === 'locked') {
        return res.status(429).json({
          code: 'OTP_LOCKED',
          error: 'Too many incorrect attempts. Please request a new verification code.',
        });
      }
      if (outcome.kind === 'invalid') {
        return res.status(400).json({
          code: 'INVALID_OTP',
          error: 'Incorrect verification code. Check the 6 digits and try again.',
          attemptsRemaining: outcome.attemptsRemaining,
        });
      }

      const resolvedName = fullName || outcome.fullName;
      try {
        const created = await auth.createUser({
          email,
          password,
          displayName: resolvedName,
          emailVerified: true,
        });
        return res.status(201).json({
          verified: true,
          uid: created.uid,
          email,
          displayName: resolvedName,
        });
      } catch (err) {
        if (isAuthCode(err, 'auth/email-already-exists')) {
          return res.status(409).json({
            code: 'EMAIL_ALREADY_REGISTERED',
            error: 'An account with this email already exists. Please sign in instead.',
          });
        }
        throw err;
      }
    }),
  );

  router.post(
    '/login/send',
    route(async (req, res) => {
      const email = cleanEmail(req.body?.email);
      if (!email) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Enter a valid email address.',
        });
      }
      if (typeof auth.createCustomToken !== 'function') {
        return res.status(503).json({
          code: 'EMAIL_OTP_NOT_CONFIGURED',
          error: 'Email OTP sign-in is unavailable. Use password or Google sign-in.',
        });
      }
      const resend = resolveResendConfig(env);
      if (!resend) {
        return res.status(503).json({
          code: 'EMAIL_OTP_NOT_CONFIGURED',
          error: 'Email OTP delivery is not configured. Use password or Google sign-in.',
        });
      }

      let displayName = 'Staff';
      try {
        const existingUser = await auth.getUserByEmail(email);
        if (existingUser.disabled) {
          return res.status(403).json({
            code: 'ACCOUNT_DISABLED',
            error: 'This account is disabled.',
          });
        }
        displayName = existingUser.displayName?.trim() || email.split('@')[0] || 'Staff';
      } catch (err) {
        if (isAuthCode(err, 'auth/user-not-found')) {
          return res.status(404).json({
            code: 'ACCOUNT_NOT_FOUND',
            error: 'No registered staff account found for this email.',
          });
        }
        throw err;
      }

      const now = clock();
      const docId = hashEmail(`login:${email}`);
      const ref = otps.doc(docId);
      const code = randomInt(100000, 1000000).toString();
      const salt = randomBytes(16).toString('hex');
      const codeHash = hashCode(code, salt);

      const txOutcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists ? (snap.data() as OtpChallengeRecord) : null;
        if (existing && existing.resendAvailableAtMs > now) {
          return {
            kind: 'cooldown' as const,
            retryAfterSeconds: Math.max(1, Math.ceil((existing.resendAvailableAtMs - now) / 1000)),
          };
        }
        const withinWindow = existing && now - existing.windowStartMs < OTP_WINDOW_MS;
        const sendCount = withinWindow ? (existing.sendCount ?? 0) + 1 : 1;
        const windowStartMs = withinWindow ? existing.windowStartMs : now;
        if (sendCount > OTP_MAX_SENDS_PER_WINDOW) {
          return { kind: 'rate_limited' as const };
        }
        tx.set(ref, {
          emailHash: docId,
          salt,
          codeHash,
          fullName: displayName,
          expiresAtMs: now + OTP_TTL_MS,
          resendAvailableAtMs: now + OTP_COOLDOWN_MS,
          windowStartMs,
          sendCount,
          attempts: 0,
          updatedAtMs: now,
        });
        return { kind: 'created' as const };
      });

      if (txOutcome.kind === 'cooldown') {
        return res.status(429).json({
          code: 'OTP_COOLDOWN',
          error: `Wait ${txOutcome.retryAfterSeconds}s before requesting another code.`,
          retryAfterSeconds: txOutcome.retryAfterSeconds,
        });
      }
      if (txOutcome.kind === 'rate_limited') {
        return res.status(429).json({
          code: 'OTP_RATE_LIMITED',
          error: 'Too many code requests. Try again later.',
        });
      }

      const message = buildEmailOtpMessage({
        fullName: displayName,
        email,
        code,
        expiresInMinutes: OTP_EXPIRES_MINUTES,
      });

      let delivered = false;
      try {
        const response = await fetcher('https://api.resend.com/emails', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: {
            Authorization: `Bearer ${resend.apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `email-login-otp-${docId}-${now}`,
          },
          body: JSON.stringify({
            from: resend.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
          }),
        });
        delivered = response.ok;
      } catch {
        delivered = false;
      }

      if (!delivered) {
        await ref.delete().catch(() => undefined);
        return res.status(502).json({
          code: 'EMAIL_DELIVERY_FAILED',
          error: 'Could not send verification email right now.',
        });
      }

      return res.status(200).json({
        sent: true,
        expiresInMinutes: OTP_EXPIRES_MINUTES,
        resendAfterSeconds: Math.round(OTP_COOLDOWN_MS / 1000),
      });
    }),
  );

  router.post(
    '/login/verify',
    route(async (req, res) => {
      const email = cleanEmail(req.body?.email);
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      if (!email || !OTP_CODE_RE.test(code)) {
        return res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'Enter a valid email and 6-digit code.',
        });
      }
      if (typeof auth.createCustomToken !== 'function') {
        return res.status(503).json({
          code: 'EMAIL_OTP_NOT_CONFIGURED',
          error: 'Email OTP sign-in is unavailable.',
        });
      }

      const now = clock();
      const docId = hashEmail(`login:${email}`);
      const ref = otps.doc(docId);

      const outcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { kind: 'not_found' as const };
        const record = snap.data() as OtpChallengeRecord;
        if (now > record.expiresAtMs) {
          tx.delete(ref);
          return { kind: 'expired' as const };
        }
        if ((record.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
          tx.delete(ref);
          return { kind: 'locked' as const };
        }
        const candidateHash = hashCode(code, record.salt);
        if (!safeEqualHex(candidateHash, record.codeHash)) {
          const nextAttempts = (record.attempts ?? 0) + 1;
          if (nextAttempts >= OTP_MAX_ATTEMPTS) {
            tx.delete(ref);
            return { kind: 'locked' as const };
          }
          tx.set(ref, { ...record, attempts: nextAttempts, updatedAtMs: now });
          return { kind: 'invalid' as const };
        }
        tx.delete(ref);
        return { kind: 'verified' as const };
      });

      if (outcome.kind !== 'verified') {
        return res.status(outcome.kind === 'locked' ? 429 : 400).json({
          code: outcome.kind.toUpperCase(),
          error:
            outcome.kind === 'expired'
              ? 'Code expired. Request a new code.'
              : outcome.kind === 'locked'
                ? 'Too many attempts. Request a new code.'
                : 'Invalid verification code.',
        });
      }

      const userRecord = await auth.getUserByEmail(email);
      if (userRecord.disabled) {
        return res.status(403).json({ code: 'ACCOUNT_DISABLED', error: 'Account is disabled.' });
      }
      const customToken = await auth.createCustomToken(userRecord.uid);
      return res.status(200).json({ customToken });
    }),
  );

  router.use(
    ((error, _req, res, _next) => {
      const status = error?.status === 413 ? 413 : error?.status === 400 ? 400 : 503;
      const message =
        status === 400
          ? 'Invalid verification request.'
          : status === 413
            ? 'Request payload is too large.'
            : 'Verification service is temporarily unavailable.';
      res.status(status).json({ code: 'EMAIL_OTP_ERROR', error: message });
    }) as express.ErrorRequestHandler,
  );

  return router;
}
