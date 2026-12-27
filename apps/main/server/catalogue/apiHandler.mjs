// M03.4 — Central Catalogue API (/api/bookstore/v1/catalogue) & M03.6 Admin Management Foundation Routes
// Provides versioned, allowlisted, cached, size-capped public catalogue endpoints and
// authenticated server-only Admin management endpoints.

import {
  CATALOGUE_API_VERSION,
  CATALOGUE_SCHEMA_VERSION,
  CatalogueContractError,
  DEFAULT_CATALOGUE_PAGE_SIZE,
  EDITION_FORMATS,
  MAX_CATALOGUE_PAGE_SIZE,
  MAX_CATALOGUE_RESPONSE_BYTES,
  assertNoPrivateFields,
  computeDigest,
  isValidId,
  isValidSlug,
} from './contract.mjs';
import { CatalogueServiceError } from './repository.mjs';
import { MedusaIntegrationError } from './medusaAdapter.mjs';

const MAX_REQUEST_BODY_BYTES = 131072; // 128 KiB
const VALID_SORTS = new Set(['featured', 'newest', 'title_asc', 'price_asc', 'price_desc']);

function encodeCursor(offset) {
  return Buffer.from(JSON.stringify({ o: offset }), 'utf8').toString('base64url');
}

function decodeCursor(raw) {
  if (!raw) return 0;
  if (typeof raw !== 'string' || raw.length > 256) {
    throw new CatalogueServiceError('invalid_cursor', 'Invalid pagination cursor.', 400);
  }
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || !Number.isSafeInteger(parsed.o) || parsed.o < 0) {
      throw new Error('bad cursor');
    }
    return parsed.o;
  } catch {
    throw new CatalogueServiceError('invalid_cursor', 'Invalid pagination cursor.', 400);
  }
}

function parseLimit(raw) {
  if (raw === null || raw === '') return DEFAULT_CATALOGUE_PAGE_SIZE;
  if (!/^\d{1,3}$/.test(raw)) {
    throw new CatalogueServiceError('invalid_limit', 'limit must be an integer between 1 and 50.', 400);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_CATALOGUE_PAGE_SIZE) {
    throw new CatalogueServiceError('invalid_limit', `limit must be between 1 and ${MAX_CATALOGUE_PAGE_SIZE}.`, 400);
  }
  return n;
}

function parseBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') return '';
  const m = /^Bearer\s+(\S+)$/.exec(header.trim());
  return m ? m[1] : '';
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.byteLength;
      if (size > MAX_REQUEST_BODY_BYTES) {
        reject(new CatalogueServiceError('payload_too_large', 'Request body exceeds 128 KiB limit.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new CatalogueServiceError('invalid_json', 'JSON object body is required.', 400));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new CatalogueServiceError('invalid_json', 'Malformed JSON body.', 400));
      }
    });
    req.on('error', () => {
      reject(new CatalogueServiceError('invalid_request', 'Unable to read request body.', 400));
    });
  });
}

function lowestPriceMinor(book) {
  if (!Array.isArray(book.editions) || book.editions.length === 0) return Number.MAX_SAFE_INTEGER;
  return Math.min(...book.editions.map((e) => e.priceMinor));
}

function sortBooks(books, sort) {
  const copy = [...books];
  copy.sort((a, b) => {
    if (sort === 'title_asc') return a.title.localeCompare(b.title);
    if (sort === 'price_asc') return lowestPriceMinor(a) - lowestPriceMinor(b) || a.title.localeCompare(b.title);
    if (sort === 'price_desc') return lowestPriceMinor(b) - lowestPriceMinor(a) || a.title.localeCompare(b.title);
    if (sort === 'newest') {
      const da = a.publicationDate ?? a.publishedAt ?? '';
      const db = b.publicationDate ?? b.publishedAt ?? '';
      return db.localeCompare(da) || a.title.localeCompare(b.title);
    }
    // default 'featured'
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    return a.title.localeCompare(b.title);
  });
  return copy;
}

function setSecurityHeaders(res, { origin, allowedOrigins, allowPublicCache, etag }) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding, Origin');

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-None-Match');
  }

  if (allowPublicCache) {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    if (etag) res.setHeader('ETag', etag);
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
}

