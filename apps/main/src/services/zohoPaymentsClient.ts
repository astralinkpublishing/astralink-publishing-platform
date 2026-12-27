import type {
  OrderDownstreamSyncState,
  PaymentOrderStatus,
} from '../../server/zoho-payments/reconciliation';

const ZOHO_WIDGET_SCRIPT_URL = 'https://static.zohocdn.com/zpay/zpay-js/v1/zpayments.js';

export interface ZohoPublicCapabilities {
  zohoPaymentsConfigured: boolean;
  medusaCartConfigured: boolean;
  agreementServiceConfigured: boolean;
  zohoBooksConfigured: boolean;
  ppmsOnboardingConfigured: boolean;
}

export interface ZohoPublicConfig {
  configured: boolean;
  domain: 'IN' | 'US';
  env: 'sandbox' | 'live';
  isTestMode: boolean;
  sandboxOnly?: boolean;
  currency: 'INR' | 'USD';
  accountId: string;
  apiKey: string;
  missingVars: string[];
  capabilities?: ZohoPublicCapabilities;
}

export interface CreatePlanSessionCustomer {
  name: string;
  email: string;
  phone: string;
  whatsapp?: string;
  billingAddress?: string;
  gstin?: string;
  userId?: string;
  bookTitle: string;
  manuscriptStatus: string;
  genre?: string;
  language?: string;
  penName?: string;
  wordCount?: string;
  publishTimeline?: string;
  message?: string;
}

export interface PlanPaymentSessionResponse {
  replayed?: boolean;
  orderId: string;
  paymentsSessionId: string;
  amount: string;
  baseAmount: number;
  discountAmount?: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  currency: 'INR';
  description: string;
  planId: string;
  planName: string;
  intentRef?: string;
  agreementId?: string;
  domain: 'IN' | 'US';
  isTestMode: boolean;
}

export interface VerifiedPlanPaymentReceipt {
  verified: boolean;
  status: PaymentOrderStatus;
  orderType?: 'plan' | 'book';
  orderId: string;
  applicationId: string;
  intentRef?: string;
  agreementId?: string;
  paymentId?: string;
  paymentsSessionId: string;
  planId: string;
  planName: string;
  planSubtitle?: string;
  bookTitle?: string;
  edition?: 'paperback' | 'ebook';
  quantity?: number;
  baseAmount: number;
  discountAmount?: number;
  gstRatePercent?: number;
  gstAmount: number;
  totalAmount: number;
  currency: 'INR';
  paymentMethodType: string;
  env: 'sandbox' | 'live';
  paidAt?: string;
  createdAt?: string;
  updatedAt?: string;
  lastFailureReason?: string;
  medusaCartId?: string;
  medusaOrderId?: string;
  medusaDisplayId?: number;
  zohoBooksInvoiceId?: string;
  zohoBooksInvoiceNumber?: string;
  zohoBooksInvoiceUrl?: string;
  zohoBooksCustomerId?: string;
  zohoBooksStatus?: string;
  invoiceReady?: boolean;
  syncNeedsRetry?: boolean;
  downstreamSync?: OrderDownstreamSyncState;
}

export interface AccountOrderSummary {
  verified: boolean;
  status: PaymentOrderStatus;
  orderType: 'plan' | 'book';
  orderId: string;
  intentRef?: string;
  agreementId?: string;
  paymentId?: string;
  planId: string;
  planName: string;
  planSubtitle?: string;
  bookTitle?: string;
  edition?: 'paperback' | 'ebook';
  quantity: number;
  baseAmount: number;
  discountAmount?: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  currency: 'INR';
  paymentMethodType: string;
  env: 'sandbox' | 'live';
  paidAt?: string;
  createdAt?: string;
  updatedAt?: string;
  lastFailureReason?: string;
  medusaOrderId?: string;
  medusaDisplayId?: number;
  zohoBooksInvoiceId?: string;
  zohoBooksInvoiceNumber?: string;
  zohoBooksInvoiceUrl?: string;
  zohoBooksStatus?: string;
  invoiceReady: boolean;
  syncNeedsRetry: boolean;
  downstreamSync: OrderDownstreamSyncState;
}

