import type { Request, Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import {
  assertNoPrivateFields,
  computeDigest,
  validatePublicHttpsUrl,
} from '../catalogue/contract.mjs';
import {
  evaluateMedusaBookstoreConfig,
  isSafeMedusaBackendUrl,
  loadMedusaStoreConfig,
  type MedusaStoreConfig,
} from './config';
import { resolveMedusaRegion } from './client';
import { fetchMedusaWithColdStartHandling } from './httpRetry';

const FEED_CACHE_TTL_MS = 30_000;

interface MedusaBookstoreProduct {
  id: string;
  title?: string;
  subtitle?: string | null;
  handle?: string;
  description?: string | null;
  thumbnail?: string | null;
  categories?: Array<{ id?: string; name?: string; handle?: string }>;
  collection?: { id?: string; title?: string; handle?: string } | null;
  metadata?: Record<string, unknown> | null;
  variants?: Array<{
    id?: string;
    title?: string;
    sku?: string | null;
    ean?: string | null;
    barcode?: string | null;
    manage_inventory?: boolean;
    inventory_quantity?: number | null;
    calculated_price?: {
      calculated_amount?: number | null;
      original_amount?: number | null;
      currency_code?: string | null;
    } | null;
    prices?: Array<{
      amount?: number | null;
      currency_code?: string | null;
    }>;
    metadata?: Record<string, unknown> | null;
  }>;
}

interface PublicBookstoreFeedPayload {
  version: 1;
  channel: 'bookstore';
  data: {
    published: true;
    revision: string;
    books: Array<Record<string, unknown>>;
    authors: Array<Record<string, unknown>>;
    collections: Array<{ id: string; title: string; handle: string; featured: boolean }>;
  };
}

let feedCache: { key: string; expiresAtMs: number; payload: PublicBookstoreFeedPayload } | null =
  null;

export function clearBookstoreFeedCache(): void {
  feedCache = null;
}

function safeImageUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const trimmed = raw.trim();
  if (/^\/(?:assets|storefront-assets)\/[A-Za-z0-9._/-]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    return validatePublicHttpsUrl(trimmed);
  } catch {
    return '';
  }
}

function normalizeFormat(raw: unknown): 'paperback' | 'hardcover' | 'ebook' {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val.includes('hardcover')) return 'hardcover';
  if (val.includes('ebook') || val.includes('e-book') || val.includes('digital')) return 'ebook';
  return 'paperback';
}

function toMinorPaise(amountMajor: number): number {
  if (!Number.isFinite(amountMajor) || amountMajor <= 0) return 0;
  return Math.round(amountMajor * 100);
}

