import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MedusaPlanCartSummary } from '../../src/lib/medusaPlans';
import { createMedusaStoreRouter } from '../../server/medusa/router';
import { createPurchaseIntentsRouter } from '../../server/purchase-intents/router';
import {
  DEFAULT_CURRENT_AGREEMENT_VERSION,
  PurchaseIntentStore,
  computeContractualTermsHash,
  evaluateCanonicalAgreementRecord,
  normalizeTrustedAgreementVerifyUrl,
} from '../../server/purchase-intents/service';
import type {
  AuthTokenVerifier,
  CanonicalAgreementRecord,
  CanonicalAgreementVerifier,
} from '../../server/purchase-intents/types';
import { createZohoPaymentsRouter } from '../../server/zoho-payments/router';

interface DemoVerifierState {
  configured: boolean;
  records: Map<string, CanonicalAgreementRecord>;
}

function createDemoVerifier(state: DemoVerifierState): CanonicalAgreementVerifier {
  return {
    isConfigured: () => state.configured,
    async verifyAgreement({ agreementId }) {
      return state.records.get(agreementId) ?? null;
    },
  };
}

const demoTokenVerifier: AuthTokenVerifier = async (token) => {
  if (token === 'demo-token-author-a') {
    return { uid: 'demo_uid_author_a', email: 'author.a@example.test', emailVerified: true };
  }
  if (token === 'demo-token-author-b') {
    return { uid: 'demo_uid_author_b', email: 'author.b@example.test', emailVerified: true };
  }
  return null;
};

