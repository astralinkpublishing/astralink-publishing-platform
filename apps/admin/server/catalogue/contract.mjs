// M03.1 — Central Catalogue Contract (catalogue.v1)
// Shared runtime validation, stable IDs, ISBN-13 checksums, public allowlists,
// private-field denylist enforcement, and plan-vs-product isolation.

import { createHash } from 'node:crypto';

export const CATALOGUE_API_VERSION = 'bookstore.v1';
export const CATALOGUE_SCHEMA_VERSION = '1.0.0';
export const MAX_CATALOGUE_PAGE_SIZE = 50;
export const DEFAULT_CATALOGUE_PAGE_SIZE = 20;
export const MAX_CATALOGUE_RESPONSE_BYTES = 262144; // 256 KiB hard response cap

export const LIFECYCLE_STATES = Object.freeze([
  'draft',
  'review',
  'approved',
  'published',
  'archived',
]);

export const EDITION_FORMATS = Object.freeze(['paperback', 'hardcover', 'ebook']);

export const STOCK_STATUSES = Object.freeze([
  'in_stock',
  'low_stock',
  'out_of_stock',
  'digital_available',
]);

// Explicit denylist of sensitive / private / internal keys that must NEVER appear
// anywhere in a public catalogue or public Our Authors payload.
export const FORBIDDEN_PUBLIC_FIELDS = Object.freeze([
  'portalEmail',
  'authorEmail',
  'email',
  'mobileNumber',
  'whatsappNumber',
  'phone',
  'address',
  'bankDetails',
  'payoutInfo',
  'accountNumber',
  'accountHolderName',
  'bankName',
  'ifscCode',
  'branchName',
  'upiId',
  'upiVerified',
  'govtIdType',
  'govtIdNumber',
  'authorSignatureDataUrl',
  'publisherSignatureDataUrl',
  'adminSignatureDataUrl',
  'certificateHash',
  'verificationCode',
  'agreementId',
  'agreements',
  'royaltyRateLabel',
  'royaltyPrintPct',
  'royaltyEbookPct',
  'royaltyStatements',
  'royalties',
  'utrReference',
  'invoiceId',
  'invoices',
  'planPrice',
  'paymentScheduleNote',
  'adminReviewNotes',
  'authorSuggestedPoints',
  'approvedAddendumPoints',
  'internalNotes',
  'privateNotes',
  'sourceLeadId',
  'updatedByUid',
  'actorUid',
  'reviewerUid',
  'approvedByUid',
  'zohoAccountId',
  'paymentId',
]);

const FORBIDDEN_FIELD_SET = new Set(FORBIDDEN_PUBLIC_FIELDS);

// Publishing-plan / service-package markers that must NEVER enter the public bookstore catalogue.
const NON_BOOKSTORE_CLASSES = new Set([
  'publishing_plan',
  'service_package',
  'author_service',
  'bundle_plan',
  'addon_service',
  'author_copy_order',
]);

const PLAN_SKU_PREFIXES = ['PLAN-', 'PKG-', 'SVC-', 'PUBPLAN-', 'ADDON-'];
const DEMO_PREFIXES = ['DEMO-', 'SAMPLE-', 'STATIC-DEMO-'];

export class CatalogueContractError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'CatalogueContractError';
    this.code = code;
    this.details = details;
  }
}

export function isValidId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

