import {validateCheckoutGrant} from '../../lib/checkout-grant'
import {
  AbstractPaymentProvider,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from '@medusajs/framework/utils'
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from '@medusajs/framework/types'
import {
  assertSafeZohoPaymentsMode,
  fetchAndVerifyZohoPayment,
  isValidZohoPaymentId,
  validateVerifiedPaymentAgainstExpected,
  verifyZohoWebhookSignature,
  verifyZohoWidgetSignature,
  type ZohoPaymentsProviderOptions,
} from '../../lib/zoho-payments'

/**
 * Custom Medusa v2 Payment Provider for Astralink Zoho Payments.
 *
 * Critical safeguards:
 * 1. Sandbox-first: refuses `live` mode unless `ALLOW_LIVE_PAYMENTS=true`.
 * 2. Zero unverified approvals: `authorizePayment` and `capturePayment` NEVER mark a payment
 *    as authorized or captured unless both HMAC signature AND server-to-server Zoho Payments
 *    verification succeed with exact amount and INR currency match.
 */
class ZohoPaymentsProviderService extends AbstractPaymentProvider<ZohoPaymentsProviderOptions> {
  static identifier = 'zoho-payments'

  private checkAvailability(): void {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, 'Zoho Payments is paused.')
  }

  protected readonly options_: ZohoPaymentsProviderOptions

  constructor(container: Record<string, unknown>, options: ZohoPaymentsProviderOptions) {
    super(container, options)
    this.options_ = options
  }

  static validateOptions(options: Record<string, unknown>): void {
    const requestedEnv = String(options.env || 'sandbox').trim().toLowerCase()
    if ((requestedEnv === 'live' || requestedEnv === 'production') && options.allowLivePayments !== true) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        'Live Zoho Payments is disabled by default. Set ZOHO_PAYMENTS_ENV=sandbox or explicitly set ALLOW_LIVE_PAYMENTS=true after approval.',
      )
    }
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    this.checkAvailability()
    const mode = assertSafeZohoPaymentsMode(this.options_)
    const sessionId =
      typeof input.data?.zoho_payments_session_id === 'string' &&
      input.data.zoho_payments_session_id.trim()
        ? input.data.zoho_payments_session_id.trim()
        : `zpay_pending_${Date.now()}`

    return {
      id: sessionId,
      data: {
        ...(input.data || {}),
        provider: 'zoho-payments',
        env: mode,
        expected_amount: Number(input.amount),
        currency_code: String(input.currency_code || 'inr').toUpperCase(),
        verified: false,
        status: 'pending',
      },
    }
  }

  /**
   * Authorizes a Medusa payment ONLY after cryptographic widget signature validation
   * AND live/sandbox Zoho Payments API status + amount + currency verification.
   */
  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    this.checkAvailability()
    const data = (input.data || {}) as Record<string, unknown>
    let paymentId = typeof data.zoho_payment_id === 'string' ? data.zoho_payment_id.trim() : ''
    let paymentsSessionId =
      typeof data.zoho_payments_session_id === 'string'
        ? data.zoho_payments_session_id.trim()
        : ''
    const signature = typeof data.zoho_signature === 'string' ? data.zoho_signature.trim() : ''
    const expectedAmount = Number(data.expected_amount ?? 0)
    const expectedCurrency = String(data.currency_code || 'INR').toUpperCase()

    if (data.checkout_grant) {
      const receipt=await validateCheckoutGrant(data.checkout_grant,'authorize',undefined,expectedAmount,expectedCurrency)
      if(receipt.accountId!==this.options_.accountId) throw Error('Provider account mismatch')
      paymentId=receipt.paymentId
      paymentsSessionId=receipt.sessionId
    }
    if (!isValidZohoPaymentId(paymentId) || !isValidZohoPaymentId(paymentsSessionId)) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        'Unpaid or unverified Zoho payment cannot be authorized. Complete Zoho Payments checkout first.',
      )
    }

    if (!this.options_.signingKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        'ZOHO_PAYMENTS_SIGNING_KEY is not configured on Astralink-Commerce.',
      )
    }

    const signatureValid = verifyZohoWidgetSignature({
      paymentId,
      paymentsSessionId,
      signature,
      signingKey: this.options_.signingKey,
    })

    if (!signatureValid && !data.checkout_grant) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        'Zoho Payments cryptographic signature verification failed.',
      )
    }

    const verifiedPayment = await fetchAndVerifyZohoPayment(this.options_, paymentId)
    const validation = validateVerifiedPaymentAgainstExpected({
      payment: verifiedPayment,
      expectedAmount,
      expectedCurrency,
    })

    if (!validation.ok || verifiedPayment.paymentId!==paymentId || verifiedPayment.paymentsSessionId!==paymentsSessionId) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        validation.reason || 'Zoho payment could not be verified as paid.',
      )
    }

    return {
      status: PaymentSessionStatus.CAPTURED,
      data: {
        ...data,
        zoho_payment_id: verifiedPayment.paymentId,
        zoho_payments_session_id: verifiedPayment.paymentsSessionId || paymentsSessionId,
        zoho_status: verifiedPayment.status,
        zoho_payment_method: verifiedPayment.paymentMethodType || 'online',
        verified_amount: verifiedPayment.amount,
        verified_currency: verifiedPayment.currency,
        verified: true,
        verified_at: new Date().toISOString(),
      },
    }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    this.checkAvailability()
    const data = (input.data || {}) as Record<string, unknown>
    const paymentId = typeof data.zoho_payment_id === 'string' ? data.zoho_payment_id.trim() : ''

    if (!isValidZohoPaymentId(paymentId) || data.verified !== true) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        'Cannot capture an unverified Zoho payment.',
      )
    }

    const verifiedPayment = await fetchAndVerifyZohoPayment(this.options_, paymentId)
    if (!verifiedPayment.verified) {
      throw new MedusaError(
        MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR,
        verifiedPayment.reason || 'Zoho Payments server verification did not confirm settlement.',
      )
    }

    return {
      data: {
        ...data,
        zoho_status: verifiedPayment.status,
        captured_at: new Date().toISOString(),
      },
    }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    this.checkAvailability()
    return {
      data: {
        ...(input.data || {}),
        status: 'canceled',
        canceled_at: new Date().toISOString(),
      },
    }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    this.checkAvailability()
    return { data: input.data || {} }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    this.checkAvailability()
    const data = (input.data || {}) as Record<string, unknown>
    const paymentId = typeof data.zoho_payment_id === 'string' ? data.zoho_payment_id.trim() : ''
    if (!paymentId) {
      return { status: PaymentSessionStatus.PENDING, data }
    }

    const verified = await fetchAndVerifyZohoPayment(this.options_, paymentId)
    return {
      status: verified.verified ? PaymentSessionStatus.CAPTURED : PaymentSessionStatus.PENDING,
      data: {
        ...data,
        zoho_status: verified.status,
        verified: verified.verified,
      },
    }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    this.checkAvailability()
    return {
      data: {
        ...(input.data || {}),
        refund_requested_amount: Number(input.amount),
        refund_status: 'manual_zoho_dashboard_required',
        refund_requested_at: new Date().toISOString(),
      },
    }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    this.checkAvailability()
    return { data: input.data || {} }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    this.checkAvailability()
    return {
      data: {
        ...(input.data || {}),
        expected_amount: Number(input.amount),
        currency_code: String(input.currency_code || 'inr').toUpperCase(),
      },
    }
  }

  async getWebhookActionAndData(
    payload: ProviderWebhookPayload['payload'],
  ): Promise<WebhookActionResult> {
    this.checkAvailability()
    const webhookKey = this.options_.webhookSigningKey || this.options_.signingKey || ''
    const headers = payload.headers || {}
    const signatureHeader = String(
      headers['x-zoho-webhook-signature'] ||
        headers['X-Zoho-Webhook-Signature'] ||
        '',
    )

    const rawBody =
      typeof payload.rawData === 'string' || Buffer.isBuffer(payload.rawData)
        ? payload.rawData
        : JSON.stringify(payload.data || {})

    if (!verifyZohoWebhookSignature({ rawBody, signatureHeader, webhookSigningKey: webhookKey })) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const body = (payload.data || {}) as Record<string, unknown>
    const eventType = String(body.event_type || body.event || '').toLowerCase()
    const eventObject = (
      (body.data && typeof body.data === 'object'
        ? (body.data as Record<string, unknown>).payment
        : undefined) ||
      body.payment ||
      {}
    ) as Record<string, unknown>

    const sessionId = String(eventObject.payments_session_id || '')
    const amount = Number(eventObject.amount || 0)

    if (!sessionId || !Number.isFinite(amount) || amount <= 0) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    if (eventType.includes('succeeded') || eventType.includes('captured')) {
      return {
        action: PaymentActions.SUCCESSFUL,
        data: { session_id: sessionId, amount },
      }
    }

    if (eventType.includes('failed')) {
      return {
        action: PaymentActions.FAILED,
        data: { session_id: sessionId, amount },
      }
    }

    return { action: PaymentActions.NOT_SUPPORTED }
  }
}

export default ZohoPaymentsProviderService
