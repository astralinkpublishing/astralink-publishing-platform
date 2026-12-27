import { asyncRoute } from '../async-route';
import type { Firestore } from 'firebase-admin/firestore';
import { PaymentLedger } from '../zoho-payments/ledger';
import type { DurableIntentStore } from '../purchase-intents/durable';
import express, { type Router } from 'express';
import type { App as FirebaseAdminApp } from 'firebase-admin/app';
import {
  MedusaStoreApiError,
  applyMedusaBookstoreCartPromo,
  checkMedusaBackendHealth,
  completeMedusaPlanCart,
  fetchCustomerMedusaOrders,
  fetchPublishingPlansCatalog,
  getMedusaCustomerIdentity,
  prepareMedusaBookstoreCart,
  removeMedusaBookstoreCartPromo,
  syncMedusaCustomerIdentity,
  type MedusaBookstoreCartItemInput,
  type MedusaBookstoreShippingAddressInput,
} from './client';
import {
  DEFAULT_SHIPPING_CONFIG,
  calculateShippingQuote,
  isValidIndianPincode,
  type ShippingConfigState,
  type ShippingQuoteItemInput,
} from './shippingEngine';
import {
  canCustomerRequestCancel,
  canCustomerRequestReturn,
  evaluateDigitalEntitlementEligibility,
  type CommerceOrderRecord,
} from './ordersService';
import {
  evaluateMedusaBookstoreConfig,
  evaluateMedusaStoreConfig,
  loadMedusaStoreConfig,
} from './config';
import {
  createFirebaseTokenVerifier,
  extractBearerToken,
} from '../purchase-intents/router';
import {
  PurchaseIntentStore,
  defaultPurchaseIntentStore,
  detectClientPriceOrGateTampering,
} from '../purchase-intents/service';
import type { AuthTokenVerifier } from '../purchase-intents/types';
import {
  PaymentOrderStore,
  defaultPaymentOrderStore,
} from '../zoho-payments/reconciliation';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{6,120}$/;
const VARIANT_ID_PATTERN = /^variant_[A-Za-z0-9_-]{1,120}$/;
const SAFE_RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidCartId(value: string): boolean {
  return SAFE_ID_PATTERN.test(value);
}

function buildCustomerMetadata(
  customerRaw: unknown,
  applicationId?: string,
): Record<string, string> {
  const customer =
    customerRaw && typeof customerRaw === 'object'
      ? (customerRaw as Record<string, unknown>)
      : {};

  const entries: Array<[string, string]> = [
    ['application_id', sanitizeString(applicationId, 64)],
    ['author_name', sanitizeString(customer.name, 200)],
    ['author_phone', sanitizeString(customer.phone, 50)],
    ['author_whatsapp', sanitizeString(customer.whatsapp, 50)],
    ['book_title', sanitizeString(customer.bookTitle, 200)],
    ['manuscript_status', sanitizeString(customer.manuscriptStatus, 120)],
    ['genre', sanitizeString(customer.genre, 100)],
    ['language', sanitizeString(customer.language, 60)],
    ['pen_name', sanitizeString(customer.penName, 200)],
    ['word_count', sanitizeString(customer.wordCount, 100)],
    ['publish_timeline', sanitizeString(customer.publishTimeline, 100)],
    ['message', sanitizeString(customer.message, 1000)],
  ];

  const result: Record<string, string> = {};
  for (const [key, val] of entries) {
    if (val) result[key] = val;
  }
  return result;
}

export interface CreateMedusaStoreRouterOptions {
  firebaseApp?: FirebaseAdminApp;
  tokenVerifier?: AuthTokenVerifier;
  db?: Firestore;
  intentStore?: PurchaseIntentStore | DurableIntentStore;
  orderStore?: PaymentOrderStore;
  /** Optional in-memory commerce order map for isolated tests when Firestore is absent */
  commerceOrdersMemory?: Map<string, CommerceOrderRecord>;
}

const PROMO_CODE_PATTERN = /^[A-Za-z0-9_-]{3,40}$/;