interface ZohoWidgetResponse {
  payment_id?: string;
  signature?: string;
  message?: string;
}

interface ZohoWidgetInstance {
  requestPaymentMethod: (options: Record<string, unknown>) => Promise<ZohoWidgetResponse>;
  close: () => void;
}

interface ZohoPaymentsConstructor {
  new (options: {
    account_id: string;
    domain: 'IN' | 'US';
    otherOptions: {
      api_key: string;
      is_test_mode?: boolean;
    };
  }): ZohoWidgetInstance;
}

declare global {
  interface Window {
    ZPayments?: ZohoPaymentsConstructor;
  }
}

export class ZohoCheckoutError extends Error {
  readonly code: string;
  readonly missingVars?: string[];
  readonly order?: VerifiedPlanPaymentReceipt;

  constructor(
    message: string,
    code = 'checkout_error',
    missingVars?: string[],
    order?: VerifiedPlanPaymentReceipt,
  ) {
    super(message);
    this.name = 'ZohoCheckoutError';
    this.code = code;
    this.missingVars = missingVars;
    this.order = order;
  }
}

export function generateCheckoutIdempotencyKey(intentRef: string): string {
  const cleanRef = intentRef.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'INT';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(16).slice(2, 14);
  return `idem_${cleanRef}_${rand}`.slice(0, 96);
}

let scriptLoadPromise: Promise<void> | null = null;

