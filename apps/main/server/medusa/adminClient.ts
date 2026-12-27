import {
  evaluateMedusaAdminConfig,
  isSafeMedusaBackendUrl,
  loadMedusaStoreConfig,
  type MedusaStoreConfig,
} from './config';
import type {
  CommerceFulfilmentStatus,
  CommerceOrderClassification,
  CommerceOrderRecord,
  CommercePaymentStatus,
} from './ordersService';
import { fetchMedusaWithColdStartHandling } from './httpRetry';

const SAFE_ID_RE = /^[A-Za-z0-9_-]{2,120}$/;

export class MedusaAdminApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 502, code = 'medusa_admin_error') {
    super(message);
    this.name = 'MedusaAdminApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface MedusaAdminSalesChannel {
  id: string;
  name: string;
  description?: string;
  is_disabled?: boolean;
}

export interface MedusaAdminRegion {
  id: string;
  name: string;
  currency_code: string;
  countries?: Array<{ iso_2?: string }>;
}

export interface MedusaAdminStockLocation {
  id: string;
  name: string;
  address?: {
    city?: string;
    province?: string;
    country_code?: string;
  };
}

export interface MedusaAdminCategory {
  id: string;
  name: string;
  handle: string;
  description?: string;
  parent_category_id?: string | null;
  is_active?: boolean;
  rank?: number;
}

export interface MedusaAdminCollection {
  id: string;
  title: string;
  handle: string;
  metadata?: Record<string, unknown>;
}

export interface MedusaAdminVariantPrice {
  id?: string;
  amount: number;
  currency_code: string;
}

export interface MedusaAdminInventoryLevel {
  id?: string;
  location_id?: string;
  stocked_quantity?: number;
  reserved_quantity?: number;
  available_quantity?: number;
}

export interface MedusaAdminVariant {
  id: string;
  title: string;
  sku?: string | null;
  barcode?: string | null;
  ean?: string | null;
  manage_inventory?: boolean;
  allow_backorder?: boolean;
  weight?: number | null;
  prices?: MedusaAdminVariantPrice[];
  metadata?: Record<string, unknown> | null;
  inventory_items?: Array<{
    inventory_item_id?: string;
    inventory?: {
      id?: string;
      sku?: string;
      location_levels?: MedusaAdminInventoryLevel[];
    };
  }>;
}

export interface MedusaAdminProduct {
  id: string;
  title: string;
  subtitle?: string | null;
  handle: string;
  description?: string | null;
  status: 'draft' | 'proposed' | 'published' | 'rejected' | string;
  thumbnail?: string | null;
  categories?: Array<{ id: string; name?: string; handle?: string }>;
  collection_id?: string | null;
  collection?: { id: string; title?: string; handle?: string } | null;
  sales_channels?: Array<{ id: string; name?: string }>;
  variants?: MedusaAdminVariant[];
  metadata?: Record<string, unknown> | null;
  updated_at?: string;
  created_at?: string;
}

export interface MedusaAdminOverview {
  configured: boolean;
  reachable: boolean;
  indiaRegion: MedusaAdminRegion | null;
  publishingChannel: MedusaAdminSalesChannel | null;
  bookstoreChannel: MedusaAdminSalesChannel | null;
  primaryStockLocation: MedusaAdminStockLocation | null;
  stockLocations: MedusaAdminStockLocation[];
  missingVars: string[];
  error?: string;
}

export interface MedusaPublishingPlanAdminRecord {
  id: string;
  handle: string;
  planId: string;
  title: string;
  subtitle: string;
  description: string;
  status: string;
  variantId: string;
  sku: string;
  priceInr: number;
  originalPriceInr?: number;
  gstRatePercent: number;
  sacCode: string;
  royalty: string;
  discountLabel: string;
  features: string[];
  updatedAt: string;
}

export interface UpdateMedusaPlanInput {
  title?: string;
  subtitle?: string;
  description?: string;
  status?: 'published' | 'draft';
  priceInr?: number;
  originalPriceInr?: number | null;
  gstRatePercent?: number;
  sacCode?: string;
  royalty?: string;
  discountLabel?: string;
  features?: string[];
}

export interface UpsertMedusaBookEditionInput {
  id?: string;
  format: 'Paperback' | 'Hardcover' | 'eBook';
  isbn13?: string;
  sku: string;
  mrpInr: number;
  salePriceInr: number;
  stockOnHand?: number;
  reorderPoint?: number;
  weightGrams?: number;
  pages?: number;
  active?: boolean;
}

export interface UpsertMedusaBookInput {
  title: string;
  subtitle?: string;
  handle: string;
  description?: string;
  status?: 'draft' | 'published';
  categoryIds?: string[];
  collectionId?: string | null;
  collectionIds?: string[];
  authorIds?: string[];
  authorName?: string;
  language?: string;
  genre?: string;
  imprint?: string;
  publishingProjectId?: string;
  featured?: boolean;
  newArrival?: boolean;
  bestseller?: boolean;
  hsnCode?: string;
  gstRatePercent?: number;
  thumbnail?: string;
  editions: UpsertMedusaBookEditionInput[];
}

export interface AdjustMedusaInventoryInput {
  inventoryItemId: string;
  locationId?: string;
  stockedQuantity: number;
}

function encodeAdminAuthHeader(token: string): string {
  // Medusa v2 secret API keys authenticate via HTTP Basic with key as username and blank password.
  return `Basic ${Buffer.from(`${token}:`).toString('base64')}`;
}

