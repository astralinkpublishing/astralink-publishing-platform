// M03.1 — Shared TypeScript Contract for Astralink Central Catalogue (catalogue.v1)
// Consumed by Astralink Bookstore, Main 30 Our Authors, and Admin 30 M04 Catalogue Management.

export const CATALOGUE_API_VERSION = 'bookstore.v1' as const;
export const CATALOGUE_SCHEMA_VERSION = '1.0.0' as const;

export type CatalogueLifecycleState =
  | 'draft'
  | 'review'
  | 'approved'
  | 'published'
  | 'archived';

export type CatalogueEditionFormat = 'paperback' | 'hardcover' | 'ebook';

export type CatalogueStockStatus =
  | 'in_stock'
  | 'low_stock'
  | 'out_of_stock'
  | 'digital_available';

export interface PublicCatalogueEdition {
  editionId: string;
  format: CatalogueEditionFormat;
  language: string;
  isbn13: string;
  sku: string;
  medusaProductId: string;
  medusaVariantId: string;
  currency: 'INR';
  priceMinor: number;
  mrpMinor: number;
  available: boolean;
  stockStatus: CatalogueStockStatus;
  inventoryQuantity: number | null;
  purchasePath: string;
}

export interface PublicCatalogueAuthorSummary {
  authorId: string;
  slug: string;
  displayName: string;
  penName: string | null;
  photoUrl: string | null;
  role: string | null;
  location: string | null;
}

export interface PublicCatalogueBook {
  bookId: string;
  slug: string;
  title: string;
  subtitle: string | null;
  synopsis: string;
  language: string;
  pageCount: number | null;
  publicationDate: string | null;
  coverImageUrl: string | null;
  categories: string[];
  collections: string[];
  authorIds: string[];
  authors: PublicCatalogueAuthorSummary[];
  editions: PublicCatalogueEdition[];
  featured: boolean;
  displayOrder: number;
  publishedRevision: number;
  publishedAt: string;
}

export interface PublicAuthorBookBrief {
  bookId: string;
  slug: string;
  title: string;
  coverImageUrl: string | null;
  language: string;
  publicationDate: string | null;
  startingPriceMinor: number | null;
  currency: 'INR';
}

export interface PublicCatalogueAuthor {
  authorId: string;
  slug: string;
  displayName: string;
  penName: string | null;
  photoUrl: string | null;
  role: string | null;
  category: string | null;
  location: string | null;
  bio: string;
  testimonial: string | null;
  featuredBookId: string | null;
  featuredBookTitle: string | null;
  displayOrder: number;
  publishedBookIds: string[];
  publishedBooks: PublicAuthorBookBrief[];
  publishedRevision: number;
  publishedAt: string;
}

export interface PublicCatalogueCategory {
  categoryId: string;
  slug: string;
  name: string;
  description: string;
  parentCategoryId: string | null;
  displayOrder: number;
  publishedBookCount: number;
}

export interface PublicCatalogueCollection {
  collectionId: string;
  slug: string;
  name: string;
  description: string;
  displayOrder: number;
  bookIds: string[];
  publishedBookCount: number;
}

export interface CataloguePagination {
  limit: number;
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CatalogueListResponse<T> {
  apiVersion: typeof CATALOGUE_API_VERSION;
  schemaVersion: typeof CATALOGUE_SCHEMA_VERSION;
  generatedAt: string;
  etag: string;
  items: T[];
  pagination: CataloguePagination;
}

export interface CatalogueDetailResponse<T> {
  apiVersion: typeof CATALOGUE_API_VERSION;
  schemaVersion: typeof CATALOGUE_SCHEMA_VERSION;
  generatedAt: string;
  etag: string;
  data: T;
}

export interface CatalogueQueryParams {
  category?: string;
  collection?: string;
  authorId?: string;
  format?: CatalogueEditionFormat;
  language?: string;
  featured?: boolean;
  q?: string;
  sort?: 'featured' | 'newest' | 'title_asc' | 'price_asc' | 'price_desc';
  limit?: number;
  cursor?: string;
}

export interface AuthorDirectoryQueryParams {
  category?: string;
  q?: string;
  limit?: number;
  cursor?: string;
}

export interface AdminCatalogueCapabilities {
  booksManager: boolean;
  authorsManager: boolean;
  categoriesManager: boolean;
  pricingInventoryManager: boolean;
  publicationApprover: boolean;
  storefrontPreview: boolean;
  auditViewer: boolean;
}

export interface CatalogueRevisionRecord {
  revisionId: string;
  entityType: 'book' | 'author';
  entityId: string;
  revisionNumber: number;
  status: CatalogueLifecycleState;
  snapshotDigest: string;
  actorUid: string;
  reason: string;
  createdAt: string;
}

export interface CatalogueAuditEvent {
  eventId: string;
  entityType: 'book' | 'author' | 'category' | 'collection' | 'medusa_link';
  entityId: string;
  action: string;
  fromStatus: CatalogueLifecycleState | null;
  toStatus: CatalogueLifecycleState | null;
  revisionNumber: number | null;
  actorUid: string;
  requestId: string;
  reason: string;
  at: string;
}

export function formatInrMinor(minorPaise: number): string {
  const safe = Number.isSafeInteger(minorPaise) ? minorPaise : 0;
  const rupees = safe / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function getBookDetailRoute(slugOrId: string, editionId?: string): string {
  const base = `/books/${encodeURIComponent(slugOrId)}`;
  return editionId ? `${base}?edition=${encodeURIComponent(editionId)}` : base;
}

export function getAuthorProfileRoute(slugOrId: string): string {
  return `/authors/${encodeURIComponent(slugOrId)}`;
}
