import { asyncRoute } from '../async-route';
import type { DurableIntentStore } from '../purchase-intents/durable';
import express, { type Request, type Response, type NextFunction, type Router } from 'express';
import type { App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  MedusaStoreApiError,
  applyMedusaCartPromotion,
  createMedusaPlanCart,
  findAuthoritativePlanById,
  removeMedusaCartPromotion,
} from '../medusa/client';
import { evaluateMedusaStoreConfig, loadMedusaStoreConfig } from '../medusa/config';
import {
  PurchaseIntentStore,
  defaultPurchaseIntentStore,
  detectClientPriceOrGateTampering,
  getRequiredAgreementVersion,
} from './service';
import type { AuthTokenVerifier, AuthenticatedCaller } from './types';

const SAFE_INTENT_REF_PATTERN = /^[a-zA-Z0-9_-]{6,64}$/;
const SAFE_PLAN_ID_PATTERN = /^[a-z0-9-]{2,48}$/;
const SAFE_AGREEMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{4,96}$/;
const SAFE_PROMO_PATTERN = /^[a-zA-Z0-9_-]{2,64}$/;

interface IntentAuthRequest extends Request {
  caller?: AuthenticatedCaller;
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function createFirebaseTokenVerifier(firebaseApp?: FirebaseAdminApp): AuthTokenVerifier {
  return async (idToken: string): Promise<AuthenticatedCaller | null> => {
    if (!firebaseApp || !idToken) return null;
    try {
      const decoded = await getAuth(firebaseApp).verifyIdToken(idToken);
      return {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : undefined,
        emailVerified: decoded.email_verified === true,
      };
    } catch {
      return null;
    }
  };
}

export function extractBearerToken(req: Request): string {
  const header = req.header('Authorization') || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

export interface CreatePurchaseIntentsRouterOptions {
  firebaseApp?: FirebaseAdminApp;
  tokenVerifier?: AuthTokenVerifier;
  store?: PurchaseIntentStore | DurableIntentStore;
}

export function createPurchaseIntentsRouter(
  options: CreatePurchaseIntentsRouterOptions = {},
): Router {
  const router = express.Router();
  const store = options.store ?? defaultPurchaseIntentStore;
  const verifyToken = options.tokenVerifier ?? createFirebaseTokenVerifier(options.firebaseApp);

  router.use(express.json({ limit: '64kb' }));

  const requireAuth = async (req: IntentAuthRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        error: 'Sign in with your Astralink account to access publishing purchase intents.',
        code: 'UNAUTHENTICATED',
      });
    }
    const caller = await verifyToken(token);
    if (!caller?.uid) {
      return res.status(401).json({
        error: 'Your session is invalid or expired. Please sign in again.',
        code: 'UNAUTHENTICATED',
      });
    }
    req.caller = caller;
    return next();
  };

  // Safe public status for agreement service + Medusa cart + sandbox payment capabilities (never leaks secrets)
  router.get('/config', (_req, res) => {
    const medusaConfig = loadMedusaStoreConfig();
    const medusaStatus = evaluateMedusaStoreConfig(medusaConfig);
    const agreementConfigured = store.getVerifier().isConfigured();
    return res.status(200).json({
      agreementServiceConfigured: agreementConfigured,
      currentAgreementVersion: getRequiredAgreementVersion(),
      medusaCartConfigured: medusaStatus.configured,
      paymentActivationEnabled: false, // Live payments remain disabled; sandbox checkout requires all server gates
    });
  });

  // Create or update a purchase intent bound to authenticated author + plan + project
  router.post('/', requireAuth, asyncRoute(async (req: IntentAuthRequest, res) => {
    const caller = req.caller!;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({
        error: tampering,
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const intentRef = sanitizeString(body.intentRef, 64);
    const planId = sanitizeString(body.planId, 48).toLowerCase();
    const bookTitle = sanitizeString(body.bookTitle, 180);
    const authorName = sanitizeString(body.authorName, 140);
    const authorEmail = sanitizeString(body.authorEmail, 254);

    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: 'Invalid purchase intent reference.' });
    }
    if (!SAFE_PLAN_ID_PATTERN.test(planId)) {
      return res.status(400).json({ error: 'Please select a valid publishing plan.' });
    }
    if (bookTitle.length < 2 || authorName.length < 2) {
      return res.status(400).json({ error: 'Author name and book title are required.' });
    }
    if (!isValidEmail(authorEmail)) {
      return res.status(400).json({ error: 'A valid author email address is required.' });
    }

    const authoritativePlan = await findAuthoritativePlanById(planId).catch(() => null);
    const result = await store.upsertIntent({
      intentRef,
      ownerUid: caller.uid,
      planId,
      bookTitle,
      authorName,
      authorEmail,
      authoritativePrice: authoritativePlan?.plan.priceNumeric,
    });

    if (result.error || !result.record) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        ...(result.statusCode === 403 ? { code: 'WRONG_OWNER' } : {}),
      });
    }

    return res.status(200).json({
      intent: result.record,
      agreementServiceConfigured: store.getVerifier().isConfigured(),
    });
  }));

  // Read bound purchase intent (owner-only)
  router.get('/:intentRef', requireAuth, asyncRoute(async (req: IntentAuthRequest, res) => {
    const caller = req.caller!;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: 'Invalid purchase intent reference.' });
    }
    const intent = await store.getByIntentRef(intentRef);
    if (!intent) {
      return res.status(404).json({ error: 'Purchase intent not found.', code: 'INTENT_NOT_FOUND' });
    }
    if (intent.ownerUid !== caller.uid) {
      return res.status(403).json({
        error: 'You do not have permission to view this purchase intent.',
        code: 'WRONG_OWNER',
      });
    }
    return res.status(200).json({
      intent,
      agreementServiceConfigured: store.getVerifier().isConfigured(),
    });
  }));

  // Verify canonical PPMS agreement against owner, current version, execution state, expiry & scope
  router.post('/:intentRef/verify-agreement', requireAuth, asyncRoute(async (req: IntentAuthRequest, res) => {
    const caller = req.caller!;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: 'Invalid purchase intent reference.' });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({
        error: tampering,
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const agreementId = sanitizeString(body.agreementId, 96);
    if (agreementId && !SAFE_AGREEMENT_ID_PATTERN.test(agreementId)) {
      return res.status(400).json({ error: 'Invalid agreement reference format.' });
    }

    try {
      const { gate, record } = await store.verifyIntentAgreement({
        intentRef,
        callerUid: caller.uid,
        agreementId: agreementId || undefined,
      });

      return res.status(gate.statusCode).json({
        allowed: gate.allowed,
        code: gate.code,
        message: gate.message,
        requiresResigning: gate.requiresResigning,
        intent: record,
      });
    } catch (err) {
      return res.status(502).json({
        allowed: false,
        code: 'SERVICE_UNAVAILABLE',
        message:
          err instanceof Error
            ? err.message
            : 'Canonical agreement verification service could not be reached.',
        requiresResigning: false,
      });
    }
  }));

  // Bind or refresh the single-package Medusa publishing cart (kept separate from Bookstore)
  router.post('/:intentRef/cart', requireAuth, asyncRoute(async (req: IntentAuthRequest, res) => {
    const caller = req.caller!;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: 'Invalid purchase intent reference.' });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({
        error: tampering,
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const intent = await store.getByIntentRef(intentRef);
    if (!intent) {
      return res.status(404).json({ error: 'Purchase intent not found.', code: 'INTENT_NOT_FOUND' });
    }
    if (intent.ownerUid !== caller.uid) {
      return res.status(403).json({
        error: 'You do not have permission to modify this purchase intent.',
        code: 'WRONG_OWNER',
      });
    }

    const medusaConfig = loadMedusaStoreConfig();
    const medusaStatus = evaluateMedusaStoreConfig(medusaConfig);
    if (!medusaStatus.configured) {
      return res.status(503).json({
        error:
          'Authoritative Medusa publishing cart service is not configured yet. Showing indicative estimates only.',
        code: 'CART_UNAVAILABLE',
        intent,
      });
    }

    const promoCode = sanitizeString(body.promoCode, 64);
    if (promoCode && !SAFE_PROMO_PATTERN.test(promoCode)) {
      return res.status(400).json({ error: 'Invalid promo code format.' });
    }

    try {
      const cart = await createMedusaPlanCart(medusaConfig, {
        planId: intent.planId,
        email: intent.authorEmail,
        promoCode: promoCode || undefined,
        metadata: {
          cart_channel: 'publishing_services',
          intent_ref: intent.intentRef,
          owner_uid: intent.ownerUid,
          book_title: intent.bookTitle,
          author_name: intent.authorName,
        },
      });
      const bound = await store.bindMedusaCart(intent.intentRef, caller.uid, cart);
      if (bound.error || !bound.record) {
        return res.status(bound.statusCode || 409).json({ error: bound.error });
      }
      return res.status(200).json({ intent: bound.record });
    } catch (err) {
      if (err instanceof MedusaStoreApiError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: 'CART_UNAVAILABLE',
        });
      }
      return res.status(502).json({
        error: 'Could not reconcile publishing cart with Medusa right now.',
        code: 'CART_UNAVAILABLE',
      });
    }
  }));

  // Apply valid Medusa promotion & reconcile against current agreement scope
  router.post('/:intentRef/cart/promotions', requireAuth, asyncRoute(async (req: IntentAuthRequest, res) => {
    const caller = req.caller!;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({ error: tampering, code: 'PRICE_MANIPULATION_DETECTED' });
    }

    const intent = await store.getByIntentRef(intentRef);
    if (!intent) {
      return res.status(404).json({ error: 'Purchase intent not found.', code: 'INTENT_NOT_FOUND' });
    }
    if (intent.ownerUid !== caller.uid) {
      return res.status(403).json({ error: 'Forbidden.', code: 'WRONG_OWNER' });
    }
    if (!intent.cart.cartId) {
      return res.status(409).json({
        error: 'Reconcile your authoritative Medusa publishing cart before applying promo codes.',
        code: 'CART_UNAVAILABLE',
      });
    }

    const code = sanitizeString(body.code, 64);
    if (!SAFE_PROMO_PATTERN.test(code)) {
      return res.status(400).json({ error: 'Please enter a valid promo code.' });
    }

    const medusaConfig = loadMedusaStoreConfig();
    if (!evaluateMedusaStoreConfig(medusaConfig).configured) {
      return res.status(503).json({
        error: 'Medusa cart service is unavailable.',
        code: 'CART_UNAVAILABLE',
      });
    }

    try {
      const updatedCart = await applyMedusaCartPromotion(medusaConfig, intent.cart.cartId, code);
      const bound = await store.bindMedusaCart(intent.intentRef, caller.uid, updatedCart);
      if (bound.error || !bound.record) {
        return res.status(bound.statusCode || 409).json({ error: bound.error });
      }
      return res.status(200).json({ intent: bound.record });
    } catch (err) {
      if (err instanceof MedusaStoreApiError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      return res.status(502).json({ error: 'Could not apply promo code right now.' });
    }
  }));

  // Remove promotion & reconcile against current agreement scope
  router.delete(
    '/:intentRef/cart/promotions/:code',
    requireAuth,
    asyncRoute(async (req: IntentAuthRequest, res) => {
      const caller = req.caller!;
      const intentRef = sanitizeString(req.params.intentRef, 64);
      const code = sanitizeString(req.params.code, 64);

      const intent = await store.getByIntentRef(intentRef);
      if (!intent) {
        return res.status(404).json({ error: 'Purchase intent not found.', code: 'INTENT_NOT_FOUND' });
      }
      if (intent.ownerUid !== caller.uid) {
        return res.status(403).json({ error: 'Forbidden.', code: 'WRONG_OWNER' });
      }
      if (!intent.cart.cartId || !SAFE_PROMO_PATTERN.test(code)) {
        return res.status(400).json({ error: 'Invalid cart or promo code.' });
      }

      const medusaConfig = loadMedusaStoreConfig();
      if (!evaluateMedusaStoreConfig(medusaConfig).configured) {
        return res.status(503).json({
          error: 'Medusa cart service is unavailable.',
          code: 'CART_UNAVAILABLE',
        });
      }

      try {
        const updatedCart = await removeMedusaCartPromotion(medusaConfig, intent.cart.cartId, code);
        const bound = await store.bindMedusaCart(intent.intentRef, caller.uid, updatedCart);
        if (bound.error || !bound.record) {
          return res.status(bound.statusCode || 409).json({ error: bound.error });
        }
        return res.status(200).json({ intent: bound.record });
      } catch (err) {
        if (err instanceof MedusaStoreApiError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(502).json({ error: 'Could not remove promo code right now.' });
      }
    }),
  );

  return router;
}