async function medusaAdminRequest<T>(
  config: MedusaStoreConfig,
  method: 'GET' | 'POST' | 'DELETE',
  adminPath: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const status = evaluateMedusaAdminConfig(config);
  if (!status.configured || !config.adminApiToken) {
    throw new MedusaAdminApiError(
      'Medusa Admin API credentials are not configured on the server.',
      503,
      'MEDUSA_ADMIN_CONFIG_INCOMPLETE',
    );
  }
  if (!isSafeMedusaBackendUrl(config.backendUrl)) {
    throw new MedusaAdminApiError(
      'MEDUSA_BACKEND_URL must use HTTPS in production.',
      503,
      'MEDUSA_UNSAFE_BACKEND_URL',
    );
  }

  const normalizedPath = adminPath.startsWith('/') ? adminPath : `/${adminPath}`;
  const url = `${config.backendUrl}${normalizedPath}`;

  try {
    const response = await fetchMedusaWithColdStartHandling(url, {
      method,
      headers: {
        Authorization: encodeAdminAuthHeader(config.adminApiToken),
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
          : `Medusa Admin API request failed (HTTP ${response.status}).`;
      throw new MedusaAdminApiError(
        safeMessage,
        response.status >= 400 && response.status < 500 ? response.status : 502,
        parsed?.type || 'medusa_admin_failed',
      );
    }

    return parsed;
  } catch (err) {
    if (err instanceof MedusaAdminApiError) throw err;
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new MedusaAdminApiError(
        'Medusa Admin API is starting up or timed out. Please retry shortly.',
        504,
        'timeout',
      );
    }
    throw new MedusaAdminApiError(
      'Unable to reach Medusa Admin API right now.',
      503,
      'network_error',
    );
  }
}

export async function getMedusaAdminOverview(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaAdminOverview> {
  const status = evaluateMedusaAdminConfig(config);
  const missingVars = [...status.missingVars];
  if (!config.publishableKey) missingVars.push('MEDUSA_PUBLISHABLE_KEY');
  if (!config.bookstorePublishableKey) missingVars.push('MEDUSA_BOOKSTORE_PUBLISHABLE_KEY');

  if (!status.configured) {
    return {
      configured: false,
      reachable: false,
      indiaRegion: null,
      publishingChannel: null,
      bookstoreChannel: null,
      primaryStockLocation: null,
      stockLocations: [],
      missingVars: Array.from(new Set(missingVars)),
    };
  }

  try {
    const [regionsRes, channelsRes, locationsRes] = await Promise.all([
      medusaAdminRequest<{ regions?: MedusaAdminRegion[] }>(config, 'GET', '/admin/regions?limit=20'),
      medusaAdminRequest<{ sales_channels?: MedusaAdminSalesChannel[] }>(
        config,
        'GET',
        '/admin/sales-channels?limit=20',
      ),
      medusaAdminRequest<{ stock_locations?: MedusaAdminStockLocation[] }>(
        config,
        'GET',
        '/admin/stock-locations?limit=20',
      ),
    ]);

    const regions = regionsRes.regions || [];
    const channels = channelsRes.sales_channels || [];
    const locations = locationsRes.stock_locations || [];

    const indiaRegion =
      regions.find((r) => config.regionId && r.id === config.regionId) ||
      regions.find((r) => (r.currency_code || '').toLowerCase() === 'inr') ||
      regions.find((r) => (r.name || '').toLowerCase().includes('india')) ||
      null;

    const publishingChannel =
      channels.find((c) => config.salesChannelId && c.id === config.salesChannelId) ||
      channels.find((c) => (c.name || '').toLowerCase().includes('publishing')) ||
      null;

    const bookstoreChannel =
      channels.find(
        (c) => config.bookstoreSalesChannelId && c.id === config.bookstoreSalesChannelId,
      ) ||
      channels.find((c) => (c.name || '').toLowerCase().includes('bookstore')) ||
      null;

    const primaryStockLocation =
      locations.find((l) => config.stockLocationId && l.id === config.stockLocationId) ||
      locations.find((l) => (l.name || '').toLowerCase().includes('jaipur')) ||
      locations[0] ||
      null;

    return {
      configured: true,
      reachable: true,
      indiaRegion,
      publishingChannel,
      bookstoreChannel,
      primaryStockLocation,
      stockLocations: locations,
      missingVars: Array.from(new Set(missingVars)),
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      indiaRegion: null,
      publishingChannel: null,
      bookstoreChannel: null,
      primaryStockLocation: null,
      stockLocations: [],
      missingVars: Array.from(new Set(missingVars)),
      error: err instanceof Error ? err.message : 'Unable to reach Medusa Admin API.',
    };
  }
}

function isPublishingPlanProduct(
  product: MedusaAdminProduct,
  publishingChannelId?: string,
): boolean {
  const meta = product.metadata || {};
  if (meta.product_type === 'publishing_plan' || typeof meta.plan_id === 'string') {
    return true;
  }
  if (
    publishingChannelId &&
    product.sales_channels?.some((ch) => ch.id === publishingChannelId) &&
    !product.sales_channels?.some((ch) => (ch.name || '').toLowerCase().includes('bookstore'))
  ) {
    return true;
  }
  return ['starlite', 'nova', 'orbit', 'galaxy', 'infinity'].includes(
    (product.handle || '').toLowerCase(),
  );
}

function getInrPrice(variant?: MedusaAdminVariant): number {
  const prices = variant?.prices || [];
  const inr = prices.find((p) => (p.currency_code || '').toLowerCase() === 'inr');
  if (inr && typeof inr.amount === 'number') return inr.amount;
  const first = prices[0];
  return first && typeof first.amount === 'number' ? first.amount : 0;
}

export function mapAdminProductToPublishingPlan(
  product: MedusaAdminProduct,
): MedusaPublishingPlanAdminRecord {
  const meta = (product.metadata || {}) as Record<string, unknown>;
  const variant = product.variants?.[0];
  const rawFeatures = Array.isArray(meta.features)
    ? meta.features.filter((f): f is string => typeof f === 'string')
    : [];
  const originalPriceNum =
    typeof meta.original_price_inr === 'number'
      ? meta.original_price_inr
      : typeof meta.original_price === 'number'
        ? meta.original_price
        : undefined;

  return {
    id: product.id,
    handle: product.handle,
    planId: typeof meta.plan_id === 'string' ? meta.plan_id : product.handle,
    title: product.title,
    subtitle: product.subtitle || '',
    description: product.description || '',
    status: product.status,
    variantId: variant?.id || '',
    sku: variant?.sku || '',
    priceInr: getInrPrice(variant),
    ...(originalPriceNum ? { originalPriceInr: originalPriceNum } : {}),
    gstRatePercent:
      typeof meta.gst_rate_percent === 'number' ? meta.gst_rate_percent : 18,
    sacCode: typeof meta.sac_code === 'string' ? meta.sac_code : '998912',
    royalty: typeof meta.royalty === 'string' ? meta.royalty : '100% of Net Profit',
    discountLabel: typeof meta.discount_label === 'string' ? meta.discount_label : '',
    features: rawFeatures,
    updatedAt: product.updated_at || new Date().toISOString(),
  };
}

export async function listMedusaPublishingPlans(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaPublishingPlanAdminRecord[]> {
  const overview = await getMedusaAdminOverview(config);
  const query = new URLSearchParams({
    limit: '100',
    fields: '+metadata,+variants,+variants.prices,+sales_channels,+categories,+collection',
  });
  const data = await medusaAdminRequest<{ products?: MedusaAdminProduct[] }>(
    config,
    'GET',
    `/admin/products?${query.toString()}`,
  );

  const products = (data.products || []).filter((product) =>
    isPublishingPlanProduct(product, overview.publishingChannel?.id),
  );
  return products.map(mapAdminProductToPublishingPlan);
}

export async function updateMedusaPublishingPlan(
  config: MedusaStoreConfig,
  productId: string,
  patch: UpdateMedusaPlanInput,
): Promise<MedusaPublishingPlanAdminRecord> {
  if (!SAFE_ID_RE.test(productId)) {
    throw new MedusaAdminApiError('Invalid Medusa product ID.', 400, 'invalid_product_id');
  }

  const existing = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'GET',
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      '+metadata,+variants,+variants.prices,+sales_channels',
    )}`,
  );

  const current = existing.product;
  if (!current) {
    throw new MedusaAdminApiError('Publishing plan product not found in Medusa.', 404, 'not_found');
  }

  const mergedMetadata: Record<string, unknown> = {
    ...(current.metadata || {}),
    product_type: 'publishing_plan',
    ...(patch.features !== undefined ? { features: patch.features } : {}),
    ...(patch.royalty !== undefined ? { royalty: patch.royalty } : {}),
    ...(patch.discountLabel !== undefined ? { discount_label: patch.discountLabel } : {}),
    ...(patch.gstRatePercent !== undefined ? { gst_rate_percent: patch.gstRatePercent } : {}),
    ...(patch.sacCode !== undefined ? { sac_code: patch.sacCode } : {}),
    ...(patch.originalPriceInr !== undefined
      ? { original_price_inr: patch.originalPriceInr }
      : {}),
  };

  const productBody: Record<string, unknown> = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.subtitle !== undefined ? { subtitle: patch.subtitle } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    metadata: mergedMetadata,
  };

  await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'POST',
    `/admin/products/${encodeURIComponent(productId)}`,
    productBody,
  );

  const primaryVariant = current.variants?.[0];
  if (patch.priceInr !== undefined && primaryVariant?.id) {
    await medusaAdminRequest(
      config,
      'POST',
      `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(
        primaryVariant.id,
      )}`,
      {
        prices: [
          {
            amount: Math.round(patch.priceInr),
            currency_code: 'inr',
          },
        ],
      },
    );
  }

  const refreshed = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'GET',
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      '+metadata,+variants,+variants.prices,+sales_channels',
    )}`,
  );

  if (!refreshed.product) {
    throw new MedusaAdminApiError('Failed to reload updated publishing plan.', 502);
  }
  return mapAdminProductToPublishingPlan(refreshed.product);
}