describe('Phase 03 — Server-side Agreement-First Gate, Cart Reconciliation & Bypass Blocking', () => {
  const verifierState: DemoVerifierState = {
    configured: true,
    records: new Map(),
  };
  const intentStore = new PurchaseIntentStore(createDemoVerifier(verifierState));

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
      }),
    );
    app.use(
      '/api/medusa',
      createMedusaStoreRouter({
        tokenVerifier: demoTokenVerifier,
        intentStore,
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
    verifierState.configured = true;
    verifierState.records.clear();
  });

  async function apiRequest(
    path: string,
    options: { method?: string; token?: string; body?: Record<string, unknown> } = {},
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options.body) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  }

  async function seedDemoIntentForAuthorA(overrides?: { intentRef?: string; planId?: string }) {
    const intentRef = overrides?.intentRef || 'INT-DEMO-A-001';
    const planId = overrides?.planId || 'orbit';
    const created = await apiRequest('/api/purchase-intents', {
      method: 'POST',
      token: 'demo-token-author-a',
      body: {
        intentRef,
        planId,
        bookTitle: 'The Synthetic Manuscript',
        authorName: 'Aarav Demo',
        authorEmail: 'author.a@example.test',
      },
    });
    expect(created.status).toBe(200);
    const intent = created.data.intent as {
      intentRef: string;
      ownerUid: string;
      planId: string;
      termsHash: string;
      requiredAgreementVersion: string;
    };
    return intent;
  }

  describe('1. Unauthorized access blocking', () => {
    it('blocks unauthenticated purchase intent creation and reads with 401 UNAUTHENTICATED', async () => {
      const createRes = await apiRequest('/api/purchase-intents', {
        method: 'POST',
        body: {
          intentRef: 'INT-UNAUTH-01',
          planId: 'orbit',
          bookTitle: 'No Auth Book',
          authorName: 'Anon User',
          authorEmail: 'anon@example.test',
        },
      });
      expect(createRes.status).toBe(401);
      expect(createRes.data.code).toBe('UNAUTHENTICATED');

      const badTokenRes = await apiRequest('/api/purchase-intents/INT-UNAUTH-01', {
        method: 'GET',
        token: 'forged-invalid-token',
      });
      expect(badTokenRes.status).toBe(401);
      expect(badTokenRes.data.code).toBe('UNAUTHENTICATED');
    });

    it('blocks direct Zoho payment session creation for plans without Firebase Auth (401)', async () => {
      const res = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        body: {
          itemType: 'plan',
          planId: 'orbit',
          intentRef: 'INT-DEMO-A-001',
          agreementId: 'AGR-DEMO-001',
          customer: {
            name: 'Bypass Attempt',
            email: 'bypass@example.test',
            phone: '9876543210',
            bookTitle: 'Bypass Book',
            manuscriptStatus: 'Ready',
          },
        },
      });
      expect(res.status).toBe(401);
      expect(res.data.code).toBe('UNAUTHENTICATED');
    });

    it('blocks direct Medusa cart completion without Firebase Auth (401)', async () => {
      const res = await apiRequest('/api/medusa/carts/cart_demo_unauth/complete', {
        method: 'POST',
        body: {
          email: 'bypass@example.test',
          intentRef: 'INT-DEMO-A-001',
        },
      });
      expect(res.status).toBe(401);
      expect(res.data.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('2. Wrong-owner access blocking', () => {
    it('blocks Author B from reading, overwriting, verifying, or paying with Author A intent (403 WRONG_OWNER)', async () => {
      const intentA = await seedDemoIntentForAuthorA();
      verifierState.records.set('AGR-DEMO-A-VALID', {
        agreementId: 'AGR-DEMO-A-VALID',
        ownerUid: 'demo_uid_author_a',
        intentRef: intentA.intentRef,
        planId: intentA.planId,
        version: intentA.requiredAgreementVersion,
        status: 'executed',
        termsHash: intentA.termsHash,
        signedAt: '2026-01-01T10:00:00.000Z',
        expiresAt: '2030-01-01T10:00:00.000Z',
      });

      const readRes = await apiRequest(`/api/purchase-intents/${intentA.intentRef}`, {
        method: 'GET',
        token: 'demo-token-author-b',
      });
      expect(readRes.status).toBe(403);
      expect(readRes.data.code).toBe('WRONG_OWNER');

      const overwriteRes = await apiRequest('/api/purchase-intents', {
        method: 'POST',
        token: 'demo-token-author-b',
        body: {
          intentRef: intentA.intentRef,
          planId: 'orbit',
          bookTitle: 'Hijacked Book',
          authorName: 'Attacker B',
          authorEmail: 'author.b@example.test',
        },
      });
      expect(overwriteRes.status).toBe(403);
      expect(overwriteRes.data.code).toBe('WRONG_OWNER');

      const verifyRes = await apiRequest(
        `/api/purchase-intents/${intentA.intentRef}/verify-agreement`,
        {
          method: 'POST',
          token: 'demo-token-author-b',
          body: { agreementId: 'AGR-DEMO-A-VALID' },
        },
      );
      expect(verifyRes.status).toBe(403);
      expect(verifyRes.data.code).toBe('WRONG_OWNER');

      const payRes = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-b',
        body: {
          itemType: 'plan',
          planId: 'galaxy', // even with wrong plan, must return WRONG_OWNER without leaking intent details
          intentRef: intentA.intentRef,
          agreementId: 'AGR-DEMO-A-VALID',
        },
      });
      expect(payRes.status).toBe(403);
      expect(payRes.data.code).toBe('WRONG_OWNER');
    });

    it('blocks an agreement owned by another UID even when attached to caller intent', async () => {
      const intentA = await seedDemoIntentForAuthorA();
      verifierState.records.set('AGR-OWNED-BY-B', {
        agreementId: 'AGR-OWNED-BY-B',
        ownerUid: 'demo_uid_author_b',
        intentRef: intentA.intentRef,
        planId: intentA.planId,
        version: intentA.requiredAgreementVersion,
        status: 'executed',
        termsHash: intentA.termsHash,
      });

      const res = await apiRequest(`/api/purchase-intents/${intentA.intentRef}/verify-agreement`, {
        method: 'POST',
        token: 'demo-token-author-a',
        body: { agreementId: 'AGR-OWNED-BY-B' },
      });
      expect(res.status).toBe(403);
      expect(res.data.allowed).toBe(false);
      expect(res.data.code).toBe('WRONG_OWNER');
    });
  });

  describe('3. Missing, unsigned, expired, revoked, stale version & mismatched agreements', () => {
    it('blocks missing, pending_signature, expired, and revoked agreements across verify and payment routes', async () => {
      const intent = await seedDemoIntentForAuthorA();

      // Missing agreement record
      const missingRes = await apiRequest(`/api/purchase-intents/${intent.intentRef}/verify-agreement`, {
        method: 'POST',
        token: 'demo-token-author-a',
        body: { agreementId: 'AGR-DOES-NOT-EXIST' },
      });
      expect(missingRes.status).toBe(403);
      expect(missingRes.data.code).toBe('AGREEMENT_MISSING');

      // Pending signature (unsigned)
      verifierState.records.set('AGR-UNSIGNED', {
        agreementId: 'AGR-UNSIGNED',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: intent.planId,
        version: intent.requiredAgreementVersion,
        status: 'pending_signature',
        termsHash: intent.termsHash,
      });
      const unsignedPayRes = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-UNSIGNED',
        },
      });
      expect(unsignedPayRes.status).toBe(403);
      expect(unsignedPayRes.data.code).toBe('AGREEMENT_UNSIGNED');

      // Expired by timestamp even if status says executed
      verifierState.records.set('AGR-EXPIRED', {
        agreementId: 'AGR-EXPIRED',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: intent.planId,
        version: intent.requiredAgreementVersion,
        status: 'executed',
        termsHash: intent.termsHash,
        expiresAt: '2020-01-01T00:00:00.000Z',
      });
      const expiredRes = await apiRequest(`/api/purchase-intents/${intent.intentRef}/verify-agreement`, {
        method: 'POST',
        token: 'demo-token-author-a',
        body: { agreementId: 'AGR-EXPIRED' },
      });
      expect(expiredRes.status).toBe(403);
      expect(expiredRes.data.code).toBe('AGREEMENT_EXPIRED');

      // Revoked agreement
      verifierState.records.set('AGR-REVOKED', {
        agreementId: 'AGR-REVOKED',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: intent.planId,
        version: intent.requiredAgreementVersion,
        status: 'revoked',
        termsHash: intent.termsHash,
      });
      const revokedCompleteRes = await apiRequest('/api/medusa/carts/cart_demo_revoked/complete', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          email: 'author.a@example.test',
          intentRef: intent.intentRef,
          agreementId: 'AGR-REVOKED',
        },
      });
      expect(revokedCompleteRes.status).toBe(403);
      expect(revokedCompleteRes.data.code).toBe('AGREEMENT_REVOKED');
    });

    it('blocks stale agreement version with 409 AGREEMENT_STALE_VERSION and requiresResigning=true', async () => {
      const intent = await seedDemoIntentForAuthorA();
      verifierState.records.set('AGR-STALE-V1', {
        agreementId: 'AGR-STALE-V1',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: intent.planId,
        version: '2025.0',
        status: 'executed',
        termsHash: intent.termsHash,
        expiresAt: '2030-01-01T00:00:00.000Z',
      });

      const res = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-STALE-V1',
        },
      });
      expect(res.status).toBe(409);
      expect(res.data.code).toBe('AGREEMENT_STALE_VERSION');
      expect(res.data.requiresResigning).toBe(true);
    });

    it('blocks agreement signed for a different package or purchase intent (409 AGREEMENT_SCOPE_MISMATCH)', async () => {
      const intent = await seedDemoIntentForAuthorA({ planId: 'galaxy' });
      verifierState.records.set('AGR-WRONG-PLAN', {
        agreementId: 'AGR-WRONG-PLAN',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: 'orbit', // signed for orbit, not galaxy
        version: intent.requiredAgreementVersion,
        status: 'executed',
        termsHash: intent.termsHash,
      });

      const verifyRes = await apiRequest(`/api/purchase-intents/${intent.intentRef}/verify-agreement`, {
        method: 'POST',
        token: 'demo-token-author-a',
        body: { agreementId: 'AGR-WRONG-PLAN' },
      });
      expect(verifyRes.status).toBe(409);
      expect(verifyRes.data.code).toBe('AGREEMENT_SCOPE_MISMATCH');
      expect(verifyRes.data.requiresResigning).toBe(true);
    });
  });

  describe('4. Cart reconciliation, promo/package drift & re-signing enforcement', () => {
    it('invalidates a previously verified agreement when a Medusa promo changes totals and blocks payment until re-signed', async () => {
      const intent = await seedDemoIntentForAuthorA({ planId: 'orbit' });
      verifierState.records.set('AGR-SIGNED-INITIAL', {
        agreementId: 'AGR-SIGNED-INITIAL',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: intent.planId,
        version: intent.requiredAgreementVersion,
        status: 'executed',
        termsHash: intent.termsHash,
        signedAt: '2026-01-02T10:00:00.000Z',
        expiresAt: '2030-01-02T10:00:00.000Z',
      });

      // Step 1: Agreement verifies cleanly for initial scope
      const initialVerify = await apiRequest(
        `/api/purchase-intents/${intent.intentRef}/verify-agreement`,
        {
          method: 'POST',
          token: 'demo-token-author-a',
          body: { agreementId: 'AGR-SIGNED-INITIAL' },
        },
      );
      expect(initialVerify.status).toBe(200);
      expect(initialVerify.data.allowed).toBe(true);
      expect(initialVerify.data.code).toBe('OK');

      // Step 2: Reconcile Medusa cart with an authoritative promotion (changes termsHash)
      const demoMedusaCartWithPromo: MedusaPlanCartSummary = {
        cartId: 'cart_demo_orbit_promo',
        regionId: 'reg_demo_in',
        planId: 'orbit',
        planName: 'Orbit',
        variantId: 'variant_demo_orbit',
        currencyCode: 'INR',
        subtotal: 29999,
        discountTotal: 2000,
        taxTotal: 5039.82,
        total: 33038.82,
        effectiveTaxAmount: 5039.82,
        effectiveTotalAmount: 33038.82,
        gstEstimated: false,
        promotions: [{ code: 'LAUNCH2000', isAutomatic: false }],
      };

      const bound = intentStore.bindMedusaCart(
        intent.intentRef,
        'demo_uid_author_a',
        demoMedusaCartWithPromo,
      );
      expect(bound.record).toBeDefined();
      expect(bound.record!.revalidationRequired).toBe(true);
      expect(bound.record!.termsHash).not.toBe(intent.termsHash);
      expect(bound.record!.cart.authoritative).toBe(true);

      // Step 3: Attempting direct payment with the old agreement is blocked (409 TERMS_CHANGED_RESIGN_REQUIRED)
      const blockedPay = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          itemType: 'plan',
          planId: 'orbit',
          intentRef: intent.intentRef,
          agreementId: 'AGR-SIGNED-INITIAL',
          medusaCartId: 'cart_demo_orbit_promo',
        },
      });
      expect(blockedPay.status).toBe(409);
      expect(blockedPay.data.code).toBe('TERMS_CHANGED_RESIGN_REQUIRED');
      expect(blockedPay.data.requiresResigning).toBe(true);

      // Step 4: Attempting cart completion with a mismatched cart ID is blocked (409 CART_PLAN_MISMATCH)
      const wrongCartComplete = await apiRequest('/api/medusa/carts/cart_demo_other/complete', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          email: 'author.a@example.test',
          intentRef: intent.intentRef,
          agreementId: 'AGR-SIGNED-INITIAL',
        },
      });
      expect(wrongCartComplete.status).toBe(409);
      expect(wrongCartComplete.data.code).toBe('CART_PLAN_MISMATCH');

      // Step 5: Re-signing for the updated termsHash clears the agreement gate cleanly
      verifierState.records.set('AGR-RESIGNED-PROMO', {
        agreementId: 'AGR-RESIGNED-PROMO',
        ownerUid: 'demo_uid_author_a',
        intentRef: intent.intentRef,
        planId: 'orbit',
        version: intent.requiredAgreementVersion,
        status: 'executed',
        termsHash: bound.record!.termsHash,
        signedAt: '2026-01-03T10:00:00.000Z',
        expiresAt: '2030-01-03T10:00:00.000Z',
      });
      const reVerify = await apiRequest(
        `/api/purchase-intents/${intent.intentRef}/verify-agreement`,
        {
          method: 'POST',
          token: 'demo-token-author-a',
          body: { agreementId: 'AGR-RESIGNED-PROMO' },
        },
      );
      expect(reVerify.status).toBe(200);
      expect(reVerify.data.allowed).toBe(true);
      expect(reVerify.data.code).toBe('OK');
    });
  });

  describe('5. Price & gate manipulation blocking', () => {
    it('rejects client-supplied pricing or bypass flags across intent, Medusa, and Zoho endpoints (400)', async () => {
      const intentTamper = await apiRequest('/api/purchase-intents', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          intentRef: 'INT-TAMPER-01',
          planId: 'orbit',
          bookTitle: 'Tampered Book',
          authorName: 'Aarav Demo',
          authorEmail: 'author.a@example.test',
          totalAmount: 1,
        },
      });
      expect(intentTamper.status).toBe(400);
      expect(intentTamper.data.code).toBe('PRICE_MANIPULATION_DETECTED');

      const zohoTamperPrice = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          itemType: 'plan',
          planId: 'orbit',
          baseAmount: 10,
          gstAmount: 0,
        },
      });
      expect(zohoTamperPrice.status).toBe(400);
      expect(zohoTamperPrice.data.code).toBe('PRICE_MANIPULATION_DETECTED');

      const zohoTamperBypass = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          itemType: 'plan',
          planId: 'orbit',
          agreementAccepted: true,
        },
      });
      expect(zohoTamperBypass.status).toBe(400);
      expect(zohoTamperBypass.data.code).toBe('PRICE_MANIPULATION_DETECTED');

      const medusaCompleteBypass = await apiRequest('/api/medusa/carts/cart_demo_1/complete', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          email: 'author.a@example.test',
          skipAgreement: true,
        },
      });
      expect(medusaCompleteBypass.status).toBe(400);
      expect(medusaCompleteBypass.data.code).toBe('PRICE_MANIPULATION_DETECTED');

      const medusaCartTamper = await apiRequest('/api/medusa/carts', {
        method: 'POST',
        body: {
          planId: 'orbit',
          discountAmount: 29998,
        },
      });
      expect(medusaCartTamper.status).toBe(400);
      expect(medusaCartTamper.data.code).toBe('PRICE_MANIPULATION_DETECTED');
    });
  });

  describe('M02.2 legacy cart boundary', () => {
    it('requires authentication for reads and routes all legacy cart mutations to canonical intents', async () => {
      const anon=await apiRequest('/api/medusa/carts/cart_unknown_demo');
      expect(anon.status).toBe(401);
      const unknown=await apiRequest('/api/medusa/carts/cart_unknown_demo',{token:'demo-token-author-a'});
      expect(unknown.status).toBe(404);
      for (const [method,route,body] of [
        ['POST','/api/medusa/carts',{planId:'orbit'}],
        ['POST','/api/medusa/carts/cart_unknown_demo/promotions',{code:'WELCOME10'}],
        ['DELETE','/api/medusa/carts/cart_unknown_demo/promotions/WELCOME10',undefined],
      ] as const) {
        const res=await apiRequest(route,{method,token:'demo-token-author-a',body});
        expect(res.status).toBe(409);
        expect(res.data.code).toBe('PURCHASE_INTENT_REQUIRED');
      }
    });
  });

  describe('6. Fail-closed behavior when canonical PPMS agreement service is unconfigured', () => {
    it('keeps purchase disabled (503 SERVICE_UNAVAILABLE) when canonical verifier is not connected', async () => {
      verifierState.configured = false;
      const intent = await seedDemoIntentForAuthorA();

      const configRes = await apiRequest('/api/purchase-intents/config');
      expect(configRes.status).toBe(200);
      expect(configRes.data.agreementServiceConfigured).toBe(false);
      expect(configRes.data.paymentActivationEnabled).toBe(false);

      const verifyRes = await apiRequest(`/api/purchase-intents/${intent.intentRef}/verify-agreement`, {
        method: 'POST',
        token: 'demo-token-author-a',
        body: { agreementId: 'AGR-ANY' },
      });
      expect(verifyRes.status).toBe(503);
      expect(verifyRes.data.code).toBe('SERVICE_UNAVAILABLE');

      const payRes = await apiRequest('/api/payments/zoho/sessions', {
        method: 'POST',
        token: 'demo-token-author-a',
        body: {
          itemType: 'plan',
          planId: intent.planId,
          intentRef: intent.intentRef,
          agreementId: 'AGR-ANY',
        },
      });
      expect(payRes.status).toBe(503);
      expect(payRes.data.code).toBe('SERVICE_UNAVAILABLE');
    });
  });

  describe('7. Security invariants (SSRF URL guard & deterministic termsHash)', () => {
    it('rejects non-HTTPS, loopback, private-network, and metadata URLs for PPMS_AGREEMENT_VERIFY_URL', () => {
      expect(normalizeTrustedAgreementVerifyUrl('http://agreements.astralink.in')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://localhost:8080')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://127.0.0.1/verify')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://169.254.169.254/latest/meta-data')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://10.0.0.5/internal')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://192.168.1.10/api')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://user:pass@agreements.astralink.in')).toBe('');
      expect(normalizeTrustedAgreementVerifyUrl('https://agreements.astralink.in/v1/')).toBe(
        'https://agreements.astralink.in/v1',
      );
    });

    it('produces deterministic termsHash values and detects any change in promo or total', () => {
      const h1 = computeContractualTermsHash({
        planId: 'orbit',
        planPriceNumeric: 29999,
        currencyCode: 'INR',
        bookTitle: 'Demo Title',
        authorName: 'Demo Author',
        promoCodes: ['B', 'A'],
        netTotal: 35398.82,
      });
      const h2 = computeContractualTermsHash({
        planId: 'ORBIT',
        planPriceNumeric: 29999,
        currencyCode: 'inr',
        bookTitle: '  Demo Title  ',
        authorName: 'Demo Author',
        promoCodes: ['a', 'b'],
        netTotal: 35398.82,
      });
      const hChanged = computeContractualTermsHash({
        planId: 'orbit',
        planPriceNumeric: 29999,
        currencyCode: 'INR',
        bookTitle: 'Demo Title',
        authorName: 'Demo Author',
        promoCodes: ['A', 'B', 'EXTRA'],
        netTotal: 33000,
      });
      expect(h1).toBe(h2);
      expect(h1).not.toBe(hChanged);
    });

    it('evaluates pure agreement record rules strictly', () => {
      const intent = intentStore.upsertIntent({
        intentRef: 'INT-PURE-01',
        ownerUid: 'uid_1',
        planId: 'orbit',
        bookTitle: 'Pure Test',
        authorName: 'Author One',
        authorEmail: 'one@example.test',
      }).record!;

      const ok = evaluateCanonicalAgreementRecord({
        callerUid: 'uid_1',
        intent,
        agreement: {
          agreementId: 'AGR-PURE-1',
          ownerUid: 'uid_1',
          intentRef: 'INT-PURE-01',
          planId: 'orbit',
          version: DEFAULT_CURRENT_AGREEMENT_VERSION,
          status: 'executed',
          termsHash: intent.termsHash,
          expiresAt: '2030-01-01T00:00:00.000Z',
        },
        now: new Date('2026-06-01T00:00:00.000Z'),
      });
      expect(ok.allowed).toBe(true);
      expect(ok.code).toBe('OK');
    });
  });
});
