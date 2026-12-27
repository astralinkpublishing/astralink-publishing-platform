import express, { type Request, type Response, type Router } from 'express';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { asyncRoute } from '../async-route';
import { validatePublicHttpsUrl } from '../catalogue/contract.mjs';
import { deriveAdminCapabilities } from '../catalogue/repository.mjs';
import {
  MedusaAdminApiError,
  adjustMedusaInventoryLevel,
  cancelMedusaAdminOrder,
  createMedusaAdminFulfillment,
  createMedusaBookstoreProduct,
  createMedusaCategory,
  createMedusaCollection,
  createMedusaPromotion,
  getMedusaAdminOrder,
  getMedusaAdminOverview,
  listMedusaAdminOrders,
  listMedusaBookstoreProducts,
  listMedusaCategories,
  listMedusaCollections,
  listMedusaPromotions,
  listMedusaPublishingPlans,
  listMedusaShippingOptions,
  setMedusaProductPublication,
  updateMedusaBookstoreProduct,
  updateMedusaPromotion,
  updateMedusaPublishingPlan,
  type UpdateMedusaPlanInput,
  type UpsertMedusaBookEditionInput,
  type UpsertMedusaBookInput,
  type UpsertMedusaPromotionInput,
} from './adminClient';
import { clearBookstoreFeedCache } from './bookstoreFeed';
import { clearMedusaCatalogCache } from './client';
import { evaluateMedusaAdminConfig, loadMedusaStoreConfig } from './config';
import {
  DEFAULT_SHIPPING_CONFIG,
  isValidIndianPincode,
  type DispatchSettingsConfig,
  type ShippingConfigState,
  type ShippingZoneRule,
} from './shippingEngine';
import {
  applyAdminFulfilmentAction,
  type AdminFulfilmentAction,
  type CommerceOrderRecord,
} from './ordersService';

const SAFE_ID_RE = /^[A-Za-z0-9_-]{2,120}$/;
const HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISBN13_RE = /^\d{13}$/;

export interface AdminCapabilities {
  catalogueManager: boolean;
  cataloguePublisher: boolean;
  publicationApprover: boolean;
  storefrontPreview: boolean;
  isAdmin: boolean;
}

export interface AdminActor {
  uid: string;
  email: string;
  capabilities: AdminCapabilities;
}

export interface AdminAuthorRecord {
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

export interface CreateMedusaAdminRouterOptions {
  auth: Pick<Auth, 'verifyIdToken'>;
  db: Firestore;
  allowedOrigins?: string[];
  adminAuthorizer?: (idToken: string) => Promise<AdminActor>;
  /** Optional in-memory store for isolated tests without Firestore */
  commerceOrdersMemory?: Map<string, CommerceOrderRecord>;
  shippingConfigMemory?: { state: ShippingConfigState };
  authorsMemory?: Map<string, AdminAuthorRecord>;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function validateSafeMediaUrl(raw: unknown): { ok: true; value: string } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (/^\/(?:assets|storefront-assets)\/[A-Za-z0-9._/-]+$/.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  try {
    return { ok: true, value: validatePublicHttpsUrl(trimmed) };
  } catch {
    return { ok: false };
  }
}

function parseAllowedOrigins(explicit?: string[]): Set<string> {
  const origins = new Set<string>([
    'https://admin.astralink.in',
    'https://astralink.in',
    'https://www.astralink.in',
  ]);
  const rawList = [
    ...(explicit || []),
    process.env.VITE_ASTRALINK_ADMIN_ORIGIN || '',
    process.env.VITE_ASTRALINK_PUBLISHING_ORIGIN || '',
    ...(process.env.ASTRALINK_ADMIN_ORIGINS || '').split(','),
  ];

  for (const entry of rawList) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
    origins.add('http://localhost:3001');
    origins.add('http://127.0.0.1:3001');
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
  }

  return origins;
}

function extractBearerToken(req: Request): string | null {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+([^\s]{1,8192})$/.exec(header);
  return match ? match[1] : null;
}

async function defaultAuthorizeAdmin(
  auth: Pick<Auth, 'verifyIdToken'>,
  db: Firestore,
  idToken: string,
): Promise<AdminActor> {
  const decoded = await auth.verifyIdToken(idToken, true);
  const staffSnap = await db.doc(`admins/${decoded.uid}`).get();
  const staffData = staffSnap.exists ? staffSnap.data() : undefined;
  const derived = deriveAdminCapabilities(decoded, staffData);
  const isAdmin = Boolean(
    decoded.email_verified === true &&
      staffData?.active === true &&
      staffData?.role === 'admin',
  );

  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : '',
    capabilities: {
      catalogueManager: Boolean(
        derived.booksManager || derived.categoriesManager || derived.pricingInventoryManager,
      ),
      cataloguePublisher: Boolean(derived.publicationApprover),
      publicationApprover: Boolean(derived.publicationApprover),
      storefrontPreview: Boolean(derived.storefrontPreview),
      isAdmin,
    },
  };
}

function validateEditionsInput(raw: unknown): UpsertMedusaBookEditionInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 10) return null;
  const editions: UpsertMedusaBookEditionInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const e = item as Record<string, unknown>;
    const format = e.format;
    if (format !== 'Paperback' && format !== 'Hardcover' && format !== 'eBook') return null;
    const sku = sanitizeText(e.sku, 80);
    if (!sku) return null;
    const isbn13 = sanitizeText(e.isbn13, 20).replace(/[^0-9]/g, '');
    if (isbn13 && !ISBN13_RE.test(isbn13)) return null;
    const salePriceInr = Number(e.salePriceInr);
    const mrpInr = Number(e.mrpInr ?? e.salePriceInr);
    if (!Number.isFinite(salePriceInr) || salePriceInr <= 0 || salePriceInr > 1_000_000) return null;
    if (!Number.isFinite(mrpInr) || mrpInr < salePriceInr || mrpInr > 1_000_000) return null;

    editions.push({
      ...(typeof e.id === 'string' && SAFE_ID_RE.test(e.id) ? { id: e.id } : {}),
      format,
      ...(isbn13 ? { isbn13 } : {}),
      sku,
      mrpInr: Math.round(mrpInr),
      salePriceInr: Math.round(salePriceInr),
      ...(typeof e.stockOnHand === 'number' && Number.isInteger(e.stockOnHand) && e.stockOnHand >= 0
        ? { stockOnHand: e.stockOnHand }
        : {}),
      ...(typeof e.reorderPoint === 'number' && Number.isInteger(e.reorderPoint) && e.reorderPoint >= 0
        ? { reorderPoint: e.reorderPoint }
        : {}),
      ...(typeof e.weightGrams === 'number' && Number.isFinite(e.weightGrams) && e.weightGrams >= 0
        ? { weightGrams: Math.round(e.weightGrams) }
        : {}),
      ...(typeof e.pages === 'number' && Number.isInteger(e.pages) && e.pages >= 0
        ? { pages: e.pages }
        : {}),
      active: e.active !== false,
    });
  }
  return editions;
}

