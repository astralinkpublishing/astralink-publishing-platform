import crypto from 'node:crypto';
import type { ZohoPaymentsConfig } from './config';

interface CachedOAuthToken {
  accessToken: string;
  expiresAtMs: number;
}

export interface ZohoPaymentSessionRequest {
  amount: number;
  currency: string;
  description: string;
  referenceNumber: string;
  invoiceNumber?: string;
  metaData?: Array<{ key: string; value: string }>;
}

export interface ZohoPaymentSessionResult {
  paymentsSessionId: string;
  status: string;
  amount: number;
  currency: string;
  expiresIn?: number;
}

export interface ZohoPaymentDetails {
  paymentId: string;
  paymentsSessionId: string;
  status: string;
  amount: string;
  currency: string;
  referenceNumber?: string;
  paymentMethodType?: string;
  date?: number;
}

export class ZohoPaymentsApiError extends Error {
  readonly statusCode: number;
  readonly zohoCode?: number | string;

  constructor(message: string, statusCode = 502, zohoCode?: number | string) {
    super(message);
    this.name = 'ZohoPaymentsApiError';
    this.statusCode = statusCode;
    this.zohoCode = zohoCode;
  }
}

let cachedToken: CachedOAuthToken | null = null;
let cachedTokenKey = '';

function getTokenCacheKey(config: ZohoPaymentsConfig): string {
  return `${config.oauthTokenUrl}:${config.clientId}:${config.refreshToken.slice(-8)}`;
}

async function refreshAccessToken(config: ZohoPaymentsConfig): Promise<string> {
  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    if (config.staticAccessToken) {
      return config.staticAccessToken;
    }
    throw new ZohoPaymentsApiError(
      'Zoho Payments OAuth credentials are not configured on the server.',
      503,
    );
  }

  const formBody = new URLSearchParams({
    refresh_token: config.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'refresh_token',
  });

  const response = await fetch(config.oauthTokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
  });

  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  } | null;

  if (!response.ok || !payload?.access_token) {
    throw new ZohoPaymentsApiError(
      payload?.error
        ? `Zoho OAuth token refresh failed (${payload.error}).`
        : 'Zoho OAuth token refresh failed.',
      502,
    );
  }

  const expiresInSec = typeof payload.expires_in === 'number' && payload.expires_in > 120
    ? payload.expires_in
    : 3600;
  cachedToken = {
    accessToken: payload.access_token,
    expiresAtMs: Date.now() + (expiresInSec - 90) * 1000,
  };
  cachedTokenKey = getTokenCacheKey(config);
  return payload.access_token;
}

async function getAccessToken(config: ZohoPaymentsConfig, forceRefresh = false): Promise<string> {
  const key = getTokenCacheKey(config);
  if (
    !forceRefresh &&
    cachedToken &&
    cachedTokenKey === key &&
    Date.now() < cachedToken.expiresAtMs
  ) {
    return cachedToken.accessToken;
  }

  if (config.clientId && config.clientSecret && config.refreshToken) {
    return refreshAccessToken(config);
  }

  if (config.staticAccessToken) {
    return config.staticAccessToken;
  }

  throw new ZohoPaymentsApiError(
    'Zoho Payments OAuth access token is not configured on the server.',
    503,
  );
}

async function zohoApiRequest<T>(
  config: ZohoPaymentsConfig,
  method: 'GET' | 'POST',
  endpointPath: string,
  body?: Record<string, unknown>,
  allowRetryOn401 = true,
): Promise<T> {
  const token = await getAccessToken(config, !allowRetryOn401);
  const url = `${config.apiBaseUrl}${endpointPath}?account_id=${encodeURIComponent(config.accountId)}`;

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  if (response.status === 401 && allowRetryOn401 && config.clientId && config.clientSecret && config.refreshToken) {
    cachedToken = null;
    return zohoApiRequest<T>(config, method, endpointPath, body, false);
  }

  const parsed = (await response.json().catch(() => null)) as
    | (T & { code?: number; message?: string })
    | null;

  if (!response.ok || !parsed || (typeof parsed.code === 'number' && parsed.code !== 0)) {
    throw new ZohoPaymentsApiError(
      parsed?.message || `Zoho Payments API error (HTTP ${response.status}).`,
      response.status >= 400 && response.status < 500 ? 400 : 502,
      parsed?.code,
    );
  }

  return parsed;
}

/**
 * Creates a server-side Zoho Payment Session (POST /api/v1/paymentsessions?account_id=...).
 * Amount is always passed as a JSON number in major currency units (INR rupees, never paise).
 */
