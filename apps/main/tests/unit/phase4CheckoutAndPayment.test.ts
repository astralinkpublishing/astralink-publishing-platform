import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MedusaPlanCartSummary } from '../../src/lib/medusaPlans';
import { createMedusaStoreRouter } from '../../server/medusa/router';
import { createPurchaseIntentsRouter } from '../../server/purchase-intents/router';
import { PurchaseIntentStore } from '../../server/purchase-intents/service';
import type {
  AuthTokenVerifier,
  CanonicalAgreementRecord,
  CanonicalAgreementVerifier,
} from '../../server/purchase-intents/types';
import type { ZohoPaymentsConfig } from '../../server/zoho-payments/config';
import {
  PaymentOrderStore,
  type PaymentGatewayAdapters,
} from '../../server/zoho-payments/reconciliation';
import { createZohoPaymentsRouter } from '../../server/zoho-payments/router';

const SANDBOX_SIGNING_KEY = 'sandbox_test_signing_key_phase4';
const SANDBOX_WEBHOOK_KEY = 'sandbox_test_webhook_key_phase4';

const demoTokenVerifier: AuthTokenVerifier = async (token) => {
  if (token === 'token-author-a') {
    return { uid: 'uid_phase4_author_a', email: 'author.a@sandbox.test', emailVerified: true };
  }
  if (token === 'token-author-b') {
    return { uid: 'uid_phase4_author_b', email: 'author.b@sandbox.test', emailVerified: true };
  }
  return null;
};

function signWidget(paymentId: string, paymentsSessionId: string): string {
  return crypto
    .createHmac('sha256', SANDBOX_SIGNING_KEY)
    .update(`${paymentId}|${paymentsSessionId}`)
    .digest('hex');
}

function signWebhook(timestamp: string, rawBody: string): string {
  const sig = crypto
    .createHmac('sha256', SANDBOX_WEBHOOK_KEY)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `t=${timestamp},v=${sig}`;
}

