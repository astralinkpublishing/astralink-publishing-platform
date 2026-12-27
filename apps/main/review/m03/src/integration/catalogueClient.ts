// M03.5 — Typed Central Catalogue Consumer Client for Astralink Bookstore & Main 30 Our Authors
// Enforces explicit origin validation, bounded response reading (256 KiB), strict schema decoding,
// and fail-closed private-field rejection.

import { CATALOGUE_API_VERSION, CATALOGUE_SCHEMA_VERSION } from '../domain/catalogueContract.ts';
import type {
  AuthorDirectoryQueryParams,
  CatalogueDetailResponse,
  CatalogueEditionFormat,
  CatalogueListResponse,
  CatalogueQueryParams,
  PublicCatalogueAuthor,
  PublicCatalogueAuthorSummary,
  PublicCatalogueBook,
  PublicCatalogueCategory,
  PublicCatalogueCollection,
  PublicCatalogueEdition,
} from '../domain/catalogueContract.ts';

const MAX_RESPONSE_BYTES = 262144;

const PRIVATE_KEY_GUARD = new Set([
  'portalEmail',
  'authorEmail',
  'email',
  'mobileNumber',
  'whatsappNumber',
  'phone',
  'bankDetails',
  'payoutInfo',
  'accountNumber',
  'ifscCode',
  'upiId',
  'govtIdNumber',
  'authorSignatureDataUrl',
  'publisherSignatureDataUrl',
  'royaltyRateLabel',
  'royaltyPrintPct',
  'royaltyEbookPct',
  'utrReference',
  'planPrice',
  'adminReviewNotes',
  'internalNotes',
  'updatedByUid',
]);

export type CatalogueClientResult<T> =
  | { kind: 'ok'; data: T; etag: string | null }
  | { kind: 'not_modified'; etag: string | null }
  | { kind: 'not_found'; message: string }
  | { kind: 'disabled' | 'unavailable' | 'invalid_response'; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasPrivateField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasPrivateField);
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (PRIVATE_KEY_GUARD.has(k)) return true;
      if (hasPrivateField(v)) return true;
    }
  }
  return false;
}

function decodeEdition(x: unknown): PublicCatalogueEdition | null {
  if (!isRecord(x)) return null;
  if (
    typeof x.editionId !== 'string' ||
    !['paperback', 'hardcover', 'ebook'].includes(String(x.format)) ||
    typeof x.language !== 'string' ||
    typeof x.isbn13 !== 'string' ||
    typeof x.sku !== 'string' ||
    typeof x.medusaProductId !== 'string' ||
    typeof x.medusaVariantId !== 'string' ||
    x.currency !== 'INR' ||
    typeof x.priceMinor !== 'number' ||
    !Number.isSafeInteger(x.priceMinor) ||
    typeof x.mrpMinor !== 'number' ||
    !Number.isSafeInteger(x.mrpMinor) ||
    typeof x.available !== 'boolean' ||
    !['in_stock', 'low_stock', 'out_of_stock', 'digital_available'].includes(String(x.stockStatus)) ||
    (x.inventoryQuantity !== null && typeof x.inventoryQuantity !== 'number') ||
    typeof x.purchasePath !== 'string'
  ) {
    return null;
  }
  return x as unknown as PublicCatalogueEdition;
}

function decodeAuthorSummary(x: unknown): PublicCatalogueAuthorSummary | null {
  if (!isRecord(x)) return null;
  if (
    typeof x.authorId !== 'string' ||
    typeof x.slug !== 'string' ||
    typeof x.displayName !== 'string'
  ) {
    return null;
  }
  return {
    authorId: x.authorId,
    slug: x.slug,
    displayName: x.displayName,
    penName: typeof x.penName === 'string' ? x.penName : null,
    photoUrl: typeof x.photoUrl === 'string' ? x.photoUrl : null,
    role: typeof x.role === 'string' ? x.role : null,
    location: typeof x.location === 'string' ? x.location : null,
  };
}