export function isValidSlug(value) {
  return (
    typeof value === 'string' &&
    value.length >= 2 &&
    value.length <= 120 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

export function isValidSku(value) {
  return typeof value === 'string' && /^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(value);
}

export function isValidSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function isValidIsoTimestamp(value) {
  return typeof value === 'string' && value.length >= 10 && value.length <= 40 && Number.isFinite(Date.parse(value));
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function normalizeIsbn13(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\s-]+/g, '').trim();
}

export function isValidIsbn13(raw) {
  const digits = normalizeIsbn13(raw);
  if (!/^(978|979)\d{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const expectedCheck = (10 - (sum % 10)) % 10;
  return expectedCheck === Number(digits[12]);
}

function isBlockedHost(hostname) {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validatePublicHttpsUrl(value, { allowEmpty = true, maxLength = 500 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (allowEmpty) return '';
    throw new CatalogueContractError('invalid_url', 'A valid public HTTPS URL is required.');
  }
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new CatalogueContractError('invalid_url', 'URL must be a bounded string.');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    if (allowEmpty) return '';
    throw new CatalogueContractError('invalid_url', 'A valid public HTTPS URL is required.');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CatalogueContractError('invalid_url', 'URL is malformed.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isBlockedHost(parsed.hostname)) {
    throw new CatalogueContractError('invalid_url', 'Only public HTTPS URLs without credentials are allowed.');
  }
  return parsed.href;
}

export function isNonBookstoreProduct({ productClass, sku, handle, tags = [], metadata = {} }) {
  if (typeof productClass === 'string' && NON_BOOKSTORE_CLASSES.has(productClass.toLowerCase())) {
    return true;
  }
  if (typeof sku === 'string') {
    const upper = sku.toUpperCase();
    if (PLAN_SKU_PREFIXES.some((prefix) => upper.startsWith(prefix))) return true;
  }
  if (typeof handle === 'string') {
    const lower = handle.toLowerCase();
    if (lower.includes('publishing-plan') || lower.includes('publishing-package')) return true;
  }
  if (Array.isArray(tags)) {
    for (const tag of tags) {
      const value = (typeof tag === 'string' ? tag : tag?.value ?? '').toLowerCase();
      if (NON_BOOKSTORE_CLASSES.has(value) || value === 'publishing-plan' || value === 'service') {
        return true;
      }
    }
  }
  if (metadata && typeof metadata === 'object') {
    const metaClass = String(metadata.productClass ?? metadata.product_class ?? metadata.kind ?? '').toLowerCase();
    if (NON_BOOKSTORE_CLASSES.has(metaClass)) return true;
  }
  return false;
}

export function isStaticDemoRecord({ id, slug, handle, source, isDemo, metadata = {} }) {
  if (isDemo === true) return true;
  if (typeof source === 'string' && ['demo_reference', 'static_demo', 'synthetic_demo'].includes(source.toLowerCase())) {
    return true;
  }
  if (typeof id === 'string') {
    const upper = id.toUpperCase();
    if (DEMO_PREFIXES.some((prefix) => upper.startsWith(prefix))) return true;
  }
  for (const field of [slug, handle]) {
    if (typeof field === 'string') {
      const lower = field.toLowerCase();
      if (lower.startsWith('demo-') || lower.startsWith('sample-') || lower.startsWith('static-demo-')) {
        return true;
      }
    }
  }
  if (metadata && typeof metadata === 'object') {
    if (metadata.demo === true || metadata.staticDemo === true || metadata.static_demo === true) return true;
    const origin = String(metadata.source ?? metadata.origin ?? '').toLowerCase();
    if (origin === 'static_demo' || origin === 'demo_reference') return true;
  }
  return false;
}

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        out[key] = canonicalize(value[key]);
      }
    }
    return out;
  }
  return value;
}

export function computeDigest(value) {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

export function assertNoPrivateFields(payload, path = '$') {
  if (Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i++) {
      assertNoPrivateFields(payload[i], `${path}[${i}]`);
    }
    return;
  }
  if (payload !== null && typeof payload === 'object') {
    for (const [key, value] of Object.entries(payload)) {
      if (FORBIDDEN_FIELD_SET.has(key)) {
        throw new CatalogueContractError(
          'private_field_leak',
          `Forbidden private field "${key}" detected at ${path}.${key}.`,
          { field: key, path: `${path}.${key}` },
        );
      }
      assertNoPrivateFields(value, `${path}.${key}`);
    }
  }
}

export function deriveStockStatus(format, { manageInventory = true, allowBackorder = false, inventoryQuantity = 0 }) {
  if (format === 'ebook') return 'digital_available';
  if (!manageInventory || allowBackorder) return 'in_stock';
  if (!Number.isSafeInteger(inventoryQuantity) || inventoryQuantity <= 0) return 'out_of_stock';
  if (inventoryQuantity <= 5) return 'low_stock';
  return 'in_stock';
}