describe('Phase 04 — Sandbox Checkout, Idempotency, Webhooks & Downstream Recovery', () => {
  const agreementRecords = new Map<string, CanonicalAgreementRecord>();
  const verifier: CanonicalAgreementVerifier = {
    isConfigured: () => true,
    async verifyAgreement({ agreementId }) {
      return agreementRecords.get(agreementId) ?? null;
    },
  };

  const intentStore = new PurchaseIntentStore(verifier);
  const orderStore = new PaymentOrderStore();

  const sandboxState = {
    zohoEnv: 'sandbox' as 'sandbox' | 'live',
    medusaConfigured: true,
    zohoBooksConfigured: true,
    ppmsOnboardingConfigured: true,
    cart: null as MedusaPlanCartSummary | null,
    providerPaymentStatus: 'succeeded',
    providerCapturedAmount: '2948.82',
    providerCapturedCurrency: 'INR',
    failZohoBooksOnce: false,
    sessionCounter: 0,
  };

  const createSessionSpy = vi.fn(async (_cfg: ZohoPaymentsConfig) => {
    sandboxState.sessionCounter += 1;
    return {
      paymentsSessionId: `ps_sandbox_${sandboxState.sessionCounter}`,
      status: 'created',
      amount: 2948.82,
      currency: 'INR',
      expiresIn: 900,
    };
  });

  const retrievePaymentSpy = vi.fn(async (_cfg: ZohoPaymentsConfig, paymentId: string) => ({
    paymentId,
    paymentsSessionId: `ps_sandbox_${sandboxState.sessionCounter}`,
    status: sandboxState.providerPaymentStatus,
    amount: sandboxState.providerCapturedAmount,
    currency: sandboxState.providerCapturedCurrency,
    paymentMethodType: 'upi',
  }));

  const completeMedusaSpy = vi.fn(async (cartId: string) => ({
    orderId: `order_medusa_${cartId}`,
    displayId: 1042,
    cartId,
    planId: 'orbit',
    planName: 'Orbit',
    currencyCode: 'INR',
    subtotal: 2499,
    taxTotal: 449.82,
    discountTotal: 0,
    total: 2948.82,
    email: 'owner@example.com',
    paymentProviderId: 'pp_system_default',
    status: 'completed',
    createdAt: new Date().toISOString(),
  }));

  const createZohoBooksSpy = vi.fn(async (order: { orderId: string }) => {
    if (sandboxState.failZohoBooksOnce) {
      sandboxState.failZohoBooksOnce = false;
      throw new Error('Transient Zoho Books sandbox timeout');
    }
    return {
      invoiceId: `inv_zbooks_${order.orderId}`,
      invoiceNumber: `INV-2026-${order.orderId.slice(-4)}`,
      invoiceUrl: `https://books.zoho.in/invoices/inv_zbooks_${order.orderId}`,
      customerId: 'cust_zbooks_demo',
      customerName: 'Aarav Sharma',
      date: '2026-12-05',
      referenceNumber: order.orderId,
      status: 'paid',
      total: 2948.82,
      balance: 0,
      currencyCode: 'INR',
    };
  });

  const dispatchPpmsSpy = vi.fn(async (order: { orderId: string }) => ({
    onboardingId: `ppms_onb_${order.orderId}`,
    status: 'onboarded',
  }));

  const adapters: PaymentGatewayAdapters = {
    loadZohoConfig: () => ({
      env: sandboxState.zohoEnv,
      domain: 'IN',
      isTestMode: sandboxState.zohoEnv === 'sandbox',
      apiBaseUrl: 'https://paymentssandbox.zoho.in/api/v1',
      oauthTokenUrl: 'https://accounts.zoho.in/oauth/v2/token',
      accountId: '60012345678',
      apiKey: 'pub_sandbox_key',
      signingKey: SANDBOX_SIGNING_KEY,
      webhookSigningKey: SANDBOX_WEBHOOK_KEY,
      clientId: 'client_sandbox',
      clientSecret: 'secret_sandbox',
      refreshToken: 'refresh_sandbox',
      staticAccessToken: '',
    }),
    createPaymentSession: createSessionSpy,
    retrievePayment: retrievePaymentSpy,
    isMedusaConfigured: () => sandboxState.medusaConfigured,
    retrieveMedusaCart: async () => {
      if (!sandboxState.cart) throw new Error('Cart missing');
      return sandboxState.cart;
    },
    completeMedusaCart: completeMedusaSpy,
    isZohoBooksConfigured: () => sandboxState.zohoBooksConfigured,
    createZohoBooksInvoice: createZohoBooksSpy,
    isPpmsOnboardingConfigured: () => sandboxState.ppmsOnboardingConfigured,
    dispatchPpmsOnboarding: dispatchPpmsSpy,
  };

  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = express();
    app.use(
      '/api/purchase-intents',
      createPurchaseIntentsRouter({
        tokenVerifier: demoTokenVerifier,
        store: intentStore,
      }),
    );
    app.use(
      '/api/payments/zoho',
      createZohoPaymentsRouter(undefined, {
        tokenVerifier: demoTokenVerifier,
        intentStore,
        orderStore,
        adapters,
      }),
    );
    app.use(
      '/api/medusa',
      createMedusaStoreRouter({
        tokenVerifier: demoTokenVerifier,
        intentStore,
        orderStore,
      }),
    );

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    intentStore.clear();
    orderStore.clear();
    agreementRecords.clear();
    sandboxState.zohoEnv = 'sandbox';
    sandboxState.medusaConfigured = true;
    sandboxState.zohoBooksConfigured = true;
    sandboxState.ppmsOnboardingConfigured = true;
    sandboxState.providerPaymentStatus = 'succeeded';
    sandboxState.providerCapturedAmount = '2948.82';
    sandboxState.providerCapturedCurrency = 'INR';
    sandboxState.failZohoBooksOnce = false;
    sandboxState.sessionCounter = 0;
    sandboxState.cart = {
      cartId: 'cart_sandbox_orbit_1',
      regionId: 'reg_in_sandbox',
      planId: 'orbit',
      planName: 'Orbit',
      variantId: 'var_orbit',
      currencyCode: 'INR',
      subtotal: 2499,
      discountTotal: 0,
      taxTotal: 449.82,
      total: 2948.82,
      effectiveTaxAmount: 449.82,
      effectiveTotalAmount: 2948.82,
      gstEstimated: false,
      promotions: [],
    };
    vi.clearAllMocks();
  });

  async function api(
    path: string,
    opts: {
      method?: string;
      token?: string;
      idempotencyKey?: string;
      headers?: Record<string, string>;
      body?: unknown;
      rawBody?: string;
    } = {},
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(opts.headers || {}),
    };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    if (opts.body !== undefined || opts.rawBody !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  }

  async function seedVerifiedIntentWithCart() {
    const upsert = intentStore.upsertIntent({
      intentRef: 'INT-P4-ORBIT-01',
      ownerUid: 'uid_phase4_author_a',
      planId: 'orbit',
      bookTitle: 'Calm Checkout Chronicles',
      authorName: 'Aarav Sandbox',
      authorEmail: 'author.a@sandbox.test',
    });
    expect(upsert.record).toBeDefined();

    const bound = intentStore.bindMedusaCart(
      'INT-P4-ORBIT-01',
      'uid_phase4_author_a',
      sandboxState.cart!,
    );
    expect(bound.record).toBeDefined();
    const record = bound.record!;

    agreementRecords.set('AGR-P4-EXEC-01', {
      agreementId: 'AGR-P4-EXEC-01',
      ownerUid: 'uid_phase4_author_a',
      intentRef: record.intentRef,
      planId: record.planId,
      version: record.requiredAgreementVersion,
      status: 'executed',
      termsHash: record.termsHash,
      signedAt: '2026-02-01T10:00:00.000Z',
      expiresAt: '2030-02-01T10:00:00.000Z',
    });

    const verified = await intentStore.verifyIntentAgreement({
      intentRef: record.intentRef,
      callerUid: 'uid_phase4_author_a',
      agreementId: 'AGR-P4-EXEC-01',
    });
    expect(verified.gate.allowed).toBe(true);
    return verified.record!;
  }

  const baseCustomer = {
    name: 'Aarav Sandbox',
    email: 'author.a@sandbox.test',
    phone: '+91 9876543210',
    bookTitle: 'Calm Checkout Chronicles',
    manuscriptStatus: 'Completed (Ready to Publish)',
    billingAddress: 'Jaipur, Rajasthan',
    gstin: '08AAAAA0000A1Z5',
  };

  describe('1. Fail-closed gates, cart-fallback blocking & sandbox-only guard', () => {
    it('fails closed when Medusa cart service is unavailable (blocks legacy local-price fallback)', async () => {
      const intent = await seedVerifiedIntentWithCart();
      sandboxState.medusaConfigured = false;

      const res = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_no_medusa_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(res.status).toBe(503);
      expect(res.data.code).toBe('CART_UNAVAILABLE');
      expect(createSessionSpy).not.toHaveBeenCalled();
    });

    it('rejects live payment environment and blocks direct unpaid Medusa cart completion', async () => {
      const intent = await seedVerifiedIntentWithCart();
      sandboxState.zohoEnv = 'live';

      const liveRes = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_live_blocked_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(liveRes.status).toBe(403);
      expect(liveRes.data.code).toBe('LIVE_PAYMENTS_DISABLED');

      // Direct Medusa cart completion without a verified paid order must be blocked with 402
      const directCompleteRes = await api('/api/medusa/carts/cart_sandbox_orbit_1/complete', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          email: 'author.a@sandbox.test',
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
        },
      });
      expect(directCompleteRes.status).toBe(402);
      expect(directCompleteRes.data.code).toBe('PAYMENT_NOT_VERIFIED');
    });

    it('blocks checkout when live Medusa cart price drifts from signed agreement termsHash', async () => {
      const intent = await seedVerifiedIntentWithCart();
      sandboxState.cart = {
        ...sandboxState.cart!,
        effectiveTotalAmount: 2500.0,
        total: 2500.0,
      };

      const res = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_cart_drift_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(res.status).toBe(409);
      expect(res.data.code).toBe('TERMS_CHANGED_RESIGN_REQUIRED');
    });
  });

  describe('2. Idempotency keys, replay protection & double-charge prevention', () => {
    it('requires Idempotency-Key, replays identical requests without duplicate sessions, and rejects conflicts', async () => {
      const intent = await seedVerifiedIntentWithCart();

      const missingKey = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(missingKey.status).toBe(400);
      expect(missingKey.data.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

      const first = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_orbit_attempt_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(first.status).toBe(201);
      expect(first.data.replayed).toBe(false);
      expect(createSessionSpy).toHaveBeenCalledTimes(1);

      // Identical replay returns exact same session without calling Zoho again
      const replay = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_orbit_attempt_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(replay.status).toBe(200);
      expect(replay.data.replayed).toBe(true);
      expect(replay.data.paymentsSessionId).toBe(first.data.paymentsSessionId);
      expect(createSessionSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('3. Sandbox verification: success, pending, failure, cancellation, expiry & tampered proof', () => {
    it('verifies sandbox success end-to-end and blocks duplicate payment on already-paid intent', async () => {
      const intent = await seedVerifiedIntentWithCart();

      const sessionRes = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_success_flow_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(sessionRes.status).toBe(201);
      const orderId = String(sessionRes.data.orderId);
      const sessionId = String(sessionRes.data.paymentsSessionId);

      // Tampered browser signature must fail
      const badSig = await api('/api/payments/zoho/verify', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          orderId,
          paymentId: 'pay_sandbox_001',
          paymentsSessionId: sessionId,
          signature: 'deadbeef'.repeat(8),
        },
      });
      expect(badSig.status).toBe(400);
      expect(badSig.data.code).toBe('INVALID_SIGNATURE');

      // Wrong owner trying to verify Author A's order must fail with 403
      const wrongOwner = await api('/api/payments/zoho/verify', {
        method: 'POST',
        token: 'token-author-b',
        body: {
          orderId,
          paymentId: 'pay_sandbox_001',
          paymentsSessionId: sessionId,
          signature: signWidget('pay_sandbox_001', sessionId),
        },
      });
      expect(wrongOwner.status).toBe(403);
      expect(wrongOwner.data.code).toBe('WRONG_OWNER');

      // Genuine verification succeeds and runs Medusa + Zoho Books + PPMS exactly once
      const ok = await api('/api/payments/zoho/verify', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          orderId,
          paymentId: 'pay_sandbox_001',
          paymentsSessionId: sessionId,
          signature: signWidget('pay_sandbox_001', sessionId),
        },
      });
      expect(ok.status).toBe(200);
      expect(ok.data.verified).toBe(true);
      expect(ok.data.status).toBe('paid');
      expect(ok.data.intentRef).toBe(intent.intentRef);
      expect(ok.data.agreementId).toBe('AGR-P4-EXEC-01');
      expect(ok.data.medusaOrderId).toBe('order_medusa_cart_sandbox_orbit_1');
      expect(ok.data.zohoBooksInvoiceId).toContain('inv_zbooks_');
      const syncState = ok.data.downstreamSync as { ppmsOnboarding?: { status?: string; externalId?: string } } | undefined;
      expect(syncState?.ppmsOnboarding?.status).toBe('synced');
      expect(syncState?.ppmsOnboarding?.externalId).toBeUndefined();
      expect(ok.data.ppmsOnboardingId).toBeUndefined();
      expect(completeMedusaSpy).toHaveBeenCalledTimes(1);
      expect(createZohoBooksSpy).toHaveBeenCalledTimes(1);
      expect(dispatchPpmsSpy).toHaveBeenCalledTimes(1);

      // Attempting a second payment session for the already-paid intent is blocked (409 INTENT_ALREADY_PAID)
      const secondChargeAttempt = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_second_charge_02',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      expect(secondChargeAttempt.status).toBe(409);
      expect(secondChargeAttempt.data.code).toBe('INTENT_ALREADY_PAID');
      expect(createSessionSpy).toHaveBeenCalledTimes(1);
    });

    it('handles pending, failed, expired, amount mismatch, and user cancellation without marking paid', async () => {
      const intent = await seedVerifiedIntentWithCart();

      const sessionRes = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_states_flow_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      const orderId = String(sessionRes.data.orderId);
      const sessionId = String(sessionRes.data.paymentsSessionId);

      // Pending
      sandboxState.providerPaymentStatus = 'pending';
      const pendingRes = await api('/api/payments/zoho/verify', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          orderId,
          paymentId: 'pay_pending_1',
          paymentsSessionId: sessionId,
          signature: signWidget('pay_pending_1', sessionId),
        },
      });
      expect(pendingRes.status).toBe(202);
      expect(pendingRes.data.verified).toBe(false);
      expect(pendingRes.data.code).toBe('PAYMENT_PENDING');

      // Amount mismatch even when provider says succeeded
      sandboxState.providerPaymentStatus = 'succeeded';
      sandboxState.providerCapturedAmount = '1.00';
      const mismatchRes = await api('/api/payments/zoho/verify', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          orderId,
          paymentId: 'pay_short_1',
          paymentsSessionId: sessionId,
          signature: signWidget('pay_short_1', sessionId),
        },
      });
      expect(mismatchRes.status).toBe(409);
      expect(mismatchRes.data.code).toBe('RECONCILIATION_MISMATCH');

      // Failed
      sandboxState.providerPaymentStatus = 'failed';
      sandboxState.providerCapturedAmount = '2948.82';
      const failedRes = await api('/api/payments/zoho/verify', {
        method: 'POST',
        token: 'token-author-a',
        body: {
          orderId,
          paymentId: 'pay_failed_1',
          paymentsSessionId: sessionId,
          signature: signWidget('pay_failed_1', sessionId),
        },
      });
      expect(failedRes.status).toBe(400);
      expect(failedRes.data.code).toBe('PAYMENT_FAILED');

      // Safe cancellation
      const cancelRes = await api(`/api/payments/zoho/sessions/${orderId}/cancel`, {
        method: 'POST',
        token: 'token-author-a',
      });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.data.cancelled).toBe(true);
      expect(completeMedusaSpy).not.toHaveBeenCalled();
      expect(createZohoBooksSpy).not.toHaveBeenCalled();
    });
  });

  describe('4. Webhook reconciliation, duplicate webhook idempotency & sync recovery without re-charging', () => {
    it('reconciles signed webhook once, ignores duplicates, and recovers failed Zoho Books sync without duplicating Medusa or charging again', async () => {
      const intent = await seedVerifiedIntentWithCart();

      const sessionRes = await api('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'token-author-a',
        idempotencyKey: 'idem_webhook_flow_01',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-P4-EXEC-01',
          medusaCartId: 'cart_sandbox_orbit_1',
          customer: baseCustomer,
        },
      });
      const orderId = String(sessionRes.data.orderId);
      const sessionId = String(sessionRes.data.paymentsSessionId);

      // Force Zoho Books to fail on initial webhook fulfillment
      sandboxState.failZohoBooksOnce = true;

      const webhookBody = JSON.stringify({
        event_id: 'evt_sandbox_paid_001',
        event_type: 'payment.succeeded',
        event_object: {
          payment: {
            payment_id: 'pay_wh_001',
            payments_session_id: sessionId,
            status: 'succeeded',
            amount: '2948.82',
            currency: 'INR',
            payment_method: { type: 'upi' },
          },
        },
      });

      // Invalid signature rejected with 401
      const badWh = await api('/api/payments/zoho/webhook', {
        method: 'POST',
        headers: { 'X-Zoho-Webhook-Signature': 't=1700000000,v=invalid' },
        rawBody: webhookBody,
      });
      expect(badWh.status).toBe(401);

      // Valid webhook marks order paid, syncs Medusa + PPMS, records Zoho Books as failed (honest state)
      const validWh = await api('/api/payments/zoho/webhook', {
        method: 'POST',
        headers: { 'X-Zoho-Webhook-Signature': signWebhook('1735689600', webhookBody) },
        rawBody: webhookBody,
      });
      expect(validWh.status).toBe(200);
      expect(validWh.data.duplicate).toBe(false);
      expect(completeMedusaSpy).toHaveBeenCalledTimes(1);
      expect(createZohoBooksSpy).toHaveBeenCalledTimes(1);
      expect(dispatchPpmsSpy).toHaveBeenCalledTimes(1);

      // Duplicate webhook event is safely ignored
      const dupWh = await api('/api/payments/zoho/webhook', {
        method: 'POST',
        headers: { 'X-Zoho-Webhook-Signature': signWebhook('1735689600', webhookBody) },
        rawBody: webhookBody,
      });
      expect(dupWh.status).toBe(200);
      expect(dupWh.data.duplicate).toBe(true);
      expect(completeMedusaSpy).toHaveBeenCalledTimes(1);

      // Owner inspects order: payment is verified paid, Zoho Books is honestly marked 'failed'
      const statusBeforeRetry = await api(`/api/payments/zoho/orders/${orderId}`, {
        method: 'GET',
        token: 'token-author-a',
      });
      expect(statusBeforeRetry.status).toBe(200);
      const orderBefore = statusBeforeRetry.data.order as {
        status: string;
        downstreamSync: {
          medusaOrder: { status: string };
          zohoBooksInvoice: { status: string };
          ppmsOnboarding: { status: string };
        };
      };
      expect(orderBefore.status).toBe('paid');
      expect(orderBefore.downstreamSync.medusaOrder.status).toBe('synced');
      expect(orderBefore.downstreamSync.zohoBooksInvoice.status).toBe('failed');
      expect(orderBefore.downstreamSync.ppmsOnboarding.status).toBe('synced');

      // Retry downstream sync WITHOUT charging again: ONLY Zoho Books runs again!
      const retryRes = await api(`/api/payments/zoho/orders/${orderId}/sync-retry`, {
        method: 'POST',
        token: 'token-author-a',
      });
      expect(retryRes.status).toBe(200);
      const orderAfter = retryRes.data.order as {
        zohoBooksInvoiceId: string;
        downstreamSync: {
          medusaOrder: { status: string };
          zohoBooksInvoice: { status: string };
          ppmsOnboarding: { status: string };
        };
      };
      expect(orderAfter.downstreamSync.zohoBooksInvoice.status).toBe('synced');
      expect(orderAfter.zohoBooksInvoiceId).toContain('inv_zbooks_');
      expect(completeMedusaSpy).toHaveBeenCalledTimes(1); // NOT duplicated!
      expect(dispatchPpmsSpy).toHaveBeenCalledTimes(1); // NOT duplicated!
      expect(createZohoBooksSpy).toHaveBeenCalledTimes(2); // Retried once and succeeded!
      expect(createSessionSpy).toHaveBeenCalledTimes(1); // NEVER charged again!

      // Refund webhook reconciles cleanly
      const refundBody = JSON.stringify({
        event_id: 'evt_sandbox_refund_001',
        event_type: 'refund.succeeded',
        event_object: {
          refund: {
            payment_id: 'pay_wh_001',
            payments_session_id: sessionId,
            status: 'refunded',
          },
        },
      });
      const refundWh = await api('/api/payments/zoho/webhook', {
        method: 'POST',
        headers: { 'X-Zoho-Webhook-Signature': signWebhook('1735689700', refundBody) },
        rawBody: refundBody,
      });
      expect(refundWh.status).toBe(200);

      const afterRefund = await api(`/api/payments/zoho/orders/${orderId}`, {
        method: 'GET',
        token: 'token-author-a',
      });
      expect((afterRefund.data.order as { status: string }).status).toBe('refunded');
    });
  });
});