export async function listMedusaBookstoreProducts(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaAdminProduct[]> {
  const overview = await getMedusaAdminOverview(config);
  const query = new URLSearchParams({
    limit: '100',
    fields:
      '+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection',
  });
  const data = await medusaAdminRequest<{ products?: MedusaAdminProduct[] }>(
    config,
    'GET',
    `/admin/products?${query.toString()}`,
  );

  const bookstoreChannelId = overview.bookstoreChannel?.id;
  return (data.products || []).filter((product) => {
    if (isPublishingPlanProduct(product, overview.publishingChannel?.id)) return false;
    if (bookstoreChannelId && product.sales_channels?.length) {
      return product.sales_channels.some((ch) => ch.id === bookstoreChannelId);
    }
    return true;
  });
}

async function assertNoDuplicateBookIdentifiers(
  config: MedusaStoreConfig,
  input: {
    handle?: string;
    editions?: UpsertMedusaBookEditionInput[];
  },
  excludeProductId?: string,
): Promise<void> {
  const existingProducts = await listMedusaBookstoreProducts(config);
  const normalizedHandle = (input.handle || '').trim().toLowerCase();
  const requestedSkus = new Set(
    (input.editions || []).map((e) => e.sku.trim().toLowerCase()).filter(Boolean),
  );
  const requestedIsbns = new Set(
    (input.editions || [])
      .map((e) => (e.isbn13 || '').replace(/[^0-9]/g, ''))
      .filter(Boolean),
  );

  for (const existing of existingProducts) {
    if (excludeProductId && existing.id === excludeProductId) continue;
    if (normalizedHandle && (existing.handle || '').trim().toLowerCase() === normalizedHandle) {
      throw new MedusaAdminApiError(
        `A book with handle "${normalizedHandle}" already exists in Medusa.`,
        409,
        'duplicate_book_conflict',
      );
    }
    for (const variant of existing.variants || []) {
      const sku = (variant.sku || '').trim().toLowerCase();
      if (sku && requestedSkus.has(sku)) {
        throw new MedusaAdminApiError(
          `SKU "${variant.sku}" is already assigned to "${existing.title}".`,
          409,
          'duplicate_book_conflict',
        );
      }
      const existingIsbn = String(
        (variant.metadata as Record<string, unknown> | undefined)?.isbn13 ||
          variant.ean ||
          variant.barcode ||
          '',
      ).replace(/[^0-9]/g, '');
      if (existingIsbn && requestedIsbns.has(existingIsbn)) {
        throw new MedusaAdminApiError(
          `ISBN-13 "${existingIsbn}" is already assigned to "${existing.title}".`,
          409,
          'duplicate_book_conflict',
        );
      }
    }
  }
}

async function syncBookEditionStockLevels(
  config: MedusaStoreConfig,
  product: MedusaAdminProduct,
  editions: UpsertMedusaBookEditionInput[],
  locationId?: string,
): Promise<MedusaAdminProduct> {
  const editionsWithStock = editions.filter(
    (e) => e.format !== 'eBook' && typeof e.stockOnHand === 'number' && Number.isInteger(e.stockOnHand) && e.stockOnHand >= 0,
  );
  if (editionsWithStock.length === 0 || !locationId) {
    return product;
  }

  let hydrated = product;
  const hasInventoryLinks = (product.variants || []).some(
    (v) => Array.isArray(v.inventory_items) && v.inventory_items.length > 0,
  );
  if (!hasInventoryLinks) {
    try {
      const reloaded = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
        config,
        'GET',
        `/admin/products/${encodeURIComponent(product.id)}?fields=${encodeURIComponent(
          '+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection',
        )}`,
      );
      if (reloaded.product) hydrated = reloaded.product;
    } catch {
      return product;
    }
  }

  let updatedAny = false;
  for (const edition of editionsWithStock) {
    const matchedVariant =
      hydrated.variants?.find((v) => edition.id && v.id === edition.id) ||
      hydrated.variants?.find(
        (v) => (v.sku || '').trim().toLowerCase() === edition.sku.trim().toLowerCase(),
      );
    const invEntry = matchedVariant?.inventory_items?.[0];
    const inventoryItemId = invEntry?.inventory_item_id || invEntry?.inventory?.id;
    if (!inventoryItemId || !SAFE_ID_RE.test(inventoryItemId)) continue;

    await adjustMedusaInventoryLevel(config, {
      inventoryItemId,
      locationId,
      stockedQuantity: edition.stockOnHand!,
    });
    updatedAny = true;
  }

  if (!updatedAny) return hydrated;

  try {
    const finalRes = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
      config,
      'GET',
      `/admin/products/${encodeURIComponent(product.id)}?fields=${encodeURIComponent(
        '+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection',
      )}`,
    );
    return finalRes.product || hydrated;
  } catch {
    return hydrated;
  }
}