export async function createZohoPaymentSession(
  config: ZohoPaymentsConfig,
  input: ZohoPaymentSessionRequest,
): Promise<ZohoPaymentSessionResult> {
  const sanitizedMeta = (input.metaData || [])
    .slice(0, 5)
    .map((entry) => ({
      key: entry.key.trim().slice(0, 20),
      value: entry.value.trim().slice(0, 500),
    }))
    .filter((entry) => entry.key.length > 0 && entry.value.length > 0);

  const payload: Record<string, unknown> = {
    amount: Number(input.amount.toFixed(2)),
    currency: input.currency,
    description: input.description.slice(0, 500),
    reference_number: input.referenceNumber.slice(0, 50),
    expires_in: 900,
    ...(input.invoiceNumber ? { invoice_number: input.invoiceNumber.slice(0, 50) } : {}),
    ...(sanitizedMeta.length > 0 ? { meta_data: sanitizedMeta } : {}),
  };

  const data = await zohoApiRequest<{
    payments_session?: {
      payments_session_id?: string;
      status?: string;
      amount?: number | string;
      currency?: string;
      expires_in?: number;
    };
  }>(config, 'POST', '/paymentsessions', payload);

  const session = data.payments_session;
  if (!session?.payments_session_id) {
    throw new ZohoPaymentsApiError('Zoho Payments did not return a payments_session_id.', 502);
  }

  return {
    paymentsSessionId: session.payments_session_id,
    status: session.status || '',
    amount: Number(session.amount ?? NaN),
    currency: session.currency || '',
    expiresIn: session.expires_in,
  };
}

/**
 * Retrieves authoritative payment status directly from Zoho Payments (GET /api/v1/payments/{payment_id}).
 */
export async function retrieveZohoPayment(
  config: ZohoPaymentsConfig,
  paymentId: string,
): Promise<ZohoPaymentDetails> {
  const safeId = encodeURIComponent(paymentId.trim());
  const data = await zohoApiRequest<{
    payment?: {
      payment_id?: string;
      payments_session_id?: string;
      status?: string;
      amount?: string | number;
      currency?: string;
      reference_number?: string;
      payment_method?: { type?: string };
      date?: number;
    };
  }>(config, 'GET', `/payments/${safeId}`);

  const payment = data.payment;
  if (!payment?.payment_id) {
    throw new ZohoPaymentsApiError('Zoho Payments could not retrieve payment details.', 502);
  }

  return {
    paymentId: payment.payment_id,
    paymentsSessionId: payment.payments_session_id || '',
    status: payment.status || '',
    amount: String(payment.amount ?? ''),
    currency: payment.currency || '',
    referenceNumber: payment.reference_number,
    paymentMethodType: payment.payment_method?.type,
    date: payment.date,
  };
}

function timingSafeHexCompare(receivedHex: string, expectedHex: string): boolean {
  const cleanReceived = receivedHex.trim().toLowerCase();
  const cleanExpected = expectedHex.trim().toLowerCase();
  if (!cleanReceived || cleanReceived.length !== cleanExpected.length) {
    return false;
  }
  const receivedBuf = Buffer.from(cleanReceived, 'utf8');
  const expectedBuf = Buffer.from(cleanExpected, 'utf8');
  if (receivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(receivedBuf, expectedBuf);
}

/**
 * Verifies Checkout Widget response signature:
 * HMAC-SHA256(`${paymentId}|${paymentsSessionId}`, signingKey) using constant-time comparison.
 */
export function verifyZohoWidgetSignature(
  paymentId: string,
  paymentsSessionId: string,
  signature: string,
  signingKey: string,
): boolean {
  if (!paymentId || !paymentsSessionId || !signature || !signingKey) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', signingKey)
    .update(`${paymentId}|${paymentsSessionId}`)
    .digest('hex');
  return timingSafeHexCompare(signature, expected);
}

/**
 * Verifies Zoho Webhook header (`X-Zoho-Webhook-Signature: t=<timestamp>,v=<signature>`):
 * HMAC-SHA256(`${timestamp}.${rawPayload}`, signingKey) using constant-time comparison.
 */
export function verifyZohoWebhookSignature(
  signatureHeader: string,
  rawPayload: string,
  signingKey: string,
): boolean {
  if (!signatureHeader || !rawPayload || !signingKey) {
    return false;
  }
  const parts: Record<string, string> = {};
  for (const segment of signatureHeader.split(',')) {
    const eqIndex = segment.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = segment.slice(0, eqIndex).trim();
    const value = segment.slice(eqIndex + 1).trim();
    if (key && value) parts[key] = value;
  }

  const timestamp = parts.t;
  const receivedSignature = parts.v;
  if (!timestamp || !receivedSignature) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', signingKey)
    .update(`${timestamp}.${rawPayload}`)
    .digest('hex');

  return timingSafeHexCompare(receivedSignature, expected);
}
