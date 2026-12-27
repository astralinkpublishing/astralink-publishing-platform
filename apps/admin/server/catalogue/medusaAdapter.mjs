// M03.3 — Medusa Commerce Integration Adapter & Isolated HTTP Test Harness
// Medusa.js is the single authority for commerce products, editions/variants,
// authoritative INR pricing (integer paise), SKU/ISBN binding, and inventory.

import http from 'node:http';
import {
  EDITION_FORMATS,
  isNonBookstoreProduct,
  isStaticDemoRecord,
  isValidId,
  isValidIsbn13,
  isValidSku,
  normalizeIsbn13,
} from './contract.mjs';

const MAX_MEDUSA_RESPONSE_BYTES = 262144;

export class MedusaIntegrationError extends Error {
  constructor(code, message, httpStatus = 502, details = null) {
    super(message);
    this.name = 'MedusaIntegrationError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

function isPrivateOrMetadataIp(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '::1' || lower === '[::1]' || lower === '0.0.0.0') {
    return { isLoopback: true, isPrivate: true };
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!m) return { isLoopback: false, isPrivate: lower.endsWith('.internal') || lower.endsWith('.local') };
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 127) return { isLoopback: true, isPrivate: true };
  if (a === 169 && b === 254) return { isLoopback: false, isPrivate: true }; // cloud metadata
  if (a === 10 || a === 0) return { isLoopback: false, isPrivate: true };
  if (a === 172 && b >= 16 && b <= 31) return { isLoopback: false, isPrivate: true };
  if (a === 192 && b === 168) return { isLoopback: false, isPrivate: true };
  return { isLoopback: false, isPrivate: false };
}

export function validateMedusaBaseUrl(baseUrl, { allowLoopback = false } = {}) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    throw new MedusaIntegrationError('invalid_config', 'Medusa base URL is required.', 500);
  }
  let parsed;
  try {
    parsed = new URL(baseUrl.trim());
  } catch {
    throw new MedusaIntegrationError('invalid_config', 'Medusa base URL is malformed.', 500);
  }
  if (parsed.username || parsed.password) {
    throw new MedusaIntegrationError('invalid_config', 'Medusa base URL must not contain embedded credentials.', 500);
  }
  const ipCheck = isPrivateOrMetadataIp(parsed.hostname);
  if (allowLoopback && parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1' && parsed.port) {
    return parsed.origin;
  }
  if (parsed.protocol !== 'https:' || ipCheck.isPrivate || ipCheck.isLoopback) {
    throw new MedusaIntegrationError(
      'invalid_config',
      'Medusa base URL must be a public HTTPS origin (loopback allowed only in isolated test mode).',
      500,
    );
  }
  return parsed.origin;
}

function extractFormatFromVariant(variant) {
  const fromMeta = String(variant?.metadata?.format ?? '').trim().toLowerCase();
  if (EDITION_FORMATS.includes(fromMeta)) return fromMeta;

  if (Array.isArray(variant?.options)) {
    for (const opt of variant.options) {
      const val = String(opt?.value ?? '').trim().toLowerCase();
      if (EDITION_FORMATS.includes(val)) return val;
    }
  }
  const titleLower = String(variant?.title ?? '').trim().toLowerCase();
  if (EDITION_FORMATS.includes(titleLower)) return titleLower;
  return null;
}

function extractAuthoritativeInrPricing(variant, { amountIsMajorUnits = false } = {}) {
  const multiplier = amountIsMajorUnits ? 100 : 1;
  let priceMinor = null;
  let mrpMinor = null;

  // Prefer Medusa v2 calculated_price when region currency is INR
  const calc = variant?.calculated_price;
  if (calc && String(calc.currency_code ?? '').toLowerCase() === 'inr') {
    const rawSale = calc.calculated_amount;
    const rawOrig = calc.original_amount ?? rawSale;
    if (typeof rawSale === 'number' && Number.isFinite(rawSale) && rawSale > 0) {
      priceMinor = Math.round(rawSale * multiplier);
      mrpMinor =
        typeof rawOrig === 'number' && Number.isFinite(rawOrig) && rawOrig >= rawSale
          ? Math.round(rawOrig * multiplier)
          : priceMinor;
    }
  }

  // Fallback to explicit INR price entry in variant.prices
  if (priceMinor === null && Array.isArray(variant?.prices)) {
    const inrPrice = variant.prices.find((p) => String(p?.currency_code ?? '').toLowerCase() === 'inr');
    if (inrPrice && typeof inrPrice.amount === 'number' && Number.isFinite(inrPrice.amount) && inrPrice.amount > 0) {
      priceMinor = Math.round(inrPrice.amount * multiplier);
      const rawMrp = variant?.metadata?.mrp_minor ?? variant?.metadata?.mrpMinor;
      mrpMinor =
        Number.isSafeInteger(rawMrp) && rawMrp >= priceMinor
          ? rawMrp
          : priceMinor;
    }
  }

  if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0) {
    throw new MedusaIntegrationError(
      'missing_inr_price',
      `Medusa variant "${variant?.id ?? 'unknown'}" does not have a valid authoritative INR price.`,
      422,
    );
  }

  const explicitMrp = variant?.metadata?.mrp_minor ?? variant?.metadata?.mrpMinor;
  if (Number.isSafeInteger(explicitMrp) && explicitMrp >= priceMinor) {
    mrpMinor = explicitMrp;
  }

  return {
    currency: 'INR',
    priceMinor,
    mrpMinor: mrpMinor >= priceMinor ? mrpMinor : priceMinor,
  };
}

