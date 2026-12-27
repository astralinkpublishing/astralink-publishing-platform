import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App as FirebaseAdminApp } from 'firebase-admin/app';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import type { MedusaPlanCartSummary } from '../../src/lib/medusaPlans';
import {
  createInitialSafeDraft,
  validatePurchaseStep,
} from '../../src/lib/publishOnboarding';
import { appOrigin, isMovedPage, pagePaths } from '../../src/lib/splitNavigation';
import { createPurchaseIntentsRouter } from '../../server/purchase-intents/router';
import { PurchaseIntentStore } from '../../server/purchase-intents/service';
import type {
  AuthTokenVerifier,
  CanonicalAgreementRecord,
  CanonicalAgreementVerifier,
} from '../../server/purchase-intents/types';
import { createZohoBooksRouter } from '../../server/zoho-books/router';
import type { ZohoPaymentsConfig } from '../../server/zoho-payments/config';
import {
  PaymentOrderStore,
  type PaymentGatewayAdapters,
} from '../../server/zoho-payments/reconciliation';
import { createZohoPaymentsRouter } from '../../server/zoho-payments/router';

const SANDBOX_SIGNING_KEY = 'phase5_sandbox_widget_key';
const SANDBOX_WEBHOOK_KEY = 'phase5_sandbox_webhook_key';

function signWidget(paymentId: string, sessionId: string): string {
  return crypto
    .createHmac('sha256', SANDBOX_SIGNING_KEY)
    .update(`${paymentId}|${sessionId}`)
    .digest('hex');
}

function signWebhook(rawBody: string): string {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sig = crypto
    .createHmac('sha256', SANDBOX_WEBHOOK_KEY)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `t=${timestamp},v=${sig}`;
}

const demoTokens: Record<string, { uid: string; email: string }> = {
  'token-author-a': { uid: 'author-a-uid', email: 'author.a@example.com' },
  'token-author-b': { uid: 'author-b-uid', email: 'author.b@example.com' },
};

const demoVerifier: AuthTokenVerifier = async (token) => demoTokens[token] ?? null;

const demoBooksTokenVerifier = async (token: string): Promise<DecodedIdToken | null> => {
  const user = demoTokens[token];
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    email_verified: true,
    aud: 'demo',
    auth_time: 1,
    exp: 9999999999,
    firebase: { identities: {}, sign_in_provider: 'password' },
    iat: 1,
    iss: 'demo',
    sub: user.uid,
  };
};