export async function createMedusaBookstoreProduct(
  config: MedusaStoreConfig,
  input: UpsertMedusaBookInput,
): Promise<MedusaAdminProduct> {
  const overview = await getMedusaAdminOverview(config);
  const bookstoreChannelId = overview.bookstoreChannel?.id || config.bookstoreSalesChannelId;
  await assertNoDuplicateBookIdentifiers(config, {
    handle: input.handle,
    editions: input.editions,
  });

  const formatValues = Array.from(new Set(input.editions.map((e) => e.format)));
  const payload: Record<string, unknown> = {
    title: input.title,
    subtitle: input.subtitle || undefined,
    handle: input.handle,
    description: input.description || '',
    status: input.status || 'draft',
    ...(input.thumbnail ? { thumbnail: input.thumbnail } : {}),
    ...(input.categoryIds?.length
      ? { categories: input.categoryIds.map((id) => ({ id })) }
      : {}),
    ...(input.collectionId ? { collection_id: input.collectionId } : {}),
    ...(bookstoreChannelId ? { sales_channels: [{ id: bookstoreChannelId }] } : {}),
    options: [
      {
        title: 'Format',
        values: formatValues.length > 0 ? formatValues : ['Paperback'],
      },
    ],
    variants: input.editions.map((edition) => {
      const isDigital = edition.format === 'eBook';
      return {
        title: edition.format,
        sku: edition.sku,
        ...(edition.isbn13 ? { ean: edition.isbn13, barcode: edition.isbn13 } : {}),
        manage_inventory: !isDigital,
        allow_backorder: false,
        ...(edition.weightGrams && !isDigital ? { weight: edition.weightGrams } : {}),
        options: { Format: edition.format },
        prices: [
          {
            amount: Math.round(edition.salePriceInr),
            currency_code: 'inr',
          },
        ],
        metadata: {
          format: edition.format.toLowerCase(),
          isbn13: edition.isbn13 || '',
          mrp_inr: Math.round(edition.mrpInr),
          reorder_point: edition.reorderPoint ?? 10,
          pages: edition.pages ?? 0,
          active: edition.active !== false,
          hsn_code: isDigital ? '998431' : input.hsnCode || '4901',
          gst_rate_percent: isDigital ? 18 : input.gstRatePercent ?? 0,
        },
      };
    }),
    metadata: {
      product_type: 'book',
      author_ids: input.authorIds || [],
      author_name: input.authorName || '',
      language: input.language || 'English',
      genre: input.genre || '',
      imprint: input.imprint || 'Astralink Publishing',
      publishing_project_id: input.publishingProjectId || '',
      collection_ids: input.collectionIds || (input.collectionId ? [input.collectionId] : []),
      ...(input.thumbnail ? { cover_image_url: input.thumbnail } : {}),
      featured: Boolean(input.featured),
      new_arrival: Boolean(input.newArrival),
      bestseller: Boolean(input.bestseller),
      hsn_code: input.hsnCode || '4901',
      gst_rate_percent: input.gstRatePercent ?? 0,
    },
  };

  const created = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'POST',
    '/admin/products',
    payload,
  );
  if (!created.product) {
    throw new MedusaAdminApiError('Medusa Admin API did not return created book product.', 502);
  }
  const locationId = overview.primaryStockLocation?.id || config.stockLocationId || undefined;
  return syncBookEditionStockLevels(config, created.product, input.editions, locationId);
}