export function normalizeMedusaEditionVariant(
  product,
  variant,
  {
    expectedBookId,
    expectedEditionId,
    expectedProjectId,
    expectedFormat,
    expectedIsbn13,
    allowSyntheticRecords = false,
    amountIsMajorUnits = false,
  },
) {
  if (!product || typeof product !== 'object' || !variant || typeof variant !== 'object') {
    throw new MedusaIntegrationError('invalid_medusa_payload', 'Medusa product and variant objects are required.', 502);
  }
  if (!isValidId(product.id) || !isValidId(variant.id)) {
    throw new MedusaIntegrationError('invalid_medusa_id', 'Medusa product.id and variant.id must be valid identifiers.', 422);
  }

  // Strictly separate publishing plans / service packages from bookstore products
  const planCheck = isNonBookstoreProduct({
    productClass: product.metadata?.product_class ?? product.metadata?.productClass ?? product.type?.value,
    sku: variant.sku,
    handle: product.handle,
    tags: product.tags,
    metadata: { ...(product.metadata ?? {}), ...(variant.metadata ?? {}) },
  });
  if (planCheck) {
    throw new MedusaIntegrationError(
      'publishing_plan_rejected',
      `Medusa product "${product.id}" / SKU "${variant.sku ?? ''}" is classified as a publishing plan or service and cannot enter the Bookstore Catalogue.`,
      422,
    );
  }

  // Prevent static demo products from becoming live catalogue records
  if (
    !allowSyntheticRecords &&
    isStaticDemoRecord({
      id: product.id,
      handle: product.handle,
      metadata: { ...(product.metadata ?? {}), ...(variant.metadata ?? {}) },
    })
  ) {
    throw new MedusaIntegrationError(
      'static_demo_rejected',
      `Medusa product "${product.id}" is flagged as static/demo and cannot become a live catalogue record.`,
      422,
    );
  }

  const sku = typeof variant.sku === 'string' ? variant.sku.trim().toUpperCase() : '';
  if (!isValidSku(sku)) {
    throw new MedusaIntegrationError('invalid_sku', `Medusa variant "${variant.id}" has an invalid or missing SKU.`, 422);
  }

  const format = extractFormatFromVariant(variant);
  if (!format || !EDITION_FORMATS.includes(format)) {
    throw new MedusaIntegrationError(
      'invalid_format',
      `Medusa variant "${variant.id}" must declare a valid edition format (paperback, hardcover, or ebook).`,
      422,
    );
  }
  if (expectedFormat && format !== expectedFormat) {
    throw new MedusaIntegrationError(
      'format_mismatch',
      `Medusa variant format "${format}" does not match expected edition format "${expectedFormat}".`,
      409,
    );
  }

  const rawIsbn = variant.metadata?.isbn13 ?? variant.metadata?.isbn ?? variant.barcode ?? '';
  const isbn13 = normalizeIsbn13(String(rawIsbn));
  if (!isValidIsbn13(isbn13)) {
    throw new MedusaIntegrationError(
      'invalid_isbn',
      `Medusa variant "${variant.id}" is missing a valid checksummed ISBN-13.`,
      422,
    );
  }
  if (expectedIsbn13 && isbn13 !== normalizeIsbn13(expectedIsbn13)) {
    throw new MedusaIntegrationError(
      'isbn_mismatch',
      `Medusa variant ISBN-13 "${isbn13}" does not match expected edition ISBN-13.`,
      409,
    );
  }

  const pricing = extractAuthoritativeInrPricing(variant, { amountIsMajorUnits });

  const manageInventory = format === 'ebook' ? false : variant.manage_inventory !== false;
  const allowBackorder = Boolean(variant.allow_backorder);
  const rawQty = variant.inventory_quantity;
  const inventoryQuantity =
    format === 'ebook'
      ? null
      : Number.isSafeInteger(rawQty) && rawQty >= 0
        ? rawQty
        : 0;

  const productPublished = product.status === undefined || product.status === 'published';

  return {
    bookId: expectedBookId,
    editionId: expectedEditionId,
    projectId: expectedProjectId,
    format,
    isbn13,
    sku,
    medusaProductId: product.id,
    medusaVariantId: variant.id,
    medusaHandle: product.handle ?? null,
    productClass: 'bookstore_edition',
    currency: pricing.currency,
    priceMinor: pricing.priceMinor,
    mrpMinor: pricing.mrpMinor,
    manageInventory,
    allowBackorder,
    inventoryQuantity,
    active: productPublished,
  };
}

