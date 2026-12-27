import { PUBLISHING_PLANS, type PublishingPlan } from '../../src/data/publishingData';
import type {
  MedusaCompletedOrderReceipt,
  MedusaPlanCatalogResponse,
  MedusaPlanCartSummary,
} from '../../src/lib/medusaPlans';
import {
  evaluateMedusaStoreConfig,
  loadMedusaStoreConfig,
  type MedusaStoreConfig,
} from './config';
import {
  mapMedusaCartToSummary,
  mergeMedusaProductsIntoPlans,
  type MedusaStoreCart,
  type MedusaStoreProduct,
} from './mapper';
import {
  calculateShippingQuote,
  type ShippingConfigState,
  type ShippingQuoteResult,
} from './shippingEngine';
import type {
  CommerceFulfilmentStatus,
  CommerceOrderClassification,
  CommerceOrderRecord,
  CommercePaymentStatus,
} from './ordersService';
import { fetchMedusaWithColdStartHandling } from './httpRetry';

export class MedusaStoreApiError extends Error {
  readonly statusCode: number;
  readonly medusaType?: string;

  constructor(message: string, statusCode = 502, medusaType?: string) {
    super(message);
    this.name = 'MedusaStoreApiError';
    this.statusCode = statusCode;
    this.medusaType = medusaType;
  }
}

interface MedusaRegion {
  id: string;
  name?: string;
  currency_code?: string;
  countries?: Array<{ iso_2?: string }>;
}

interface MedusaCatalogCacheEntry {
  cacheKey: string;
  expiresAtMs: number;
  response: MedusaPlanCatalogResponse;
}

const CATALOG_CACHE_TTL_MS = 60_000;

let catalogCache: MedusaCatalogCacheEntry | null = null;

function buildCacheKey(config: MedusaStoreConfig): string {
  return [
    config.backendUrl,
    config.regionId,
    config.currencyCode,
    config.collectionHandle,
    config.categoryHandle,
  ].join('|');
}

export function clearMedusaCatalogCache(): void {
  catalogCache = null;
}

