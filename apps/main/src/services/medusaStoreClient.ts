import type {
  MedusaCompletedOrderReceipt,
  MedusaPlanCatalogResponse,
  MedusaPlanCartSummary,
  MedusaPublicConfig,
} from '../lib/medusaPlans';
import type { CreatePlanSessionCustomer } from './zohoPaymentsClient';

export class MedusaClientError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly missingVars?: string[];

  constructor(
    message: string,
    code = 'medusa_client_error',
    statusCode = 500,
    missingVars?: string[],
  ) {
    super(message);
    this.name = 'MedusaClientError';
    this.code = code;
    this.statusCode = statusCode;
    this.missingVars = missingVars;
  }
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  return (await response.json().catch(() => null)) as T | null;
}

export async function fetchMedusaPublicConfig(): Promise<MedusaPublicConfig> {
  const response = await fetch('/api/medusa/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const payload = await parseJsonSafe<MedusaPublicConfig & { error?: string }>(response);
  if (!response.ok || !payload) {
    throw new MedusaClientError(
      payload?.error || 'Could not load Medusa Store configuration.',
      'config_fetch_failed',
      response.status,
    );
  }
  return payload;
}

export async function fetchMedusaPublishingPlans(options?: {
  refresh?: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<MedusaPlanCatalogResponse> {
  const query = options?.refresh || options?.forceRefresh ? '?refresh=true' : '';
  const response = await fetch(`/api/medusa/plans${query}`, {
    signal: options?.signal,
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const payload = await parseJsonSafe<MedusaPlanCatalogResponse & { error?: string }>(response);
  if (!response.ok || !payload || !Array.isArray(payload.plans)) {
    throw new MedusaClientError(
      payload?.error || 'Could not load publishing plans from Medusa Store.',
      'catalog_fetch_failed',
      response.status,
    );
  }
  return payload;
}

export async function createMedusaPlanCartRequest(input: {
  planId: string;
  email?: string;
  promoCode?: string;
  applicationId?: string;
  customer?: Partial<CreatePlanSessionCustomer>;
}): Promise<MedusaPlanCartSummary> {
  const response = await fetch('/api/medusa/carts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(input),
  });

  const payload = await parseJsonSafe<
    MedusaPlanCartSummary & { error?: string; code?: string; missingVars?: string[] }
  >(response);

  if (!response.ok || !payload?.cartId) {
    throw new MedusaClientError(
      payload?.error || 'Could not initialize Medusa cart for this plan.',
      payload?.code || 'cart_create_failed',
      response.status,
      payload?.missingVars,
    );
  }

  return payload;
}

export async function applyMedusaPromoCodeRequest(
  cartId: string,
  code: string,
): Promise<MedusaPlanCartSummary> {
  const response = await fetch(`/api/medusa/carts/${encodeURIComponent(cartId)}/promotions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ code }),
  });

  const payload = await parseJsonSafe<
    MedusaPlanCartSummary & { error?: string; code?: string }
  >(response);

  if (!response.ok || !payload?.cartId) {
    throw new MedusaClientError(
      payload?.error || 'This promo code could not be applied.',
      payload?.code || 'promo_apply_failed',
      response.status,
    );
  }

  return payload;
}

export async function removeMedusaPromoCodeRequest(
  cartId: string,
  code: string,
): Promise<MedusaPlanCartSummary> {
  const response = await fetch(
    `/api/medusa/carts/${encodeURIComponent(cartId)}/promotions/${encodeURIComponent(code)}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    },
  );

  const payload = await parseJsonSafe<
    MedusaPlanCartSummary & { error?: string; code?: string }
  >(response);

  if (!response.ok || !payload?.cartId) {
    throw new MedusaClientError(
      payload?.error || 'Could not remove promo code.',
      payload?.code || 'promo_remove_failed',
      response.status,
    );
  }

  return payload;
}

export async function completeMedusaPlanCartRequest(
  cartId: string,
  input: {
    email: string;
    applicationId?: string;
    providerId?: string;
    customer?: Partial<CreatePlanSessionCustomer>;
  },
): Promise<MedusaCompletedOrderReceipt> {
  const response = await fetch(`/api/medusa/carts/${encodeURIComponent(cartId)}/complete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(input),
  });

  const payload = await parseJsonSafe<
    MedusaCompletedOrderReceipt & { error?: string; code?: string; missingVars?: string[] }
  >(response);

  if (!response.ok || !payload?.orderId) {
    throw new MedusaClientError(
      payload?.error || 'Could not complete your Medusa Store order.',
      payload?.code || 'cart_complete_failed',
      response.status,
      payload?.missingVars,
    );
  }

  return payload;
}

export interface MedusaSyncedCustomer {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  firebaseUid?: string;
  authMethod?: string;
}

export interface MedusaCustomerSyncResponse {
  synced: boolean;
  configured?: boolean;
  uid?: string;
  customer: MedusaSyncedCustomer | null;
}

export interface BookstoreShippingQuote {
  serviceable: boolean;
  pincode: string;
  deliveryClass: 'digital_only' | 'retail_physical' | 'mixed' | 'author_copies';
  zoneId: string;
  zoneName: string;
  methodId: string;
  methodName: string;
  carrier: string;
  estimatedDays: string;
  totalWeightGrams: number;
  shippingInr: number;
  freeShippingApplied: boolean;
  freeThresholdInr: number;
  reason?: string;
}

export interface MedusaBookstoreCartResponse {
  cartId: string;
  channel: 'bookstore';
  regionId: string;
  currencyCode: string;
  ownerUid: string;
  medusaCustomerId?: string;
  mergedFromGuestCartId?: string;
  items: Array<{
    variantId: string;
    title: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    format?: 'paperback' | 'hardcover' | 'ebook';
  }>;
  promotions?: Array<{ code: string; value?: number; type?: string }>;
  subtotal: number;
  discountTotal?: number;
  shippingTotal?: number;
  taxTotal: number;
  total: number;
  shippingQuote?: BookstoreShippingQuote;
  checkoutEnabled: false;
  updatedAt: string;
}

export interface CustomerMedusaOrderRecord {
  id: string;
  orderNumber: string;
  classification: 'publishing' | 'bookstore';
  currencyCode: 'INR';
  items: Array<{
    id: string;
    title: string;
    variantId: string;
    sku: string;
    format: 'paperback' | 'hardcover' | 'ebook' | 'publishing_plan';
    quantity: number;
    unitPriceInr: number;
    lineTotalInr: number;
  }>;
  subtotalInr: number;
  discountInr: number;
  shippingInr: number;
  taxInr: number;
  totalInr: number;
  paidAmountInr: number;
  outstandingBalanceInr: number;
  paymentStatus:
    | 'pending_payment'
    | 'partially_paid'
    | 'paid'
    | 'refund_requested'
    | 'partially_refunded'
    | 'refunded'
    | 'cancelled';
  fulfilmentStatus:
    | 'pending_payment'
    | 'confirmed'
    | 'processing'
    | 'packed'
    | 'shipped'
    | 'delivered'
    | 'cancelled'
    | 'returned';
  shippingAddressSummary: string;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  digitalEntitlements?: Array<{
    id: string;
    title: string;
    format: 'ebook';
    status: 'locked' | 'eligible' | 'issued' | 'revoked';
    issuedAt?: string;
    accessCodeRef?: string;
  }>;
  customerRequest?: {
    type: 'cancel' | 'return';
    reason: string;
    status: 'requested' | 'approved' | 'rejected';
    requestedAt: string;
  };
  agreementId?: string;
  canRequestCancel?: boolean;
  canRequestReturn?: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function fetchMedusaCustomerIdentityRequest(
  idToken: string,
): Promise<MedusaCustomerSyncResponse> {
  const response = await fetch('/api/medusa/customers/me', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
  });
  const payload = await parseJsonSafe<MedusaCustomerSyncResponse & { error?: string; code?: string }>(
    response,
  );
  if (!response.ok || !payload) {
    throw new MedusaClientError(
      payload?.error || 'Could not look up Medusa customer identity.',
      payload?.code || 'customer_lookup_failed',
      response.status,
    );
  }
  return payload;
}

export async function syncMedusaCustomerIdentityRequest(
  idToken: string,
  profile: { displayName?: string; phone?: string },
): Promise<MedusaCustomerSyncResponse> {
  const response = await fetch('/api/medusa/customers/sync', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(profile),
  });
  const payload = await parseJsonSafe<MedusaCustomerSyncResponse & { error?: string; code?: string }>(
    response,
  );
  if (!response.ok || !payload) {
    throw new MedusaClientError(
      payload?.error || 'Could not synchronize Medusa customer identity.',
      payload?.code || 'customer_sync_failed',
      response.status,
    );
  }
  return payload;
}

export async function prepareMedusaBookstoreCartRequest(
  idToken: string | null,
  items: Array<{
    bookId: string;
    editionId: string;
    variantId: string;
    quantity: number;
    format?: 'paperback' | 'hardcover' | 'ebook';
  }>,
  options?: {
    guestCartId?: string;
    promoCode?: string;
    shippingAddress?: { pincode?: string; city?: string; state?: string; line1?: string };
  },
): Promise<MedusaBookstoreCartResponse> {
  const response = await fetch('/api/medusa/bookstore/cart', {
    method: 'POST',
    headers: {
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      items,
      ...(options?.guestCartId ? { guestCartId: options.guestCartId } : {}),
      ...(options?.promoCode ? { promoCode: options.promoCode } : {}),
      ...(options?.shippingAddress ? { shippingAddress: options.shippingAddress } : {}),
    }),
  });
  const payload = await parseJsonSafe<
    MedusaBookstoreCartResponse & { error?: string; code?: string }
  >(response);
  if (!response.ok || !payload?.cartId) {
    throw new MedusaClientError(
      payload?.error || 'Could not prepare Bookstore cart.',
      payload?.code || 'bookstore_cart_failed',
      response.status,
    );
  }
  return payload;
}

export async function fetchBookstoreShippingQuoteRequest(input: {
  pincode?: string;
  subtotalInr: number;
  items: Array<{ format: 'paperback' | 'hardcover' | 'ebook'; quantity: number }>;
}): Promise<{ quote: BookstoreShippingQuote }> {
  const response = await fetch('/api/medusa/bookstore/shipping-quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  const payload = await parseJsonSafe<{ quote?: BookstoreShippingQuote; error?: string; code?: string }>(
    response,
  );
  if (!response.ok || !payload?.quote) {
    throw new MedusaClientError(
      payload?.error || 'Could not calculate shipping quote.',
      payload?.code || 'shipping_quote_failed',
      response.status,
    );
  }
  return { quote: payload.quote };
}

export async function fetchMyMedusaOrdersRequest(
  idToken: string,
): Promise<CustomerMedusaOrderRecord[]> {
  const response = await fetch('/api/medusa/orders', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
  });
  const payload = await parseJsonSafe<{
    orders?: CustomerMedusaOrderRecord[];
    error?: string;
    code?: string;
  }>(response);
  if (!response.ok || !payload) {
    throw new MedusaClientError(
      payload?.error || 'Could not load commerce orders.',
      payload?.code || 'orders_fetch_failed',
      response.status,
    );
  }
  return Array.isArray(payload.orders) ? payload.orders : [];
}

export async function submitMyOrderRequest(
  idToken: string,
  orderId: string,
  input: { type: 'cancel' | 'return'; reason: string },
): Promise<CustomerMedusaOrderRecord> {
  const response = await fetch(`/api/medusa/orders/${encodeURIComponent(orderId)}/request`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(input),
  });
  const payload = await parseJsonSafe<{
    order?: CustomerMedusaOrderRecord;
    error?: string;
    code?: string;
  }>(response);
  if (!response.ok || !payload?.order) {
    throw new MedusaClientError(
      payload?.error || 'Could not submit your order request.',
      payload?.code || 'order_request_failed',
      response.status,
    );
  }
  return payload.order;
}