async function readBoundedJson(response) {
  const ct = response.headers.get('content-type') ?? '';
  if (!ct.toLowerCase().includes('application/json')) {
    throw new MedusaIntegrationError('invalid_medusa_response', 'Medusa returned a non-JSON response.', 502);
  }
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > MAX_MEDUSA_RESPONSE_BYTES) {
    throw new MedusaIntegrationError('response_too_large', 'Medusa response exceeds 256 KiB limit.', 502);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    throw new MedusaIntegrationError('invalid_medusa_response', 'Missing response body from Medusa.', 502);
  }
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_MEDUSA_RESPONSE_BYTES) {
        throw new MedusaIntegrationError('response_too_large', 'Medusa response exceeds 256 KiB limit.', 502);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new MedusaIntegrationError('invalid_medusa_response', 'Medusa returned malformed JSON.', 502);
  }
}

export function createMedusaCatalogueAdapter({
  baseUrl,
  publishableApiKey = '',
  adminApiToken = '',
  regionId = '',
  allowLoopback = false,
  allowSyntheticRecords = false,
  amountIsMajorUnits = false,
  timeoutMs = 8000,
  fetchImpl = fetch,
}) {
  const origin = validateMedusaBaseUrl(baseUrl, { allowLoopback });

  async function fetchProduct(productId) {
    if (!isValidId(productId)) {
      throw new MedusaIntegrationError('invalid_medusa_id', 'Invalid Medusa productId.', 400);
    }
    const useAdmin = Boolean(adminApiToken);
    const path = useAdmin
      ? `/admin/products/${encodeURIComponent(productId)}`
      : `/store/products/${encodeURIComponent(productId)}${regionId ? `?region_id=${encodeURIComponent(regionId)}` : ''}`;

    const headers = { Accept: 'application/json' };
    if (useAdmin) {
      headers.Authorization = `Bearer ${adminApiToken}`;
    } else if (publishableApiKey) {
      headers['x-publishable-api-key'] = publishableApiKey;
    }

    let response;
    try {
      response = await fetchImpl(origin + path, {
        method: 'GET',
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new MedusaIntegrationError('medusa_unreachable', 'Medusa commerce service is unreachable or timed out.', 503);
    }

    if (response.status === 404) {
      throw new MedusaIntegrationError('medusa_product_not_found', `Medusa product "${productId}" not found.`, 404);
    }
    if (response.status === 401 || response.status === 403) {
      throw new MedusaIntegrationError('medusa_auth_failed', 'Medusa API authentication failed.', 502);
    }
    if (!response.ok) {
      throw new MedusaIntegrationError('medusa_upstream_error', `Medusa returned HTTP ${response.status}.`, 502);
    }

    const payload = await readBoundedJson(response);
    const product = payload?.product;
    if (!product || typeof product !== 'object') {
      throw new MedusaIntegrationError('invalid_medusa_payload', 'Medusa response missing product envelope.', 502);
    }
    return product;
  }

  async function fetchAndNormalizeEdition({
    medusaProductId,
    medusaVariantId,
    expectedBookId,
    expectedEditionId,
    expectedProjectId,
    expectedFormat,
    expectedIsbn13,
  }) {
    const product = await fetchProduct(medusaProductId);
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const variant = variants.find((v) => v?.id === medusaVariantId);
    if (!variant) {
      throw new MedusaIntegrationError(
        'medusa_variant_not_found',
        `Medusa variant "${medusaVariantId}" not found on product "${medusaProductId}".`,
        404,
      );
    }
    return normalizeMedusaEditionVariant(product, variant, {
      expectedBookId,
      expectedEditionId,
      expectedProjectId,
      expectedFormat,
      expectedIsbn13,
      allowSyntheticRecords,
      amountIsMajorUnits,
    });
  }

  return {
    origin,
    fetchProduct,
    fetchAndNormalizeEdition,
  };
}

// Isolated local Medusa v2-compatible HTTP server harness strictly bound to 127.0.0.1.
// Used solely for deterministic integration testing (never production).
export async function createIsolatedMedusaTestServer({
  products = [],
  requiredPublishableKey = 'pk_isolated_test',
  simulateDelayMs = 0,
  simulateErrorStatus = null,
} = {}) {
  const byId = new Map(products.map((p) => [p.id, structuredClone(p)]));

  const server = http.createServer(async (req, res) => {
    if (simulateDelayMs > 0) {
      await new Promise((r) => setTimeout(r, simulateDelayMs));
    }
    if (simulateErrorStatus) {
      res.writeHead(simulateErrorStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Simulated Medusa failure' }));
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const isStore = url.pathname.startsWith('/store/products/');
    const isAdmin = url.pathname.startsWith('/admin/products/');
    if (!isStore && !isAdmin) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not found' }));
      return;
    }
    if (isStore && requiredPublishableKey && req.headers['x-publishable-api-key'] !== requiredPublishableKey) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Publishable key required' }));
      return;
    }

    const productId = decodeURIComponent(url.pathname.split('/').pop() ?? '');
    const product = byId.get(productId);
    if (!product) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Product not found' }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ product }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    updateProduct(product) {
      byId.set(product.id, structuredClone(product));
    },
    close() {
      return new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    },
  };
}