function decodeBook(x: unknown): PublicCatalogueBook | null {
  if (!isRecord(x) || hasPrivateField(x)) return null;
  if (
    typeof x.bookId !== 'string' ||
    typeof x.slug !== 'string' ||
    typeof x.title !== 'string' ||
    typeof x.synopsis !== 'string' ||
    typeof x.language !== 'string' ||
    !Array.isArray(x.categories) ||
    !Array.isArray(x.collections) ||
    !Array.isArray(x.authorIds) ||
    !Array.isArray(x.authors) ||
    !Array.isArray(x.editions) ||
    typeof x.featured !== 'boolean' ||
    typeof x.displayOrder !== 'number' ||
    typeof x.publishedRevision !== 'number' ||
    typeof x.publishedAt !== 'string'
  ) {
    return null;
  }
  const authors: PublicCatalogueAuthorSummary[] = [];
  for (const a of x.authors) {
    const decoded = decodeAuthorSummary(a);
    if (!decoded) return null;
    authors.push(decoded);
  }
  const editions: PublicCatalogueEdition[] = [];
  for (const e of x.editions) {
    const decoded = decodeEdition(e);
    if (!decoded) return null;
    editions.push(decoded);
  }
  if (editions.length === 0) return null;

  return {
    bookId: x.bookId,
    slug: x.slug,
    title: x.title,
    subtitle: typeof x.subtitle === 'string' ? x.subtitle : null,
    synopsis: x.synopsis,
    language: x.language,
    pageCount: typeof x.pageCount === 'number' ? x.pageCount : null,
    publicationDate: typeof x.publicationDate === 'string' ? x.publicationDate : null,
    coverImageUrl: typeof x.coverImageUrl === 'string' ? x.coverImageUrl : null,
    categories: x.categories.filter((c): c is string => typeof c === 'string'),
    collections: x.collections.filter((c): c is string => typeof c === 'string'),
    authorIds: x.authorIds.filter((c): c is string => typeof c === 'string'),
    authors,
    editions,
    featured: x.featured,
    displayOrder: x.displayOrder,
    publishedRevision: x.publishedRevision,
    publishedAt: x.publishedAt,
  };
}

function decodeAuthorProfile(x: unknown): PublicCatalogueAuthor | null {
  if (!isRecord(x) || hasPrivateField(x)) return null;
  if (
    typeof x.authorId !== 'string' ||
    typeof x.slug !== 'string' ||
    typeof x.displayName !== 'string' ||
    typeof x.bio !== 'string' ||
    typeof x.displayOrder !== 'number' ||
    !Array.isArray(x.publishedBookIds) ||
    !Array.isArray(x.publishedBooks) ||
    typeof x.publishedRevision !== 'number' ||
    typeof x.publishedAt !== 'string'
  ) {
    return null;
  }
  return x as unknown as PublicCatalogueAuthor;
}

function decodeCategory(x: unknown): PublicCatalogueCategory | null {
  if (!isRecord(x) || hasPrivateField(x)) return null;
  if (
    typeof x.categoryId !== 'string' ||
    typeof x.slug !== 'string' ||
    typeof x.name !== 'string' ||
    typeof x.publishedBookCount !== 'number'
  ) {
    return null;
  }
  return x as unknown as PublicCatalogueCategory;
}

function decodeCollection(x: unknown): PublicCatalogueCollection | null {
  if (!isRecord(x) || hasPrivateField(x)) return null;
  if (
    typeof x.collectionId !== 'string' ||
    typeof x.slug !== 'string' ||
    typeof x.name !== 'string' ||
    !Array.isArray(x.bookIds) ||
    typeof x.publishedBookCount !== 'number'
  ) {
    return null;
  }
  return x as unknown as PublicCatalogueCollection;
}

