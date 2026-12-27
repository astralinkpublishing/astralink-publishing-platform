import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { createServer, type Server } from 'http';
import { projectMedusaProductsToBookstoreFeed } from '../../server/medusa/bookstoreFeed';
import {
  fetchMedusaWithColdStartHandling,
  isRetryableMedusaMethod,
  resolveMedusaReadTimeoutMs,
  resolveMedusaWriteTimeoutMs,
} from '../../server/medusa/httpRetry';
import {
  checkMedusaBackendHealth,
  MedusaStoreApiError,
  prepareMedusaBookstoreCart,
} from '../../server/medusa/client';
import {
  adjustMedusaInventoryLevel,
  createMedusaBookstoreProduct,
  MedusaAdminApiError,
  setMedusaProductPublication,
} from '../../server/medusa/adminClient';
import {
  createMedusaAdminRouter,
  type AdminActor,
  type AdminAuthorRecord,
} from '../../server/medusa/adminRouter';
import type { MedusaStoreConfig } from '../../server/medusa/config';

const TEST_CONFIG: MedusaStoreConfig = {
  backendUrl: 'https://medusa.astralink.test',
  publishableKey: 'pk_pub_test_1234567890',
  bookstorePublishableKey: 'pk_book_test_1234567890',
  adminApiToken: 'sk_admin_test_1234567890',
  regionId: 'reg_india',
  salesChannelId: 'sc_publishing',
  bookstoreSalesChannelId: 'sc_bookstore',
  stockLocationId: 'sloc_jaipur',
  currencyCode: 'inr',
  paymentProviderId: 'pp_system_default',
  collectionHandle: 'astralink-publishing-plans',
  categoryHandle: 'publishing-plans',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('M06–M08 Medusa Integration Verification', () => {
  const originalFetch = globalThis.fetch;
  const originalInternalToken = process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN;

  beforeEach(() => {
    process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN = 'A'.repeat(48);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalInternalToken === undefined) {
      delete process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN;
    } else {
      process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN = originalInternalToken;
    }
    vi.restoreAllMocks();
  });

  describe('M06 — Bookstore Catalogue Projection & Filtering', () => {
    it('filters out astralink-publishing-plans collection and projects books with covers, ISBNs, INR fallback pricing, and authors', () => {
      const feed = projectMedusaProductsToBookstoreFeed(
        [
          {
            id: 'prod_plan_starlite',
            title: 'Starlite',
            handle: 'starlite',
            metadata: { product_type: 'publishing_plan', plan_id: 'starlite' },
            variants: [
              {
                id: 'variant_plan_1',
                title: 'Standard',
                calculated_price: { calculated_amount: 9999, currency_code: 'inr' },
              },
            ],
          },
          {
            id: 'prod_book_1',
            title: 'Echoes of Jaipur',
            handle: 'echoes-of-jaipur',
            description: 'A literary anthology from Rajasthan.',
            thumbnail: 'https://cdn.astralink.in/covers/echoes-of-jaipur.jpg',
            collection: {
              id: 'pcol_bookstore',
              title: 'Astralink Bookstore',
              handle: 'astralink-bookstore-catalog',
            },
            metadata: {
              product_type: 'book',
              author_ids: ['author_meera_sharma'],
              language: 'English',
              genre: 'Fiction',
              featured: true,
            },
            variants: [
              {
                id: 'variant_pb_1',
                title: 'Paperback',
                sku: 'AST-EOJ-PB',
                ean: '9788199000012',
                manage_inventory: true,
                inventory_quantity: 14,
                prices: [{ amount: 349, currency_code: 'inr' }],
                metadata: { format: 'paperback', isbn13: '9788199000012', mrp_inr: 399 },
              },
              {
                id: 'variant_eb_1',
                title: 'eBook',
                sku: 'AST-EOJ-EB',
                manage_inventory: false,
                calculated_price: { calculated_amount: 199, original_amount: 249, currency_code: 'inr' },
                metadata: { format: 'ebook', isbn13: '9788199000029', mrp_inr: 249 },
              },
            ],
          },
        ],
        [
          {
            id: 'author_meera_sharma',
            published: true,
            showOnOurAuthors: true,
            name: 'Meera Sharma',
            role: 'Author',
          },
        ],
        [
          {
            id: 'pcol_plans',
            title: 'Astralink Publishing Plans',
            handle: 'astralink-publishing-plans',
          },
          {
            id: 'pcol_bookstore',
            title: 'Astralink Bookstore',
            handle: 'astralink-bookstore-catalog',
            metadata: { featured: true },
          },
        ],
      );

      expect(feed.data.collections).toHaveLength(1);
      expect(feed.data.collections[0].handle).toBe('astralink-bookstore-catalog');
      expect(feed.data.books).toHaveLength(1);
      expect(feed.data.authors).toHaveLength(1);

      const book = feed.data.books[0] as Record<string, unknown>;
      expect(book.title).toBe('Echoes of Jaipur');
      expect(book.authorName).toBe('Meera Sharma');
      expect(book.cover).toBe('https://cdn.astralink.in/covers/echoes-of-jaipur.jpg');
      expect(book.isbn).toBe('9788199000012');
      expect(book.price).toBe(349);
      expect(book.mrp).toBe(399);
      const editions = book.editions as Array<Record<string, unknown>>;
      expect(editions).toHaveLength(2);
      expect(editions[0].availability).toBe('in_stock');
      expect(editions[1].availability).toBe('in_stock');
    });
  });

  describe('M06 — Admin Book Duplicate Prevention, Initial Stock Sync & Publication Validation', () => {
    it('rejects duplicate SKU/handle/ISBN before creating a book in Medusa', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/admin/regions')) return jsonResponse({ regions: [{ id: 'reg_india', name: 'India', currency_code: 'inr' }] });
        if (url.includes('/admin/sales-channels')) {
          return jsonResponse({
            sales_channels: [
              { id: 'sc_publishing', name: 'Publishing Services' },
              { id: 'sc_bookstore', name: 'Astralink Bookstore' },
            ],
          });
        }
        if (url.includes('/admin/stock-locations')) {
          return jsonResponse({ stock_locations: [{ id: 'sloc_jaipur', name: 'Jaipur Warehouse' }] });
        }
        if (url.includes('/admin/products')) {
          return jsonResponse({
            products: [
              {
                id: 'prod_existing',
                title: 'Existing Book',
                handle: 'existing-book',
                status: 'draft',
                sales_channels: [{ id: 'sc_bookstore', name: 'Astralink Bookstore' }],
                variants: [{ id: 'variant_1', title: 'Paperback', sku: 'AST-DUP-01', ean: '9788199000099' }],
              },
            ],
          });
        }
        return jsonResponse({}, 404);
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(
        createMedusaBookstoreProduct(TEST_CONFIG, {
          title: 'Duplicate SKU Test',
          handle: 'new-unique-handle',
          editions: [
            { format: 'Paperback', sku: 'AST-DUP-01', isbn13: '9788199000011', mrpInr: 499, salePriceInr: 399 },
          ],
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'duplicate_book_conflict' });
    });

    it('creates missing Jaipur stock location level when update returns 404', async () => {
      const calls: Array<{ method: string; url: string }> = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        calls.push({ method, url });
        if (url.includes('/admin/regions')) return jsonResponse({ regions: [{ id: 'reg_india', name: 'India', currency_code: 'inr' }] });
        if (url.includes('/admin/sales-channels')) return jsonResponse({ sales_channels: [{ id: 'sc_bookstore', name: 'Bookstore' }] });
        if (url.includes('/admin/stock-locations')) return jsonResponse({ stock_locations: [{ id: 'sloc_jaipur', name: 'Jaipur' }] });
        if (url.endsWith('/location-levels/sloc_jaipur')) {
          return jsonResponse({ message: 'Inventory level not found' }, 404);
        }
        if (url.endsWith('/location-levels') && method === 'POST') {
          return jsonResponse({ inventory_level: { location_id: 'sloc_jaipur', stocked_quantity: 25 } }, 200);
        }
        return jsonResponse({}, 404);
      }) as unknown as typeof fetch;

      const result = await adjustMedusaInventoryLevel(TEST_CONFIG, {
        inventoryItemId: 'iitem_book_1',
        stockedQuantity: 25,
      });

      expect(result).toEqual({
        inventoryItemId: 'iitem_book_1',
        locationId: 'sloc_jaipur',
        stockedQuantity: 25,
      });
      expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/location-levels'))).toBe(true);
    });

    it('blocks publishing a book without an active INR-priced variant and attaches Bookstore channel when valid', async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/admin/regions')) return jsonResponse({ regions: [{ id: 'reg_india', name: 'India', currency_code: 'inr' }] });
        if (url.includes('/admin/sales-channels')) return jsonResponse({ sales_channels: [{ id: 'sc_bookstore', name: 'Bookstore' }] });
        if (url.includes('/admin/stock-locations')) return jsonResponse({ stock_locations: [{ id: 'sloc_jaipur', name: 'Jaipur' }] });
        if (url.includes('/admin/products/prod_noprice') && (init?.method || 'GET') === 'GET') {
          return jsonResponse({
            product: { id: 'prod_noprice', title: 'No Price', handle: 'no-price', status: 'draft', variants: [] },
          });
        }
        if (url.includes('/admin/products/prod_valid') && (init?.method || 'GET') === 'GET') {
          return jsonResponse({
            product: {
              id: 'prod_valid',
              title: 'Valid Book',
              handle: 'valid-book',
              status: 'draft',
              sales_channels: [],
              variants: [{ id: 'variant_1', title: 'Paperback', prices: [{ amount: 299, currency_code: 'inr' }] }],
            },
          });
        }
        if (url.includes('/admin/products/prod_valid') && init?.method === 'POST') {
          const sent = JSON.parse(String(init.body || '{}')) as Record<string, unknown>;
          expect(sent.status).toBe('published');
          expect(sent.sales_channels).toEqual([{ id: 'sc_bookstore' }]);
          return jsonResponse({ product: { id: 'prod_valid', status: 'published' } });
        }
        return jsonResponse({}, 404);
      }) as unknown as typeof fetch;

      await expect(
        setMedusaProductPublication(TEST_CONFIG, 'prod_noprice', 'publish'),
      ).rejects.toMatchObject({ statusCode: 422, code: 'publish_validation_failed' });

      const published = await setMedusaProductPublication(TEST_CONFIG, 'prod_valid', 'publish');
      expect(published.status).toBe('published');
    });
  });

  describe('M06 — Admin Author Catalogue CRUD & RBAC', () => {
    let server: Server;
    let baseUrl: string;
    const authorsMemory = new Map<string, AdminAuthorRecord>();

    const managerActor: AdminActor = {
      uid: 'admin_1',
      email: 'editor@astralink.in',
      capabilities: {
        catalogueManager: true,
        cataloguePublisher: false,
        publicationApprover: false,
        storefrontPreview: true,
        isAdmin: true,
      },
    };

    beforeEach(async () => {
      authorsMemory.clear();
      const app = express();
      app.use(
        '/api/admin/v1/commerce',
        createMedusaAdminRouter({
          auth: { verifyIdToken: vi.fn() },
          db: {} as never,
          adminAuthorizer: async (token) => {
            if (token === 'valid-manager') return managerActor;
            throw new Error('bad token');
          },
          authorsMemory,
        }),
      );
      server = createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
    });

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('creates, updates, lists authors, blocks duplicate slugs, and rejects unsafe URLs', async () => {
      const unauth = await originalFetch(`${baseUrl}/api/admin/v1/commerce/authors`);
      expect(unauth.status).toBe(401);

      const badUrl = await originalFetch(`${baseUrl}/api/admin/v1/commerce/authors`, {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-manager', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: 'Meera Sharma',
          slug: 'meera-sharma',
          photoUrl: 'javascript:alert(1)',
        }),
      });
      expect(badUrl.status).toBe(400);

      const created = await originalFetch(`${baseUrl}/api/admin/v1/commerce/authors`, {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-manager', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: 'Meera Sharma',
          slug: 'meera-sharma',
          role: 'Novelist',
          location: 'Jaipur',
          publicVisible: true,
        }),
      });
      expect(created.status).toBe(201);
      const createdJson = (await created.json()) as { author: AdminAuthorRecord };
      expect(createdJson.author.status).toBe('published');
      expect(createdJson.author.showOnOurAuthors).toBe(true);

      const dup = await originalFetch(`${baseUrl}/api/admin/v1/commerce/authors`, {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-manager', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: 'Meera Duplicate',
          slug: 'meera-sharma',
        }),
      });
      expect(dup.status).toBe(409);

      const patched = await originalFetch(
        `${baseUrl}/api/admin/v1/commerce/authors/${encodeURIComponent(createdJson.author.id)}`,
        {
          method: 'PATCH',
          headers: { Authorization: 'Bearer valid-manager', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName: 'Meera Sharma Updated',
            slug: 'meera-sharma',
            location: 'Jaipur, Rajasthan',
            publicVisible: true,
          }),
        },
      );
      expect(patched.status).toBe(200);

      const listed = await originalFetch(`${baseUrl}/api/admin/v1/commerce/authors`, {
        headers: { Authorization: 'Bearer valid-manager' },
      });
      expect(listed.status).toBe(200);
      const listJson = (await listed.json()) as { authors: AdminAuthorRecord[] };
      expect(listJson.authors).toHaveLength(1);
      expect(listJson.authors[0].displayName).toBe('Meera Sharma Updated');
    });
  });

  describe('M07 — Bookstore Cart Stock Conflict Handling', () => {
    it('maps Medusa insufficient inventory error cleanly to HTTP 409 INSUFFICIENT_INVENTORY', async () => {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/store/regions')) {
          return jsonResponse({ regions: [{ id: 'reg_india', currency_code: 'inr' }] });
        }
        if (url.includes('/store/carts')) {
          return jsonResponse(
            {
              type: 'insufficient_inventory',
              message: 'Variant variant_pb_1 does not have the required inventory',
            },
            400,
          );
        }
        return jsonResponse({}, 404);
      }) as unknown as typeof fetch;

      await expect(
        prepareMedusaBookstoreCart(TEST_CONFIG, {
          ownerUid: 'guest',
          items: [{ variantId: 'variant_pb_1', quantity: 10, format: 'paperback' }],
        }),
      ).rejects.toMatchObject({
        statusCode: 409,
        medusaType: 'INSUFFICIENT_INVENTORY',
      });
    });
  });

  describe('M08 — Cold-Start Timeouts & Safe Idempotent Retries', () => {
    it('uses cold-start-tolerant timeouts and only marks GET as retryable', () => {
      expect(resolveMedusaReadTimeoutMs()).toBeGreaterThanOrEqual(20_000);
      expect(resolveMedusaWriteTimeoutMs()).toBeGreaterThanOrEqual(30_000);
      expect(isRetryableMedusaMethod('GET')).toBe(true);
      expect(isRetryableMedusaMethod('POST')).toBe(false);
      expect(isRetryableMedusaMethod('PATCH')).toBe(false);
      expect(isRetryableMedusaMethod('DELETE')).toBe(false);
    });

    it('retries idempotent GET once on transient 503 cold-start failure and succeeds', async () => {
      let calls = 0;
      globalThis.fetch = vi.fn(async () => {
        calls += 1;
        if (calls === 1) return jsonResponse({ message: 'Service starting' }, 503);
        return jsonResponse({ status: 'ok' }, 200);
      }) as unknown as typeof fetch;

      const res = await fetchMedusaWithColdStartHandling(
        'https://medusa.astralink.test/store/astralink/health',
        { method: 'GET' },
        { retryDelayMs: 0, maxGetRetries: 1 },
      );

      expect(res.status).toBe(200);
      expect(calls).toBe(2);
    });

    it('NEVER retries non-idempotent POST or DELETE mutations on 503 or timeout', async () => {
      let postCalls = 0;
      globalThis.fetch = vi.fn(async () => {
        postCalls += 1;
        return jsonResponse({ message: 'Upstream starting' }, 503);
      }) as unknown as typeof fetch;

      const postRes = await fetchMedusaWithColdStartHandling(
        'https://medusa.astralink.test/store/carts',
        { method: 'POST', body: '{}' },
        { retryDelayMs: 0, maxGetRetries: 2 },
      );
      expect(postRes.status).toBe(503);
      expect(postCalls).toBe(1);

      let deleteCalls = 0;
      globalThis.fetch = vi.fn(async () => {
        deleteCalls += 1;
        const abortErr = new Error('aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }) as unknown as typeof fetch;

      await expect(
        fetchMedusaWithColdStartHandling(
          'https://medusa.astralink.test/store/carts/cart_1/promotions',
          { method: 'DELETE' },
          { retryDelayMs: 0, maxGetRetries: 2 },
        ),
      ).rejects.toThrow();
      expect(deleteCalls).toBe(1);
    });

    it('reports honest unreachable status when Medusa health check fails (no fake ok)', async () => {
      globalThis.fetch = vi.fn(async () => jsonResponse({ error: 'down' }, 503)) as unknown as typeof fetch;

      const health = await checkMedusaBackendHealth(TEST_CONFIG);
      expect(health.configured).toBe(true);
      expect(health.reachable).toBe(false);
      expect(health.status).toBe('unreachable');
      expect(MedusaStoreApiError).toBeDefined();
      expect(MedusaAdminApiError).toBeDefined();
    });
  });
});