export async function updateMedusaBookstoreProduct(
  config: MedusaStoreConfig,
  productId: string,
  input: Partial<UpsertMedusaBookInput>,
): Promise<MedusaAdminProduct> {
  if (!SAFE_ID_RE.test(productId)) {
    throw new MedusaAdminApiError('Invalid Medusa product ID.', 400, 'invalid_product_id');
  }

  const existingRes = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'GET',
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      '+metadata,+variants,+variants.prices,+sales_channels,+categories,+collection',
    )}`,
  );
  const existing = existingRes.product;
  if (!existing) {
    throw new MedusaAdminApiError('Book product not found in Medusa.', 404, 'not_found');
  }

  if (input.handle !== undefined || (Array.isArray(input.editions) && input.editions.length > 0)) {
    await assertNoDuplicateBookIdentifiers(
      config,
      {
        handle: input.handle,
        editions: input.editions,
      },
      productId,
    );
  }

  const overview = await getMedusaAdminOverview(config);
  const bookstoreChannelId = overview.bookstoreChannel?.id || config.bookstoreSalesChannelId;
  const hasBookstoreChannel = Boolean(
    bookstoreChannelId &&
      existing.sales_channels?.some((ch) => ch.id === bookstoreChannelId),
  );

  const mergedMetadata: Record<string, unknown> = {
    ...(existing.metadata || {}),
    product_type: 'book',
    ...(input.authorIds !== undefined ? { author_ids: input.authorIds } : {}),
    ...(input.authorName !== undefined ? { author_name: input.authorName } : {}),
    ...(input.language !== undefined ? { language: input.language } : {}),
    ...(input.genre !== undefined ? { genre: input.genre } : {}),
    ...(input.imprint !== undefined ? { imprint: input.imprint } : {}),
    ...(input.publishingProjectId !== undefined
      ? { publishing_project_id: input.publishingProjectId }
      : {}),
    ...(input.collectionIds !== undefined ? { collection_ids: input.collectionIds } : {}),
    ...(input.thumbnail !== undefined ? { cover_image_url: input.thumbnail } : {}),
    ...(input.featured !== undefined ? { featured: Boolean(input.featured) } : {}),
    ...(input.newArrival !== undefined ? { new_arrival: Boolean(input.newArrival) } : {}),
    ...(input.bestseller !== undefined ? { bestseller: Boolean(input.bestseller) } : {}),
    ...(input.hsnCode !== undefined ? { hsn_code: input.hsnCode } : {}),
    ...(input.gstRatePercent !== undefined ? { gst_rate_percent: input.gstRatePercent } : {}),
  };

  const body: Record<string, unknown> = {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
    ...(input.handle !== undefined ? { handle: input.handle } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.thumbnail !== undefined ? { thumbnail: input.thumbnail } : {}),
    ...(input.categoryIds !== undefined
      ? { categories: input.categoryIds.map((id) => ({ id })) }
      : {}),
    ...(input.collectionId !== undefined ? { collection_id: input.collectionId } : {}),
    ...(!hasBookstoreChannel && bookstoreChannelId
      ? {
          sales_channels: [
            ...(existing.sales_channels || []).map((ch) => ({ id: ch.id })),
            { id: bookstoreChannelId },
          ],
        }
      : {}),
    metadata: mergedMetadata,
  };

  await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'POST',
    `/admin/products/${encodeURIComponent(productId)}`,
    body,
  );

  if (Array.isArray(input.editions)) {
    for (const edition of input.editions) {
      const matched =
        existing.variants?.find((v) => edition.id && v.id === edition.id) ||
        existing.variants?.find(
          (v) => (v.sku || '').toLowerCase() === edition.sku.toLowerCase(),
        );
      const isDigital = edition.format === 'eBook';
      const variantBody: Record<string, unknown> = {
        title: edition.format,
        sku: edition.sku,
        ...(edition.isbn13 ? { ean: edition.isbn13, barcode: edition.isbn13 } : {}),
        manage_inventory: !isDigital,
        ...(edition.weightGrams && !isDigital ? { weight: edition.weightGrams } : {}),
        prices: [{ amount: Math.round(edition.salePriceInr), currency_code: 'inr' }],
        metadata: {
          ...(matched?.metadata || {}),
          format: edition.format.toLowerCase(),
          isbn13: edition.isbn13 || '',
          mrp_inr: Math.round(edition.mrpInr),
          reorder_point: edition.reorderPoint ?? 10,
          pages: edition.pages ?? 0,
          active: edition.active !== false,
          hsn_code: isDigital ? '998431' : input.hsnCode || '4901',
          gst_rate_percent: isDigital ? 18 : input.gstRatePercent ?? 0,
        },
      };

      if (matched?.id) {
        await medusaAdminRequest(
          config,
          'POST',
          `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(
            matched.id,
          )}`,
          variantBody,
        );
      } else {
        await medusaAdminRequest(
          config,
          'POST',
          `/admin/products/${encodeURIComponent(productId)}/variants`,
          {
            ...variantBody,
            options: { Format: edition.format },
          },
        );
      }
    }
  }

  const refreshed = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'GET',
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      '+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection',
    )}`,
  );
  if (!refreshed.product) {
    throw new MedusaAdminApiError('Unable to reload updated book product.', 502);
  }
  if (Array.isArray(input.editions) && input.editions.length > 0) {
    const locationId = overview.primaryStockLocation?.id || config.stockLocationId || undefined;
    return syncBookEditionStockLevels(config, refreshed.product, input.editions, locationId);
  }
  return refreshed.product;
}

export async function setMedusaProductPublication(
  config: MedusaStoreConfig,
  productId: string,
  action: 'publish' | 'withdraw',
): Promise<MedusaAdminProduct> {
  if (!SAFE_ID_RE.test(productId)) {
    throw new MedusaAdminApiError('Invalid Medusa product ID.', 400, 'invalid_product_id');
  }
  const status = action === 'publish' ? 'published' : 'draft';
  const payload: Record<string, unknown> = { status };

  if (action === 'publish') {
    const [existingRes, overview] = await Promise.all([
      medusaAdminRequest<{ product?: MedusaAdminProduct }>(
        config,
        'GET',
        `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
          '+metadata,+variants,+variants.prices,+sales_channels',
        )}`,
      ),
      getMedusaAdminOverview(config),
    ]);
    const current = existingRes.product;
    if (!current) {
      throw new MedusaAdminApiError('Book product not found in Medusa.', 404, 'not_found');
    }
    const hasActiveInrVariant = (current.variants || []).some((v) => {
      const vMeta = (v.metadata || {}) as Record<string, unknown>;
      if (vMeta.active === false) return false;
      return getInrPrice(v) > 0;
    });
    if (!hasActiveInrVariant) {
      throw new MedusaAdminApiError(
        'Cannot publish a book without at least one active edition priced in INR.',
        422,
        'publish_validation_failed',
      );
    }

    const bookstoreChannelId = overview.bookstoreChannel?.id || config.bookstoreSalesChannelId;
    if (
      bookstoreChannelId &&
      !current.sales_channels?.some((ch) => ch.id === bookstoreChannelId)
    ) {
      payload.sales_channels = [
        ...(current.sales_channels || []).map((ch) => ({ id: ch.id })),
        { id: bookstoreChannelId },
      ];
    }
  }

  const res = await medusaAdminRequest<{ product?: MedusaAdminProduct }>(
    config,
    'POST',
    `/admin/products/${encodeURIComponent(productId)}`,
    payload,
  );
  if (!res.product) {
    throw new MedusaAdminApiError('Failed to update product publication status.', 502);
  }
  return res.product;
}