async function medusaStoreRequest<T>(
  config: MedusaStoreConfig,
  method: 'GET' | 'POST' | 'DELETE',
  storePath: string,
  body?: Record<string, unknown>,
  checkoutGrant?: string,
): Promise<T> {
  if (!config.backendUrl || !config.publishableKey) {
    throw new MedusaStoreApiError(
      'Medusa Store API credentials are not configured on the server.',
      503,
      'MEDUSA_CONFIG_INCOMPLETE',
    );
  }

  const normalizedPath = storePath.startsWith('/') ? storePath : `/${storePath}`;
  const url = `${config.backendUrl}${normalizedPath}`;

  const internalRoute = /^\/store\/(?:carts|payment-collections)(?:\/|\?|$)/.test(normalizedPath);
  const internalToken = internalRoute ? (process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN || '').trim() : '';
  if(internalRoute) {
    const target = new URL(url);
    if(!/^[A-Za-z0-9_-]{32,128}$/.test(internalToken) ||
      (target.protocol !== 'https:' && !(target.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(target.hostname)))) {
      throw new MedusaStoreApiError('Secure internal commerce transport is not configured.',503,'INTERNAL_COMMERCE_UNAVAILABLE');
    }
  }
  try {
    const response = await fetchMedusaWithColdStartHandling(url, {
      method,
      headers: {
        'x-publishable-api-key': config.publishableKey,
        ...(internalRoute ? {'x-astralink-commerce-token':internalToken} : {}),
        ...(internalRoute && checkoutGrant ? {'x-astralink-checkout-grant':checkoutGrant} : {}),
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const parsed = (await response.json().catch(() => null)) as
      | (T & { message?: string; type?: string })
      | null;

    if (!response.ok || !parsed) {
      const safeMessage =
        typeof parsed?.message === 'string' && parsed.message.trim()
          ? parsed.message.trim().slice(0, 240)
          : `Medusa Store API request failed (HTTP ${response.status}).`;
      const isInventoryConflict =
        parsed?.type === 'insufficient_inventory' ||
        /insufficient inventory|does not have the required inventory|out of stock/i.test(safeMessage);
      throw new MedusaStoreApiError(
        isInventoryConflict
          ? 'Requested quantity exceeds available Bookstore inventory for one or more editions.'
          : safeMessage,
        isInventoryConflict
          ? 409
          : response.status >= 400 && response.status < 500
            ? response.status
            : 502,
        isInventoryConflict ? 'INSUFFICIENT_INVENTORY' : parsed?.type,
      );
    }

    return parsed;
  } catch (err) {
    if (err instanceof MedusaStoreApiError) {
      throw err;
    }
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new MedusaStoreApiError(
        'Commerce service is starting up or timed out. Please retry in a moment.',
        504,
        'timeout',
      );
    }
    throw new MedusaStoreApiError(
      'Unable to reach Medusa Store API right now.',
      502,
      'network_error',
    );
  }
}

export async function resolveMedusaRegion(
  config: MedusaStoreConfig,
): Promise<{ regionId: string; currencyCode: string }> {
  const data = await medusaStoreRequest<{ regions?: MedusaRegion[] }>(
    config,
    'GET',
    '/store/regions?limit=20',
  );

  const regions = data.regions || [];
  if (config.regionId) {
    const exact = regions.find((r) => r.id === config.regionId);
    if (exact) {
      return {
        regionId: exact.id,
        currencyCode: (exact.currency_code || config.currencyCode || 'inr').toUpperCase(),
      };
    }
    return {
      regionId: config.regionId,
      currencyCode: (config.currencyCode || 'inr').toUpperCase(),
    };
  }

  const preferredCurrency = config.currencyCode.toLowerCase();
  const byCurrency = regions.find(
    (r) => (r.currency_code || '').toLowerCase() === preferredCurrency,
  );
  if (byCurrency) {
    return {
      regionId: byCurrency.id,
      currencyCode: (byCurrency.currency_code || preferredCurrency).toUpperCase(),
    };
  }

  const byIndia = regions.find((r) =>
    r.countries?.some((c) => (c.iso_2 || '').toLowerCase() === 'in'),
  );
  if (byIndia) {
    return {
      regionId: byIndia.id,
      currencyCode: (byIndia.currency_code || 'inr').toUpperCase(),
    };
  }

  const first = regions[0];
  if (!first?.id) {
    throw new MedusaStoreApiError(
      'No active Store Regions were found in Medusa. Create an INR/India region in Medusa Admin.',
      502,
      'missing_region',
    );
  }

  return {
    regionId: first.id,
    currencyCode: (first.currency_code || config.currencyCode || 'inr').toUpperCase(),
  };
}

async function resolveCollectionId(
  config: MedusaStoreConfig,
  handle: string,
): Promise<string | null> {
  if (!handle) return null;
  const query = new URLSearchParams({ handle, limit: '5' });
  const data = await medusaStoreRequest<{
    collections?: Array<{ id?: string; handle?: string }>;
  }>(config, 'GET', `/store/collections?${query.toString()}`);

  const matched =
    data.collections?.find((c) => c.handle?.toLowerCase() === handle.toLowerCase()) ||
    data.collections?.[0];
  return matched?.id || null;
}

async function resolveCategoryId(
  config: MedusaStoreConfig,
  handle: string,
): Promise<string | null> {
  if (!handle) return null;
  const query = new URLSearchParams({ handle, limit: '5' });
  const data = await medusaStoreRequest<{
    product_categories?: Array<{ id?: string; handle?: string }>;
  }>(config, 'GET', `/store/product-categories?${query.toString()}`);

  const matched =
    data.product_categories?.find((c) => c.handle?.toLowerCase() === handle.toLowerCase()) ||
    data.product_categories?.[0];
  return matched?.id || null;
}

export async function fetchPublishingPlansCatalog(options?: {
  forceRefresh?: boolean;
  configOverride?: MedusaStoreConfig;
}): Promise<MedusaPlanCatalogResponse> {
  const config = options?.configOverride || loadMedusaStoreConfig();
  const status = evaluateMedusaStoreConfig(config);

  if (!status.configured) {
    return {
      configured: false,
      source: 'fallback',
      currencyCode: config.currencyCode.toUpperCase(),
      plans: PUBLISHING_PLANS.map((plan) => ({
        ...plan,
        currencyCode: config.currencyCode.toUpperCase(),
        catalogSource: 'fallback',
      })),
      syncedAt: new Date().toISOString(),
      missingVars: status.missingVars,
    };
  }

  const cacheKey = buildCacheKey(config);
  if (
    !options?.forceRefresh &&
    catalogCache &&
    catalogCache.cacheKey === cacheKey &&
    Date.now() < catalogCache.expiresAtMs
  ) {
    return catalogCache.response;
  }

  try {
    const region = await resolveMedusaRegion(config);

    const [collectionId, categoryId] = await Promise.all([
      config.collectionHandle ? resolveCollectionId(config, config.collectionHandle) : Promise.resolve(null),
      config.categoryHandle ? resolveCategoryId(config, config.categoryHandle) : Promise.resolve(null),
    ]);

    const params = new URLSearchParams();
    params.set('region_id', region.regionId);
    params.set('limit', '50');
    params.set('fields', '*variants.calculated_price,+metadata,+categories,+collection,+tags');
    if (collectionId) {
      params.append('collection_id[]', collectionId);
    }
    if (categoryId) {
      params.append('category_id[]', categoryId);
    }

    const productData = await medusaStoreRequest<{ products?: MedusaStoreProduct[] }>(
      config,
      'GET',
      `/store/products?${params.toString()}`,
    );

    const products = productData.products || [];
    const plans = mergeMedusaProductsIntoPlans(products, region.currencyCode);
    const hasMedusaMatch = plans.some((plan) => plan.catalogSource === 'medusa');

    const catalogResponse: MedusaPlanCatalogResponse = {
      configured: true,
      source: hasMedusaMatch ? 'medusa' : 'fallback',
      regionId: region.regionId,
      currencyCode: region.currencyCode,
      plans,
      syncedAt: new Date().toISOString(),
      ...(!hasMedusaMatch
        ? {
            syncWarning:
              'Connected to Medusa Store API, but no products matched Astralink plan handles (starlite, nova, orbit, galaxy, infinity) yet.',
          }
        : {}),
    };

    catalogCache = {
      cacheKey,
      expiresAtMs: Date.now() + CATALOG_CACHE_TTL_MS,
      response: catalogResponse,
    };

    return catalogResponse;
  } catch (err) {
    const message =
      err instanceof MedusaStoreApiError
        ? err.message
        : 'Temporarily unable to sync live plans from Medusa Store API.';

    return {
      configured: true,
      source: 'fallback',
      currencyCode: config.currencyCode.toUpperCase(),
      plans: PUBLISHING_PLANS.map((plan) => ({
        ...plan,
        currencyCode: config.currencyCode.toUpperCase(),
        catalogSource: 'fallback',
      })),
      syncedAt: new Date().toISOString(),
      syncWarning: message,
    };
  }
}

export async function findAuthoritativePlanById(
  planId: string,
  options?: { forceRefresh?: boolean },
): Promise<{ plan: PublishingPlan; catalog: MedusaPlanCatalogResponse } | null> {
  const normalized = planId.trim().toLowerCase();
  if (!normalized) return null;
  const catalog = await fetchPublishingPlansCatalog({ forceRefresh: options?.forceRefresh });
  const plan = catalog.plans.find((entry) => entry.id.toLowerCase() === normalized);
  if (!plan) return null;
  return { plan, catalog };
}

export interface CreateMedusaPlanCartInput {
  planId: string;
  email?: string;
  promoCode?: string;
  metadata?: Record<string, string>;
}

const CART_FIELDS =
  '+items.*,+promotions.*,+payment_collection.*,+metadata';

export async function createMedusaPlanCart(
  config: MedusaStoreConfig,
  input: CreateMedusaPlanCartInput,
): Promise<MedusaPlanCartSummary> {
  const resolved = await findAuthoritativePlanById(input.planId);
  if (!resolved) {
    throw new MedusaStoreApiError('Selected publishing plan was not found.', 400, 'invalid_plan');
  }

  const { plan, catalog } = resolved;
  if (!plan.medusaVariantId) {
    throw new MedusaStoreApiError(
      `Publishing plan "${plan.name}" is not linked to a Medusa product variant yet. Add a product with handle "${plan.id}" in Medusa Admin.`,
      422,
      'missing_medusa_variant',
    );
  }

  const regionId = catalog.regionId || (await resolveMedusaRegion(config)).regionId;

  const cartPayload: Record<string, unknown> = {
    region_id: regionId,
    ...(config.salesChannelId ? { sales_channel_id: config.salesChannelId } : {}),
    ...(input.email ? { email: input.email } : {}),
    items: [
      {
        variant_id: plan.medusaVariantId,
        quantity: 1,
        metadata: {
          plan_id: plan.id,
          plan_name: plan.name,
        },
      },
    ],
    metadata: {
      plan_id: plan.id,
      plan_name: plan.name,
      ...(input.metadata || {}),
    },
  };

  const created = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    config,
    'POST',
    `/store/carts?fields=${encodeURIComponent(CART_FIELDS)}`,
    cartPayload,
  );

  if (!created.cart?.id) {
    throw new MedusaStoreApiError('Medusa Store API did not return a cart ID.', 502);
  }

  let latestCart = created.cart;

  if (input.promoCode) {
    const promoRes = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
      config,
      'POST',
      `/store/carts/${encodeURIComponent(latestCart.id)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
      { promo_codes: [input.promoCode] },
    );
    if (promoRes.cart?.id) {
      latestCart = promoRes.cart;
    }
  }

  return mapMedusaCartToSummary(latestCart, {
    id: plan.id,
    name: plan.name,
    variantId: plan.medusaVariantId,
  });
}

export async function retrieveMedusaPlanCart(
  config: MedusaStoreConfig,
  cartId: string,
): Promise<MedusaPlanCartSummary> {
  const data = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    config,
    'GET',
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`,
  );

  if (!data.cart?.id) {
    throw new MedusaStoreApiError('Publishing plan cart was not found.', 404, 'cart_not_found');
  }

  const fallbackPlanId =
    typeof data.cart.metadata?.plan_id === 'string' ? data.cart.metadata.plan_id : '';
  const fallbackPlanName =
    typeof data.cart.metadata?.plan_name === 'string'
      ? data.cart.metadata.plan_name
      : data.cart.items?.[0]?.title || 'Publishing Plan';

  return mapMedusaCartToSummary(data.cart, {
    id: fallbackPlanId,
    name: fallbackPlanName,
    variantId: data.cart.items?.[0]?.variant_id || '',
  });
}

export async function updateMedusaPlanCart(
  config: MedusaStoreConfig,
  cartId: string,
  updates: {
    email?: string;
    metadata?: Record<string, string>;
  },
): Promise<MedusaPlanCartSummary> {
  const payload: Record<string, unknown> = {};
  if (updates.email) payload.email = updates.email;
  if (updates.metadata && Object.keys(updates.metadata).length > 0) {
    payload.metadata = updates.metadata;
  }

  const data = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    config,
    'POST',
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`,
    payload,
  );

  if (!data.cart?.id) {
    throw new MedusaStoreApiError('Could not update Medusa cart.', 502);
  }

  return mapMedusaCartToSummary(data.cart, {
    id: typeof data.cart.metadata?.plan_id === 'string' ? data.cart.metadata.plan_id : '',
    name:
      typeof data.cart.metadata?.plan_name === 'string'
        ? data.cart.metadata.plan_name
        : 'Publishing Plan',
    variantId: data.cart.items?.[0]?.variant_id || '',
  });
}

export async function applyMedusaCartPromotion(
  config: MedusaStoreConfig,
  cartId: string,
  code: string,
): Promise<MedusaPlanCartSummary> {
  const data = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    config,
    'POST',
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code] },
  );

  if (!data.cart?.id) {
    throw new MedusaStoreApiError('Could not apply promo code to cart.', 400);
  }

  return mapMedusaCartToSummary(data.cart, {
    id: typeof data.cart.metadata?.plan_id === 'string' ? data.cart.metadata.plan_id : '',
    name:
      typeof data.cart.metadata?.plan_name === 'string'
        ? data.cart.metadata.plan_name
        : 'Publishing Plan',
    variantId: data.cart.items?.[0]?.variant_id || '',
  });
}

export async function removeMedusaCartPromotion(
  config: MedusaStoreConfig,
  cartId: string,
  code: string,
): Promise<MedusaPlanCartSummary> {
  const data = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    config,
    'DELETE',
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code] },
  );

  if (!data.cart?.id) {
    throw new MedusaStoreApiError('Could not remove promo code from cart.', 400);
  }

  return mapMedusaCartToSummary(data.cart, {
    id: typeof data.cart.metadata?.plan_id === 'string' ? data.cart.metadata.plan_id : '',
    name:
      typeof data.cart.metadata?.plan_name === 'string'
        ? data.cart.metadata.plan_name
        : 'Publishing Plan',
    variantId: data.cart.items?.[0]?.variant_id || '',
  });
}

export async function completeMedusaPlanCart(
  config: MedusaStoreConfig,
  cartId: string,
  options?: {
    email?: string;
    metadata?: Record<string, string>;
    providerId?: string;
    issue?: (action:'session'|'complete')=>Promise<string>;
  },
): Promise<MedusaCompletedOrderReceipt> {
  // 1. Update cart email and metadata if supplied
  const cartSummary =
    options?.email || (options?.metadata && Object.keys(options.metadata).length > 0)
      ? await updateMedusaPlanCart(config, cartId, {
          email: options.email,
          metadata: options.metadata,
        })
      : await retrieveMedusaPlanCart(config, cartId);

  // 2. Ensure a Payment Collection exists for the cart
  let paymentCollectionId = cartSummary.paymentCollectionId;
  if (!paymentCollectionId) {
    const pcData = await medusaStoreRequest<{ payment_collection?: { id?: string } }>(
      config,
      'POST',
      '/store/payment-collections',
      { cart_id: cartId },
    );
    paymentCollectionId = pcData.payment_collection?.id;
  }

  if (!paymentCollectionId) {
    throw new MedusaStoreApiError('Could not initialize Medusa payment collection.', 502);
  }

  const providerId = config.paymentProviderId;
  if (!providerId?.startsWith('pp_zoho-payments_')) throw new MedusaStoreApiError('Verified Zoho payment provider is required.',503);
  // 4. Initialize Payment Session on the Payment Collection
  await medusaStoreRequest<{ payment_collection?: { id?: string } }>(
    config,
    'POST',
    `/store/payment-collections/${encodeURIComponent(paymentCollectionId)}/payment-sessions`,
    {
      provider_id: providerId,
    },
    await options?.issue?.('session'),
  );

  // 5. Complete Cart -> creates Medusa Order
  const completion = await medusaStoreRequest<{
    type?: string;
    order?: {
      id?: string;
      display_id?: number;
      currency_code?: string;
      email?: string;
      subtotal?: number;
      tax_total?: number;
      discount_total?: number;
      total?: number;
      status?: string;
      created_at?: string;
    };
    error?: { message?: string };
  }>(config, 'POST', `/store/carts/${encodeURIComponent(cartId)}/complete`,undefined,await options?.issue?.('complete'));

  const order = completion.order;
  const orderId = order?.id;
  if (completion.type !== 'order' || !order || !orderId) {
    throw new MedusaStoreApiError(
      completion.error?.message ||
        'Medusa cart could not be completed into an order. Verify payment provider settings in Medusa Admin.',
      422,
      'cart_completion_failed',
    );
  }

  const currencyCode = (order.currency_code || cartSummary.currencyCode || 'INR').toUpperCase();
  const subtotal =
    typeof order.subtotal === 'number' ? Number(order.subtotal.toFixed(2)) : cartSummary.subtotal;
  const discountTotal =
    typeof order.discount_total === 'number'
      ? Number(order.discount_total.toFixed(2))
      : cartSummary.discountTotal;
  const taxTotal =
    typeof order.tax_total === 'number' ? Number(order.tax_total.toFixed(2)) : cartSummary.taxTotal;
  const total =
    typeof order.total === 'number' ? Number(order.total.toFixed(2)) : cartSummary.total;

  return {
    orderId,
    displayId: typeof order.display_id === 'number' ? order.display_id : undefined,
    cartId,
    planId: cartSummary.planId,
    planName: cartSummary.planName,
    currencyCode,
    subtotal,
    taxTotal,
    discountTotal,
    total,
    email: order.email || cartSummary.email || options?.email || '',
    paymentProviderId: providerId || 'pp_system_default',
    status: order.status || 'pending',
    createdAt: order.created_at || new Date().toISOString(),
  };
}

export interface MedusaBackendHealthStatus {
  configured: boolean;
  reachable: boolean;
  status: 'ok' | 'degraded' | 'unconfigured' | 'unreachable';
  currencyCode: string;
  channels: {
    publishingConfigured: boolean;
    bookstoreConfigured: boolean;
    adminApiConfigured: boolean;
  };
  missingVars: string[];
  backend?: {
    service?: string;
    status?: string;
    region?: string;
    currency?: string;
    readiness?: Record<string, boolean>;
    integrations?: Record<string, unknown>;
  };
  error?: string;
  checkedAt: string;
}

export interface MedusaCustomerIdentityRecord {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  firebaseUid?: string;
  authMethod?: string;
}

export interface MedusaBookstoreCartItemInput {
  variantId: string;
  quantity: number;
  bookId?: string;
  editionId?: string;
  format?: 'paperback' | 'hardcover' | 'ebook';
  weightGrams?: number;
  isAuthorCopy?: boolean;
}

export interface MedusaBookstoreShippingAddressInput {
  pincode?: string;
  city?: string;
  state?: string;
  line1?: string;
}

export interface MedusaBookstoreCartSummary {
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
  promotions: Array<{
    code: string;
    value?: number;
    type?: string;
  }>;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  total: number;
  shippingQuote?: ShippingQuoteResult;
  checkoutEnabled: false;
  updatedAt: string;
}

function mapMedusaCustomer(raw: Record<string, unknown>): MedusaCustomerIdentityRecord {
  const metadata =
    raw.metadata && typeof raw.metadata === 'object'
      ? (raw.metadata as Record<string, unknown>)
      : {};
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    email: typeof raw.email === 'string' ? raw.email : '',
    firstName: typeof raw.first_name === 'string' ? raw.first_name : '',
    lastName: typeof raw.last_name === 'string' ? raw.last_name : '',
    ...(typeof raw.phone === 'string' && raw.phone ? { phone: raw.phone } : {}),
    ...(typeof metadata.firebase_uid === 'string' ? { firebaseUid: metadata.firebase_uid } : {}),
    ...(typeof metadata.auth_method === 'string' ? { authMethod: metadata.auth_method } : {}),
  };
}

export async function checkMedusaBackendHealth(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaBackendHealthStatus> {
  const storeStatus = evaluateMedusaStoreConfig(config);
  const missingVars = [...storeStatus.missingVars];
  if (!config.bookstorePublishableKey) missingVars.push('MEDUSA_BOOKSTORE_PUBLISHABLE_KEY');
  if (!config.adminApiToken) missingVars.push('MEDUSA_ADMIN_API_TOKEN');
  if (!/^[A-Za-z0-9_-]{32,128}$/.test((process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN || '').trim())) {
    missingVars.push('ASTRALINK_COMMERCE_INTERNAL_TOKEN');
  }

  const channels = {
    publishingConfigured: storeStatus.configured,
    bookstoreConfigured: Boolean(config.backendUrl && config.bookstorePublishableKey),
    adminApiConfigured: Boolean(config.backendUrl && config.adminApiToken),
  };

  if (!storeStatus.configured) {
    return {
      configured: false,
      reachable: false,
      status: 'unconfigured',
      currencyCode: config.currencyCode.toUpperCase(),
      channels,
      missingVars: Array.from(new Set(missingVars)),
      checkedAt: new Date().toISOString(),
    };
  }

  try {
    const response = await fetchMedusaWithColdStartHandling(
      `${config.backendUrl}/store/astralink/health`,
      {
        method: 'GET',
        headers: {
          'x-publishable-api-key': config.publishableKey,
          Accept: 'application/json',
        },
      },
    );
    const parsed = (await response.json().catch(() => null)) as
      | {
          service?: string;
          status?: string;
          region?: string;
          currency?: string;
          readiness?: Record<string, boolean>;
          integrations?: Record<string, unknown>;
        }
      | null;

    if (!response.ok || !parsed) {
      return {
        configured: true,
        reachable: false,
        status: 'unreachable',
        currencyCode: config.currencyCode.toUpperCase(),
        channels,
        missingVars: Array.from(new Set(missingVars)),
        error: `Medusa health check returned HTTP ${response.status}.`,
        checkedAt: new Date().toISOString(),
      };
    }

    const backendStatus = parsed.status === 'ok' ? 'ok' : 'degraded';
    return {
      configured: true,
      reachable: true,
      status: backendStatus,
      currencyCode: (parsed.currency || config.currencyCode || 'INR').toUpperCase(),
      channels,
      missingVars: Array.from(new Set(missingVars)),
      backend: {
        service: parsed.service,
        status: parsed.status,
        region: parsed.region,
        currency: parsed.currency,
        readiness: parsed.readiness,
        integrations: parsed.integrations,
      },
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      status: 'unreachable',
      currencyCode: config.currencyCode.toUpperCase(),
      channels,
      missingVars: Array.from(new Set(missingVars)),
      error:
        (err as { name?: string })?.name === 'AbortError'
          ? 'Medusa backend health check timed out during cold start.'
          : 'Unable to reach Medusa backend.',
      checkedAt: new Date().toISOString(),
    };
  }
}

async function medusaAuthenticatedCustomerRequest<T>(
  config: MedusaStoreConfig,
  method: 'GET' | 'POST',
  firebaseBearerToken: string,
  body?: Record<string, unknown>,
): Promise<T> {
  if (!config.backendUrl || !config.publishableKey) {
    throw new MedusaStoreApiError(
      'Medusa Store API credentials are not configured on the server.',
      503,
      'MEDUSA_CONFIG_INCOMPLETE',
    );
  }

  try {
    const response = await fetchMedusaWithColdStartHandling(
      `${config.backendUrl}/store/astralink/customers/sync`,
      {
        method,
        headers: {
          'x-publishable-api-key': config.publishableKey,
          Authorization: `Bearer ${firebaseBearerToken}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    );

    const parsed = (await response.json().catch(() => null)) as
      | (T & { error?: string; code?: string; message?: string })
      | null;

    if (!response.ok || !parsed) {
      const safeMessage =
        typeof parsed?.error === 'string' && parsed.error.trim()
          ? parsed.error.trim().slice(0, 240)
          : typeof parsed?.message === 'string' && parsed.message.trim()
            ? parsed.message.trim().slice(0, 240)
            : `Medusa customer sync failed (HTTP ${response.status}).`;
      throw new MedusaStoreApiError(
        safeMessage,
        response.status >= 400 && response.status < 500 ? response.status : 503,
        parsed?.code || 'customer_sync_failed',
      );
    }

    return parsed;
  } catch (err) {
    if (err instanceof MedusaStoreApiError) throw err;
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new MedusaStoreApiError(
        'Customer identity service is starting up or timed out. Please retry shortly.',
        504,
        'timeout',
      );
    }
    throw new MedusaStoreApiError(
      'Unable to reach Medusa customer identity service right now.',
      503,
      'network_error',
    );
  }
}