export function createCatalogueApiHandler({
  repository,
  medusaAdapter = null,
  allowedPublicOrigins = [],
  allowedAdminOrigins = [],
  maxResponseBytes = MAX_CATALOGUE_RESPONSE_BYTES,
  clock = () => new Date(),
}) {
  function sendPublicJson(req, res, statusCode, payload, { etag, cacheable = true } = {}) {
    // Hard fail-closed guarantee: verify zero private fields before serialization
    assertNoPrivateFields(payload);

    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
    const body = JSON.stringify(payload);
    const bytes = Buffer.byteLength(body, 'utf8');
    if (bytes > maxResponseBytes) {
      setSecurityHeaders(res, { origin, allowedOrigins: allowedPublicOrigins, allowPublicCache: false });
      res.statusCode = 413;
      res.end(
        JSON.stringify({
          apiVersion: CATALOGUE_API_VERSION,
          error: {
            code: 'response_size_exceeded',
            message: 'Response exceeded maximum payload limit. Narrow your filter or reduce limit.',
          },
        }),
      );
      return;
    }

    if (cacheable && etag && req.headers?.['if-none-match'] === etag) {
      setSecurityHeaders(res, { origin, allowedOrigins: allowedPublicOrigins, allowPublicCache: true, etag });
      res.statusCode = 304;
      res.end();
      return;
    }

    setSecurityHeaders(res, { origin, allowedOrigins: allowedPublicOrigins, allowPublicCache: cacheable, etag });
    res.statusCode = statusCode;
    res.end(body);
  }

  function sendAdminJson(req, res, statusCode, payload) {
    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
    setSecurityHeaders(res, { origin, allowedOrigins: allowedAdminOrigins, allowPublicCache: false });
    res.statusCode = statusCode;
    res.end(JSON.stringify(payload));
  }

  function sendError(req, res, err, isAdminRoute) {
    const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
    const allowed = isAdminRoute ? allowedAdminOrigins : allowedPublicOrigins;
    setSecurityHeaders(res, { origin, allowedOrigins: allowed, allowPublicCache: false });

    if (err instanceof CatalogueServiceError) {
      res.statusCode = err.httpStatus;
      res.end(JSON.stringify({ apiVersion: CATALOGUE_API_VERSION, error: { code: err.code, message: err.message } }));
      return;
    }
    if (err instanceof MedusaIntegrationError) {
      res.statusCode = err.httpStatus;
      res.end(JSON.stringify({ apiVersion: CATALOGUE_API_VERSION, error: { code: err.code, message: err.message } }));
      return;
    }
    if (err instanceof CatalogueContractError) {
      const status = err.code === 'private_field_leak' ? 500 : 400;
      res.statusCode = status;
      res.end(
        JSON.stringify({
          apiVersion: CATALOGUE_API_VERSION,
          error: {
            code: err.code,
            message: status === 500 ? 'Catalogue projection blocked by privacy safeguard.' : err.message,
          },
        }),
      );
      return;
    }

    res.statusCode = 500;
    res.end(
      JSON.stringify({
        apiVersion: CATALOGUE_API_VERSION,
        error: { code: 'internal_error', message: 'Internal catalogue service error.' },
      }),
    );
  }

  return async function handleRequest(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method ?? 'GET').toUpperCase();
    const isAdminRoute = pathname.startsWith('/api/admin/v1/catalogue');
    const isPublicRoute = pathname.startsWith('/api/bookstore/v1/catalogue');

    if (method === 'OPTIONS' && (isPublicRoute || isAdminRoute)) {
      const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : '';
      setSecurityHeaders(res, {
        origin,
        allowedOrigins: isAdminRoute ? allowedAdminOrigins : allowedPublicOrigins,
        allowPublicCache: false,
      });
      res.statusCode = 204;
      res.end();
      return;
    }

    try {
      // =====================================================================
      // PUBLIC CENTRAL CATALOGUE API (M03.4)
      // =====================================================================
      if (isPublicRoute) {
        if (method !== 'GET') {
          throw new CatalogueServiceError('method_not_allowed', 'Only GET is allowed on public catalogue endpoints.', 405);
        }

        // GET /api/bookstore/v1/catalogue
        if (pathname === '/api/bookstore/v1/catalogue') {
          const category = url.searchParams.get('category')?.trim() ?? '';
          const collection = url.searchParams.get('collection')?.trim() ?? '';
          const authorId = url.searchParams.get('authorId')?.trim() ?? '';
          const format = url.searchParams.get('format')?.trim().toLowerCase() ?? '';
          const language = url.searchParams.get('language')?.trim() ?? '';
          const featuredRaw = url.searchParams.get('featured')?.trim().toLowerCase() ?? '';
          const q = url.searchParams.get('q')?.trim() ?? '';
          const sort = url.searchParams.get('sort')?.trim() || 'featured';
          const limit = parseLimit(url.searchParams.get('limit'));
          const offset = decodeCursor(url.searchParams.get('cursor'));

          if (category && !isValidSlug(category)) {
            throw new CatalogueServiceError('invalid_filter', 'Invalid category slug.', 400);
          }
          if (collection && !isValidSlug(collection)) {
            throw new CatalogueServiceError('invalid_filter', 'Invalid collection slug.', 400);
          }
          if (authorId && !isValidId(authorId)) {
            throw new CatalogueServiceError('invalid_filter', 'Invalid authorId.', 400);
          }
          if (format && !EDITION_FORMATS.includes(format)) {
            throw new CatalogueServiceError('invalid_filter', 'Invalid edition format.', 400);
          }
          if (language.length > 60) {
            throw new CatalogueServiceError('invalid_filter', 'Language filter exceeds 60 chars.', 400);
          }
          if (featuredRaw && featuredRaw !== 'true' && featuredRaw !== 'false') {
            throw new CatalogueServiceError('invalid_filter', 'featured must be true or false.', 400);
          }
          if (q.length > 120) {
            throw new CatalogueServiceError('invalid_filter', 'Search query exceeds 120 chars.', 400);
          }
          if (!VALID_SORTS.has(sort)) {
            throw new CatalogueServiceError('invalid_filter', 'Unsupported sort parameter.', 400);
          }

          let books = await repository.readPublishedBooks();
          if (category) books = books.filter((b) => b.categories.includes(category));
          if (collection) books = books.filter((b) => b.collections.includes(collection));
          if (authorId) books = books.filter((b) => b.authorIds.includes(authorId));
          if (format) books = books.filter((b) => b.editions.some((e) => e.format === format));
          if (language) {
            const langLower = language.toLowerCase();
            books = books.filter(
              (b) =>
                b.language.toLowerCase() === langLower ||
                b.editions.some((e) => e.language.toLowerCase() === langLower),
            );
          }
          if (featuredRaw === 'true') books = books.filter((b) => b.featured === true);
          if (featuredRaw === 'false') books = books.filter((b) => b.featured === false);
          if (q) {
            const needle = q.toLowerCase();
            books = books.filter(
              (b) =>
                b.title.toLowerCase().includes(needle) ||
                (b.subtitle ?? '').toLowerCase().includes(needle) ||
                b.synopsis.toLowerCase().includes(needle) ||
                b.authors.some((a) => a.displayName.toLowerCase().includes(needle)) ||
                b.editions.some((e) => e.isbn13.includes(needle) || e.sku.toLowerCase().includes(needle)),
            );
          }

          const sorted = sortBooks(books, sort);
          const total = sorted.length;
          const pageItems = sorted.slice(offset, offset + limit);
          const hasMore = offset + pageItems.length < total;
          const nextCursor = hasMore ? encodeCursor(offset + pageItems.length) : null;
          const etag = `"cat-${computeDigest({ pageItems, total, offset, limit }).slice(0, 24)}"`;

          sendPublicJson(
            req,
            res,
            200,
            {
              apiVersion: CATALOGUE_API_VERSION,
              schemaVersion: CATALOGUE_SCHEMA_VERSION,
              generatedAt: clock().toISOString(),
              etag,
              items: pageItems,
              pagination: { limit, total, nextCursor, hasMore },
            },
            { etag, cacheable: true },
          );
          return;
        }

        // GET /api/bookstore/v1/catalogue/books/:bookIdOrSlug
        const bookMatch = /^\/api\/bookstore\/v1\/catalogue\/books\/([^/]+)$/.exec(pathname);
        if (bookMatch) {
          const key = decodeURIComponent(bookMatch[1]);
          if (!isValidId(key) && !isValidSlug(key)) {
            throw new CatalogueServiceError('invalid_identifier', 'Invalid book identifier or slug.', 400);
          }
          const books = await repository.readPublishedBooks();
          const book = books.find((b) => b.bookId === key || b.slug === key);
          if (!book) {
            throw new CatalogueServiceError('not_found', 'Published book not found.', 404);
          }
          const etag = `"book-${computeDigest(book).slice(0, 24)}"`;
          sendPublicJson(
            req,
            res,
            200,
            {
              apiVersion: CATALOGUE_API_VERSION,
              schemaVersion: CATALOGUE_SCHEMA_VERSION,
              generatedAt: clock().toISOString(),
              etag,
              data: book,
            },
            { etag, cacheable: true },
          );
          return;
        }

        // GET /api/bookstore/v1/catalogue/authors
        if (pathname === '/api/bookstore/v1/catalogue/authors') {
          const category = url.searchParams.get('category')?.trim() ?? '';
          const q = url.searchParams.get('q')?.trim() ?? '';
          const limit = parseLimit(url.searchParams.get('limit'));
          const offset = decodeCursor(url.searchParams.get('cursor'));

          if (category.length > 60 || q.length > 120) {
            throw new CatalogueServiceError('invalid_filter', 'Filter exceeds allowed length.', 400);
          }

          let authors = await repository.readPublishedAuthors();
          if (category) {
            const catLower = category.toLowerCase();
            authors = authors.filter((a) => (a.category ?? '').toLowerCase() === catLower);
          }
          if (q) {
            const needle = q.toLowerCase();
            authors = authors.filter(
              (a) =>
                a.displayName.toLowerCase().includes(needle) ||
                (a.penName ?? '').toLowerCase().includes(needle) ||
                (a.bio ?? '').toLowerCase().includes(needle) ||
                (a.featuredBookTitle ?? '').toLowerCase().includes(needle),
            );
          }

          const total = authors.length;
          const pageItems = authors.slice(offset, offset + limit);
          const hasMore = offset + pageItems.length < total;
          const nextCursor = hasMore ? encodeCursor(offset + pageItems.length) : null;
          const etag = `"auth-${computeDigest({ pageItems, total, offset, limit }).slice(0, 24)}"`;

          sendPublicJson(
            req,
            res,
            200,
            {
              apiVersion: CATALOGUE_API_VERSION,
              schemaVersion: CATALOGUE_SCHEMA_VERSION,
              generatedAt: clock().toISOString(),
              etag,
              items: pageItems,
              pagination: { limit, total, nextCursor, hasMore },
            },
            { etag, cacheable: true },
          );
          return;
        }

        // GET /api/bookstore/v1/catalogue/authors/:authorIdOrSlug
        const authorMatch = /^\/api\/bookstore\/v1\/catalogue\/authors\/([^/]+)$/.exec(pathname);
        if (authorMatch) {
          const key = decodeURIComponent(authorMatch[1]);
          if (!isValidId(key) && !isValidSlug(key)) {
            throw new CatalogueServiceError('invalid_identifier', 'Invalid author identifier or slug.', 400);
          }
          const authors = await repository.readPublishedAuthors();
          const author = authors.find((a) => a.authorId === key || a.slug === key);
          if (!author) {
            throw new CatalogueServiceError('not_found', 'Published author profile not found.', 404);
          }
          const etag = `"author-${computeDigest(author).slice(0, 24)}"`;
          sendPublicJson(
            req,
            res,
            200,
            {
              apiVersion: CATALOGUE_API_VERSION,
              schemaVersion: CATALOGUE_SCHEMA_VERSION,
              generatedAt: clock().toISOString(),
              etag,
              data: author,
            },
            { etag, cacheable: true },
          );
          return;
        }

        // GET /api/bookstore/v1/catalogue/categories
        if (pathname === '/api/bookstore/v1/catalogue/categories') {
          const items = await repository.readActiveCategories();
          const etag = `"cats-${computeDigest(items).slice(0, 24)}"`;
          sendPublicJson(
            req,
            res,
            200,
            {
              apiVersion: CATALOGUE_API_VERSION,
              schemaVersion: CATALOGUE_SCHEMA_VERSION,
              generatedAt: clock().toISOString(),
              etag,
              items,
              pagination: { limit: items.length, total: items.length, nextCursor: null, hasMore: false },
            },
            { etag, cacheable: true },
          );
          return;
        }

        // GET /api/bookstore/v1/catalogue/collections
        if (pathname === '/api/bookstore/v1/catalogue/collections') {
          const items = await repository.readActiveCollections();
          const etag = `"cols-${computeDigest(items).slice(0, 24)}"`;
          sendPublicJson(
            req,
            res,
            200,
            {
              apiVersion: CATALOGUE_API_VERSION,
              schemaVersion: CATALOGUE_SCHEMA_VERSION,
              generatedAt: clock().toISOString(),
              etag,
              items,
              pagination: { limit: items.length, total: items.length, nextCursor: null, hasMore: false },
            },
            { etag, cacheable: true },
          );
          return;
        }

        throw new CatalogueServiceError('not_found', 'Catalogue endpoint not found.', 404);
      }

      // =====================================================================
      // AUTHORIZED ADMIN MANAGEMENT FOUNDATION ROUTES (M03.6)
      // =====================================================================
      if (isAdminRoute) {
        const idToken = parseBearerToken(req);

        if (method === 'GET' && pathname === '/api/admin/v1/catalogue/capabilities') {
          const data = await repository.getCapabilities(idToken);
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data });
          return;
        }

        if (method === 'GET' && pathname === '/api/admin/v1/catalogue/books') {
          const items = await repository.adminListBooks(idToken);
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, items });
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/v1/catalogue/books') {
          const body = await readJsonBody(req);
          const book = await repository.upsertBookDraft({
            idToken,
            requestId: body.requestId,
            input: body.book,
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data: book });
          return;
        }

        const bookTransMatch = /^\/api\/admin\/v1\/catalogue\/books\/([^/]+)\/transition$/.exec(pathname);
        if (method === 'POST' && bookTransMatch) {
          const body = await readJsonBody(req);
          const result = await repository.transitionBookStatus({
            idToken,
            requestId: body.requestId,
            bookId: decodeURIComponent(bookTransMatch[1]),
            targetStatus: body.targetStatus,
            expectedDigest: body.expectedDigest,
            reason: body.reason,
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data: result });
          return;
        }

        const bookPreviewMatch = /^\/api\/admin\/v1\/catalogue\/books\/([^/]+)\/preview$/.exec(pathname);
        if (method === 'GET' && bookPreviewMatch) {
          const preview = await repository.previewBook({
            idToken,
            bookId: decodeURIComponent(bookPreviewMatch[1]),
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data: preview });
          return;
        }

        if (method === 'GET' && pathname === '/api/admin/v1/catalogue/authors') {
          const items = await repository.adminListAuthors(idToken);
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, items });
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/v1/catalogue/authors') {
          const body = await readJsonBody(req);
          const author = await repository.upsertAuthorDraft({
            idToken,
            requestId: body.requestId,
            input: body.author,
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data: author });
          return;
        }

        const authorTransMatch = /^\/api\/admin\/v1\/catalogue\/authors\/([^/]+)\/transition$/.exec(pathname);
        if (method === 'POST' && authorTransMatch) {
          const body = await readJsonBody(req);
          const author = await repository.transitionAuthorStatus({
            idToken,
            requestId: body.requestId,
            authorId: decodeURIComponent(authorTransMatch[1]),
            targetStatus: body.targetStatus,
            expectedDigest: body.expectedDigest,
            reason: body.reason,
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data: author });
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/v1/catalogue/categories') {
          const body = await readJsonBody(req);
          const data = await repository.upsertCategory({
            idToken,
            requestId: body.requestId,
            input: body.category,
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data });
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/v1/catalogue/collections') {
          const body = await readJsonBody(req);
          const data = await repository.upsertCollection({
            idToken,
            requestId: body.requestId,
            input: body.collection,
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data });
          return;
        }

        const medusaSyncMatch = /^\/api\/admin\/v1\/catalogue\/editions\/([^/]+)\/medusa-sync$/.exec(pathname);
        if (method === 'POST' && medusaSyncMatch) {
          if (!medusaAdapter) {
            throw new CatalogueServiceError(
              'medusa_not_configured',
              'Medusa integration adapter is not configured on this server.',
              503,
            );
          }
          const body = await readJsonBody(req);
          const editionId = decodeURIComponent(medusaSyncMatch[1]);
          // Authenticate admin BEFORE triggering any outbound Medusa network call
          await repository.getCapabilities(idToken);
          const normalized = await medusaAdapter.fetchAndNormalizeEdition({
            medusaProductId: body.medusaProductId,
            medusaVariantId: body.medusaVariantId,
            expectedBookId: body.bookId,
            expectedEditionId: editionId,
            expectedProjectId: body.projectId,
            expectedFormat: body.format,
            expectedIsbn13: body.isbn13,
          });
          const saved = await repository.saveMedusaEditionLink({
            idToken,
            requestId: body.requestId,
            link: { ...normalized, reason: body.reason ?? 'Synced from Medusa' },
          });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, data: saved });
          return;
        }

        if (method === 'GET' && pathname === '/api/admin/v1/catalogue/audit') {
          const entityId = url.searchParams.get('entityId')?.trim() || null;
          const rawLimit = url.searchParams.get('limit');
          const limit = rawLimit ? Number(rawLimit) : 50;
          const items = await repository.adminListAuditLogs(idToken, { entityId, limit });
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, items });
          return;
        }

        const revMatch = /^\/api\/admin\/v1\/catalogue\/revisions\/([^/]+)$/.exec(pathname);
        if (method === 'GET' && revMatch) {
          const items = await repository.adminListRevisions(idToken, decodeURIComponent(revMatch[1]));
          sendAdminJson(req, res, 200, { apiVersion: CATALOGUE_API_VERSION, items });
          return;
        }

        throw new CatalogueServiceError('not_found', 'Admin catalogue endpoint not found.', 404);
      }

      throw new CatalogueServiceError('not_found', 'Route not found.', 404);
    } catch (err) {
      sendError(req, res, err, isAdminRoute);
    }
  };
}