// Explicit Public Edition Allowlist Projection
export function projectPublicEdition(edition, medusaBinding, bookSlug) {
  if (!edition || !medusaBinding) {
    throw new CatalogueContractError('missing_commerce_binding', 'Published edition requires verified Medusa commerce binding.');
  }
  if (!isValidId(edition.editionId) || !EDITION_FORMATS.includes(edition.format)) {
    throw new CatalogueContractError('invalid_edition', 'Invalid edition identifier or format.');
  }
  if (!isValidIsbn13(edition.isbn13)) {
    throw new CatalogueContractError('invalid_isbn', `Edition ${edition.editionId} requires a valid ISBN-13.`);
  }
  if (medusaBinding.currency !== 'INR') {
    throw new CatalogueContractError('invalid_currency', 'Only authoritative INR commerce pricing is supported.');
  }
  if (!Number.isSafeInteger(medusaBinding.priceMinor) || medusaBinding.priceMinor <= 0) {
    throw new CatalogueContractError('invalid_price', 'Edition priceMinor must be a positive integer in paise.');
  }
  const mrpMinor =
    Number.isSafeInteger(medusaBinding.mrpMinor) && medusaBinding.mrpMinor >= medusaBinding.priceMinor
      ? medusaBinding.mrpMinor
      : medusaBinding.priceMinor;
  const stockStatus = deriveStockStatus(edition.format, medusaBinding);
  const available =
    medusaBinding.active === true &&
    (edition.format === 'ebook' || stockStatus === 'in_stock' || stockStatus === 'low_stock');

  const projected = {
    editionId: edition.editionId,
    format: edition.format,
    language: String(edition.language ?? 'English').trim().slice(0, 60),
    isbn13: normalizeIsbn13(edition.isbn13),
    sku: medusaBinding.sku,
    medusaProductId: medusaBinding.medusaProductId,
    medusaVariantId: medusaBinding.medusaVariantId,
    currency: 'INR',
    priceMinor: medusaBinding.priceMinor,
    mrpMinor,
    available,
    stockStatus,
    inventoryQuantity:
      edition.format === 'ebook'
        ? null
        : Number.isSafeInteger(medusaBinding.inventoryQuantity)
          ? Math.max(0, medusaBinding.inventoryQuantity)
          : 0,
    purchasePath: `/books/${encodeURIComponent(bookSlug)}?edition=${encodeURIComponent(edition.editionId)}`,
  };
  assertNoPrivateFields(projected);
  return projected;
}

// Explicit Public Author Summary Allowlist Projection (embedded on book cards/details)
export function projectPublicAuthorSummary(author) {
  const projected = {
    authorId: author.authorId,
    slug: author.slug,
    displayName: author.displayName,
    penName: author.penName ?? null,
    photoUrl: author.photoUrl ? validatePublicHttpsUrl(author.photoUrl, { allowEmpty: true }) : null,
    role: author.role ?? null,
    location: author.location ?? null,
  };
  assertNoPrivateFields(projected);
  return projected;
}

// Explicit Public Author Profile Allowlist Projection (for Our Authors directory & detail)
export function projectPublicAuthorProfile(author, publishedBooks = []) {
  const projected = {
    authorId: author.authorId,
    slug: author.slug,
    displayName: author.displayName,
    penName: author.penName ?? null,
    photoUrl: author.photoUrl ? validatePublicHttpsUrl(author.photoUrl, { allowEmpty: true }) : null,
    role: author.role ?? null,
    category: author.category ?? null,
    location: author.location ?? null,
    bio: author.bio ?? '',
    testimonial: author.testimonial ?? null,
    featuredBookId: author.featuredBookId ?? (publishedBooks[0]?.bookId ?? null),
    featuredBookTitle: author.featuredBookTitle ?? (publishedBooks[0]?.title ?? null),
    displayOrder: Number.isSafeInteger(author.displayOrder) ? author.displayOrder : 9999,
    publishedBookIds: publishedBooks.map((b) => b.bookId),
    publishedBooks: publishedBooks.map((b) => ({
      bookId: b.bookId,
      slug: b.slug,
      title: b.title,
      coverImageUrl: b.coverImageUrl ?? null,
      language: b.language,
      publicationDate: b.publicationDate ?? null,
      startingPriceMinor: b.editions.length
        ? Math.min(...b.editions.map((e) => e.priceMinor))
        : null,
      currency: 'INR',
    })),
    publishedRevision: author.publishedRevision,
    publishedAt: author.publishedAt,
  };
  assertNoPrivateFields(projected);
  return projected;
}

