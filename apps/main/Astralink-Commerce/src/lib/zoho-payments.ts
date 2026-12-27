import crypto from 'node:crypto'

export interface ZohoPaymentsProviderOptions {
  accountId: string
  apiKey: string
  signingKey: string
  webhookSigningKey?: string
  clientId?: string
  clientSecret?: string
  refreshToken?: string
  accessToken?: string
  domain?: string
  env?: string
  allowLivePayments?: boolean
}

export interface ZohoVerifiedPaymentDetails {
  verified: boolean
  paymentId: string
  paymentsSessionId?: string
  status: string
  amount: number
  currency: string
  paymentMethodType?: string
  reason?: string
}

const DOMAIN_ACCOUNTS_URLS: Record<string, string> = {
  IN: 'https://accounts.zoho.in',
  US: 'https://accounts.zoho.com',
  EU: 'https://accounts.zoho.eu',
  AU: 'https://accounts.zoho.com.au',
  UK: 'https://accounts.zoho.uk',
}

const DOMAIN_PAYMENTS_URLS: Record<string, string> = {
  IN: 'https://payments.zoho.in/api/v1',
  US: 'https://payments.zoho.com/api/v1',
  EU: 'https://payments.zoho.eu/api/v1',
  AU: 'https://payments.zoho.com.au/api/v1',
  UK: 'https://payments.zoho.uk/api/v1',
}

const SAFE_ZOHO_ID_PATTERN = /^[a-zA-Z0-9_-]{6,128}$/
const PAID_STATUSES = new Set(['succeeded', 'captured', 'paid', 'completed'])

let cachedToken: { token: string; expiresAtMs: number } | null = null

export function normalizeZohoPaymentsDomain(rawDomain: string | undefined): string {
  const normalized = (rawDomain || 'IN').trim().toUpperCase()
  return DOMAIN_PAYMENTS_URLS[normalized] ? normalized : 'IN'
}

export function assertSafeZohoPaymentsMode(options: ZohoPaymentsProviderOptions): 'sandbox' | 'live' {
  const requestedEnv = (options.env || 'sandbox').trim().toLowerCase()
  if (requestedEnv === 'live' || requestedEnv === 'production') {
    if (!options.allowLivePayments) {
      throw new Error(
        'Live Zoho Payments mode is blocked by safety guard. Keep ZOHO_PAYMENTS_ENV=sandbox until explicitly approved and ALLOW_LIVE_PAYMENTS=true is set.',
      )
    }
    return 'live'
  }
  return 'sandbox'
}

export function isValidZohoPaymentId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ZOHO_ID_PATTERN.test(value.trim())
}

function timingSafeHexOrBase64Equal(expectedHex: string, received: string): boolean {
  const trimmed = received.trim()
  if (!trimmed) return false

  const expectedHexBuf = Buffer.from(expectedHex, 'hex')
  if (/^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length === expectedHex.length) {
    const receivedBuf = Buffer.from(trimmed, 'hex')
    if (receivedBuf.length === expectedHexBuf.length) {
      return crypto.timingSafeEqual(expectedHexBuf, receivedBuf)
    }
  }

  const expectedB64 = expectedHexBuf.toString('base64')
  const expectedB64Buf = Buffer.from(expectedB64, 'utf8')
  const receivedUtf8Buf = Buffer.from(trimmed, 'utf8')
  if (expectedB64Buf.length === receivedUtf8Buf.length) {
    return crypto.timingSafeEqual(expectedB64Buf, receivedUtf8Buf)
  }

  return false
}

/**
 * Verifies the Zoho Payments Checkout Widget HMAC-SHA256 signature.
 * Payload format: `${paymentId}|${paymentsSessionId}` signed with `signingKey`.
 */
export function verifyZohoWidgetSignature(params: {
  paymentId: string
  paymentsSessionId: string
  signature: string
  signingKey: string
}): boolean {
  if (
    !isValidZohoPaymentId(params.paymentId) ||
    !isValidZohoPaymentId(params.paymentsSessionId) ||
    !params.signature?.trim() ||
    !params.signingKey?.trim()
  ) {
    return false
  }

  const payload = `${params.paymentId.trim()}|${params.paymentsSessionId.trim()}`
  const expectedHex = crypto
    .createHmac('sha256', params.signingKey.trim())
    .update(payload)
    .digest('hex')

  return timingSafeHexOrBase64Equal(expectedHex, params.signature)
}

/**
 * Verifies Zoho Payments webhook signature header (`X-Zoho-Webhook-Signature` or `t=...,v=...`).
 */
export function verifyZohoWebhookSignature(params: {
  rawBody: string | Buffer
  signatureHeader: string
  webhookSigningKey: string
}): boolean {
  if (!params.signatureHeader?.trim() || !params.webhookSigningKey?.trim()) {
    return false
  }

  const rawText = Buffer.isBuffer(params.rawBody)
    ? params.rawBody.toString('utf8')
    : params.rawBody

  let candidateSig = params.signatureHeader.trim()
  let signedPayload = rawText

  // Support Zoho's optional timestamped format: `t=1700000000,v=<hmac>`
  if (candidateSig.includes('t=') && candidateSig.includes('v=')) {
    const parts = Object.fromEntries(
      candidateSig.split(',').map((segment) => {
        const [k, ...rest] = segment.split('=')
        return [k.trim(), rest.join('=').trim()]
      }),
    )
    if (parts.t && parts.v) {
      signedPayload = `${parts.t}.${rawText}`
      candidateSig = parts.v
    }
  }

  const expectedHex = crypto
    .createHmac('sha256', params.webhookSigningKey.trim())
    .update(signedPayload)
    .digest('hex')

  return timingSafeHexOrBase64Equal(expectedHex, candidateSig)
}