export async function getMedusaCustomerIdentity(
  config: MedusaStoreConfig,
  firebaseBearerToken: string,
): Promise<{ synced: boolean; customer: MedusaCustomerIdentityRecord | null }> {
  const data = await medusaAuthenticatedCustomerRequest<{
    synced?: boolean;
    customer?: Record<string, unknown> | null;
  }>(config, 'GET', firebaseBearerToken);

  if (!data.customer || typeof data.customer.id !== 'string') {
    return { synced: false, customer: null };
  }
  return {
    synced: true,
    customer: mapMedusaCustomer(data.customer),
  };
}

export async function syncMedusaCustomerIdentity(
  config: MedusaStoreConfig,
  firebaseBearerToken: string,
  profile: { displayName?: string; phone?: string },
): Promise<{ synced: true; customer: MedusaCustomerIdentityRecord }> {
  const payload: Record<string, unknown> = {};
  if (profile.displayName?.trim()) {
    payload.displayName = profile.displayName.trim().slice(0, 120);
  }
  if (profile.phone?.trim()) {
    payload.phone = profile.phone.trim().slice(0, 24);
  }

  const data = await medusaAuthenticatedCustomerRequest<{
    customer?: Record<string, unknown>;
  }>(config, 'POST', firebaseBearerToken, payload);

  if (!data.customer || typeof data.customer.id !== 'string') {
    throw new MedusaStoreApiError(
      'Medusa customer sync did not return a customer profile.',
      502,
      'customer_sync_invalid',
    );
  }

  return {
    synced: true,
    customer: mapMedusaCustomer(data.customer),
  };
}

