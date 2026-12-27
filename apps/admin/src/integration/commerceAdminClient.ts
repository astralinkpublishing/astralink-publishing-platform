import type {
  BookEdition,
  BookstoreRole,
  BookstoreState,
  CatalogueAuthor,
  CoverPalette,
  DigitalFulfillmentStatus,
  DiscountCoupon,
  DispatchSettings,
  EditionFormat,
  InventoryAllocation,
  PaymentStatus,
  PhysicalFulfillmentStatus,
  PublicationState,
  ShippingZone,
  StockLocation,
  StoreBook,
  StoreCategory,
  StoreCollection,
  StoreOrder,
} from '../features/bookstore/types';

export interface LiveCommerceStatus {
  configured: boolean;
  reachable: boolean;
  indiaRegion: { id: string; name: string; currency_code: string } | null;
  publishingChannel: { id: string; name: string } | null;
  bookstoreChannel: { id: string; name: string } | null;
  primaryStockLocation: {
    id: string;
    name: string;
    address?: { city?: string; province?: string; country_code?: string };
  } | null;
  stockLocations: Array<{
    id: string;
    name: string;
    address?: { city?: string; province?: string; country_code?: string };
  }>;
  missingVars: string[];
  capabilities: {
    catalogueManager: boolean;
    cataloguePublisher: boolean;
    publicationApprover: boolean;
    storefrontPreview: boolean;
    isAdmin: boolean;
  };
  deferredIntegrations?: {
    zohoPayments: string;
    zohoBooks: string;
    liveCheckoutEnabled: boolean;
  };
  error?: string;
  checkedAt?: string;
}