export function loadZohoPaymentsScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new ZohoCheckoutError('Browser environment is required for checkout.'));
  }
  if (typeof window.ZPayments === 'function') {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${ZOHO_WIDGET_SCRIPT_URL}"]`,
    );
    if (existing) {
      if (typeof window.ZPayments === 'function') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          scriptLoadPromise = null;
          reject(
            new ZohoCheckoutError(
              'Could not load Zoho Payments Checkout Widget. Please check your connection and try again.',
              'script_load_failed',
            ),
          );
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = ZOHO_WIDGET_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (typeof window.ZPayments === 'function') {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(
          new ZohoCheckoutError(
            'Zoho Payments SDK loaded but did not initialize cleanly.',
            'sdk_init_failed',
          ),
        );
      }
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(
        new ZohoCheckoutError(
          'Could not load Zoho Payments Checkout Widget. Please check your network or ad blocker and try again.',
          'script_load_failed',
        ),
      );
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export async function fetchZohoPublicConfig(): Promise<ZohoPublicConfig> {
  const response = await fetch('/api/payments/zoho/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new ZohoCheckoutError('Could not load payment gateway configuration.', 'config_fetch_failed');
  }
  return (await response.json()) as ZohoPublicConfig;
}

export async function createPlanPaymentSession(input: {
  idToken: string;
  idempotencyKey: string;
  planId: string;
  intentRef: string;
  agreementId: string;
  medusaCartId: string;
  orderId?: string;
  applicationId?: string;
  customer: CreatePlanSessionCustomer;
}): Promise<PlanPaymentSessionResponse> {
  const response = await fetch('/api/payments/zoho/sessions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${input.idToken}`,
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({
      itemType: 'plan',
      planId: input.planId,
      intentRef: input.intentRef,
      agreementId: input.agreementId,
      medusaCartId: input.medusaCartId,
      orderId: input.orderId,
      applicationId: input.applicationId,
      customer: input.customer,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (PlanPaymentSessionResponse & {
        error?: string;
        code?: string;
        missingVars?: string[];
        order?: VerifiedPlanPaymentReceipt;
      })
    | null;

  if (!response.ok || !payload?.paymentsSessionId) {
    throw new ZohoCheckoutError(
      payload?.error || 'Could not initialize payment session. Please try again.',
      payload?.code || 'session_create_failed',
      payload?.missingVars,
      payload?.order,
    );
  }

  return payload;
}

export async function createBookPaymentSession(input: {
  bookId: string;
  edition: 'paperback' | 'ebook';
  quantity: number;
  orderId?: string;
  customer: {
    name: string;
    email?: string;
    phone: string;
    billingAddress?: string;
    gstin?: string;
    userId?: string;
  };
}): Promise<PlanPaymentSessionResponse> {
  const response = await fetch('/api/payments/zoho/sessions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      itemType: 'book',
      bookId: input.bookId,
      edition: input.edition,
      quantity: input.quantity,
      orderId: input.orderId,
      customer: input.customer,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (PlanPaymentSessionResponse & { error?: string; code?: string; missingVars?: string[] })
    | null;

  if (!response.ok || !payload?.paymentsSessionId) {
    throw new ZohoCheckoutError(
      payload?.error || 'Could not initialize book payment session. Please try again.',
      payload?.code || 'session_create_failed',
      payload?.missingVars,
    );
  }

  return payload;
}

export async function verifyPlanPaymentOnServer(input: {
  idToken?: string;
  orderId: string;
  paymentId: string;
  paymentsSessionId: string;
  signature: string;
}): Promise<VerifiedPlanPaymentReceipt> {
  const response = await fetch('/api/payments/zoho/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(input.idToken ? { Authorization: `Bearer ${input.idToken}` } : {}),
    },
    body: JSON.stringify({
      orderId: input.orderId,
      paymentId: input.paymentId,
      paymentsSessionId: input.paymentsSessionId,
      signature: input.signature,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (VerifiedPlanPaymentReceipt & {
        error?: string;
        code?: string;
        order?: VerifiedPlanPaymentReceipt;
      })
    | null;

  if (response.status === 202 && payload?.order) {
    return payload.order;
  }

  if (!response.ok || !payload?.verified) {
    throw new ZohoCheckoutError(
      payload?.error || 'Could not verify your payment with Zoho Payments.',
      payload?.code || 'verification_failed',
      undefined,
      payload?.order,
    );
  }

  return payload;
}

export async function fetchPlanOrderStatus(
  idToken: string,
  orderId: string,
): Promise<VerifiedPlanPaymentReceipt> {
  const response = await fetch(`/api/payments/zoho/orders/${encodeURIComponent(orderId)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await response.json().catch(() => null)) as {
    order?: VerifiedPlanPaymentReceipt;
    error?: string;
    code?: string;
  } | null;

  if (!response.ok || !payload?.order) {
    throw new ZohoCheckoutError(
      payload?.error || 'Could not refresh order status right now.',
      payload?.code || 'order_status_failed',
    );
  }
  return payload.order;
}

export async function fetchMyVerifiedOrders(idToken: string): Promise<AccountOrderSummary[]> {
  const response = await fetch('/api/payments/zoho/orders', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await response.json().catch(() => null)) as {
    orders?: AccountOrderSummary[];
    error?: string;
    code?: string;
  } | null;

  if (!response.ok || !Array.isArray(payload?.orders)) {
    throw new ZohoCheckoutError(
      payload?.error || 'Could not load your verified orders right now.',
      payload?.code || 'orders_fetch_failed',
    );
  }
  return payload.orders;
}

export async function retryOrderDownstreamSync(
  idToken: string,
  orderId: string,
): Promise<VerifiedPlanPaymentReceipt> {
  const response = await fetch(
    `/api/payments/zoho/orders/${encodeURIComponent(orderId)}/sync-retry`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    },
  );
  const payload = (await response.json().catch(() => null)) as {
    order?: VerifiedPlanPaymentReceipt;
    error?: string;
    code?: string;
  } | null;

  if (!response.ok || !payload?.order) {
    throw new ZohoCheckoutError(
      payload?.error || 'Could not retry order synchronization right now.',
      payload?.code || 'sync_retry_failed',
    );
  }
  return payload.order;
}

export async function cancelUnpaidPaymentSession(
  idToken: string,
  orderId: string,
): Promise<VerifiedPlanPaymentReceipt | null> {
  const response = await fetch(
    `/api/payments/zoho/sessions/${encodeURIComponent(orderId)}/cancel`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    },
  );
  const payload = (await response.json().catch(() => null)) as {
    order?: VerifiedPlanPaymentReceipt;
  } | null;
  return response.ok ? (payload?.order ?? null) : null;
}

export async function openZohoCheckoutWidget(params: {
  config: ZohoPublicConfig;
  session: PlanPaymentSessionResponse;
  customer: {
    name: string;
    email: string;
    phone: string;
  };
}): Promise<{ paymentId: string; signature: string; message?: string }> {
  await loadZohoPaymentsScript();

  const ZPaymentsCtor = window.ZPayments;
  if (typeof ZPaymentsCtor !== 'function') {
    throw new ZohoCheckoutError('Zoho Payments widget is unavailable.', 'sdk_unavailable');
  }

  const zpayInstance = new ZPaymentsCtor({
    account_id: params.config.accountId,
    domain: params.config.domain,
    otherOptions: {
      api_key: params.config.apiKey,
      ...(params.config.domain === 'IN' && params.config.isTestMode ? { is_test_mode: true } : {}),
    },
  });

  try {
    const widgetOptions: Record<string, unknown> = {
      payments_session_id: params.session.paymentsSessionId,
      amount: params.session.amount,
      currency_code: params.session.currency,
      currency_symbol: params.session.currency === 'INR' ? '₹' : '$',
      business: 'Astralink Publishing',
      description: params.session.description,
      invoice_number: params.session.orderId,
      address: {
        name: params.customer.name,
        email: params.customer.email,
        phone: params.customer.phone.replace(/\D/g, '').slice(-10) || params.customer.phone,
      },
    };

    if (params.config.domain === 'US') {
      widgetOptions.transaction_type = 'payment';
    }

    const result = await zpayInstance.requestPaymentMethod(widgetOptions);

    if (!result?.payment_id || !result?.signature) {
      throw new ZohoCheckoutError(
        'Payment completed without verification metadata. Please refresh status or contact Astralink support.',
        'incomplete_widget_response',
      );
    }

    return {
      paymentId: result.payment_id,
      signature: result.signature,
      message: result.message,
    };
  } catch (err) {
    if (err instanceof ZohoCheckoutError) {
      throw err;
    }
    const rawErr = err as { code?: string; message?: string } | null;
    const errCode = rawErr?.code || rawErr?.message || 'payment_error';

    if (errCode === 'widget_closed' || rawErr?.message === 'widget_closed') {
      throw new ZohoCheckoutError(
        'Payment window was closed before completion. No charge was confirmed — you can retry safely.',
        'widget_closed',
      );
    }
    if (errCode === 'invalid_payment_session' || errCode === 'session_expired') {
      throw new ZohoCheckoutError(
        'This payment session expired. Start a fresh checkout session to continue.',
        errCode,
      );
    }
    if (errCode === 'paymentmethods_validation') {
      throw new ZohoCheckoutError(
        'No payment methods are currently enabled on the Zoho Payments sandbox account.',
        errCode,
      );
    }
    if (errCode === 'widget_validation_error') {
      throw new ZohoCheckoutError(
        'Temporary issue loading the Zoho Payments widget. Please wait a moment and try again.',
        errCode,
      );
    }

    throw new ZohoCheckoutError(
      rawErr?.message || 'Payment could not be completed. Please try again.',
      errCode,
    );
  } finally {
    try {
      zpayInstance.close();
    } catch {
      // Ignore DOM cleanup errors if widget never mounted
    }
  }
}