function decodeListEnvelope<T>(
  raw: unknown,
  decodeItem: (item: unknown) => T | null,
): CatalogueListResponse<T> | null {
  if (!isRecord(raw) || hasPrivateField(raw)) return null;
  if (
    raw.apiVersion !== CATALOGUE_API_VERSION ||
    raw.schemaVersion !== CATALOGUE_SCHEMA_VERSION ||
    typeof raw.generatedAt !== 'string' ||
    typeof raw.etag !== 'string' ||
    !Array.isArray(raw.items) ||
    !isRecord(raw.pagination)
  ) {
    return null;
  }
  const items: T[] = [];
  for (const item of raw.items) {
    const decoded = decodeItem(item);
    if (!decoded) return null;
    items.push(decoded);
  }
  return {
    apiVersion: CATALOGUE_API_VERSION,
    schemaVersion: CATALOGUE_SCHEMA_VERSION,
    generatedAt: raw.generatedAt,
    etag: raw.etag,
    items,
    pagination: {
      limit: Number(raw.pagination.limit ?? items.length),
      total: Number(raw.pagination.total ?? items.length),
      nextCursor: typeof raw.pagination.nextCursor === 'string' ? raw.pagination.nextCursor : null,
      hasMore: Boolean(raw.pagination.hasMore),
    },
  };
}

function decodeDetailEnvelope<T>(
  raw: unknown,
  decodeData: (item: unknown) => T | null,
): CatalogueDetailResponse<T> | null {
  if (!isRecord(raw) || hasPrivateField(raw)) return null;
  if (
    raw.apiVersion !== CATALOGUE_API_VERSION ||
    raw.schemaVersion !== CATALOGUE_SCHEMA_VERSION ||
    typeof raw.generatedAt !== 'string' ||
    typeof raw.etag !== 'string'
  ) {
    return null;
  }
  const data = decodeData(raw.data);
  if (!data) return null;
  return {
    apiVersion: CATALOGUE_API_VERSION,
    schemaVersion: CATALOGUE_SCHEMA_VERSION,
    generatedAt: raw.generatedAt,
    etag: raw.etag,
    data,
  };
}

function isAllowedOrigin(origin: string, allowLoopback: boolean): string | null {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password || parsed.origin !== origin) return null;
  if (parsed.protocol === 'https:') return parsed.origin;
  if (allowLoopback && parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1' && parsed.port) {
    return parsed.origin;
  }
  return null;
}

export function selectBookEdition(
  book: PublicCatalogueBook,
  preferred?: { editionId?: string; format?: CatalogueEditionFormat },
): PublicCatalogueEdition | null {
  if (book.editions.length === 0) return null;
  if (preferred?.editionId) {
    const byId = book.editions.find((e) => e.editionId === preferred.editionId);
    if (byId) return byId;
  }
  if (preferred?.format) {
    const byFmt = book.editions.find((e) => e.format === preferred.format);
    if (byFmt) return byFmt;
  }
  const priority: CatalogueEditionFormat[] = ['paperback', 'hardcover', 'ebook'];
  for (const fmt of priority) {
    const availableMatch = book.editions.find((e) => e.format === fmt && e.available);
    if (availableMatch) return availableMatch;
  }
  return book.editions[0];
}