// Explicit Public Book Allowlist Projection (strictly allowlisted fields only)
export function projectPublicBook(book, authors, editions) {
  if (book.status !== 'published') {
    throw new CatalogueContractError('not_published', 'Only explicitly published books may be projected publicly.');
  }
  if (!Array.isArray(editions) || editions.length === 0) {
    throw new CatalogueContractError('no_published_editions', 'Published book must have at least one verified edition.');
  }
  const projected = {
    bookId: book.bookId,
    slug: book.slug,
    title: book.title,
    subtitle: book.subtitle ?? null,
    synopsis: book.synopsis,
    language: book.language,
    pageCount: Number.isSafeInteger(book.pageCount) && book.pageCount > 0 ? book.pageCount : null,
    publicationDate: book.publicationDate ?? null,
    coverImageUrl: book.coverImageUrl
      ? validatePublicHttpsUrl(book.coverImageUrl, { allowEmpty: true })
      : null,
    categories: [...book.categorySlugs],
    collections: [...book.collectionSlugs],
    authorIds: authors.map((a) => a.authorId),
    authors: authors.map(projectPublicAuthorSummary),
    editions,
    featured: Boolean(book.featured),
    displayOrder: Number.isSafeInteger(book.displayOrder) ? book.displayOrder : 9999,
    publishedRevision: book.publishedRevision,
    publishedAt: book.publishedAt,
  };
  assertNoPrivateFields(projected);
  return projected;
}

export function validateUniquenessAcrossCatalogue({ books = [], authors = [] }) {
  const bookIds = new Set();
  const bookSlugs = new Set();
  const editionIds = new Set();
  const isbns = new Set();
  const skus = new Set();
  const variantIds = new Set();
  const authorIds = new Set();
  const authorSlugs = new Set();

  for (const author of authors) {
    if (author.status === 'archived') continue;
    if (authorIds.has(author.authorId)) {
      throw new CatalogueContractError('duplicate_author_id', `Duplicate authorId: ${author.authorId}`);
    }
    authorIds.add(author.authorId);
    if (authorSlugs.has(author.slug)) {
      throw new CatalogueContractError('duplicate_author_slug', `Duplicate author slug: ${author.slug}`);
    }
    authorSlugs.add(author.slug);
  }

  for (const book of books) {
    if (book.status === 'archived') continue;
    if (bookIds.has(book.bookId)) {
      throw new CatalogueContractError('duplicate_book_id', `Duplicate bookId: ${book.bookId}`);
    }
    bookIds.add(book.bookId);
    if (bookSlugs.has(book.slug)) {
      throw new CatalogueContractError('duplicate_book_slug', `Duplicate book slug: ${book.slug}`);
    }
    bookSlugs.add(book.slug);

    for (const edition of book.editions ?? []) {
      if (editionIds.has(edition.editionId)) {
        throw new CatalogueContractError('duplicate_edition_id', `Duplicate editionId: ${edition.editionId}`);
      }
      editionIds.add(edition.editionId);
      const isbn = normalizeIsbn13(edition.isbn13);
      if (isbn) {
        if (isbns.has(isbn)) {
          throw new CatalogueContractError('duplicate_isbn', `Duplicate ISBN-13: ${isbn}`);
        }
        isbns.add(isbn);
      }
      if (edition.sku) {
        if (skus.has(edition.sku)) {
          throw new CatalogueContractError('duplicate_sku', `Duplicate SKU: ${edition.sku}`);
        }
        skus.add(edition.sku);
      }
      if (edition.medusaVariantId) {
        if (variantIds.has(edition.medusaVariantId)) {
          throw new CatalogueContractError(
            'duplicate_medusa_variant',
            `Duplicate Medusa variant ID: ${edition.medusaVariantId}`,
          );
        }
        variantIds.add(edition.medusaVariantId);
      }
    }
  }
}
