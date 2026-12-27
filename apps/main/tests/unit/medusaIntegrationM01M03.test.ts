import { describe, expect, it, vi, afterEach } from 'vitest';
import express from 'express';
import {
  evaluateMedusaAdminConfig,
  evaluateMedusaBookstoreConfig,
  isSafeMedusaBackendUrl,
  normalizeMedusaBackendUrl,
  type MedusaStoreConfig,
} from '../../server/medusa/config';
import { checkMedusaBackendHealth } from '../../server/medusa/client';
import { projectMedusaProductsToBookstoreFeed } from '../../server/medusa/bookstoreFeed';
import { createMedusaStoreRouter } from '../../server/medusa/router';
import { createMedusaAdminRouter, type AdminActor } from '../../server/medusa/adminRouter';
import { mapDecodedTokenToUser } from '../../Astralink-Commerce/src/lib/firebase-auth';

async function invokeApp(
  app: express.Express,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options?: { headers?: Record<string, string>; body?: Record<string, unknown> },
): Promise<{ status: number; json: Record<string, unknown> }> {
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Unable to bind test port');
    const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
      method,
      headers: {
        ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options?.headers || {}),
      },
      ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('M01–M03 Medusa Backend, Catalogue & Customer Identity Integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('M01: enforces SSRF-safe Medusa backend URLs and evaluates separate Bookstore & Admin configs', () => {
    expect(isSafeMedusaBackendUrl('https://commerce.astralinkpublishing.com', 'production')).toBe(
      true,
    );
    expect(isSafeMedusaBackendUrl('http://commerce.astralinkpublishing.com', 'production')).toBe(
      false,
    );
    expect(isSafeMedusaBackendUrl('http://127.0.0.1:9000', 'development')).toBe(true);
    expect(isSafeMedusaBackendUrl('http://127.0.0.1:9000', 'production')).toBe(false);
    expect(normalizeMedusaBackendUrl('https://user:pass@commerce.astralink.in')).toBe('');

    const partial: MedusaStoreConfig = {
      backendUrl: 'https://commerce.astralink.in',
      publishableKey: 'pk_pub_1',
      regionId: 'reg_in',
      salesChannelId: 'sc_pub',
      currencyCode: 'inr',
      collectionHandle: '',
      categoryHandle: '',
      paymentProviderId: '',
      bookstorePublishableKey: '',
      adminApiToken: '',
    };

    expect(evaluateMedusaBookstoreConfig(partial).configured).toBe(false);
    expect(evaluateMedusaBookstoreConfig(partial).missingVars).toEqual([
      'MEDUSA_BOOKSTORE_PUBLISHABLE_KEY',
    ]);
    expect(evaluateMedusaAdminConfig(partial).configured).toBe(false);
    expect(evaluateMedusaAdminConfig(partial).missingVars).toEqual(['MEDUSA_ADMIN_API_TOKEN']);
  });

  it('M01: reports honest unconfigured backend health without simulating connectivity', async () => {
    const health = await checkMedusaBackendHealth({
      backendUrl: '',
      publishableKey: '',
      regionId: '',
      salesChannelId: '',
      currencyCode: 'inr',
      collectionHandle: '',
      categoryHandle: '',
      paymentProviderId: '',
    });

    expect(health.configured).toBe(false);
    expect(health.reachable).toBe(false);
    expect(health.status).toBe('unconfigured');
    expect(health.missingVars).toContain('MEDUSA_BACKEND_URL');
    expect(health.missingVars).toContain('MEDUSA_PUBLISHABLE_KEY');
  });

  it('M02: projects Medusa Bookstore products into PublicCatalogue v1 while filtering out Publishing Plans', () => {
    const feed = projectMedusaProductsToBookstoreFeed(
      [
        {
          id: 'prod_plan_galaxy',
          title: 'Galaxy Plan',
          handle: 'galaxy',
          metadata: { product_type: 'publishing_plan', plan_id: 'galaxy' },
          variants: [
            {
              id: 'variant_galaxy_1',
              title: 'Default',
              calculated_price: { calculated_amount: 4299, currency_code: 'inr' },
            },
          ],
        },
        {
          id: 'prod_book_river',
          title: 'The Quiet River',
          handle: 'the-quiet-river',
          description: 'Literary fiction set along the Narmada.',
          categories: [{ id: 'cat_fic', name: 'Fiction', handle: 'fiction' }],
          collection: { id: 'col_best', title: 'Bestsellers', handle: 'bestsellers' },
          metadata: {
            product_type: 'book',
            author_ids: ['AU-1'],
            language: 'English',
            featured: true,
          },
          variants: [
            {
              id: 'variant_river_pb',
              title: 'Paperback',
              sku: 'AST-QR-PB',
              ean: '9789391049001',
              manage_inventory: true,
              inventory_quantity: 12,
              calculated_price: { calculated_amount: 399, original_amount: 499, currency_code: 'inr' },
              metadata: { format: 'paperback', isbn13: '9789391049001', mrp_inr: 499 },
            },
            {
              id: 'variant_river_eb',
              title: 'eBook',
              sku: 'AST-QR-EB',
              manage_inventory: false,
              calculated_price: { calculated_amount: 199, currency_code: 'inr' },
              metadata: { format: 'ebook', mrp_inr: 249 },
            },
          ],
        },
      ],
      [
        {
          id: 'AU-1',
          published: true,
          showOnOurAuthors: true,
          name: 'Meera Deshmukh',
          photo: '',
          role: 'Author',
          category: 'Fiction',
          location: 'Pune',
          bio: 'Novelist',
          testimonial: '',
          featuredBookTitle: 'The Quiet River',
          displayOrder: 1,
        },
      ],
      [{ id: 'col_best', title: 'Bestsellers', handle: 'bestsellers', metadata: { featured: true } }],
    );

    expect(feed.version).toBe(1);
    expect(feed.channel).toBe('bookstore');
    expect(feed.data.books).toHaveLength(1);
    expect(feed.data.books[0].title).toBe('The Quiet River');
    expect(feed.data.books[0].authorName).toBe('Meera Deshmukh');
    expect(feed.data.books[0].price).toBe(399);
    expect(feed.data.books[0].mrp).toBe(499);
    expect(feed.data.books[0].astralinkStoreEnabled).toBe(false);
    expect(feed.data.collections).toEqual([
      { id: 'col_best', title: 'Bestsellers', handle: 'bestsellers', featured: true },
    ]);
  });

  it('M02: enforces RBAC, origin checks, and input validation on /api/admin/v1/commerce', async () => {
    const managerActor: AdminActor = {
      uid: 'admin-manager-1',
      email: 'manager@astralink.in',
      capabilities: {
        catalogueManager: true,
        cataloguePublisher: false,
        publicationApprover: false,
        storefrontPreview: true,
        isAdmin: true,
      },
    };

    const app = express();
    app.use(
      '/api/admin/v1/commerce',
      createMedusaAdminRouter({
        auth: { verifyIdToken: vi.fn() },
        db: {} as never,
        allowedOrigins: ['https://admin.astralink.in'],
        adminAuthorizer: async (token) => {
          if (token === 'valid-manager') return managerActor;
          throw new Error('bad token');
        },
      }),
    );

    // Rejects untrusted cross-origin requests
    const badOrigin = await invokeApp(app, 'GET', '/api/admin/v1/commerce/status', {
      headers: { Origin: 'https://evil.example', Authorization: 'Bearer valid-manager' },
    });
    expect(badOrigin.status).toBe(403);

    // Rejects unauthenticated requests
    const noAuth = await invokeApp(app, 'GET', '/api/admin/v1/commerce/status');
    expect(noAuth.status).toBe(401);

    // Allows authorized read of honest status
    const statusRes = await invokeApp(app, 'GET', '/api/admin/v1/commerce/status', {
      headers: { Origin: 'https://admin.astralink.in', Authorization: 'Bearer valid-manager' },
    });
    expect(statusRes.status).toBe(200);
    expect(statusRes.json.configured).toBe(false);
    expect((statusRes.json.deferredIntegrations as Record<string, unknown>)?.liveCheckoutEnabled).toBe(
      false,
    );

    // Blocks publisher-only publication transitions for catalogueManager role
    const forbiddenPublish = await invokeApp(
      app,
      'POST',
      '/api/admin/v1/commerce/books/prod_123/publication',
      {
        headers: { Authorization: 'Bearer valid-manager' },
        body: { action: 'publish' },
      },
    );
    expect(forbiddenPublish.status).toBe(403);
  });

  it('M03: maps Apple sign-in tokens and validates authenticated customer sync & Bookstore cart routes', async () => {
    const appleUser = mapDecodedTokenToUser({
      uid: 'uid-apple-1',
      email: 'reader@privaterelay.appleid.com',
      email_verified: true,
      name: 'Riya Kapoor',
      firebase: { sign_in_provider: 'apple.com', identities: {} },
    } as never);
    expect(appleUser.authMethod).toBe('apple');
    expect(appleUser.isAdmin).toBe(false);

    const app = express();
    app.use(
      '/api/medusa',
      createMedusaStoreRouter({
        tokenVerifier: async (token) =>
          token === 'user-token'
            ? { uid: 'uid-reader-1', email: 'reader@example.com' }
            : null,
      }),
    );

    // Unauthenticated customer sync blocked
    const unauthSync = await invokeApp(app, 'POST', '/api/medusa/customers/sync', {
      body: { displayName: 'Riya Kapoor' },
    });
    expect(unauthSync.status).toBe(401);

    // Authenticated Bookstore cart rejects client-supplied price tampering
    const tampered = await invokeApp(app, 'POST', '/api/medusa/bookstore/cart', {
      headers: { Authorization: 'Bearer user-token' },
      body: {
        price: 1,
        items: [{ variantId: 'variant_book_1', quantity: 1 }],
      },
    });
    expect(tampered.status).toBe(400);
    expect(tampered.json.code).toBe('PRICE_MANIPULATION_DETECTED');

    // Authenticated Bookstore cart validates variantId pattern
    const badVariant = await invokeApp(app, 'POST', '/api/medusa/bookstore/cart', {
      headers: { Authorization: 'Bearer user-token' },
      body: {
        items: [{ variantId: 'bad_id', quantity: 1 }],
      },
    });
    expect(badVariant.status).toBe(400);
    expect(badVariant.json.code).toBe('INVALID_BOOKSTORE_CART_ITEMS');

    // When Medusa Bookstore channel is unconfigured, returns honest 503 (never simulates success)
    const unconfiguredCart = await invokeApp(app, 'POST', '/api/medusa/bookstore/cart', {
      headers: { Authorization: 'Bearer user-token' },
      body: {
        items: [{ bookId: 'BK-1', editionId: 'ED-1', variantId: 'variant_book_1', quantity: 2 }],
      },
    });
    expect(unconfiguredCart.status).toBe(503);
    expect(unconfiguredCart.json.code).toBe('MEDUSA_BOOKSTORE_CONFIG_INCOMPLETE');
  });
});