export interface LivePublishingPlan {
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

export interface LiveMedusaProduct {
  id: string;
  title: string;
  subtitle?: string | null;
  handle: string;
  description?: string | null;
  status: string;
  thumbnail?: string | null;
  categories?: Array<{ id: string; name?: string; handle?: string }>;
  collection_id?: string | null;
  collection?: { id: string; title?: string; handle?: string } | null;
  metadata?: Record<string, unknown> | null;
  updated_at?: string;
  variants?: Array<{
    id: string;
    title: string;
    sku?: string | null;
    barcode?: string | null;
    ean?: string | null;
    manage_inventory?: boolean;
    weight?: number | null;
    prices?: Array<{ amount: number; currency_code: string }>;
    metadata?: Record<string, unknown> | null;
    inventory_items?: Array<{
      inventory_item_id?: string;
      inventory?: {
        id?: string;
        location_levels?: Array<{
          location_id?: string;
          stocked_quantity?: number;
          reserved_quantity?: number;
          available_quantity?: number;
        }>;
      };
    }>;
  }>;
}

export interface LiveMedusaCategory {
  id: string;
  name: string;
  handle: string;
  description?: string;
  parent_category_id?: string | null;
  is_active?: boolean;
  rank?: number;
}

export interface LiveMedusaCollection {
  id: string;
  title: string;
  handle: string;
  metadata?: Record<string, unknown>;
}

export interface LiveMedusaPromotion {
  id: string;
  code: string;
  type?: string;
  status?: string;
  application_method?: {
    type?: 'percentage' | 'fixed' | string;
    value?: number;
    currency_code?: string;
  };
  rules?: Array<{
    attribute?: string;
    operator?: string;
    values?: Array<{ value?: string }>;
  }>;
  campaign?: {
    name?: string;
    starts_at?: string | null;
    ends_at?: string | null;
  } | null;
}

export interface LiveShippingZone {
  id: string;
  name: string;
  regions: string[];
  pincodePrefixes: string[];
  serviceable: boolean;
  methods: Array<{
    id: string;
    name: string;
    carrier: string;
    estimatedDays: string;
    flatRateInr: number;
    weightRatePer500gInr?: number;
    freeThresholdInr: number;
    authorCopyFlatRateInr?: number;
    codAvailable: boolean;
    active: boolean;
  }>;
}

export interface LiveDispatchSettings {
  originWarehouseName: string;
  originPincode: string;
  handlingHours: number;
  cutoffTimeIst: string;
  autoAssignAwb: boolean;
  enableCod: boolean;
  maxCodOrderInr: number;
}

export interface LiveCommerceOrder {
  id: string;
  orderNumber: string;
  classification: 'publishing' | 'bookstore';
  ownerUid: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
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
  couponCode?: string;
  paymentStatus:
    | 'pending_payment'
    | 'partially_paid'
    | 'paid'
    | 'refund_requested'
    | 'partially_refunded'
    | 'refunded'
    | 'cancelled';
  paymentMethod?: string;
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
  dispatchedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  digitalEntitlements?: Array<{
    id: string;
    status: 'locked' | 'eligible' | 'issued' | 'revoked';
    issuedAt?: string;
    accessCodeRef?: string;
  }>;
  refundRequest?: {
    amountInr: number;
    reason: string;
    status: 'requested' | 'approved' | 'rejected';
    requestedAt: string;
    resolvedAt?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface LiveAdminAuthor {
  id: string;
  displayName: string;
  slug: string;
  role: string;
  location: string;
  bio: string;
  awards: string;
  photoUrl: string;
  photoPalette: string;
  initials: string;
  status: 'published' | 'draft';
  showOnOurAuthors: boolean;
  featured: boolean;
  linkedBookIds: string[];
  updatedAt: string;
}

export type BearerTokenProvider = () => Promise<string | null>;

function resolveCommerceBaseUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const explicit = (env.VITE_PUBLISHING_API_URL || env.VITE_ASTRALINK_PUBLISHING_ORIGIN || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location.hostname === 'admin.astralink.in') {
    return 'https://astralink.in';
  }
  return '';
}

async function commerceRequest<T>(
  getBearerToken: BearerTokenProvider,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const token = await getBearerToken();
  if (!token) {
    throw new Error('Admin sign-in is required to access live Medusa commerce.');
  }

  const baseUrl = resolveCommerceBaseUrl();
  const response = await fetch(`${baseUrl}/api/admin/v1/commerce${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !payload) {
    throw new Error(payload?.error || `Commerce API request failed (HTTP ${response.status}).`);
  }
  return payload;
}

export function createCommerceAdminClient(getBearerToken: BearerTokenProvider) {
  return {
    getStatus: () => commerceRequest<LiveCommerceStatus>(getBearerToken, 'GET', '/status'),
    listPlans: () =>
      commerceRequest<{ plans: LivePublishingPlan[] }>(getBearerToken, 'GET', '/plans'),
    updatePlan: (productId: string, patch: Record<string, unknown>) =>
      commerceRequest<{ plan: LivePublishingPlan }>(
        getBearerToken,
        'PATCH',
        `/plans/${encodeURIComponent(productId)}`,
        patch,
      ),
    listBooks: () =>
      commerceRequest<{ books: LiveMedusaProduct[] }>(getBearerToken, 'GET', '/books'),
    createBook: (payload: Record<string, unknown>) =>
      commerceRequest<{ book: LiveMedusaProduct }>(getBearerToken, 'POST', '/books', payload),
    updateBook: (productId: string, payload: Record<string, unknown>) =>
      commerceRequest<{ book: LiveMedusaProduct }>(
        getBearerToken,
        'PATCH',
        `/books/${encodeURIComponent(productId)}`,
        payload,
      ),
    setBookPublication: (productId: string, action: 'publish' | 'withdraw') =>
      commerceRequest<{ book: LiveMedusaProduct }>(
        getBearerToken,
        'POST',
        `/books/${encodeURIComponent(productId)}/publication`,
        { action },
      ),
    adjustInventory: (inventoryItemId: string, stockedQuantity: number, locationId?: string) =>
      commerceRequest<{
        inventory: { inventoryItemId: string; locationId: string; stockedQuantity: number };
      }>(getBearerToken, 'POST', `/inventory/${encodeURIComponent(inventoryItemId)}`, {
        stockedQuantity,
        ...(locationId ? { locationId } : {}),
      }),
    listCategories: () =>
      commerceRequest<{ categories: LiveMedusaCategory[] }>(getBearerToken, 'GET', '/categories'),
    createCategory: (payload: Record<string, unknown>) =>
      commerceRequest<{ category: LiveMedusaCategory }>(
        getBearerToken,
        'POST',
        '/categories',
        payload,
      ),
    listCollections: () =>
      commerceRequest<{ collections: LiveMedusaCollection[] }>(
        getBearerToken,
        'GET',
        '/collections',
      ),
    createCollection: (payload: Record<string, unknown>) =>
      commerceRequest<{ collection: LiveMedusaCollection }>(
        getBearerToken,
        'POST',
        '/collections',
        payload,
      ),
    listPromotions: () =>
      commerceRequest<{ promotions: LiveMedusaPromotion[] }>(getBearerToken, 'GET', '/promotions'),
    createPromotion: (payload: Record<string, unknown>) =>
      commerceRequest<{ promotion: LiveMedusaPromotion }>(
        getBearerToken,
        'POST',
        '/promotions',
        payload,
      ),
    updatePromotion: (promotionId: string, payload: Record<string, unknown>) =>
      commerceRequest<{ promotion: LiveMedusaPromotion }>(
        getBearerToken,
        'PATCH',
        `/promotions/${encodeURIComponent(promotionId)}`,
        payload,
      ),
    getShipping: () =>
      commerceRequest<{ zones: LiveShippingZone[]; dispatch: LiveDispatchSettings }>(
        getBearerToken,
        'GET',
        '/shipping',
      ),
    saveShippingZone: (payload: Record<string, unknown>) =>
      commerceRequest<{ zone: LiveShippingZone; zones: LiveShippingZone[] }>(
        getBearerToken,
        'POST',
        '/shipping/zones',
        payload,
      ),
    updateDispatchSettings: (payload: Record<string, unknown>) =>
      commerceRequest<{ dispatch: LiveDispatchSettings }>(
        getBearerToken,
        'PATCH',
        '/shipping/dispatch',
        payload,
      ),
    listOrders: (params?: { classification?: string; paymentStatus?: string; fulfilmentStatus?: string; q?: string }) => {
      const qs = new URLSearchParams();
      if (params?.classification) qs.set('classification', params.classification);
      if (params?.paymentStatus) qs.set('paymentStatus', params.paymentStatus);
      if (params?.fulfilmentStatus) qs.set('fulfilmentStatus', params.fulfilmentStatus);
      if (params?.q) qs.set('q', params.q);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return commerceRequest<{ orders: LiveCommerceOrder[] }>(getBearerToken, 'GET', `/orders${suffix}`);
    },
    orderFulfilmentAction: (orderId: string, payload: Record<string, unknown>) =>
      commerceRequest<{ order: LiveCommerceOrder }>(
        getBearerToken,
        'POST',
        `/orders/${encodeURIComponent(orderId)}/fulfilment`,
        payload,
      ),
    listAuthors: () =>
      commerceRequest<{ authors: LiveAdminAuthor[] }>(getBearerToken, 'GET', '/authors'),
    createAuthor: (payload: Record<string, unknown>) =>
      commerceRequest<{ author: LiveAdminAuthor }>(getBearerToken, 'POST', '/authors', payload),
    updateAuthor: (authorId: string, payload: Record<string, unknown>) =>
      commerceRequest<{ author: LiveAdminAuthor }>(
        getBearerToken,
        'PATCH',
        `/authors/${encodeURIComponent(authorId)}`,
        payload,
      ),
  };
}

function mapEditionFormat(raw: unknown): EditionFormat {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized.includes('hardcover')) return 'Hardcover';
  if (normalized.includes('ebook') || normalized.includes('e-book')) return 'eBook';
  return 'Paperback';
}

function mapPublicationState(status: string): PublicationState {
  if (status === 'published') return 'Published';
  if (status === 'proposed') return 'In Review';
  if (status === 'rejected') return 'Withdrawn';
  return 'Draft';
}

function mapRoleFromCapabilities(caps: LiveCommerceStatus['capabilities']): BookstoreRole {
  if (caps.cataloguePublisher || caps.publicationApprover) return 'catalogue_publisher';
  if (caps.catalogueManager) return 'catalogue_manager';
  return 'read_only_viewer';
}

function mapLivePaymentStatus(status: LiveCommerceOrder['paymentStatus']): PaymentStatus {
  if (status === 'paid') return 'Paid';
  if (status === 'refunded') return 'Refunded';
  if (status === 'partially_refunded') return 'Partially Refunded';
  return 'Pending';
}

function mapLivePhysicalStatus(order: LiveCommerceOrder): PhysicalFulfillmentStatus {
  const hasPhysical = order.items.some((i) => i.format === 'paperback' || i.format === 'hardcover');
  if (!hasPhysical) return 'Not Applicable';
  if (order.fulfilmentStatus === 'cancelled' || order.fulfilmentStatus === 'returned') return 'Cancelled';
  if (order.fulfilmentStatus === 'delivered') return 'Delivered';
  if (order.fulfilmentStatus === 'shipped') return 'Dispatched';
  if (order.fulfilmentStatus === 'packed') return 'Packed';
  return 'Unfulfilled';
}

function mapLiveDigitalStatus(order: LiveCommerceOrder): DigitalFulfillmentStatus {
  const ents = order.digitalEntitlements || [];
  if (ents.length === 0) return 'Not Applicable';
  if (ents.every((e) => e.status === 'issued')) return 'Access Issued';
  if (ents.some((e) => e.status === 'revoked')) return 'Revoked';
  return 'Pending Issue';
}

export function mapLiveCommerceToBookstoreState(params: {
  status: LiveCommerceStatus;
  products: LiveMedusaProduct[];
  authors?: LiveAdminAuthor[];
  categories: LiveMedusaCategory[];
  collections: LiveMedusaCollection[];
  promotions?: LiveMedusaPromotion[];
  shippingZones?: LiveShippingZone[];
  dispatchSettings?: LiveDispatchSettings;
  orders?: LiveCommerceOrder[];
}): BookstoreState {
  const {
    status,
    products,
    authors = [],
    categories,
    collections,
    promotions = [],
    shippingZones = [],
    dispatchSettings,
    orders = [],
  } = params;
  const now = new Date().toISOString();

  const locations: StockLocation[] =
    status.stockLocations.length > 0
      ? status.stockLocations.map((loc, idx) => ({
          id: loc.id,
          code: idx === 0 ? 'JPR-01' : `LOC-${idx + 1}`,
          name: loc.name,
          city: loc.address?.city || 'Jaipur',
          state: loc.address?.province || 'Rajasthan',
          primary: loc.id === status.primaryStockLocation?.id || idx === 0,
          active: true,
        }))
      : [
          {
            id: 'loc_primary',
            code: 'JPR-01',
            name: 'Astralink Jaipur Press & Warehouse',
            city: 'Jaipur',
            state: 'Rajasthan',
            primary: true,
            active: true,
          },
        ];

  const primaryLocationId = locations[0].id;
  const palettes: CoverPalette[] = ['navy', 'copper', 'slate', 'forest', 'plum', 'sand'];
  const inventory: InventoryAllocation[] = [];

  const books: StoreBook[] = products.map((product, index) => {
    const meta = (product.metadata || {}) as Record<string, unknown>;
    const editions: BookEdition[] = (product.variants || []).map((variant) => {
      const vMeta = (variant.metadata || {}) as Record<string, unknown>;
      const format = mapEditionFormat(vMeta.format || variant.title);
      const inrPrice =
        variant.prices?.find((p) => (p.currency_code || '').toLowerCase() === 'inr')?.amount ??
        variant.prices?.[0]?.amount ??
        0;
      const salePricePaise = Math.max(0, Math.round(inrPrice * 100));
      const mrpInr = typeof vMeta.mrp_inr === 'number' ? vMeta.mrp_inr : inrPrice;
      const mrpPaise = Math.max(salePricePaise, Math.round(mrpInr * 100));

      const invEntry = variant.inventory_items?.[0];
      const inventoryItemId = invEntry?.inventory_item_id || invEntry?.inventory?.id || undefined;
      const level =
        invEntry?.inventory?.location_levels?.find((l) => l.location_id === primaryLocationId) ||
        invEntry?.inventory?.location_levels?.[0];
      const stocked = level?.stocked_quantity ?? 0;
      const reserved = level?.reserved_quantity ?? 0;
      const available =
        typeof level?.available_quantity === 'number'
          ? level.available_quantity
          : Math.max(0, stocked - reserved);
      const reorderPoint = typeof vMeta.reorder_point === 'number' ? vMeta.reorder_point : 10;

      if (format !== 'eBook') {
        inventory.push({
          id: `INV-${variant.id}`,
          bookId: product.id,
          editionId: variant.id,
          locationId: level?.location_id || primaryLocationId,
          available,
          reserved,
          reorderThreshold: reorderPoint,
          binCode: 'JPR-A1',
          updatedAt: product.updated_at || now,
          ...(inventoryItemId ? { medusaInventoryItemId: inventoryItemId } : {}),
        });
      }

      return {
        id: variant.id,
        format,
        isbn13:
          (typeof vMeta.isbn13 === 'string' && vMeta.isbn13) ||
          variant.ean ||
          variant.barcode ||
          '',
        sku: variant.sku || '',
        mrpPaise,
        salePricePaise,
        stockOnHand: format === 'eBook' ? 0 : available,
        reservedQty: format === 'eBook' ? 0 : reserved,
        reorderPoint,
        weightGrams: typeof variant.weight === 'number' ? variant.weight : format === 'eBook' ? 0 : 280,
        pages: typeof vMeta.pages === 'number' ? vMeta.pages : 0,
        medusaVariantId: variant.id,
        active: vMeta.active !== false,
        ...(inventoryItemId ? { inventoryItemId } : {}),
      };
    });

    const collectionIds = Array.isArray(meta.collection_ids)
      ? meta.collection_ids.filter((id): id is string => typeof id === 'string')
      : product.collection_id
        ? [product.collection_id]
        : [];

    return {
      id: product.id,
      slug: product.handle,
      title: product.title,
      subtitle: product.subtitle || '',
      description: product.description || '',
      authorIds: Array.isArray(meta.author_ids)
        ? meta.author_ids.filter((id): id is string => typeof id === 'string')
        : [],
      categoryId: product.categories?.[0]?.id || categories[0]?.id || '',
      collectionIds,
      language: typeof meta.language === 'string' && meta.language ? meta.language : 'English',
      genre:
        (typeof meta.genre === 'string' && meta.genre) ||
        product.categories?.[0]?.name ||
        'Books',
      imprint:
        typeof meta.imprint === 'string' && meta.imprint ? meta.imprint : 'Astralink Publishing',
      coverPalette: palettes[index % palettes.length],
      coverTagline: 'ASTRALINK EDITION',
      ...(product.thumbnail || (typeof meta.cover_image_url === 'string' && meta.cover_image_url)
        ? {
            coverImageUrl:
              product.thumbnail ||
              (typeof meta.cover_image_url === 'string' ? meta.cover_image_url : ''),
          }
        : {}),
      publishingProjectId:
        typeof meta.publishing_project_id === 'string' ? meta.publishing_project_id : '',
      publicationState: mapPublicationState(product.status),
      revision: 1,
      digest: `medusa-${product.id}`,
      editions,
      unitsSold30d: 0,
      revenue30dPaise: 0,
      featured: Boolean(meta.featured),
      newArrival: Boolean(meta.new_arrival),
      bestseller: Boolean(meta.bestseller),
      updatedAt: product.updated_at || now,
      ...(product.status === 'published' ? { publishedAt: product.updated_at || now } : {}),
    };
  });

  const validPalettes = new Set<CoverPalette>(palettes);
  const mappedAuthors: CatalogueAuthor[] = authors.map((author, idx) => ({
    id: author.id,
    name: author.displayName,
    slug: author.slug,
    roleTitle: author.role || 'Author',
    city: author.location || '',
    biography: author.bio || '',
    photoPalette: validPalettes.has(author.photoPalette as CoverPalette)
      ? (author.photoPalette as CoverPalette)
      : palettes[idx % palettes.length],
    initials:
      author.initials ||
      author.displayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join(''),
    awards: author.awards || '',
    publicVisible: author.status === 'published' && author.showOnOurAuthors,
    featured: Boolean(author.featured),
    linkedBookIds:
      author.linkedBookIds.length > 0
        ? author.linkedBookIds
        : books.filter((b) => b.authorIds.includes(author.id)).map((b) => b.id),
    updatedAt: author.updatedAt || now,
  }));

  const mappedCategories: StoreCategory[] = categories.map((c, idx) => ({
    id: c.id,
    name: c.name,
    slug: c.handle,
    parentId: c.parent_category_id ?? null,
    description: c.description || '',
    visible: c.is_active !== false,
    order: typeof c.rank === 'number' ? c.rank + 1 : idx + 1,
  }));

  const mappedCollections: StoreCollection[] = collections.map((col, idx) => ({
    id: col.id,
    title: col.title,
    slug: col.handle,
    description: typeof col.metadata?.description === 'string' ? col.metadata.description : '',
    bookIds: books.filter((b) => b.collectionIds.includes(col.id)).map((b) => b.id),
    featured: Boolean(col.metadata?.featured),
    visible: true,
    order: idx + 1,
  }));

  const mappedDiscounts: DiscountCoupon[] = promotions.map((promo) => {
    const methodType = promo.application_method?.type === 'fixed' ? 'fixed' : 'percentage';
    const rawValue = promo.application_method?.value ?? 0;
    const minOrderRule = promo.rules?.find((r) => r.attribute === 'subtotal');
    const minOrderInr = Number(minOrderRule?.values?.[0]?.value || 0);
    return {
      id: promo.id,
      code: promo.code,
      title: promo.campaign?.name || promo.code,
      type: methodType,
      value: methodType === 'fixed' ? Math.round(rawValue * 100) : rawValue,
      minOrderPaise: Number.isFinite(minOrderInr) ? Math.round(minOrderInr * 100) : 0,
      startsAt: promo.campaign?.starts_at?.slice(0, 10) || now.slice(0, 10),
      endsAt: promo.campaign?.ends_at?.slice(0, 10) || '2027-12-31',
      usageLimit: 1000,
      usedCount: 0,
      eligibility: 'all',
      eligibleIds: [],
      active: promo.status === 'active',
    };
  });

  const mappedShippingZones: ShippingZone[] = shippingZones.map((zone) => ({
    id: zone.id,
    name: zone.name,
    regions: zone.regions,
    pincodePrefixes: zone.pincodePrefixes,
    serviceable: zone.serviceable,
    methods: zone.methods.map((m) => ({
      id: m.id,
      name: m.name,
      carrier: m.carrier,
      estimatedDays: m.estimatedDays,
      flatRatePaise: Math.round(m.flatRateInr * 100),
      freeThresholdPaise: Math.round(m.freeThresholdInr * 100),
      codAvailable: m.codAvailable,
      active: m.active,
    })),
  }));

  const mappedDispatch: DispatchSettings = dispatchSettings
    ? {
        originWarehouseName: dispatchSettings.originWarehouseName,
        originPincode: dispatchSettings.originPincode,
        handlingHours: dispatchSettings.handlingHours,
        cutoffTimeIst: dispatchSettings.cutoffTimeIst,
        autoAssignAwb: dispatchSettings.autoAssignAwb,
        enableCod: dispatchSettings.enableCod,
        maxCodOrderPaise: Math.round(dispatchSettings.maxCodOrderInr * 100),
      }
    : {
        originWarehouseName: locations[0].name,
        originPincode: '302001',
        handlingHours: 24,
        cutoffTimeIst: '16:00',
        autoAssignAwb: false,
        enableCod: false,
        maxCodOrderPaise: 0,
      };

  const mappedOrders: StoreOrder[] = orders.map((o) => {
    const firstEnt = o.digitalEntitlements?.[0];
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      customerId: o.customerId || o.ownerUid,
      customerName: o.customerName,
      customerEmail: o.customerEmail,
      createdAt: o.createdAt,
      items: o.items.map((item) => ({
        id: item.id,
        bookId: item.variantId,
        bookTitle: item.title,
        editionId: item.variantId,
        format:
          item.format === 'ebook'
            ? 'eBook'
            : item.format === 'hardcover'
              ? 'Hardcover'
              : 'Paperback',
        sku: item.sku || item.variantId,
        quantity: item.quantity,
        unitPricePaise: Math.round(item.unitPriceInr * 100),
        lineTotalPaise: Math.round(item.lineTotalInr * 100),
      })),
      subtotalPaise: Math.round(o.subtotalInr * 100),
      discountPaise: Math.round(o.discountInr * 100),
      shippingPaise: Math.round(o.shippingInr * 100),
      totalPaise: Math.round(o.totalInr * 100),
      ...(o.couponCode ? { couponCode: o.couponCode } : {}),
      paymentStatus: mapLivePaymentStatus(o.paymentStatus),
      paymentMethod:
        o.paymentMethod ||
        (o.classification === 'publishing' ? 'Publishing Order' : 'Bookstore Order'),
      physicalStatus: mapLivePhysicalStatus(o),
      digitalStatus: mapLiveDigitalStatus(o),
      shippingAddressSummary: o.shippingAddressSummary,
      ...(o.courierName ? { courierName: o.courierName } : {}),
      ...(o.trackingNumber ? { trackingNumber: o.trackingNumber } : {}),
      ...(o.dispatchedAt ? { dispatchedAt: o.dispatchedAt } : {}),
      ...(o.deliveredAt ? { deliveredAt: o.deliveredAt } : {}),
      ...(firstEnt?.accessCodeRef ? { digitalLicenseKey: firstEnt.accessCodeRef } : {}),
      ...(firstEnt?.issuedAt ? { digitalIssuedAt: firstEnt.issuedAt } : {}),
      ...(o.cancelledAt ? { cancelledAt: o.cancelledAt } : {}),
      ...(o.cancelReason ? { cancelReason: o.cancelReason } : {}),
      ...(o.refundRequest
        ? {
            refundRequest: {
              id: `REF-${o.id}`,
              reason: o.refundRequest.reason,
              amountPaise: Math.round(o.refundRequest.amountInr * 100),
              status:
                o.refundRequest.status === 'approved'
                  ? 'Approved'
                  : o.refundRequest.status === 'rejected'
                    ? 'Rejected'
                    : 'Requested',
              requestedAt: o.refundRequest.requestedAt,
              ...(o.refundRequest.resolvedAt ? { resolvedAt: o.refundRequest.resolvedAt } : {}),
            },
          }
        : {}),
    };
  });

  return {
    isSynthetic: false,
    datasetVersion: 'medusa-v2-live',
    role: mapRoleFromCapabilities(status.capabilities),
    actorName: 'Authorized Admin',
    books,
    authors: mappedAuthors,
    categories: mappedCategories,
    collections: mappedCollections,
    locations,
    inventory,
    movements: [],
    orders: mappedOrders,
    customers: [],
    discounts: mappedDiscounts,
    shippingZones: mappedShippingZones,
    dispatchSettings: mappedDispatch,
    storefront: {
      flyers: [],
      featuredBookIds: books.filter((b) => b.featured).map((b) => b.id),
      newArrivalBookIds: books.filter((b) => b.newArrival).map((b) => b.id),
      bestsellerBookIds: books.filter((b) => b.bestseller).map((b) => b.id),
      curatedCollectionIds: mappedCollections.filter((c) => c.featured).map((c) => c.id),
      editorialSections: [],
      banners: [],
    },
    publicationHistory: [],
    auditLogs: [],
    preferences: {
      storeName: 'Astralink Bookstore',
      legalEntityName: 'Astralink Publishing',
      supportEmail: 'support@astralinkpublishing.com',
      supportPhone: '+91-0000000000',
      currency: 'INR',
      gstin: '',
      defaultLanguage: 'English',
      invoicePrefix: 'AST-INV',
      lowStockDefaultThreshold: 10,
    },
    catalogueConfig: {
      apiVersion: 'bookstore.v1',
      publicFeedPath: '/api/bookstore/v1/catalogue',
      requireApprovalBeforePublish: true,
      enforceMaxThreeFlyers: true,
      autoSyncMedusaPricing: true,
      allowPreorders: false,
      cacheTtlSeconds: 30,
    },
    serverRevisionOverrides: {},
  };
}
