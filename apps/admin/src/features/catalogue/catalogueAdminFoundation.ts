// M03.6 — Admin Management Foundation for M04 Admin 30 Bookstore Management Workspace
// Provides capability checks, section contracts, and authenticated backend client helpers
// without duplicating or modifying existing publishing plans, agreements, or PPMS workflows.

import type {
  AdminCatalogueCapabilities,
  CatalogueAuditEvent,
  CatalogueEditionFormat,
  CatalogueLifecycleState,
  CatalogueRevisionRecord,
  PublicCatalogueBook,
} from '../../domain/catalogueContract.ts';

export type AdminCatalogueSectionId =
  | 'books_editions'
  | 'author_catalogue'
  | 'categories_collections'
  | 'pricing_inventory'
  | 'draft_publication'
  | 'storefront_preview'
  | 'publication_audit';

export interface AdminCatalogueSectionDescriptor {
  id: AdminCatalogueSectionId;
  title: string;
  description: string;
  requiredCapability: keyof AdminCatalogueCapabilities;
  backendEndpoint: string;
}

export const ADMIN_CATALOGUE_SECTIONS: readonly AdminCatalogueSectionDescriptor[] = [
  {
    id: 'books_editions',
    title: 'Books & Editions Manager',
    description: 'Manage editorial book metadata, ISBN-13 editions, and project links.',
    requiredCapability: 'booksManager',
    backendEndpoint: '/api/admin/v1/catalogue/books',
  },
  {
    id: 'author_catalogue',
    title: 'Author Catalogue Manager',
    description: 'Curate public Our Authors biographies, ordering, and publication approvals.',
    requiredCapability: 'authorsManager',
    backendEndpoint: '/api/admin/v1/catalogue/authors',
  },
  {
    id: 'categories_collections',
    title: 'Categories & Collections',
    description: 'Organize storefront genre categories and curated editorial collections.',
    requiredCapability: 'categoriesManager',
    backendEndpoint: '/api/admin/v1/catalogue/categories',
  },
  {
    id: 'pricing_inventory',
    title: 'Pricing & Inventory',
    description: 'Sync authoritative INR pricing, SKU mappings, and stock status from Medusa.',
    requiredCapability: 'pricingInventoryManager',
    backendEndpoint: '/api/admin/v1/catalogue/editions/:editionId/medusa-sync',
  },
  {
    id: 'draft_publication',
    title: 'Draft & Publication Management',
    description: 'Review, approve, publish, withdraw, and archive catalogue revisions.',
    requiredCapability: 'publicationApprover',
    backendEndpoint: '/api/admin/v1/catalogue/books/:bookId/transition',
  },
  {
    id: 'storefront_preview',
    title: 'Storefront Preview',
    description: 'Inspect exact allowlisted public storefront projections before release.',
    requiredCapability: 'storefrontPreview',
    backendEndpoint: '/api/admin/v1/catalogue/books/:bookId/preview',
  },
  {
    id: 'publication_audit',
    title: 'Publication History & Audit Logs',
    description: 'Inspect immutable revision snapshots and actor-verified audit events.',
    requiredCapability: 'auditViewer',
    backendEndpoint: '/api/admin/v1/catalogue/audit',
  },
];

export interface StorefrontPreviewPayload {
  isPreview: true;
  actualStatus: CatalogueLifecycleState;
  currentRevision: number;
  revisionDigest: string;
  readyToPublish: boolean;
  warnings: string[];
  preview: PublicCatalogueBook | null;
}

export type AdminApiResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'denied' | 'conflict' | 'validation_error' | 'unavailable' | 'disabled'; message: string; code?: string };

export function canAccessAdminCatalogueSection(
  capabilities: AdminCatalogueCapabilities,
  sectionId: AdminCatalogueSectionId,
): boolean {
  const section = ADMIN_CATALOGUE_SECTIONS.find((s) => s.id === sectionId);
  if (!section) return false;
  return Boolean(capabilities[section.requiredCapability]);
}