async function getZohoPaymentsAccessToken(
  options: ZohoPaymentsProviderOptions,
  forceRefresh = false,
): Promise<string> {
  if (!forceRefresh && cachedToken && Date.now() < cachedToken.expiresAtMs) {
    return cachedToken.token
  }

  if (options.clientId && options.clientSecret && options.refreshToken) {
    const domain = normalizeZohoPaymentsDomain(options.domain)
    const accountsUrl = DOMAIN_ACCOUNTS_URLS[domain]
    const body = new URLSearchParams({
      refresh_token: options.refreshToken,
      client_id: options.clientId,
      client_secret: options.clientSecret,
      grant_type: 'refresh_token',
    })

    const res = await fetch(`${accountsUrl}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })

    const data = (await res.json().catch(() => null)) as {
      access_token?: string
      expires_in?: number
      error?: string
    } | null

    if (!res.ok || !data?.access_token) {
      throw new Error(
        `Zoho Payments OAuth token refresh failed: ${data?.error || `HTTP ${res.status}`}`,
      )
    }

    const ttlMs = Math.max(60, (data.expires_in || 3600) - 120) * 1000
    cachedToken = { token: data.access_token, expiresAtMs: Date.now() + ttlMs }
    return data.access_token
  }

  if (options.accessToken?.trim()) {
    return options.accessToken.trim()
  }

  throw new Error('Zoho Payments server OAuth credentials are not configured.')
}

export function validateVerifiedPaymentAgainstExpected(params: {
  payment: ZohoVerifiedPaymentDetails
  expectedAmount: number
  expectedCurrency: string
}): { ok: boolean; reason?: string } {
  if (!params.payment.verified) {
    return { ok: false, reason: params.payment.reason || 'Payment is not verified.' }
  }

  const normalizedStatus = params.payment.status.trim().toLowerCase()
  if (!PAID_STATUSES.has(normalizedStatus)) {
    return {
      ok: false,
      reason: `Payment status "${params.payment.status}" is not a settled paid state.`,
    }
  }

  if (
    params.payment.currency.trim().toUpperCase() !==
    params.expectedCurrency.trim().toUpperCase()
  ) {
    return {
      ok: false,
      reason: `Currency mismatch: expected ${params.expectedCurrency.toUpperCase()}, received ${params.payment.currency.toUpperCase()}.`,
    }
  }

  if (Math.abs(params.payment.amount - params.expectedAmount) > 0.01) {
    return {
      ok: false,
      reason: `Amount mismatch: expected ${params.expectedAmount.toFixed(2)}, verified ${params.payment.amount.toFixed(2)}.`,
    }
  }

  return { ok: true }
}

/**
 * Retrieves a payment directly from Zoho Payments API to verify funds were genuinely settled.
 */
export async function fetchAndVerifyZohoPayment(
  options: ZohoPaymentsProviderOptions,
  paymentId: string,
): Promise<ZohoVerifiedPaymentDetails> {
  assertSafeZohoPaymentsMode(options)

  if (!isValidZohoPaymentId(paymentId)) {
    return {
      verified: false,
      paymentId: String(paymentId || ''),
      status: 'invalid',
      amount: 0,
      currency: 'INR',
      reason: 'Invalid Zoho payment ID format.',
    }
  }

  if (!options.accountId?.trim()) {
    throw new Error('ZOHO_PAYMENTS_ACCOUNT_ID is required to verify Zoho Payments.')
  }

  const domain = normalizeZohoPaymentsDomain(options.domain)
  const baseUrl = DOMAIN_PAYMENTS_URLS[domain]
  const url = `${baseUrl}/payments/${encodeURIComponent(paymentId)}?account_id=${encodeURIComponent(options.accountId)}`

  const requestWithToken = async (forceRefresh: boolean) => {
    const token = await getZohoPaymentsAccessToken(options, forceRefresh)
    return fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        Accept: 'application/json',
      },
    })
  }

  let response = await requestWithToken(false)
  if (response.status === 401 && options.refreshToken) {
    response = await requestWithToken(true)
  }

  const payload = (await response.json().catch(() => null)) as {
    payment?: {
      payment_id?: string
      payments_session_id?: string
      status?: string
      amount?: number | string
      currency?: string
      payment_method?: { type?: string }
    }
    message?: string
  } | null

  if (!response.ok || !payload?.payment) {
    return {
      verified: false,
      paymentId,
      status: 'unverified',
      amount: 0,
      currency: 'INR',
      reason: payload?.message || `Zoho Payments verification failed (HTTP ${response.status}).`,
    }
  }

  const p = payload.payment
  const parsedAmount =
    typeof p.amount === 'number' ? p.amount : Number.parseFloat(String(p.amount || '0'))
  const status = (p.status || 'unknown').toLowerCase()
  const verified = PAID_STATUSES.has(status) && Number.isFinite(parsedAmount) && parsedAmount > 0

  return {
    verified,
    paymentId: p.payment_id || paymentId,
    paymentsSessionId: p.payments_session_id,
    status,
    amount: Number.isFinite(parsedAmount) ? Number(parsedAmount.toFixed(2)) : 0,
    currency: (p.currency || 'INR').toUpperCase(),
    paymentMethodType: p.payment_method?.type,
    ...(verified ? {} : { reason: `Zoho payment status is "${status}", not settled.` }),
  }
}
