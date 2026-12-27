import { asyncRoute } from '../async-route';
import { PaymentLedger } from './ledger';
import type { DurableIntentStore } from '../purchase-intents/durable';
import crypto from 'node:crypto';
import express, { type Router } from 'express';
import type { App as FirebaseAdminApp } from 'firebase-admin/app';
import type { Firestore } from 'firebase-admin/firestore';
import {
  calculateBookOrderBreakdown,
  type BookEdition,
} from '../../src/lib/bookstoreCatalog';
import { PUBLISHING_PLAN_GST_RATE } from '../../src/lib/planCheckout';
import { findAuthoritativePlanById } from '../medusa/client';
import { evaluateMedusaStoreConfig, loadMedusaStoreConfig } from '../medusa/config';
import {
  createFirebaseTokenVerifier,
  extractBearerToken,
} from '../purchase-intents/router';
import {
  PurchaseIntentStore,
  computeContractualTermsHash,
  defaultPurchaseIntentStore,
  detectClientPriceOrGateTampering,
} from '../purchase-intents/service';
import type { AuthTokenVerifier } from '../purchase-intents/types';
import { evaluateZohoBooksConfig, loadZohoBooksConfig } from '../zoho-books/config';
import { evaluateZohoPaymentsConfig, loadZohoPaymentsConfig } from './config';
import {
  ZohoPaymentsApiError,
  verifyZohoWebhookSignature,
  verifyZohoWidgetSignature,
} from './client';
import {
  PaymentOrderStore,
  createInitialDownstreamSyncState,
  createZohoPaymentSession,
  defaultPaymentOrderStore,
  isPpmsOnboardingConfiguredEnv,
  reconcileProviderPaymentStatus,
  retrieveMedusaPlanCart,
  retrieveZohoPayment,
  type PaymentGatewayAdapters,
  type PlanCheckoutOrder,
} from './reconciliation';

const SAFE_IDEMPOTENCY_PATTERN = /^[a-zA-Z0-9_-]{8,96}$/;

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  return /^\+?[\d\s()-]+$/.test(phone) && digits.length >= 7 && digits.length <= 15;
}

function isValidGstin(gstin: string): boolean {
  if (!gstin) return true;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin);
}