async function fetchPublishedFirestoreAuthors(db?: Firestore): Promise<Array<Record<string, unknown>>> {
  if (!db) return [];
  try {
    const snap = await db.collection('catalogue_authors').limit(500).get();
    const out: Array<Record<string, unknown>> = [];
    for (const docSnap of snap.docs) {
      const a = docSnap.data() || {};
      if (a.status !== 'published' || a.showOnOurAuthors !== true) continue;
      out.push({
        id: docSnap.id,
        published: true,
        showOnOurAuthors: true,
        name: typeof a.displayName === 'string' ? a.displayName.slice(0, 100) : '',
        photo: safeImageUrl(a.photoUrl),
        role: typeof a.role === 'string' ? a.role.slice(0, 100) : 'Author',
        category: typeof a.category === 'string' ? a.category.slice(0, 60) : '',
        location: typeof a.location === 'string' ? a.location.slice(0, 100) : '',
        bio: typeof a.bio === 'string' ? a.bio.slice(0, 1500) : '',
        testimonial: typeof a.testimonial === 'string' ? a.testimonial.slice(0, 1000) : '',
        featuredBookTitle: typeof a.featuredBookTitle === 'string' ? a.featuredBookTitle.slice(0, 160) : '',
        displayOrder: Number.isSafeInteger(a.displayOrder) ? a.displayOrder : 9999,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function projectMedusaProductsToBookstoreFeed(
  products: MedusaBookstoreProduct[],
  authors: Array<Record<string, unknown>> = [],
  collections: Array<{ id: string; title: string; handle: string; metadata?: Record<string, unknown> }> = [],
): PublicBookstoreFeedPayload {
  const authorById = new Map<string, Record<string, unknown>>();
  for (const author of authors) {
    if (typeof author.id === 'string') {
      authorById.set(author.id, author);
    }
  }

  const books: Array<Record<string, unknown>> = [];
  for (const product of products) {
    const meta = (product.metadata || {}) as Record<string, unknown>;
    // Never leak publishing service packages into the public Bookstore catalogue
    if (meta.product_type === 'publishing_plan' || typeof meta.plan_id === 'string') {
      continue;
    }

    const variants = (product.variants || []).filter(
      (v): v is NonNullable<typeof v> & { id: string } =>
        Boolean(v?.id && /^variant_[A-Za-z0-9_-]+$/.test(v.id)),
    );
    if (variants.length === 0) continue;

    const editions = variants
      .map((variant, index) => {
        const vMeta = (variant.metadata || {}) as Record<string, unknown>;
        if (vMeta.active === false) return null;
        const format = normalizeFormat(vMeta.format || variant.title);
        const calcAmount = variant.calculated_price?.calculated_amount;
        const origAmount = variant.calculated_price?.original_amount;
        const fallbackInrPrice = variant.prices?.find(
          (p) => (p.currency_code || '').toLowerCase() === 'inr' && typeof p.amount === 'number' && p.amount > 0,
        )?.amount;
        const priceMajor =
          typeof calcAmount === 'number' && Number.isFinite(calcAmount) && calcAmount > 0
            ? calcAmount
            : typeof fallbackInrPrice === 'number' && Number.isFinite(fallbackInrPrice) && fallbackInrPrice > 0
              ? fallbackInrPrice
              : 0;
        const mrpMajor =
          typeof vMeta.mrp_inr === 'number' && vMeta.mrp_inr > 0
            ? vMeta.mrp_inr
            : typeof origAmount === 'number' && origAmount > 0
              ? origAmount
              : priceMajor;
        const priceMinor = toMinorPaise(priceMajor);
        if (priceMinor <= 0) return null;

        const isDigital = format === 'ebook';
        const availability = isDigital
          ? 'in_stock'
          : variant.manage_inventory === false
            ? 'in_stock'
            : typeof variant.inventory_quantity === 'number'
              ? variant.inventory_quantity > 0
                ? 'in_stock'
                : 'out_of_stock'
              : 'in_stock';

        return {
          id: `ed_${product.id}_${index + 1}`,
          published: true,
          format,
          language: typeof meta.language === 'string' && meta.language ? meta.language : 'English',
          isbn:
            (typeof vMeta.isbn13 === 'string' && vMeta.isbn13) ||
            variant.ean ||
            variant.barcode ||
            '',
          sku: variant.sku || '',
          medusaVariantId: variant.id,
          priceMinor,
          mrpMinor: Math.max(toMinorPaise(mrpMajor), priceMinor),
          currency: 'INR',
          availability,
          gallery: [],
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (editions.length === 0) continue;

    const primary = editions[0];
    const authorIds = Array.isArray(meta.author_ids)
      ? meta.author_ids.filter((id): id is string => typeof id === 'string')
      : [];
    const primaryAuthorId = authorIds[0] || '';
    const linkedAuthor = primaryAuthorId ? authorById.get(primaryAuthorId) : undefined;
    const authorName =
      (linkedAuthor && typeof linkedAuthor.name === 'string' && linkedAuthor.name) ||
      (typeof meta.author_name === 'string' && meta.author_name) ||
      'Astralink Author';

    books.push({
      id: product.id,
      published: true,
      title: (product.title || 'Untitled Book').slice(0, 160),
      authorId: primaryAuthorId || `author_${product.id}`,
      authorName: authorName.slice(0, 100),
      genre:
        (typeof meta.genre === 'string' && meta.genre) ||
        product.categories?.[0]?.name ||
        'Books',
      language: typeof meta.language === 'string' && meta.language ? meta.language : 'English',
      format: primary.format,
      price: primary.priceMinor / 100,
      mrp: primary.mrpMinor / 100,
      sellingPrice: primary.priceMinor / 100,
      isbn: primary.isbn,
      cover: safeImageUrl(product.thumbnail || meta.cover_image_url),
      description: (product.description || '').slice(0, 3000),
      displayOrder: Number.isSafeInteger(meta.display_order) ? (meta.display_order as number) : 9999,
      medusaProductId: product.id,
      featured: Boolean(meta.featured),
      newArrival: Boolean(meta.new_arrival),
      bestseller: Boolean(meta.bestseller),
      collectionId: product.collection?.id || '',
      collectionHandle: product.collection?.handle || '',
      editions: editions.map(({ mrpMinor: _mrpMinor, ...rest }) => rest),
      astralinkStoreEnabled: false,
      amazon: typeof meta.amazon_url === 'string' ? safeImageUrl(meta.amazon_url) : '',
      flipkart: typeof meta.flipkart_url === 'string' ? safeImageUrl(meta.flipkart_url) : '',
    });
  }

  books.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const projectedCollections = collections
    .filter((c) => {
      if (typeof c.id !== 'string' || typeof c.title !== 'string') return false;
      const handle = (c.handle || '').trim().toLowerCase();
      // Never expose Publishing Services collections in the retail Bookstore feed
      if (
        handle === 'astralink-publishing-plans' ||
        handle === 'publishing-plans' ||
        c.metadata?.channel === 'publishing' ||
        c.metadata?.product_type === 'publishing_plan'
      ) {
        return false;
      }
      return true;
    })
    .map((c) => ({
      id: c.id,
      title: c.title.slice(0, 120),
      handle: (c.handle || '').slice(0, 120),
      featured: Boolean(c.metadata?.featured),
    }));

  const data = { books, authors, collections: projectedCollections };
  assertNoPrivateFields(data);
  const revision = computeDigest(data);

  return {
    version: 1,
    channel: 'bookstore',
    data: {
      published: true,
      revision,
      ...data,
    },
  };
}

export async function fetchLiveBookstoreCatalogue(options?: {
  db?: Firestore;
  forceRefresh?: boolean;
  configOverride?: MedusaStoreConfig;
}): Promise<PublicBookstoreFeedPayload> {
  const config = options?.configOverride || loadMedusaStoreConfig();
  const status = evaluateMedusaBookstoreConfig(config);
  if (!status.configured || !config.bookstorePublishableKey) {
    throw Object.assign(
      new Error('Live Bookstore catalogue is not configured on the server.'),
      { statusCode: 503, missingVars: status.missingVars },
    );
  }
  if (!isSafeMedusaBackendUrl(config.backendUrl)) {
    throw Object.assign(
      new Error('MEDUSA_BACKEND_URL must use HTTPS in production.'),
      { statusCode: 503 },
    );
  }

  const cacheKey = `${config.backendUrl}|${config.bookstoreSalesChannelId || ''}|${config.regionId}`;
  if (
    !options?.forceRefresh &&
    feedCache &&
    feedCache.key === cacheKey &&
    Date.now() < feedCache.expiresAtMs
  ) {
    return feedCache.payload;
  }

  const bookstoreConfig: MedusaStoreConfig = {
    ...config,
    publishableKey: config.bookstorePublishableKey,
    salesChannelId: config.bookstoreSalesChannelId || '',
  };

  const region = await resolveMedusaRegion(bookstoreConfig);
  const params = new URLSearchParams({
    region_id: region.regionId,
    limit: '100',
    fields: '*variants.calculated_price,+variants.inventory_quantity,+metadata,+categories,+collection',
  });

  const [productsRes, collectionsRes, authors] = await Promise.all([
    fetchMedusaWithColdStartHandling(`${config.backendUrl}/store/products?${params.toString()}`, {
      method: 'GET',
      headers: {
        'x-publishable-api-key': config.bookstorePublishableKey,
        Accept: 'application/json',
      },
    }),
    fetchMedusaWithColdStartHandling(`${config.backendUrl}/store/collections?limit=50`, {
      method: 'GET',
      headers: {
        'x-publishable-api-key': config.bookstorePublishableKey,
        Accept: 'application/json',
      },
    }).catch(() => null),
    fetchPublishedFirestoreAuthors(options?.db),
  ]);

  if (!productsRes.ok) {
    throw Object.assign(
      new Error(`Medusa Bookstore catalogue fetch failed (HTTP ${productsRes.status}).`),
      { statusCode: 503 },
    );
  }

  const productsData = (await productsRes.json()) as { products?: MedusaBookstoreProduct[] };
  const collectionsData =
    collectionsRes && collectionsRes.ok
      ? ((await collectionsRes.json().catch(() => ({}))) as {
          collections?: Array<{
            id: string;
            title: string;
            handle: string;
            metadata?: Record<string, unknown>;
          }>;
        })
      : {};

  const payload = projectMedusaProductsToBookstoreFeed(
    productsData.products || [],
    authors,
    collectionsData.collections || [],
  );

  feedCache = {
    key: cacheKey,
    expiresAtMs: Date.now() + FEED_CACHE_TTL_MS,
    payload,
  };
  return payload;
}

function resolveAllowedBookstoreOrigins(): Set<string> {
  const origins = new Set<string>([
    'https://books.astralink.in',
    'https://astralink.in',
    'https://www.astralink.in',
  ]);
  const rawEntries = [
    process.env.VITE_ASTRALINK_BOOKSTORE_ORIGIN || '',
    process.env.VITE_ASTRALINK_PUBLISHING_ORIGIN || '',
    ...(process.env.ASTRALINK_BOOKSTORE_ORIGINS || '').split(','),
  ];
  for (const entry of rawEntries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries.
    }
  }
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
  }
  return origins;
}

export function createLiveBookstoreCatalogueHandler(options: { db?: Firestore } = {}) {
  const allowedOrigins = resolveAllowedBookstoreOrigins();
  return async (req: Request, res: Response) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });

    const origin = req.get('origin');
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get('host') || ''}`;
      if (origin === hostOrigin || allowedOrigins.has(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Vary', 'Origin');
        res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.set('Access-Control-Allow-Headers', 'Accept');
      }
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    if (req.method !== 'GET') {
      res.set('Allow', 'GET');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    try {
      const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
      const payload = await fetchLiveBookstoreCatalogue({
        db: options.db,
        forceRefresh,
      });
      return res.status(200).json(payload);
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 503;
      const missingVars = (err as { missingVars?: string[] })?.missingVars;
      return res.status(statusCode).json({
        error: 'Live Bookstore catalogue is currently unavailable.',
        ...(Array.isArray(missingVars) ? { missingVars } : {}),
      });
    }
  };
}
