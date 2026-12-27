import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { calculatePlanCheckoutBreakdown } from '../../src/lib/planCheckout';
import {
  verifyZohoWebhookSignature,
  verifyZohoWidgetSignature,
} from '../../server/zoho-payments/client';
import {
  evaluateZohoPaymentsConfig,
  type ZohoPaymentsConfig,
} from '../../server/zoho-payments/config';

describe('Astralink Zoho Payments Checkout', () => {
  it('computes authoritative 18% GST totals for all publishing plans', () => {
    const cases = [
      { id: 'starlite', base: 999, gst: 179.82, total: 1178.82 },
      { id: 'nova', base: 1499, gst: 269.82, total: 1768.82 },
      { id: 'orbit', base: 2499, gst: 449.82, total: 2948.82 },
      { id: 'galaxy', base: 3999, gst: 719.82, total: 4718.82 },
      { id: 'infinity', base: 9999, gst: 1799.82, total: 11798.82 },
    ];

    for (const item of cases) {
      const breakdown = calculatePlanCheckoutBreakdown(item.id);
      expect(breakdown).not.toBeNull();
      expect(breakdown?.baseAmount).toBe(item.base);
      expect(breakdown?.gstAmount).toBe(item.gst);
      expect(breakdown?.totalAmount).toBe(item.total);
      expect(breakdown?.totalAmountFixed).toBe(item.total.toFixed(2));
      expect(breakdown?.currency).toBe('INR');
    }

    expect(calculatePlanCheckoutBreakdown('unknown-plan')).toBeNull();
    expect(calculatePlanCheckoutBreakdown('')).toBeNull();
  });

  it('verifies Zoho Checkout Widget HMAC-SHA256 signatures with pipe separator', () => {
    const signingKey = 'test_signing_key_for_unit_tests_only';
    const paymentId = '1987000000724215';
    const sessionId = 'ps_test_session_123';
    const validSig = crypto
      .createHmac('sha256', signingKey)
      .update(`${paymentId}|${sessionId}`)
      .digest('hex');

    expect(verifyZohoWidgetSignature(paymentId, sessionId, validSig, signingKey)).toBe(true);
    expect(verifyZohoWidgetSignature(paymentId, 'ps_tampered', validSig, signingKey)).toBe(false);
    expect(verifyZohoWidgetSignature(paymentId, sessionId, 'short', signingKey)).toBe(false);
    expect(verifyZohoWidgetSignature(paymentId, sessionId, '', signingKey)).toBe(false);
  });

  it('verifies Zoho Webhook HMAC-SHA256 signatures with timestamp dot raw payload', () => {
    const signingKey = 'test_webhook_secret_only';
    const timestamp = '1735689600';
    const rawBody = JSON.stringify({
      event_id: 'evt_123',
      event_type: 'payment.succeeded',
      event_object: { payment: { payment_id: 'pay_123', status: 'succeeded' } },
    });
    const sig = crypto
      .createHmac('sha256', signingKey)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');

    expect(verifyZohoWebhookSignature(`t=${timestamp},v=${sig}`, rawBody, signingKey)).toBe(true);
    expect(
      verifyZohoWebhookSignature(`t=${timestamp},v=${sig}`, `${rawBody} `, signingKey),
    ).toBe(false);
    expect(verifyZohoWebhookSignature('malformed', rawBody, signingKey)).toBe(false);
  });

  it('detects missing Zoho Payments credentials cleanly', () => {
    const partialConfig: ZohoPaymentsConfig = {
      env: 'sandbox',
      domain: 'IN',
      isTestMode: true,
      apiBaseUrl: 'https://paymentssandbox.zoho.in/api/v1',
      oauthTokenUrl: 'https://accounts.zoho.in/oauth/v2/token',
      accountId: '',
      apiKey: 'pub_test',
      signingKey: 'sig_test',
      webhookSigningKey: 'sig_test',
      clientId: '',
      clientSecret: '',
      refreshToken: '',
      staticAccessToken: '',
    };

    const status = evaluateZohoPaymentsConfig(partialConfig);
    expect(status.configured).toBe(false);
    expect(status.missingVars).toContain('ZOHO_PAYMENTS_ACCOUNT_ID');
    expect(status.missingVars).toContain('ZOHO_PAYMENTS_CLIENT_ID');

    const readyWithStaticToken = evaluateZohoPaymentsConfig({
      ...partialConfig,
      accountId: '60012345678',
      staticAccessToken: '1000.sample',
    });
    expect(readyWithStaticToken.configured).toBe(true);
    expect(readyWithStaticToken.missingVars).toEqual([]);
  });
});