export function createCentralCatalogueClient(
  config: { enabled: boolean; origin: string; allowLoopback?: boolean },
  request: typeof fetch = fetch,
) {
  const safeOrigin = config.enabled
    ? isAllowedOrigin(config.origin, Boolean(config.allowLoopback))
    : null;

  async function fetchDecoded<T>(
    path: string,
    decode: (raw: unknown) => T | null,
    ifNoneMatch?: string,
  ): Promise<CatalogueClientResult<T>> {
    if (!safeOrigin) {
      return { kind: 'disabled', message: 'Central Catalogue client is disabled or origin is invalid.' };
    }
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch;

      const response = await request(safeOrigin + path, {
        method: 'GET',
        headers,
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(10000),
      });

      const etag = response.headers.get('etag');
      if (response.status === 304) return { kind: 'not_modified', etag };
      if (response.status === 404) return { kind: 'not_found', message: 'Catalogue record not found.' };
      if (!response.ok) return { kind: 'unavailable', message: `Catalogue service returned HTTP ${response.status}.` };

      const ct = response.headers.get('content-type') ?? '';
      if (!ct.toLowerCase().includes('application/json')) {
        return { kind: 'invalid_response', message: 'Unexpected non-JSON catalogue response.' };
      }

      const declared = Number(response.headers.get('content-length') ?? 0);
      if (declared > MAX_RESPONSE_BYTES) {
        return { kind: 'invalid_response', message: 'Catalogue response exceeded 256 KiB safety limit.' };
      }

      const reader = response.body?.getReader();
      if (!reader) return { kind: 'invalid_response', message: 'Missing response body.' };

      const decoder = new TextDecoder('utf-8', { fatal: true });
      let size = 0;
      let raw = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_RESPONSE_BYTES) {
            return { kind: 'invalid_response', message: 'Catalogue response exceeded 256 KiB safety limit.' };
          }
          raw += decoder.decode(value, { stream: true });
        }
        raw += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return { kind: 'invalid_response', message: 'Malformed JSON in catalogue response.' };
      }

      const decoded = decode(parsed);
      if (!decoded) {
        return { kind: 'invalid_response', message: 'Catalogue payload failed contract or privacy validation.' };
      }
      return { kind: 'ok', data: decoded, etag };
    } catch {
      return { kind: 'unavailable', message: 'Central Catalogue service is unreachable.' };
    }
  }

  return {
    listBooks(params: CatalogueQueryParams = {}, ifNoneMatch?: string) {
      const qs = new URLSearchParams();
      if (params.category) qs.set('category', params.category);
      if (params.collection) qs.set('collection', params.collection);
      if (params.authorId) qs.set('authorId', params.authorId);
      if (params.format) qs.set('format', params.format);
      if (params.language) qs.set('language', params.language);
      if (params.featured !== undefined) qs.set('featured', String(params.featured));
      if (params.q) qs.set('q', params.q);
      if (params.sort) qs.set('sort', params.sort);
      if (params.limit !== undefined) qs.set('limit', String(params.limit));
      if (params.cursor) qs.set('cursor', params.cursor);
      const query = qs.toString();
      return fetchDecoded(
        `/api/bookstore/v1/catalogue${query ? `?${query}` : ''}`,
        (raw) => decodeListEnvelope(raw, decodeBook),
        ifNoneMatch,
      );
    },

    getBook(bookIdOrSlug: string, ifNoneMatch?: string) {
      return fetchDecoded(
        `/api/bookstore/v1/catalogue/books/${encodeURIComponent(bookIdOrSlug)}`,
        (raw) => decodeDetailEnvelope(raw, decodeBook),
        ifNoneMatch,
      );
    },

    listOurAuthors(params: AuthorDirectoryQueryParams = {}, ifNoneMatch?: string) {
      const qs = new URLSearchParams();
      if (params.category) qs.set('category', params.category);
      if (params.q) qs.set('q', params.q);
      if (params.limit !== undefined) qs.set('limit', String(params.limit));
      if (params.cursor) qs.set('cursor', params.cursor);
      const query = qs.toString();
      return fetchDecoded(
        `/api/bookstore/v1/catalogue/authors${query ? `?${query}` : ''}`,
        (raw) => decodeListEnvelope(raw, decodeAuthorProfile),
        ifNoneMatch,
      );
    },

    getAuthorProfile(authorIdOrSlug: string, ifNoneMatch?: string) {
      return fetchDecoded(
        `/api/bookstore/v1/catalogue/authors/${encodeURIComponent(authorIdOrSlug)}`,
        (raw) => decodeDetailEnvelope(raw, decodeAuthorProfile),
        ifNoneMatch,
      );
    },

    listCategories(ifNoneMatch?: string) {
      return fetchDecoded(
        '/api/bookstore/v1/catalogue/categories',
        (raw) => decodeListEnvelope(raw, decodeCategory),
        ifNoneMatch,
      );
    },

    listCollections(ifNoneMatch?: string) {
      return fetchDecoded(
        '/api/bookstore/v1/catalogue/collections',
        (raw) => decodeListEnvelope(raw, decodeCollection),
        ifNoneMatch,
      );
    },
  };
}