function buildBookstoreConfig(config: MedusaStoreConfig): MedusaStoreConfig {
  const bookstoreKey = (config.bookstorePublishableKey || '').trim();
  if (!config.backendUrl || !bookstoreKey) {
    throw new MedusaStoreApiError(
      'Medusa Bookstore sales channel credentials are not configured on the server.',
      503,
      'MEDUSA_BOOKSTORE_CONFIG_INCOMPLETE',
    );
  }
  return {
    ...config,
    publishableKey: bookstoreKey,
    salesChannelId: (config.bookstoreSalesChannelId || '').trim(),
  };
}

function mapBookstoreCartResponse(
  cart: MedusaStoreCart,
  fallbackRegionId: string,
  fallbackCurrency: string,
  ownerUid: string,
  options?: {
    medusaCustomerId?: string;
    mergedFromGuestCartId?: string;
    shippingQuote?: ShippingQuoteResult;
    itemFormats?: Map<string, 'paperback' | 'hardcover' | 'ebook'>;
  },
): MedusaBookstoreCartSummary {
  const items = (cart.items || []).map((item) => {
    const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
    const unitPrice = typeof item.unit_price === 'number' ? Number(item.unit_price.toFixed(2)) : 0;
    const lineSubtotal =
      typeof item.subtotal === 'number'
        ? Number(item.subtotal.toFixed(2))
        : Number((unitPrice * qty).toFixed(2));
    const variantId = item.variant_id || '';
    const format = options?.itemFormats?.get(variantId);
    return {
      variantId,
      title: item.title || 'Book Edition',
      quantity: qty,
      unitPrice,
      subtotal: lineSubtotal,
      ...(format ? { format } : {}),
    };
  });

  const subtotal = typeof cart.subtotal === 'number' ? Number(cart.subtotal.toFixed(2)) : 0;
  const discountTotal =
    typeof cart.discount_total === 'number' ? Number(cart.discount_total.toFixed(2)) : 0;
  const taxTotal = typeof cart.tax_total === 'number' ? Number(cart.tax_total.toFixed(2)) : 0;
  const shippingTotal =
    options?.shippingQuote && options.shippingQuote.serviceable
      ? options.shippingQuote.shippingInr
      : 0;
  const baseTotal =
    typeof cart.total === 'number'
      ? Number(cart.total.toFixed(2))
      : Math.max(0, Number((subtotal - discountTotal + taxTotal).toFixed(2)));
  const total = Number((baseTotal + shippingTotal).toFixed(2));

  const promotions = (cart.promotions || [])
    .filter((p) => typeof p.code === 'string' && p.code.trim())
    .map((p) => {
      const promo = p as {
        code?: string | null;
        application_method?: { value?: number; type?: string };
      };
      return {
        code: promo.code!.trim().toUpperCase(),
        ...(typeof promo.application_method?.value === 'number'
          ? { value: promo.application_method.value }
          : {}),
        ...(typeof promo.application_method?.type === 'string'
          ? { type: promo.application_method.type }
          : {}),
      };
    });

  return {
    cartId: cart.id,
    channel: 'bookstore',
    regionId: cart.region_id || fallbackRegionId,
    currencyCode: (cart.currency_code || fallbackCurrency || 'INR').toUpperCase(),
    ownerUid,
    ...(options?.medusaCustomerId ? { medusaCustomerId: options.medusaCustomerId } : {}),
    ...(options?.mergedFromGuestCartId
      ? { mergedFromGuestCartId: options.mergedFromGuestCartId }
      : {}),
    items,
    promotions,
    subtotal,
    discountTotal,
    shippingTotal,
    taxTotal,
    total,
    ...(options?.shippingQuote ? { shippingQuote: options.shippingQuote } : {}),
    checkoutEnabled: false,
    updatedAt: new Date().toISOString(),
  };
}