export function createMedusaAdminRouter(options: CreateMedusaAdminRouterOptions): Router {
  const router = express.Router();
  const allowedOrigins = parseAllowedOrigins(options.allowedOrigins);
  const authorize =
    options.adminAuthorizer ??
    ((token: string) => defaultAuthorizeAdmin(options.auth, options.db, token));

  router.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });

    const origin = req.get('origin');
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get('host') || ''}`;
      if (origin !== hostOrigin && !allowedOrigins.has(origin)) {
        return res.status(403).json({ error: 'Origin denied.', code: 'ORIGIN_DENIED' });
      }
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  router.use(express.json({ limit: '128kb', strict: true }));

  const requireAdmin = (
    requiredCapability: 'read' | 'manage' | 'publish',
    handler: (req: Request, res: Response, actor: AdminActor) => Promise<unknown>,
  ) =>
    asyncRoute(async (req, res) => {
      const token = extractBearerToken(req);
      if (!token) {
        return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
      }

      let actor: AdminActor;
      try {
        actor = await authorize(token);
      } catch {
        return res.status(401).json({ error: 'Invalid or expired admin token.', code: 'UNAUTHENTICATED' });
      }

      const caps = actor.capabilities;
      if (!caps.isAdmin && !caps.storefrontPreview && !caps.catalogueManager && !caps.cataloguePublisher) {
        return res.status(403).json({ error: 'Administrator permission required.', code: 'FORBIDDEN' });
      }
      if (requiredCapability === 'manage' && !caps.catalogueManager && !caps.cataloguePublisher) {
        return res.status(403).json({ error: 'Catalogue management permission required.', code: 'FORBIDDEN' });
      }
      if (
        requiredCapability === 'publish' &&
        !caps.cataloguePublisher &&
        !caps.publicationApprover
      ) {
        return res.status(403).json({ error: 'Catalogue publisher approval required.', code: 'FORBIDDEN' });
      }

      try {
        return await handler(req, res, actor);
      } catch (err) {
        if (err instanceof MedusaAdminApiError) {
          return res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
          });
        }
        return res.status(503).json({
          error: 'Commerce management service is currently unavailable.',
          code: 'COMMERCE_UNAVAILABLE',
        });
      }
    });

  // Connectivity & authority status for Admin Store workspace
  router.get(
    '/status',
    requireAdmin('read', async (_req, res, actor) => {
      const config = loadMedusaStoreConfig();
      const overview = await getMedusaAdminOverview(config);
      return res.status(200).json({
        ...overview,
        capabilities: actor.capabilities,
        deferredIntegrations: {
          zohoPayments: 'deferred',
          zohoBooks: 'deferred',
          liveCheckoutEnabled: false,
        },
        checkedAt: new Date().toISOString(),
      });
    }),
  );

  // Publishing Plans (Medusa Publishing Services channel)
  router.get(
    '/plans',
    requireAdmin('read', async (_req, res) => {
      const plans = await listMedusaPublishingPlans(loadMedusaStoreConfig());
      return res.status(200).json({ plans });
    }),
  );

  router.patch(
    '/plans/:productId',
    requireAdmin('publish', async (req, res) => {
      const productId = sanitizeText(req.params.productId, 120);
      if (!SAFE_ID_RE.test(productId)) {
        return res.status(400).json({ error: 'Invalid plan product ID.', code: 'INVALID_INPUT' });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const patch: UpdateMedusaPlanInput = {};

      if (body.title !== undefined) {
        const title = sanitizeText(body.title, 160);
        if (!title) return res.status(400).json({ error: 'Plan title cannot be empty.', code: 'INVALID_INPUT' });
        patch.title = title;
      }
      if (body.subtitle !== undefined) patch.subtitle = sanitizeText(body.subtitle, 240);
      if (body.description !== undefined) patch.description = sanitizeText(body.description, 2000);
      if (body.status !== undefined) {
        if (body.status !== 'published' && body.status !== 'draft') {
          return res.status(400).json({ error: 'Plan status must be published or draft.', code: 'INVALID_INPUT' });
        }
        patch.status = body.status;
      }
      if (body.priceInr !== undefined) {
        const price = Number(body.priceInr);
        if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) {
          return res.status(400).json({ error: 'Plan INR price must be a positive number.', code: 'INVALID_INPUT' });
        }
        patch.priceInr = Math.round(price);
      }
      if (body.originalPriceInr !== undefined) {
        if (body.originalPriceInr === null || body.originalPriceInr === '') {
          patch.originalPriceInr = null;
        } else {
          const orig = Number(body.originalPriceInr);
          if (!Number.isFinite(orig) || orig <= 0 || orig > 10_000_000) {
            return res.status(400).json({ error: 'Original INR price must be a positive number.', code: 'INVALID_INPUT' });
          }
          patch.originalPriceInr = Math.round(orig);
        }
      }
      if (body.gstRatePercent !== undefined) {
        const gst = Number(body.gstRatePercent);
        if (!Number.isFinite(gst) || gst < 0 || gst > 28) {
          return res.status(400).json({ error: 'GST rate must be between 0% and 28%.', code: 'INVALID_INPUT' });
        }
        patch.gstRatePercent = gst;
      }
      if (body.sacCode !== undefined) patch.sacCode = sanitizeText(body.sacCode, 20);
      if (body.royalty !== undefined) patch.royalty = sanitizeText(body.royalty, 80);
      if (body.discountLabel !== undefined) patch.discountLabel = sanitizeText(body.discountLabel, 80);
      if (body.features !== undefined) {
        if (!Array.isArray(body.features) || body.features.length > 40) {
          return res.status(400).json({ error: 'Plan features must be a list of up to 40 items.', code: 'INVALID_INPUT' });
        }
        patch.features = body.features
          .map((item) => sanitizeText(item, 240))
          .filter(Boolean);
      }

      const plan = await updateMedusaPublishingPlan(loadMedusaStoreConfig(), productId, patch);
      clearMedusaCatalogCache();
      return res.status(200).json({ plan });
    }),
  );

  // Books & Editions (Medusa Bookstore channel)
  router.get(
    '/books',
    requireAdmin('read', async (_req, res) => {
      const books = await listMedusaBookstoreProducts(loadMedusaStoreConfig());
      return res.status(200).json({ books });
    }),
  );

  router.post(
    '/books',
    requireAdmin('manage', async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const title = sanitizeText(body.title, 160);
      const handle = sanitizeText(body.handle, 120).toLowerCase();
      const editions = validateEditionsInput(body.editions);
      if (!title || !HANDLE_RE.test(handle) || !editions) {
        return res.status(400).json({
          error: 'Valid title, kebab-case handle, and at least one valid edition (SKU, INR price) are required.',
          code: 'INVALID_INPUT',
        });
      }

      const rawThumb = body.thumbnail !== undefined ? body.thumbnail : body.coverImageUrl;
      const thumbCheck = validateSafeMediaUrl(rawThumb);
      if (!thumbCheck.ok) {
        return res.status(400).json({
          error: 'Cover image URL must be a valid public HTTPS URL or /assets/ path.',
          code: 'INVALID_INPUT',
        });
      }

      const input: UpsertMedusaBookInput = {
        title,
        subtitle: sanitizeText(body.subtitle, 240),
        handle,
        description: sanitizeText(body.description, 3000),
        status: 'draft', // New books always start as draft until explicitly published
        ...(thumbCheck.value ? { thumbnail: thumbCheck.value } : {}),
        categoryIds: Array.isArray(body.categoryIds)
          ? body.categoryIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
          : [],
        collectionId:
          typeof body.collectionId === 'string' && SAFE_ID_RE.test(body.collectionId)
            ? body.collectionId
            : null,
        collectionIds: Array.isArray(body.collectionIds)
          ? body.collectionIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
          : [],
        authorIds: Array.isArray(body.authorIds)
          ? body.authorIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
          : [],
        authorName: sanitizeText(body.authorName, 120),
        language: sanitizeText(body.language, 60) || 'English',
        genre: sanitizeText(body.genre, 100),
        imprint: sanitizeText(body.imprint, 120) || 'Astralink Publishing',
        publishingProjectId: sanitizeText(body.publishingProjectId, 80),
        featured: Boolean(body.featured),
        newArrival: Boolean(body.newArrival),
        bestseller: Boolean(body.bestseller),
        hsnCode: sanitizeText(body.hsnCode, 20) || '4901',
        gstRatePercent:
          typeof body.gstRatePercent === 'number' &&
          body.gstRatePercent >= 0 &&
          body.gstRatePercent <= 28
            ? body.gstRatePercent
            : 0,
        editions,
      };

      const book = await createMedusaBookstoreProduct(loadMedusaStoreConfig(), input);
      clearBookstoreFeedCache();
      return res.status(201).json({ book });
    }),
  );

  router.patch(
    '/books/:productId',
    requireAdmin('manage', async (req, res) => {
      const productId = sanitizeText(req.params.productId, 120);
      if (!SAFE_ID_RE.test(productId)) {
        return res.status(400).json({ error: 'Invalid book product ID.', code: 'INVALID_INPUT' });
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const patch: Partial<UpsertMedusaBookInput> = {};

      if (body.title !== undefined) {
        const title = sanitizeText(body.title, 160);
        if (!title) return res.status(400).json({ error: 'Book title cannot be empty.', code: 'INVALID_INPUT' });
        patch.title = title;
      }
      if (body.subtitle !== undefined) patch.subtitle = sanitizeText(body.subtitle, 240);
      if (body.handle !== undefined) {
        const handle = sanitizeText(body.handle, 120).toLowerCase();
        if (!HANDLE_RE.test(handle)) {
          return res.status(400).json({ error: 'Handle must be lowercase kebab-case.', code: 'INVALID_INPUT' });
        }
        patch.handle = handle;
      }
      if (body.description !== undefined) patch.description = sanitizeText(body.description, 3000);
      if (body.categoryIds !== undefined && Array.isArray(body.categoryIds)) {
        patch.categoryIds = body.categoryIds.filter(
          (id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id),
        );
      }
      if (body.collectionId !== undefined) {
        patch.collectionId =
          typeof body.collectionId === 'string' && SAFE_ID_RE.test(body.collectionId)
            ? body.collectionId
            : null;
      }
      if (body.collectionIds !== undefined && Array.isArray(body.collectionIds)) {
        patch.collectionIds = body.collectionIds.filter(
          (id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id),
        );
      }
      if (body.authorIds !== undefined && Array.isArray(body.authorIds)) {
        patch.authorIds = body.authorIds.filter(
          (id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id),
        );
      }
      if (body.authorName !== undefined) patch.authorName = sanitizeText(body.authorName, 120);
      if (body.language !== undefined) patch.language = sanitizeText(body.language, 60);
      if (body.genre !== undefined) patch.genre = sanitizeText(body.genre, 100);
      if (body.imprint !== undefined) patch.imprint = sanitizeText(body.imprint, 120);
      if (body.publishingProjectId !== undefined) {
        patch.publishingProjectId = sanitizeText(body.publishingProjectId, 80);
      }
      if (body.featured !== undefined) patch.featured = Boolean(body.featured);
      if (body.newArrival !== undefined) patch.newArrival = Boolean(body.newArrival);
      if (body.bestseller !== undefined) patch.bestseller = Boolean(body.bestseller);
      if (body.hsnCode !== undefined) patch.hsnCode = sanitizeText(body.hsnCode, 20);
      if (body.gstRatePercent !== undefined) {
        const gst = Number(body.gstRatePercent);
        if (!Number.isFinite(gst) || gst < 0 || gst > 28) {
          return res.status(400).json({ error: 'GST rate must be between 0% and 28%.', code: 'INVALID_INPUT' });
        }
        patch.gstRatePercent = gst;
      }
      if (body.thumbnail !== undefined || body.coverImageUrl !== undefined) {
        const rawThumb = body.thumbnail !== undefined ? body.thumbnail : body.coverImageUrl;
        const thumbCheck = validateSafeMediaUrl(rawThumb);
        if (!thumbCheck.ok) {
          return res.status(400).json({
            error: 'Cover image URL must be a valid public HTTPS URL or /assets/ path.',
            code: 'INVALID_INPUT',
          });
        }
        patch.thumbnail = thumbCheck.value;
      }
      if (body.editions !== undefined) {
        const editions = validateEditionsInput(body.editions);
        if (!editions) {
          return res.status(400).json({ error: 'Invalid editions payload.', code: 'INVALID_INPUT' });
        }
        patch.editions = editions;
      }

      const book = await updateMedusaBookstoreProduct(loadMedusaStoreConfig(), productId, patch);
      clearBookstoreFeedCache();
      return res.status(200).json({ book });
    }),
  );

  // Explicit Product Publication & Withdrawal (requires publisher/approver capability)
  router.post(
    '/books/:productId/publication',
    requireAdmin('publish', async (req, res) => {
      const productId = sanitizeText(req.params.productId, 120);
      if (!SAFE_ID_RE.test(productId)) {
        return res.status(400).json({ error: 'Invalid book product ID.', code: 'INVALID_INPUT' });
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      if (body.action !== 'publish' && body.action !== 'withdraw') {
        return res.status(400).json({
          error: 'Publication action must be "publish" or "withdraw".',
          code: 'INVALID_INPUT',
        });
      }

      const book = await setMedusaProductPublication(
        loadMedusaStoreConfig(),
        productId,
        body.action,
      );
      clearBookstoreFeedCache();
      return res.status(200).json({ book });
    }),
  );

  // Physical Edition Inventory Adjustment
  router.post(
    '/inventory/:inventoryItemId',
    requireAdmin('manage', async (req, res) => {
      const inventoryItemId = sanitizeText(req.params.inventoryItemId, 120);
      if (!SAFE_ID_RE.test(inventoryItemId)) {
        return res.status(400).json({ error: 'Invalid inventory item ID.', code: 'INVALID_INPUT' });
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const stockedQuantity = Number(body.stockedQuantity);
      if (!Number.isInteger(stockedQuantity) || stockedQuantity < 0 || stockedQuantity > 1_000_000) {
        return res.status(400).json({
          error: 'stockedQuantity must be an integer between 0 and 1,000,000.',
          code: 'INVALID_INPUT',
        });
      }
      const locationId = sanitizeText(body.locationId, 120);
      if (locationId && !SAFE_ID_RE.test(locationId)) {
        return res.status(400).json({ error: 'Invalid stock location ID.', code: 'INVALID_INPUT' });
      }

      const updated = await adjustMedusaInventoryLevel(loadMedusaStoreConfig(), {
        inventoryItemId,
        stockedQuantity,
        ...(locationId ? { locationId } : {}),
      });
      clearBookstoreFeedCache();
      return res.status(200).json({ inventory: updated });
    }),
  );

  // Categories & Collections (including homepage collections)
  router.get(
    '/categories',
    requireAdmin('read', async (_req, res) => {
      const categories = await listMedusaCategories(loadMedusaStoreConfig());
      return res.status(200).json({ categories });
    }),
  );

  router.post(
    '/categories',
    requireAdmin('manage', async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const name = sanitizeText(body.name, 120);
      const handle = sanitizeText(body.handle, 120).toLowerCase();
      if (!name || !HANDLE_RE.test(handle)) {
        return res.status(400).json({ error: 'Valid category name and kebab-case handle are required.', code: 'INVALID_INPUT' });
      }
      const parentCategoryId = sanitizeText(body.parentCategoryId, 120);
      if (parentCategoryId && !SAFE_ID_RE.test(parentCategoryId)) {
        return res.status(400).json({ error: 'Invalid parent category ID.', code: 'INVALID_INPUT' });
      }

      const category = await createMedusaCategory(loadMedusaStoreConfig(), {
        name,
        handle,
        description: sanitizeText(body.description, 500),
        parentCategoryId: parentCategoryId || null,
        isActive: body.isActive !== false,
      });
      clearBookstoreFeedCache();
      return res.status(201).json({ category });
    }),
  );

  router.get(
    '/collections',
    requireAdmin('read', async (_req, res) => {
      const collections = await listMedusaCollections(loadMedusaStoreConfig());
      return res.status(200).json({ collections });
    }),
  );

  router.post(
    '/collections',
    requireAdmin('manage', async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const title = sanitizeText(body.title, 120);
      const handle = sanitizeText(body.handle, 120).toLowerCase();
      if (!title || !HANDLE_RE.test(handle)) {
        return res.status(400).json({ error: 'Valid collection title and kebab-case handle are required.', code: 'INVALID_INPUT' });
      }

      const collection = await createMedusaCollection(loadMedusaStoreConfig(), {
        title,
        handle,
        description: sanitizeText(body.description, 500),
        featured: Boolean(body.featured),
      });
      clearBookstoreFeedCache();
      return res.status(201).json({ collection });
    }),
  );

  // ============================================================================
  // M04: Promotions & Discounts (/api/admin/v1/commerce/promotions)
  // ============================================================================
  const PROMO_CODE_RE = /^[A-Za-z0-9_-]{3,40}$/;

  router.get(
    '/promotions',
    requireAdmin('read', async (_req, res) => {
      const promotions = await listMedusaPromotions(loadMedusaStoreConfig());
      return res.status(200).json({ promotions });
    }),
  );

  router.post(
    '/promotions',
    requireAdmin('manage', async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const code = sanitizeText(body.code, 40).toUpperCase();
      const type = body.type === 'percentage' || body.type === 'fixed' ? body.type : null;
      const value = Number(body.value);
      if (
        !PROMO_CODE_RE.test(code) ||
        !type ||
        !Number.isFinite(value) ||
        value <= 0 ||
        (type === 'percentage' && value > 100) ||
        (type === 'fixed' && value > 1_000_000)
      ) {
        return res.status(400).json({
          error: 'Provide a valid coupon code, discount type ("percentage" or "fixed"), and positive value.',
          code: 'INVALID_INPUT',
        });
      }

      const minOrderInr = body.minOrderInr !== undefined ? Number(body.minOrderInr) : 0;
      if (!Number.isFinite(minOrderInr) || minOrderInr < 0 || minOrderInr > 10_000_000) {
        return res.status(400).json({ error: 'Invalid minimum purchase amount.', code: 'INVALID_INPUT' });
      }

      const status =
        body.status === 'active' || body.status === 'draft' || body.status === 'inactive'
          ? body.status
          : 'active';

      const input: UpsertMedusaPromotionInput = {
        code,
        title: sanitizeText(body.title, 120) || code,
        type,
        value,
        minOrderInr,
        status,
        ...(sanitizeText(body.startsAt, 40) ? { startsAt: sanitizeText(body.startsAt, 40) } : {}),
        ...(sanitizeText(body.endsAt, 40) ? { endsAt: sanitizeText(body.endsAt, 40) } : {}),
        salesChannelIds: Array.isArray(body.salesChannelIds)
          ? body.salesChannelIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
          : [],
        productIds: Array.isArray(body.productIds)
          ? body.productIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
          : [],
        collectionIds: Array.isArray(body.collectionIds)
          ? body.collectionIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
          : [],
      };

      const promotion = await createMedusaPromotion(loadMedusaStoreConfig(), input);
      return res.status(201).json({ promotion });
    }),
  );

  router.patch(
    '/promotions/:promotionId',
    requireAdmin('manage', async (req, res) => {
      const promotionId = sanitizeText(req.params.promotionId, 120);
      if (!SAFE_ID_RE.test(promotionId)) {
        return res.status(400).json({ error: 'Invalid promotion ID.', code: 'INVALID_INPUT' });
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const patch: Partial<UpsertMedusaPromotionInput> = {};

      if (body.code !== undefined) {
        const code = sanitizeText(body.code, 40).toUpperCase();
        if (!PROMO_CODE_RE.test(code)) {
          return res.status(400).json({ error: 'Invalid coupon code.', code: 'INVALID_INPUT' });
        }
        patch.code = code;
      }
      if (body.status !== undefined) {
        if (body.status !== 'active' && body.status !== 'draft' && body.status !== 'inactive') {
          return res.status(400).json({ error: 'Status must be active, draft, or inactive.', code: 'INVALID_INPUT' });
        }
        patch.status = body.status;
      }
      if (body.type !== undefined || body.value !== undefined) {
        const type = body.type === 'percentage' || body.type === 'fixed' ? body.type : null;
        const value = Number(body.value);
        if (!type || !Number.isFinite(value) || value <= 0 || (type === 'percentage' && value > 100)) {
          return res.status(400).json({ error: 'Invalid discount type or value.', code: 'INVALID_INPUT' });
        }
        patch.type = type;
        patch.value = value;
      }

      const promotion = await updateMedusaPromotion(loadMedusaStoreConfig(), promotionId, patch);
      return res.status(200).json({ promotion });
    }),
  );

  // ============================================================================
  // M04: Shipping Zones, Rates & Dispatch Settings (/api/admin/v1/commerce/shipping)
  // ============================================================================
  async function readShippingState(): Promise<ShippingConfigState> {
    if (options.shippingConfigMemory) {
      return options.shippingConfigMemory.state;
    }
    try {
      if (options.db && typeof options.db.doc === 'function') {
        const snap = await options.db.doc('commerce_shipping_config/default').get();
        if (snap.exists) {
          const data = snap.data() as Partial<ShippingConfigState> | undefined;
          return {
            zones: Array.isArray(data?.zones) && data.zones.length > 0 ? data.zones : DEFAULT_SHIPPING_CONFIG.zones,
            dispatch: data?.dispatch
              ? { ...DEFAULT_SHIPPING_CONFIG.dispatch, ...data.dispatch }
              : DEFAULT_SHIPPING_CONFIG.dispatch,
          };
        }
      }
    } catch {
      // Fallback to default shipping config when Firestore doc is absent
    }
    return DEFAULT_SHIPPING_CONFIG;
  }

  async function saveShippingState(next: ShippingConfigState): Promise<void> {
    if (options.shippingConfigMemory) {
      options.shippingConfigMemory.state = next;
      return;
    }
    if (options.db && typeof options.db.doc === 'function') {
      await options.db.doc('commerce_shipping_config/default').set(next, { merge: true });
    }
  }

  router.get(
    '/shipping',
    requireAdmin('read', async (_req, res) => {
      const state = await readShippingState();
      const config = loadMedusaStoreConfig();
      let medusaShippingOptions: Awaited<ReturnType<typeof listMedusaShippingOptions>> = [];
      if (evaluateMedusaAdminConfig(config).configured) {
        try {
          medusaShippingOptions = await listMedusaShippingOptions(config);
        } catch {
          // Non-fatal if Medusa shipping options are unreachable
        }
      }
      return res.status(200).json({
        zones: state.zones,
        dispatch: state.dispatch,
        medusaShippingOptions,
      });
    }),
  );

  router.post(
    '/shipping/zones',
    requireAdmin('manage', async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const id = sanitizeText(body.id, 80) || `zone_${Date.now()}`;
      const name = sanitizeText(body.name, 120);
      const regions = Array.isArray(body.regions)
        ? body.regions.map((r) => sanitizeText(r, 80)).filter(Boolean)
        : [];
      const pincodePrefixes = Array.isArray(body.pincodePrefixes)
        ? body.pincodePrefixes
            .map((p) => sanitizeText(p, 6).replace(/[^0-9]/g, ''))
            .filter((p) => p.length >= 1 && p.length <= 6)
        : [];
      const rawMethods = Array.isArray(body.methods) ? body.methods : [];

      if (!SAFE_ID_RE.test(id) || !name || pincodePrefixes.length === 0 || rawMethods.length === 0) {
        return res.status(400).json({
          error: 'Shipping zone requires a name, at least one numeric PIN prefix, and at least one shipping method.',
          code: 'INVALID_INPUT',
        });
      }

      const methods: ShippingZoneRule['methods'] = [];
      for (const raw of rawMethods) {
        if (!raw || typeof raw !== 'object') {
          return res.status(400).json({ error: 'Invalid shipping method.', code: 'INVALID_INPUT' });
        }
        const m = raw as Record<string, unknown>;
        const methodName = sanitizeText(m.name, 100);
        const carrier = sanitizeText(m.carrier, 80);
        const flatRateInr = Number(m.flatRateInr ?? 0);
        const weightRatePer500gInr = Number(m.weightRatePer500gInr ?? 0);
        const freeThresholdInr = Number(m.freeThresholdInr ?? 0);
        const authorCopyFlatRateInr = Number(m.authorCopyFlatRateInr ?? flatRateInr);
        if (
          !methodName ||
          !carrier ||
          !Number.isFinite(flatRateInr) ||
          flatRateInr < 0 ||
          !Number.isFinite(weightRatePer500gInr) ||
          weightRatePer500gInr < 0 ||
          !Number.isFinite(freeThresholdInr) ||
          freeThresholdInr < 0
        ) {
          return res.status(400).json({ error: 'Shipping method has invalid name, carrier, or INR rates.', code: 'INVALID_INPUT' });
        }
        methods.push({
          id: sanitizeText(m.id, 80) || `sm_${Date.now()}_${methods.length + 1}`,
          name: methodName,
          carrier,
          estimatedDays: sanitizeText(m.estimatedDays, 60) || '3–6 business days',
          flatRateInr: Math.round(flatRateInr),
          weightRatePer500gInr: Math.round(weightRatePer500gInr),
          freeThresholdInr: Math.round(freeThresholdInr),
          authorCopyFlatRateInr: Math.round(Math.max(0, authorCopyFlatRateInr)),
          codAvailable: Boolean(m.codAvailable),
          active: m.active !== false,
        });
      }

      const zone: ShippingZoneRule = {
        id,
        name,
        regions: regions.length > 0 ? regions : [name],
        pincodePrefixes,
        serviceable: body.serviceable !== false,
        methods,
      };

      const current = await readShippingState();
      const idx = current.zones.findIndex((z) => z.id === zone.id);
      const nextZones =
        idx >= 0 ? current.zones.map((z) => (z.id === zone.id ? zone : z)) : [...current.zones, zone];
      await saveShippingState({ ...current, zones: nextZones });
      return res.status(200).json({ zone, zones: nextZones });
    }),
  );

  router.patch(
    '/shipping/dispatch',
    requireAdmin('manage', async (req, res) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const current = await readShippingState();
      const originPincode =
        body.originPincode !== undefined
          ? sanitizeText(body.originPincode, 10)
          : current.dispatch.originPincode;
      if (!isValidIndianPincode(originPincode)) {
        return res.status(400).json({ error: 'Origin warehouse PIN code must be a valid 6-digit Indian PIN.', code: 'INVALID_INPUT' });
      }
      const handlingHours =
        body.handlingHours !== undefined ? Number(body.handlingHours) : current.dispatch.handlingHours;
      if (!Number.isFinite(handlingHours) || handlingHours < 1 || handlingHours > 240) {
        return res.status(400).json({ error: 'Handling hours must be between 1 and 240.', code: 'INVALID_INPUT' });
      }
      const nextDispatch: DispatchSettingsConfig = {
        originWarehouseName:
          sanitizeText(body.originWarehouseName, 140) || current.dispatch.originWarehouseName,
        originPincode,
        handlingHours: Math.round(handlingHours),
        cutoffTimeIst: sanitizeText(body.cutoffTimeIst, 20) || current.dispatch.cutoffTimeIst,
        autoAssignAwb:
          body.autoAssignAwb !== undefined ? Boolean(body.autoAssignAwb) : current.dispatch.autoAssignAwb,
        enableCod: body.enableCod !== undefined ? Boolean(body.enableCod) : current.dispatch.enableCod,
        maxCodOrderInr:
          body.maxCodOrderInr !== undefined && Number.isFinite(Number(body.maxCodOrderInr))
            ? Math.max(0, Math.round(Number(body.maxCodOrderInr)))
            : current.dispatch.maxCodOrderInr,
      };
      await saveShippingState({ ...current, dispatch: nextDispatch });
      return res.status(200).json({ dispatch: nextDispatch });
    }),
  );

  // ============================================================================
  // M05: Orders & Fulfilment (/api/admin/v1/commerce/orders)
  // ============================================================================
  async function loadAllAdminOrders(): Promise<CommerceOrderRecord[]> {
    const byId = new Map<string, CommerceOrderRecord>();
    const config = loadMedusaStoreConfig();

    if (evaluateMedusaAdminConfig(config).configured) {
      try {
        const medusaOrders = await listMedusaAdminOrders(config);
        for (const order of medusaOrders) {
          byId.set(order.id, order);
        }
      } catch {
        // Fall through to Firestore overlays if Medusa is temporarily unreachable
      }
    }

    if (options.db && typeof options.db.collection === 'function') {
      try {
        const snap = await options.db.collection('commerce_orders').limit(200).get();
        for (const docSnap of snap.docs) {
          const data = docSnap.data() as CommerceOrderRecord;
          if (data) {
            const existing = byId.get(docSnap.id);
            byId.set(docSnap.id, existing ? { ...existing, ...data, id: docSnap.id } : { ...data, id: docSnap.id });
          }
        }
      } catch {
        // Non-fatal
      }
    }

    if (options.commerceOrdersMemory) {
      for (const [id, rec] of options.commerceOrdersMemory.entries()) {
        byId.set(id, { ...rec, id });
      }
    }

    return Array.from(byId.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async function saveAdminOrder(order: CommerceOrderRecord): Promise<void> {
    if (options.commerceOrdersMemory) {
      options.commerceOrdersMemory.set(order.id, order);
      return;
    }
    if (options.db && typeof options.db.doc === 'function') {
      await options.db.doc(`commerce_orders/${order.id}`).set(order, { merge: true });
    }
  }

  router.get(
    '/orders',
    requireAdmin('read', async (req, res) => {
      const classification = sanitizeText(req.query.classification, 30).toLowerCase();
      const paymentStatus = sanitizeText(req.query.paymentStatus, 30).toLowerCase();
      const fulfilmentStatus = sanitizeText(req.query.fulfilmentStatus, 30).toLowerCase();
      const q = sanitizeText(req.query.q, 120).toLowerCase();

      let orders = await loadAllAdminOrders();
      if (classification === 'publishing' || classification === 'bookstore') {
        orders = orders.filter((o) => o.classification === classification);
      }
      if (paymentStatus && paymentStatus !== 'all') {
        orders = orders.filter((o) => o.paymentStatus === paymentStatus);
      }
      if (fulfilmentStatus && fulfilmentStatus !== 'all') {
        orders = orders.filter((o) => o.fulfilmentStatus === fulfilmentStatus);
      }
      if (q) {
        orders = orders.filter(
          (o) =>
            o.orderNumber.toLowerCase().includes(q) ||
            o.customerName.toLowerCase().includes(q) ||
            o.customerEmail.toLowerCase().includes(q) ||
            (o.trackingNumber || '').toLowerCase().includes(q) ||
            o.items.some((item) => item.title.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q)),
        );
      }

      return res.status(200).json({ orders });
    }),
  );

  router.get(
    '/orders/:orderId',
    requireAdmin('read', async (req, res) => {
      const orderId = sanitizeText(req.params.orderId, 120);
      if (!SAFE_ID_RE.test(orderId)) {
        return res.status(400).json({ error: 'Invalid order ID.', code: 'INVALID_INPUT' });
      }
      const orders = await loadAllAdminOrders();
      let found = orders.find((o) => o.id === orderId) || null;
      if (!found && evaluateMedusaAdminConfig(loadMedusaStoreConfig()).configured) {
        found = await getMedusaAdminOrder(loadMedusaStoreConfig(), orderId);
      }
      if (!found) {
        return res.status(404).json({ error: 'Order not found.', code: 'ORDER_NOT_FOUND' });
      }
      return res.status(200).json({ order: found });
    }),
  );

  router.post(
    '/orders/:orderId/fulfilment',
    requireAdmin('manage', async (req, res, actor) => {
      const orderId = sanitizeText(req.params.orderId, 120);
      if (!SAFE_ID_RE.test(orderId)) {
        return res.status(400).json({ error: 'Invalid order ID.', code: 'INVALID_INPUT' });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const actionType = sanitizeText(body.action, 40);

      // High-impact financial/cancellation actions require publisher/approver capability
      const highImpactActions = new Set(['cancel', 'mark_returned', 'request_refund', 'resolve_refund', 'record_offline_payment']);
      if (
        highImpactActions.has(actionType) &&
        !actor.capabilities.cataloguePublisher &&
        !actor.capabilities.publicationApprover &&
        !actor.capabilities.isAdmin
      ) {
        return res.status(403).json({
          error: 'Senior administrator approval is required for cancellations, returns, refunds, or offline payments.',
          code: 'FORBIDDEN',
        });
      }

      let parsedAction: AdminFulfilmentAction | null = null;
      switch (actionType) {
        case 'confirm':
        case 'process':
        case 'pack':
        case 'deliver':
          parsedAction = { action: actionType, note: sanitizeText(body.note, 300) || undefined };
          break;
        case 'ship':
          parsedAction = {
            action: 'ship',
            courierName: sanitizeText(body.courierName, 80),
            trackingNumber: sanitizeText(body.trackingNumber, 80),
            trackingUrl: sanitizeText(body.trackingUrl, 300) || undefined,
            note: sanitizeText(body.note, 300) || undefined,
          };
          break;
        case 'cancel':
          parsedAction = { action: 'cancel', reason: sanitizeText(body.reason, 300) };
          break;
        case 'mark_returned':
          parsedAction = { action: 'mark_returned', reason: sanitizeText(body.reason, 300) };
          break;
        case 'issue_digital':
          parsedAction = { action: 'issue_digital' };
          break;
        case 'revoke_digital':
          parsedAction = { action: 'revoke_digital', reason: sanitizeText(body.reason, 300) || undefined };
          break;
        case 'record_offline_payment':
          parsedAction = {
            action: 'record_offline_payment',
            amountInr: Number(body.amountInr),
            reference: sanitizeText(body.reference, 80),
          };
          break;
        case 'request_refund':
          parsedAction = {
            action: 'request_refund',
            amountInr: Number(body.amountInr),
            reason: sanitizeText(body.reason, 300),
          };
          break;
        case 'resolve_refund':
          parsedAction = {
            action: 'resolve_refund',
            approve: Boolean(body.approve),
            note: sanitizeText(body.note, 300) || undefined,
          };
          break;
        default:
          return res.status(400).json({ error: 'Unsupported fulfilment action.', code: 'INVALID_ACTION' });
      }

      if (!parsedAction) {
        return res.status(400).json({ error: 'Unsupported fulfilment action.', code: 'INVALID_ACTION' });
      }

      const orders = await loadAllAdminOrders();
      const target = orders.find((o) => o.id === orderId);
      if (!target) {
        return res.status(404).json({ error: 'Order not found.', code: 'ORDER_NOT_FOUND' });
      }

      const actorLabel = actor.email || actor.uid;
      const result = applyAdminFulfilmentAction(target, parsedAction, actorLabel);
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error, code: 'ACTION_REJECTED' });
      }

      // Sync Medusa backend order state when connected and operating on a native Medusa order ID
      const config = loadMedusaStoreConfig();
      if (evaluateMedusaAdminConfig(config).configured && orderId.startsWith('order_')) {
        try {
          if (parsedAction.action === 'cancel') {
            await cancelMedusaAdminOrder(config, orderId);
          } else if (parsedAction.action === 'pack' && target.items.length > 0) {
            await createMedusaAdminFulfillment(
              config,
              orderId,
              target.items.map((item) => ({ id: item.id, quantity: item.quantity })),
            );
          }
        } catch {
          // Overlay state is still safely preserved; Medusa sync error does not lose audit trail
        }
      }

      await saveAdminOrder(result.order);
      return res.status(200).json({ order: result.order });
    }),
  );

  // Author Catalogue Profiles (Firestore `catalogue_authors` — feeds Bookstore public `authors` list)
  const mapFirestoreAuthorDoc = (
    id: string,
    raw: Record<string, unknown>,
  ): AdminAuthorRecord => {
    const displayName = sanitizeText(raw.displayName ?? raw.name, 100);
    const slug = sanitizeText(raw.slug, 120).toLowerCase() || id;
    const isPublished = raw.status === 'published' && raw.showOnOurAuthors !== false;
    return {
      id,
      displayName,
      slug,
      role: sanitizeText(raw.role ?? raw.roleTitle, 100) || 'Author',
      location: sanitizeText(raw.location ?? raw.city, 100),
      bio: sanitizeText(raw.bio ?? raw.biography, 1500),
      awards: sanitizeText(raw.awards, 400),
      photoUrl: sanitizeText(raw.photoUrl, 500),
      photoPalette: sanitizeText(raw.photoPalette, 20) || 'navy',
      initials: sanitizeText(raw.initials, 4),
      status: isPublished ? 'published' : 'draft',
      showOnOurAuthors: isPublished,
      featured: Boolean(raw.featured),
      linkedBookIds: Array.isArray(raw.linkedBookIds)
        ? raw.linkedBookIds.filter((v): v is string => typeof v === 'string' && SAFE_ID_RE.test(v))
        : [],
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt
          ? raw.updatedAt
          : new Date().toISOString(),
    };
  };

  router.get(
    '/authors',
    requireAdmin('read', async (_req, res) => {
      if (options.authorsMemory) {
        const authors = Array.from(options.authorsMemory.values()).sort((a, b) =>
          a.displayName.localeCompare(b.displayName),
        );
        return res.status(200).json({ authors });
      }
      const snap = await options.db.collection('catalogue_authors').limit(500).get();
      const authors = snap.docs
        .map((docSnap) => mapFirestoreAuthorDoc(docSnap.id, (docSnap.data() || {}) as Record<string, unknown>))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      return res.status(200).json({ authors });
    }),
  );

  const upsertAuthorHandler = async (
    req: Request,
    res: Response,
    actor: AdminActor,
    existingId?: string,
  ) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const displayName = sanitizeText(body.displayName ?? body.name, 100);
    const slug = sanitizeText(body.slug, 120).toLowerCase();
    if (!displayName || !HANDLE_RE.test(slug)) {
      return res.status(400).json({
        error: 'Author name and lowercase kebab-case slug are required.',
        code: 'INVALID_INPUT',
      });
    }
    const photoCheck = validateSafeMediaUrl(body.photoUrl);
    if (!photoCheck.ok) {
      return res.status(400).json({
        error: 'Author photo URL must be a valid public HTTPS URL or /assets/ path.',
        code: 'INVALID_INPUT',
      });
    }

    const publicVisible =
      body.publicVisible !== undefined
        ? Boolean(body.publicVisible)
        : body.status === 'published' || body.showOnOurAuthors === true;

    const authorId = existingId || `author_${slug.replace(/[^a-z0-9_-]/g, '_').slice(0, 64)}`;
    if (!SAFE_ID_RE.test(authorId)) {
      return res.status(400).json({ error: 'Invalid author identifier.', code: 'INVALID_INPUT' });
    }

    const now = new Date().toISOString();
    const record: AdminAuthorRecord = {
      id: authorId,
      displayName,
      slug,
      role: sanitizeText(body.role ?? body.roleTitle, 100) || 'Author',
      location: sanitizeText(body.location ?? body.city, 100),
      bio: sanitizeText(body.bio ?? body.biography, 1500),
      awards: sanitizeText(body.awards, 400),
      photoUrl: photoCheck.value,
      photoPalette: sanitizeText(body.photoPalette, 20) || 'navy',
      initials:
        sanitizeText(body.initials, 4) ||
        displayName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() || '')
          .join(''),
      status: publicVisible ? 'published' : 'draft',
      showOnOurAuthors: publicVisible,
      featured: Boolean(body.featured),
      linkedBookIds: Array.isArray(body.linkedBookIds)
        ? body.linkedBookIds.filter((v): v is string => typeof v === 'string' && SAFE_ID_RE.test(v))
        : [],
      updatedAt: now,
    };

    if (options.authorsMemory) {
      if (existingId && !options.authorsMemory.has(existingId)) {
        return res.status(404).json({ error: 'Author profile not found.', code: 'NOT_FOUND' });
      }
      if (!existingId && options.authorsMemory.has(authorId)) {
        return res.status(409).json({
          error: `An author profile with slug "${slug}" already exists.`,
          code: 'DUPLICATE_AUTHOR_SLUG',
        });
      }
      for (const existing of options.authorsMemory.values()) {
        if (existing.id !== authorId && existing.slug === slug) {
          return res.status(409).json({
            error: `An author profile with slug "${slug}" already exists.`,
            code: 'DUPLICATE_AUTHOR_SLUG',
          });
        }
      }
      options.authorsMemory.set(authorId, record);
    } else {
      const col = options.db.collection('catalogue_authors');
      if (existingId) {
        const existingSnap = await col.doc(existingId).get();
        if (!existingSnap.exists) {
          return res.status(404).json({ error: 'Author profile not found.', code: 'NOT_FOUND' });
        }
      } else {
        const [idSnap, dupSnap] = await Promise.all([
          col.doc(authorId).get(),
          col.where('slug', '==', slug).limit(1).get(),
        ]);
        if (idSnap.exists || !dupSnap.empty) {
          return res.status(409).json({
            error: `An author profile with slug "${slug}" already exists.`,
            code: 'DUPLICATE_AUTHOR_SLUG',
          });
        }
      }
      await col.doc(authorId).set(
        {
          displayName: record.displayName,
          slug: record.slug,
          role: record.role,
          location: record.location,
          bio: record.bio,
          awards: record.awards,
          photoUrl: record.photoUrl,
          photoPalette: record.photoPalette,
          initials: record.initials,
          status: record.status,
          showOnOurAuthors: record.showOnOurAuthors,
          featured: record.featured,
          linkedBookIds: record.linkedBookIds,
          updatedAt: record.updatedAt,
          updatedByUid: actor.uid,
        },
        { merge: true },
      );
    }

    clearBookstoreFeedCache();
    return res.status(existingId ? 200 : 201).json({ author: record });
  };

  router.post(
    '/authors',
    requireAdmin('manage', async (req, res, actor) => upsertAuthorHandler(req, res, actor)),
  );

  router.patch(
    '/authors/:authorId',
    requireAdmin('manage', async (req, res, actor) => {
      const authorId = sanitizeText(req.params.authorId, 120);
      if (!SAFE_ID_RE.test(authorId)) {
        return res.status(400).json({ error: 'Invalid author identifier.', code: 'INVALID_INPUT' });
      }
      return upsertAuthorHandler(req, res, actor, authorId);
    }),
  );

  return router;
}