export async function adjustMedusaInventoryLevel(
  config: MedusaStoreConfig,
  input: AdjustMedusaInventoryInput,
): Promise<{
  inventoryItemId: string;
  locationId: string;
  stockedQuantity: number;
}> {
  if (!SAFE_ID_RE.test(input.inventoryItemId)) {
    throw new MedusaAdminApiError('Invalid Medusa inventory item ID.', 400, 'invalid_inventory_id');
  }
  if (!Number.isInteger(input.stockedQuantity) || input.stockedQuantity < 0 || input.stockedQuantity > 1_000_000) {
    throw new MedusaAdminApiError(
      'Stocked quantity must be a whole number between 0 and 1,000,000.',
      400,
      'invalid_quantity',
    );
  }

  const overview = await getMedusaAdminOverview(config);
  const locationId = input.locationId || overview.primaryStockLocation?.id || config.stockLocationId;
  if (!locationId || !SAFE_ID_RE.test(locationId)) {
    throw new MedusaAdminApiError(
      'No Medusa stock location is configured for inventory adjustment.',
      422,
      'missing_stock_location',
    );
  }

  try {
    await medusaAdminRequest(
      config,
      'POST',
      `/admin/inventory-items/${encodeURIComponent(
        input.inventoryItemId,
      )}/location-levels/${encodeURIComponent(locationId)}`,
      {
        stocked_quantity: input.stockedQuantity,
      },
    );
  } catch (err) {
    if (err instanceof MedusaAdminApiError && err.statusCode === 404) {
      // Location level not yet initialized for this SKU at the Jaipur warehouse — create it.
      await medusaAdminRequest(
        config,
        'POST',
        `/admin/inventory-items/${encodeURIComponent(input.inventoryItemId)}/location-levels`,
        {
          location_id: locationId,
          stocked_quantity: input.stockedQuantity,
        },
      );
    } else {
      throw err;
    }
  }

  return {
    inventoryItemId: input.inventoryItemId,
    locationId,
    stockedQuantity: input.stockedQuantity,
  };
}