export async function prepareMedusaBookstoreCart(
  config: MedusaStoreConfig,
  input: {
    ownerUid: string;
    email?: string;
    medusaCustomerId?: string;
    guestCartId?: string;
    promoCode?: string;
    shippingAddress?: MedusaBookstoreShippingAddressInput;
    shippingConfig?: ShippingConfigState;
    items: MedusaBookstoreCartItemInput[];
  },
): Promise<MedusaBookstoreCartSummary> {
  const bookstoreConfig = buildBookstoreConfig(config);
  const region = await resolveMedusaRegion(bookstoreConfig);

  // Merge guest cart safely only when an authenticated user claims an unowned guest cart
  const mergedItemsMap = new Map<string, MedusaBookstoreCartItemInput>();
  for (const item of input.items) {
    mergedItemsMap.set(item.variantId, { ...item });
  }

  let mergedFromGuestCartId: string | undefined;
  if (input.guestCartId && input.ownerUid !== 'guest') {
    try {
      const guestRes = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
        bookstoreConfig,
        'GET',
        `/store/carts/${encodeURIComponent(input.guestCartId)}?fields=${encodeURIComponent(CART_FIELDS)}`,
      );
      const guestOwner =
        typeof guestRes.cart?.metadata?.owner_uid === 'string'
          ? guestRes.cart.metadata.owner_uid
          : '';
      const guestChannel =
        typeof guestRes.cart?.metadata?.channel === 'string'
          ? guestRes.cart.metadata.channel
          : '';
      // Strictly allow merging only guest-owned or same-owner Bookstore carts (never another user's cart)
      if (
        guestRes.cart?.id &&
        guestChannel === 'bookstore' &&
        (guestOwner === 'guest' || guestOwner === input.ownerUid)
      ) {
        mergedFromGuestCartId = guestRes.cart.id;
        for (const guestItem of guestRes.cart.items || []) {
          if (!guestItem.variant_id) continue;
          const existing = mergedItemsMap.get(guestItem.variant_id);
          const qty = typeof guestItem.quantity === 'number' && guestItem.quantity > 0 ? guestItem.quantity : 1;
          if (existing) {
            existing.quantity = Math.min(20, Math.max(existing.quantity, qty));
          } else {
            mergedItemsMap.set(guestItem.variant_id, {
              variantId: guestItem.variant_id,
              quantity: Math.min(20, qty),
            });
          }
        }
      }
    } catch {
      // Guest cart expired or unavailable; continue safely with submitted items
    }
  }

  const finalItems = Array.from(mergedItemsMap.values());
  const itemFormats = new Map<string, 'paperback' | 'hardcover' | 'ebook'>();
  for (const item of finalItems) {
    if (item.format) itemFormats.set(item.variantId, item.format);
  }

  const cartPayload: Record<string, unknown> = {
    region_id: region.regionId,
    ...(bookstoreConfig.salesChannelId
      ? { sales_channel_id: bookstoreConfig.salesChannelId }
      : {}),
    ...(input.email ? { email: input.email } : {}),
    ...(input.shippingAddress?.pincode
      ? {
          shipping_address: {
            postal_code: input.shippingAddress.pincode,
            ...(input.shippingAddress.city ? { city: input.shippingAddress.city } : {}),
            ...(input.shippingAddress.state ? { province: input.shippingAddress.state } : {}),
            ...(input.shippingAddress.line1 ? { address_1: input.shippingAddress.line1 } : {}),
            country_code: 'in',
          },
        }
      : {}),
    items: finalItems.map((item) => ({
      variant_id: item.variantId,
      quantity: item.quantity,
      metadata: {
        ...(item.bookId ? { book_id: item.bookId } : {}),
        ...(item.editionId ? { edition_id: item.editionId } : {}),
        ...(item.format ? { format: item.format } : {}),
      },
    })),
    metadata: {
      channel: 'bookstore',
      owner_uid: input.ownerUid,
      ...(input.medusaCustomerId ? { medusa_customer_id: input.medusaCustomerId } : {}),
      ...(mergedFromGuestCartId ? { merged_from_guest_cart_id: mergedFromGuestCartId } : {}),
      checkout_enabled: 'false',
    },
  };

  const created = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    bookstoreConfig,
    'POST',
    `/store/carts?fields=${encodeURIComponent(CART_FIELDS)}`,
    cartPayload,
  );

  if (!created.cart?.id) {
    throw new MedusaStoreApiError(
      'Medusa Store API did not return a Bookstore cart ID.',
      502,
      'bookstore_cart_failed',
    );
  }

  let latestCart = created.cart;
  if (input.promoCode) {
    const promoRes = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
      bookstoreConfig,
      'POST',
      `/store/carts/${encodeURIComponent(latestCart.id)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
      { promo_codes: [input.promoCode.trim().toUpperCase()] },
    );
    if (promoRes.cart?.id) {
      latestCart = promoRes.cart;
    }
  }

  const cartSubtotal =
    typeof latestCart.subtotal === 'number' ? Number(latestCart.subtotal.toFixed(2)) : 0;
  const cartDiscount =
    typeof latestCart.discount_total === 'number'
      ? Number(latestCart.discount_total.toFixed(2))
      : 0;
  const netSubtotal = Math.max(0, Number((cartSubtotal - cartDiscount).toFixed(2)));

  const quoteItems = finalItems.map((item) => ({
    format: item.format || ('paperback' as const),
    quantity: item.quantity,
    ...(item.weightGrams ? { weightGrams: item.weightGrams } : {}),
    ...(item.isAuthorCopy ? { isAuthorCopy: true } : {}),
  }));
  const allDigital = quoteItems.length > 0 && quoteItems.every((i) => i.format === 'ebook');
  const shippingQuote =
    allDigital || input.shippingAddress?.pincode
      ? calculateShippingQuote({
          pincode: input.shippingAddress?.pincode,
          subtotalInr: netSubtotal,
          items: quoteItems,
          config: input.shippingConfig,
        })
      : undefined;

  return mapBookstoreCartResponse(latestCart, region.regionId, region.currencyCode, input.ownerUid, {
    medusaCustomerId: input.medusaCustomerId,
    mergedFromGuestCartId,
    shippingQuote,
    itemFormats,
  });
}

export async function applyMedusaBookstoreCartPromo(
  config: MedusaStoreConfig,
  cartId: string,
  code: string,
  expectedOwnerUid: string,
): Promise<MedusaBookstoreCartSummary> {
  const bookstoreConfig = buildBookstoreConfig(config);
  const existing = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    bookstoreConfig,
    'GET',
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`,
  );
  const cartOwner =
    typeof existing.cart?.metadata?.owner_uid === 'string' ? existing.cart.metadata.owner_uid : '';
  if (!existing.cart?.id || existing.cart.metadata?.channel !== 'bookstore' || cartOwner !== expectedOwnerUid) {
    throw new MedusaStoreApiError('Bookstore cart not found.', 404, 'cart_not_found');
  }

  const data = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    bookstoreConfig,
    'POST',
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code.trim().toUpperCase()] },
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError('Could not apply promo code to Bookstore cart.', 400);
  }
  return mapBookstoreCartResponse(
    data.cart,
    data.cart.region_id || '',
    data.cart.currency_code || 'INR',
    expectedOwnerUid,
  );
}