function normalizeOrderId(raw: unknown): string {
  const candidate = sanitizeString(raw, 48).replace(/[^a-zA-Z0-9_-]/g, '');
  if (candidate.length >= 6) return candidate;
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `ORD-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

function sanitizeDownstreamSyncForClient(sync: PlanCheckoutOrder['downstreamSync']) {
  return {
    medusaOrder: {
      status: sync.medusaOrder.status,
      attempts: sync.medusaOrder.attempts,
      reference: sync.medusaOrder.reference,
      lastError: sync.medusaOrder.lastError,
      updatedAt: sync.medusaOrder.updatedAt,
    },
    zohoBooksInvoice: {
      status: sync.zohoBooksInvoice.status,
      attempts: sync.zohoBooksInvoice.attempts,
      reference: sync.zohoBooksInvoice.reference,
      url: sync.zohoBooksInvoice.url,
      lastError: sync.zohoBooksInvoice.lastError,
      updatedAt: sync.zohoBooksInvoice.updatedAt,
    },
    // Never expose internal PPMS externalId or staff notes to client responses
    ppmsOnboarding: {
      status: sync.ppmsOnboarding.status,
      attempts: sync.ppmsOnboarding.attempts,
      lastError: sync.ppmsOnboarding.lastError,
      updatedAt: sync.ppmsOnboarding.updatedAt,
    },
  };
}

function hasSyncRetryNeeded(order: PlanCheckoutOrder): boolean {
  if (order.status !== 'paid') return false;
  const sync = order.downstreamSync;
  return (
    sync.medusaOrder.status === 'failed' ||
    sync.zohoBooksInvoice.status === 'failed' ||
    (order.orderType === 'plan' && sync.ppmsOnboarding.status === 'failed')
  );
}

function formatPublicOrderConfirmation(order: PlanCheckoutOrder) {
  return {
    verified: order.status === 'paid',
    status: order.status,
    orderType: order.orderType,
    orderId: order.orderId,
    applicationId: order.applicationId,
    intentRef: order.intentRef,
    agreementId: order.agreementId,
    paymentId: order.paymentId,
    paymentsSessionId: order.paymentsSessionId,
    planId: order.planId,
    planName: order.planName,
    planSubtitle: order.planSubtitle,
    bookTitle: order.bookTitle,
    edition: order.edition,
    quantity: order.quantity ?? 1,
    baseAmount: order.baseAmount,
    discountAmount: order.discountAmount,
    gstRatePercent: order.gstRatePercent,
    gstAmount: order.gstAmount,
    totalAmount: order.totalAmount,
    currency: order.currency,
    paymentMethodType: order.paymentMethodType || 'online',
    env: order.env,
    paidAt: order.paidAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    lastFailureReason: order.lastFailureReason,
    medusaCartId: order.medusaCartId,
    medusaOrderId: order.medusaOrderId,
    medusaDisplayId: order.medusaDisplayId,
    zohoBooksInvoiceId: order.zohoBooksInvoiceId,
    zohoBooksInvoiceNumber: order.zohoBooksInvoiceNumber,
    zohoBooksInvoiceUrl: order.zohoBooksInvoiceUrl,
    zohoBooksStatus: order.zohoBooksStatus,
    invoiceReady: Boolean(order.zohoBooksInvoiceId && order.status === 'paid'),
    syncNeedsRetry: hasSyncRetryNeeded(order),
    downstreamSync: sanitizeDownstreamSyncForClient(order.downstreamSync),
  };
}

/**
 * Strictly sanitized summary for My Account order lists.
 * Omits sensitive customer profile fields, session secrets, internal PPMS IDs,
 * staff notes, and provider customer IDs.
 */
function formatAccountOrderSummary(order: PlanCheckoutOrder) {
  return {
    verified: order.status === 'paid',
    status: order.status,
    orderType: order.orderType,
    orderId: order.orderId,
    intentRef: order.intentRef,
    agreementId: order.agreementId,
    paymentId: order.paymentId,
    planId: order.planId,
    planName: order.planName,
    planSubtitle: order.planSubtitle,
    bookTitle: order.bookTitle,
    edition: order.edition,
    quantity: order.quantity ?? 1,
    baseAmount: order.baseAmount,
    discountAmount: order.discountAmount,
    gstRatePercent: order.gstRatePercent,
    gstAmount: order.gstAmount,
    totalAmount: order.totalAmount,
    currency: order.currency,
    paymentMethodType: order.paymentMethodType || 'online',
    env: order.env,
    paidAt: order.paidAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    lastFailureReason: order.lastFailureReason,
    medusaOrderId: order.medusaOrderId,
    medusaDisplayId: order.medusaDisplayId,
    zohoBooksInvoiceId: order.zohoBooksInvoiceId,
    zohoBooksInvoiceNumber: order.zohoBooksInvoiceNumber,
    zohoBooksInvoiceUrl: order.zohoBooksInvoiceUrl,
    zohoBooksStatus: order.zohoBooksStatus,
    invoiceReady: Boolean(order.zohoBooksInvoiceId && order.status === 'paid'),
    syncNeedsRetry: hasSyncRetryNeeded(order),
    downstreamSync: sanitizeDownstreamSyncForClient(order.downstreamSync),
  };
}

export interface CreateZohoPaymentsRouterOptions {
  firebaseApp?: FirebaseAdminApp;
  tokenVerifier?: AuthTokenVerifier;
  intentStore?: PurchaseIntentStore | DurableIntentStore;
  orderStore?: PaymentOrderStore;
  adapters?: PaymentGatewayAdapters;
}

export function createZohoPaymentsRouter(
  db?: Firestore,
  options: CreateZohoPaymentsRouterOptions = {},
): Router {
  const router = express.Router();
  const intentStore = options.intentStore ?? defaultPurchaseIntentStore;
  const orderStore = options.orderStore ?? defaultPaymentOrderStore;
  const ledger = db ? new PaymentLedger(db) : null;
  const adapters = options.adapters ?? {};
  const verifyToken =
    options.tokenVerifier ?? createFirebaseTokenVerifier(options.firebaseApp);

  const getZohoConfig = () => (adapters.loadZohoConfig ? adapters.loadZohoConfig() : loadZohoPaymentsConfig());

  // Webhook route MUST receive the exact raw JSON body for HMAC-SHA256 verification.
  router.post(
    '/webhook',
    express.raw({ type: 'application/json', limit: '256kb' }),
    asyncRoute(async (req, res) => {
      const config = getZohoConfig();
      const signatureHeader = req.header('X-Zoho-Webhook-Signature') || '';
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';

      if (!config.webhookSigningKey) {
        return res.status(503).json({
          error: 'Webhook signing key is not configured.',
          code: 'WEBHOOK_NOT_CONFIGURED',
        });
      }
      if (!verifyZohoWebhookSignature(signatureHeader, rawBody, config.webhookSigningKey)) {
        return res.status(401).json({
          error: 'Invalid webhook signature.',
          code: 'INVALID_WEBHOOK_SIGNATURE',
        });
      }

      let event: {
        event_id?: string;
        event_type?: string;
        event_object?: {
          payment?: {
            payment_id?: string;
            payments_session_id?: string;
            status?: string;
            amount?: string | number;
            currency?: string;
            payment_method?: { type?: string };
          };
          refund?: {
            amount?: string | number;
            currency?: string;
            payment_id?: string;
            payments_session_id?: string;
            status?: string;
          };
        };
      };

      try {
        event = JSON.parse(rawBody);
      } catch {
        return res.status(400).json({ error: 'Malformed JSON payload.' });
      }

      const eventId = sanitizeString(event.event_id, 128);
      if (!ledger && eventId && orderStore.isWebhookEventProcessed(eventId)) {
        return res.status(200).json({ received: true, duplicate: true });
      }

      const eventType = sanitizeString(event.event_type, 80).toLowerCase();
      const paymentObj = event.event_object?.payment;
      const refundObj = event.event_object?.refund;
      const sessionId = sanitizeString(
        paymentObj?.payments_session_id || refundObj?.payments_session_id,
        128,
      );
      const matchedOrderId = sessionId ? (ledger ? await ledger.findSession(sessionId) : orderStore.getOrderIdBySessionId(sessionId)) : undefined;
      if (ledger && (!eventId || !matchedOrderId)) return res.status(503).json({error:'Event awaits a linked payment session.'});

      let reconciliationResult: { code: string; status?: string } | null = null;

      if (matchedOrderId) {
        const order = await orderStore.loadOrder(db, matchedOrderId);
        if (order) {
          let mappedStatus = sanitizeString(paymentObj?.status, 40).toLowerCase();
          if (eventType === 'payment.succeeded') mappedStatus = 'succeeded';
          else if (eventType === 'payment.pending' || eventType === 'payment.authorized')
            mappedStatus = 'pending';
          else if (eventType === 'payment.failed') mappedStatus = 'failed';
          else if (eventType === 'payment.cancelled' || eventType === 'payment.canceled')
            mappedStatus = 'cancelled';
          else if (eventType === 'payment.expired' || eventType === 'paymentsession.expired')
            mappedStatus = 'expired';
          else if (eventType === 'refund.succeeded') mappedStatus = 'refunded';

          const evidence = {
            paymentId: sanitizeString(paymentObj?.payment_id || refundObj?.payment_id, 128),
            paymentsSessionId: sessionId,
            status: mappedStatus,
            amount: refundObj?.amount ?? paymentObj?.amount,
            currency: refundObj?.currency ?? paymentObj?.currency,
            paymentMethodType: sanitizeString(paymentObj?.payment_method?.type, 40),
          };
          if (ledger) {
            if (order.providerAccountId !== config.accountId || config.env!=='sandbox') return res.status(409).json({error:'Provider account mismatch.'});
            if (['paid','captured','succeeded'].includes(mappedStatus)) {
              const remote=await (adapters.retrievePayment ?? retrieveZohoPayment)(config,evidence.paymentId);
              if (remote.paymentId!==evidence.paymentId || remote.paymentsSessionId!==sessionId || !['paid','succeeded','captured'].includes(remote.status.toLowerCase())) return res.status(503).json({error:'Payment confirmation pending.'});
              Object.assign(evidence,{status:remote.status,amount:remote.amount,currency:remote.currency});
            }
            const applied = await ledger.apply(order.orderId,evidence,config.env,eventId);
            if (applied.order.status === 'paid') await orderStore.runExactlyOnceDownstreamSync(applied.order,db,adapters);
            return res.status(200).json({received:true,duplicate:applied.duplicate,code:applied.outcome?.code});
          }
          const outcome = reconcileProviderPaymentStatus(order,evidence);
          reconciliationResult = { code: outcome.code, status: order.status };
          orderStore.rememberOrder(order);
          orderStore.persistOrderBestEffort(db, order);

          if (order.status === 'paid') {
            await orderStore.runExactlyOnceDownstreamSync(order, db, adapters);
          }
        }
      }

      if (eventId) {
        orderStore.markWebhookEventProcessed(eventId);
      }

      return res.status(200).json({
        received: true,
        duplicate: false,
        reconciliation: reconciliationResult,
      });
    }),
  );

  router.use(express.json({ limit: '64kb' }));

  // Safe public configuration & real capability status (never leaks secrets).
  router.get('/config', (_req, res) => {
    const config = getZohoConfig();
    const status = evaluateZohoPaymentsConfig(config);
    const medusaConfigured = adapters.isMedusaConfigured
      ? adapters.isMedusaConfigured()
      : evaluateMedusaStoreConfig(loadMedusaStoreConfig()).configured;
    const zohoBooksConfigured = adapters.isZohoBooksConfigured
      ? adapters.isZohoBooksConfigured()
      : evaluateZohoBooksConfig(loadZohoBooksConfig()).configured;
    const ppmsOnboardingConfigured = adapters.isPpmsOnboardingConfigured
      ? adapters.isPpmsOnboardingConfigured()
      : isPpmsOnboardingConfiguredEnv();

    return res.status(200).json({
      configured: status.configured && config.env === 'sandbox',
      domain: config.domain,
      env: config.env,
      isTestMode: config.isTestMode,
      sandboxOnly: true,
      currency: config.domain === 'US' ? 'USD' : 'INR',
      accountId: status.hasWidgetCredentials ? config.accountId : '',
      apiKey: status.hasWidgetCredentials ? config.apiKey : '',
      missingVars: status.missingVars,
      capabilities: {
        zohoPaymentsConfigured: status.configured && config.env === 'sandbox',
        medusaCartConfigured: medusaConfigured,
        agreementServiceConfigured: intentStore.getVerifier().isConfigured(),
        zohoBooksConfigured,
        ppmsOnboardingConfigured,
      },
    });
  });

  // Creates a server-authoritative, idempotent Payment Session.
  // Publishing plans MUST pass: authenticated intent + executed agreement + canonical Medusa cart + sandbox mode.
  // Retired legacy bookstore purchase route: do not create a session from static prices.
  router.post('/sessions', (req, res, next) => {
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    if (sanitizeString(body.itemType, 20).toLowerCase() === 'book') {
      return res.status(409).json({ error: 'Bookstore checkout requires the new commerce service.', code: 'LEGACY_BOOK_CHECKOUT_DISABLED' });
    }
    next();
  });
  router.post('/sessions', asyncRoute(async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const tamperingError = detectClientPriceOrGateTampering(body);
    if (tamperingError) {
      return res.status(400).json({
        error: tamperingError,
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const itemType = sanitizeString(body.itemType, 20).toLowerCase() === 'book' ? 'book' : 'plan';
    const planId = sanitizeString(body.planId, 80).toLowerCase();
    const bookId = sanitizeString(body.bookId, 80).toLowerCase();
    const rawMedusaCartId = sanitizeString(body.medusaCartId, 120);
    const medusaCartId = /^[a-zA-Z0-9_-]{6,120}$/.test(rawMedusaCartId) ? rawMedusaCartId : '';
    const intentRef = sanitizeString(body.intentRef, 64);
    const agreementId = sanitizeString(body.agreementId, 96);
    const rawIdempotencyKey = sanitizeString(
      req.header('Idempotency-Key') || body.idempotencyKey,
      96,
    );

    // Gate 1: Non-negotiable authenticated intent + executed canonical agreement check for publishing plans
    let verifiedPlanCallerUid = '';
    let verifiedIntentRecord: ReturnType<PurchaseIntentStore['getByIntentRef']> = null;
    if (itemType === 'plan') {
      const token = extractBearerToken(req);
      const caller = token ? await verifyToken(token) : null;
      const { gate, record } = await intentStore.assertPayableGate({
        callerUid: caller?.uid ?? null,
        intentRef: intentRef || undefined,
        agreementId: agreementId || undefined,
        planId: planId || undefined,
        medusaCartId: medusaCartId || undefined,
      });
      if (!gate.allowed || !record) {
        return res.status(gate.statusCode).json({
          error: gate.message,
          code: gate.code,
          requiresResigning: gate.requiresResigning,
        });
      }
      verifiedPlanCallerUid = caller!.uid;
      verifiedIntentRecord = record;

      // Gate 2: Prevent duplicate payment on an already-paid intent
      const linked = ledger ? await ledger.linkedOrder(record.intentRef) : undefined;
      if(ledger&&!linked){
        const recovery=await ledger.sessionRecoveryState(record.intentRef);
        if(recovery)return res.status(409).json({code:'CHECKOUT_RECONCILIATION_REQUIRED',orderId:recovery.orderId,error:'An earlier payment session requires reconciliation. Do not start another payment.'});
      }
      const alreadyPaid = ledger ? (linked?.status === 'paid' || linked?.status === 'refunded' ? linked : null) : orderStore.getPaidOrderByIntentRef(record.intentRef);
      if (alreadyPaid) {
        return res.status(409).json({
          error: 'This publishing purchase intent has already been paid and verified.',
          code: 'INTENT_ALREADY_PAID',
          orderId: alreadyPaid.orderId,
          order: formatPublicOrderConfirmation(alreadyPaid),
        });
      }

      // Gate 3: Require valid Idempotency-Key to prevent duplicate sessions & replay
      if (!rawIdempotencyKey || !SAFE_IDEMPOTENCY_PATTERN.test(rawIdempotencyKey)) {
        return res.status(400).json({
          error: 'A valid Idempotency-Key (8–96 safe characters) is required to start checkout.',
          code: 'IDEMPOTENCY_KEY_REQUIRED',
        });
      }

      const idemCheck = ledger ? (linked ? (
        linked.userId === caller?.uid && linked.idempotencyKey === rawIdempotencyKey && linked.termsHash === record.termsHash && linked.medusaCartId === record.cart.cartId && ['session_created','pending'].includes(linked.status)
          ? {kind:'replay' as const,order:linked} : {kind:'conflict' as const,message:'Reconcile the previous payment attempt before starting another.'})
        : {kind:'none' as const}) : orderStore.checkIdempotency(verifiedPlanCallerUid, rawIdempotencyKey, {
        intentRef: record.intentRef,
        planId: record.planId,
        medusaCartId: medusaCartId || record.cart.cartId,
      });
      if (idemCheck.kind === 'conflict') {
        return res.status(409).json({
          error: idemCheck.message,
          code: 'IDEMPOTENCY_CONFLICT',
        });
      }
      if (idemCheck.kind === 'replay') {
        const existing = idemCheck.order;
        return res.status(200).json({
          replayed: true,
          orderId: existing.orderId,
          paymentsSessionId: existing.paymentsSessionId,
          amount: existing.totalAmount.toFixed(2),
          baseAmount: existing.baseAmount,
          discountAmount: existing.discountAmount,
          gstRatePercent: existing.gstRatePercent,
          gstAmount: existing.gstAmount,
          totalAmount: existing.totalAmount,
          currency: existing.currency,
          description: `Astralink ${existing.planName} Publishing Plan — ${existing.bookTitle}`.slice(
            0,
            240,
          ),
          planId: existing.planId,
          planName: existing.planName,
          intentRef: existing.intentRef,
          agreementId: existing.agreementId,
          domain: getZohoConfig().domain,
          isTestMode: getZohoConfig().isTestMode,
        });
      }
    }

    // Gate 4: Zoho Payments config & sandbox-only enforcement (Phase 04 forbids live payments)
    const config = getZohoConfig();
    const status = evaluateZohoPaymentsConfig(config);
    if (config.env === 'live') {
      return res.status(403).json({
        error: 'Live payments are disabled in sandbox review mode. Use Zoho Payments sandbox credentials only.',
        code: 'LIVE_PAYMENTS_DISABLED',
      });
    }
    if (!status.configured) {
      return res.status(503).json({
        error: 'Zoho Payments sandbox credentials are incomplete on the server.',
        code: 'ZOHO_CONFIG_INCOMPLETE',
        missingVars: status.missingVars,
      });
    }

    let resolvedPlanName = '';
    let resolvedPlanSubtitle = '';
    let resolvedPlanId = planId;
    let resolvedEdition: BookEdition | undefined;
    let resolvedQuantity = 1;
    let resolvedHsnOrSac = '998912';
    let baseAmount = 0;
    let discountAmount = 0;
    let gstRatePercent = PUBLISHING_PLAN_GST_RATE;
    let gstAmount = 0;
    let totalAmount = 0;
    let totalAmountFixed = '0.00';
    let resolvedMedusaCartId = medusaCartId;

    if (itemType === 'book') {
      const edition: BookEdition =
        sanitizeString(body.edition, 20).toLowerCase() === 'ebook' ? 'ebook' : 'paperback';
      const quantity = Number(body.quantity ?? 1);
      const breakdown = calculateBookOrderBreakdown(bookId || planId, edition, quantity);
      if (!breakdown) {
        return res.status(400).json({ error: 'Please select a valid Astralink bookstore title.' });
      }
      resolvedPlanId = breakdown.book.id;
      resolvedPlanName = `${breakdown.book.title} (${edition === 'ebook' ? 'eBook' : 'Paperback'})`;
      resolvedPlanSubtitle = `${breakdown.book.author} • ${breakdown.formatLabel}`;
      resolvedEdition = edition;
      resolvedQuantity = breakdown.quantity;
      resolvedHsnOrSac = breakdown.hsnOrSac;
      baseAmount = breakdown.baseAmount;
      gstRatePercent = breakdown.gstRatePercent;
      gstAmount = breakdown.gstAmount;
      totalAmount = breakdown.totalAmount;
      totalAmountFixed = breakdown.totalAmountFixed;
    } else {
      // Gate 5 (Phase 04): Block cart-fallback for publishing plans!
      // Canonical Medusa cart MUST be configured, bound to the intent, authoritative, in INR, and reconciled with termsHash.
      const medusaConfig = loadMedusaStoreConfig();
      const medusaReady = adapters.isMedusaConfigured
        ? adapters.isMedusaConfigured()
        : evaluateMedusaStoreConfig(medusaConfig).configured;

      if (!medusaReady) {
        return res.status(503).json({
          error:
            'Authoritative Medusa commerce cart service is unavailable. Checkout fails closed rather than falling back to unverified local pricing.',
          code: 'CART_UNAVAILABLE',
        });
      }

      const boundCartId = verifiedIntentRecord?.cart.cartId || '';
      const activeCartId = resolvedMedusaCartId || boundCartId;
      if (!boundCartId || activeCartId !== boundCartId) {
        return res.status(409).json({
          error:
            'A reconciled canonical Medusa publishing cart bound to this purchase intent is required before payment.',
          code: 'CANONICAL_CART_REQUIRED',
        });
      }
      resolvedMedusaCartId = activeCartId;

      try {
        const retrieveCartFn =
          adapters.retrieveMedusaCart ??
          ((id: string) => retrieveMedusaPlanCart(medusaConfig, id));
        const cart = await retrieveCartFn(activeCartId);

        if (cart.currencyCode.toUpperCase() !== 'INR') {
          return res.status(409).json({
            error: `Unsupported publishing cart currency (${cart.currencyCode}). Expected INR.`,
            code: 'CURRENCY_MISMATCH',
          });
        }
        if (cart.planId && cart.planId.toLowerCase() !== verifiedIntentRecord!.planId.toLowerCase()) {
          return res.status(409).json({
            error: 'Selected publishing plan does not match the canonical Medusa cart.',
            code: 'CART_PLAN_MISMATCH',
          });
        }
        if (cart.gstEstimated) {
          return res.status(409).json({
            error: 'Medusa cart tax totals are still estimated; authoritative tax calculation is required before checkout.',
            code: 'TAX_NOT_AUTHORITATIVE',
          });
        }

        // Verify live Medusa cart totals still match the signed agreement's contractual termsHash
        const liveCartTermsHash = computeContractualTermsHash({
          planId: verifiedIntentRecord!.planId,
          planPriceNumeric: cart.subtotal,
          currencyCode: cart.currencyCode,
          bookTitle: verifiedIntentRecord!.bookTitle,
          authorName: verifiedIntentRecord!.authorName,
          promoCodes: (cart.promotions || []).map((p) => p.code),
          netTotal: cart.effectiveTotalAmount,
        });
        if (liveCartTermsHash !== verifiedIntentRecord!.termsHash) {
          return res.status(409).json({
            error:
              'Canonical Medusa cart pricing or promotions changed since your agreement was signed. Please re-verify your cart and agreement.',
            code: 'TERMS_CHANGED_RESIGN_REQUIRED',
            requiresResigning: true,
          });
        }

        const matchedPlan = await findAuthoritativePlanById(verifiedIntentRecord!.planId).catch(
          () => null,
        );
        resolvedPlanId = verifiedIntentRecord!.planId;
        resolvedPlanName = matchedPlan?.plan.name || cart.planName || verifiedIntentRecord!.planName;
        resolvedPlanSubtitle = matchedPlan?.plan.subtitle || 'Publishing Plan';
        baseAmount = cart.subtotal;
        discountAmount = cart.discountTotal;
        gstAmount = cart.effectiveTaxAmount;
        totalAmount = cart.effectiveTotalAmount;
        totalAmountFixed = totalAmount.toFixed(2);
      } catch {
        return res.status(503).json({
          error:
            'Could not verify canonical Medusa cart totals. Checkout fails closed until cart totals can be verified.',
          code: 'CART_UNAVAILABLE',
        });
      }
    }

    if (totalAmount <= 0) {
      return res.status(400).json({ error: 'Payable amount must be greater than zero.' });
    }

    const customer = (body.customer && typeof body.customer === 'object'
      ? body.customer
      : {}) as Record<string, unknown>;

    const name = sanitizeString(customer.name, 200) || verifiedIntentRecord?.authorName || '';
    const email = sanitizeString(customer.email, 254) || verifiedIntentRecord?.authorEmail || '';
    const phone = sanitizeString(customer.phone, 50);
    const whatsapp = sanitizeString(customer.whatsapp, 50) || phone;
    const billingAddress = sanitizeString(customer.billingAddress, 400);
    const gstin = sanitizeString(customer.gstin, 20).toUpperCase();
    const userId = verifiedPlanCallerUid;
    const bookTitle =
      sanitizeString(customer.bookTitle, 200) ||
      verifiedIntentRecord?.bookTitle ||
      (itemType === 'book' ? resolvedPlanName : '');
    const manuscriptStatus =
      sanitizeString(customer.manuscriptStatus, 120) ||
      (itemType === 'book' ? 'Bookstore Purchase' : '');
    const genre = sanitizeString(customer.genre, 100);
    const language = sanitizeString(customer.language, 60);
    const penName = sanitizeString(customer.penName, 200);
    const wordCount = sanitizeString(customer.wordCount, 100);
    const publishTimeline = sanitizeString(customer.publishTimeline, 100);
    const message = sanitizeString(customer.message, 5000);

    if (itemType === 'plan' && (!name || !bookTitle || !manuscriptStatus)) {
      return res.status(400).json({
        error: 'Book title, manuscript stage, and author full name are required before checkout.',
      });
    }
    if (itemType === 'book' && !name) {
      return res.status(400).json({
        error: 'Customer full name is required before book checkout.',
      });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (itemType === 'plan' && !email) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!isValidPhone(phone) || !isValidPhone(whatsapp)) {
      return res.status(400).json({ error: 'Please enter a valid 7 to 15 digit mobile number.' });
    }
    if (!isValidGstin(gstin)) {
      return res.status(400).json({ error: 'Please enter a valid 15-character GSTIN or leave it blank.' });
    }

    const orderId = ledger ? crypto.randomUUID() : normalizeOrderId(body.orderId);
    const applicationId = sanitizeString(body.applicationId, 64) || orderId;
    const description =
      itemType === 'book'
        ? `Astralink Bookstore — ${resolvedPlanName} × ${resolvedQuantity}`.slice(0, 240)
        : `Astralink ${resolvedPlanName} Publishing Plan — ${bookTitle}`.slice(0, 240);

    try {
      if (ledger && config.env !== 'sandbox') return res.status(503).json({error:'Sandbox checkout only.'});
      const now = new Date().toISOString();
      const draft: Omit<PlanCheckoutOrder,'paymentsSessionId'> = {
        orderId,
        orderType: itemType,
        applicationId,
        intentRef: verifiedIntentRecord?.intentRef,
        agreementId: verifiedIntentRecord?.agreementId || agreementId || undefined,
        termsHash: verifiedIntentRecord?.termsHash,
        idempotencyKey: rawIdempotencyKey || undefined,
        planId: resolvedPlanId,
        planName: resolvedPlanName,
        planSubtitle: resolvedPlanSubtitle,
        edition: resolvedEdition,
        quantity: resolvedQuantity,
        hsnOrSac: resolvedHsnOrSac,
        baseAmount,
        gstRatePercent,
        gstAmount,
        totalAmount,
        currency: 'INR',
        status: 'session_created',
        customerName: name,
        customerEmail: email,
        customerPhone: phone,
        customerWhatsapp: whatsapp,
        billingAddress: billingAddress || undefined,
        gstin: gstin || undefined,
        userId: userId || undefined,
        bookTitle,
        manuscriptStatus,
        genre: genre || undefined,
        language: language || undefined,
        penName: penName || undefined,
        wordCount: wordCount || undefined,
        publishTimeline: publishTimeline || undefined,
        message: message || undefined,
        medusaCartId: resolvedMedusaCartId || undefined,
        discountAmount: discountAmount > 0 ? discountAmount : undefined,
        downstreamSync: createInitialDownstreamSyncState(),
        env: config.env,
        providerAccountId: config.accountId,
        createdAt: now,
        updatedAt: now,
      };

      if (ledger && (!verifiedIntentRecord || !await ledger.reserve(verifiedIntentRecord,draft,rawIdempotencyKey))) {
        return res.status(409).json({code:'CHECKOUT_RESERVED',error:'Refresh the purchase before retrying. An earlier session may be pending reconciliation.'});
      }
      const createSessionFn = adapters.createPaymentSession ?? createZohoPaymentSession;
      const session = await createSessionFn(config, {
        amount: totalAmount,
        currency: 'INR',
        description,
        referenceNumber: orderId,
        invoiceNumber: orderId,
        metaData: [
          { key: 'order_id', value: orderId },
          { key: 'order_type', value: itemType },
          { key: 'item_id', value: resolvedPlanId },
          ...(verifiedIntentRecord
            ? [
                { key: 'intent_ref', value: verifiedIntentRecord.intentRef },
                { key: 'agreement_id', value: verifiedIntentRecord.agreementId || agreementId },
              ]
            : [
                ...(email
                  ? [{ key: 'customer_email', value: email }]
                  : [{ key: 'customer_phone', value: phone }]),
                { key: 'book_title', value: bookTitle },
              ]),
        ],
      });

      const order:PlanCheckoutOrder=ledger
        ? await ledger.recordSession(draft.intentRef!,draft.orderId,session,config.accountId)
        : {...draft,paymentsSessionId:session.paymentsSessionId};
      if (!ledger) orderStore.rememberOrder(order);

      return res.status(201).json({
        replayed: false,
        orderId: order.orderId,
        paymentsSessionId: session.paymentsSessionId,
        amount: totalAmountFixed,
        baseAmount,
        discountAmount: discountAmount > 0 ? discountAmount : undefined,
        gstRatePercent,
        gstAmount,
        totalAmount,
        currency: 'INR',
        description,
        planId: resolvedPlanId,
        planName: resolvedPlanName,
        intentRef: order.intentRef,
        agreementId: order.agreementId,
        domain: config.domain,
        isTestMode: config.isTestMode,
      });
    } catch (error) {
      if (error instanceof ZohoPaymentsApiError) {
        return res.status(error.statusCode).json({
          error: error.message,
          zohoCode: error.zohoCode,
        });
      }
      return res.status(502).json({
        error: ledger ? 'Payment session outcome requires reconciliation. Do not retry payment until the order is checked.' : 'Unable to initialize Zoho Payments checkout session right now. Please try again.',
        ...(ledger?{code:'CHECKOUT_RECONCILIATION_REQUIRED',orderId}:{}),
      });
    }
  }));

  // Verifies Checkout Widget HMAC-SHA256 signature AND reconciles payment directly with Zoho Payments API.
  // Never trusts a browser success callback as payment proof.
  router.post('/verify', asyncRoute(async (req, res) => {
    const config = getZohoConfig();
    const status = evaluateZohoPaymentsConfig(config);

    if (!status.configured) {
      return res.status(503).json({
        error: 'Zoho Payments verification is not configured on the server.',
        code: 'ZOHO_CONFIG_INCOMPLETE',
        missingVars: status.missingVars,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const orderId = sanitizeString(body.orderId, 64);
    const paymentId = sanitizeString(body.paymentId, 128);
    const paymentsSessionId = sanitizeString(body.paymentsSessionId, 128);
    const signature = sanitizeString(body.signature, 256);

    if (!orderId || !paymentId || !paymentsSessionId) {
      return res.status(400).json({
        error: 'Missing required payment verification parameters.',
        code: 'MISSING_VERIFICATION_PARAMS',
      });
    }

    const order = await orderStore.loadOrder(db, orderId);
    if (!order || order.paymentsSessionId !== paymentsSessionId) {
      return res.status(404).json({
        error: 'Order session could not be matched for verification.',
        code: 'ORDER_NOT_FOUND',
      });
    }

    // Historical legacy book sessions used a client-supplied owner; never trust
    // that association for a browser-triggered verification. Signed webhook recovery is retained.
    if (order.orderType === 'book') {
      return res.status(409).json({ error: 'Legacy book orders require support reconciliation.', code: 'LEGACY_BOOK_RECONCILIATION_REQUIRED' });
    }
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({ error: 'Authentication is required to verify your order payment.', code: 'UNAUTHENTICATED' });
    }
    if (!order.userId || order.userId !== caller.uid) {
      return res.status(403).json({ error: 'This order belongs to a different account.', code: 'WRONG_OWNER' });
    }

    if (!signature) {
      return res.status(400).json({
        error: 'Missing payment signature for verification.',
        code: 'MISSING_SIGNATURE',
      });
    }

    const signatureValid = verifyZohoWidgetSignature(
      paymentId,
      paymentsSessionId,
      signature,
      config.signingKey,
    );
    if (!signatureValid) {
      return res.status(400).json({
        error: 'Payment signature verification failed.',
        code: 'INVALID_SIGNATURE',
      });
    }

    try {
      const retrieveFn = adapters.retrievePayment ?? retrieveZohoPayment;
      const retrieved = await retrieveFn(config, paymentId);

      if (ledger && (order.providerAccountId !== config.accountId || config.env!=='sandbox')) return res.status(409).json({error:'Provider account mismatch.'});
      if (retrieved.paymentId !== paymentId) return res.status(409).json({error:'Provider payment reference mismatch.'});
      const evidence = {...retrieved};
      const applied = ledger ? await ledger.apply(orderId,evidence,config.env) : null;
      const outcome = applied ? applied.outcome : reconcileProviderPaymentStatus(order,evidence);
      if (applied) Object.assign(order,applied.order);
      else orderStore.rememberOrder(order);
      if (!outcome) return res.status(200).json(formatPublicOrderConfirmation(order));
      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          verified: false,
          code: outcome.code,
          error: outcome.message,
          paymentStatus: order.status,
          order: formatPublicOrderConfirmation(order),
        });
      }

      if (order.status === 'paid') {
        const updated=await orderStore.runExactlyOnceDownstreamSync(order, db, adapters);
        Object.assign(order,updated);
      }

      return res.status(200).json(formatPublicOrderConfirmation(order));
    } catch (error) {
      if (error instanceof ZohoPaymentsApiError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      return res.status(502).json({
        error: 'Could not confirm payment with Zoho Payments. Please refresh status or contact support with your payment ID.',
      });
    }
  }));

  // Owner-authenticated list of the signed-in user's verified orders for My Account.
  // Enforces strict owner scoping server-side and strips internal PPMS IDs & sensitive PII.
  router.get('/orders', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: 'Sign in with your Astralink account to view your orders.',
        code: 'UNAUTHENTICATED',
      });
    }

    const ownedOrders = await orderStore.listOrdersForOwner(db, caller.uid, 50);
    return res.status(200).json({
      orders: ownedOrders.filter(order => order.orderType === 'plan').map(formatAccountOrderSummary),
    });
  }));

  // Owner-authenticated read of authoritative order + downstream sync state (never fabricates status)
  router.get('/orders/:orderId', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: 'Sign in with your Astralink account to view order status.',
        code: 'UNAUTHENTICATED',
      });
    }

    const orderId = sanitizeString(req.params.orderId, 64);
    const order = await orderStore.loadOrder(db, orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order not found.', code: 'ORDER_NOT_FOUND' });
    }
    if (order.orderType !== 'plan' || !order.userId || order.userId !== caller.uid) {
      return res.status(403).json({
        error: 'You do not have permission to view this order.',
        code: 'WRONG_OWNER',
      });
    }

    return res.status(200).json({ order: formatPublicOrderConfirmation(order) });
  }));

  // Owner-authenticated retry for failed/deferred downstream syncs (Medusa, Zoho Books, PPMS)
  // Recovers a verified paid order WITHOUT charging again or duplicating synced records.
  router.post('/orders/:orderId/sync-retry', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: 'Sign in with your Astralink account to retry order synchronization.',
        code: 'UNAUTHENTICATED',
      });
    }

    const orderId = sanitizeString(req.params.orderId, 64);
    const order = await orderStore.loadOrder(db, orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order not found.', code: 'ORDER_NOT_FOUND' });
    }
    if (order.orderType !== 'plan' || !order.userId || order.userId !== caller.uid) {
      return res.status(403).json({
        error: 'You do not have permission to retry sync for this order.',
        code: 'WRONG_OWNER',
      });
    }
    if (order.status !== 'paid') {
      return res.status(409).json({
        error: 'Only server-verified paid orders can run downstream fulfillment synchronization.',
        code: 'ORDER_NOT_PAID',
      });
    }

    const updated = await orderStore.runExactlyOnceDownstreamSync(order, db, adapters);
    return res.status(200).json({
      retried: true,
      order: formatPublicOrderConfirmation(updated),
    });
  }));

  // Owner-authenticated safe cancellation of an unpaid checkout session (e.g. widget closed)
  router.post('/sessions/:orderId/cancel', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: 'Authentication is required to cancel a checkout session.',
        code: 'UNAUTHENTICATED',
      });
    }

    const orderId = sanitizeString(req.params.orderId, 64);
    const order = await orderStore.loadOrder(db, orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order session not found.', code: 'ORDER_NOT_FOUND' });
    }
    if (order.orderType !== 'plan' || !order.userId || order.userId !== caller.uid) {
      return res.status(403).json({ error: 'Forbidden.', code: 'WRONG_OWNER' });
    }
    if (order.status === 'paid' || order.status === 'refunded') {
      return res.status(409).json({
        error: 'A paid or refunded order cannot be cancelled as an unpaid session.',
        code: 'ORDER_ALREADY_SETTLED',
      });
    }

    if (ledger) {
      const cancelled = await ledger.cancel(orderId,caller.uid);
      return cancelled ? res.json({cancelled:true,order:formatPublicOrderConfirmation(cancelled)}) : res.status(409).json({error:'Order already settled.'});
    }
    order.status = 'cancelled';
    order.lastFailureReason = 'Checkout window was closed before payment completed.';
    order.updatedAt = new Date().toISOString();
    orderStore.rememberOrder(order);
    orderStore.persistOrderBestEffort(db, order);

    return res.status(200).json({
      cancelled: true,
      order: formatPublicOrderConfirmation(order),
    });
  }));

  return router;
}