export async function listMedusaCategories(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaAdminCategory[]> {
  const res = await medusaAdminRequest<{ product_categories?: MedusaAdminCategory[] }>(
    config,
    'GET',
    '/admin/product-categories?limit=100',
  );
  return res.product_categories || [];
}

export async function createMedusaCategory(
  config: MedusaStoreConfig,
  input: {
    name: string;
    handle: string;
    description?: string;
    parentCategoryId?: string | null;
    isActive?: boolean;
  },
): Promise<MedusaAdminCategory> {
  const res = await medusaAdminRequest<{ product_category?: MedusaAdminCategory }>(
    config,
    'POST',
    '/admin/product-categories',
    {
      name: input.name,
      handle: input.handle,
      description: input.description || '',
      is_active: input.isActive !== false,
      ...(input.parentCategoryId ? { parent_category_id: input.parentCategoryId } : {}),
    },
  );
  if (!res.product_category) {
    throw new MedusaAdminApiError('Failed to create Medusa product category.', 502);
  }
  return res.product_category;
}

export async function listMedusaCollections(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaAdminCollection[]> {
  const res = await medusaAdminRequest<{ collections?: MedusaAdminCollection[] }>(
    config,
    'GET',
    '/admin/collections?limit=100',
  );
  return res.collections || [];
}

export async function createMedusaCollection(
  config: MedusaStoreConfig,
  input: {
    title: string;
    handle: string;
    description?: string;
    featured?: boolean;
  },
): Promise<MedusaAdminCollection> {
  const res = await medusaAdminRequest<{ collection?: MedusaAdminCollection }>(
    config,
    'POST',
    '/admin/collections',
    {
      title: input.title,
      handle: input.handle,
      metadata: {
        description: input.description || '',
        featured: Boolean(input.featured),
      },
    },
  );
  if (!res.collection) {
    throw new MedusaAdminApiError('Failed to create Medusa product collection.', 502);
  }
  return res.collection;
}

// ============================================================================
// M04: Promotions & Discounts (/admin/promotions)
// ============================================================================

export interface MedusaAdminPromotion {
  id: string;
  code: string;
  type: 'standard' | 'buyget' | string;
  status: 'draft' | 'active' | 'inactive' | string;
  is_automatic?: boolean;
  application_method?: {
    type?: 'percentage' | 'fixed' | string;
    target_type?: string;
    allocation?: string;
    value?: number;
    currency_code?: string;
  };
  rules?: Array<{
    attribute?: string;
    operator?: string;
    values?: Array<{ value?: string }>;
  }>;
  campaign?: {
    id?: string;
    name?: string;
    starts_at?: string | null;
    ends_at?: string | null;
  } | null;
  created_at?: string;
  updated_at?: string;
}

export interface UpsertMedusaPromotionInput {
  code: string;
  title?: string;
  type: 'percentage' | 'fixed';
  value: number;
  minOrderInr?: number;
  status?: 'active' | 'draft' | 'inactive';
  startsAt?: string;
  endsAt?: string;
  salesChannelIds?: string[];
  productIds?: string[];
  collectionIds?: string[];
}

export async function listMedusaPromotions(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaAdminPromotion[]> {
  const res = await medusaAdminRequest<{ promotions?: MedusaAdminPromotion[] }>(
    config,
    'GET',
    '/admin/promotions?limit=100',
  );
  return res.promotions || [];
}

export async function createMedusaPromotion(
  config: MedusaStoreConfig,
  input: UpsertMedusaPromotionInput,
): Promise<MedusaAdminPromotion> {
  const rules: Array<{ attribute: string; operator: string; values: string[] }> = [];
  if (input.salesChannelIds?.length) {
    rules.push({
      attribute: 'sales_channel_id',
      operator: 'in',
      values: input.salesChannelIds,
    });
  }
  if (input.minOrderInr && input.minOrderInr > 0) {
    rules.push({
      attribute: 'subtotal',
      operator: 'gte',
      values: [String(Math.round(input.minOrderInr))],
    });
  }

  const targetRules: Array<{ attribute: string; operator: string; values: string[] }> = [];
  if (input.productIds?.length) {
    targetRules.push({
      attribute: 'items.product.id',
      operator: 'in',
      values: input.productIds,
    });
  }
  if (input.collectionIds?.length) {
    targetRules.push({
      attribute: 'items.product.collection_id',
      operator: 'in',
      values: input.collectionIds,
    });
  }

  const payload: Record<string, unknown> = {
    code: input.code.trim().toUpperCase(),
    type: 'standard',
    status: input.status || 'active',
    is_automatic: false,
    application_method: {
      type: input.type,
      target_type: targetRules.length > 0 ? 'items' : 'order',
      allocation: targetRules.length > 0 ? 'each' : 'across',
      value: input.type === 'percentage' ? input.value : Math.round(input.value),
      currency_code: 'inr',
      ...(targetRules.length > 0 ? { target_rules: targetRules } : {}),
    },
    ...(rules.length > 0 ? { rules } : {}),
    ...(input.startsAt || input.endsAt
      ? {
          campaign: {
            name: input.title || input.code.trim().toUpperCase(),
            campaign_identifier: `camp_${input.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now()}`,
            ...(input.startsAt ? { starts_at: input.startsAt } : {}),
            ...(input.endsAt ? { ends_at: input.endsAt } : {}),
          },
        }
      : {}),
  };

  const res = await medusaAdminRequest<{ promotion?: MedusaAdminPromotion }>(
    config,
    'POST',
    '/admin/promotions',
    payload,
  );
  if (!res.promotion) {
    throw new MedusaAdminApiError('Failed to create Medusa promotion.', 502);
  }
  return res.promotion;
}

export async function updateMedusaPromotion(
  config: MedusaStoreConfig,
  promotionId: string,
  patch: Partial<UpsertMedusaPromotionInput>,
): Promise<MedusaAdminPromotion> {
  if (!SAFE_ID_RE.test(promotionId)) {
    throw new MedusaAdminApiError('Invalid Medusa promotion ID.', 400, 'invalid_promotion_id');
  }
  const body: Record<string, unknown> = {
    ...(patch.code ? { code: patch.code.trim().toUpperCase() } : {}),
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.type && typeof patch.value === 'number'
      ? {
          application_method: {
            type: patch.type,
            value: patch.type === 'percentage' ? patch.value : Math.round(patch.value),
            currency_code: 'inr',
          },
        }
      : {}),
  };
  const res = await medusaAdminRequest<{ promotion?: MedusaAdminPromotion }>(
    config,
    'POST',
    `/admin/promotions/${encodeURIComponent(promotionId)}`,
    body,
  );
  if (!res.promotion) {
    throw new MedusaAdminApiError('Failed to update Medusa promotion.', 502);
  }
  return res.promotion;
}

// ============================================================================
// M04: Shipping Options (/admin/shipping-options)
// ============================================================================

export interface MedusaAdminShippingOption {
  id: string;
  name: string;
  price_type?: string;
  service_zone_id?: string;
  provider_id?: string;
  prices?: Array<{ amount?: number; currency_code?: string }>;
}

export async function listMedusaShippingOptions(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<MedusaAdminShippingOption[]> {
  const res = await medusaAdminRequest<{ shipping_options?: MedusaAdminShippingOption[] }>(
    config,
    'GET',
    '/admin/shipping-options?limit=100',
  );
  return res.shipping_options || [];
}

// ============================================================================
// M05: Orders & Fulfilment (/admin/orders)
// ============================================================================

export interface MedusaAdminRawOrder {
  id: string;
  display_id?: number;
  customer_id?: string;
  email?: string;
  currency_code?: string;
  status?: string;
  payment_status?: string;
  fulfillment_status?: string;
  subtotal?: number;
  discount_total?: number;
  shipping_total?: number;
  tax_total?: number;
  total?: number;
  sales_channel_id?: string;
  metadata?: Record<string, unknown> | null;
  shipping_address?: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    address_1?: string;
    city?: string;
    province?: string;
    postal_code?: string;
  } | null;
  items?: Array<{
    id?: string;
    title?: string;
    variant_id?: string;
    variant_sku?: string;
    quantity?: number;
    unit_price?: number;
    metadata?: Record<string, unknown> | null;
  }>;
  fulfillments?: Array<{
    id?: string;
    provider_id?: string;
    shipped_at?: string | null;
    delivered_at?: string | null;
    canceled_at?: string | null;
    labels?: Array<{ tracking_number?: string; tracking_url?: string }>;
  }>;
  created_at?: string;
  updated_at?: string;
}

export function mapMedusaAdminOrderToCommerceOrder(
  raw: MedusaAdminRawOrder,
  publishingChannelId?: string,
): CommerceOrderRecord {
  const meta = (raw.metadata || {}) as Record<string, unknown>;
  const isBookstore =
    meta.channel === 'bookstore' ||
    meta.order_type === 'bookstore' ||
    (Boolean(publishingChannelId) && Boolean(raw.sales_channel_id) && raw.sales_channel_id !== publishingChannelId);
  const classification: CommerceOrderClassification = isBookstore ? 'bookstore' : 'publishing';

  const rawPay = String(raw.payment_status || '').toLowerCase();
  const paymentStatus: CommercePaymentStatus =
    rawPay === 'captured' || rawPay === 'paid'
      ? 'paid'
      : rawPay === 'partially_captured'
        ? 'partially_paid'
        : rawPay === 'refunded'
          ? 'refunded'
          : rawPay === 'partially_refunded'
            ? 'partially_refunded'
            : rawPay === 'canceled' || rawPay === 'cancelled'
              ? 'cancelled'
              : 'pending_payment';

  const rawStatus = String(raw.status || '').toLowerCase();
  const rawFul = String(raw.fulfillment_status || '').toLowerCase();
  const fulfilmentStatus: CommerceFulfilmentStatus =
    rawStatus === 'canceled' || rawStatus === 'cancelled'
      ? 'cancelled'
      : rawFul === 'delivered'
        ? 'delivered'
        : rawFul === 'shipped' || rawFul === 'partially_shipped'
          ? 'shipped'
          : rawFul === 'fulfilled' || rawFul === 'partially_fulfilled'
            ? 'packed'
            : paymentStatus === 'paid'
              ? 'confirmed'
              : 'pending_payment';

  const totalInr = typeof raw.total === 'number' ? Number(raw.total.toFixed(2)) : 0;
  const paidAmountInr = paymentStatus === 'paid' ? totalInr : 0;
  const orderNumber =
    typeof raw.display_id === 'number' ? `AST-${raw.display_id}` : raw.id;

  const items = (raw.items || []).map((item, idx) => {
    const itemMeta = (item.metadata || {}) as Record<string, unknown>;
    const fmt = String(itemMeta.format || '').toLowerCase();
    const format: 'paperback' | 'hardcover' | 'ebook' | 'publishing_plan' =
      classification === 'publishing'
        ? 'publishing_plan'
        : fmt === 'ebook'
          ? 'ebook'
          : fmt === 'hardcover'
            ? 'hardcover'
            : 'paperback';
    const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
    const unitPriceInr = typeof item.unit_price === 'number' ? Number(item.unit_price.toFixed(2)) : 0;
    return {
      id: item.id || `item_${idx + 1}`,
      title: item.title || 'Order Item',
      variantId: item.variant_id || '',
      sku: item.variant_sku || '',
      format,
      quantity: qty,
      unitPriceInr,
      lineTotalInr: Number((unitPriceInr * qty).toFixed(2)),
    };
  });

  const addr = raw.shipping_address;
  const addressSummary = addr
    ? [addr.address_1, addr.city, addr.province, addr.postal_code].filter(Boolean).join(', ')
    : '';
  const customerName =
    [addr?.first_name, addr?.last_name].filter(Boolean).join(' ') ||
    (typeof meta.author_name === 'string' && meta.author_name) ||
    raw.email ||
    'Astralink Customer';
  const latestLabel = raw.fulfillments?.find((f) => f.labels?.length)?.labels?.[0];

  const ownerUid = typeof meta.owner_uid === 'string' ? meta.owner_uid : '';
  const createdAt = raw.created_at || new Date().toISOString();

  return {
    id: raw.id,
    orderNumber,
    classification,
    ownerUid,
    customerId: raw.customer_id || '',
    customerName,
    customerEmail: raw.email || '',
    ...(addr?.phone ? { customerPhone: addr.phone } : {}),
    currencyCode: 'INR',
    items,
    subtotalInr: typeof raw.subtotal === 'number' ? Number(raw.subtotal.toFixed(2)) : totalInr,
    discountInr: typeof raw.discount_total === 'number' ? Number(raw.discount_total.toFixed(2)) : 0,
    shippingInr: typeof raw.shipping_total === 'number' ? Number(raw.shipping_total.toFixed(2)) : 0,
    taxInr: typeof raw.tax_total === 'number' ? Number(raw.tax_total.toFixed(2)) : 0,
    totalInr,
    paidAmountInr,
    outstandingBalanceInr: Math.max(0, Number((totalInr - paidAmountInr).toFixed(2))),
    paymentStatus,
    fulfilmentStatus,
    shippingAddressSummary:
      addressSummary ||
      (classification === 'publishing' ? 'Publishing Services' : 'Digital / Standard Delivery'),
    ...(latestLabel?.tracking_number ? { trackingNumber: latestLabel.tracking_number } : {}),
    ...(latestLabel?.tracking_url ? { trackingUrl: latestLabel.tracking_url } : {}),
    shipmentUpdates: [],
    digitalEntitlements: items
      .filter((item) => item.format === 'ebook')
      .map((item, idx) => ({
        id: `ent_${raw.id}_${idx + 1}`,
        orderId: raw.id,
        ownerUid,
        bookId: item.variantId,
        editionId: item.id,
        title: item.title,
        sku: item.sku,
        format: 'ebook' as const,
        status: paymentStatus === 'paid' ? ('eligible' as const) : ('locked' as const),
      })),
    ...(typeof meta.agreement_id === 'string' ? { agreementId: meta.agreement_id } : {}),
    createdAt,
    updatedAt: raw.updated_at || createdAt,
  };
}

export async function listMedusaAdminOrders(
  config: MedusaStoreConfig = loadMedusaStoreConfig(),
): Promise<CommerceOrderRecord[]> {
  const overview = await getMedusaAdminOverview(config);
  const query = new URLSearchParams({
    limit: '100',
    fields:
      '+metadata,+items.*,+shipping_address.*,+fulfillments.*,+fulfillments.labels.*',
  });
  const res = await medusaAdminRequest<{ orders?: MedusaAdminRawOrder[] }>(
    config,
    'GET',
    `/admin/orders?${query.toString()}`,
  );
  return (res.orders || []).map((o) =>
    mapMedusaAdminOrderToCommerceOrder(o, overview.publishingChannel?.id),
  );
}

export async function getMedusaAdminOrder(
  config: MedusaStoreConfig,
  orderId: string,
): Promise<CommerceOrderRecord | null> {
  if (!SAFE_ID_RE.test(orderId)) return null;
  const overview = await getMedusaAdminOverview(config);
  const res = await medusaAdminRequest<{ order?: MedusaAdminRawOrder }>(
    config,
    'GET',
    `/admin/orders/${encodeURIComponent(orderId)}?fields=${encodeURIComponent(
      '+metadata,+items.*,+shipping_address.*,+fulfillments.*,+fulfillments.labels.*',
    )}`,
  );
  if (!res.order) return null;
  return mapMedusaAdminOrderToCommerceOrder(res.order, overview.publishingChannel?.id);
}

export async function cancelMedusaAdminOrder(
  config: MedusaStoreConfig,
  orderId: string,
): Promise<void> {
  if (!SAFE_ID_RE.test(orderId)) {
    throw new MedusaAdminApiError('Invalid Medusa order ID.', 400, 'invalid_order_id');
  }
  await medusaAdminRequest(
    config,
    'POST',
    `/admin/orders/${encodeURIComponent(orderId)}/cancel`,
    {},
  );
}

export async function createMedusaAdminFulfillment(
  config: MedusaStoreConfig,
  orderId: string,
  items: Array<{ id: string; quantity: number }>,
): Promise<void> {
  if (!SAFE_ID_RE.test(orderId)) {
    throw new MedusaAdminApiError('Invalid Medusa order ID.', 400, 'invalid_order_id');
  }
  await medusaAdminRequest(
    config,
    'POST',
    `/admin/orders/${encodeURIComponent(orderId)}/fulfillments`,
    { items },
  );
}