export async function removeMedusaBookstoreCartPromo(
  config: MedusaStoreConfig,
  cartId: string,
  code: string,
  expectedOwnerUid: string,
): Promise<MedusaBookstoreCartSummary> {
  const bookstoreConfig = buildBookstoreConfig(config);
  const existing = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    bookstoreConfig,
    'GET',
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`,
  );
  const cartOwner =
    typeof existing.cart?.metadata?.owner_uid === 'string' ? existing.cart.metadata.owner_uid : '';
  if (!existing.cart?.id || existing.cart.metadata?.channel !== 'bookstore' || cartOwner !== expectedOwnerUid) {
    throw new MedusaStoreApiError('Bookstore cart not found.', 404, 'cart_not_found');
  }

  const data = await medusaStoreRequest<{ cart?: MedusaStoreCart }>(
    bookstoreConfig,
    'DELETE',
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code.trim().toUpperCase()] },
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError('Could not remove promo code from Bookstore cart.', 400);
  }
  return mapBookstoreCartResponse(
    data.cart,
    data.cart.region_id || '',
    data.cart.currency_code || 'INR',
    expectedOwnerUid,
  );
}

function mapMedusaPaymentStatus(raw: Record<string, unknown>): CommercePaymentStatus {
  const status = String(raw.payment_status || '').toLowerCase();
  if (status === 'captured' || status === 'paid') return 'paid';
  if (status === 'partially_captured') return 'partially_paid';
  if (status === 'refunded') return 'refunded';
  if (status === 'partially_refunded') return 'partially_refunded';
  if (status === 'canceled' || status === 'cancelled') return 'cancelled';
  const collections = Array.isArray(raw.payment_collections)
    ? (raw.payment_collections as Array<{ status?: string }>)
    : [];
  if (collections.some((c) => c.status === 'completed' || c.status === 'captured')) return 'paid';
  return 'pending_payment';
}

function mapMedusaFulfilmentStatus(
  raw: Record<string, unknown>,
  paymentStatus: CommercePaymentStatus,
): CommerceFulfilmentStatus {
  const orderStatus = String(raw.status || '').toLowerCase();
  if (orderStatus === 'canceled' || orderStatus === 'cancelled') return 'cancelled';
  const fStatus = String(raw.fulfillment_status || '').toLowerCase();
  if (fStatus === 'delivered') return 'delivered';
  if (fStatus === 'shipped' || fStatus === 'partially_shipped') return 'shipped';
  if (fStatus === 'fulfilled' || fStatus === 'partially_fulfilled') return 'packed';
  return paymentStatus === 'paid' ? 'confirmed' : 'pending_payment';
}

export async function fetchCustomerMedusaOrders(
  config: MedusaStoreConfig,
  firebaseBearerToken: string,
  ownerUid: string,
): Promise<CommerceOrderRecord[]> {
  if (!config.backendUrl || !config.publishableKey) {
    return [];
  }

  try {
    const response = await fetchMedusaWithColdStartHandling(
      `${config.backendUrl}/store/astralink/orders`,
      {
        method: 'GET',
        headers: {
          'x-publishable-api-key': config.publishableKey,
          Authorization: `Bearer ${firebaseBearerToken}`,
          Accept: 'application/json',
        },
      },
    );
    if (!response.ok) return [];
    const parsed = (await response.json().catch(() => null)) as
      | { orders?: Array<Record<string, unknown>> }
      | null;
    const rawOrders = Array.isArray(parsed?.orders) ? parsed.orders : [];
    return rawOrders.map((raw) => {
      const meta =
        raw.metadata && typeof raw.metadata === 'object'
          ? (raw.metadata as Record<string, unknown>)
          : {};
      const paymentStatus = mapMedusaPaymentStatus(raw);
      const fulfilmentStatus = mapMedusaFulfilmentStatus(raw, paymentStatus);
      const classification: CommerceOrderClassification =
        meta.channel === 'bookstore' || meta.order_type === 'bookstore'
          ? 'bookstore'
          : 'publishing';
      const totalInr = typeof raw.total === 'number' ? Number(raw.total.toFixed(2)) : 0;
      const paidAmountInr = paymentStatus === 'paid' ? totalInr : 0;
      const rawItems = Array.isArray(raw.items)
        ? (raw.items as Array<Record<string, unknown>>)
        : [];
      const items = rawItems.map((item, idx) => {
        const itemMeta =
          item.metadata && typeof item.metadata === 'object'
            ? (item.metadata as Record<string, unknown>)
            : {};
        const fmtRaw = String(itemMeta.format || '').toLowerCase();
        const format: 'paperback' | 'hardcover' | 'ebook' | 'publishing_plan' =
          classification === 'publishing'
            ? 'publishing_plan'
            : fmtRaw === 'ebook'
              ? 'ebook'
              : fmtRaw === 'hardcover'
                ? 'hardcover'
                : 'paperback';
        const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
        const unitPrice = typeof item.unit_price === 'number' ? Number(item.unit_price.toFixed(2)) : 0;
        return {
          id: typeof item.id === 'string' ? item.id : `item_${idx + 1}`,
          title: typeof item.title === 'string' ? item.title : 'Order Item',
          variantId: typeof item.variant_id === 'string' ? item.variant_id : '',
          sku: typeof item.variant_sku === 'string' ? item.variant_sku : '',
          format,
          quantity: qty,
          unitPriceInr: unitPrice,
          lineTotalInr: Number((unitPrice * qty).toFixed(2)),
        };
      });

      const orderId = typeof raw.id === 'string' ? raw.id : '';
      const orderNumber =
        typeof raw.display_id === 'number' ? `AST-${raw.display_id}` : orderId || 'AST-ORDER';
      const createdAt =
        typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString();
      const addr =
        raw.shipping_address && typeof raw.shipping_address === 'object'
          ? (raw.shipping_address as Record<string, unknown>)
          : null;
      const addressParts = addr
        ? [addr.address_1, addr.city, addr.province, addr.postal_code]
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .join(', ')
        : '';

      return {
        id: orderId,
        orderNumber,
        classification,
        ownerUid,
        customerId: typeof raw.customer_id === 'string' ? raw.customer_id : '',
        customerName:
          typeof meta.author_name === 'string'
            ? meta.author_name
            : typeof raw.email === 'string'
              ? raw.email
              : 'Astralink Customer',
        customerEmail: typeof raw.email === 'string' ? raw.email : '',
        currencyCode: 'INR',
        items,
        subtotalInr: typeof raw.subtotal === 'number' ? Number(raw.subtotal.toFixed(2)) : totalInr,
        discountInr:
          typeof raw.discount_total === 'number' ? Number(raw.discount_total.toFixed(2)) : 0,
        shippingInr:
          typeof raw.shipping_total === 'number' ? Number(raw.shipping_total.toFixed(2)) : 0,
        taxInr: typeof raw.tax_total === 'number' ? Number(raw.tax_total.toFixed(2)) : 0,
        totalInr,
        paidAmountInr,
        outstandingBalanceInr: Math.max(0, Number((totalInr - paidAmountInr).toFixed(2))),
        paymentStatus,
        fulfilmentStatus,
        shippingAddressSummary: addressParts || (classification === 'publishing' ? 'Publishing Services' : 'Digital / Standard Delivery'),
        shipmentUpdates: [],
        digitalEntitlements: items
          .filter((item) => item.format === 'ebook')
          .map((item, idx) => ({
            id: `ent_${orderId}_${idx + 1}`,
            orderId,
            ownerUid,
            bookId: item.variantId,
            editionId: item.id,
            title: item.title,
            sku: item.sku,
            format: 'ebook' as const,
            status: paymentStatus === 'paid' ? ('eligible' as const) : ('locked' as const),
          })),
        createdAt,
        updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : createdAt,
      };
    });
  } catch {
    return [];
  }
}