function validateOrigin(origin: string, allowLoopback: boolean): string | null {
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

export function createAdminCatalogueClient(
  config: {
    enabled: boolean;
    origin: string;
    allowLoopback?: boolean;
    getIdToken: () => Promise<string | null>;
  },
  request: typeof fetch = fetch,
) {
  const safeOrigin = config.enabled
    ? validateOrigin(config.origin, Boolean(config.allowLoopback))
    : null;

  async function call<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
  ): Promise<AdminApiResult<T>> {
    if (!safeOrigin) {
      return { kind: 'disabled', message: 'Admin catalogue backend client is disabled.' };
    }
    const token = await config.getIdToken().catch(() => null);
    if (!token || !/^\S+$/.test(token)) {
      return { kind: 'denied', message: 'Verified administrator session token is required.' };
    }

    try {
      const response = await request(safeOrigin + path, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        redirect: 'error',
        credentials: 'omit',
        signal: AbortSignal.timeout(10000),
      });

      const parsed = (await response.json().catch(() => null)) as
        | { data?: T; items?: T; error?: { code?: string; message?: string } }
        | null;

      if (response.status === 401 || response.status === 403) {
        return {
          kind: 'denied',
          code: parsed?.error?.code,
          message: parsed?.error?.message ?? 'Administrator permission denied.',
        };
      }
      if (response.status === 409) {
        return {
          kind: 'conflict',
          code: parsed?.error?.code,
          message: parsed?.error?.message ?? 'Catalogue state conflict.',
        };
      }
      if (response.status === 400 || response.status === 422) {
        return {
          kind: 'validation_error',
          code: parsed?.error?.code,
          message: parsed?.error?.message ?? 'Invalid catalogue payload.',
        };
      }
      if (!response.ok || !parsed) {
        return { kind: 'unavailable', message: `Admin catalogue service returned HTTP ${response.status}.` };
      }

      const value = (parsed.data !== undefined ? parsed.data : parsed.items) as T;
      return { kind: 'ok', data: value };
    } catch {
      return { kind: 'unavailable', message: 'Admin catalogue backend is unreachable.' };
    }
  }

  return {
    getCapabilities() {
      return call<{ uid: string; capabilities: AdminCatalogueCapabilities }>(
        'GET',
        '/api/admin/v1/catalogue/capabilities',
      );
    },
    listBooks() {
      return call<Record<string, unknown>[]>('GET', '/api/admin/v1/catalogue/books');
    },
    saveBookDraft(requestId: string, book: Record<string, unknown>) {
      return call<Record<string, unknown>>('POST', '/api/admin/v1/catalogue/books', { requestId, book });
    },
    transitionBook(
      bookId: string,
      payload: {
        requestId: string;
        targetStatus: CatalogueLifecycleState;
        expectedDigest?: string;
        reason?: string;
      },
    ) {
      return call<Record<string, unknown>>(
        'POST',
        `/api/admin/v1/catalogue/books/${encodeURIComponent(bookId)}/transition`,
        payload,
      );
    },
    getStorefrontPreview(bookId: string) {
      return call<StorefrontPreviewPayload>(
        'GET',
        `/api/admin/v1/catalogue/books/${encodeURIComponent(bookId)}/preview`,
      );
    },
    listAuthors() {
      return call<Record<string, unknown>[]>('GET', '/api/admin/v1/catalogue/authors');
    },
    saveAuthorDraft(requestId: string, author: Record<string, unknown>) {
      return call<Record<string, unknown>>('POST', '/api/admin/v1/catalogue/authors', { requestId, author });
    },
    transitionAuthor(
      authorId: string,
      payload: {
        requestId: string;
        targetStatus: CatalogueLifecycleState;
        expectedDigest?: string;
        reason?: string;
      },
    ) {
      return call<Record<string, unknown>>(
        'POST',
        `/api/admin/v1/catalogue/authors/${encodeURIComponent(authorId)}/transition`,
        payload,
      );
    },
    saveCategory(requestId: string, category: Record<string, unknown>) {
      return call<Record<string, unknown>>('POST', '/api/admin/v1/catalogue/categories', { requestId, category });
    },
    saveCollection(requestId: string, collection: Record<string, unknown>) {
      return call<Record<string, unknown>>('POST', '/api/admin/v1/catalogue/collections', { requestId, collection });
    },
    syncEditionFromMedusa(
      editionId: string,
      payload: {
        requestId: string;
        bookId: string;
        projectId: string;
        format: CatalogueEditionFormat;
        isbn13: string;
        medusaProductId: string;
        medusaVariantId: string;
        reason?: string;
      },
    ) {
      return call<Record<string, unknown>>(
        'POST',
        `/api/admin/v1/catalogue/editions/${encodeURIComponent(editionId)}/medusa-sync`,
        payload,
      );
    },
    listAuditLogs(entityId?: string, limit = 50) {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (entityId) qs.set('entityId', entityId);
      return call<CatalogueAuditEvent[]>('GET', `/api/admin/v1/catalogue/audit?${qs.toString()}`);
    },
    listRevisions(entityId: string) {
      return call<CatalogueRevisionRecord[]>(
        'GET',
        `/api/admin/v1/catalogue/revisions/${encodeURIComponent(entityId)}`,
      );
    },
  };
}