describe('Phase 05 — My Account, Authorization, Privacy & End-to-End Release Verification', () => {
  const agreementRecords = new Map<string, CanonicalAgreementRecord>();
  const agreementVerifier: CanonicalAgreementVerifier = {
    isConfigured: () => true,
    async verifyAgreement({ agreementId }) {
      return agreementRecords.get(agreementId) ?? null;
    },
  };

  const intentStore = new PurchaseIntentStore(agreementVerifier);
  const orderStore = new PaymentOrderStore();

  const sandboxState = {
    sessionSeq: 0,
    providerStatus: 'succeeded',
    providerAmount: 2948.82,
    failZohoBooksOnce: false,
    cartsById: new Map<string, MedusaPlanCartSummary>(),
  };

  const completeMedusaSpy = vi.fn(async (cartId: string) => ({
    orderId: `order_medusa_${cartId}`,
    displayId: 2048,
    cartId,
    planId: 'orbit',
    planName: 'Orbit',
    currencyCode: 'INR',
    subtotal: 2499,
    taxTotal: 449.82,
    discountTotal: 0,
    total: 2948.82,
    email: 'author.a@example.com',
    paymentProviderId: 'pp_system_default',
    status: 'completed',
    createdAt: new Date().toISOString(),
  }));

  const createZohoBooksSpy = vi.fn(async (order: { orderId: string; customerName: string }) => {
    if (sandboxState.failZohoBooksOnce) {
      sandboxState.failZohoBooksOnce = false;
      throw new Error('Transient Zoho Books outage');
    }
    return {
      invoiceId: `inv_zb_${order.orderId}`,
      invoiceNumber: `INV-2026-${order.orderId.slice(-4)}`,
      invoiceUrl: `https://books.zoho.in/invoices/inv_zb_${order.orderId}`,
      customerId: 'zb_internal_cust_999',
      customerName: order.customerName,
      date: '2026-12-05',
      referenceNumber: order.orderId,
      status: 'paid',
      total: 2948.82,
      balance: 0,
      currencyCode: 'INR',
    };
  });

  const dispatchPpmsSpy = vi.fn(async (order: { orderId: string }) => ({
    onboardingId: `PPMS-SECRET-INTERNAL-${order.orderId}`,
    status: 'onboarded',
  }));

  const adapters: PaymentGatewayAdapters = {
    loadZohoConfig: (): ZohoPaymentsConfig => ({
      env: 'sandbox',
      domain: 'IN',
      isTestMode: true,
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
    createPaymentSession: async () => {
      sandboxState.sessionSeq += 1;
      return {
        paymentsSessionId: `ps_p5_${sandboxState.sessionSeq}`,
        amount: 2948.82,
        currency: 'INR',
        description: 'Orbit Plan',
        status: 'created',
      };
    },
    retrievePayment: async (_cfg, paymentId) => ({
      paymentId,
      paymentsSessionId: `ps_p5_${sandboxState.sessionSeq}`,
      status: sandboxState.providerStatus,
      amount: sandboxState.providerAmount.toFixed(2),
      currency: 'INR',
      paymentMethodType: 'upi',
    }),
    isMedusaConfigured: () => true,
    retrieveMedusaCart: async (cartId) => {
      const cart = sandboxState.cartsById.get(cartId);
      if (!cart) throw new Error('Cart not found');
      return cart;
    },
    completeMedusaCart: completeMedusaSpy,
    isZohoBooksConfigured: () => true,
    createZohoBooksInvoice: createZohoBooksSpy,
    isPpmsOnboardingConfigured: () => true,
    dispatchPpmsOnboarding: dispatchPpmsSpy,
  };

  let server: http.Server;
  let baseUrl = '';
  const prevBooksEnv = {
    org: process.env.ZOHO_BOOKS_ORG_ID,
    token: process.env.ZOHO_BOOKS_ACCESS_TOKEN,
  };

  beforeAll(async () => {
    process.env.ZOHO_BOOKS_ORG_ID = 'org_sandbox_test';
    process.env.ZOHO_BOOKS_ACCESS_TOKEN = 'static_sandbox_token';

    const app = express();
    app.use(
      '/api/purchase-intents',
      createPurchaseIntentsRouter({
        tokenVerifier: demoVerifier,
        store: intentStore,
      }),
    );
    app.use(
      '/api/payments/zoho',
      createZohoPaymentsRouter(undefined, {
        tokenVerifier: demoVerifier,
        intentStore,
        orderStore,
        adapters,
      }),
    );
    app.use(
      '/api/zoho-books',
      createZohoBooksRouter({} as FirebaseAdminApp, undefined, {
        orderStore,
        tokenVerifier: demoBooksTokenVerifier,
      }),
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    process.env.ZOHO_BOOKS_ORG_ID = prevBooksEnv.org;
    process.env.ZOHO_BOOKS_ACCESS_TOKEN = prevBooksEnv.token;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    intentStore.clear();
    orderStore.clear();
    agreementRecords.clear();
    sandboxState.sessionSeq = 0;
    sandboxState.providerStatus = 'succeeded';
    sandboxState.providerAmount = 2948.82;
    sandboxState.failZohoBooksOnce = false;
    sandboxState.cartsById.clear();
    completeMedusaSpy.mockClear();
    createZohoBooksSpy.mockClear();
    dispatchPpmsSpy.mockClear();
  });

  async function api(
    routePath: string,
    opts: {
      method?: string;
      token?: string;
      idempotencyKey?: string;
      body?: unknown;
      rawBody?: string;
      extraHeaders?: Record<string, string>;
    } = {},
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(opts.extraHeaders || {}),
    };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    if (opts.body !== undefined || opts.rawBody !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${routePath}`, {
      method: opts.method || 'GET',
      headers,
      body:
        opts.rawBody !== undefined
          ? opts.rawBody
          : opts.body !== undefined
            ? JSON.stringify(opts.body)
            : undefined,
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  }

  async function seedExecutedIntentAndCart(params: {
    intentRef: string;
    ownerUid: string;
    authorName: string;
    authorEmail: string;
    bookTitle: string;
    cartId: string;
    agreementId: string;
  }) {
    const orbitPlan = PUBLISHING_PLANS.find((p) => p.id === 'orbit')!;
    const cart: MedusaPlanCartSummary = {
      cartId: params.cartId,
      regionId: 'reg_in',
      currencyCode: 'INR',
      planId: 'orbit',
      planName: orbitPlan.name,
      variantId: 'var_orbit',
      subtotal: 2499,
      taxTotal: 449.82,
      discountTotal: 0,
      total: 2948.82,
      gstEstimated: false,
      effectiveTaxAmount: 449.82,
      effectiveTotalAmount: 2948.82,
      promotions: [],
    };
    sandboxState.cartsById.set(params.cartId, cart);

    const upsert = intentStore.upsertIntent({
      intentRef: params.intentRef,
      ownerUid: params.ownerUid,
      planId: 'orbit',
      bookTitle: params.bookTitle,
      authorName: params.authorName,
      authorEmail: params.authorEmail,
    });
    expect(upsert.record).toBeDefined();

    const bound = intentStore.bindMedusaCart(params.intentRef, params.ownerUid, cart);
    expect(bound.record).toBeDefined();
    const record = bound.record!;

    agreementRecords.set(params.agreementId, {
      agreementId: params.agreementId,
      ownerUid: params.ownerUid,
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
      callerUid: params.ownerUid,
      agreementId: params.agreementId,
    });
    expect(verified.gate.allowed).toBe(true);
    return verified.record!;
  }

  it('enforces end-to-end onboarding validation, agreement/price gates, verified checkout, and My Account listing', async () => {
    // 1. Plans catalog and book brief step validation
    const orbitPlan = PUBLISHING_PLANS.find((p) => p.id === 'orbit');
    expect(orbitPlan?.priceNumeric).toBe(2499);

    const draft = createInitialSafeDraft('orbit', 'author-a-uid');
    const briefCheck = validatePurchaseStep('brief', draft, PUBLISHING_PLANS);
    expect(briefCheck.valid).toBe(false);
    expect(Object.keys(briefCheck.errors).length).toBeGreaterThan(0);

    // 2. Unauthenticated My Account orders request is rejected (401)
    const unauthOrders = await api('/api/payments/zoho/orders');
    expect(unauthOrders.status).toBe(401);

    // 3. Seed executed intent + canonical cart for Author A
    const intentA = await seedExecutedIntentAndCart({
      intentRef: 'INT-P5-E2E-01',
      ownerUid: 'author-a-uid',
      authorName: 'Aarav Sharma',
      authorEmail: 'author.a@example.com',
      bookTitle: 'The Celestial Manuscript',
      cartId: 'cart_p5_a1',
      agreementId: 'AGR-P5-A001',
    });

    // 4. Client price tampering is rejected before payment
    const tampered = await api('/api/payments/zoho/sessions', {
      method: 'POST',
      token: 'token-author-a',
      idempotencyKey: 'idem_p5_tamper_01',
      body: {
        itemType: 'plan',
        planId: 'orbit',
        intentRef: intentA.intentRef,
        agreementId: 'AGR-P5-A001',
        medusaCartId: 'cart_p5_a1',
        totalAmount: 1, // tampered!
        customer: {
          name: 'Aarav Sharma',
          email: 'author.a@example.com',
          phone: '+919876543210',
          bookTitle: 'The Celestial Manuscript',
          manuscriptStatus: 'Ready',
        },
      },
    });
    expect(tampered.status).toBe(400);

    // 5. Legitimate session creation + payment verification
    const session = await api('/api/payments/zoho/sessions', {
      method: 'POST',
      token: 'token-author-a',
      idempotencyKey: 'idem_p5_valid_01',
      body: {
        itemType: 'plan',
        planId: 'orbit',
        intentRef: intentA.intentRef,
        agreementId: 'AGR-P5-A001',
        medusaCartId: 'cart_p5_a1',
        customer: {
          name: 'Aarav Sharma',
          email: 'author.a@example.com',
          phone: '+919876543210',
          billingAddress: '221B Private Street, Jaipur',
          gstin: '08ABCDE1234F1Z5',
          message: 'Private internal note',
          bookTitle: 'The Celestial Manuscript',
          manuscriptStatus: 'Ready',
        },
      },
    });
    expect(session.status).toBe(201);

    const verified = await api('/api/payments/zoho/verify', {
      method: 'POST',
      token: 'token-author-a',
      body: {
        orderId: session.data.orderId,
        paymentId: 'pay_p5_a01',
        paymentsSessionId: session.data.paymentsSessionId,
        signature: signWidget('pay_p5_a01', session.data.paymentsSessionId),
      },
    });
    expect(verified.status).toBe(200);
    expect(verified.data.verified).toBe(true);
    expect(verified.data.invoiceReady).toBe(true);

    // 6. Duplicate payment attempt is blocked (409 INTENT_ALREADY_PAID)
    const dupPay = await api('/api/payments/zoho/sessions', {
      method: 'POST',
      token: 'token-author-a',
      idempotencyKey: 'idem_p5_dup_02',
      body: {
        itemType: 'plan',
        planId: 'orbit',
        intentRef: intentA.intentRef,
        agreementId: 'AGR-P5-A001',
        medusaCartId: 'cart_p5_a1',
        customer: {
          name: 'Aarav Sharma',
          email: 'author.a@example.com',
          phone: '+919876543210',
          bookTitle: 'The Celestial Manuscript',
          manuscriptStatus: 'Ready',
        },
      },
    });
    expect(dupPay.status).toBe(409);
    expect(dupPay.data.code).toBe('INTENT_ALREADY_PAID');

    // 7. My Account listing returns verified order and strips sensitive PII & internal PPMS IDs
    const myOrders = await api('/api/payments/zoho/orders', { token: 'token-author-a' });
    expect(myOrders.status).toBe(200);
    expect(myOrders.data.orders).toHaveLength(1);
    const listed = myOrders.data.orders[0];
    expect(listed.orderId).toBe(session.data.orderId);
    expect(listed.status).toBe('paid');
    expect(listed.verified).toBe(true);
    expect(listed.invoiceReady).toBe(true);
    expect(listed.agreementId).toBe('AGR-P5-A001');
    expect(listed.downstreamSync.ppmsOnboarding.status).toBe('synced');

    // Privacy & internal ID leakage checks
    expect(listed.ppmsOnboardingId).toBeUndefined();
    expect(listed.downstreamSync.ppmsOnboarding.externalId).toBeUndefined();
    expect(listed.zohoBooksCustomerId).toBeUndefined();
    expect(listed.customerPhone).toBeUndefined();
    expect(listed.billingAddress).toBeUndefined();
    expect(listed.gstin).toBeUndefined();
    expect(listed.message).toBeUndefined();
    expect(listed.termsHash).toBeUndefined();
    expect(listed.idempotencyKey).toBeUndefined();
    expect(JSON.stringify(listed)).not.toContain('PPMS-SECRET-INTERNAL');
    expect(JSON.stringify(listed)).not.toContain('zb_internal_cust_999');
    expect(JSON.stringify(listed)).not.toContain('221B Private Street');
  });

  it('strictly isolates User A and User B orders and blocks cross-owner order, sync-retry, cancel, and invoice PDF access', async () => {
    const intentA = await seedExecutedIntentAndCart({
      intentRef: 'INT-P5-ISO-A',
      ownerUid: 'author-a-uid',
      authorName: 'Author A',
      authorEmail: 'author.a@example.com',
      bookTitle: 'Book A',
      cartId: 'cart_iso_a',
      agreementId: 'AGR-ISO-A',
    });

    const sessA = await api('/api/payments/zoho/sessions', {
      method: 'POST',
      token: 'token-author-a',
      idempotencyKey: 'idem_iso_a_01',
      body: {
        itemType: 'plan',
        planId: 'orbit',
        intentRef: intentA.intentRef,
        agreementId: 'AGR-ISO-A',
        medusaCartId: 'cart_iso_a',
        customer: {
          name: 'Author A',
          email: 'author.a@example.com',
          phone: '+919876543210',
          bookTitle: 'Book A',
          manuscriptStatus: 'Ready',
        },
      },
    });
    const verifyA = await api('/api/payments/zoho/verify', {
      method: 'POST',
      token: 'token-author-a',
      body: {
        orderId: sessA.data.orderId,
        paymentId: 'pay_iso_a',
        paymentsSessionId: sessA.data.paymentsSessionId,
        signature: signWidget('pay_iso_a', sessA.data.paymentsSessionId),
      },
    });
    expect(verifyA.status).toBe(200);
    const invoiceIdA = verifyA.data.zohoBooksInvoiceId as string;

    // Author B cannot see Author A's orders in My Account list
    const listB = await api('/api/payments/zoho/orders', { token: 'token-author-b' });
    expect(listB.status).toBe(200);
    expect(listB.data.orders).toHaveLength(0);

    // Author B gets 403 on single order read, sync-retry, cancel, and Zoho Books PDF download
    const getByB = await api(`/api/payments/zoho/orders/${sessA.data.orderId}`, {
      token: 'token-author-b',
    });
    expect(getByB.status).toBe(403);

    const retryByB = await api(`/api/payments/zoho/orders/${sessA.data.orderId}/sync-retry`, {
      method: 'POST',
      token: 'token-author-b',
    });
    expect(retryByB.status).toBe(403);

    const cancelByB = await api(`/api/payments/zoho/sessions/${sessA.data.orderId}/cancel`, {
      method: 'POST',
      token: 'token-author-b',
    });
    expect(cancelByB.status).toBe(403);

    const pdfByB = await api(
      `/api/zoho-books/invoices/${invoiceIdA}/pdf?orderId=${sessA.data.orderId}`,
      { token: 'token-author-b' },
    );
    expect(pdfByB.status).toBe(403);
  });

  it('surfaces genuine cancelled, refunded, and invoice-failure sync-retry states without re-charging', async () => {
    // 1. Cancelled unpaid session
    const intentCancel = await seedExecutedIntentAndCart({
      intentRef: 'INT-P5-CANCEL-1',
      ownerUid: 'author-a-uid',
      authorName: 'Aarav Sharma',
      authorEmail: 'author.a@example.com',
      bookTitle: 'Cancelled Draft',
      cartId: 'cart_cancel_1',
      agreementId: 'AGR-CANCEL-1',
    });
    const sessCancel = await api('/api/payments/zoho/sessions', {
      method: 'POST',
      token: 'token-author-a',
      idempotencyKey: 'idem_cancel_01',
      body: {
        itemType: 'plan',
        planId: 'orbit',
        intentRef: intentCancel.intentRef,
        agreementId: 'AGR-CANCEL-1',
        medusaCartId: 'cart_cancel_1',
        customer: {
          name: 'Aarav Sharma',
          email: 'author.a@example.com',
          phone: '+919876543210',
          bookTitle: 'Cancelled Draft',
          manuscriptStatus: 'Ready',
        },
      },
    });
    const cancelled = await api(`/api/payments/zoho/sessions/${sessCancel.data.orderId}/cancel`, {
      method: 'POST',
      token: 'token-author-a',
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.data.order.status).toBe('cancelled');
    expect(cancelled.data.order.verified).toBe(false);
    expect(cancelled.data.order.invoiceReady).toBe(false);

    // 2. Invoice failure on verified paid order -> safe /sync-retry -> then refunded webhook
    sandboxState.failZohoBooksOnce = true;
    const intentRetry = await seedExecutedIntentAndCart({
      intentRef: 'INT-P5-RETRY-1',
      ownerUid: 'author-a-uid',
      authorName: 'Aarav Sharma',
      authorEmail: 'author.a@example.com',
      bookTitle: 'Retry Recovery Book',
      cartId: 'cart_retry_1',
      agreementId: 'AGR-RETRY-1',
    });
    const sessRetry = await api('/api/payments/zoho/sessions', {
      method: 'POST',
      token: 'token-author-a',
      idempotencyKey: 'idem_retry_01',
      body: {
        itemType: 'plan',
        planId: 'orbit',
        intentRef: intentRetry.intentRef,
        agreementId: 'AGR-RETRY-1',
        medusaCartId: 'cart_retry_1',
        customer: {
          name: 'Aarav Sharma',
          email: 'author.a@example.com',
          phone: '+919876543210',
          bookTitle: 'Retry Recovery Book',
          manuscriptStatus: 'Ready',
        },
      },
    });

    const verifiedWithFail = await api('/api/payments/zoho/verify', {
      method: 'POST',
      token: 'token-author-a',
      body: {
        orderId: sessRetry.data.orderId,
        paymentId: 'pay_retry_01',
        paymentsSessionId: sessRetry.data.paymentsSessionId,
        signature: signWidget('pay_retry_01', sessRetry.data.paymentsSessionId),
      },
    });
    expect(verifiedWithFail.status).toBe(200);
    expect(verifiedWithFail.data.verified).toBe(true);
    expect(verifiedWithFail.data.invoiceReady).toBe(false);
    expect(verifiedWithFail.data.syncNeedsRetry).toBe(true);
    expect(completeMedusaSpy).toHaveBeenCalledTimes(1);
    expect(dispatchPpmsSpy).toHaveBeenCalledTimes(1);

    // Retry sync recovers Zoho Books without duplicating Medusa or PPMS
    const retried = await api(`/api/payments/zoho/orders/${sessRetry.data.orderId}/sync-retry`, {
      method: 'POST',
      token: 'token-author-a',
    });
    expect(retried.status).toBe(200);
    expect(retried.data.order.invoiceReady).toBe(true);
    expect(retried.data.order.syncNeedsRetry).toBe(false);
    expect(completeMedusaSpy).toHaveBeenCalledTimes(1);
    expect(dispatchPpmsSpy).toHaveBeenCalledTimes(1);
    expect(createZohoBooksSpy).toHaveBeenCalledTimes(2);

    // Refund webhook updates My Account status to refunded
    const refundBody = JSON.stringify({
      event_id: 'evt_refund_p5_01',
      event_type: 'refund.succeeded',
      event_object: {
        refund: {
          payment_id: 'pay_retry_01',
          payments_session_id: sessRetry.data.paymentsSessionId,
          status: 'succeeded',
        },
      },
    });
    const refundRes = await api('/api/payments/zoho/webhook', {
      method: 'POST',
      rawBody: refundBody,
      extraHeaders: { 'X-Zoho-Webhook-Signature': signWebhook(refundBody) },
    });
    expect(refundRes.status).toBe(200);

    const myOrders = await api('/api/payments/zoho/orders', { token: 'token-author-a' });
    const refundedRecord = myOrders.data.orders.find(
      (o: { orderId: string }) => o.orderId === sessRetry.data.orderId,
    );
    expect(refundedRecord.status).toBe('refunded');
    expect(refundedRecord.verified).toBe(false);
    expect(refundedRecord.invoiceReady).toBe(false);
  });

  it('rejects direct invoice creation for both book and plan orders before any provider call', async () => {
    for (const orderType of ['book','plan']) {
      const res = await api('/api/zoho-books/invoices', {method:'POST',token:'token-author-a',body:{orderType,markPaid:true,paymentId:'untrusted'}});
      expect(res.status).toBe(403);
      expect(res.data.code).toBe('DIRECT_INVOICE_CREATION_DISABLED');
    }
    expect((await api('/api/zoho-books/invoices',{method:'POST',body:{orderType:'book'}})).status).toBe(401);
  });

  it('rejects invoice access without a trusted ledger record', async () => {
    const res=await api('/api/zoho-books/invoices/293847293847293/pdf?orderId=legacy-order-a',{token:'token-author-a'});
    expect(res.status).toBe(403);
  });

  it('blocks retired book checkout before creating any payment session', async () => {
    for(const token of [undefined,'token-author-a']) {
      const res=await api('/api/payments/zoho/sessions',{method:'POST',token,body:{itemType:'book',bookId:'legacy-book',customer:{userId:'author-b-uid'}}});
      expect(res.status).toBe(409);
      expect(res.data.code).toBe('LEGACY_BOOK_CHECKOUT_DISABLED');
    }
    expect(sandboxState.sessionSeq).toBe(0);
  });

  it('preserves route paths, split-app origin safety, and Firestore rules security contracts', () => {
    // Route & split-app boundary checks
    expect(pagePaths.plans).toBe('/plans');
    expect(pagePaths.publish).toBe('/publish');
    expect(pagePaths.account).toBe('/account');
    expect(isMovedPage('portal')).toBe(true);
    expect(pagePaths.bookstore).toBe('/bookstore/');
    expect(isMovedPage('bookstore')).toBe(false);
    expect(isMovedPage('admin')).toBe(true);
    expect(appOrigin('https://author.astralink.in')).toBe('https://author.astralink.in');
    expect(appOrigin('javascript:alert(1)')).toBeNull();
    expect(appOrigin('http://insecure.astralink.in')).toBeNull();

    // Proposed Firestore source rule contract; no hosted rules deployment.
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf8');
    expect(rules).toContain('match /{document=**} {\n      allow read, write: if false;');
    expect(rules).toContain('match /users/{userId}');
    expect(rules).toContain('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());');
    expect(rules).toContain('match /orders/{orderId}');
    const orderRules = rules.slice(rules.indexOf('match /orders/{orderId}'), rules.indexOf('// Public Contact Enquiries'));
    expect(orderRules).toContain('allow create, update, delete: if false;');
    expect(orderRules).not.toContain('allow create: if');
    expect(orderRules).not.toContain('allow update: if');
    expect(rules).toContain('match /plan_payment_orders/{orderId} {\n      allow read, write: if false;');
    expect(rules).toContain('match /admins/{adminId}');
    expect(rules).toContain('allow list, create, update, delete: if false;');
  });
});