async function loadShippingConfigFromDb(db?: Firestore): Promise<ShippingConfigState> {
  if (!db) return DEFAULT_SHIPPING_CONFIG;
  try {
    const snap = await db.doc('commerce_shipping_config/default').get();
    if (!snap.exists) return DEFAULT_SHIPPING_CONFIG;
    const data = snap.data() as Partial<ShippingConfigState> | undefined;
    return {
      zones:
        Array.isArray(data?.zones) && data.zones.length > 0
          ? data.zones
          : DEFAULT_SHIPPING_CONFIG.zones,
      dispatch: data?.dispatch
        ? { ...DEFAULT_SHIPPING_CONFIG.dispatch, ...data.dispatch }
        : DEFAULT_SHIPPING_CONFIG.dispatch,
    };
  } catch {
    return DEFAULT_SHIPPING_CONFIG;
  }
}

function resolveAllowedStoreOrigins(): Set<string> {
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
      // Ignore malformed origins.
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

export function createMedusaStoreRouter(
  options: CreateMedusaStoreRouterOptions = {},
): Router {
  const router = express.Router();
  const allowedStoreOrigins = resolveAllowedStoreOrigins();
  const intentStore = options.intentStore ?? defaultPurchaseIntentStore;
  const orderStore = options.orderStore ?? defaultPaymentOrderStore;
  const commerceOrdersMemory = options.commerceOrdersMemory ?? new Map<string, CommerceOrderRecord>();
  const verifyToken =
    options.tokenVerifier ?? createFirebaseTokenVerifier(options.firebaseApp);

  router.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get('host') || ''}`;
      if (origin === hostOrigin || allowedStoreOrigins.has(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Vary', 'Origin');
        res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
        res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      }
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  router.use(express.json({ limit: '64kb' }));

  // Public Medusa integration status (never exposes backend URL or publishable key)
  router.get('/config', (_req, res) => {
    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    const bookstoreStatus = evaluateMedusaBookstoreConfig(config);

    return res.status(200).json({
      configured: status.configured,
      bookstoreConfigured: bookstoreStatus.configured,
      currencyCode: config.currencyCode.toUpperCase(),
      hasRegionOverride: Boolean(config.regionId),
      missingVars: status.missingVars,
    });
  });

  // Live backend health diagnostic proxy (never exposes secrets or simulates connectivity)
  router.get('/health', asyncRoute(async (_req, res) => {
    const health = await checkMedusaBackendHealth();
    const httpStatus = health.status === 'ok' ? 200 : health.reachable ? 200 : 503;
    return res.status(httpStatus).json(health);
  }));

  // Live publishing plans catalog backed by Medusa Store API (with graceful local fallback)
  router.get('/plans', asyncRoute(async (req, res) => {
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const catalog = await fetchPublishingPlansCatalog({ forceRefresh });
    return res.status(200).json(catalog);
  }));

  // Read the authenticated Firebase user's bound Medusa customer identity
  router.get('/customers/me', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    }

    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        synced: false,
        configured: false,
        error: 'Medusa customer identity service is not configured on the server.',
        code: 'MEDUSA_CONFIG_INCOMPLETE',
        missingVars: status.missingVars,
      });
    }

    try {
      const result = await getMedusaCustomerIdentity(config, token);
      return res.status(200).json({ ...result, configured: true, uid: caller.uid });
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          synced: false,
          error: error.message,
          code: error.medusaType || 'customer_lookup_failed',
        });
      }
      return res.status(503).json({
        synced: false,
        error: 'Unable to check Medusa customer identity right now.',
        code: 'customer_lookup_failed',
      });
    }
  }));

  // Idempotently bind or update the authenticated Firebase user's unique Medusa customer record
  router.post('/customers/sync', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    }

    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        synced: false,
        configured: false,
        error: 'Medusa customer identity service is not configured on the server.',
        code: 'MEDUSA_CONFIG_INCOMPLETE',
        missingVars: status.missingVars,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const displayName = sanitizeString(body.displayName, 120);
    const phone = sanitizeString(body.phone, 24);

    try {
      const result = await syncMedusaCustomerIdentity(config, token, {
        ...(displayName ? { displayName } : {}),
        ...(phone ? { phone } : {}),
      });
      return res.status(200).json({ ...result, configured: true, uid: caller.uid });
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          synced: false,
          error: error.message,
          code: error.medusaType || 'customer_sync_failed',
        });
      }
      return res.status(503).json({
        synced: false,
        error: 'Unable to sync Medusa customer identity right now.',
        code: 'customer_sync_failed',
      });
    }
  }));

  // Prepare a customer-owned (or guest) Bookstore cart on the separate Bookstore sales channel.
  // Supports ownership-verified guest cart merging after sign-in, promo codes, and server-side shipping.
  // Live checkout remains disabled while Zoho Payments is deferred.
  router.post('/bookstore/cart', asyncRoute(async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const forbiddenPriceFields = [
      'price',
      'unitPrice',
      'unit_price',
      'amount',
      'subtotal',
      'total',
      'taxTotal',
      'shippingInr',
      'discountTotal',
    ];
    const tamperingError =
      detectClientPriceOrGateTampering(body) ||
      (forbiddenPriceFields.some((key) => key in body)
        ? 'Client-supplied pricing fields are not accepted; prices are computed server-side by Medusa.'
        : null);
    if (tamperingError) {
      return res.status(400).json({
        error: tamperingError,
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const token = extractBearerToken(req);
    let ownerUid = 'guest';
    let ownerEmail: string | undefined;
    if (token) {
      const caller = await verifyToken(token);
      if (!caller?.uid) {
        return res.status(401).json({ error: 'Invalid or expired authentication token.', code: 'UNAUTHENTICATED' });
      }
      ownerUid = caller.uid;
      ownerEmail = caller.email;
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({
        error: 'Provide between 1 and 50 Bookstore items to prepare a cart.',
        code: 'INVALID_BOOKSTORE_CART_ITEMS',
      });
    }

    const validatedItems: MedusaBookstoreCartItemInput[] = [];
    const seenVariants = new Map<string, number>();
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') {
        return res.status(400).json({ error: 'Invalid Bookstore cart item.', code: 'INVALID_BOOKSTORE_CART_ITEMS' });
      }
      const entry = raw as Record<string, unknown>;
      if (forbiddenPriceFields.some((key) => key in entry)) {
        return res.status(400).json({
          error: 'Client-supplied item pricing fields are not accepted.',
          code: 'PRICE_MANIPULATION_DETECTED',
        });
      }
      const variantId = sanitizeString(entry.variantId, 128);
      const quantity = entry.quantity;
      const bookId = sanitizeString(entry.bookId, 80);
      const editionId = sanitizeString(entry.editionId, 80);
      const rawFormat = sanitizeString(entry.format, 20).toLowerCase();
      const format =
        rawFormat === 'ebook' || rawFormat === 'hardcover' || rawFormat === 'paperback'
          ? (rawFormat as 'paperback' | 'hardcover' | 'ebook')
          : undefined;
      const weightGrams =
        typeof entry.weightGrams === 'number' &&
        Number.isFinite(entry.weightGrams) &&
        entry.weightGrams >= 0 &&
        entry.weightGrams <= 20_000
          ? Math.round(entry.weightGrams)
          : undefined;

      if (
        !VARIANT_ID_PATTERN.test(variantId) ||
        typeof quantity !== 'number' ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 20 ||
        (bookId && !SAFE_RECORD_ID_PATTERN.test(bookId)) ||
        (editionId && !SAFE_RECORD_ID_PATTERN.test(editionId))
      ) {
        return res.status(400).json({
          error: 'Each Bookstore item must include a valid Medusa variantId and quantity (1-20).',
          code: 'INVALID_BOOKSTORE_CART_ITEMS',
        });
      }

      const existingIndex = seenVariants.get(variantId);
      if (existingIndex !== undefined) {
        validatedItems[existingIndex].quantity = Math.min(
          20,
          validatedItems[existingIndex].quantity + quantity,
        );
      } else {
        seenVariants.set(variantId, validatedItems.length);
        validatedItems.push({
          variantId,
          quantity,
          ...(bookId ? { bookId } : {}),
          ...(editionId ? { editionId } : {}),
          ...(format ? { format } : {}),
          ...(weightGrams !== undefined ? { weightGrams } : {}),
          ...(entry.isAuthorCopy === true ? { isAuthorCopy: true } : {}),
        });
      }
    }

    const guestCartId = sanitizeString(body.guestCartId, 120);
    if (guestCartId && !isValidCartId(guestCartId)) {
      return res.status(400).json({ error: 'Invalid guest cart identifier.', code: 'INVALID_INPUT' });
    }

    const promoCode = sanitizeString(body.promoCode, 40).toUpperCase();
    if (promoCode && !PROMO_CODE_PATTERN.test(promoCode)) {
      return res.status(400).json({ error: 'Invalid promo code format.', code: 'INVALID_PROMO_CODE' });
    }

    let shippingAddress: MedusaBookstoreShippingAddressInput | undefined;
    if (body.shippingAddress && typeof body.shippingAddress === 'object') {
      const addr = body.shippingAddress as Record<string, unknown>;
      const pincode = sanitizeString(addr.pincode, 10);
      if (pincode && !isValidIndianPincode(pincode)) {
        return res.status(400).json({ error: 'Enter a valid 6-digit Indian PIN code.', code: 'INVALID_PINCODE' });
      }
      shippingAddress = {
        ...(pincode ? { pincode } : {}),
        ...(sanitizeString(addr.city, 80) ? { city: sanitizeString(addr.city, 80) } : {}),
        ...(sanitizeString(addr.state, 80) ? { state: sanitizeString(addr.state, 80) } : {}),
        ...(sanitizeString(addr.line1, 160) ? { line1: sanitizeString(addr.line1, 160) } : {}),
      };
    }

    const config = loadMedusaStoreConfig();
    const bookstoreStatus = evaluateMedusaBookstoreConfig(config);
    if (!bookstoreStatus.configured) {
      return res.status(503).json({
        error: 'Medusa Bookstore sales channel is not configured on the server.',
        code: 'MEDUSA_BOOKSTORE_CONFIG_INCOMPLETE',
        missingVars: bookstoreStatus.missingVars,
      });
    }

    let medusaCustomerId: string | undefined;
    if (token && ownerUid !== 'guest') {
      try {
        const synced = await syncMedusaCustomerIdentity(config, token, {});
        medusaCustomerId = synced.customer.id || undefined;
      } catch {
        // Non-fatal: proceed with owner_uid binding if customer registry is temporarily unavailable
      }
    }

    const shippingConfig = await loadShippingConfigFromDb(options.db);

    try {
      const cart = await prepareMedusaBookstoreCart(config, {
        ownerUid,
        email: ownerEmail,
        medusaCustomerId,
        ...(ownerUid !== 'guest' && guestCartId ? { guestCartId } : {}),
        ...(promoCode ? { promoCode } : {}),
        ...(shippingAddress ? { shippingAddress } : {}),
        shippingConfig,
        items: validatedItems,
      });
      return res.status(200).json(cart);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.medusaType || 'bookstore_cart_failed',
        });
      }
      return res.status(503).json({
        error: 'Unable to prepare Bookstore cart right now.',
        code: 'bookstore_cart_failed',
      });
    }
  }));

  // Apply or remove a promotion code on an owner-verified Bookstore cart
  router.post('/bookstore/cart/:cartId/promotions', asyncRoute(async (req, res) => {
    const cartId = sanitizeString(req.params.cartId, 120);
    if (!isValidCartId(cartId)) {
      return res.status(400).json({ error: 'Invalid cart identifier.', code: 'INVALID_INPUT' });
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const code = sanitizeString(body.code, 40).toUpperCase();
    if (!PROMO_CODE_PATTERN.test(code)) {
      return res.status(400).json({ error: 'Enter a valid promotion code.', code: 'INVALID_PROMO_CODE' });
    }
    const token = extractBearerToken(req);
    let ownerUid = 'guest';
    if (token) {
      const caller = await verifyToken(token);
      if (!caller?.uid) return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
      ownerUid = caller.uid;
    }
    try {
      const cart = await applyMedusaBookstoreCartPromo(loadMedusaStoreConfig(), cartId, code, ownerUid);
      return res.status(200).json(cart);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.medusaType || 'promo_failed' });
      }
      return res.status(503).json({ error: 'Unable to apply promo code right now.', code: 'promo_failed' });
    }
  }));

  router.delete('/bookstore/cart/:cartId/promotions/:code', asyncRoute(async (req, res) => {
    const cartId = sanitizeString(req.params.cartId, 120);
    const code = sanitizeString(req.params.code, 40).toUpperCase();
    if (!isValidCartId(cartId) || !PROMO_CODE_PATTERN.test(code)) {
      return res.status(400).json({ error: 'Invalid cart or promotion code.', code: 'INVALID_INPUT' });
    }
    const token = extractBearerToken(req);
    let ownerUid = 'guest';
    if (token) {
      const caller = await verifyToken(token);
      if (!caller?.uid) return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
      ownerUid = caller.uid;
    }
    try {
      const cart = await removeMedusaBookstoreCartPromo(loadMedusaStoreConfig(), cartId, code, ownerUid);
      return res.status(200).json(cart);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.medusaType || 'promo_failed' });
      }
      return res.status(503).json({ error: 'Unable to remove promo code right now.', code: 'promo_failed' });
    }
  }));

  // Server-side shipping & PIN serviceability calculator (handles eBooks, retail books, and author copies separately)
  router.post('/bookstore/shipping-quote', asyncRoute(async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if ('shippingInr' in body || 'total' in body || 'taxTotal' in body) {
      return res.status(400).json({
        error: 'Client-supplied shipping or total overrides are not accepted.',
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({
        error: 'Provide between 1 and 50 items to calculate shipping.',
        code: 'INVALID_INPUT',
      });
    }

    const subtotalInr = Number(body.subtotalInr ?? 0);
    if (!Number.isFinite(subtotalInr) || subtotalInr < 0 || subtotalInr > 10_000_000) {
      return res.status(400).json({ error: 'Invalid subtotalInr value.', code: 'INVALID_INPUT' });
    }

    const items: ShippingQuoteItemInput[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') {
        return res.status(400).json({ error: 'Invalid shipping item.', code: 'INVALID_INPUT' });
      }
      const entry = raw as Record<string, unknown>;
      const fmt = sanitizeString(entry.format, 20).toLowerCase();
      const format: 'paperback' | 'hardcover' | 'ebook' =
        fmt === 'ebook' ? 'ebook' : fmt === 'hardcover' ? 'hardcover' : 'paperback';
      const qty = Number(entry.quantity ?? 1);
      if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
        return res.status(400).json({ error: 'Item quantity must be between 1 and 200.', code: 'INVALID_INPUT' });
      }
      const weightGrams =
        typeof entry.weightGrams === 'number' &&
        Number.isFinite(entry.weightGrams) &&
        entry.weightGrams >= 0 &&
        entry.weightGrams <= 20_000
          ? Math.round(entry.weightGrams)
          : undefined;
      items.push({
        format,
        quantity: qty,
        ...(weightGrams !== undefined ? { weightGrams } : {}),
        ...(entry.isAuthorCopy === true ? { isAuthorCopy: true } : {}),
      });
    }

    const pincode = sanitizeString(body.pincode, 10);
    const shippingConfig = await loadShippingConfigFromDb(options.db);
    const quote = calculateShippingQuote({
      pincode,
      subtotalInr,
      items,
      config: shippingConfig,
    });

    return res.status(200).json({
      quote,
      dispatch: {
        originWarehouseName: shippingConfig.dispatch.originWarehouseName,
        handlingHours: shippingConfig.dispatch.handlingHours,
        cutoffTimeIst: shippingConfig.dispatch.cutoffTimeIst,
      },
    });
  }));

  // Helper to load all customer-owned orders (Medusa + Firestore commerce_orders overlay + in-memory test store)
  async function loadCustomerOwnedOrders(
    ownerUid: string,
    firebaseBearerToken: string,
  ): Promise<CommerceOrderRecord[]> {
    const byId = new Map<string, CommerceOrderRecord>();

    // 1. Live Medusa customer orders (when configured & reachable)
    const config = loadMedusaStoreConfig();
    if (evaluateMedusaStoreConfig(config).configured) {
      const medusaOrders = await fetchCustomerMedusaOrders(config, firebaseBearerToken, ownerUid);
      for (const order of medusaOrders) {
        if (order.id) byId.set(order.id, order);
      }
    }

    // 2. Firestore commerce_orders strictly scoped to ownerUid
    if (options.db) {
      try {
        const snap = await options.db
          .collection('commerce_orders')
          .where('ownerUid', '==', ownerUid)
          .limit(100)
          .get();
        for (const docSnap of snap.docs) {
          const data = docSnap.data() as CommerceOrderRecord;
          if (data && data.ownerUid === ownerUid) {
            const existing = byId.get(docSnap.id);
            byId.set(docSnap.id, existing ? { ...existing, ...data, id: docSnap.id } : { ...data, id: docSnap.id });
          }
        }
      } catch {
        // Non-fatal if Firestore overlay collection does not exist yet
      }
    }

    // 3. In-memory test overlay scoped strictly to ownerUid
    for (const [id, rec] of commerceOrdersMemory.entries()) {
      if (rec.ownerUid === ownerUid) {
        byId.set(id, { ...rec, id });
      }
    }

    return Array.from(byId.values())
      .map((order) => ({
        ...order,
        // Never leak private file URLs or grant issued status before verified payment
        digitalEntitlements: (order.digitalEntitlements || []).map((ent) => {
          const eligible = evaluateDigitalEntitlementEligibility(order);
          return {
            ...ent,
            status: !eligible
              ? ent.status === 'revoked'
                ? 'revoked'
                : 'locked'
              : ent.status,
            accessCodeRef: eligible && ent.status === 'issued' ? ent.accessCodeRef : undefined,
          };
        }),
      }))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  // M05: Authenticated customer orders (separate payment & fulfilment statuses, tracking, cancel/return eligibility)
  router.get('/orders', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    }

    const orders = await loadCustomerOwnedOrders(caller.uid, token);
    return res.status(200).json({
      orders: orders.map((order) => ({
        ...order,
        canRequestCancel: canCustomerRequestCancel(order),
        canRequestReturn: canCustomerRequestReturn(order),
      })),
    });
  }));

  // M05: Customer-initiated cancellation or return request (strict ownership + eligibility enforcement)
  router.post('/orders/:orderId/request', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    }

    const orderId = sanitizeString(req.params.orderId, 120);
    if (!SAFE_RECORD_ID_PATTERN.test(orderId)) {
      return res.status(400).json({ error: 'Invalid order identifier.', code: 'INVALID_INPUT' });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const type = body.type === 'cancel' || body.type === 'return' ? body.type : null;
    const reason = sanitizeString(body.reason, 400);
    if (!type || reason.length < 5) {
      return res.status(400).json({
        error: 'Provide a valid request type ("cancel" or "return") and a reason (at least 5 characters).',
        code: 'INVALID_INPUT',
      });
    }

    const ownedOrders = await loadCustomerOwnedOrders(caller.uid, token);
    const target = ownedOrders.find((o) => o.id === orderId);
    if (!target) {
      return res.status(404).json({ error: 'Order not found.', code: 'ORDER_NOT_FOUND' });
    }

    if (type === 'cancel' && !canCustomerRequestCancel(target)) {
      return res.status(409).json({
        error: 'This order is not eligible for cancellation or already has an open request.',
        code: 'REQUEST_NOT_ELIGIBLE',
      });
    }
    if (type === 'return' && !canCustomerRequestReturn(target)) {
      return res.status(409).json({
        error: 'Only delivered physical orders without an existing request are eligible for return.',
        code: 'REQUEST_NOT_ELIGIBLE',
      });
    }

    const now = new Date().toISOString();
    const updated: CommerceOrderRecord = {
      ...target,
      customerRequest: {
        type,
        reason,
        status: 'requested',
        requestedByUid: caller.uid,
        requestedAt: now,
      },
      shipmentUpdates: [
        ...(target.shipmentUpdates || []),
        {
          status: target.fulfilmentStatus,
          note: `Customer requested ${type}: ${reason}`,
          actor: caller.email || caller.uid,
          timestamp: now,
        },
      ],
      updatedAt: now,
    };

    if (options.db) {
      await options.db.doc(`commerce_orders/${orderId}`).set(updated, { merge: true });
    } else {
      commerceOrdersMemory.set(orderId, updated);
    }

    return res.status(200).json({
      order: {
        ...updated,
        canRequestCancel: false,
        canRequestReturn: false,
      },
    });
  }));

  // M05: Verified digital eBook entitlements (strictly gated on verified paid orders; never exposes private storage URLs)
  router.get('/digital-entitlements', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
    }

    const ownedOrders = await loadCustomerOwnedOrders(caller.uid, token);
    const entitlements = ownedOrders.flatMap((order) => {
      if (!evaluateDigitalEntitlementEligibility(order)) return [];
      return (order.digitalEntitlements || []).filter(
        (ent) => ent.status === 'issued' || ent.status === 'eligible',
      );
    });

    return res.status(200).json({ entitlements });
  }));

  // Publishing cart creation and promotion mutation must pass through the
  // owner-authenticated purchase-intent API, which rebinds the terms hash.
  const retireLegacyCartMutation: express.RequestHandler = (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) return res.status(400).json({error:tampering,code:'PRICE_MANIPULATION_DETECTED'});
    return res.status(409).json({error:'Use the authenticated purchase intent to manage your cart.',code:'PURCHASE_INTENT_REQUIRED'});
  };
  router.post('/carts', retireLegacyCartMutation);
  router.post('/carts/:cartId/promotions', retireLegacyCartMutation);
  router.delete('/carts/:cartId/promotions/:code', retireLegacyCartMutation);

  // Read only the currently bound cart of the authenticated intent owner.
  router.get('/carts/:cartId', asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) return res.status(401).json({error:'Authentication required.',code:'UNAUTHENTICATED'});
    const cartId = sanitizeString(req.params.cartId,120);
    if (!isValidCartId(cartId)) return res.status(400).json({error:'Invalid cart identifier.'});
    const intent = await intentStore.getByCartId(cartId);
    if (!intent || intent.cart.cartId !== cartId || intent.ownerUid !== caller.uid) {
      return res.status(404).json({error:'Cart not found.',code:'CART_NOT_FOUND'});
    }
    // Return the server-held snapshot, not unverified provider metadata or PII.
    return res.status(200).json(intent.cart);
  }));

  // Completes a Medusa Store cart into a confirmed Medusa Order (strictly gated by executed agreement)
  router.post('/carts/:cartId/complete', asyncRoute(async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const tamperingError = detectClientPriceOrGateTampering(body);
    if (tamperingError) {
      return res.status(400).json({
        error: tamperingError,
        code: 'PRICE_MANIPULATION_DETECTED',
      });
    }

    const cartId = sanitizeString(req.params.cartId, 120);
    if (!isValidCartId(cartId)) {
      return res.status(400).json({ error: 'Invalid cart identifier.' });
    }

    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    const intentRef = sanitizeString(body.intentRef, 64);
    const agreementId = sanitizeString(body.agreementId, 96);

    const { gate, record } = await intentStore.assertPayableGate({
      callerUid: caller?.uid ?? null,
      intentRef: intentRef || undefined,
      agreementId: agreementId || undefined,
      medusaCartId: cartId,
    });
    if (!gate.allowed) {
      return res.status(gate.statusCode).json({
        error: gate.message,
        code: gate.code,
        requiresResigning: gate.requiresResigning,
      });
    }

    // Phase 04 non-negotiable gate: direct Medusa cart completion is blocked until a server-verified paid order exists
    const verifiedPaidOrder = options.db && record ? await new PaymentLedger(options.db).linkedOrder(record.intentRef) : orderStore.getPaidOrderByMedusaCartId(cartId);
    if (!verifiedPaidOrder || verifiedPaidOrder.status !== 'paid' || verifiedPaidOrder.userId !== caller?.uid) {
      return res.status(402).json({
        error:
          'Direct Medusa cart completion is blocked until payment is verified server-side with Zoho Payments.',
        code: 'PAYMENT_NOT_VERIFIED',
      });
    }

    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        error: 'Medusa Store API is not configured on the server.',
        code: 'MEDUSA_CONFIG_INCOMPLETE',
        missingVars: status.missingVars,
      });
    }

    if (options.db) {
      const saved=await orderStore.runExactlyOnceDownstreamSync(verifiedPaidOrder,options.db);
      return res.status(saved.medusaOrderId ? 200 : 202).json({orderId:saved.medusaOrderId,status:saved.downstreamSync.medusaOrder.status});
    }
    const rawEmail = sanitizeString(
      body.email ??
        (body.customer && typeof body.customer === 'object'
          ? (body.customer as Record<string, unknown>).email
          : ''),
      254,
    );
    if (!isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'A valid author email address is required to complete the order.' });
    }

    const providerId = sanitizeString(body.providerId, 80);
    if (providerId && !SAFE_ID_PATTERN.test(providerId)) {
      return res.status(400).json({ error: 'Invalid payment provider identifier.' });
    }

    const applicationId = sanitizeString(body.applicationId, 64);
    const metadata = buildCustomerMetadata(body.customer, applicationId);

    try {
      const receipt = await completeMedusaPlanCart(config, cartId, {
        email: rawEmail,
        metadata,
        providerId: providerId || undefined,
      });
      return res.status(201).json(receipt);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.medusaType || 'medusa_checkout_error',
        });
      }
      return res.status(502).json({
        error: 'Could not complete your publishing plan order with Medusa Store.',
      });
    }
  }));

  return router;
}
